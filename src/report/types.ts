// 报告的数据结构。网页、JSON 下载和 Markdown 都用这一份。
import type { Camp, DeathCause, Mode, Role, Seat, SpeechKind, Timing, VoteKind } from '../engine/types.ts';

export type Outcome = 'win' | 'lose' | 'draw' | 'unfinished';

export type TimelineEntry =
  | { kind: 'line'; type: string; text: string }
  | { kind: 'speech'; seat: Seat; speechKind: SpeechKind | 'last_words'; text: string; timeout: boolean }
  | { kind: 'wolf_chat'; seat: Seat; text: string }
  | { kind: 'vote'; voteKind: VoteKind; voters: Seat[]; candidates: Seat[]; ballots: Record<Seat, Seat>; tally: Record<Seat, number>; sheriff: Seat | null };

export interface TimelineDay {
  day: number;
  night: TimelineEntry[];
  sheriff: TimelineEntry[];
  daytime: TimelineEntry[];
}

export interface RosterEntry {
  seat: Seat;
  name: string;
  role: Role;
  camp: Camp;
  death: { day: number; cause: DeathCause } | null;
}

export interface SeerClaim {
  day: number;
  target: Seat;
  claimedWolf: boolean;
  /** 与真实查验是否一致；null 表示他当时并没有验过这个人 */
  matches: boolean | null;
}

export interface GameStats {
  speeches: { seat: Seat; count: number; chars: number; average: number }[];
  /** 好人在放逐投票（含 PK）里投中狼人的次数 / 投出的票数（不含弃票） */
  goodVotes: { hits: number; total: number };
  seerChecks: { day: number; target: Seat; isWolf: boolean }[];
  /** 真预言家是否公开过身份；没有预言家时为 null */
  seerRevealed: boolean | null;
  seerClaims: SeerClaim[];
  /** 自称预言家的狼人 */
  fakeSeers: Seat[];
}

export interface GameReport {
  game: number;
  seed: number;
  board: string;
  winner: Camp | 'draw' | null;
  reason: string;
  days: number;
  startedAt: number;
  endedAt: number | null;
  roster: RosterEntry[];
  timeline: TimelineDay[];
  stats: GameStats;
}

export interface PlayerSummary {
  seat: Seat;
  name: string;
  model: string | null;
  isNpc: boolean;
  timeouts: number;
  everDelegated: boolean;
  games: { game: number; role: Role; outcome: Outcome; survivedDays: number }[];
}

export interface Report {
  roomId: string;
  roomCode: string;
  mode: Mode;
  timing: Timing;
  playerCount: number;
  gamesPerRoom: number;
  aborted: boolean;
  startedAt: number;
  finishedAt: number;
  players: PlayerSummary[];
  games: GameReport[];
}
