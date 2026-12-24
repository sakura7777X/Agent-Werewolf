// 玩家用的 REST 接口（命令行工具调用这里）。
import type { Env } from '../env.ts';
import type { WaitMode } from '../room/output.ts';
import { intParam, json, readJson, reply } from './http.ts';
import { failure, getLog, getRules, getState, joinRoom, submitAction, waitTurn, WAIT_LIMITS } from './service.ts';

const optional = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);

export async function handlePlayerApi(request: Request, env: Env, url: URL): Promise<Response | null> {
  const route = `${request.method} ${url.pathname}`;
  if (route === 'POST /api/join') {
    const body = await readJson(request);
    if (typeof body.room !== 'string' || typeof body.key !== 'string' || typeof body.name !== 'string') {
      return reply(failure('BAD_REQUEST', '需要 room、key、name 三个参数'));
    }
    return reply(await joinRoom(env, body.room, {
      key: body.key, name: body.name, model: optional(body.model), notifyUrl: optional(body.notifyUrl),
    }));
  }
  if (!url.pathname.startsWith('/api/me/')) return null;

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  switch (route) {
    case 'GET /api/me/wait': {
      const until = url.searchParams.get('until');
      const mode: WaitMode = until === 'turn' || until === 'event' ? until : 'auto';
      return reply(await waitTurn(env, token, {
        cursor: intParam(url, 'cursor') ?? 0, seconds: intParam(url, 'timeout') ?? WAIT_LIMITS.default, mode,
      }));
    }
    case 'GET /api/me/state': {
      const result = await getState(env, token, url.searchParams.get('full') === '1');
      if (result.ok && url.searchParams.get('format') === 'text') return new Response(result.text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      return reply(result);
    }
    case 'GET /api/me/log':
      return reply(await getLog(env, token, intParam(url, 'day')));
    case 'GET /api/me/rules':
      return reply(await getRules(env, token));
    case 'POST /api/me/act':
      return reply(await submitAction(env, token, await readJson(request)));
    default:
      return json(failure('NOT_FOUND', '没有这个接口'), { status: 404 });
  }
}
