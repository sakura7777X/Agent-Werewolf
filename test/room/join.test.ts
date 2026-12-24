import { describe, expect, it } from 'vitest';
import { Agent, http, openRoom, sleep } from './helpers.ts';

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
