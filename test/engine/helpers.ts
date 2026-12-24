import { expect } from 'vitest';
import { GRACE_MS, pendingFor, reduce, setupGame } from '../../src/engine/index.ts';
import type { Action, EngineEvent, EventType, GameState, Mode, Player, ReduceCtx, Role, RoomConfig, Seat } from '../../src/engine/index.ts';

export const SHORT: Record<string, Role> = {
  狼: 'werewolf', 王: 'white_wolf_king', 预: 'seer', 女: 'witch', 猎: 'hunter', 守: 'guard', 民: 'villager',
};

export function makeConfig(mode: Mode, playerCount: number, extra: Partial<RoomConfig> = {}): RoomConfig {
  return {
    mode, playerCount, gamesPerRoom: 2, npcFill: true, autoStart: true, autoDelegate: true,
    timing: 'normal', seatMode: 'join', lobbyTtlMinutes: 120, ...extra,
  };
}

export function makePlayers(n: number): Player[] {
  return Array.from({ length: n }, (_, i) => ({
    seat: i + 1, name: `P${i + 1}`, isNpc: false, delegated: false, tokenHash: '', lastSeenAt: 0, consecutiveTimeouts: 0,
  }));
}

/** 一局可以手动推进的对局。roles 用一串字表示 1 号到 N 号的身份，如“狼狼预女民民” */
export class Game {
  s: GameState;
  now = 1_000_000;
  events: EngineEvent[] = [];
  lastTimeouts: Seat[] = [];
  readonly config: RoomConfig;
  readonly players: Player[];

  constructor(mode: Mode, roles: string, seed = 7) {
    const list = [...roles].map((c) => SHORT[c] as Role);
    this.config = makeConfig(mode, list.length, { customRoles: list });
    this.players = makePlayers(list.length);
    const r = setupGame(this.config, this.players, seed, 1, this.now);
    this.s = r.state;
    this.s.roles = Object.fromEntries(list.map((role, i) => [i + 1, role]));
    this.events.push(...r.events);
  }

  get ctx(): ReduceCtx {
    return { now: this.now, config: this.config, players: this.players };
  }

  act(seat: Seat, act: Action): this {
    const r = reduce(this.s, { kind: 'action', seat, act }, this.ctx);
    if (r.error) throw new Error(`${seat} 号 ${JSON.stringify(act)} 被拒绝：${r.error.code} ${r.error.message}`);
    this.s = r.state;
    this.events.push(...r.events);
    return this;
  }

  /** 期望被拒绝；同时检查状态没变 */
  reject(seat: Seat, act: Action, code: string): string {
    const before = structuredClone(this.s);
    const r = reduce(this.s, { kind: 'action', seat, act }, this.ctx);
    expect(r.error?.code).toBe(code);
    expect(r.state).toEqual(before);
    expect(r.events).toEqual([]);
    return r.error?.message ?? '';
  }

  /** 快进 ms 后 tick 一次 */
  wait(ms: number): this {
    this.now += ms;
    const r = reduce(this.s, { kind: 'tick' }, this.ctx);
    this.s = r.state;
    this.lastTimeouts = r.timeouts;
    this.events.push(...r.events);
    return this;
  }

  /** 等到当前阶段超时 */
  timeout(): this {
    return this.wait(this.s.phaseEndsAt + GRACE_MS - this.now);
  }

  pending(seat: Seat) {
    return pendingFor(this.s, seat, this.ctx);
  }

  night(seat: Seat, target: Seat) { return this.act(seat, { action: 'night', target }); }
  vote(seat: Seat, target: Seat) { return this.act(seat, { action: 'vote', target }); }
  speak(seat: Seat, text = '过') { return this.act(seat, { action: 'speak', text }); }
  sheriff(seat: Seat, choice: 'run' | 'no' | 'stay' | 'withdraw') { return this.act(seat, { action: 'sheriff', choice }); }

  /** 夜晚：所有狼人刀 knife，其余默认（超时） */
  passNight(knife: Seat, opts: { guard?: Seat; seer?: Seat; witch?: Extract<Action, { action: 'witch' }> } = {}): this {
    for (const [seat, role] of this.seated().filter(([x]) => this.s.alive[x])) {
      if (role === 'guard' && opts.guard !== undefined) this.night(seat, opts.guard);
      if (role === 'seer' && opts.seer !== undefined) this.night(seat, opts.seer);
      if (role === 'werewolf' || role === 'white_wolf_king') {
        if (this.s.night.knife === undefined) this.night(seat, knife);
      }
    }
    if (this.s.phase === 'NIGHT_ACTIONS') this.timeout();
    if (this.s.phase === 'NIGHT_WITCH') {
      const witch = this.seated().find(([, r]) => r === 'witch')?.[0];
      if (opts.witch && witch) this.act(witch, opts.witch);
      else this.timeout();
    }
    return this;
  }

  /** 警长竞选：指定谁上警，直接推进到报名结束 */
  signup(...runners: Seat[]): this {
    for (const seat of Object.keys(this.s.roles).map(Number)) this.sheriff(seat, runners.includes(seat) ? 'run' : 'no');
    return this;
  }

  /** 当前轮流发言阶段全部说“过” */
  talk(): this {
    const phase = this.s.phase;
    while (this.s.phase === phase && this.s.speech) this.speak(this.s.speech.order[this.s.speech.idx] as Seat);
    return this;
  }

  /** 所有投票人投票；不在表里的弃票 */
  ballots(map: Record<Seat, Seat>): this {
    for (const voter of [...(this.s.vote?.voters ?? [])]) this.vote(voter, map[voter] ?? 0);
    return this;
  }

  /** 走完遗言等死亡结算（全部默认） */
  settle(): this {
    while (['BADGE', 'SHOOT', 'LAST_WORDS'].includes(this.s.phase)) this.timeout();
    return this;
  }

  dead(): Seat[] {
    return this.seated().filter(([seat]) => !this.s.alive[seat]).map(([seat]) => seat);
  }

  of(type: EventType): EngineEvent[] {
    return this.events.filter((e) => e.type === type);
  }

  last(type: EventType): EngineEvent {
    const found = this.of(type).at(-1);
    if (!found) throw new Error(`没有 ${type} 事件`);
    return found;
  }

  private seated(): [Seat, Role][] {
    return Object.entries(this.s.roles)
      .map(([seat, role]) => [Number(seat), role]);
  }
}
