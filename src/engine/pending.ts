// 某个座位当前该做什么：动作、可选项、提示文本、建议命令。
import { EXPLODE_MAX, SPEECH_MAX, WOLF_CHAT_MAX } from './constants.ts';
import {
  aliveSeats, guardTargets, optionalActions, seerTargets, sheriffOrder, todo, wolfSeats, witchCanSave,
} from './query.ts';
import type { GameState, Pending, Phase, ReduceCtx, Seat } from './types.ts';
import { voteTargets } from './vote.ts';
import * as text from '../prompts/pending.ts';

const SPEECH_LABEL: Partial<Record<Phase, string>> = {
  SHERIFF_SPEECH: '警上发言',
  SHERIFF_PK_SPEECH: '警长 PK 发言',
  DAY_SPEECH: '白天发言',
  EXILE_PK_SPEECH: '放逐 PK 发言',
  LAST_WORDS: '遗言',
};

const VOTE_LABEL: Partial<Record<Phase, string>> = {
  SHERIFF_VOTE: '警长投票',
  SHERIFF_PK_VOTE: '警长 PK 投票',
  EXILE_VOTE: '放逐投票',
  EXILE_PK_VOTE: '放逐 PK 投票',
};

export function pendingFor(s: GameState, seat: Seat, ctx: ReduceCtx): Pending | null {
  const action = todo(s, seat);
  if (action === null) return null;
  const mode = ctx.config.mode;
  const sec = secondsLeft(s, ctx.now);
  const others = aliveSeats(s).filter((x) => x !== seat);
  const also = optionalActions(s, seat, mode);
  const base = { action, deadline: s.phaseEndsAt, ...(also.length > 0 ? { alsoAllowed: also } : {}) };

  switch (action) {
    case 'night': {
      const role = s.roles[seat];
      if (role === 'seer') {
        const options = seerTargets(s, seat);
        return { ...base, label: '夜间查验', options, prompt: text.seerNight(options, s.seerChecks, sec), command: text.CMD.night };
      }
      if (role === 'guard') {
        const options = guardTargets(s);
        return { ...base, label: '夜间守护', options: [0, ...options], prompt: text.guardNight(options, s.guardLast, sec), command: text.CMD.night };
      }
      const options = aliveSeats(s);
      return { ...base, label: '夜间刀人', options: [0, ...options], prompt: text.wolfNight(teammateLabels(s, seat, ctx), options, sec), command: text.CMD.night };
    }
    case 'witch': {
      const options = ['none'];
      if (s.witch.poison) options.unshift('poison');
      if (witchCanSave(s, seat, mode)) options.unshift('save');
      const prompt = text.witchNight({
        antidote: s.witch.antidote,
        poison: s.witch.poison,
        knife: s.night.knife ?? 0,
        selfBlocked: s.witch.antidote && s.night.knife === seat && !options.includes('save'),
        targets: others,
        sec,
      });
      return { ...base, label: '女巫用药', options, prompt, command: text.CMD.witch };
    }
    case 'sheriff':
      return s.phase === 'SHERIFF_SIGNUP'
        ? { ...base, label: '警长竞选报名', options: ['run', 'no'], prompt: text.sheriffSignup(sec), command: text.CMD.signup }
        : { ...base, label: '是否退水', options: ['stay', 'withdraw'], prompt: text.sheriffWithdraw(sec), command: text.CMD.withdraw };
    case 'speak': {
      const label = SPEECH_LABEL[s.phase] ?? '发言';
      return { ...base, label, prompt: text.speak(label, SPEECH_MAX[mode], sec), command: text.CMD.speak };
    }
    case 'vote': {
      const options = voteTargets(s, seat);
      return { ...base, label: VOTE_LABEL[s.phase] ?? '投票', options: [0, ...options], prompt: text.vote(options, sec), command: text.CMD.vote };
    }
    case 'order':
      return {
        ...base, label: '决定发言方向', options: ['up', 'down'], command: text.CMD.order,
        prompt: text.order(sheriffOrder(s, seat, 'up')[0] ?? seat, sheriffOrder(s, seat, 'down')[0] ?? seat, sec),
      };
    case 'shoot':
      return { ...base, label: '猎人开枪', options: [0, ...others], prompt: text.shoot(others, sec), command: text.CMD.shoot };
    case 'badge':
      return { ...base, label: '移交警徽', options: [0, ...others], prompt: text.badge(others, sec), command: text.CMD.badge };
    default:
      return null;
  }
}

/** “随时可做”的动作的提示文本 */
export function optionalPrompts(s: GameState, seat: Seat, ctx: ReduceCtx): string[] {
  return optionalActions(s, seat, ctx.config.mode).map((action) =>
    action === 'wolf_chat'
      ? text.wolfChat(WOLF_CHAT_MAX)
      : text.explode(EXPLODE_MAX, s.roles[seat] === 'white_wolf_king'));
}

export function secondsLeft(s: GameState, now: number): number {
  const left = s.pausedRemainingMs ?? s.phaseEndsAt - now;
  return Math.max(0, Math.round(left / 1000));
}

export function teammateLabels(s: GameState, seat: Seat, ctx: ReduceCtx): string[] {
  return wolfSeats(s).filter((x) => x !== seat).map((x) => {
    const name = ctx.players.find((p) => p.seat === x)?.name ?? '';
    const tags = [s.roles[x] === 'white_wolf_king' ? '白狼王' : '', s.alive[x] ? '' : '已出局'].filter(Boolean);
    return `${x} 号「${name}」${tags.length > 0 ? `（${tags.join('，')}）` : ''}`;
  });
}
