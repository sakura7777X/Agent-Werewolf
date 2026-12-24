import { describe, expect, it } from 'vitest';
import { reduce } from '../../src/engine/index.ts';
import { Game } from './helpers.ts';

const NINE = '狼狼狼预女猎民民民';
const TWELVE = '王狼狼狼预女猎守民民民民';

describe('猎人', () => {
  it('被刀后可开枪，被枪击者无遗言', () => {
    const g = new Game('simple', NINE).passNight(6);
    expect(g.s.phase).toBe('SHOOT');
    g.act(6, { action: 'shoot', target: 1 });
    expect(g.last('skill').text).toBe('【法官】6 号发动技能，带走了 1 号。');
    // 第 1 夜死者（猎人）有遗言，被枪击的 1 号没有
    expect(g.s.phase).toBe('LAST_WORDS');
    g.speak(6);
    expect(g.s.phase).toBe('DAY_SPEECH');
    expect(g.dead()).toEqual([1, 6]);
  });
  it('被放逐可开枪', () => {
    const g = new Game('simple', NINE).passNight(0).talk().ballots({ 1: 6, 2: 6 });
    expect(g.s.phase).toBe('SHOOT');
  });
  it('被毒不能开枪；同时被刀和被毒也不能', () => {
    const poison = { action: 'witch', choice: 'poison', target: 6 } as const;
    expect(new Game('simple', NINE).passNight(0, { witch: poison }).s.phase).toBe('LAST_WORDS');
    expect(new Game('simple', NINE).passNight(6, { witch: poison }).s.phase).toBe('LAST_WORDS');
  });
  it('不能打死人，可以不开枪', () => {
    const g = new Game('simple', NINE).passNight(6);
    g.reject(6, { action: 'shoot', target: 6 }, 'INVALID_TARGET');
    g.act(6, { action: 'shoot', target: 0 });
    expect(g.of('skill')).toHaveLength(0);
    expect(g.last('skill_pass').visibility).toBe('host');
  });
});

describe('遗言', () => {
  it('首夜死者有，第 2 夜起没有，放逐有', () => {
    const g = new Game('simple', NINE).passNight(7);
    expect(g.s.phase).toBe('LAST_WORDS');
    g.speak(7).talk().ballots({ 1: 2, 4: 2 });
    expect(g.s.phase).toBe('LAST_WORDS');
    expect(g.pending(2)?.label).toBe('遗言');
    g.speak(2).passNight(8);
    expect(g.s.phase).toBe('DAY_SPEECH');
  });
});

describe('警长竞选', () => {
  const start = () => new Game('complex', TWELVE).passNight(0);
  it('无人上警 / 全员上警 → 警徽流失', () => {
    expect(start().signup().s.sheriffLost).toBe(true);
    const all = start().signup(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
    expect(all.s).toMatchObject({ sheriffLost: true, sheriff: null, phase: 'DAY_SPEECH' });
  });
  it('一人上警 → 直接当选', () => {
    const g = start().signup(5);
    expect(g.s).toMatchObject({ sheriff: 5, phase: 'SPEECH_ORDER' });
  });
  it('退水后剩一人当选，剩零人流失；退水者不能投票', () => {
    const g = start().signup(5, 1).talk();
    g.sheriff(1, 'withdraw').sheriff(5, 'stay');
    expect(g.s.sheriff).toBe(5);
    const h = start().signup(5, 1).talk();
    h.sheriff(1, 'withdraw').sheriff(5, 'withdraw');
    expect(h.s.sheriffLost).toBe(true);
    const k = start().signup(5, 1, 2).talk();
    k.sheriff(1, 'withdraw').sheriff(5, 'stay').sheriff(2, 'stay');
    k.reject(1, { action: 'vote', target: 5 }, 'NOT_YOUR_TURN');
    k.reject(3, { action: 'vote', target: 1 }, 'INVALID_TARGET');
  });
  const voting = () => {
    const g = start().signup(5, 1).talk();
    return g.sheriff(1, 'stay').sheriff(5, 'stay');
  };
  it('最高票当选；全员弃票流失', () => {
    expect(voting().ballots({ 2: 1, 6: 5, 7: 5 }).s.sheriff).toBe(5);
    expect(voting().ballots({}).s.sheriffLost).toBe(true);
  });
  it('平票 PK 后当选；再平流失', () => {
    const g = voting().ballots({ 2: 1, 6: 5 });
    expect(g.s.phase).toBe('SHERIFF_PK_SPEECH');
    expect(g.s.speech?.order).toEqual([1, 5]);
    g.talk().ballots({ 6: 5 });
    expect(g.s.sheriff).toBe(5);
    expect(voting().ballots({ 2: 1, 6: 5 }).talk().ballots({ 2: 1, 6: 5 }).s.sheriffLost).toBe(true);
    expect(voting().ballots({ 2: 1, 6: 5 }).talk().ballots({}).s.sheriffLost).toBe(true);
  });
  it('警上发言从随机候选人开始按座位号循环', () => {
    const order = start().signup(2, 5, 9).s.speech?.order as number[];
    const i = order.indexOf(2);
    expect([...order.slice(i), ...order.slice(0, i)]).toEqual([2, 5, 9]);
  });
  it('昨夜被刀的人仍可竞选，公布死讯后移交警徽', () => {
    const g = new Game('complex', TWELVE).passNight(9).signup(9);
    expect(g.s).toMatchObject({ sheriff: 9, phase: 'BADGE' });
    g.act(9, { action: 'badge', target: 5 });
    expect(g.s).toMatchObject({ sheriff: 5, phase: 'LAST_WORDS' });
  });
  it('简单模式没有警长竞选', () => {
    expect(new Game('simple', NINE).passNight(0).s.phase).toBe('DAY_SPEECH');
  });
});

describe('警长权力', () => {
  it('1.5 票改变放逐结果', () => {
    const g = new Game('complex', TWELVE).passNight(0).signup(5);
    g.act(5, { action: 'order', choice: 'up' }).talk().ballots({ 5: 1, 2: 9 });
    expect(g.last('exile').data.seat).toBe(1);
  });
  it('移交、撕毁、超时撕毁', () => {
    const exiled = () => {
      const g = new Game('complex', TWELVE).passNight(0).signup(9);
      return g.act(9, { action: 'order', choice: 'up' }).talk().ballots({ 1: 9, 2: 9 });
    };
    const g = exiled();
    expect(g.s.phase).toBe('BADGE');
    g.reject(9, { action: 'badge', target: 9 }, 'INVALID_TARGET');
    expect(g.act(9, { action: 'badge', target: 3 }).s.sheriff).toBe(3);
    const torn = exiled().act(9, { action: 'badge', target: 0 });
    expect(torn.s).toMatchObject({ sheriff: null, sheriffLost: true });
    expect(exiled().timeout().s).toMatchObject({ sheriff: null, sheriffLost: true });
  });
});

describe('发言顺序', () => {
  it('警长顺序 / 逆序，警长最后', () => {
    const up = new Game('complex', TWELVE).passNight(0).signup(5).act(5, { action: 'order', choice: 'up' });
    expect(up.s.speech?.order).toEqual([6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5]);
    const down = new Game('complex', TWELVE).passNight(0).signup(5).act(5, { action: 'order', choice: 'down' });
    expect(down.s.speech?.order).toEqual([4, 3, 2, 1, 12, 11, 10, 9, 8, 7, 6, 5]);
  });
  it('无警长：从最小死者下一号开始，死者跳过', () => {
    const g = new Game('simple', NINE);
    g.passNight(8, { witch: { action: 'witch', choice: 'poison', target: 9 } }).settle();
    expect(g.s.speech?.order).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const h = new Game('simple', NINE).passNight(7).settle();
    expect(h.s.speech?.order).toEqual([8, 9, 1, 2, 3, 4, 5, 6]);
  });
  it('平安夜随机起点可复现', () => {
    const order = (seed: number) => new Game('simple', NINE, seed).passNight(0).s.speech?.order;
    expect(order(11)).toEqual(order(11));
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((x) => order(x)?.[0])).size).toBeGreaterThan(1);
  });
  it('没轮到时不能发言，超长被拒', () => {
    const g = new Game('simple', NINE).passNight(7).settle();
    expect(g.reject(9, { action: 'speak', text: '抢话' }, 'NOT_YOUR_TURN')).toContain('现在是 8 号');
    expect(g.reject(8, { action: 'speak', text: '长'.repeat(401) }, 'TOO_LONG')).toContain('401');
    g.speak(8, '长'.repeat(400));
  });
});

describe('自爆', () => {
  const day1 = (...runners: number[]) => new Game('complex', TWELVE).passNight(0).signup(...runners);

  it('竞选中自爆：警徽流失，首夜死者仍有遗言，然后天黑', () => {
    const g = new Game('complex', TWELVE).passNight(9).signup(1, 5);
    g.act(2, { action: 'explode', text: '我是狼' });
    expect(g.s).toMatchObject({ sheriffLost: true, phase: 'LAST_WORDS' });
    expect(g.pending(9)?.label).toBe('遗言');
    expect(g.last('deaths').data.seats).toEqual([9]);
    g.speak(9);
    expect(g.s).toMatchObject({ phase: 'NIGHT_ACTIONS', day: 2 });
  });
  it('白天自爆取消剩余发言和投票，直接天黑，自爆者无遗言', () => {
    const g = day1();
    g.act(2, { action: 'explode', text: '再见' });
    expect(g.s).toMatchObject({ phase: 'NIGHT_ACTIONS', day: 2 });
    expect(g.of('vote_result')).toHaveLength(0);
    expect(g.dead()).toEqual([2]);
  });
  it('白狼王带走猎人 → 猎人开枪', () => {
    const g = day1().act(1, { action: 'explode', text: '走', target: 7 });
    expect(g.s.phase).toBe('SHOOT');
    g.act(7, { action: 'shoot', target: 2 });
    expect(g.dead()).toEqual([1, 2, 7]);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
  });
  it('白狼王带走警长 → 移交警徽', () => {
    const g = day1(9).act(9, { action: 'order', choice: 'up' }).act(1, { action: 'explode', text: '走', target: 9 });
    expect(g.s.phase).toBe('BADGE');
    expect(g.act(9, { action: 'badge', target: 5 }).s).toMatchObject({ sheriff: 5, phase: 'NIGHT_ACTIONS' });
  });
  it('白狼王被放逐不能带人（遗言阶段不能自爆）', () => {
    const g = day1().talk().ballots({ 5: 1, 6: 1 });
    expect(g.s.phase).toBe('LAST_WORDS');
    g.reject(1, { action: 'explode', text: '走', target: 5 }, 'DEAD');
  });
  it('普通狼人不能带人；好人不能自爆；投票和夜晚不能自爆；简单模式没有自爆', () => {
    const g = day1();
    g.reject(2, { action: 'explode', text: '走', target: 5 }, 'INVALID_TARGET');
    g.reject(9, { action: 'explode', text: '走' }, 'NOT_YOUR_TURN');
    g.reject(2, { action: 'explode', text: '长'.repeat(101) }, 'TOO_LONG');
    g.talk();
    g.reject(2, { action: 'explode', text: '走' }, 'WRONG_PHASE');
    g.ballots({});
    g.reject(2, { action: 'explode', text: '走' }, 'WRONG_PHASE');
    new Game('simple', NINE).passNight(0).reject(1, { action: 'explode', text: '走' }, 'WRONG_PHASE');
  });
  it('同一时刻多人自爆：后到的被拒绝', () => {
    day1().act(2, { action: 'explode', text: '走' }).reject(3, { action: 'explode', text: '走' }, 'WRONG_PHASE');
  });
  it('竞选中带走昨夜死者：死讯照常公布，他保留遗言', () => {
    const g = new Game('complex', TWELVE).passNight(9).signup(1, 5).act(1, { action: 'explode', text: '走', target: 9 });
    expect(g.last('deaths').data.seats).toEqual([9]);
    expect(g.pending(9)?.label).toBe('遗言');
  });
  it('竞选中带走昨夜被毒的猎人：不能开枪', () => {
    const g = new Game('complex', TWELVE).passNight(0, { witch: { action: 'witch', choice: 'poison', target: 7 } }).signup(1, 5);
    g.act(1, { action: 'explode', text: '走', target: 7 });
    expect(g.s.phase).toBe('LAST_WORDS');
  });
});

describe('放逐平票', () => {
  it('简单模式无人出局；全员弃票无人出局', () => {
    const g = new Game('simple', NINE).passNight(0).talk().ballots({ 1: 4, 2: 5 });
    expect(g.s).toMatchObject({ phase: 'NIGHT_ACTIONS', day: 2 });
    expect(g.dead()).toEqual([]);
    expect(new Game('simple', NINE).passNight(0).talk().ballots({}).last('exile').data.seat).toBe(0);
  });
  it('复杂模式 PK：平票者发言、其余人投；再平无人出局', () => {
    const pk = () => new Game('complex', TWELVE).passNight(0).signup().talk().ballots({ 1: 9, 2: 4 });
    const g = pk();
    expect(g.s.speech).toMatchObject({ kind: 'exile_pk', order: [4, 9] });
    g.talk();
    expect(g.s.vote?.voters).toEqual([1, 2, 3, 5, 6, 7, 8, 10, 11, 12]);
    g.reject(4, { action: 'vote', target: 9 }, 'NOT_YOUR_TURN');
    g.ballots({ 1: 9 });
    expect(g.last('exile').data.seat).toBe(9);
    expect(pk().talk().ballots({ 1: 9, 2: 4 }).last('exile').data.seat).toBe(0);
  });
  it('不能投自己、不能投死人，截止前可以改票', () => {
    const g = new Game('simple', NINE).passNight(7).settle().talk();
    g.reject(1, { action: 'vote', target: 1 }, 'INVALID_TARGET');
    g.reject(1, { action: 'vote', target: 7 }, 'INVALID_TARGET');
    g.vote(1, 2).vote(1, 3);
    expect(g.s.vote?.ballots[1]).toBe(3);
  });
});

describe('胜负', () => {
  it('屠神', () => {
    const g = new Game('simple', '狼预民民').passNight(2);
    expect(g.s.result).toMatchObject({ winner: 'wolf', reason: '神职全部出局' });
    expect(g.s.phase).toBe('GAME_OVER');
  });
  it('屠民', () => {
    const g = new Game('simple', '狼狼预女猎民').passNight(6);
    expect(g.s.result).toMatchObject({ winner: 'wolf', reason: '平民全部出局' });
  });
  it('狼全死，好人胜，且不再触发遗言', () => {
    const g = new Game('simple', '狼预民民').passNight(0).talk().ballots({ 2: 1 });
    expect(g.s.result?.winner).toBe('good');
    expect(g.s.deathQueue).toEqual([]);
  });
  it('同时成立判狼胜', () => {
    const g = new Game('simple', '狼女民民').passNight(2, { witch: { action: 'witch', choice: 'poison', target: 1 } });
    expect(g.dead()).toEqual([1, 2]);
    expect(g.s.result?.winner).toBe('wolf');
  });
  it('判定成立后猎人不再开枪', () => {
    const g = new Game('simple', '狼猎民民').passNight(2);
    expect(g.s.result?.winner).toBe('wolf');
    expect(g.pending(2)).toBeNull();
  });
  it('结束时公开全部身份；之后任何动作都被拒绝', () => {
    const g = new Game('simple', '狼预民民').passNight(2);
    expect(g.last('game_over').text).toContain('1 号「P1」狼人');
    g.reject(1, { action: 'night', target: 3 }, 'WRONG_PHASE');
  });
  it('第 20 天结束仍未分胜负判平局', () => {
    const g = new Game('simple', NINE);
    for (let day = 1; day <= 20; day++) g.passNight(0).talk().ballots({});
    expect(g.s.result?.winner).toBe('draw');
    expect(g.s.day).toBe(20);
  });
});

describe('超时默认动作', () => {
  it('夜晚：守卫空守、预言家不验、空刀、女巫不用药', () => {
    const g = new Game('complex', TWELVE).timeout();
    expect(g.lastTimeouts).toEqual([1, 2, 3, 4, 5, 8]);
    expect(g.s.night).toMatchObject({ knife: 0 });
    expect(g.s.night.guardTarget).toBeUndefined();
    g.timeout();
    expect(g.lastTimeouts).toEqual([6]);
    expect(g.s.witch).toEqual({ antidote: true, poison: true });
  });
  it('已投刀但意见不一致的狼人不算超时', () => {
    const g = new Game('simple', '狼狼预女民民').night(1, 5).night(2, 6).night(3, 1).timeout();
    expect(g.lastTimeouts).toEqual([]);
  });
  it('报名算不上警；发言记为超时；退水算留下；投票弃票；方向默认顺序', () => {
    const g = new Game('complex', TWELVE).passNight(0);
    g.sheriff(5, 'run').sheriff(6, 'run').timeout();
    expect(g.s.election?.candidates).toEqual([5, 6]);
    g.timeout();
    expect(g.last('speech').text).toContain('（超时未发言）');
    g.timeout();
    expect(g.s.phase).toBe('SHERIFF_WITHDRAW');
    g.timeout();
    expect(g.s.vote?.candidates).toEqual([5, 6]);
    g.vote(1, 5).timeout();
    expect(g.s.sheriff).toBe(5);
    g.timeout();
    expect(g.s.speech?.order[0]).toBe(6);
    while (g.s.phase === 'DAY_SPEECH') g.timeout();
    expect(g.s.phase).toBe('EXILE_VOTE');
    g.timeout();
    expect(g.last('exile').data.seat).toBe(0);
  });
  it('猎人超时不开枪，遗言超时跳过', () => {
    const g = new Game('simple', NINE).passNight(6);
    g.timeout();
    expect(g.s.phase).toBe('LAST_WORDS');
    g.timeout();
    expect(g.s.phase).toBe('DAY_SPEECH');
    expect(g.dead()).toEqual([6]);
  });
  it('宽限 5 秒内仍可提交；没到点 tick 不推进', () => {
    const g = new Game('simple', '狼狼预女民民');
    g.wait(g.s.phaseEndsAt - g.now + 4_999);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
    g.night(3, 1).wait(1);
    expect(g.s.phase).toBe('NIGHT_WITCH');
  });
  it('全部提交时提前推进', () => {
    const g = new Game('simple', '狼狼预女民民').night(1, 5).night(2, 5);
    expect(g.s.phase).toBe('NIGHT_ACTIONS');
    g.night(3, 1);
    expect(g.s.phase).toBe('NIGHT_WITCH');
  });
});

describe('非法动作', () => {
  it('死者不能行动', () => {
    const g = new Game('simple', NINE).passNight(7).settle();
    g.reject(7, { action: 'speak', text: '我还想说' }, 'DEAD');
    g.reject(7, { action: 'vote', target: 1 }, 'DEAD');
  });
  it('错误信息带可选目标和可照抄的命令，状态不变', () => {
    const g = new Game('simple', NINE).passNight(7).settle().talk();
    const r = reduce(g.s, { kind: 'action', seat: 1, act: { action: 'vote', target: 7 } }, g.ctx);
    expect(r.error?.message).toContain('可选目标：2 3 4 5 6 8 9');
    expect(r.error?.next).toBe('wolf vote <座位号>');
  });
  it('平民夜里没有动作', () => {
    new Game('simple', NINE).reject(7, { action: 'night', target: 1 }, 'NOT_YOUR_TURN');
  });
});
