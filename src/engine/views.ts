// 各视角能看到什么（方案第 6 节）。所有对外输出都必须从这里取数据。
import { PHASE_LABEL, ROLE_INFO } from './constants.ts';
import { allSeats, aliveWolves, currentSpeaker, isWolf, seatsWithTodo, wolfSeats } from './query.ts';
import type { Camp, DeathCause, GameEvent, GameState, Phase, ReduceCtx, Role, Seat } from './types.ts';

export interface SeatInfo {
  seat: Seat;
  name: string;
  alive: boolean;
  isSheriff: boolean;
  isNpc: boolean;
  delegated: boolean;
  /** 仅本局结束后或房主视角才有 */
  role?: Role;
}

export interface PublicView {
  gameNo: number;
  day: number;
  /** 猎人开枪阶段对外只说“死亡结算”，不写是谁 */
  phase: Phase | 'DEATH_RESOLVE';
  phaseLabel: string;
  deadline: number;
  paused: boolean;
  /** 正在等谁；夜晚和开枪阶段不公开 */
  waitingFor: Seat[];
  seats: SeatInfo[];
  sheriff: Seat | null;
  sheriffLost: boolean;
  speechOrder: Seat[] | null;
  result: GameState['result'] | null;
}

export interface WolvesView {
  teammates: { seat: Seat; role: Role; alive: boolean }[];
  /** 今晚每个狼人的投刀；出局后看不到新的 */
  votes: Record<Seat, Seat> | null;
  knife: Seat | null;
}

export interface PlayerView extends PublicView {
  me: { seat: Seat; role: Role; camp: Camp; alive: boolean };
  wolves?: WolvesView;
  seer?: { checks: GameState['seerChecks'] };
  witch?: { antidote: boolean; poison: boolean; knife: Seat | null };
  guard?: { last: Seat | null };
}

export interface HostView extends PublicView {
  night: GameState['night'];
  potions: GameState['witch'];
  seerChecks: GameState['seerChecks'];
  guardLast: Seat | null;
  deaths: Record<Seat, DeathCause>;
}

const SECRET_PHASES: ReadonlySet<Phase> = new Set(['NIGHT_ACTIONS', 'NIGHT_WITCH', 'SHOOT']);

export function publicView(s: GameState, ctx: ReduceCtx): PublicView {
  const secret = SECRET_PHASES.has(s.phase);
  return {
    gameNo: s.gameNo,
    day: s.day,
    phase: s.phase === 'SHOOT' ? 'DEATH_RESOLVE' : s.phase,
    phaseLabel: PHASE_LABEL[s.phase],
    deadline: s.phaseEndsAt,
    paused: s.pausedRemainingMs !== undefined,
    waitingFor: secret ? [] : seatsWithTodo(s),
    seats: allSeats(s).map((seat) => {
      const player = ctx.players.find((p) => p.seat === seat);
      return {
        seat,
        name: player?.name ?? '',
        alive: s.alive[seat] === true,
        isSheriff: s.sheriff === seat,
        isNpc: player?.isNpc ?? false,
        delegated: player?.delegated ?? false,
        ...(s.result ? { role: s.roles[seat] as Role } : {}),
      };
    }),
    sheriff: s.sheriff,
    sheriffLost: s.sheriffLost,
    speechOrder: currentSpeaker(s) === null ? null : (s.speech?.order ?? null),
    result: s.result ?? null,
  };
}

export function wolvesView(s: GameState, seat: Seat): WolvesView {
  const live = s.alive[seat] === true && s.phase === 'NIGHT_ACTIONS';
  return {
    teammates: wolfSeats(s).filter((x) => x !== seat).map((x) => ({ seat: x, role: s.roles[x] as Role, alive: s.alive[x] === true })),
    votes: live ? pickVotes(s) : null,
    knife: live ? (s.night.knife ?? null) : null,
  };
}

function pickVotes(s: GameState): Record<Seat, Seat> {
  return Object.fromEntries(aliveWolves(s).flatMap((x) => (s.night.wolfVotes[x] === undefined ? [] : [[x, s.night.wolfVotes[x]]])));
}

export function viewFor(s: GameState, seat: Seat, ctx: ReduceCtx): PlayerView {
  const role = s.roles[seat] as Role;
  const alive = s.alive[seat] === true;
  const base: PlayerView = {
    ...publicView(s, ctx),
    ...(s.phase === 'SHOOT' && s.deathQueue[0]?.seat === seat ? { phase: 'SHOOT', phaseLabel: '猎人开枪', waitingFor: [seat] } : {}),
    me: { seat, role, camp: ROLE_INFO[role].camp, alive },
  };
  if (isWolf(s, seat)) return { ...base, wolves: wolvesView(s, seat) };
  if (role === 'seer') return { ...base, seer: { checks: s.seerChecks } };
  if (role === 'witch') {
    const seesKnife = alive && s.phase === 'NIGHT_WITCH' && s.witch.antidote;
    return { ...base, witch: { ...s.witch, knife: seesKnife ? (s.night.knife ?? 0) : null } };
  }
  if (role === 'guard') return { ...base, guard: { last: s.guardLast } };
  return base;
}

export function hostView(s: GameState, ctx: ReduceCtx, deaths: Record<Seat, DeathCause>): HostView {
  const base = publicView(s, ctx);
  return {
    ...base,
    phase: s.phase,
    waitingFor: seatsWithTodo(s),
    seats: base.seats.map((x) => ({ ...x, role: s.roles[x.seat] as Role })),
    night: s.night,
    potions: s.witch,
    seerChecks: s.seerChecks,
    guardLast: s.guardLast,
    deaths,
  };
}

/** 某个座位能不能看到这条事件 */
export function canSee(event: Pick<GameEvent, 'visibility' | 'data'>, seat: Seat): boolean {
  if (event.visibility === 'public') return true;
  if (event.visibility === 'host') return false;
  if (event.visibility === 'wolves') return Array.isArray(event.data.audience) && event.data.audience.includes(seat);
  return event.visibility === `seat:${seat}`;
}

