// 房间的全部业务规则：入座、开局、推进、托管、局间、关房。
// 纯同步、不碰存储和网络；需要对外做的事放进 effects，由 RoomDO 在写库之后执行。
import {
  CLOSE_DELAY_MS, DELEGATE_TIMEOUTS, durationMs, extendPhase, MODE_NAME, nextWakeAt, NPC_DELAY_MS, npcDecide, npcShouldAct,
  pauseGame, pendingFor, reduce, resumeGame, Rng, scaled, setupGame, skipPhase, START_COUNTDOWN_MS, WARN_TIMEOUTS,
} from '../engine/index.ts';
import type { Action, EngineEvent, ErrorCode, GameState, ReduceCtx, ReduceResult, Seat } from '../engine/index.ts';
import { nextGameSoon } from '../prompts/texts.ts';
import type { Effect, RoomData, RoomPlayer } from './model.ts';

export class RoomError extends Error {
  readonly code: ErrorCode;
  readonly next: string | null;
  constructor(code: ErrorCode, message: string, next: string | null = 'wolf wait') {
    super(message);
    this.code = code;
    this.next = next;
  }
}

export class RoomCore {
  readonly data: RoomData;
  readonly now: number;
  readonly effects: Effect[] = [];
  private readonly random32: () => number;

  constructor(data: RoomData, now: number, random32: () => number) {
    this.data = data;
    this.now = now;
    this.random32 = random32;
  }

  private get r() { return this.data.record; }
  private get ctx(): ReduceCtx { return { now: this.now, config: this.r.config, players: this.data.players }; }

  // ---------- 大厅 ----------

  addPlayer(info: { name: string; model?: string; tokenHash: string; notifyUrl?: string; webhookSecret?: string }): RoomPlayer {
    if (this.r.status !== 'LOBBY') throw new RoomError('JOIN_CLOSED', '这个房间已经开局或正在开局，不能再入座', null);
    if (this.data.players.length >= this.r.config.playerCount) throw new RoomError('ROOM_FULL', '房间已满', null);
    const lower = info.name.toLowerCase();
    if (this.data.players.some((p) => p.name.toLowerCase() === lower)) {
      throw new RoomError('NAME_TAKEN', `名字“${info.name}”已有人用了，请换一个名字再入座`, null);
    }
    const player = this.seatPlayer({ ...info, isNpc: false });
    this.say(`【法官】「${player.name}」入座，当前 ${this.data.players.length}/${this.r.config.playerCount} 人。`);
    if (this.isFull() && this.r.config.autoStart) this.beginCountdown();
    this.effects.push({ kind: 'index' });
    return player;
  }

  private seatPlayer(info: Pick<RoomPlayer, 'name' | 'tokenHash' | 'isNpc'> & Partial<RoomPlayer>): RoomPlayer {
    const taken = new Set(this.data.players.map((p) => p.seat));
    let seat = 1;
    while (taken.has(seat)) seat += 1;
    const player: RoomPlayer = {
      delegated: false, lastSeenAt: this.now, consecutiveTimeouts: 0,
      cursor: 0, totalTimeouts: 0, everDelegated: false,
      ...info, seat,
    };
    this.data.players.push(player);
    this.data.players.sort((a, b) => a.seat - b.seat);
    return player;
  }

  kick(seat: Seat): void {
    if (this.r.status !== 'LOBBY' && this.r.status !== 'STARTING') throw new RoomError('WRONG_PHASE', '只有开局前可以踢人');
    const player = this.player(seat);
    this.data.players.splice(this.data.players.indexOf(player), 1);
    if (this.r.status === 'STARTING') {
      this.r.status = 'LOBBY';
      this.r.stageEndsAt = this.lobbyEndsAt();
    }
    this.say(`【法官】房主请「${player.name}」离座，当前 ${this.data.players.length}/${this.r.config.playerCount} 人。`);
    this.effects.push({ kind: 'index' });
  }

  private isFull(): boolean {
    return this.data.players.length === this.r.config.playerCount;
  }

  private lobbyEndsAt(): number {
    return this.r.createdAt + this.r.config.lobbyTtlMinutes * 60_000;
  }

  private beginCountdown(): void {
    this.r.status = 'STARTING';
    this.r.stageEndsAt = this.now + scaled(this.r.config, START_COUNTDOWN_MS);
    this.say(`【法官】人已到齐，${START_COUNTDOWN_MS / 1000} 秒后自动开局，请继续 wolf wait。`);
  }

  /** 房主点“立即开局” */
  start(): void {
    if (this.r.status !== 'LOBBY' && this.r.status !== 'STARTING') throw new RoomError('WRONG_PHASE', '已经开局了');
    const missing = this.r.config.playerCount - this.data.players.length;
    if (missing > 0 && !this.r.config.npcFill) throw new RoomError('WRONG_PHASE', `还差 ${missing} 人；没有勾选 NPC 补齐，不能开局`);
    for (let i = 0; i < missing; i++) this.seatNpc();
    this.startRoom();
  }

  private seatNpc(): void {
    const names = new Set(this.data.players.map((p) => p.name.toLowerCase()));
    let n = 1;
    while (names.has(`npc-${n}`)) n += 1;
    this.seatPlayer({ name: `NPC-${n}`, tokenHash: '', isNpc: true });
  }

  private startRoom(): void {
    if (this.r.config.seatMode === 'random') this.shuffleSeats();
    this.r.startedAt = this.now;
    this.r.npcRng = this.random32();
    const list = this.data.players.map((p) => `${p.seat} 号「${p.name}」`).join('、');
    this.say(`【法官】最终座位：${list}。`);
    for (const p of this.data.players) {
      this.emit([{ game: 0, day: 0, phase: 'LOBBY', type: 'seat', visibility: `seat:${p.seat}`, data: { seat: p.seat }, text: `【法官·仅你可见】你坐 ${p.seat} 号。` }]);
    }
    this.startGame();
    this.effects.push({ kind: 'telegram', text: `🐺 房间 ${this.r.roomCode} 开局了：${MODE_NAME[this.r.config.mode]}，${this.r.config.playerCount} 人，共 ${this.r.config.gamesPerRoom} 局。` });
  }

  private shuffleSeats(): void {
    const seats = new Rng(this.random32()).shuffle(this.data.players.map((p) => p.seat));
    this.data.players.forEach((p, i) => { p.seat = seats[i] as Seat; });
    this.data.players.sort((a, b) => a.seat - b.seat);
  }

  // ---------- 对局 ----------

  private startGame(): void {
    this.r.gameNo += 1;
    this.r.status = 'PLAYING';
    this.r.stageEndsAt = null;
    this.r.npcDue = {};
    const seed = this.random32();
    const result = setupGame(this.r.config, this.data.players, seed, this.r.gameNo, this.now);
    this.r.games.push({
      game: this.r.gameNo, seed, startedAt: this.now, endedAt: null, days: 1, winner: null, reason: '', roles: result.state.roles,
    });
    this.apply(result, true);
    this.effects.push({ kind: 'index' });
  }

  /** 接受引擎的一次结果。countTimeouts=false 用于房主主动跳过，不算玩家超时。 */
  private apply(result: ReduceResult, countTimeouts: boolean): void {
    const secret = this.inSecretPhase();
    this.data.game = result.state;
    this.emit(result.events);
    const summary = this.r.games.at(-1);
    if (summary) summary.days = Math.max(1, result.state.day);
    if (countTimeouts) for (const seat of result.timeouts) this.noteTimeout(this.player(seat), secret);
    this.publishDelegation();
    if (result.state.result) this.onGameOver(result.state);
    else this.scheduleNpcs(result.state);
  }

  private onGameOver(state: GameState): void {
    const outcome = state.result;
    const summary = this.r.games.at(-1);
    if (!outcome || !summary) return;
    summary.endedAt = this.now;
    summary.winner = outcome.winner;
    summary.reason = outcome.reason;
    this.r.npcDue = {};
    const verdict = outcome.winner === 'draw' ? '平局' : outcome.winner === 'wolf' ? '狼人胜利' : '好人胜利';
    this.effects.push({ kind: 'telegram', text: `房间 ${this.r.roomCode} 第 ${this.r.gameNo}/${this.r.config.gamesPerRoom} 局结束：${verdict}（${outcome.reason}）。` });
    if (this.r.gameNo >= this.r.config.gamesPerRoom) return this.finish(false);
    const pause = durationMs(this.r.config, 'intermission');
    this.r.status = 'INTERMISSION';
    this.r.stageEndsAt = this.now + pause;
    this.say(nextGameSoon(this.r.gameNo + 1, Math.round(pause / 1000)));
    this.effects.push({ kind: 'index' });
  }

  private finish(aborted: boolean): void {
    this.r.status = 'FINISHED';
    this.r.aborted = aborted;
    this.r.finishedAt = this.now;
    this.r.stagePausedMs = null;
    this.r.stageEndsAt = this.now + scaled(this.r.config, CLOSE_DELAY_MS);
    this.r.npcDue = {};
    this.say(aborted ? '【法官】房主提前结束了房间。' : `【法官】全部 ${this.r.config.gamesPerRoom} 局结束，房间已关闭。`);
    this.effects.push({ kind: 'save_report' });
  }

  /** 玩家动作。返回这次动作产生、且之前因托管而错过的信息起点。 */
  act(player: RoomPlayer, action: Action): { wasDelegated: boolean } {
    if (this.r.status === 'LOBBY' || this.r.status === 'STARTING') throw new RoomError('WRONG_PHASE', '还没开局，请先等待');
    if (this.r.status === 'INTERMISSION' || !this.data.game) throw new RoomError('WRONG_PHASE', '现在是局间休息，请等下一局开始');
    const wasDelegated = player.delegated;
    if (wasDelegated) this.undelegate(player);
    this.runDue();
    // 截止时间刚好到点时，上面的推进可能已经结束了本局
    if (!this.data.game || this.r.status !== 'PLAYING') throw new RoomError('WRONG_PHASE', '本局刚刚结束，请继续等待');
    const result = reduce(this.data.game, { kind: 'action', seat: player.seat, act: action }, this.ctx);
    if (result.error) throw new RoomError(result.error.code, result.error.message, result.error.next);
    player.consecutiveTimeouts = 0;
    this.apply(result, true);
    return { wasDelegated };
  }

  // ---------- 时间推进 ----------

  /** 处理所有已经到点的事 */
  runDue(): void {
    for (let guard = 0; guard < 500; guard++) {
      if (!this.runOne()) return;
    }
    throw new Error('推进次数过多，疑似死循环');
  }

  private runOne(): boolean {
    const due = this.r.stageEndsAt !== null && this.now >= this.r.stageEndsAt;
    switch (this.r.status) {
      case 'LOBBY':
        if (!due) return false;
        this.r.status = 'CLOSED';
        this.say('【法官】等待太久没有开局，房间已关闭。');
        this.effects.push({ kind: 'destroy' });
        return false;
      case 'STARTING':
        if (!due) return false;
        this.startRoom();
        return true;
      case 'INTERMISSION':
        if (!due) return false;
        this.startGame();
        return true;
      case 'FINISHED':
        if (!due) return false;
        if (this.r.reportSaved) this.effects.push({ kind: 'destroy' });
        else this.retryReport();
        return false;
      case 'PLAYING':
        return this.runNpc() || this.runClock();
      default:
        return false;
    }
  }

  private retryReport(): void {
    this.r.stageEndsAt = this.now + 30_000;
    this.effects.push({ kind: 'save_report' });
  }

  private runClock(): boolean {
    const game = this.data.game;
    if (!game) return false;
    const result = reduce(game, { kind: 'tick' }, this.ctx);
    const next = result.state;
    const moved = result.events.length > 0 || next.phase !== game.phase || next.phaseEndsAt !== game.phaseEndsAt;
    if (moved) this.apply(result, true);
    return moved;
  }

  // ---------- NPC 与托管 ----------

  private isBot(p: RoomPlayer): boolean {
    return p.isNpc || p.delegated;
  }

  private scheduleNpcs(game: GameState): void {
    const rng = new Rng(this.r.npcRng);
    for (const p of this.data.players) {
      if (!this.isBot(p) || !npcShouldAct(game, p.seat, this.ctx)) delete this.r.npcDue[p.seat];
      else this.r.npcDue[p.seat] ??= this.now + scaled(this.r.config, rng.int(NPC_DELAY_MS.min, NPC_DELAY_MS.max));
    }
    this.r.npcRng = rng.state;
  }

  private runNpc(): boolean {
    const game = this.data.game;
    if (!game || game.pausedRemainingMs !== undefined) return false;
    const next = Object.entries(this.r.npcDue).filter(([, at]) => at <= this.now).sort((a, b) => a[1] - b[1])[0];
    if (!next) return false;
    const seat = Number(next[0]);
    delete this.r.npcDue[seat];
    const rng = new Rng(this.r.npcRng);
    const action = npcDecide(game, seat, pendingFor(game, seat, this.ctx), rng, this.ctx);
    this.r.npcRng = rng.state;
    if (!action) return true;
    const result = reduce(game, { kind: 'action', seat, act: action }, this.ctx);
    if (result.error) throw new Error(`NPC ${seat} 号的动作被拒绝：${result.error.message}`);
    this.apply(result, true);
    return true;
  }

  /**
   * 夜间（和开枪）超时只计入总数，不计入“连续超时”：同样掉线的人里，只有特殊身份会多出夜间超时，
   * 如果因此更早被公开托管，别人就能猜出他有夜间技能。
   */
  private noteTimeout(p: RoomPlayer, secret: boolean): void {
    if (this.isBot(p)) return;
    p.totalTimeouts += 1;
    if (secret) return;
    p.consecutiveTimeouts += 1;
    if (p.consecutiveTimeouts === WARN_TIMEOUTS) {
      this.effects.push({ kind: 'telegram', text: `⚠️ 房间 ${this.r.roomCode}：${p.seat} 号「${p.name}」连续 ${WARN_TIMEOUTS} 次超时，可能掉线了。` });
    }
    if (p.consecutiveTimeouts >= DELEGATE_TIMEOUTS && this.r.config.autoDelegate) this.delegate(p);
  }

  private delegate(p: RoomPlayer): void {
    p.delegated = true;
    p.everDelegated = true;
    this.noteDelegation(p.seat, true);
  }

  private undelegate(p: RoomPlayer): void {
    p.delegated = false;
    p.consecutiveTimeouts = 0;
    delete this.r.npcDue[p.seat];
    this.noteDelegation(p.seat, false);
    this.publishDelegation();
  }

  private noteDelegation(seat: Seat, on: boolean): void {
    // 上一次变化还没公布就又变回来：相当于没发生
    if (this.r.hiddenDelegation[seat]) delete this.r.hiddenDelegation[seat];
    else this.r.hiddenDelegation[seat] = { on, secret: this.inSecretPhase() };
  }

  private inSecretPhase(): boolean {
    const phase = this.data.game?.phase;
    return this.r.status === 'PLAYING' && (phase === 'NIGHT_ACTIONS' || phase === 'NIGHT_WITCH' || phase === 'SHOOT');
  }

  /**
   * 夜里只有特殊身份才会超时或行动，立刻公布托管（或天一亮就公布）等于暴露身份。
   * 所以夜里发生的变化，等到人人都要行动的放逐投票时才公布。
   */
  private publishDelegation(): void {
    if (this.inSecretPhase()) return;
    const game = this.data.game;
    const everyoneActs = game?.phase === 'EXILE_VOTE' || game?.phase === 'GAME_OVER';
    for (const [key, change] of Object.entries(this.r.hiddenDelegation)) {
      if (change.secret && !everyoneActs) continue;
      const seat = Number(key);
      delete this.r.hiddenDelegation[seat];
      this.emit([{
        game: this.r.gameNo, day: game?.day ?? 0, phase: game?.phase ?? 'LOBBY', type: 'delegate', visibility: 'public',
        data: { seat, on: change.on },
        text: change.on ? `【法官】${seat} 号玩家暂时由系统托管。` : `【法官】${seat} 号玩家回来了，恢复自己操作。`,
      }]);
    }
  }

  // ---------- 房主操作 ----------

  pause(): void {
    if (this.r.status === 'INTERMISSION' && this.r.stageEndsAt !== null) {
      this.r.stagePausedMs = this.r.stageEndsAt - this.now;
      this.r.stageEndsAt = null;
    } else if (this.r.status === 'PLAYING' && this.data.game && this.data.game.pausedRemainingMs === undefined) {
      this.data.game = pauseGame(this.data.game, this.now);
    } else {
      throw new RoomError('WRONG_PHASE', '现在不能暂停');
    }
    this.say('【法官】房主暂停了游戏，请继续 wolf wait。');
  }

  resume(): void {
    if (this.r.status === 'INTERMISSION' && this.r.stagePausedMs !== null) {
      this.r.stageEndsAt = this.now + this.r.stagePausedMs;
      this.r.stagePausedMs = null;
    } else if (this.data.game?.pausedRemainingMs !== undefined) {
      const shift = this.now - (this.data.game.pausedAt ?? this.now);
      this.data.game = resumeGame(this.data.game, this.now);
      for (const seat of Object.keys(this.r.npcDue).map(Number)) this.r.npcDue[seat] = (this.r.npcDue[seat] as number) + shift;
    } else {
      throw new RoomError('WRONG_PHASE', '现在没有暂停');
    }
    this.say('【法官】游戏继续。');
  }

  skip(): void {
    if (this.r.status === 'INTERMISSION') {
      this.r.stagePausedMs = null;
      return this.startGame();
    }
    const game = this.data.game;
    if (this.r.status !== 'PLAYING' || !game) throw new RoomError('WRONG_PHASE', '现在没有可以跳过的阶段');
    if (game.pausedRemainingMs !== undefined) throw new RoomError('PAUSED', '请先继续游戏再跳过');
    this.say('【法官】房主跳过了当前阶段。');
    this.apply(reduce(skipPhase(game, this.ctx), { kind: 'tick' }, this.ctx), false);
  }

  extend(): void {
    if (this.r.status !== 'PLAYING' || !this.data.game) throw new RoomError('WRONG_PHASE', '现在没有可以延长的阶段');
    this.data.game = extendPhase(this.data.game, this.r.config);
    this.say('【法官】房主把当前阶段延长了 60 秒。');
  }

  setDelegated(seat: Seat, on: boolean): void {
    const p = this.player(seat);
    if (p.isNpc) throw new RoomError('BAD_REQUEST', '这个座位本来就是 NPC');
    if (this.r.status !== 'PLAYING' && this.r.status !== 'INTERMISSION') throw new RoomError('WRONG_PHASE', '开局后才能托管');
    if (p.delegated === on) return;
    if (on) this.delegate(p);
    else this.undelegate(p);
    this.publishDelegation();
    if (this.data.game && this.r.status === 'PLAYING') this.scheduleNpcs(this.data.game);
  }

  abort(): void {
    if (this.r.status === 'FINISHED' || this.r.status === 'CLOSED') throw new RoomError('WRONG_PHASE', '房间已经结束了');
    if (this.r.gameNo > 0) return this.finish(true);
    this.r.status = 'CLOSED';
    this.r.aborted = true;
    this.say('【法官】房主关闭了房间。');
    this.effects.push({ kind: 'destroy' });
  }

  // ---------- 公用 ----------

  /** 下一次需要被叫醒的时刻 */
  nextAlarm(): number | null {
    const times: number[] = [];
    if (this.r.stageEndsAt !== null) times.push(this.r.stageEndsAt);
    if (this.r.status === 'PLAYING' && this.data.game && this.data.game.pausedRemainingMs === undefined) {
      const wake = nextWakeAt(this.data.game, this.ctx);
      if (wake !== null) times.push(wake);
      times.push(...Object.values(this.r.npcDue));
    }
    return times.length > 0 ? Math.min(...times) : null;
  }

  player(seat: Seat): RoomPlayer {
    const p = this.data.players.find((x) => x.seat === seat);
    if (!p) throw new RoomError('BAD_REQUEST', `没有 ${seat} 号座位`);
    return p;
  }

  private say(text: string): void {
    const game = this.data.game;
    this.emit([{
      game: this.r.gameNo, day: game?.day ?? 0, phase: game?.phase ?? 'LOBBY', type: 'room', visibility: 'public', data: {}, text,
    }]);
  }

  private emit(events: EngineEvent[]): void {
    let seq = this.data.events.at(-1)?.seq ?? 0;
    for (const e of events) this.data.events.push({ ...e, seq: ++seq, ts: this.now });
  }
}
