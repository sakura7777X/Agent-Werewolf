// 房主接口：登录、开房、直播、控制、报告。
import { registryOf, roomOf, type Env } from '../env.ts';
import { inviteMessage, inviteUrl } from '../prompts/texts.ts';
import { reportMarkdown } from '../report/markdown.ts';
import type { Report } from '../report/types.ts';
import { parseConfig } from '../room/config.ts';
import { isRoomCode, newJoinKey, newRoomCode, newSecret } from '../room/ids.ts';
import type { HostOp } from '../room/model.ts';
import { clearedCookie, isHost, safeEqual, sessionCookie } from './auth.ts';
import { intParam, json, readJson, reply, text } from './http.ts';

const HOST_OPS: ReadonlySet<string> = new Set<HostOp>([
  'start', 'pause', 'resume', 'skip', 'extend', 'delegate', 'undelegate', 'reset_token', 'kick', 'abort',
]);
const LIVE_WAIT_MAX_SEC = 25;

const fail = (status: number, code: string, message: string) => json({ ok: false, code, message }, { status });

export async function handleHostApi(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/host/') && !url.pathname.startsWith('/api/reports/')) return null;
  const route = `${request.method} ${url.pathname}`;
  const secure = url.protocol === 'https:';

  const shared = /^\/api\/reports\/([\w-]+)$/.exec(url.pathname)?.[1];
  if (shared && request.method === 'GET') {
    return sendReport(env, shared, url, url.searchParams.get('k') ?? '');
  }
  if (route === 'POST /api/host/login') return login(request, env, secure);
  if (route === 'POST /api/host/logout') return json({ ok: true }, { headers: { 'set-cookie': clearedCookie(secure) } });

  if (!(await isHost(request, env, Date.now()))) return fail(401, 'LOGIN_REQUIRED', '请先登录');
  if (route === 'GET /api/host/rooms') return json({ ok: true, rooms: await registryOf(env).listRooms() });
  if (route === 'POST /api/host/rooms') return createRoom(await readJson(request), env, url.origin);

  const live = /^\/api\/host\/rooms\/([A-Z0-9]+)\/(live|control)$/.exec(url.pathname);
  if (live?.[1] && isRoomCode(live[1])) {
    const room = roomOf(env, live[1]);
    if (live[2] === 'live' && request.method === 'GET') {
      const seconds = Math.min(LIVE_WAIT_MAX_SEC, intParam(url, 'timeout') ?? 20);
      const revision = Number(url.searchParams.get('rev')) || null;
      return reply(await room.hostLive(intParam(url, 'cursor') ?? 0, seconds * 1000, revision));
    }
    if (live[2] === 'control' && request.method === 'POST') {
      const body = await readJson(request);
      if (typeof body.op !== 'string' || !HOST_OPS.has(body.op)) return fail(400, 'BAD_REQUEST', '不认识的操作');
      const seat = typeof body.seat === 'number' && Number.isInteger(body.seat) ? body.seat : null;
      return reply(await room.hostControl(body.op as HostOp, seat));
    }
  }

  const own = /^\/api\/host\/reports\/([\w-]+)$/.exec(url.pathname)?.[1];
  if (own && request.method === 'GET') return sendReport(env, own, url, null);
  return fail(404, 'NOT_FOUND', '没有这个接口');
}

async function login(request: Request, env: Env, secure: boolean): Promise<Response> {
  if (!env.ADMIN_KEY) return fail(503, 'NO_ADMIN_KEY', '还没有设置管理密码（ADMIN_KEY），请先按说明书设置');
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  const registry = registryOf(env);
  if (!(await registry.loginAllowed(ip))) return fail(429, 'RATE_LIMITED', '密码错误次数太多，请 10 分钟后再试');
  const { key } = await readJson(request);
  if (typeof key !== 'string' || !(await safeEqual(key, env.ADMIN_KEY))) {
    await registry.loginFailed(ip);
    return fail(401, 'BAD_KEY', '管理密码不对');
  }
  return json({ ok: true }, { headers: { 'set-cookie': await sessionCookie(env, Date.now(), secure) } });
}

async function createRoom(raw: Record<string, unknown>, env: Env, origin: string): Promise<Response> {
  const config = parseConfig(raw);
  if (typeof config === 'string') return fail(400, 'BAD_REQUEST', config);
  const scale = Number(env.DEV_TIME_SCALE);
  if (scale > 0) config.timeScale = scale;

  const registry = registryOf(env);
  const roomId = newSecret(12);
  const joinKey = newJoinKey();
  const reportKey = newSecret(16);
  for (let attempt = 0; attempt < 5; attempt++) {
    const roomCode = newRoomCode();
    const fresh = await registry.reserveRoom({
      roomCode, roomId, reportKey, mode: config.mode, playerCount: config.playerCount, games: config.gamesPerRoom, createdAt: Date.now(),
    });
    if (!fresh) continue;
    await roomOf(env, roomCode).create({ roomCode, roomId, joinKey, reportKey, origin, config });
    const link = inviteUrl(origin, roomCode, joinKey);
    return json({ ok: true, roomCode, roomId, joinKey, inviteUrl: link, inviteMessage: inviteMessage(config, link), reportKey });
  }
  return fail(503, 'BUSY', '暂时生成不出新的房间码，请再试一次');
}

/** shareKey 为 null 表示房主本人（已登录） */
async function sendReport(env: Env, roomId: string, url: URL, shareKey: string | null): Promise<Response> {
  const found = await registryOf(env).getReport(roomId);
  if (!found || (shareKey !== null && !(await safeEqual(shareKey, found.reportKey)))) {
    return fail(404, 'NOT_FOUND', '没有找到这份报告，可能链接不完整或已超过 90 天');
  }
  if (url.searchParams.get('format') !== 'md') return json({ ok: true, report: JSON.parse(found.json) as Report });
  const report = JSON.parse(found.json) as Report;
  return text(reportMarkdown(report), 'text/markdown', {
    headers: { 'content-disposition': `attachment; filename="agentwolf-${report.roomCode}.md"` },
  });
}
