// 引擎的数据类型。只描述数据，不含任何逻辑。

export type Mode = 'simple' | 'complex';
export type Role = 'werewolf' | 'white_wolf_king' | 'villager' | 'seer' | 'witch' | 'hunter' | 'guard';
export type Camp = 'wolf' | 'good';
export type Timing = 'fast' | 'normal' | 'slow';
/** 1..N；0 表示“不选” */
export type Seat = number;

export interface RoomConfig {
  mode: Mode;
  playerCount: number;
  gamesPerRoom: number;
  npcFill: boolean;
  autoStart: boolean;
  autoDelegate: boolean;
  timing: Timing;
  seatMode: 'random' | 'join';
  customRoles?: Role[];
  lobbyTtlMinutes: number;
  /** 仅供本地测试加速：所有时长乘以这个数。线上不设置，等于 1。 */
  timeScale?: number;
}

export interface Player {
  seat: Seat;
  name: string;
  model?: string;
  isNpc: boolean;
  /** 暂由 NPC 托管 */
  delegated: boolean;
  tokenHash: string;
  lastSeenAt: number;
  consecutiveTimeouts: number;
  notifyUrl?: string;
  webhookSecret?: string;
}

export type Phase =
  | 'NIGHT_ACTIONS' | 'NIGHT_WITCH'
  | 'SHERIFF_SIGNUP' | 'SHERIFF_SPEECH' | 'SHERIFF_WITHDRAW' | 'SHERIFF_VOTE'
  | 'SHERIFF_PK_SPEECH' | 'SHERIFF_PK_VOTE'
  | 'DAWN' | 'BADGE' | 'SHOOT' | 'LAST_WORDS'
  | 'SPEECH_ORDER' | 'DAY_SPEECH' | 'EXILE_VOTE' | 'EXILE_PK_SPEECH' | 'EXILE_PK_VOTE'
  | 'GAME_OVER';

export type DeathCause = 'knife' | 'poison' | 'exile' | 'shot' | 'wolf_king' | 'explode';

export interface DeathItem {
  seat: Seat;
  cause: DeathCause;
  day: number;
  lastWords: boolean;
  stage: 'badge' | 'shoot' | 'words' | 'done';
}

export type NightRole = 'guard' | 'seer' | 'witch';
export type SpeechKind = 'sheriff' | 'sheriff_pk' | 'day' | 'exile_pk';
export type VoteKind = 'sheriff' | 'sheriff_pk' | 'exile' | 'exile_pk';

export interface NightState {
  /** 0 = 空刀 */
  wolfVotes: Record<Seat, Seat>;
  wolfChatCount: Record<Seat, number>;
  guardTarget?: Seat;
  seerTarget?: Seat;
  /** 定刀结果，0 = 空刀 */
  knife?: Seat;
  witch?: { choice: 'save' | 'poison' | 'none'; target?: Seat };
  /** 已死或无事可做的角色的“假提交”时间 */
  ghostDoneAt: Partial<Record<NightRole, number>>;
  /** 夜晚结算出的死者，天亮时才生效 */
  deaths?: { seat: Seat; cause: DeathCause }[];
}

export interface GameState {
  gameNo: number;
  seed: number;
  rngState: number;
  roles: Record<Seat, Role>;
  alive: Record<Seat, boolean>;
  day: number;
  phase: Phase;
  phaseEndsAt: number;
  pausedRemainingMs?: number;
  pausedAt?: number;
  sheriff: Seat | null;
  sheriffLost: boolean;
  witch: { antidote: boolean; poison: boolean };
  guardLast: Seat | null;
  hunterCanShoot: boolean;
  seerChecks: { day: number; target: Seat; isWolf: boolean }[];
  night: NightState;
  election?: { candidates: Seat[]; withdrawn: Seat[]; voters: Seat[]; pk?: Seat[] };
  speech?: { kind: SpeechKind; order: Seat[]; idx: number };
  vote?: { kind: VoteKind; voters: Seat[]; candidates: Seat[]; ballots: Record<Seat, Seat> };
  signup?: Record<Seat, boolean>;
  withdraw?: Record<Seat, boolean>;
  deathQueue: DeathItem[];
  afterDeaths: 'day_speech' | 'night';
  todayDeaths: Seat[];
  result?: { winner: Camp | 'draw'; reason: string; endedAt: number };
}

export type Action =
  | { action: 'speak'; text: string }
  | { action: 'vote' | 'night' | 'shoot' | 'badge'; target: Seat }
  | { action: 'witch'; choice: 'save' | 'poison' | 'none'; target?: Seat }
  | { action: 'wolf_chat'; text: string }
  | { action: 'sheriff'; choice: 'run' | 'no' | 'stay' | 'withdraw' }
  | { action: 'order'; choice: 'up' | 'down' }
  | { action: 'explode'; text: string; target?: Seat };

export type ActionName = Action['action'];

export type Input =
  | { kind: 'action'; seat: Seat; act: Action }
  | { kind: 'tick' };

export interface ReduceCtx {
  now: number;
  config: RoomConfig;
  players: Player[];
}

export type Visibility = 'public' | 'wolves' | `seat:${number}` | 'host';

export type EventType =
  | 'room' | 'seat' | 'delegate' | 'timeout'
  | 'game_start' | 'role_card' | 'phase' | 'game_over'
  | 'wolf_chat' | 'wolf_vote' | 'knife' | 'guard' | 'seer_result' | 'witch_info' | 'witch' | 'night_result'
  | 'sheriff_signup' | 'sheriff_withdraw' | 'sheriff_elected' | 'sheriff_lost' | 'badge'
  | 'speech' | 'vote_result' | 'speech_order' | 'exile' | 'deaths'
  | 'explode' | 'skill' | 'skill_pass';

export interface GameEvent {
  /** 房间内单调递增 */
  seq: number;
  game: number;
  /** 夜晚属于其后的那一天编号 */
  day: number;
  phase: Phase | 'LOBBY';
  type: EventType;
  visibility: Visibility;
  /** visibility 为 wolves 时带 audience：当时存活、能看到这条消息的狼人座位 */
  data: Record<string, unknown>;
  /** 渲染好的中文 */
  text: string;
  ts: number;
}

export type EngineEvent = Omit<GameEvent, 'seq' | 'ts'>;

export type ErrorCode =
  | 'BAD_TOKEN' | 'ROOM_CLOSED' | 'NOT_YOUR_TURN' | 'WRONG_PHASE' | 'INVALID_TARGET'
  | 'ALREADY_SUBMITTED' | 'TOO_LONG' | 'DEAD' | 'PAUSED' | 'RATE_LIMITED'
  // 入座与格式类错误（方案未列出，见 DECISIONS.md）
  | 'BAD_REQUEST' | 'BAD_INVITE' | 'ROOM_FULL' | 'NAME_TAKEN' | 'JOIN_CLOSED' | 'JOIN_LOCKED' | 'NOT_FOUND';

export interface ActionError {
  code: ErrorCode;
  message: string;
  next: string;
}

export interface ReduceResult {
  state: GameState;
  events: EngineEvent[];
  error?: ActionError;
  /** 下一次需要 tick 的时间；本局结束或暂停时为 null */
  nextWakeAt: number | null;
  /** 本次因超时而被按默认处理的座位 */
  timeouts: Seat[];
}

export type OptionalAction = 'wolf_chat' | 'explode';

export interface Pending {
  action: ActionName;
  /** 简短动作名，如“白天发言” */
  label: string;
  prompt: string;
  options?: Seat[] | string[];
  /** 建议直接照抄的命令 */
  command: string;
  deadline: number;
  alsoAllowed?: OptionalAction[];
}
