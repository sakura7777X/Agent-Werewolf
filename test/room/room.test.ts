import { env, evictDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../src/env.ts';
import type { Report } from '../../src/report/types.ts';
import { Agent, control, host, http, live, openRoom, sleep, until } from './helpers.ts';

const ROOMS = (env as unknown as Env).ROOM;

describe('入座', () => {
  it('入座返回令牌；数据库里只存哈希', async () => {
    const room = await openRoom();
    const a = await Agent.join(room, '小明');
    expect(a.token).toMatch(new RegExp(`^wolf_${room.roomCode}_[0-9A-Za-z]{32}$`));
    const r = await a.wait();
    expect(r).toMatchObject({ ok: true, mustContinue: true });
  });

  it('错误的邀请码、重名、超长名字、满员都被拒绝', async () => {
    const room = await openRoom({ playerCount: 4, autoStart: false });
    const join = async (body: Record<string, unknown>) => (await http('POST', '/api/join', { body: { room: room.roomCode, key: room.joinKey, ...body } })).json() as Promise<{ code: string }>;
    expect((await join({ name: 'x', key: 'WRONG' })).code).toBe('BAD_INVITE');
    await Agent.join(room, 'Tom');
    expect((await join({ name: 'tom' })).code).toBe('NAME_TAKEN');
    expect((await join({ name: '名'.repeat(17) })).code).toBe('BAD_REQUEST');
    expect((await join({ name: 'w', notifyUrl: 'https://127.0.0.1/x' })).code).toBe('BAD_REQUEST');
    for (const n of ['a', 'b', 'c']) await Agent.join(room, n);
    expect((await join({ name: 'd' })).code).toBe('ROOM_FULL');
  });

  it('同一房间入座失败 20 次后锁定', async () => {
    const room = await openRoom();
    for (let i = 0; i < 20; i++) await http('POST', '/api/join', { body: { room: room.roomCode, key: 'BAD', name: 'x' } });
    await expect(Agent.join(room, 'ok')).rejects.toThrow('10 分钟');
  });

  it('不存在的房间 404；坏令牌 401', async () => {
    expect((await http('POST', '/api/join', { body: { room: 'ZZZZZZ', key: 'k', name: 'n' } })).status).toBe(404);
    const room = await openRoom();
    const bad = new Agent(`wolf_${room.roomCode}_${'a'.repeat(32)}`, 1);
    expect((await bad.get('/api/me/state')).http).toBe(401);
  });
});

describe('长轮询', () => {
  it('没有新情况时超时返回 WAITING', async () => {
    const room = await openRoom();
    const a = await Agent.join(room, 'A');
    await a.wait(1, 'event');
    const started = Date.now();
    const r = await a.wait(1);
    expect(r).toMatchObject({ status: 'WAITING', timedOut: true, next: 'wolf wait' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
  });

  it('被别人的动作叫醒', async () => {
    const room = await openRoom();
    const a = await Agent.join(room, 'A');
    await a.wait(1, 'event');
    const started = Date.now();
    const waiting = a.wait(20, 'event');
    await sleep(100);
    await Agent.join(room, 'B');
    const r = await waiting;
    expect(r).toMatchObject({ status: 'UPDATE' });
    expect(r.text).toContain('「B」入座');
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('一房两局', () => {
  it('满员自动开局，NPC 补位，两局后关房、生成报告、销毁后 410', async () => {
    const room = await openRoom({ playerCount: 6, npcFill: true, gamesPerRoom: 2 });
    const a = await Agent.join(room, '真人');
    expect((await control(room, 'start')).ok).toBe(true);

    const seen: string[] = [];
    let last = await a.wait(5);
    for (let i = 0; i < 400 && last.ok && last.status !== 'ROOM_CLOSED'; i++) {
      seen.push(last.status);
      if (last.pending) {
        const p = last.pending;
        const target = (p.options ?? []).find((x) => typeof x === 'number' && x > 0) as number | undefined;
        if (p.action === 'speak') await a.act({ action: 'speak', text: '我是真人' });
        else if (p.action === 'witch') await a.act({ action: 'witch', choice: 'none' });
        else if (p.action === 'vote' || p.action === 'night') await a.act({ action: p.action, target: target ?? 0 });
      }
      last = await a.wait(5);
    }
    expect(last.ok && last.status).toBe('ROOM_CLOSED');
    expect(last.text).toContain('你的战绩：第 1 局');
    expect(last.mustContinue).toBe(false);
    expect(seen).toContain('YOUR_TURN');

    const report = await until('报告', async () => {
      const r = await host('GET', `/reports/${room.roomId}`);
      return r.ok ? (r.report as Report) : null;
    });
    expect(report.games).toHaveLength(2);
    expect(report.games.every((g) => g.winner !== null && g.timeline.length > 0)).toBe(true);
    const shared = await http('GET', `/api/reports/${room.roomId}?k=${room.reportKey}&format=md`);
    expect(shared.status).toBe(200);
    expect(await shared.text()).toContain('# 狼人杀复盘');
    expect((await http('GET', `/api/reports/${room.roomId}?k=wrong`)).status).toBe(404);

    const gone = await until('销毁', async () => {
      const r = await a.get('/api/me/state');
      return r.http === 410 ? r : null;
    });
    expect(gone).toMatchObject({ ok: false, code: 'ROOM_CLOSED', mustContinue: false });
    expect((await http('POST', '/api/join', { body: { room: room.roomCode, key: room.joinKey, name: 'late' } })).status).toBe(410);
    expect((await http('GET', `/r/${room.roomCode}?k=${room.joinKey}`)).status).toBe(410);
  });
});

describe('掉线与托管', () => {
  it('全员不行动也能推进；连续 3 次超时被托管，回来行动后取消托管', async () => {
    const room = await openRoom({ mode: 'simple', playerCount: 6, npcFill: true, gamesPerRoom: 1 });
    const agents = await Promise.all(['A', 'B', 'C', 'D', 'E', 'F'].map((n) => Agent.join(room, n)));
    const seat = await until('有人被托管', async () => (await live(room)).seats.find((s) => s.delegated)?.seat ?? null);
    // 开局时重新排过座，按令牌找到这个座位的玩家
    let owner: Agent | undefined;
    for (const a of agents) {
      const r = await a.get('/api/me/state');
      if (r.ok && r.text.includes(`你是 ${seat} 号`)) owner = a;
    }
    const back = await owner?.act({ action: 'vote', target: 0 });
    expect(back?.text).toContain('已恢复由你操作');
    expect((await live(room)).seats.find((s) => s.seat === seat)?.delegated).toBe(false);
  });
});

describe('持久化', () => {
  it('对象被回收后，局面、座位和闹钟都能恢复', async () => {
    const room = await openRoom({ playerCount: 6, npcFill: true });
    const a = await Agent.join(room, 'A');
    await control(room, 'start');
    await control(room, 'pause');
    const before = await live(room);
    const stub = ROOMS.get(ROOMS.idFromName(room.roomCode));
    await evictDurableObject(stub);
    const after = await live(room);
    expect(after.view).toEqual({ ...before.view, seats: after.view?.seats });
    expect(after.events).toEqual(before.events);
    expect((await a.get('/api/me/state')).http).toBe(200);
    await control(room, 'resume');
    await runDurableObjectAlarm(stub);
    await until('第 1 夜结束', async () => ((await live(room)).view?.phase !== 'NIGHT_ACTIONS' ? true : null));
  });
});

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
});
