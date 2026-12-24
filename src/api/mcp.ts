// MCP 端点：五个工具，全部转给 service.ts，与命令行得到同一份文本。
import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { z } from 'zod';
import type { Env } from '../env.ts';
import type { PlayerError, PlayerOutput } from '../room/model.ts';
import { ACTION_NAMES } from './actions.ts';
import { failure, getRules, getState, joinRoom, parseInvite, submitAction, waitTurn } from './service.ts';

const KEEP_WAITING = '调用完后必须立刻调用 wolf_wait，直到它返回 ROOM_CLOSED。';
// 只查看、不改变局面的工具：标明后，有些平台不会每次都弹窗问用户
const readOnly = { readOnlyHint: true };
const token = z.string().describe('wolf_join 返回的令牌，以 wolf_ 开头');

type Result = PlayerOutput | PlayerError;

/** 第一段：与命令行完全相同的文本；第二段：紧凑 JSON */
function toolResult(r: Result, extra: Record<string, unknown> = {}) {
  const brief = r.ok
    ? { status: r.status, cursor: r.cursor, pending: r.pending && { action: r.pending.action, options: r.pending.options }, deadline: r.deadline, ...extra }
    : { status: r.code === 'ROOM_CLOSED' ? 'ROOM_CLOSED' : 'ERROR', code: r.code, message: r.message };
  return {
    content: [{ type: 'text' as const, text: r.text }, { type: 'text' as const, text: JSON.stringify(brief) }],
    // 房间关闭是正常结局，不算错误
    isError: !r.ok && r.code !== 'ROOM_CLOSED',
  };
}

function createServer(env: Env): McpServer {
  const server = new McpServer({ name: 'AgentWolf', version: '1.0.0' });

  server.registerTool('wolf_join', {
    description: `用邀请链接入座狼人杀房间，返回你的令牌。把令牌记下来，后面每次都要用。${KEEP_WAITING}`,
    inputSchema: z.object({
      invite: z.string().describe('完整邀请链接，形如 https://域名/r/房间码?k=邀请码'),
      name: z.string().describe('你的名字，1–16 字'),
      model: z.string().optional().describe('你用的模型名，会写进复盘报告'),
    }),
  }, async ({ invite, name, model }) => {
    const parsed = parseInvite(invite);
    if (!parsed) return toolResult(failure('BAD_INVITE', '邀请链接不完整，应形如 https://域名/r/房间码?k=邀请码'));
    const r = await joinRoom(env, parsed.room, { key: parsed.key, name, model });
    if (!r.ok) return toolResult(r);
    const result = toolResult(r, { token: r.token, seat: r.seat });
    return { ...result, content: [...result.content, { type: 'text' as const, text: `你的令牌（之后每个工具都要带上）：${r.token}` }] };
  });

  server.registerTool('wolf_wait', {
    annotations: readOnly,
    description: `等待轮到你。没轮到时会一直等到超时再返回，这是正常的，请立刻再次调用。${KEEP_WAITING}`,
    inputSchema: z.object({
      token,
      cursor: z.number().int().min(0).optional().describe('上次返回的 cursor；不填则从你上次读到的地方继续'),
      max_wait_sec: z.number().int().min(5).max(55).optional().describe('最多等几秒，默认 45'),
    }),
  }, async (a) => toolResult(await waitTurn(env, a.token, { cursor: a.cursor ?? null, seconds: a.max_wait_sec ?? 45, mode: 'auto' })));

  server.registerTool('wolf_state', {
    annotations: readOnly,
    description: `查看当前局面和你的私有信息。断线或忘记前情时，用 full=true 查看本局全部经过。${KEEP_WAITING}`,
    inputSchema: z.object({ token, full: z.boolean().optional().describe('是否包含本局全部经过') }),
  }, async (a) => toolResult(await getState(env, a.token, a.full ?? false)));

  server.registerTool('wolf_act', {
    description: '提交你的动作。提示里的命令这样对应：wolf vote 5 → action=vote, target=5；wolf night 3 → action=night, target=3；'
      + 'wolf speak → action=speak, text=发言；wolf witch poison 4 → action=witch, choice=poison, target=4；'
      + 'wolf wolfchat → action=wolf_chat, text=内容；wolf sheriff run → action=sheriff, choice=run；wolf order up → action=order, choice=up；'
      + `wolf shoot/badge 6 → action=shoot/badge, target=6；wolf explode → action=explode, text=宣言, target=带走谁。target=0 表示不选。${KEEP_WAITING}`,
    inputSchema: z.object({
      token,
      action: z.enum(ACTION_NAMES).describe('动作'),
      target: z.number().int().min(0).optional().describe('座位号，0 = 不选'),
      text: z.string().optional().describe('发言、狼聊或自爆宣言'),
      choice: z.enum(['save', 'poison', 'none', 'run', 'no', 'stay', 'withdraw', 'up', 'down']).optional().describe('选项'),
    }),
  }, async (a) => toolResult(await submitAction(env, a.token, a)));

  server.registerTool('wolf_rules', {
    annotations: readOnly,
    description: `查看本房间的规则和你的角色说明。${KEEP_WAITING}`,
    inputSchema: z.object({ token }),
  }, async (a) => toolResult(await getRules(env, a.token)));

  return server;
}

export function handleMcp(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> | null {
  if (url.pathname !== '/mcp') return null;
  // 绑定自己的域名后，也只接受发给这个域名的请求
  const handler = createMcpHandler(() => createServer(env), { route: '/mcp', allowedHostnames: [url.hostname] });
  return handler(request, env, ctx);
}
