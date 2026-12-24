// 状态机总调度。reduce() 是唯一的状态变更入口。
import { nextWakeAt, timeoutAt } from './clock.ts';
import { PHASE_LABEL } from './constants.ts';
import { chooseOrder, closeExileVote, explode, startDayTalk, startExilePkVote, startExileVote } from './day.ts';
import { dawn, lastWords, passBadge, processQueue, shoot } from './deaths.ts';
import { decideKnife, endNight, nightAction, nightActionsReady, startNight, startWitch, witchAction, witchReady, wolfChat } from './night.ts';
import { currentSpeaker, isSpeechPhase, isVotePhase, isWolf, seatsWithTodo, todo } from './query.ts';
import {
  closeSheriffVote, closeSignup, closeWithdraw, sheriffAction, signupDone, startElection, startSheriffPkVote, startWithdraw, withdrawDone,
} from './sheriff.ts';
import { recordSpeech } from './speech.ts';
import { GameError, Turn, type Step } from './turn.ts';
import type { Action, GameState, Input, ReduceCtx, ReduceResult, Seat } from './types.ts';
import { allVoted, castVote } from './vote.ts';
import { CMD, RETRY_CMD } from '../prompts/pending.ts';

const STEPS: Record<NonNullable<Step>, (t: Turn) => Step> = {
  night: startNight,
  witch: startWitch,
  night_end: endNight,
  election: startElection,
  dawn,
  deaths: processQueue,
  day_talk: startDayTalk,
  exile_vote: startExileVote,
};

export function reduce(state: GameState, input: Input, ctx: ReduceCtx): ReduceResult {
  const t = new Turn(structuredClone(state), ctx);
  try {
    run(t, input.kind === 'tick' ? tick(t) : act(t, input.seat, input.act));
  } catch (err) {
    if (!(err instanceof GameError)) throw err;
    return {
      state,
      events: [],
      timeouts: [],
      nextWakeAt: nextWakeAt(state, ctx),
      error: { code: err.code, message: err.message, next: err.retry ? retryCommand(state, err.retry) : CMD.wait },
    };
  }
  const next = t.finish();
  return { state: next, events: t.events, nextWakeAt: nextWakeAt(next, ctx), timeouts: t.timeouts };
}

function retryCommand(s: GameState, action: Action['action']): string {
  if (action === 'sheriff') return s.phase === 'SHERIFF_SIGNUP' ? CMD.signup : CMD.withdraw;
  return RETRY_CMD[action];
}

/** 一直走到需要等人行动或本局结束为止 */
function run(t: Turn, first: Step): void {
  let step = first;
  while (step !== null) step = STEPS[step](t);
}

function tick(t: Turn): Step {
  if (t.s.result || t.s.pausedRemainingMs !== undefined) return null;
  return t.ctx.now >= timeoutAt(t.s, t.ctx.config) ? onTimeout(t) : closeIfReady(t);
}

/** 需要行动的人都提交了，就提前结束当前阶段 */
function closeIfReady(t: Turn): Step {
  const s = t.s;
  if (s.phase === 'NIGHT_ACTIONS') return nightActionsReady(t) ? 'witch' : null;
  if (s.phase === 'NIGHT_WITCH') return witchReady(t) ? 'night_end' : null;
  if (s.phase === 'SHERIFF_SIGNUP') return signupDone(t) ? closeSignup(t) : null;
  if (s.phase === 'SHERIFF_WITHDRAW') return withdrawDone(t) ? closeWithdraw(t) : null;
  if (isVotePhase(s.phase)) return allVoted(s) ? closeVote(t) : null;
  return null;
}

function closeVote(t: Turn): Step {
  return t.s.phase === 'SHERIFF_VOTE' || t.s.phase === 'SHERIFF_PK_VOTE' ? closeSheriffVote(t) : closeExileVote(t);
}

/** 一轮发言全部结束后去哪 */
function afterSpeeches(t: Turn): Step {
  switch (t.s.speech?.kind) {
    case 'sheriff': return startWithdraw(t);
    case 'sheriff_pk': return startSheriffPkVote(t);
    case 'exile_pk': return startExilePkVote(t);
    default: return 'exile_vote';
  }
}

/** 到点仍未行动的人按默认动作处理 */
function onTimeout(t: Turn): Step {
  const s = t.s;
  const late = seatsWithTodo(s);
  if (late.length > 0) {
    t.timeouts.push(...late);
    t.emit('timeout', 'host', `【房主】超时未行动：${late.map((x) => `${x} 号`).join('、')}（${PHASE_LABEL[s.phase]}）。`, { seats: late, phase: s.phase });
  }
  const actor = late[0] ?? 0;
  if (isSpeechPhase(s.phase)) return recordSpeech(t, actor, null) ? afterSpeeches(t) : null;
  if (isVotePhase(s.phase)) return closeVote(t);
  switch (s.phase) {
    case 'NIGHT_ACTIONS':
      decideKnife(t);
      return 'witch';
    case 'NIGHT_WITCH': return 'night_end';
    case 'SHERIFF_SIGNUP': return closeSignup(t);
    case 'SHERIFF_WITHDRAW': return closeWithdraw(t);
    case 'BADGE': return passBadge(t, actor, 0);
    case 'SHOOT': return shoot(t, actor, 0);
    case 'LAST_WORDS': return lastWords(t, actor, null);
    case 'SPEECH_ORDER': return chooseOrder(t, actor, 'up');
    default: return null;
  }
}

function act(t: Turn, seat: Seat, action: Action): Step {
  const s = t.s;
  if (s.result) throw new GameError('WRONG_PHASE', '本局已经结束，请等待下一局或关房');
  if (s.pausedRemainingMs !== undefined) throw new GameError('PAUSED', '房主暂停了游戏，请继续等待');
  if (!(seat in s.roles)) throw new GameError('BAD_TOKEN', '你不在这一局里');
  if (action.action === 'explode') return explode(t, seat, action.text, action.target ?? 0);
  if (!s.alive[seat] && todo(s, seat) === null) throw new GameError('DEAD', '你已出局，不能再行动；继续等待到本局结束即可');

  switch (action.action) {
    case 'wolf_chat':
      if (!isWolf(s, seat)) throw new GameError('NOT_YOUR_TURN', '只有狼人阵营有狼队频道');
      requirePhase(t, s.phase === 'NIGHT_ACTIONS', '狼聊只能在夜晚开始时使用');
      wolfChat(t, seat, action.text);
      return null;
    case 'night':
      requirePhase(t, s.phase === 'NIGHT_ACTIONS', '现在不能使用夜间技能');
      nightAction(t, seat, action.target);
      return closeIfReady(t);
    case 'witch':
      requirePhase(t, s.phase === 'NIGHT_WITCH', '现在不能用药');
      requireTodo(t, seat, 'witch', '现在不用你用药，请等待');
      return witchAction(t, seat, action);
    case 'sheriff':
      requirePhase(t, s.phase === 'SHERIFF_SIGNUP' || s.phase === 'SHERIFF_WITHDRAW', '现在不是警长报名或退水阶段');
      sheriffAction(t, seat, action.choice);
      return closeIfReady(t);
    case 'vote':
      requirePhase(t, isVotePhase(s.phase), '现在不是投票阶段');
      castVote(t, seat, action.target);
      return closeIfReady(t);
    case 'speak':
      requirePhase(t, isSpeechPhase(s.phase) || s.phase === 'LAST_WORDS', '现在不是发言阶段');
      requireTodo(t, seat, 'speak', `还没轮到你发言${currentSpeaker(s) ? `，现在是 ${currentSpeaker(s)} 号` : ''}`);
      if (s.phase === 'LAST_WORDS') return lastWords(t, seat, action.text);
      return recordSpeech(t, seat, action.text) ? afterSpeeches(t) : null;
    case 'order':
      requirePhase(t, s.phase === 'SPEECH_ORDER', '现在不用决定发言方向');
      requireTodo(t, seat, 'order', '只有警长能决定发言方向');
      return chooseOrder(t, seat, action.choice);
    case 'shoot':
      requireTodo(t, seat, 'shoot', '你现在不能开枪');
      return shoot(t, seat, action.target);
    case 'badge':
      requireTodo(t, seat, 'badge', '你现在没有警徽要移交');
      return passBadge(t, seat, action.target);
  }
}

/** SHOOT 阶段对外只显示“死亡结算”，不提开枪 */
function requirePhase(t: Turn, ok: boolean, message: string): void {
  if (!ok) throw new GameError('WRONG_PHASE', `${message}（当前：${PHASE_LABEL[t.s.phase]}）`);
}

function requireTodo(t: Turn, seat: Seat, action: Action['action'], message: string): void {
  if (todo(t.s, seat) !== action) throw new GameError('NOT_YOUR_TURN', message);
}
