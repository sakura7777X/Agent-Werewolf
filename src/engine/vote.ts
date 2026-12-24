// 投票：警长投票、放逐投票及两种 PK 投票共用。
import { SHERIFF_WEIGHT } from './constants.ts';
import { GameError, type Turn } from './turn.ts';
import type { GameState, Phase, Seat, VoteKind } from './types.ts';

const PHASE_OF: Record<VoteKind, Phase> = {
  sheriff: 'SHERIFF_VOTE',
  sheriff_pk: 'SHERIFF_PK_VOTE',
  exile: 'EXILE_VOTE',
  exile_pk: 'EXILE_PK_VOTE',
};

const TITLE: Record<VoteKind, string> = {
  sheriff: '警长投票',
  sheriff_pk: '警长 PK 投票',
  exile: '放逐投票',
  exile_pk: '放逐 PK 投票',
};

export function startVote(t: Turn, kind: VoteKind, voters: Seat[], candidates: Seat[]): void {
  t.s.vote = { kind, voters, candidates, ballots: {} };
  t.enter(PHASE_OF[kind]);
}

/** 某个投票人能投的座位（不含弃票） */
export function voteTargets(s: GameState, seat: Seat): Seat[] {
  return (s.vote?.candidates ?? []).filter((x) => x !== seat);
}

export function castVote(t: Turn, seat: Seat, target: Seat): void {
  const vote = t.s.vote;
  if (!vote?.voters.includes(seat)) throw new GameError('NOT_YOUR_TURN', '这一轮你没有投票权，等结果即可');
  const options = voteTargets(t.s, seat);
  if (target !== 0 && !options.includes(target)) {
    const why = target === seat ? '不能投自己' : `${target} 号不能投`;
    throw new GameError('INVALID_TARGET', `${why}。可选目标：${options.join(' ')}，0 = 弃票`, 'vote');
  }
  vote.ballots[seat] = target;
}

export function allVoted(s: GameState): boolean {
  return s.vote !== undefined && s.vote.voters.every((v) => s.vote?.ballots[v] !== undefined);
}

/** 公布明细并返回得票最高者；全员弃票时返回空列表 */
export function tallyVotes(t: Turn): Seat[] {
  const s = t.s;
  const vote = s.vote;
  if (!vote) return [];
  const isExile = vote.kind === 'exile' || vote.kind === 'exile_pk';
  const weight = (seat: Seat) => (isExile && s.sheriff === seat ? SHERIFF_WEIGHT : 1);
  const tally = new Map<Seat, number>();
  for (const voter of vote.voters) {
    vote.ballots[voter] ??= 0;
    const target = vote.ballots[voter];
    if (target !== 0) tally.set(target, (tally.get(target) ?? 0) + weight(voter));
  }
  const ranked = [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const lines = ranked.map(([target, n]) => {
    const from = vote.voters.filter((v) => vote.ballots[v] === target);
    return `${target} 号 ${n} 票（${from.map((v) => `${v} 号`).join('、')}）`;
  });
  const abstained = vote.voters.filter((v) => vote.ballots[v] === 0);
  if (abstained.length > 0) lines.push(`弃票：${abstained.map((v) => `${v} 号`).join('、')}`);
  t.judge('vote_result', `${TITLE[vote.kind]}结果——${lines.join('；')}。`, {
    kind: vote.kind,
    voters: vote.voters,
    candidates: vote.candidates,
    ballots: { ...vote.ballots },
    tally: Object.fromEntries(tally),
    sheriff: isExile ? s.sheriff : null,
  });
  const top = ranked[0]?.[1];
  return ranked.filter(([, n]) => n === top).map(([seat]) => seat).sort((a, b) => a - b);
}
