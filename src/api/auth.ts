// 房主登录：管理密码 → 7 天有效的签名 Cookie。
import type { Env } from '../env.ts';
import { hmacSha256, sha256 } from '../room/ids.ts';

const COOKIE = 'agentwolf_host';
const MAX_AGE_SEC = 7 * 24 * 60 * 60;

/** 先哈希再逐字符比对，耗时与内容无关 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** 签名密钥总是掺入管理密码：改密码后旧登录立即失效；不单独设置 SESSION_SECRET 也安全 */
function signingKey(env: Env): string {
  return `${env.SESSION_SECRET ?? ''}|${env.ADMIN_KEY ?? ''}|agentwolf-session`;
}

export async function sessionCookie(env: Env, now: number, secure: boolean): Promise<string> {
  const expires = now + MAX_AGE_SEC * 1000;
  const value = `${expires}.${await hmacSha256(signingKey(env), String(expires))}`;
  return cookie(value, MAX_AGE_SEC, secure);
}

export function clearedCookie(secure: boolean): string {
  return cookie('', 0, secure);
}

function cookie(value: string, maxAge: number, secure: boolean): string {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export async function isHost(request: Request, env: Env, now: number): Promise<boolean> {
  if (!env.ADMIN_KEY) return false;
  const raw = (request.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const [expires, signature] = raw?.slice(COOKIE.length + 1).split('.') ?? [];
  if (!expires || !signature || !(Number(expires) > now)) return false;
  return safeEqual(signature, await hmacSha256(signingKey(env), expires));
}
