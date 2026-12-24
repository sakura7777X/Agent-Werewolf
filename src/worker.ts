// 路由入口。只转发，不含任何游戏规则。
import { handleHostApi } from './api/host.ts';
import { BodyError, json } from './api/http.ts';
import { handleMcp } from './api/mcp.ts';
import { handlePage } from './api/pages.ts';
import { handlePlayerApi } from './api/rest.ts';
import type { Env } from './env.ts';

export { RegistryDO } from './registry/RegistryDO.ts';
export { RoomDO } from './room/RoomDO.ts';

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    try {
      return (
        (await handlePlayerApi(request, env, url)) ??
        (await handleMcp(request, env, ctx, url)) ??
        (await handleHostApi(request, env, url)) ??
        (await handlePage(request, env, url)) ??
        (await staticPage(request, env, url))
      );
    } catch (err) {
      if (err instanceof BodyError) return json({ ok: false, code: 'BAD_REQUEST', message: err.message }, { status: 400 });
      console.error(err);
      return json({ ok: false, code: 'SERVER_ERROR', message: '服务器出错了，请稍后再试' }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

/** 报告页等网页路径。链接里带分享码，所以不让浏览器把来源地址带出去。 */
async function staticPage(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname.startsWith('/api/')) return json({ ok: false, code: 'NOT_FOUND', message: '没有这个接口' }, { status: 404 });
  const page = await env.ASSETS.fetch(request);
  const response = new Response(page.body, page);
  response.headers.set('referrer-policy', 'no-referrer');
  response.headers.set('x-robots-tag', 'noindex');
  return response;
}
