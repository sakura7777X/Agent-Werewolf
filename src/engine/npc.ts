// NPC：随机但合法的行动。预言家第一个白天如实报验人，其余发言用固定短句。
import { aliveWolves, currentSpeaker, isWolf, todo, wolfSeats } from './query.ts';
import type { Rng } from './rng.ts';
import type { Action, GameState, Pending, ReduceCtx, Seat } from './types.ts';

const PHRASES = [
  '我是好人，先听后面的发言。过。',
  '目前信息不多，我会跟着预言家的验人走。过。',
  '大家注意看票型，别分票。过。',
  '我没有太多信息，投票时会再判断。过。',
  '请发言少的玩家多说几句。过。',
];
const LAST_WORDS = '我是好人，大家加油。';

/** 这个座位的 NPC 现在要不要动。除了待办，还包括：狼队意见不一致时改投，跟上队友。 */
export function npcShouldAct(s: GameState, seat: Seat, ctx: ReduceCtx): boolean {
  return todo(s, seat) !== null || alignedKnife(s, seat, ctx) !== null;
}

/** NPC 狼人已投刀但与“带头狼”不同：返回应改投的目标，否则 null */
function alignedKnife(s: GameState, seat: Seat, ctx: ReduceCtx): Seat | null {
  if (s.phase !== 'NIGHT_ACTIONS' || !isWolf(s, seat) || !s.alive[seat] || s.night.knife !== undefined) return null;
  const mine = s.night.wolfVotes[seat];
  const lead = leaderVote(s, seat, ctx);
  return mine !== undefined && lead !== null && lead !== mine ? lead : null;
}

/** 带头狼：先看已投刀的真人狼，再看已投刀的 NPC 狼，都取座位号最小者 */
function leaderVote(s: GameState, seat: Seat, ctx: ReduceCtx): Seat | null {
  const isBot = (x: Seat) => ctx.players.some((p) => p.seat === x && (p.isNpc || p.delegated));
  const voted = aliveWolves(s).filter((x) => s.night.wolfVotes[x] !== undefined);
  const leader = voted.find((x) => !isBot(x)) ?? voted[0];
  return leader === undefined || leader === seat ? null : (s.night.wolfVotes[leader] as Seat);
}

export function npcDecide(s: GameState, seat: Seat, pending: Pending | null, rng: Rng, ctx: ReduceCtx): Action | null {
  if (!pending) {
    const target = alignedKnife(s, seat, ctx);
    return target === null ? null : { action: 'night', target };
  }
  const targets = (pending.options ?? []).filter((x): x is Seat => typeof x === 'number' && x > 0);
  switch (pending.action) {
    case 'night': {
      if (!isWolf(s, seat)) return { action: 'night', target: rng.pick(targets) };
      const lead = leaderVote(s, seat, ctx);
      if (lead !== null) return { action: 'night', target: lead };
      const mates = new Set(wolfSeats(s));
      return { action: 'night', target: rng.pick(targets.filter((x) => !mates.has(x))) };
    }
    case 'witch': {
      const options = pending.options as string[];
      if (options.includes('save') && rng.next() < 0.5) return { action: 'witch', choice: 'save' };
      if (options.includes('poison') && rng.next() < 0.25) {
        return { action: 'witch', choice: 'poison', target: rng.pick(Object.keys(s.alive).map(Number).filter((x) => x !== seat && s.alive[x])) };
      }
      return { action: 'witch', choice: 'none' };
    }
    case 'sheriff':
      if (s.phase === 'SHERIFF_SIGNUP') {
        return { action: 'sheriff', choice: s.roles[seat] === 'seer' || rng.next() < 0.3 ? 'run' : 'no' };
      }
      return { action: 'sheriff', choice: s.roles[seat] !== 'seer' && rng.next() < 0.3 ? 'withdraw' : 'stay' };
    case 'speak':
      return { action: 'speak', text: npcSpeech(s, seat, rng) };
    case 'vote':
      return { action: 'vote', target: rng.next() < 0.1 || targets.length === 0 ? 0 : rng.pick(targets) };
    case 'order':
      return { action: 'order', choice: rng.next() < 0.5 ? 'up' : 'down' };
    case 'shoot':
      return { action: 'shoot', target: rng.next() < 0.2 ? 0 : rng.pick(targets) };
    case 'badge':
      return { action: 'badge', target: rng.next() < 0.2 ? 0 : rng.pick(targets) };
    default:
      return null;
  }
}

function npcSpeech(s: GameState, seat: Seat, rng: Rng): string {
  if (s.roles[seat] === 'seer' && s.day === 1) {
    const checks = s.seerChecks.map((c) => `昨晚验了 ${c.target} 号，是${c.isWolf ? '狼人' : '好人'}`).join('；');
    return `我是预言家，${checks || '昨晚没有验人'}。`;
  }
  return currentSpeaker(s) === null ? LAST_WORDS : rng.pick(PHRASES);
}
