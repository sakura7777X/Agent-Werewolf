// HTTP 小工具：JSON 响应、错误码对应的状态码、受限大小的请求体。
import type { ErrorCode } from '../engine/index.ts';

const MAX_BODY = 16 * 1024;

const HTTP_STATUS: Record<ErrorCode, number> = {
  BAD_TOKEN: 401, BAD_INVITE: 403, NOT_FOUND: 404, ROOM_CLOSED: 410, RATE_LIMITED: 429, JOIN_LOCKED: 429,
  BAD_REQUEST: 400, INVALID_TARGET: 400, TOO_LONG: 400,
  NOT_YOUR_TURN: 409, WRONG_PHASE: 409, ALREADY_SUBMITTED: 409, DEAD: 409, PAUSED: 409,
  ROOM_FULL: 409, NAME_TAKEN: 409, JOIN_CLOSED: 409,
};

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body), { ...init, headers });
}

export function text(body: string, type = 'text/plain', init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', `${type}; charset=utf-8`);
  return new Response(body, { ...init, headers });
}

/** 成功 200；失败按错误码给状态码 */
export function reply(result: { ok: true } | { ok: false; code: ErrorCode }): Response {
  return json(result, { status: result.ok ? 200 : HTTP_STATUS[result.code] });
}

export class BodyError extends Error {}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY) throw new BodyError('请求体太大（上限 16 KB）');
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY) throw new BodyError('请求体太大（上限 16 KB）');
  if (raw.byteLength === 0) return {};
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(raw));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // 落到下面统一报错
  }
  throw new BodyError('请求体应是 JSON 对象');
}

/** 查询参数里的整数；没有则返回 null */
export function intParam(url: URL, name: string): number | null {
  const raw = url.searchParams.get(name);
  return raw !== null && /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}
