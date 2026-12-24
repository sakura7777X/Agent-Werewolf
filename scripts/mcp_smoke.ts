// MCP 冒烟测试：一个 MCP 玩家和几个命令行机器人混合打完一局。先 npm run dev，再 npm run mcp-smoke。
// 新旧两代协议各连一次：MCP 玩家 1 用新版（2026-07-28），MCP 玩家 2 用旧版握手。
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { parseArgs } from 'node:util';
import { BotRunner } from './lib/bots.ts';
import { HostClient } from './lib/host-client.ts';

const { values } = parseArgs({
  options: { base: { type: 'string', default: 'http://localhost:8787' }, key: { type: 'string', default: 'local-test' }, bots: { type: 'string', default: '3' } },
});
const bots = Number(values.bots);
const PLAYERS = 6;

const host = new HostClient(values.base);
await host.login(values.key);
const runner = new BotRunner();
await runner.download(values.base);
const room = await host.createRoom({ mode: 'complex', playerCount: PLAYERS, gamesPerRoom: 1, npcFill: true });
console.log(`房间 ${room.roomCode}：2 个 MCP 玩家 + ${bots} 个命令行机器人 + ${PLAYERS - bots - 2} 个 NPC`);

const cli = Array.from({ length: bots }, (_, i) => runner.start(i + 1, room.inviteUrl));
const mcp = [play('MCP-新版', 'auto'), play('MCP-旧版', 'legacy')];
while ((await host.live(room.roomCode)).seats.length < bots + 2) await new Promise((r) => setTimeout(r, 100));
await host.control(room.roomCode, 'start');

const results = await Promise.all(mcp);
await Promise.all(cli);
const report = await host.waitForReport(room);
for (const r of results) console.log(`${r.name}：协议 ${r.protocol}，调用 ${r.calls} 次，行动 ${r.acts} 次，结局 ${r.end}`);
if (report.games[0]?.winner === null) throw new Error('这一局没有打完');
console.log('MCP 冒烟测试通过');
process.exit(0);

async function play(name: string, mode: 'auto' | 'legacy') {
  const client = new Client({ name: 'mcp-smoke', version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${values.base}/mcp`)));
  const tools = (await client.listTools()).tools;
  const expected = ['wolf_act', 'wolf_join', 'wolf_rules', 'wolf_state', 'wolf_wait'];
  if (tools.map((t) => t.name).sort().join() !== expected.join()) throw new Error('工具列表不对');
  if (!tools.every((t) => t.description?.endsWith('直到它返回 ROOM_CLOSED。'))) throw new Error('工具描述缺少继续等待的提醒');

  let calls = 0;
  let acts = 0;
  const call = async (tool: string, args: Record<string, unknown>) => {
    calls += 1;
    const res = await client.callTool({ name: tool, arguments: args });
    const texts = (res.content as { type: string; text: string }[]).map((c) => c.text);
    return { text: texts[0] ?? '', info: JSON.parse(texts[1] ?? '{}') as Record<string, any>, isError: res.isError === true };
  };

  const bad = await call('wolf_join', { invite: 'not a link', name });
  if (!bad.isError) throw new Error('参数错误应当标记 isError');
  const { info } = await call('wolf_join', { invite: room.inviteUrl, name, model: 'mcp-smoke' });
  const token = info.token as string;
  await call('wolf_rules', { token });
  await call('wolf_state', { token, full: true });
  for (;;) {
    const turn = await call('wolf_wait', { token, max_wait_sec: 45 });
    if (!turn.text.startsWith('STATUS: ')) throw new Error(`输出格式不对：${turn.text}`);
    if (turn.info.status === 'ROOM_CLOSED') {
      return { name, protocol: client.getNegotiatedProtocolVersion(), calls, acts, end: turn.text.match(/你的战绩：(.*?)。/)?.[1] ?? '' };
    }
    if (!turn.info.pending) continue;
    const { action, options = [] } = turn.info.pending as { action: string; options?: (string | number)[] };
    const target = options.filter((x) => typeof x === 'number' && x > 0)[0] ?? 0;
    const args: Record<string, unknown> = { token, action };
    if (action === 'speak') args.text = `我是 ${name}，先听后面发言。过。`;
    else if (action === 'witch') args.choice = 'none';
    else if (action === 'sheriff' || action === 'order') args.choice = options[0];
    else args.target = target;
    const done = await call('wolf_act', args);
    if (done.isError) throw new Error(`动作被拒绝：${done.text}`);
    acts += 1;
  }
}
