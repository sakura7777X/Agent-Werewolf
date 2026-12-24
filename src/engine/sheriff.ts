// 警长竞选（复杂模式第 1 天，公布死讯之前）。
import { SHERIFF_WEIGHT } from './constants.ts';
import { aliveSeats, allSeats, circleFrom } from './query.ts';
import { startSpeeches } from './speech.ts';
import { GameError, type Step, type Turn } from './turn.ts';
import type { Action, Seat } from './types.ts';
import { startVote, tallyVotes } from './vote.ts';

const list = (seats: Seat[]) => seats.map((x) => `${x} 号`).join('、');

export function startElection(t: Turn): Step {
  t.s.signup = {};
  t.enter('SHERIFF_SIGNUP');
  t.judge('phase', '天亮了。公布昨夜死讯之前先竞选警长，请所有人选择是否上警。');
  return null;
}

export function sheriffAction(t: Turn, seat: Seat, choice: Extract<Action, { action: 'sheriff' }>['choice']): void {
  const s = t.s;
  if (s.phase === 'SHERIFF_SIGNUP') {
    if (choice !== 'run' && choice !== 'no') throw new GameError('BAD_REQUEST', '现在是报名阶段，请选 run（上警）或 no（不上警）', 'sheriff');
    (s.signup ??= {})[seat] = choice === 'run';
    return;
  }
  if (!s.election?.candidates.includes(seat)) throw new GameError('NOT_YOUR_TURN', '你没有上警，不用决定退水');
  if (choice !== 'stay' && choice !== 'withdraw') throw new GameError('BAD_REQUEST', '现在是退水阶段，请选 stay（留下）或 withdraw（退水）', 'sheriff');
  (s.withdraw ??= {})[seat] = choice === 'withdraw';
}

export function signupDone(t: Turn): boolean {
  return aliveSeats(t.s).every((seat) => t.s.signup?.[seat] !== undefined);
}

/** 报名结束（未表态的算不上警） */
export function closeSignup(t: Turn): Step {
  const s = t.s;
  const everyone = allSeats(s);
  const candidates = everyone.filter((seat) => s.signup?.[seat] === true);
  const voters = everyone.filter((seat) => !candidates.includes(seat));
  s.election = { candidates, withdrawn: [], voters };
  t.judge('sheriff_signup', candidates.length > 0 ? `上警名单：${list(candidates)}。` : '没有人上警。', { candidates });
  if (candidates.length === 0) return loseBadge(t, '无人上警');
  if (voters.length === 0) return loseBadge(t, '全员上警，无人能投票');
  if (candidates.length === 1) return elect(t, candidates[0] as Seat);
  startSpeeches(t, 'sheriff', circleFrom(candidates, t.rng.pick(candidates)));
  return null;
}

export function startWithdraw(t: Turn): Step {
  t.s.withdraw = {};
  t.enter('SHERIFF_WITHDRAW');
  return null;
}

export function withdrawDone(t: Turn): boolean {
  return (t.s.election?.candidates ?? []).every((seat) => t.s.withdraw?.[seat] !== undefined);
}

export function closeWithdraw(t: Turn): Step {
  const s = t.s;
  const election = s.election;
  if (!election) return 'dawn';
  election.withdrawn = election.candidates.filter((seat) => s.withdraw?.[seat] === true);
  const remaining = election.candidates.filter((seat) => !election.withdrawn.includes(seat));
  t.judge('sheriff_withdraw', election.withdrawn.length > 0 ? `退水：${list(election.withdrawn)}。` : '没有人退水。', {
    withdrawn: election.withdrawn, remaining,
  });
  if (remaining.length === 0) return loseBadge(t, '候选人全部退水');
  if (remaining.length === 1) return elect(t, remaining[0] as Seat);
  startVote(t, 'sheriff', election.voters, remaining);
  return null;
}

export function closeSheriffVote(t: Turn): Step {
  const s = t.s;
  const isPk = s.vote?.kind === 'sheriff_pk';
  const top = tallyVotes(t);
  if (top.length === 0) return loseBadge(t, '全员弃票');
  if (top.length === 1) return elect(t, top[0] as Seat);
  if (isPk) return loseBadge(t, 'PK 后仍然平票');
  if (s.election) s.election.pk = top;
  t.judge('phase', `${list(top)}平票，进入 PK 发言，之后再投一次。`);
  startSpeeches(t, 'sheriff_pk', top);
  return null;
}

export function startSheriffPkVote(t: Turn): Step {
  startVote(t, 'sheriff_pk', t.s.election?.voters ?? [], t.s.election?.pk ?? []);
  return null;
}

export function loseBadge(t: Turn, reason: string): Step {
  t.s.sheriff = null;
  t.s.sheriffLost = true;
  t.judge('sheriff_lost', `警徽流失（${reason}），本局没有警长。`, { reason });
  return 'dawn';
}

function elect(t: Turn, seat: Seat): Step {
  t.s.sheriff = seat;
  t.judge('sheriff_elected', `${t.label(seat)}当选警长，放逐投票算 ${SHERIFF_WEIGHT} 票。`, { seat });
  return 'dawn';
}
