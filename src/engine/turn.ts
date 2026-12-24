// 一次 reduce 过程中的“草稿”：可改的状态、收集到的事件、随机数、超时名单。
// 各规则模块通过它改状态和发事件；要去哪个环节由返回值 Step 决定，由 machine.ts 统一调度。
import { durationMs, PHASE_TIMING, scaled } from './constants.ts';
import type { ActionName, EngineEvent, ErrorCode, EventType, GameState, Phase, ReduceCtx, Seat, Visibility } from './types.ts';
import { Rng } from './rng.ts';

/** 接下来进入哪个环节；null 表示停在当前阶段等人行动 */
export type Step =
  | 'night' | 'witch' | 'night_end'
  | 'election' | 'dawn' | 'deaths'
  | 'day_talk' | 'exile_vote'
  | null;

export class GameError extends Error {
  readonly code: ErrorCode;
  /** 提示重试时该用的动作；不填则提示继续等待 */
  readonly retry?: ActionName;
  constructor(code: ErrorCode, message: string, retry?: ActionName) {
    super(message);
    this.code = code;
    this.retry = retry;
  }
}

export class Turn {
  readonly events: EngineEvent[] = [];
  readonly timeouts: Seat[] = [];
  readonly rng: Rng;
  readonly s: GameState;
  readonly ctx: ReduceCtx;

  constructor(s: GameState, ctx: ReduceCtx) {
    this.s = s;
    this.ctx = ctx;
    this.rng = new Rng(s.rngState);
  }

  get complex(): boolean {
    return this.ctx.config.mode === 'complex';
  }

  finish(): GameState {
    this.s.rngState = this.rng.state;
    return this.s;
  }

  label(seat: Seat): string {
    const name = this.ctx.players.find((p) => p.seat === seat)?.name ?? '';
    return `${seat} 号「${name}」`;
  }

  enter(phase: Phase): void {
    this.s.phase = phase;
    const key = PHASE_TIMING[phase];
    this.s.phaseEndsAt = this.ctx.now + (key ? durationMs(this.ctx.config, key) : 0);
  }

  /** min–max 毫秒之间的随机时刻（受测试加速影响） */
  randomMoment(range: { min: number; max: number }): number {
    return this.ctx.now + scaled(this.ctx.config, this.rng.int(range.min, range.max));
  }

  emit(type: EventType, visibility: Visibility, text: string, data: Record<string, unknown> = {}): void {
    this.events.push({ game: this.s.gameNo, day: this.s.day, phase: this.s.phase, type, visibility, data, text });
  }

  judge(type: EventType, text: string, data: Record<string, unknown> = {}): void {
    this.emit(type, 'public', `【法官】${text}`, data);
  }

  tell(seat: Seat, type: EventType, text: string, data: Record<string, unknown> = {}): void {
    this.emit(type, `seat:${seat}`, `【法官·仅你可见】${text}`, data);
  }
}
