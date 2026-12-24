// 房间数据与 SQLite 之间的读写。全部同步，不含业务逻辑。
import type { GameEvent, GameState } from '../engine/index.ts';
import type { RoomData, RoomPlayer, RoomRecord } from './model.ts';

export class RoomStore {
  private readonly sql: SqlStorage;
  private savedSeq = 0;

  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  createTables(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS players (
        seat INTEGER PRIMARY KEY, name TEXT NOT NULL, model TEXT, is_npc INTEGER NOT NULL, delegated INTEGER NOT NULL,
        token_hash TEXT NOT NULL, last_seen_at INTEGER NOT NULL, timeouts INTEGER NOT NULL, notify_url TEXT, webhook_secret TEXT,
        cursor INTEGER NOT NULL, total_timeouts INTEGER NOT NULL, ever_delegated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, game INTEGER NOT NULL, day INTEGER NOT NULL, phase TEXT NOT NULL, type TEXT NOT NULL,
        visibility TEXT NOT NULL, data TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL
      );
    `);
  }

  /** 没有开过房（或已销毁）时返回 null，并且不建表 */
  load(): RoomData | null {
    const exists = this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0;
    if (!exists) return null;
    const record = this.readMeta<RoomRecord>('room');
    if (!record) return null;
    const events = this.sql.exec('SELECT * FROM events ORDER BY seq').toArray().map((row) => ({
      ...row, data: JSON.parse(row.data as string) as Record<string, unknown>,
    }) as unknown as GameEvent);
    this.savedSeq = events.at(-1)?.seq ?? 0;
    return { record, players: this.readPlayers(), events, game: this.readMeta<GameState>('game') };
  }

  save(data: RoomData): void {
    this.writeMeta('room', data.record);
    this.writeMeta('game', data.game);
    this.savePlayers(data.players);
    for (const e of data.events) {
      if (e.seq <= this.savedSeq) continue;
      this.sql.exec(
        'INSERT INTO events (seq, game, day, phase, type, visibility, data, text, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        e.seq, e.game, e.day, e.phase, e.type, e.visibility, JSON.stringify(e.data), e.text, e.ts,
      );
    }
    this.savedSeq = data.events.at(-1)?.seq ?? this.savedSeq;
  }

  private lastPlayers = '';

  /** 只有真的变了才写，节省写入额度（在线时间和游标不值得单独写一次） */
  private savePlayers(players: RoomPlayer[]): void {
    const key = JSON.stringify(players.map((p) => ({ ...p, lastSeenAt: 0, cursor: 0 })));
    if (key === this.lastPlayers) return;
    this.lastPlayers = key;
    this.sql.exec('DELETE FROM players');
    for (const p of players) {
      this.sql.exec(
        `INSERT INTO players (seat, name, model, is_npc, delegated, token_hash, last_seen_at, timeouts, notify_url, webhook_secret, cursor, total_timeouts, ever_delegated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.seat, p.name, p.model ?? null, Number(p.isNpc), Number(p.delegated), p.tokenHash, p.lastSeenAt, p.consecutiveTimeouts,
        p.notifyUrl ?? null, p.webhookSecret ?? null, p.cursor, p.totalTimeouts, Number(p.everDelegated),
      );
    }
  }

  private readPlayers(): RoomPlayer[] {
    return this.sql.exec('SELECT * FROM players ORDER BY seat').toArray().map((row) => ({
      seat: row.seat as number,
      name: row.name as string,
      model: (row.model as string | null) ?? undefined,
      isNpc: row.is_npc === 1,
      delegated: row.delegated === 1,
      tokenHash: row.token_hash as string,
      lastSeenAt: row.last_seen_at as number,
      consecutiveTimeouts: row.timeouts as number,
      notifyUrl: (row.notify_url as string | null) ?? undefined,
      webhookSecret: (row.webhook_secret as string | null) ?? undefined,
      cursor: row.cursor as number,
      totalTimeouts: row.total_timeouts as number,
      everDelegated: row.ever_delegated === 1,
    }));
  }

  private readMeta<T>(key: string): T | null {
    const row = this.sql.exec('SELECT value FROM meta WHERE key = ?', key).toArray()[0];
    return row ? (JSON.parse(row.value as string) as T) : null;
  }

  private writeMeta(key: string, value: unknown): void {
    this.sql.exec('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }
}
