// 每个房间一个 Durable Object：存储、闹钟、长轮询、通知。规则都在 core.ts 和引擎里。
import { DurableObject } from 'cloudflare:workers';
import type { Action, ErrorCode, RoomConfig, Seat } from '../engine/index.ts';
import { sanitizeInline, charCount } from '../engine/index.ts';
import { registryOf, type Env } from '../env.ts';
import { ROOM_GONE } from '../prompts/texts.ts';
import { buildReport } from '../report/build.ts';
import { SlidingWindow } from '../api/ratelimit.ts';
import { RoomCore, RoomError } from './core.ts';
import { newSecret, newToken, random32, sha256 } from './ids.ts';
import type { Effect, HostLive, HostOp, PlayerError, PlayerResult, RoomData, RoomPlayer } from './model.ts';
import { isAllowedWebhook, sendTelegram, sendWebhook, TurnNotifier } from './notify.ts';
import { RoomOutput, type WaitMode } from './output.ts';
import { RoomStore } from './store.ts';
import { Waiters } from './waiters.ts';

export interface CreateRoom {
  roomCode: string;
  roomId: string;
  joinKey: string;
  reportKey: string;
  origin: string;
  config: RoomConfig;
}

export interface JoinRequest {
  key: string;
  name: string;
  model?: string;
  notifyUrl?: string;
}

export interface HostError { ok: false; code: ErrorCode; message: string }

const JOIN_FAIL_LIMIT = 20;
const JOIN_LOCK_MS = 10 * 60_000;
const NAME_MAX = 16;
const MODEL_MAX = 40;
const HOST_GONE: HostError = { ok: false, code: 'NOT_FOUND', message: '房间不存在或已关闭' };

export class RoomDO extends DurableObject<Env> {
  private data: RoomData | null = null;
  private store: RoomStore;
  private readonly waiters = new Waiters();
  private readonly turns = new TurnNotifier();
  private readonly limiter = new SlidingWindow(20, 10_000);
  /** 每次变化加一，房主直播页靠它判断有没有新东西 */
  private revision = Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new RoomStore(ctx.storage.sql);
    ctx.blockConcurrencyWhile(async () => {
      this.data = this.store.load();
    });
  }

  // ---------- 房间建立与入座 ----------

  create(req: CreateRoom): void {
    if (this.data) throw new Error('房间已存在');
    const now = Date.now();
    this.store.createTables();
    this.data = {
      record: {
        ...req, status: 'LOBBY', gameNo: 0, createdAt: now, startedAt: null, finishedAt: null,
        stageEndsAt: now + req.config.lobbyTtlMinutes * 60_000, stagePausedMs: null,
        aborted: false, reportSaved: false, games: [], npcRng: 0, npcDue: {}, joinFails: 0, joinLockedUntil: 0, hiddenDelegation: {},
      },
      players: [], events: [], game: null,
    };
    this.change(() => undefined);
  }

  /** 入场说明所需的信息；邀请码不对时返回 null */
  invitation(key: string): { config: RoomConfig; origin: string } | null | 'gone' {
    if (!this.data) return 'gone';
    const { record } = this.data;
    return record.joinKey === key ? { config: record.config, origin: record.origin } : null;
  }

  async join(req: JoinRequest) {
    const roomCode = this.data?.record.roomCode;
    if (!roomCode) return this.gone();
    const token = newToken(roomCode);
    const tokenHash = await sha256(token);
    const webhookSecret = req.notifyUrl ? newSecret() : undefined;
    return this.attempt(null, (core) => {
      const { record } = core.data;
      if (core.now < record.joinLockedUntil) throw new RoomError('JOIN_LOCKED', '入座失败次数太多，请 10 分钟后再试', null);
      try {
        if (req.key !== record.joinKey) throw new RoomError('BAD_INVITE', '邀请码不对，需要完整的邀请链接', null);
        const name = sanitizeInline(req.name);
        if (charCount(name) < 1 || charCount(name) > NAME_MAX) throw new RoomError('BAD_REQUEST', `名字应为 1–${NAME_MAX} 字`, null);
        if (req.notifyUrl && !isAllowedWebhook(req.notifyUrl)) throw new RoomError('BAD_REQUEST', '通知地址只能是 https 的公网域名', null);
        const model = req.model ? [...sanitizeInline(req.model)].slice(0, MODEL_MAX).join('') : undefined;
        const player = core.addPlayer({ name, model: model || undefined, tokenHash, notifyUrl: req.notifyUrl, webhookSecret });
        return this.output(core.now).joined(player, token, webhookSecret ?? null);
      } catch (err) {
        if (err instanceof RoomError) {
          record.joinFails += 1;
          if (record.joinFails >= JOIN_FAIL_LIMIT) {
            record.joinFails = 0;
            record.joinLockedUntil = core.now + JOIN_LOCK_MS;
          }
        }
        throw err;
      }
    });
  }

  // ---------- 玩家 ----------

  async wait(tokenHash: string, cursor: number | null, timeoutMs: number, mode: WaitMode): Promise<PlayerResult> {
    const deadline = Date.now() + timeoutMs;
    let from: number | null = cursor;
    for (;;) {
      const player = this.find(tokenHash);
      if (!player) return this.data ? this.badToken() : this.gone();
      const now = Date.now();
      player.lastSeenAt = now;
      this.catchUp(now);
      from ??= player.cursor;
      const output = this.output(now);
      const result = output.waitNow(player, from, mode) ?? (now >= deadline ? output.waitTimeout(player, from) : null);
      if (result) {
        player.cursor = result.cursor;
        return result;
      }
      await this.waiters.wait(player.seat, deadline - now);
    }
  }

  state(tokenHash: string, full: boolean): PlayerResult {
    return this.read(tokenHash, (output, player) => output.state(player, full));
  }

  log(tokenHash: string, day: number | null): PlayerResult {
    return this.read(tokenHash, (output, player) => output.log(player, day));
  }

  rules(tokenHash: string): PlayerResult {
    return this.read(tokenHash, (output, player) => output.rules(player));
  }

  act(tokenHash: string, action: Action): PlayerResult {
    const player = this.guard(tokenHash);
    if (!('seat' in player)) return player;
    const output = this.output(Date.now());
    if (output.closed) return output.waitNow(player, player.cursor, 'turn') as PlayerResult;
    const readUpTo = player.cursor;
    const wasDelegated = player.delegated;
    return this.attempt(player, (core) => {
      core.runDue();
      const since = this.output(core.now).visibleCount(player);
      core.act(player, action);
      const result = this.output(core.now).acted(player, since, wasDelegated);
      player.cursor = result.cursor;
      return result;
    }, wasDelegated ? readUpTo : null);
  }

  // ---------- 房主 ----------

  async hostLive(cursor: number, timeoutMs: number, revision: number | null): Promise<(HostLive & { revision: number }) | HostError> {
    if (!this.data) return HOST_GONE;
    this.catchUp(Date.now());
    const hasNews = revision !== this.revision || (this.data?.events.at(-1)?.seq ?? 0) > cursor;
    if (!hasNews && timeoutMs > 0) await this.waiters.wait(null, timeoutMs);
    if (!this.data) return HOST_GONE;
    return { ...this.output(Date.now()).hostLive(cursor), revision: this.revision };
  }

  async hostControl(op: HostOp, seat: Seat | null): Promise<{ ok: true; token?: string } | HostError> {
    if (!this.data) return HOST_GONE;
    const token = op === 'reset_token' ? newToken(this.data.record.roomCode) : undefined;
    const tokenHash = token ? await sha256(token) : '';
    try {
      this.change((core) => {
        core.runDue();
        const needSeat = () => {
          if (seat === null) throw new RoomError('BAD_REQUEST', '缺少座位号');
          return seat;
        };
        switch (op) {
          case 'start': return core.start();
          case 'pause': return core.pause();
          case 'resume': return core.resume();
          case 'skip': return core.skip();
          case 'extend': return core.extend();
          case 'delegate': return core.setDelegated(needSeat(), true);
          case 'undelegate': return core.setDelegated(needSeat(), false);
          case 'kick': return core.kick(needSeat());
          case 'abort': return core.abort();
          case 'reset_token': {
            const player = core.player(needSeat());
            if (player.isNpc) throw new RoomError('BAD_REQUEST', 'NPC 没有令牌');
            player.tokenHash = tokenHash;
          }
        }
      });
    } catch (err) {
      if (err instanceof RoomError) return { ok: false, code: err.code, message: err.message };
      throw err;
    }
    return token ? { ok: true, token } : { ok: true };
  }

  // ---------- 时间 ----------

  override async alarm(): Promise<void> {
    if (this.data) this.change((core) => core.runDue());
  }

  /** 闹钟偶尔会晚到；有人来访时顺便把到点的事先办了 */
  private catchUp(now: number): void {
    if (!this.data) return;
    const next = new RoomCore(this.data, now, random32).nextAlarm();
    if (next !== null && next <= now) this.change((core) => core.runDue());
  }

  // ---------- 改状态的唯一通道 ----------

  /** 改内存 → 写库 → 排闹钟 → 叫醒等待者，全程同步；外部动作放到最后异步执行 */
  private change<T>(fn: (core: RoomCore) => T): T {
    const data = this.data;
    if (!data) throw new Error('房间不存在');
    const core = new RoomCore(data, Date.now(), random32);
    try {
      return fn(core);
    } catch (err) {
      // 规则拒绝是正常情况；程序错误则丢弃内存里改了一半的状态
      if (!(err instanceof RoomError)) {
        this.data = this.store.load();
        core.effects.length = 0;
      }
      throw err;
    } finally {
      this.commit(core);
    }
  }

  private commit(core: RoomCore): void {
    if (!this.data) return;
    this.store.save(this.data);
    const next = new RoomCore(this.data, core.now, random32).nextAlarm();
    void (next === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(next));
    this.revision += 1;
    this.waiters.wakeAll();
    const effects = [...core.effects, ...this.turns.collect(this.data, core.now)];
    if (effects.length > 0) this.ctx.waitUntil(this.perform(effects));
  }

  private async perform(effects: Effect[]): Promise<void> {
    for (const effect of effects) {
      try {
        await this.performOne(effect);
      } catch (err) {
        console.error(`执行 ${effect.kind} 失败`, err);
      }
    }
  }

  private async performOne(effect: Effect): Promise<void> {
    const data = this.data;
    if (!data) return;
    const { record } = data;
    switch (effect.kind) {
      case 'webhook':
        return sendWebhook(record.roomCode, effect);
      case 'telegram':
        return sendTelegram(this.env.TG_BOT_TOKEN, this.env.TG_CHAT_ID, effect.text);
      case 'index':
        return registryOf(this.env).updateRoom(record.roomCode, { status: record.status, gameNo: record.gameNo, joined: data.players.length });
      case 'save_report': {
        if (record.reportSaved) return;
        await registryOf(this.env).saveReport(record.roomId, record.roomCode, record.finishedAt ?? Date.now(), JSON.stringify(buildReport(data)));
        this.change((core) => { core.data.record.reportSaved = true; });
        await registryOf(this.env).updateRoom(record.roomCode, { status: record.status, gameNo: record.gameNo, joined: data.players.length });
        return sendTelegram(this.env.TG_BOT_TOKEN, this.env.TG_CHAT_ID,
          `房间 ${record.roomCode} 已结束，复盘报告：${record.origin}/report/${record.roomId}?k=${record.reportKey}`);
      }
      case 'destroy':
        await registryOf(this.env).closeRoom(record.roomCode, Date.now());
        this.data = null;
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.store = new RoomStore(this.ctx.storage.sql);
        this.waiters.wakeAll();
    }
  }

  // ---------- 公用 ----------

  private output(now: number): RoomOutput {
    return new RoomOutput(this.data as RoomData, now, (seat) => this.waiters.has(seat));
  }

  private find(tokenHash: string): RoomPlayer | undefined {
    return tokenHash === '' ? undefined : this.data?.players.find((p) => p.tokenHash === tokenHash);
  }

  /** 验令牌、限流、更新在线时间 */
  private guard(tokenHash: string): RoomPlayer | PlayerError {
    if (!this.data) return this.gone();
    const player = this.find(tokenHash);
    if (!player) return this.badToken();
    const now = Date.now();
    if (!this.limiter.allow(tokenHash, now)) {
      return this.failure(new RoomError('RATE_LIMITED', '请求太频繁（10 秒内最多 20 次），请等几秒再继续'));
    }
    player.lastSeenAt = now;
    return player;
  }

  private read(tokenHash: string, fn: (output: RoomOutput, player: RoomPlayer) => PlayerResult): PlayerResult {
    const player = this.guard(tokenHash);
    if (!('seat' in player)) return player;
    this.catchUp(Date.now());
    return fn(this.output(Date.now()), player);
  }

  /** 执行一次玩家发起的改动，把规则拒绝转换成错误结果 */
  private attempt<T>(player: RoomPlayer | null, fn: (core: RoomCore) => T, missedSince: number | null = null): T | PlayerError {
    try {
      return this.change(fn);
    } catch (err) {
      if (err instanceof RoomError) return this.failure(err, player, missedSince);
      throw err;
    }
  }

  private failure(err: RoomError, player: RoomPlayer | null = null, missedSince: number | null = null): PlayerError {
    return this.output(Date.now()).error(err, player, missedSince);
  }

  private badToken(): PlayerError {
    return this.failure(new RoomError('BAD_TOKEN', '令牌无效或已被重置，请向房主要新的令牌', null));
  }

  private gone(): PlayerError {
    return { ok: false, code: 'ROOM_CLOSED', message: ROOM_GONE, next: null, text: `STATUS: ROOM_CLOSED\n${ROOM_GONE}`, mustContinue: false };
  }
}
