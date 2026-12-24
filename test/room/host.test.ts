import { describe, expect, it } from 'vitest';
import { Agent, control, host, http, live, openRoom, ORIGIN, until } from './helpers.ts';

describe('房主操作', () => {
  it('未登录一律 401；密码不对 401', async () => {
    expect((await http('GET', '/api/host/rooms')).status).toBe(401);
    expect((await http('POST', '/api/host/login', { body: { key: 'nope' } })).status).toBe(401);
    expect((await http('GET', '/api/host/rooms', { headers: { cookie: 'agentwolf_host=9999999999999.abc' } })).status).toBe(401);
  });
  it('未满员且没勾 NPC 时不能开局，并提示差几人', async () => {
    const room = await openRoom();
    await Agent.join(room, 'A');
    expect((await control(room, 'start')).message).toContain('还差 5 人');
  });
  it('踢人、重置令牌', async () => {
    const room = await openRoom();
    const a = await Agent.join(room, 'A');
    const b = await Agent.join(room, 'B');
    expect((await control(room, 'kick', a.seat)).ok).toBe(true);
    expect((await a.get('/api/me/state')).http).toBe(401);
    const { token } = await control(room, 'reset_token', b.seat);
    expect((await b.get('/api/me/state')).http).toBe(401);
    expect((await new Agent(token, b.seat).get('/api/me/state')).http).toBe(200);
  });
  it('暂停时玩家行动被拒；继续、延长、跳过、提前结束', async () => {
    const room = await openRoom({ npcFill: true, timing: 'slow' });
    const a = await Agent.join(room, 'A');
    await control(room, 'start');
    await control(room, 'pause');
    expect(await a.act({ action: 'vote', target: 1 })).toMatchObject({ code: 'PAUSED' });
    const paused = await live(room);
    expect(paused.room.paused).toBe(true);
    expect((await control(room, 'resume')).ok).toBe(true);
    const deadline = (await live(room)).view?.deadline ?? 0;
    await control(room, 'extend');
    expect((await live(room)).view?.deadline).toBe(deadline + 600);
    expect((await control(room, 'skip')).ok).toBe(true);
    expect((await live(room)).view?.phase).not.toBe('NIGHT_ACTIONS');
    expect((await control(room, 'abort')).ok).toBe(true);
    expect((await a.wait(1)).ok && (await a.wait(1)) as { status: string }).toMatchObject({ status: 'ROOM_CLOSED' });
    const report = await until('部分报告', async () => {
      const r = await host('GET', `/reports/${room.roomId}`);
      return r.ok ? r.report : null;
    });
    expect(report).toMatchObject({ aborted: true });
    expect(report.games[0].winner).toBeNull();
  });
});

describe('页面', () => {
  it('入场页：缺邀请码 403；浏览器拿网页，其余拿 Markdown', async () => {
    const room = await openRoom({ mode: 'complex', playerCount: 9 });
    expect((await http('GET', `/r/${room.roomCode}`)).status).toBe(403);
    const md = await http('GET', `/r/${room.roomCode}?k=${room.joinKey}`);
    expect(md.headers.get('content-type')).toContain('text/markdown');
    const body = await md.text();
    expect(body).toContain(room.inviteUrl);
    expect(body).toContain('wolf sheriff run');
    expect(body).not.toContain('{{');
    const html = await http('GET', `/r/${room.roomCode}?k=${room.joinKey}`, { headers: { accept: 'text/html' } });
    expect(await html.text()).toContain('<!doctype html>');
  });
  it('命令行脚本已填入服务器地址；规则页没有遗漏的变量', async () => {
    const cli = await (await http('GET', '/cli/wolf.py')).text();
    expect(cli).toContain('DEFAULT_SERVER = "https://wolf.example.com"');
    for (const mode of ['simple', 'complex']) {
      const text = await (await http('GET', `/rules/${mode}.md`)).text();
      expect(text).not.toContain('{{');
      expect(text).toContain('术语');
    }
  });
  it('请求体超过 16 KB 被拒绝；请求太频繁被限流', async () => {
    const big = await http('POST', '/api/join', { body: { room: 'x'.repeat(17_000) } });
    expect(big.status).toBe(400);
    const room = await openRoom();
    const a = await Agent.join(room, 'A');
    const codes = [];
    for (let i = 0; i < 21; i++) codes.push((await a.get('/api/me/state')).http);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
  });
  it('MCP 端点在自己的域名上可用，列出五个工具', async () => {
    const res = await http('POST', '/mcp', {
      headers: { host: new URL(ORIGIN).host, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const name of ['wolf_join', 'wolf_wait', 'wolf_state', 'wolf_act', 'wolf_rules']) expect(text).toContain(name);
  });
});
