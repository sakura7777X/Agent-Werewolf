import { describe, expect, it } from 'vitest';
import type { GameEvent, Role } from '../../src/engine/index.ts';
import { parseAction } from '../../src/api/actions.ts';
import { parseConfig } from '../../src/room/config.ts';
import { RoomCore } from '../../src/room/core.ts';
import type { RoomData } from '../../src/room/model.ts';
import { RoomOutput } from '../../src/room/output.ts';
import { makeConfig, SHORT } from '../engine/helpers.ts';

/** 不经过 Cloudflare，直接驱动房间规则；时间由测试控制 */
class Room {
  now = 1_000_000;
  readonly data: RoomData;
  constructor(roles: string, mode: 'simple' | 'complex' = 'complex') {
    const customRoles = [...roles].map((c) => SHORT[c] as Role);
    this.data = {
      record: {
        roomCode: 'ABCDEF', roomId: 'r', joinKey: 'k', reportKey: 'k', origin: 'https://x.dev', config: { ...makeConfig(mode, customRoles.length), customRoles },
        status: 'LOBBY', gameNo: 0, createdAt: this.now, startedAt: null, finishedAt: null, stageEndsAt: this.now + 7_200_000, stagePausedMs: null,
        aborted: false, reportSaved: false, games: [], npcRng: 0, npcDue: {}, joinFails: 0, joinLockedUntil: 0, hiddenDelegation: {},
      },
      players: [], events: [], game: null,
    };
    customRoles.forEach((_, i) => this.core().addPlayer({ name: `P${i + 1}`, tokenHash: `h${i + 1}` }));
    this.core().start();
    // 固定身份，方便断言
    const fixed = Object.fromEntries(customRoles.map((role, i) => [i + 1, role]));
    if (this.data.game) this.data.game.roles = fixed;
    this.data.record.games[0]!.roles = fixed;
  }
  core() { return new RoomCore(this.data, this.now, () => 12345); }
  out() { return new RoomOutput(this.data, this.now, () => false); }
  step() {
    this.now = Math.max(this.now, this.core().nextAlarm() ?? this.now);
    this.core().runDue();
  }
  delegateEvents(): GameEvent[] { return this.data.events.filter((e) => e.type === 'delegate'); }
}

describe('托管不泄露身份', () => {
  it('全员掉线时，有夜间技能的人不会比平民更早被公开托管', () => {
    const room = new Room('王狼狼狼预女猎守民民民民');
    for (let i = 0; i < 60 && room.delegateEvents().length === 0; i++) room.step();
    const first = room.delegateEvents();
    const together = new Set(first.map((e) => e.data.seat));
    // 1 号狼、5 号预言家和 9 号平民的公开超时次数一样，应同时被托管
    expect(together.has(9)).toBe(together.has(1));
    expect(room.data.players.filter((p) => p.delegated).map((p) => p.seat).sort((a, b) => a - b)).toEqual([...together].sort((a, b) => Number(a) - Number(b)));
  });
  it('夜里回来行动，天亮也不立刻公布', () => {
    const room = new Room('王狼狼狼预女猎守民民民民');
    room.core().setDelegated(5, true);
    expect(room.delegateEvents()).toHaveLength(0);
    const seatsText = room.out().state(room.data.players[8]!, true).text;
    expect(seatsText).not.toContain('系统托管中');
  });
});

describe('玩家看到的消息编号', () => {
  it('不会因为别人的秘密行动而变化', () => {
    const room = new Room('王狼狼狼预女猎守民民民民');
    const villager = room.data.players[8]!;
    const before = room.out().waitTimeout(villager, 0).cursor;
    room.core().act(room.data.players[4]!, { action: 'night', target: 1 });
    room.core().act(room.data.players[7]!, { action: 'night', target: 8 });
    room.core().act(room.data.players[1]!, { action: 'wolf_chat', text: '秘密' });
    const after = room.out().waitTimeout(villager, 0);
    expect(after.cursor).toBe(before);
    expect(after.text).not.toContain('秘密');
  });
});

describe('参数校验', () => {
  it('开房参数', () => {
    expect(parseConfig({})).toMatchObject({ mode: 'simple', playerCount: 9, gamesPerRoom: 2, npcFill: false });
    for (const bad of [
      { mode: 'x' }, { playerCount: 5 }, { playerCount: 13, mode: 'complex' }, { gamesPerRoom: 6 }, { timing: 'toString' }, { playerCount: '9' },
      { customRoles: ['werewolf'] }, { customRoles: ['constructor'] }, { lobbyTtlMinutes: 0 },
    ]) expect(typeof parseConfig(bad), JSON.stringify(bad)).toBe('string');
  });
  it('动作参数', () => {
    expect(parseAction({ action: 'vote', target: 3 })).toEqual({ action: 'vote', target: 3 });
    for (const bad of [{}, { action: 'vote' }, { action: 'vote', target: '3' }, { action: 'vote', target: 1.5 }, { action: 'witch', choice: 'poison' }, { action: 'speak' }]) {
      expect(typeof parseAction(bad)).toBe('string');
    }
  });
});
