// 把房间数据变成玩家和房主看到的结果。只读，不改任何状态。
import {
  canSee, hostView, isWolfRole, optionalPrompts, pendingFor, renderEvent, renderHeader, renderOutput,
  renderPrivate, renderSeats, ROLE_INFO, secondsLeft, viewFor,
} from '../engine/index.ts';
import type { GameEvent, Pending, Player, PlayerView, Role, Seat, Status } from '../engine/index.ts';
import { roomRules } from '../prompts/rules.ts';
import { inviteMessage, inviteUrl, keepGoing, roomClosed, ROOM_GONE } from '../prompts/texts.ts';
import { deathCauses } from '../report/deaths.ts';
import type { HostLive, PlayerError, PlayerOutput, Presence, RoomData, RoomPlayer } from './model.ts';
import type { RoomError } from './core.ts';

const MAX_EVENTS = 200;
const ONLINE_MS = 75_000;
const OFFLINE_MS = 300_000;

export type WaitMode = 'auto' | 'turn' | 'event';

export class RoomOutput {
  private readonly data: RoomData;
  private readonly now: number;
  /** 哪些座位正挂着长轮询 */
  private readonly isWaiting: (seat: Seat) => boolean;

  constructor(data: RoomData, now: number, isWaiting: (seat: Seat) => boolean) {
    this.data = data;
    this.now = now;
    this.isWaiting = isWaiting;
  }

  private get r() { return this.data.record; }

  /** 玩家能看到的托管标记：尚未公布的变化仍显示旧状态 */
  private publicPlayers(): Player[] {
    return this.data.players.map((p) => ({ ...p, delegated: this.r.hiddenDelegation[p.seat] ? !p.delegated : p.delegated }));
  }

  private get ctx() { return { now: this.now, config: this.r.config, players: this.publicPlayers() }; }

  get closed(): boolean {
    return this.r.status === 'FINISHED' || this.r.status === 'CLOSED';
  }

  private visible(player: RoomPlayer): GameEvent[] {
    return this.data.events.filter((e) => canSee(e, player.seat));
  }

  private view(player: RoomPlayer): PlayerView | null {
    return this.data.game ? viewFor(this.data.game, player.seat, this.ctx) : null;
  }

  private pending(player: RoomPlayer): Pending | null {
    const game = this.data.game;
    if (this.r.status !== 'PLAYING' || !game || game.pausedRemainingMs !== undefined) return null;
    return pendingFor(game, player.seat, this.ctx);
  }

  private stage(view: PlayerView | null): string {
    const paused = this.isPaused() ? '（暂停中）' : '';
    switch (this.r.status) {
      case 'LOBBY': return `等待入座（${this.data.players.length}/${this.r.config.playerCount}）`;
      case 'STARTING': return '人已到齐，即将开局';
      case 'INTERMISSION': return `局间休息${paused}`;
      case 'PLAYING': return `${view?.phaseLabel ?? ''}${paused}`;
      default: return '房间已关闭';
    }
  }

  private isPaused(): boolean {
    return this.r.stagePausedMs !== null || this.data.game?.pausedRemainingMs !== undefined;
  }

  private header(player: RoomPlayer, view: PlayerView | null): string {
    return renderHeader({
      roomCode: this.r.roomCode, config: this.r.config, stage: this.stage(view), gameNo: this.r.gameNo,
      me: { seat: player.seat, name: player.name }, view,
    });
  }

  private build(player: RoomPlayer, status: Status, cursor: number, parts: { events?: string[]; body?: string[] }, extra: Partial<PlayerOutput> = {}): PlayerOutput {
    const view = this.view(player);
    const pending = this.closed ? null : this.pending(player);
    const showTurn = pending !== null && status !== 'OK';
    const next = this.closed ? null : showTurn ? pending.command : 'wolf wait';
    const game = this.data.game;
    const optional = game && this.r.status === 'PLAYING' && status !== 'OK' && !this.isPaused() ? optionalPrompts(game, player.seat, this.ctx) : [];
    return {
      ok: true, status, cursor, pending, next,
      deadline: pending?.deadline ?? null,
      mustContinue: !this.closed,
      text: renderOutput({
        status, header: this.header(player, view), events: parts.events, body: parts.body,
        pending: showTurn ? pending : null, optional, next,
        keepGoing: this.closed ? undefined : keepGoing(this.r.gameNo, this.r.config.gamesPerRoom),
      }),
      ...extra,
    };
  }

  // ---------- 玩家 ----------

  /** 现在就该返回的结果；没有则为 null（继续等） */
  waitNow(player: RoomPlayer, cursor: number, mode: WaitMode): PlayerOutput | null {
    const { fresh, total } = this.fresh(player, cursor);
    const events = this.eventLines(fresh);
    if (this.closed) return this.build(player, 'ROOM_CLOSED', total, { events, body: [this.recap(player)] });
    if (this.pending(player)) return this.build(player, 'YOUR_TURN', total, { events });
    const milestone = fresh.findLast((e) => e.type === 'game_over' || e.type === 'role_card');
    if (milestone) return this.build(player, milestone.type === 'game_over' ? 'GAME_OVER' : 'NEXT_GAME', total, { events });
    const fromOthers = fresh.some((e) => e.data.seat !== player.seat);
    if (fromOthers && this.wantsEvents(player, mode)) return this.build(player, 'UPDATE', total, { events });
    return null;
  }

  waitTimeout(player: RoomPlayer, cursor: number): PlayerOutput {
    const { fresh, total } = this.fresh(player, cursor);
    return this.build(player, fresh.length > 0 ? 'UPDATE' : 'WAITING', total, {
      events: this.eventLines(fresh), body: [this.situation()],
    }, { timedOut: true });
  }

  /** auto：夜晚第一段的狼人要及时看到队友的话，其余时候只等轮到自己 */
  private wantsEvents(player: RoomPlayer, mode: WaitMode): boolean {
    if (mode !== 'auto') return mode === 'event';
    const game = this.data.game;
    return this.r.status === 'PLAYING' && game?.phase === 'NIGHT_ACTIONS' && game.alive[player.seat] === true
      && isWolfRole(game.roles[player.seat] as Role);
  }

  private fresh(player: RoomPlayer, cursor: number): { fresh: GameEvent[]; total: number } {
    const all = this.visible(player);
    return { fresh: all.slice(Math.max(0, cursor)), total: all.length };
  }

  private eventLines(events: GameEvent[]): string[] {
    const shown = events.slice(-MAX_EVENTS).map((e) => renderEvent(e));
    return events.length > MAX_EVENTS ? ['（更早的消息请用 wolf state --full 或 wolf log 查看）', ...shown] : shown;
  }

  /** 一句话说明现在在等什么 */
  private situation(): string {
    const game = this.data.game;
    if (this.isPaused()) return '房主暂停了游戏。';
    if (this.r.status === 'PLAYING' && game) {
      const waiting = this.viewWaiting();
      return `现在：${waiting ? `等 ${waiting} 行动` : '等法官推进'}，本阶段剩余 ${secondsLeft(game, this.now)} 秒。`;
    }
    if (this.r.status === 'INTERMISSION' || this.r.status === 'STARTING') {
      return `约 ${Math.max(0, Math.round(((this.r.stageEndsAt ?? this.now) - this.now) / 1000))} 秒后开始下一局。`;
    }
    return `还差 ${this.r.config.playerCount - this.data.players.length} 人入座。`;
  }

  private viewWaiting(): string {
    const game = this.data.game;
    const anyone = this.data.players[0];
    if (!game || !anyone) return '';
    if (game.phase === 'SHOOT') return '';
    const seats = viewFor(game, anyone.seat, this.ctx).waitingFor;
    return seats.map((x) => `${x} 号`).join('、');
  }

  state(player: RoomPlayer, full: boolean): PlayerOutput {
    const view = this.view(player);
    const body: string[] = ['—— 座位 ——', this.seatTable(view)];
    if (view) body.push('—— 你的信息 ——', renderPrivate(view, (seat) => this.nameOf(seat)));
    const inGame = this.visible(player).filter((e) => e.game === this.r.gameNo && e.type !== 'role_card');
    const history = full || !view ? inGame : inGame.filter((e) => e.day === view.day);
    if (history.length > 0) body.push(full ? '—— 本局经过 ——' : '—— 今天的经过 ——', ...this.eventLines(history));
    if (this.closed) body.push(this.recap(player));
    else body.push(this.situation());
    return this.build(player, this.closed ? 'ROOM_CLOSED' : 'STATE', player.cursor, { body }, { view });
  }

  private seatTable(view: PlayerView | null): string {
    const seats = view?.seats ?? this.publicPlayers().map((p) => ({
      seat: p.seat, name: p.name, alive: true, isSheriff: false, isNpc: p.isNpc, delegated: p.delegated,
    }));
    const label: Record<Presence, string> = { online: '在线', maybe: '可能掉线', offline: '掉线' };
    return renderSeats(seats, (seat) => label[this.presence(this.data.players.find((p) => p.seat === seat))]);
  }

  log(player: RoomPlayer, day: number | null): PlayerOutput {
    const target = day ?? this.data.game?.day ?? 0;
    const events = this.data.events.filter((e) => e.game === this.r.gameNo && e.day === target && e.visibility === 'public');
    const body = events.length > 0 ? events.map((e) => renderEvent(e)) : [`第 ${target} 天还没有公开消息。`];
    return this.build(player, 'STATE', player.cursor, { body: [`—— 第 ${this.r.gameNo} 局第 ${target} 天 ——`, ...body] });
  }

  rules(player: RoomPlayer): PlayerOutput {
    const card = this.visible(player).findLast((e) => e.type === 'role_card');
    const body = [roomRules(this.r.config), ...(card ? [card.text] : ['还没开局，开局后这里会有你的角色说明。'])];
    return this.build(player, 'STATE', player.cursor, { body });
  }

  joined(player: RoomPlayer, token: string, webhookSecret: string | null): PlayerOutput & { token: string; seat: Seat; roomCode: string; webhookSecret: string | null } {
    const out = this.build(player, 'OK', 0, {
      body: [
        `入座成功：临时座位 ${player.seat} 号，名字「${player.name}」。${this.r.config.seatMode === 'random' ? '开局时会重新随机排座。' : ''}`,
        '接下来一直循环：wolf wait → 按提示行动 → 再 wolf wait，直到出现 ROOM_CLOSED。',
      ],
    });
    return { ...out, token, seat: player.seat, roomCode: this.r.roomCode, webhookSecret };
  }

  /** 动作提交成功。since 是动作前本人能看到的消息条数。 */
  acted(player: RoomPlayer, since: number, wasDelegated: boolean): PlayerOutput {
    const all = this.visible(player);
    const mine = all.slice(since).filter((e) => e.visibility !== 'public');
    const body = ['已提交。', ...mine.map((e) => renderEvent(e))];
    if (!wasDelegated) return this.build(player, 'OK', player.cursor, { body });
    const missed = all.slice(player.cursor, since);
    return this.build(player, 'OK', all.length, {
      events: this.eventLines(missed),
      body: ['你刚才掉线，座位暂时由系统托管；现在已恢复由你操作，上面是你错过的消息。', ...body],
    });
  }

  private recap(player: RoomPlayer): string {
    if (this.r.gameNo === 0) return ROOM_GONE;
    const record = this.r.games.map((g) => {
      const role = ROLE_INFO[g.roles[player.seat] as Role];
      const result = g.winner === null ? '未打完' : g.winner === 'draw' ? '平局' : g.winner === role.camp ? '胜利' : '失败';
      return `第 ${g.game} 局 ${role.name}（${result}）`;
    });
    return roomClosed(this.r.config.gamesPerRoom, this.r.aborted, record);
  }

  error(err: RoomError, player: RoomPlayer | null, missedSince: number | null): PlayerError {
    const lines = ['STATUS: ERROR', `错误 ${err.code}：${err.message}`];
    if (player && missedSince !== null) {
      lines.push('你刚才掉线，座位暂时由系统托管；现在已恢复由你操作。错过的消息：', ...this.eventLines(this.visible(player).slice(missedSince)));
    }
    if (err.next) lines.push(`下一步：${err.next}`);
    return { ok: false, code: err.code, message: err.message, next: err.next, text: lines.join('\n'), mustContinue: !this.closed };
  }

  visibleCount(player: RoomPlayer): number {
    return this.visible(player).length;
  }

  // ---------- 房主 ----------

  presence(p: RoomPlayer | undefined): Presence {
    if (!p) return 'offline';
    const idle = this.now - p.lastSeenAt;
    if (p.isNpc || this.isWaiting(p.seat) || idle <= ONLINE_MS) return 'online';
    return idle <= OFFLINE_MS ? 'maybe' : 'offline';
  }

  hostLive(cursor: number): HostLive {
    const game = this.data.game;
    const r = this.r;
    const ctx = { ...this.ctx, players: this.data.players };
    const view = game ? hostView(game, ctx, deathCauses(this.data.events.filter((e) => e.game === r.gameNo))) : null;
    const url = inviteUrl(r.origin, r.roomCode, r.joinKey);
    const endsAt = r.status === 'PLAYING' && game ? game.phaseEndsAt : r.stageEndsAt;
    const remaining = game?.pausedRemainingMs ?? r.stagePausedMs ?? (endsAt === null ? null : Math.max(0, endsAt - this.now));
    return {
      ok: true,
      cursor: this.data.events.at(-1)?.seq ?? 0,
      now: this.now,
      room: {
        roomCode: r.roomCode, roomId: r.roomId, status: r.status, gameNo: r.gameNo, config: r.config, stageEndsAt: endsAt,
        paused: this.isPaused(), remainingMs: remaining, inviteUrl: url, inviteMessage: inviteMessage(r.config, url),
        reportUrl: `${r.origin}/report/${r.roomId}?k=${r.reportKey}`, reportSaved: r.reportSaved, aborted: r.aborted,
      },
      seats: this.data.players.map((p) => ({
        seat: p.seat, name: p.name, model: p.model ?? null, isNpc: p.isNpc, delegated: p.delegated,
        presence: this.presence(p), consecutiveTimeouts: p.consecutiveTimeouts,
        waiting: r.status === 'PLAYING' && (view?.waitingFor.includes(p.seat) ?? false),
      })),
      view,
      events: this.data.events.filter((e) => e.seq > cursor).map((e) => ({
        seq: e.seq, game: e.game, day: e.day, type: e.type, visibility: e.visibility, text: renderEvent(e, 'host'), ts: e.ts,
      })),
    };
  }

  private nameOf(seat: Seat): string {
    return this.data.players.find((p) => p.seat === seat)?.name ?? '';
  }
}
