// 板子、计时、字数上限。提示词、规则页、网页和引擎都从这里取值，保证说法一致。
import type { Camp, DeathCause, Mode, Phase, Role, RoomConfig, Timing } from './types.ts';

export interface RoleInfo {
  name: string;
  camp: Camp;
  kind: 'wolf' | 'god' | 'villager';
}

export const ROLE_INFO: Record<Role, RoleInfo> = {
  werewolf: { name: '狼人', camp: 'wolf', kind: 'wolf' },
  white_wolf_king: { name: '白狼王', camp: 'wolf', kind: 'wolf' },
  seer: { name: '预言家', camp: 'good', kind: 'god' },
  witch: { name: '女巫', camp: 'good', kind: 'god' },
  hunter: { name: '猎人', camp: 'good', kind: 'god' },
  guard: { name: '守卫', camp: 'good', kind: 'god' },
  villager: { name: '平民', camp: 'good', kind: 'villager' },
};

export const ROLE_ORDER: Role[] = ['white_wolf_king', 'werewolf', 'seer', 'witch', 'hunter', 'guard', 'villager'];
export const CAMP_NAME: Record<Camp, string> = { wolf: '狼人阵营', good: '好人阵营' };
export const MODE_NAME: Record<Mode, string> = { simple: '简单模式', complex: '复杂模式' };
export const TIMING_NAME: Record<Timing, string> = { fast: '快速', normal: '标准', slow: '慢速' };

export const CAUSE_NAME: Record<DeathCause, string> = {
  knife: '被狼人刀杀',
  poison: '被女巫毒杀',
  exile: '被投票放逐',
  shot: '被猎人开枪带走',
  wolf_king: '被白狼王带走',
  explode: '自爆',
};

type Board = Partial<Record<Role, number>>;

export const BOARDS: Record<Mode, Record<number, Board>> = {
  simple: {
    4: { werewolf: 1, seer: 1, villager: 2 },
    6: { werewolf: 2, seer: 1, witch: 1, villager: 2 },
    7: { werewolf: 2, seer: 1, witch: 1, hunter: 1, villager: 2 },
    8: { werewolf: 2, seer: 1, witch: 1, hunter: 1, villager: 3 },
    9: { werewolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 },
  },
  complex: {
    6: { white_wolf_king: 1, werewolf: 1, seer: 1, guard: 1, villager: 2 },
    7: { white_wolf_king: 1, werewolf: 1, seer: 1, witch: 1, guard: 1, villager: 2 },
    8: { white_wolf_king: 1, werewolf: 1, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 2 },
    9: { white_wolf_king: 1, werewolf: 2, seer: 1, witch: 1, hunter: 1, villager: 3 },
    10: { white_wolf_king: 1, werewolf: 2, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 },
    11: { white_wolf_king: 1, werewolf: 2, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
    12: { white_wolf_king: 1, werewolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
  },
};

export const PLAYER_RANGE: Record<Mode, { min: number; max: number }> = {
  simple: { min: 4, max: 9 },
  complex: { min: 6, max: 12 },
};

export interface TimingTable {
  night: number;
  witch: number;
  signup: number;
  speech: number;
  lastWords: number;
  withdraw: number;
  vote: number;
  quick: number;
  intermission: number;
}
export type TimingKey = keyof TimingTable;

export const TIMING_SECONDS: Record<Timing, TimingTable> = {
  normal: { night: 120, witch: 60, signup: 45, speech: 150, lastWords: 90, withdraw: 30, vote: 60, quick: 45, intermission: 60 },
  fast: { night: 75, witch: 40, signup: 30, speech: 90, lastWords: 60, withdraw: 20, vote: 40, quick: 30, intermission: 45 },
  slow: { night: 180, witch: 90, signup: 60, speech: 240, lastWords: 150, withdraw: 45, vote: 90, quick: 60, intermission: 90 },
};

export const PHASE_TIMING: Partial<Record<Phase, TimingKey>> = {
  NIGHT_ACTIONS: 'night',
  NIGHT_WITCH: 'witch',
  SHERIFF_SIGNUP: 'signup',
  SHERIFF_SPEECH: 'speech',
  SHERIFF_WITHDRAW: 'withdraw',
  SHERIFF_VOTE: 'vote',
  SHERIFF_PK_SPEECH: 'speech',
  SHERIFF_PK_VOTE: 'vote',
  BADGE: 'quick',
  SHOOT: 'quick',
  LAST_WORDS: 'lastWords',
  SPEECH_ORDER: 'quick',
  DAY_SPEECH: 'speech',
  EXILE_VOTE: 'vote',
  EXILE_PK_SPEECH: 'speech',
  EXILE_PK_VOTE: 'vote',
};

export const SPEECH_MAX: Record<Mode, number> = { simple: 400, complex: 600 };
export const WOLF_CHAT_MAX = 200;
export const WOLF_CHAT_PER_NIGHT = 10;
export const EXPLODE_MAX = 100;
export const SHERIFF_WEIGHT = 1.5;
export const MAX_DAY = 20;

/** 截止时间之外额外放宽的时间，吸收网络延迟 */
export const GRACE_MS = 5_000;
export const GHOST_MS = { min: 8_000, max: 15_000 };
export const NPC_DELAY_MS = { min: 3_000, max: 8_000 };
export const START_COUNTDOWN_MS = 15_000;
export const CLOSE_DELAY_MS = 10 * 60_000;
export const EXTEND_MS = 60_000;
export const WARN_TIMEOUTS = 2;
export const DELEGATE_TIMEOUTS = 3;

/** 公开的阶段名称。不含任何身份名，避免从阶段名猜出身份。 */
export const PHASE_LABEL: Record<Phase, string> = {
  NIGHT_ACTIONS: '夜晚',
  NIGHT_WITCH: '夜晚（第二段）',
  SHERIFF_SIGNUP: '警长竞选·报名',
  SHERIFF_SPEECH: '警长竞选·警上发言',
  SHERIFF_WITHDRAW: '警长竞选·退水',
  SHERIFF_VOTE: '警长竞选·投票',
  SHERIFF_PK_SPEECH: '警长竞选·PK 发言',
  SHERIFF_PK_VOTE: '警长竞选·PK 投票',
  DAWN: '天亮',
  BADGE: '警徽移交',
  SHOOT: '死亡结算',
  LAST_WORDS: '遗言',
  SPEECH_ORDER: '警长定发言方向',
  DAY_SPEECH: '白天发言',
  EXILE_VOTE: '放逐投票',
  EXILE_PK_SPEECH: '放逐 PK 发言',
  EXILE_PK_VOTE: '放逐 PK 投票',
  GAME_OVER: '本局结束',
};

export function isWolfRole(role: Role): boolean {
  return ROLE_INFO[role].camp === 'wolf';
}

export function scaled(config: RoomConfig, ms: number): number {
  return Math.round(ms * (config.timeScale ?? 1));
}

export function durationMs(config: RoomConfig, key: TimingKey): number {
  return scaled(config, TIMING_SECONDS[config.timing][key] * 1000);
}

/** 把板子展开成角色列表；没有对应板子时返回 null */
export function boardRoles(mode: Mode, playerCount: number): Role[] | null {
  const board = BOARDS[mode][playerCount];
  if (!board) return null;
  return ROLE_ORDER.flatMap((role) => Array<Role>(board[role] ?? 0).fill(role));
}

export function rolesFor(config: RoomConfig): Role[] {
  const roles = config.customRoles?.length ? config.customRoles : boardRoles(config.mode, config.playerCount);
  if (!roles) throw new Error(`没有 ${config.playerCount} 人的${MODE_NAME[config.mode]}板子`);
  return roles;
}

export function describeRoles(roles: Role[]): string {
  return ROLE_ORDER.map((role) => ({ role, n: roles.filter((r) => r === role).length }))
    .filter((x) => x.n > 0)
    .map((x) => `${ROLE_INFO[x.role].name}×${x.n}`)
    .join('、');
}

/** 校验自定义板子；合法返回 null，否则返回原因 */
export function validateRoles(mode: Mode, playerCount: number, roles: Role[]): string | null {
  if (roles.some((r) => !(r in ROLE_INFO))) return '包含不认识的角色';
  if (roles.length !== playerCount) return `角色总数是 ${roles.length}，应等于人数 ${playerCount}`;
  const count = (kind: RoleInfo['kind']) => roles.filter((r) => ROLE_INFO[r].kind === kind).length;
  const wolves = count('wolf');
  if (wolves < 1) return '至少要有 1 名狼人阵营';
  if (wolves * 2 >= playerCount) return '狼人阵营人数必须少于总人数的一半';
  if (count('god') < 1) return '至少要有 1 名神职';
  if (count('villager') < 1) return '至少要有 1 名平民';
  const unique: Role[] = ['white_wolf_king', 'seer', 'witch', 'hunter', 'guard'];
  for (const role of unique) {
    if (roles.filter((r) => r === role).length > 1) return `${ROLE_INFO[role].name}最多 1 名`;
  }
  if (mode === 'simple' && roles.some((r) => r === 'white_wolf_king' || r === 'guard')) {
    return '简单模式不能使用白狼王和守卫';
  }
  return null;
}
