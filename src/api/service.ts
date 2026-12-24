// 命令行（REST）和 MCP 共用的服务函数。只做：解析令牌 → 找到房间 → 调用 → 原样返回。
import type { ErrorCode } from '../engine/index.ts';
import { registryOf, roomOf, type Env } from '../env.ts';
import { ROOM_GONE } from '../prompts/texts.ts';
import { isRoomCode, parseToken, sha256 } from '../room/ids.ts';
import type { PlayerError, PlayerResult } from '../room/model.ts';
import type { WaitMode } from '../room/output.ts';
import type { JoinRequest, RoomDO } from '../room/RoomDO.ts';
import { parseAction, type RawAction } from './actions.ts';

export const WAIT_LIMITS = { min: 1, max: 55, default: 50 };

export function failure(code: ErrorCode, message: string, next: string | null = null): PlayerError {
  const text = [`STATUS: ${code === 'ROOM_CLOSED' ? 'ROOM_CLOSED' : 'ERROR'}`, code === 'ROOM_CLOSED' ? message : `错误 ${code}：${message}`];
  if (next) text.push(`下一步：${next}`);
  return { ok: false, code, message, next, text: text.join('\n'), mustContinue: code !== 'ROOM_CLOSED' };
}

/** 房间不在了：开过的房间返回“已关闭”，从没有过的返回“不存在” */
async function missingRoom(env: Env, roomCode: string): Promise<PlayerError> {
  const known = isRoomCode(roomCode) && (await registryOf(env).isKnown(roomCode));
  return known ? failure('ROOM_CLOSED', ROOM_GONE) : failure('NOT_FOUND', '没有这个房间，请检查邀请链接是否完整');
}

export async function joinRoom(env: Env, room: string, req: JoinRequest) {
  const roomCode = room.trim().toUpperCase();
  if (!isRoomCode(roomCode)) return missingRoom(env, roomCode);
  const result = await roomOf(env, roomCode).join(req);
  return !result.ok && result.code === 'ROOM_CLOSED' ? missingRoom(env, roomCode) : result;
}

async function asPlayer(env: Env, token: string, call: (room: DurableObjectStub<RoomDO>, tokenHash: string) => Promise<PlayerResult>): Promise<PlayerResult> {
  const parsed = parseToken(token);
  if (!parsed) return failure('BAD_TOKEN', '令牌格式不对，应以 wolf_ 开头');
  return call(roomOf(env, parsed.roomCode), await sha256(token.trim()));
}

export function waitTurn(env: Env, token: string, o: { cursor: number | null; seconds: number; mode: WaitMode }) {
  const seconds = Math.min(WAIT_LIMITS.max, Math.max(WAIT_LIMITS.min, o.seconds));
  return asPlayer(env, token, async (room, hash) => room.wait(hash, o.cursor, seconds * 1000, o.mode));
}

export function getState(env: Env, token: string, full: boolean) {
  return asPlayer(env, token, async (room, hash) => room.state(hash, full));
}

export function getLog(env: Env, token: string, day: number | null) {
  return asPlayer(env, token, async (room, hash) => room.log(hash, day));
}

export function getRules(env: Env, token: string) {
  return asPlayer(env, token, async (room, hash) => room.rules(hash));
}

export async function submitAction(env: Env, token: string, raw: RawAction): Promise<PlayerResult> {
  const action = parseAction(raw);
  if (typeof action === 'string') return failure('BAD_REQUEST', action, 'wolf wait');
  return asPlayer(env, token, async (room, hash) => room.act(hash, action));
}

/** 从完整邀请链接里取出房间码和邀请码 */
export function parseInvite(raw: string): { room: string; key: string } | null {
  try {
    const url = new URL(raw.trim());
    const room = /^\/r\/([A-Za-z0-9]+)\/?$/.exec(url.pathname)?.[1];
    const key = url.searchParams.get('k');
    return room && key ? { room, key } : null;
  } catch {
    return null;
  }
}
