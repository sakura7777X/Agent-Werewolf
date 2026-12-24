// 发牌与开局；以及大厅阶段的随机排座。
import { rolesFor, describeRoles, CAMP_NAME, ROLE_INFO } from './constants.ts';
import { startNight } from './night.ts';
import { nextWakeAt } from './clock.ts';
import { teammateLabels } from './pending.ts';
import { allSeats } from './query.ts';
import { Rng } from './rng.ts';
import { Turn } from './turn.ts';
import type { GameState, Player, ReduceResult, Role, RoomConfig, Seat } from './types.ts';
import { roleCard } from '../prompts/role-cards.ts';

/** 按板子发牌并进入第 1 夜。与 reduce 一样返回状态、事件和下次唤醒时间。 */
export function setupGame(config: RoomConfig, players: Player[], seed: number, gameNo: number, now: number): ReduceResult {
  const rng = new Rng(seed | 0);
  const seats = players.map((p) => p.seat).sort((a, b) => a - b);
  const deck = rng.shuffle(rolesFor(config));
  if (deck.length !== seats.length) throw new Error(`角色 ${deck.length} 张，玩家 ${seats.length} 人，数量不一致`);
  const roles: Record<Seat, Role> = {};
  const alive: Record<Seat, boolean> = {};
  seats.forEach((seat, i) => {
    roles[seat] = deck[i] as Role;
    alive[seat] = true;
  });

  const state: GameState = {
    gameNo, seed, rngState: rng.state, roles, alive,
    day: 0, phase: 'DAWN', phaseEndsAt: now,
    sheriff: null, sheriffLost: false,
    witch: { antidote: deck.includes('witch'), poison: deck.includes('witch') },
    guardLast: null, hunterCanShoot: true, seerChecks: [],
    night: { wolfVotes: {}, wolfChatCount: {}, ghostDoneAt: {} },
    deathQueue: [], afterDeaths: 'day_speech', todayDeaths: [],
  };

  const ctx = { now, config, players };
  const t = new Turn(state, ctx);
  t.judge('game_start', `第 ${gameNo}/${config.gamesPerRoom} 局开始，共 ${seats.length} 人：${describeRoles(deck)}。身份已私发给每个人。`, {
    board: describeRoles(deck), seed,
  });
  for (const seat of allSeats(state)) dealCard(t, seat);
  startNight(t);
  const next = t.finish();
  return { state: next, events: t.events, nextWakeAt: nextWakeAt(next, ctx), timeouts: [] };
}

function dealCard(t: Turn, seat: Seat): void {
  const role = t.s.roles[seat] as Role;
  const info = ROLE_INFO[role];
  const name = t.ctx.players.find((p) => p.seat === seat)?.name ?? '';
  t.emit('role_card', `seat:${seat}`, roleCard({
    role, seat, name,
    game: t.s.gameNo,
    games: t.ctx.config.gamesPerRoom,
    roleName: info.name,
    campName: CAMP_NAME[info.camp],
    mode: t.ctx.config.mode,
    teammates: teammateLabels(t.s, seat, t.ctx),
  }), { seat, role });
}
