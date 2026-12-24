import { describe, expect, it } from 'vitest';
import { GHOST_MS } from '../../src/engine/index.ts';
import { Game } from './helpers.ts';

describe('狼刀', () => {
  it('意见一致立即定刀，之后不能再改', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.night(1, 5).night(2, 5);
    expect(g.s.night.knife).toBe(5);
    g.reject(1, { action: 'night', target: 6 }, 'ALREADY_SUBMITTED');
  });
  it('截止前可以改刀', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.night(1, 5).night(2, 6);
    expect(g.s.night.knife).toBeUndefined();
    g.night(1, 6);
    expect(g.s.night.knife).toBe(6);
  });
  it('多数决', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民');
    g.night(1, 7).night(2, 8).night(3, 8).timeout();
    expect(g.s.night.knife).toBe(8);
  });
  it('平票取座位号最小的存活狼人的选择', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.night(1, 6).night(2, 5).timeout();
    expect(g.s.night.knife).toBe(6);
  });
  it('平票且最小号狼人没投：取平票项中座位号最小者', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民');
    g.night(2, 9).night(3, 7).timeout();
    expect(g.s.night.knife).toBe(7);
  });
  it('空刀与目标平票、最小号狼人没投：取真实座位', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民');
    g.night(2, 0).night(3, 7).timeout();
    expect(g.s.night.knife).toBe(7);
  });
  it('没人投票 = 空刀，平安夜', () => {
    const g = new Game('simple', '狼狼预女民民').timeout().timeout();
    expect(g.last('deaths').text).toContain('平安夜');
    expect(g.dead()).toEqual([]);
  });
  it('可以空刀、自刀、刀队友', () => {
    expect(new Game('simple', '狼狼预女民民').passNight(0).dead()).toEqual([]);
    expect(new Game('simple', '狼狼预女民民').passNight(1).dead()).toEqual([1]);
  });
  it('狼聊只有存活狼人能收到，且每晚 10 条、每条 200 字', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.act(1, { action: 'wolf_chat', text: '刀 5 号' });
    expect(g.last('wolf_chat').data.audience).toEqual([1, 2]);
    g.reject(3, { action: 'wolf_chat', text: '嗨' }, 'NOT_YOUR_TURN');
    g.reject(1, { action: 'wolf_chat', text: '长'.repeat(201) }, 'TOO_LONG');
    for (let i = 0; i < 9; i++) g.act(1, { action: 'wolf_chat', text: `第 ${i}` });
    g.reject(1, { action: 'wolf_chat', text: '第 11 条' }, 'RATE_LIMITED');
  });
});

describe('女巫', () => {
  it('救人后当晚无人死亡，解药用掉后不再看到刀口', () => {
    const g = new Game('simple', '狼狼预女猎民民民');
    g.passNight(6, { witch: { action: 'witch', choice: 'save' } });
    expect(g.dead()).toEqual([]);
    g.talk().ballots({});
    g.night(1, 7).night(2, 7).timeout();
    expect(g.s.phase).toBe('NIGHT_WITCH');
    expect(g.pending(4)?.prompt).toContain('看不到刀口');
    expect(g.pending(4)?.prompt).not.toContain('7 号被刀');
    expect(g.of('witch_info')).toHaveLength(1);
    g.reject(4, { action: 'witch', choice: 'save' }, 'INVALID_TARGET');
  });
  it('同一晚只能用一瓶：提交后就进入下一环节', () => {
    const g = new Game('simple', '狼狼预女猎民民民');
    g.night(1, 6).night(2, 6).timeout();
    g.act(4, { action: 'witch', choice: 'save' });
    g.reject(4, { action: 'witch', choice: 'poison', target: 1 }, 'WRONG_PHASE');
  });
  it('简单模式仅第 1 夜可自救', () => {
    const g = new Game('simple', '狼狼预女猎民民民');
    g.passNight(4, { witch: { action: 'witch', choice: 'save' } });
    expect(g.dead()).toEqual([]);

    const h = new Game('simple', '狼狼预女猎民民民');
    h.passNight(0, { witch: { action: 'witch', choice: 'none' } }).talk().ballots({});
    h.night(1, 4).night(2, 4).timeout();
    expect(h.pending(4)?.options).toEqual(['poison', 'none']);
    h.reject(4, { action: 'witch', choice: 'save' }, 'INVALID_TARGET');
  });
  it('复杂模式第 1 夜也不能自救', () => {
    const g = new Game('complex', '王狼预女守民民');
    g.night(1, 4).night(2, 4).timeout();
    g.reject(4, { action: 'witch', choice: 'save' }, 'INVALID_TARGET');
  });
  it('不能毒自己，不能毒不存在的人', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.night(1, 5).night(2, 5).timeout();
    expect(g.reject(4, { action: 'witch', choice: 'poison', target: 4 }, 'INVALID_TARGET')).toContain('可选目标：1 2 3 5 6');
    g.reject(4, { action: 'witch', choice: 'poison', target: 99 }, 'INVALID_TARGET');
  });
});

describe('守卫', () => {
  it('不能连守同一人；空守后下一晚可守任何人', () => {
    const g = new Game('complex', '王狼预女猎守民民');
    g.passNight(0, { guard: 6 }).signup().talk().ballots({});
    g.reject(6, { action: 'night', target: 6 }, 'INVALID_TARGET');
    g.passNight(0, { guard: 0 }).talk().ballots({});
    g.night(6, 6);
    expect(g.s.night.guardTarget).toBe(6);
  });
  it('守住则存活；同守同救必死；挡不住毒', () => {
    const roles = '王狼预女猎守民民';
    expect(new Game('complex', roles).passNight(7, { guard: 7 }).signup().dead()).toEqual([]);
    expect(new Game('complex', roles).passNight(7, { guard: 7, witch: { action: 'witch', choice: 'save' } }).signup().dead()).toEqual([7]);
    expect(new Game('complex', roles).passNight(0, { guard: 7, witch: { action: 'witch', choice: 'poison', target: 7 } }).signup().dead()).toEqual([7]);
  });
});

describe('预言家', () => {
  it('白狼王验出狼人，结果立刻只告诉本人', () => {
    const g = new Game('complex', '王狼预女守民民');
    g.night(3, 1);
    expect(g.last('seer_result')).toMatchObject({ visibility: 'seat:3', data: { target: 1, isWolf: true } });
  });
  it('不能验自己、不能重复验、不能填 0、一晚只能验一次', () => {
    const g = new Game('simple', '狼狼预女猎民民民');
    g.reject(3, { action: 'night', target: 3 }, 'INVALID_TARGET');
    g.reject(3, { action: 'night', target: 0 }, 'INVALID_TARGET');
    g.night(3, 1);
    g.reject(3, { action: 'night', target: 2 }, 'ALREADY_SUBMITTED');
    g.passNight(0).talk().ballots({});
    g.reject(3, { action: 'night', target: 1 }, 'INVALID_TARGET');
  });
});

describe('假提交（不泄露谁死了）', () => {
  it('预言家死后，第一段仍要等 8–15 秒', () => {
    const g = new Game('simple', '狼狼预女猎民民民');
    g.passNight(3).settle().talk().ballots({});
    const start = g.now;
    g.night(1, 6).night(2, 6);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
    const at = g.s.night.ghostDoneAt.seer as number;
    expect(at - start).toBeGreaterThanOrEqual(GHOST_MS.min);
    expect(at - start).toBeLessThanOrEqual(GHOST_MS.max);
    g.wait(at - g.now - 1);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
    g.wait(1);
    expect(g.s.phase).toBe('NIGHT_WITCH');
  });
  it('女巫药用完后，第二段也等 8–15 秒', () => {
    const g = new Game('simple', '狼狼预女猎民民民民');
    g.passNight(6, { witch: { action: 'witch', choice: 'save' } }).talk().ballots({});
    g.passNight(6, { witch: { action: 'witch', choice: 'poison', target: 7 } }).talk().ballots({});
    g.night(1, 0).night(2, 0).timeout();
    expect(g.s.phase).toBe('NIGHT_WITCH');
    const at = g.s.night.ghostDoneAt.witch as number;
    expect(at - g.now).toBeGreaterThanOrEqual(GHOST_MS.min);
    g.wait(at - g.now);
    expect(g.s.phase).toBe('DAY_SPEECH');
  });
  it('板子里没有女巫时直接跳过第二段', () => {
    const g = new Game('simple', '狼预民民');
    g.night(1, 0).night(2, 1);
    expect(g.s.phase).toBe('DAY_SPEECH');
  });
});
