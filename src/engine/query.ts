// 对局状态的只读查询：谁活着、谁是狼、谁现在必须行动、可以选谁。
import { isWolfRole } from './constants.ts';
import type { ActionName, GameState, Mode, OptionalAction, Phase, Role, Seat } from './types.ts';

export function allSeats(s: GameState): Seat[] {
  return Object.keys(s.roles).map(Number).sort((a, b) => a - b);
}

export function aliveSeats(s: GameState): Seat[] {
  return allSeats(s).filter((seat) => s.alive[seat]);
}

export function isWolf(s: GameState, seat: Seat): boolean {
  return isWolfRole(s.roles[seat] as Role);
}

export function wolfSeats(s: GameState): Seat[] {
  return allSeats(s).filter((seat) => isWolf(s, seat));
}

export function aliveWolves(s: GameState): Seat[] {
  return wolfSeats(s).filter((seat) => s.alive[seat]);
}

export function seatOf(s: GameState, role: Role): Seat | null {
  return allSeats(s).find((seat) => s.roles[seat] === role) ?? null;
}

/** 从 start 开始按座位号循环排列（start 不在列表里时，从比它大的第一个开始） */
export function circleFrom(seats: Seat[], start: Seat, direction: 'up' | 'down' = 'up'): Seat[] {
  const sorted = [...seats].sort((a, b) => a - b);
  if (direction === 'up') {
    return [...sorted.filter((x) => x >= start), ...sorted.filter((x) => x < start)];
  }
  sorted.reverse();
  return [...sorted.filter((x) => x <= start), ...sorted.filter((x) => x > start)];
}

/** 顺序：从警长下一号升序；逆序：降序。警长最后发言。 */
export function sheriffOrder(s: GameState, sheriff: Seat, direction: 'up' | 'down'): Seat[] {
  const others = aliveSeats(s).filter((x) => x !== sheriff);
  return [...circleFrom(others, sheriff, direction), sheriff];
}

const SPEECH_PHASES: ReadonlySet<Phase> = new Set(['SHERIFF_SPEECH', 'SHERIFF_PK_SPEECH', 'DAY_SPEECH', 'EXILE_PK_SPEECH']);
const VOTE_PHASES: ReadonlySet<Phase> = new Set(['SHERIFF_VOTE', 'SHERIFF_PK_VOTE', 'EXILE_VOTE', 'EXILE_PK_VOTE']);
const QUEUE_ACTION: Partial<Record<Phase, ActionName>> = { BADGE: 'badge', SHOOT: 'shoot', LAST_WORDS: 'speak' };

export function isSpeechPhase(phase: Phase): boolean {
  return SPEECH_PHASES.has(phase);
}
export function isVotePhase(phase: Phase): boolean {
  return VOTE_PHASES.has(phase);
}
export function canExplodeIn(phase: Phase): boolean {
  return isSpeechPhase(phase) || phase === 'SHERIFF_WITHDRAW';
}

export function currentSpeaker(s: GameState): Seat | null {
  if (!isSpeechPhase(s.phase)) return null;
  return s.speech?.order[s.speech.idx] ?? null;
}

export function seerTargets(s: GameState, seat: Seat): Seat[] {
  const checked = new Set(s.seerChecks.map((c) => c.target));
  return aliveSeats(s).filter((x) => x !== seat && !checked.has(x));
}

export function guardTargets(s: GameState): Seat[] {
  return aliveSeats(s).filter((x) => x !== s.guardLast);
}

/** 女巫是否还有药 */
export function witchHasPotion(s: GameState): boolean {
  return s.witch.antidote || s.witch.poison;
}

/** 女巫此刻能不能用解药 */
export function witchCanSave(s: GameState, seat: Seat, mode: Mode): boolean {
  const knife = s.night.knife ?? 0;
  if (!s.witch.antidote || knife === 0) return false;
  if (knife !== seat) return true;
  return mode === 'simple' && s.day === 1;
}

/** 这个座位现在“必须”做的动作；没有则为 null */
export function todo(s: GameState, seat: Seat): ActionName | null {
  const alive = s.alive[seat] === true;
  switch (s.phase) {
    case 'NIGHT_ACTIONS': {
      if (!alive) return null;
      if (isWolf(s, seat)) return s.night.knife === undefined && s.night.wolfVotes[seat] === undefined ? 'night' : null;
      if (s.roles[seat] === 'seer') return s.night.seerTarget === undefined && seerTargets(s, seat).length > 0 ? 'night' : null;
      if (s.roles[seat] === 'guard') return s.night.guardTarget === undefined ? 'night' : null;
      return null;
    }
    case 'NIGHT_WITCH':
      return alive && s.roles[seat] === 'witch' && witchHasPotion(s) && !s.night.witch ? 'witch' : null;
    case 'SHERIFF_SIGNUP':
      return alive && s.signup?.[seat] === undefined ? 'sheriff' : null;
    case 'SHERIFF_WITHDRAW':
      return s.election?.candidates.includes(seat) && s.withdraw?.[seat] === undefined ? 'sheriff' : null;
    case 'SPEECH_ORDER':
      return s.sheriff === seat ? 'order' : null;
    case 'BADGE':
    case 'SHOOT':
    case 'LAST_WORDS':
      return s.deathQueue[0]?.seat === seat ? (QUEUE_ACTION[s.phase] ?? null) : null;
    default:
      if (isSpeechPhase(s.phase)) return currentSpeaker(s) === seat ? 'speak' : null;
      if (isVotePhase(s.phase)) {
        return s.vote?.voters.includes(seat) && s.vote.ballots[seat] === undefined ? 'vote' : null;
      }
      return null;
  }
}

export function seatsWithTodo(s: GameState): Seat[] {
  return allSeats(s).filter((seat) => todo(s, seat) !== null);
}

/** 随时可做、不影响阶段推进的动作 */
export function optionalActions(s: GameState, seat: Seat, mode: Mode): OptionalAction[] {
  if (!s.alive[seat] || !isWolf(s, seat)) return [];
  const out: OptionalAction[] = [];
  if (s.phase === 'NIGHT_ACTIONS') out.push('wolf_chat');
  if (mode === 'complex' && canExplodeIn(s.phase)) out.push('explode');
  return out;
}
