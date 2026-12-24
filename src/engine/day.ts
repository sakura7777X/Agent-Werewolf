// 白天：发言方向、发言、放逐投票、自爆。
import { EXPLODE_MAX } from './constants.ts';
import { announceNight, kill, nightDeaths, type Death } from './deaths.ts';
import { aliveSeats, canExplodeIn, circleFrom, isWolf, sheriffOrder } from './query.ts';
import { loseBadge } from './sheriff.ts';
import { startSpeeches } from './speech.ts';
import { charCount, quote, sanitizeText } from './text.ts';
import { GameError, type Step, type Turn } from './turn.ts';
import type { Seat } from './types.ts';
import { startVote, tallyVotes } from './vote.ts';

export function startDayTalk(t: Turn): Step {
  const s = t.s;
  if (s.sheriff !== null) {
    t.enter('SPEECH_ORDER');
    return null;
  }
  const alive = aliveSeats(s);
  const firstDead = s.todayDeaths[0];
  const start = firstDead === undefined ? t.rng.pick(alive) : firstDead;
  announceOrder(t, circleFrom(alive, start));
  return null;
}

export function chooseOrder(t: Turn, seat: Seat, choice: 'up' | 'down'): Step {
  t.judge('speech_order', `警长选择${choice === 'up' ? '顺序' : '逆序'}发言。`, { seat, choice });
  announceOrder(t, sheriffOrder(t.s, seat, choice));
  return null;
}

function announceOrder(t: Turn, order: Seat[]): void {
  startSpeeches(t, 'day', order);
  t.judge('phase', `第 ${t.s.day} 天白天发言，顺序：${order.map((x) => `${x} 号`).join(' → ')}。`, { order });
}

export function startExileVote(t: Turn): Step {
  const alive = aliveSeats(t.s);
  startVote(t, 'exile', alive, alive);
  t.judge('phase', '发言结束，开始放逐投票。');
  return null;
}

export function closeExileVote(t: Turn): Step {
  const isPk = t.s.vote?.kind === 'exile_pk';
  const top = tallyVotes(t);
  if (top.length === 0) return nobodyExiled(t, '全员弃票');
  if (top.length === 1) return exile(t, top[0] as Seat);
  if (isPk) return nobodyExiled(t, 'PK 后仍然平票');
  if (!t.complex) return nobodyExiled(t, '平票');
  t.judge('phase', `${top.map((x) => `${x} 号`).join('、')}平票，依次 PK 发言，之后其余玩家再投一次。`);
  startSpeeches(t, 'exile_pk', top);
  return null;
}

export function startExilePkVote(t: Turn): Step {
  const pk = t.s.speech?.order ?? [];
  const voters = aliveSeats(t.s).filter((x) => !pk.includes(x));
  if (voters.length === 0) return nobodyExiled(t, '所有人都在 PK 台上，无人可投');
  startVote(t, 'exile_pk', voters, pk);
  return null;
}

function nobodyExiled(t: Turn, reason: string): Step {
  t.judge('exile', `${reason}，今天无人出局。`, { seat: 0, reason });
  return 'night';
}

function exile(t: Turn, seat: Seat): Step {
  t.judge('exile', `${t.label(seat)}被放逐出局。`, { seat });
  t.s.afterDeaths = 'night';
  return kill(t, [{ seat, cause: 'exile', lastWords: true }]);
}

export function explode(t: Turn, seat: Seat, raw: string, target: Seat): Step {
  const s = t.s;
  if (!t.complex) throw new GameError('WRONG_PHASE', '简单模式没有自爆');
  if (!s.alive[seat]) throw new GameError('DEAD', '你已出局，不能自爆');
  if (!isWolf(s, seat)) throw new GameError('NOT_YOUR_TURN', '只有狼人阵营可以自爆');
  if (!canExplodeIn(s.phase)) throw new GameError('WRONG_PHASE', '只有白天的发言和退水阶段可以自爆，现在不行');
  const text = sanitizeText(raw);
  const length = charCount(text);
  if (length === 0) throw new GameError('BAD_REQUEST', '自爆需要一句宣言', 'explode');
  if (length > EXPLODE_MAX) throw new GameError('TOO_LONG', `宣言有 ${length} 字，上限 ${EXPLODE_MAX} 字，请缩短后重发`, 'explode');
  if (target !== 0) {
    const options = aliveSeats(s).filter((x) => x !== seat);
    if (s.roles[seat] !== 'white_wolf_king') throw new GameError('INVALID_TARGET', '只有白狼王自爆时可以带人，请去掉目标再试', 'explode');
    if (!options.includes(target)) throw new GameError('INVALID_TARGET', `${target} 号不能选。可选目标：${options.join(' ')}，0 = 不带人`, 'explode');
  }

  const inElection = s.phase.startsWith('SHERIFF_');
  t.judge('explode', `${t.label(seat)}自爆（狼人阵营），宣言：${quote(text)}`, { seat, text, target });
  if (target !== 0) t.judge('skill', `${seat} 号发动技能，带走了 ${target} 号。`, { seat, target, cause: 'wolf_king' });
  s.afterDeaths = 'night';
  s.speech = undefined;
  s.vote = undefined;

  const deaths: Death[] = [{ seat, cause: 'explode', lastWords: false }];
  if (target !== 0) deaths.push({ seat: target, cause: 'wolf_king', lastWords: false });
  if (!inElection) return kill(t, deaths);

  // 竞选中自爆：警徽流失，照常公布昨夜死讯；昨夜死者和自爆出局的人一起结算，胜负只判一次
  loseBadge(t, '竞选中有人自爆');
  const night = nightDeaths(t);
  announceNight(t, night.map((d) => d.seat));
  return kill(t, mergeDeaths(night, deaths));
}

/** 同一人既是昨夜死者又因自爆出局：自爆者没有遗言；被带走的人保留第 1 夜死者的死因和遗言 */
function mergeDeaths(night: Death[], explosion: Death[]): Death[] {
  const merged = new Map<Seat, Death>(explosion.map((d) => [d.seat, d]));
  for (const death of night) {
    if (merged.get(death.seat)?.cause !== 'explode') merged.set(death.seat, death);
  }
  return [...merged.values()];
}
