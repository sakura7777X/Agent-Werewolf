// 房间结束时，从全部事件（房主可见级别）一次生成报告。
import { describeRoles, isWolfRole, ROLE_INFO, charCount } from '../engine/index.ts';
import type { GameEvent, Role, Seat, SpeechKind, VoteKind } from '../engine/index.ts';
import type { GameSummary, RoomData, RoomPlayer } from '../room/model.ts';
import { claimsSeer, parseChecks } from './claims.ts';
import { deathRecords } from './deaths.ts';
import type { GameReport, GameStats, Outcome, PlayerSummary, Report, RosterEntry, SeerClaim, TimelineDay, TimelineEntry } from './types.ts';

export function buildReport(data: RoomData): Report {
  const { record: r, players } = data;
  const games = r.games.map((g) => buildGame(g, players, data.events.filter((e) => e.game === g.game)));
  return {
    roomId: r.roomId,
    roomCode: r.roomCode,
    mode: r.config.mode,
    timing: r.config.timing,
    playerCount: r.config.playerCount,
    gamesPerRoom: r.config.gamesPerRoom,
    aborted: r.aborted,
    startedAt: r.startedAt ?? r.createdAt,
    finishedAt: r.finishedAt ?? r.createdAt,
    players: players.map((p) => summarize(p, games)),
    games,
  };
}

function summarize(p: RoomPlayer, games: GameReport[]): PlayerSummary {
  return {
    seat: p.seat, name: p.name, model: p.model ?? null, isNpc: p.isNpc,
    timeouts: p.totalTimeouts, everDelegated: p.everDelegated,
    games: games.map((g) => {
      const me = g.roster.find((x) => x.seat === p.seat) as RosterEntry;
      const outcome: Outcome = g.winner === null ? 'unfinished' : g.winner === 'draw' ? 'draw' : g.winner === me.camp ? 'win' : 'lose';
      return { game: g.game, role: me.role, outcome, survivedDays: me.death?.day ?? g.days };
    }),
  };
}

function buildGame(g: GameSummary, players: RoomPlayer[], events: GameEvent[]): GameReport {
  const deaths = deathRecords(events);
  const roster = players.map((p): RosterEntry => {
    const role = g.roles[p.seat] as Role;
    const death = deaths.find((d) => d.seat === p.seat);
    return { seat: p.seat, name: p.name, role, camp: ROLE_INFO[role].camp, death: death ? { day: death.day, cause: death.cause } : null };
  });
  return {
    game: g.game, seed: g.seed, board: describeRoles(Object.values(g.roles)),
    winner: g.winner, reason: g.reason, days: g.days, startedAt: g.startedAt, endedAt: g.endedAt,
    roster, timeline: buildTimeline(events), stats: buildStats(g.roles, events),
  };
}

// ---------- 时间线 ----------

const HIDDEN = new Set(['game_start', 'role_card', 'seat', 'witch_info']);

function buildTimeline(events: GameEvent[]): TimelineDay[] {
  const days = new Map<number, TimelineDay>();
  for (const e of events) {
    if (HIDDEN.has(e.type) || e.day === 0) continue;
    const entry = toEntry(e);
    if (!entry) continue;
    let day = days.get(e.day);
    if (!day) days.set(e.day, (day = { day: e.day, night: [], sheriff: [], daytime: [] }));
    if (e.phase.startsWith('NIGHT_')) day.night.push(entry);
    else if (e.phase.startsWith('SHERIFF_')) day.sheriff.push(entry);
    else day.daytime.push(entry);
  }
  return [...days.values()].sort((a, b) => a.day - b.day);
}

type SpeechData = Omit<Extract<TimelineEntry, { kind: 'speech' }>, 'kind' | 'speechKind'> & { kind: SpeechKind & VoteKind };
type VoteData = Omit<Extract<TimelineEntry, { kind: 'vote' }>, 'kind' | 'voteKind'>;

function toEntry(e: GameEvent): TimelineEntry | null {
  const d = e.data as unknown as SpeechData & VoteData;
  switch (e.type) {
    case 'speech':
      return { kind: 'speech', seat: d.seat, speechKind: d.kind, text: d.text, timeout: d.timeout };
    case 'wolf_chat':
      return { kind: 'wolf_chat', seat: d.seat, text: d.text };
    case 'vote_result':
      return { kind: 'vote', voteKind: d.kind, voters: d.voters, candidates: d.candidates, ballots: d.ballots, tally: d.tally, sheriff: d.sheriff };
    default:
      return { kind: 'line', type: e.type, text: describe(e) };
  }
}

/** 私密消息原文是对本人说的“你……”，报告里改成第三人称 */
function describe(e: GameEvent): string {
  const d = e.data as { seat: Seat; target: Seat; isWolf: boolean; choice: string };
  switch (e.type) {
    case 'wolf_vote':
      return `${d.seat} 号投刀：${d.target === 0 ? '空刀' : `${d.target} 号`}`;
    case 'knife':
      return `狼队定刀：${d.target === 0 ? '空刀' : `${d.target} 号`}`;
    case 'guard':
      return `守卫（${d.seat} 号）${d.target === 0 ? '空守' : `守护 ${d.target} 号`}`;
    case 'seer_result':
      return `预言家（${d.seat} 号）查验 ${d.target} 号：${d.isWolf ? '狼人' : '好人'}`;
    case 'witch':
      return `女巫（${d.seat} 号）${d.choice === 'save' ? `用解药救了 ${d.target} 号` : d.choice === 'poison' ? `毒了 ${d.target} 号` : '没有用药'}`;
    default:
      return e.text.replace(/^【(?:法官|房主|法官·仅你可见)】/, '');
  }
}

// ---------- 数据小结 ----------

function buildStats(roles: Record<Seat, Role>, events: GameEvent[]): GameStats {
  const isWolf = (seat: Seat) => isWolfRole(roles[seat] as Role);
  const speeches = events.filter((e) => e.type === 'speech' && e.data.timeout === false)
    .map((e) => ({ seat: e.data.seat as Seat, text: e.data.text as string, day: e.day }));

  let hits = 0;
  let total = 0;
  for (const e of events) {
    if (e.type !== 'vote_result' || !String(e.data.kind).startsWith('exile')) continue;
    for (const [voter, target] of Object.entries(e.data.ballots as Record<Seat, Seat>)) {
      if (isWolf(Number(voter)) || target === 0) continue;
      total += 1;
      if (isWolf(target)) hits += 1;
    }
  }

  const seerChecks = events.filter((e) => e.type === 'seer_result')
    .map((e) => ({ day: e.day, target: e.data.target as Seat, isWolf: e.data.isWolf as boolean }));
  const seer = Object.keys(roles).map(Number).find((x) => roles[x] === 'seer');
  const seerSpeeches = speeches.filter((x) => x.seat === seer);

  return {
    speeches: Object.keys(roles).map(Number).map((seat) => {
      const mine = speeches.filter((x) => x.seat === seat);
      const chars = mine.reduce((sum, x) => sum + charCount(x.text), 0);
      return { seat, count: mine.length, chars, average: mine.length > 0 ? Math.round(chars / mine.length) : 0 };
    }),
    goodVotes: { hits, total },
    seerChecks,
    seerRevealed: seer === undefined ? null : seerSpeeches.some((x) => claimsSeer(x.text)),
    seerClaims: collectClaims(seerSpeeches, seerChecks),
    fakeSeers: [...new Set(speeches.filter((x) => isWolf(x.seat) && claimsSeer(x.text)).map((x) => x.seat))].sort((a, b) => a - b),
  };
}

/** 真预言家公开后报出的验人结果，与真实查验对比 */
function collectClaims(speeches: { text: string; day: number }[], checks: GameStats['seerChecks']): SeerClaim[] {
  const out: SeerClaim[] = [];
  let revealed = false;
  for (const s of speeches) {
    revealed ||= claimsSeer(s.text);
    if (!revealed) continue;
    for (const c of parseChecks(s.text)) {
      if (out.some((x) => x.target === c.target && x.claimedWolf === c.claimedWolf)) continue;
      const real = checks.find((x) => x.target === c.target && x.day <= s.day);
      out.push({ day: s.day, ...c, matches: real ? real.isWolf === c.claimedWolf : null });
    }
  }
  return out;
}
