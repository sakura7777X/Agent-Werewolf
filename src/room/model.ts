// 房间层的数据结构。
import type { Camp, GameEvent, GameState, HostView, Pending, Player, PlayerView, Role, RoomConfig, Seat, Status, ErrorCode } from '../engine/index.ts';

export type RoomStatus = 'LOBBY' | 'STARTING' | 'PLAYING' | 'INTERMISSION' | 'FINISHED' | 'CLOSED';

export interface GameSummary {
  game: number;
  seed: number;
  startedAt: number;
  endedAt: number | null;
  days: number;
  winner: Camp | 'draw' | null;
  reason: string;
  roles: Record<Seat, Role>;
}

export interface RoomRecord {
  roomCode: string;
  roomId: string;
  joinKey: string;
  reportKey: string;
  origin: string;
  config: RoomConfig;
  status: RoomStatus;
  gameNo: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** 大厅关闭、倒计时开局、局间结束、销毁房间的时刻 */
  stageEndsAt: number | null;
  /** 局间休息被暂停时剩余的毫秒 */
  stagePausedMs: number | null;
  aborted: boolean;
  reportSaved: boolean;
  games: GameSummary[];
  npcRng: number;
  /** 每个 NPC 或托管座位的下一次行动时刻 */
  npcDue: Record<Seat, number>;
  joinFails: number;
  joinLockedUntil: number;
  /** 还没公布的托管变化；secret 表示发生在夜里，要晚些再公布，否则会暴露谁有夜间技能 */
  hiddenDelegation: Record<Seat, { on: boolean; secret: boolean }>;
}

export interface RoomPlayer extends Player {
  /** 该玩家已读到第几条（按他可见的消息计数） */
  cursor: number;
  totalTimeouts: number;
  everDelegated: boolean;
}

export interface RoomData {
  record: RoomRecord;
  players: RoomPlayer[];
  events: GameEvent[];
  game: GameState | null;
}

export type Presence = 'online' | 'maybe' | 'offline';

export interface PlayerOutput {
  ok: true;
  status: Status;
  cursor: number;
  text: string;
  pending: Pending | null;
  deadline: number | null;
  next: string | null;
  mustContinue: boolean;
  /** 因等待超时而返回；命令行据此决定是否继续等 */
  timedOut?: boolean;
  view?: PlayerView | null;
}

export interface PlayerError {
  ok: false;
  code: ErrorCode;
  message: string;
  next: string | null;
  text: string;
  mustContinue: boolean;
}

export type PlayerResult = PlayerOutput | PlayerError;

export interface HostSeat {
  seat: Seat;
  name: string;
  model: string | null;
  isNpc: boolean;
  delegated: boolean;
  presence: Presence;
  consecutiveTimeouts: number;
  /** 正在等他行动 */
  waiting: boolean;
}

export interface HostLive {
  ok: true;
  cursor: number;
  now: number;
  room: {
    roomCode: string; roomId: string; status: RoomStatus; gameNo: number; config: RoomConfig; stageEndsAt: number | null;
    paused: boolean; remainingMs: number | null; inviteUrl: string; inviteMessage: string; reportUrl: string; reportSaved: boolean; aborted: boolean;
  };
  seats: HostSeat[];
  view: HostView | null;
  events: { seq: number; game: number; day: number; type: string; visibility: string; text: string; ts: number }[];
}

export type HostOp =
  | 'start' | 'pause' | 'resume' | 'skip' | 'extend' | 'delegate' | 'undelegate' | 'reset_token' | 'kick' | 'abort';

/** 需要在写库之后执行的外部动作 */
export type Effect =
  | { kind: 'webhook'; seat: Seat; url: string; secret: string; action: string; deadline: number }
  | { kind: 'telegram'; text: string }
  | { kind: 'index' }
  | { kind: 'save_report' }
  | { kind: 'destroy' };
