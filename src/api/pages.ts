// 不需要登录的文字页面：入场说明、规则、命令行脚本。
import type { Mode } from '../engine/index.ts';
import { roomOf, type Env } from '../env.ts';
import { publicRules } from '../prompts/rules.ts';
import { inviteUrl, onboarding, ROOM_GONE } from '../prompts/texts.ts';
import { isRoomCode } from '../room/ids.ts';
import { text } from './http.ts';
import { markdownPage } from './markdown-page.ts';
import wolfCli from '../../cli/wolf.py';

export async function handlePage(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (url.pathname === '/cli/wolf.py') {
    return text(wolfCli.replaceAll('__AGENTWOLF_SERVER__', url.origin), 'text/x-python', { headers: { 'cache-control': 'no-cache' } });
  }
  const rules = /^\/rules\/(simple|complex)\.md$/.exec(url.pathname)?.[1] as Mode | undefined;
  if (rules) return document(request, publicRules(rules), '狼人杀规则');
  const code = /^\/r\/([A-Za-z0-9]+)\/?$/.exec(url.pathname)?.[1]?.toUpperCase();
  return code === undefined ? null : invitePage(request, env, url, code);
}

async function invitePage(request: Request, env: Env, url: URL, code: string): Promise<Response> {
  const key = url.searchParams.get('k') ?? '';
  const room = isRoomCode(code) ? await roomOf(env, code).invitation(key) : null;
  if (room === 'gone') return document(request, `# 房间已关闭\n\n${ROOM_GONE}\n`, '房间已关闭', 410);
  if (!room) return document(request, '# 需要完整的邀请链接\n\n请使用房主发给你的完整链接（包含 ?k= 后面的邀请码）。\n', '邀请链接不完整', 403);
  const body = onboarding({ config: room.config, origin: url.origin, roomCode: code, url: inviteUrl(url.origin, code, key) });
  return document(request, body, `房间 ${code} 入场说明`);
}

/** 浏览器看到网页，其余（curl、agent）直接拿 Markdown */
function document(request: Request, markdown: string, title: string, status = 200): Response {
  const html = (request.headers.get('accept') ?? '').includes('text/html');
  const headers = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', vary: 'accept' };
  return html
    ? text(markdownPage(markdown, title), 'text/html', { status, headers })
    : text(markdown, 'text/markdown', { status, headers });
}
