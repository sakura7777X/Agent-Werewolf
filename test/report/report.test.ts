import { describe, expect, it } from 'vitest';
import { claimsSeer, parseChecks } from '../../src/report/claims.ts';
import { buildReport } from '../../src/report/build.ts';
import { reportMarkdown } from '../../src/report/markdown.ts';
import type { GameEvent } from '../../src/engine/index.ts';
import type { RoomData } from '../../src/room/model.ts';
import { Game } from '../engine/helpers.ts';

function toRoom(g: Game): RoomData {
  return {
    record: {
      roomCode: 'ABCDEF', roomId: 'r1', joinKey: '', reportKey: '', origin: '', config: { ...g.config, gamesPerRoom: 1 }, status: 'FINISHED',
      gameNo: 1, createdAt: 0, startedAt: 0, finishedAt: 60_000, stageEndsAt: null, stagePausedMs: null, aborted: false, reportSaved: false,
      games: [{ game: 1, seed: 7, startedAt: 0, endedAt: 1, days: g.s.day, winner: g.s.result?.winner ?? null, reason: g.s.result?.reason ?? '', roles: g.s.roles }],
      npcRng: 0, npcDue: {}, joinFails: 0, joinLockedUntil: 0, hiddenDelegation: {},
    },
    players: g.players.map((p) => ({ ...p, cursor: 0, totalTimeouts: 0, everDelegated: false })),
    events: g.events.map((e, i): GameEvent => ({ ...e, seq: i + 1, ts: 0 })),
    game: g.s,
  };
}

describe('识别自称预言家', () => {
  it.each(['我是预言家，昨晚验了 6 号，是狼人', '我才是真预言家', '预言家在此，3 号金水'])('是：%s', (t) => expect(claimsSeer(t)).toBe(true));
  it.each(['我不是预言家', '3 号说他是预言家', '我站边 5 号预言家', '如果我是预言家我会验他'])('不是：%s', (t) => expect(claimsSeer(t)).toBe(false));
  it('读出报的验人', () => {
    expect(parseChecks('昨晚验了 6 号，是狼人。3 号金水，查杀 5 号')).toEqual([
      { target: 6, claimedWolf: true }, { target: 3, claimedWolf: false }, { target: 5, claimedWolf: true },
    ]);
  });
});

describe('报告', () => {
  it('包含夜间行动、发言、投票、死因、命中率和谎报检测', () => {
    const g = new Game('simple', '狼狼狼预女猎民民民');
    g.night(4, 1).passNight(8, { witch: { action: 'witch', choice: 'none' } }).speak(8, '我是好人');
    while (g.s.phase === 'DAY_SPEECH') {
      const seat = g.s.speech?.order[g.s.speech.idx] as number;
      g.speak(seat, seat === 4 ? '我是预言家，昨晚验了 1 号，是好人' : seat === 2 ? '我是预言家，昨晚验了 7 号，是狼人' : '过');
    }
    g.ballots({ 4: 1, 5: 1, 7: 1, 9: 2, 1: 4 }).speak(1).passNight(7, { witch: { action: 'witch', choice: 'none' } });
    g.talk().ballots({ 4: 2, 5: 2 }).speak(2).passNight(9);
    const r = buildReport(toRoom(g));
    const game = r.games[0]!;
    expect(game.winner).toBe('wolf');
    expect(game.roster.map((p) => p.death?.cause ?? null)).toEqual(['exile', 'exile', null, null, null, null, 'knife', 'knife', 'knife']);
    expect(game.timeline.map((d) => d.day)).toEqual([1, 2, 3]);
    expect(game.stats.goodVotes).toEqual({ hits: 6, total: 6 });
    expect(game.stats).toMatchObject({ seerRevealed: true, fakeSeers: [2], seerClaims: [{ target: 1, claimedWolf: false, matches: false }] });
    expect(r.players[2]?.games[0]).toMatchObject({ role: 'werewolf', outcome: 'win', survivedDays: 3 });
    const md = reportMarkdown(r);
    expect(md).toContain('谎报');
    expect(md).toContain('第 2 夜被狼人刀杀');
    expect(md).toContain('放逐投票：1→4');
  });

  it('复杂局里白狼王在竞选中带走昨夜死者，死因仍是刀杀', () => {
    const g = new Game('complex', '王狼狼狼预女猎守民民民民').passNight(9).signup(1, 5).act(1, { action: 'explode', text: '走', target: 9 });
    const roster = buildReport(toRoom(g)).games[0]!.roster;
    expect(roster[8]?.death?.cause).toBe('knife');
    expect(roster[0]?.death?.cause).toBe('explode');
  });
});
