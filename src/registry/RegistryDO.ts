// 全局唯一：房间索引、已销毁房间码（墓碑）、报告存档、登录失败计数、每日清理。
import { DurableObject } from 'cloudflare:workers';
import type { Mode } from '../engine/index.ts';
import type { Env } from '../env.ts';
import type { RoomStatus } from '../room/model.ts';
import { SlidingWindow } from '../api/ratelimit.ts';

const DAY_MS = 24 * 60 * 60_000;
export const KEEP_MS = 90 * DAY_MS;

export interface RoomIndex {
  roomCode: string;
  roomId: string;
  reportKey: string;
  mode: Mode;
  playerCount: number;
  games: number;
  status: RoomStatus;
  gameNo: number;
  joined: number;
  createdAt: number;
  closedAt: number | null;
  hasReport: boolean;
}

export type NewRoom = Pick<RoomIndex, 'roomCode' | 'roomId' | 'reportKey' | 'mode' | 'playerCount' | 'games' | 'createdAt'>;

export class RegistryDO extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  private readonly logins = new SlidingWindow(10, 10 * 60_000);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS rooms (
          room_code TEXT PRIMARY KEY, room_id TEXT NOT NULL UNIQUE, report_key TEXT NOT NULL, mode TEXT NOT NULL,
          player_count INTEGER NOT NULL, games INTEGER NOT NULL, status TEXT NOT NULL, game_no INTEGER NOT NULL,
          joined INTEGER NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS reports (room_id TEXT PRIMARY KEY, room_code TEXT NOT NULL, created_at INTEGER NOT NULL, json TEXT NOT NULL);
      `);
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + DAY_MS);
    });
  }

  /** 登记新房间；房间码 90 天内用过则返回 false */
  reserveRoom(room: NewRoom): boolean {
    const used = this.sql.exec('SELECT 1 FROM rooms WHERE room_code = ?', room.roomCode).toArray().length > 0;
    if (used) return false;
    this.sql.exec(
      `INSERT INTO rooms (room_code, room_id, report_key, mode, player_count, games, status, game_no, joined, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'LOBBY', 0, 0, ?)`,
      room.roomCode, room.roomId, room.reportKey, room.mode, room.playerCount, room.games, room.createdAt,
    );
    return true;
  }

  updateRoom(roomCode: string, patch: Pick<RoomIndex, 'status' | 'gameNo' | 'joined'>): void {
    this.sql.exec(
      'UPDATE rooms SET status = ?, game_no = ?, joined = ? WHERE room_code = ? AND closed_at IS NULL',
      patch.status, patch.gameNo, patch.joined, roomCode,
    );
  }

  /** 立墓碑：之后对这个房间码的请求都返回 410 */
  closeRoom(roomCode: string, now: number): void {
    this.sql.exec("UPDATE rooms SET status = 'CLOSED', closed_at = ? WHERE room_code = ?", now, roomCode);
  }

  isKnown(roomCode: string): boolean {
    return this.sql.exec('SELECT 1 FROM rooms WHERE room_code = ?', roomCode).toArray().length > 0;
  }

  listRooms(): RoomIndex[] {
    return this.sql.exec(`
      SELECT rooms.*, reports.room_id IS NOT NULL AS has_report
      FROM rooms LEFT JOIN reports ON reports.room_id = rooms.room_id
      ORDER BY rooms.created_at DESC LIMIT 200
    `).toArray().map((row) => ({
      roomCode: row.room_code as string,
      roomId: row.room_id as string,
      reportKey: row.report_key as string,
      mode: row.mode as Mode,
      playerCount: row.player_count as number,
      games: row.games as number,
      status: row.status as RoomStatus,
      gameNo: row.game_no as number,
      joined: row.joined as number,
      createdAt: row.created_at as number,
      closedAt: row.closed_at as number | null,
      hasReport: row.has_report === 1,
    }));
  }

  saveReport(roomId: string, roomCode: string, createdAt: number, json: string): void {
    this.sql.exec('INSERT OR REPLACE INTO reports (room_id, room_code, created_at, json) VALUES (?, ?, ?, ?)', roomId, roomCode, createdAt, json);
  }

  /** 取报告 JSON 和它的分享码（由入口层比对） */
  getReport(roomId: string): { json: string; reportKey: string } | null {
    const row = this.sql.exec(
      'SELECT reports.json, rooms.report_key FROM reports JOIN rooms ON rooms.room_id = reports.room_id WHERE reports.room_id = ?', roomId,
    ).toArray()[0];
    return row ? { json: row.json as string, reportKey: row.report_key as string } : null;
  }

  // ---------- 登录失败次数 ----------

  loginAllowed(ip: string): boolean {
    return !this.logins.isFull(ip, Date.now());
  }

  loginFailed(ip: string): void {
    this.logins.allow(ip, Date.now());
  }

  override async alarm(): Promise<void> {
    this.cleanup(Date.now());
    await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }

  cleanup(now: number): void {
    this.sql.exec('DELETE FROM reports WHERE created_at < ?', now - KEEP_MS);
    this.sql.exec('DELETE FROM rooms WHERE COALESCE(closed_at, created_at) < ?', now - KEEP_MS);
  }
}
