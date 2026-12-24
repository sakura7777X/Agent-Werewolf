import type { RegistryDO } from './registry/RegistryDO.ts';
import type { RoomDO } from './room/RoomDO.ts';

export interface Env {
  ROOM: DurableObjectNamespace<RoomDO>;
  REGISTRY: DurableObjectNamespace<RegistryDO>;
  ASSETS: Fetcher;
  /** 房主网页的管理密码 */
  ADMIN_KEY?: string;
  /** 可选：登录 Cookie 的签名密钥；不设置时由管理密码推导 */
  SESSION_SECRET?: string;
  TG_BOT_TOKEN?: string;
  TG_CHAT_ID?: string;
  /** 仅本地测试：把所有计时按比例缩短，如 0.05 */
  DEV_TIME_SCALE?: string;
}

export function registryOf(env: Env): DurableObjectStub<RegistryDO> {
  return env.REGISTRY.get(env.REGISTRY.idFromName('global'));
}

export function roomOf(env: Env, roomCode: string): DurableObjectStub<RoomDO> {
  return env.ROOM.get(env.ROOM.idFromName(roomCode));
}
