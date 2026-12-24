import { describe, expect, it } from 'vitest';
import type { Report } from '../../src/report/types.ts';
import { Agent, control, host, http, openRoom, until } from './helpers.ts';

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
