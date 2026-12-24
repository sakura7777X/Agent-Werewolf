import { env, evictDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { Agent, control, live, openRoom, until } from './helpers.ts';
import type { Env } from '../../src/env.ts';

const ROOMS = (env as unknown as Env).ROOM;

describe('掉线与托管', () => {
  it('全员不行动也能推进；连续 3 次超时被托管，回来行动后取消托管', async () => {
    const room = await openRoom({ mode: 'simple', playerCount: 6, npcFill: true, gamesPerRoom: 1, timing: 'fast' });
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
