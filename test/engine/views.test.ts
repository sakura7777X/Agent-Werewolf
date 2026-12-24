import { describe, expect, it } from 'vitest';
import { canSee, npcShouldAct, npcDecide, pauseGame, publicView, reduce, renderOutput, resumeGame, Rng, skipPhase, viewFor } from '../../src/engine/index.ts';
import type { GameEvent } from '../../src/engine/index.ts';
import { Game } from './helpers.ts';

describe('视图过滤', () => {
  it('好人看不到狼队信息，狼人看得到队友', () => {
    const g = new Game('complex', '王狼预女猎守民民');
    g.night(1, 7);
    expect(viewFor(g.s, 2, g.ctx).wolves).toMatchObject({ teammates: [{ seat: 1, role: 'white_wolf_king' }], votes: { 1: 7 } });
    const villager = JSON.stringify(viewFor(g.s, 7, g.ctx));
    for (const word of ['werewolf', 'white_wolf_king', 'seer', 'witch', 'hunter', 'guard']) expect(villager).not.toContain(word);
    expect(publicView(g.s, g.ctx).waitingFor).toEqual([]);
  });
  it('死去的狼人看不到之后的狼聊和投刀', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民').passNight(0).talk().ballots({ 4: 1, 5: 1 }).speak(1);
    g.act(2, { action: 'wolf_chat', text: '刀谁' });
    const chat = g.last('wolf_chat') as GameEvent;
    expect([1, 2, 3, 4].map((x) => canSee(chat, x))).toEqual([false, true, true, false]);
    g.night(2, 9);
    expect(viewFor(g.s, 1, g.ctx).wolves?.votes).toBeNull();
  });
  it('猎人开枪阶段对外不写是谁、不写开枪', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民').passNight(6);
    expect(viewFor(g.s, 1, g.ctx)).toMatchObject({ phase: 'DEATH_RESOLVE', phaseLabel: '死亡结算', waitingFor: [] });
    expect(viewFor(g.s, 6, g.ctx)).toMatchObject({ phase: 'SHOOT', waitingFor: [6] });
  });
  it('女巫只在用药阶段、解药还在时看到刀口', () => {
    const g = new Game('simple', '狼狼预女民民').night(1, 5).night(2, 5);
    expect(viewFor(g.s, 4, g.ctx).witch?.knife).toBeNull();
    g.timeout();
    expect(viewFor(g.s, 4, g.ctx).witch?.knife).toBe(5);
  });
  it('本局结束后公开所有身份', () => {
    const g = new Game('simple', '狼预民民').passNight(2);
    expect(publicView(g.s, g.ctx).seats.map((x) => x.role)).toEqual(['werewolf', 'seer', 'villager', 'villager']);
  });
});

describe('暂停与跳过', () => {
  it('暂停冻结剩余时间，期间拒绝动作，继续后重算截止时间', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.now += 20_000;
    g.s = pauseGame(g.s, g.now);
    g.reject(1, { action: 'night', target: 5 }, 'PAUSED');
    g.wait(10_000_000);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
    g.s = resumeGame(g.s, g.now);
    expect(g.s.phaseEndsAt - g.now).toBe(100_000);
    g.night(1, 5);
  });
  it('暂停时假提交时刻顺延', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民').passNight(4).settle().talk().ballots({});
    const before = g.s.night.ghostDoneAt.seer as number;
    g.s = resumeGame(pauseGame(g.s, g.now), g.now + 5_000);
    expect(g.s.night.ghostDoneAt.seer).toBe(before + 5_000);
  });
  it('跳过后立刻按超时默认处理', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.s = skipPhase(g.s, g.ctx);
    g.wait(0);
    expect(g.s.phase).toBe('NIGHT_WITCH');
  });
});

describe('NPC', () => {
  it('预言家第 1 天如实报验人', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民').passNight(0, { seer: 1 });
    while (g.s.speech?.order[g.s.speech.idx] !== 4) g.speak(g.s.speech?.order[g.s.speech.idx] as number);
    const act = npcDecide(g.s, 4, g.pending(4), new Rng(1), g.ctx);
    expect(act).toEqual({ action: 'speak', text: '我是预言家，昨晚验了 1 号，是狼人。' });
  });
  it('NPC 狼人跟随真人队友的刀口，不会每晚拖到截止', () => {
    const g = new Game('simple', '狼狼预女民民');
    (g.players[1] as { isNpc: boolean }).isNpc = true;
    g.night(2, 5).night(1, 6);
    expect(npcShouldAct(g.s, 2, g.ctx)).toBe(true);
    const act = npcDecide(g.s, 2, g.pending(2), new Rng(1), g.ctx);
    expect(act).toEqual({ action: 'night', target: 6 });
    expect(reduce(g.s, { kind: 'action', seat: 2, act: act! }, g.ctx).state.night.knife).toBe(6);
  });
});

describe('输出格式', () => {
  it('第一行 STATUS，最后是下一步', () => {
    const text = renderOutput({ status: 'WAITING', header: 'H', keepGoing: 'K', next: 'wolf wait' }).split('\n');
    expect(text[0]).toBe('STATUS: WAITING');
    expect(text.at(-1)).toBe('下一步：wolf wait');
  });
});
