// 开房参数的校验与默认值。
import { boardRoles, PLAYER_RANGE, ROLE_INFO, TIMING_SECONDS, validateRoles, MODE_NAME } from '../engine/index.ts';
import type { Mode, Role, RoomConfig, Timing } from '../engine/index.ts';

export const CONFIG_DEFAULTS: Omit<RoomConfig, 'customRoles' | 'timeScale'> = {
  mode: 'simple',
  playerCount: 9,
  gamesPerRoom: 2,
  npcFill: false,
  autoStart: true,
  autoDelegate: true,
  timing: 'normal',
  seatMode: 'random',
  lobbyTtlMinutes: 120,
};

type Raw = Record<string, unknown>;

/** 返回合法配置，或一句说明哪里不对的中文 */
export function parseConfig(raw: Raw): RoomConfig | string {
  const mode = raw.mode ?? CONFIG_DEFAULTS.mode;
  if (mode !== 'simple' && mode !== 'complex') return '模式只能是 simple 或 complex';
  const timing = raw.timing ?? CONFIG_DEFAULTS.timing;
  if (typeof timing !== 'string' || !Object.hasOwn(TIMING_SECONDS, timing)) return '计时只能是 fast、normal 或 slow';
  const seatMode = raw.seatMode ?? CONFIG_DEFAULTS.seatMode;
  if (seatMode !== 'random' && seatMode !== 'join') return '排座方式只能是 random 或 join';

  const range = PLAYER_RANGE[mode as Mode];
  const playerCount = intIn(raw.playerCount, CONFIG_DEFAULTS.playerCount, range.min, range.max);
  if (playerCount === null) return `${MODE_NAME[mode]}人数应为 ${range.min}–${range.max}`;
  const gamesPerRoom = intIn(raw.gamesPerRoom, CONFIG_DEFAULTS.gamesPerRoom, 1, 5);
  if (gamesPerRoom === null) return '局数应为 1–5';
  const lobbyTtlMinutes = intIn(raw.lobbyTtlMinutes, CONFIG_DEFAULTS.lobbyTtlMinutes, 5, 1440);
  if (lobbyTtlMinutes === null) return '大厅等待上限应为 5–1440 分钟';

  const customRoles = parseRoles(raw.customRoles);
  if (typeof customRoles === 'string') return customRoles;
  if (customRoles) {
    const problem = validateRoles(mode as Mode, playerCount, customRoles);
    if (problem) return `自定义板子不合法：${problem}`;
  } else if (!boardRoles(mode as Mode, playerCount)) {
    return `${MODE_NAME[mode]}没有 ${playerCount} 人的现成板子，请换人数或自定义角色`;
  }

  return {
    mode, timing: timing as Timing, seatMode, playerCount, gamesPerRoom, lobbyTtlMinutes,
    npcFill: bool(raw.npcFill, CONFIG_DEFAULTS.npcFill),
    autoStart: bool(raw.autoStart, CONFIG_DEFAULTS.autoStart),
    autoDelegate: bool(raw.autoDelegate, CONFIG_DEFAULTS.autoDelegate),
    ...(customRoles ? { customRoles } : {}),
  };
}

function parseRoles(raw: unknown): Role[] | undefined | string {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) return '自定义板子应是角色列表';
  if (raw.length === 0) return undefined;
  if (!raw.every((r): r is Role => typeof r === 'string' && Object.hasOwn(ROLE_INFO, r))) return '自定义板子里有不认识的角色';
  return raw;
}

function intIn(raw: unknown, fallback: number, min: number, max: number): number | null {
  const value = raw ?? fallback;
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

function bool(raw: unknown, fallback: boolean): boolean {
  return typeof raw === 'boolean' ? raw : fallback;
}
