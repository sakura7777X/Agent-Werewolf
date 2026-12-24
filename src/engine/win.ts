// 胜负判定。
import { ROLE_INFO } from './constants.ts';
import { aliveSeats, allSeats } from './query.ts';
import type { Camp, GameState, Role } from './types.ts';
import type { Turn } from './turn.ts';

export function judgeWinner(s: GameState): { winner: Camp; reason: string } | null {
  const alive = aliveSeats(s).map((seat) => ROLE_INFO[s.roles[seat] as Role].kind);
  // 两边同时达成判狼人胜，所以先看屠边
  if (!alive.includes('god')) return { winner: 'wolf', reason: '神职全部出局' };
  if (!alive.includes('villager')) return { winner: 'wolf', reason: '平民全部出局' };
  if (!alive.includes('wolf')) return { winner: 'good', reason: '狼人全部出局' };
  return null;
}

export function endGame(t: Turn, winner: Camp | 'draw', reason: string): void {
  const s = t.s;
  s.result = { winner, reason, endedAt: t.ctx.now };
  s.deathQueue = [];
  t.enter('GAME_OVER');
  const verdict = winner === 'draw' ? '平局' : winner === 'wolf' ? '狼人胜利' : '好人胜利';
  const identities = allSeats(s).map((seat) => `${t.label(seat)}${ROLE_INFO[s.roles[seat] as Role].name}`).join('、');
  t.judge(
    'game_over',
    `第 ${s.gameNo}/${t.ctx.config.gamesPerRoom} 局结束：${verdict}（${reason}）。身份公开：${identities}。`,
    { winner, reason, roles: { ...s.roles } },
  );
}

/** 有人死亡后调用；判定成立则结束本局并返回 true */
export function settleWinner(t: Turn): boolean {
  const verdict = judgeWinner(t.s);
  if (!verdict) return false;
  endGame(t, verdict.winner, verdict.reason);
  return true;
}
