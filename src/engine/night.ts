// 夜晚：第一段（守卫、狼人、预言家同时行动）、第二段（女巫）、结算。
import { GHOST_MS, WOLF_CHAT_MAX, WOLF_CHAT_PER_NIGHT, MAX_DAY } from './constants.ts';
import {
  aliveSeats, aliveWolves, guardTargets, isWolf, seatOf, seerTargets, todo, witchCanSave, witchHasPotion,
} from './query.ts';
import { charCount, quote, sanitizeText } from './text.ts';
import { GameError, type Step, type Turn } from './turn.ts';
import type { DeathCause, NightRole, Seat, Action } from './types.ts';
import { endGame } from './win.ts';

export function startNight(t: Turn): Step {
  const s = t.s;
  if (s.day >= MAX_DAY) {
    endGame(t, 'draw', `第 ${MAX_DAY} 天结束仍未分出胜负`);
    return null;
  }
  s.day += 1;
  s.night = { wolfVotes: {}, wolfChatCount: {}, ghostDoneAt: {} };
  s.todayDeaths = [];
  s.speech = undefined;
  s.vote = undefined;
  t.enter('NIGHT_ACTIONS');
  t.judge('phase', `天黑请闭眼，第 ${s.day} 夜开始。`);
  markGhosts(t, ['guard', 'seer']);
  return null;
}

/** 本局有这个角色、但他已死或无事可做：安排一次 8–15 秒的假提交，避免别人从节奏上看出来 */
function markGhosts(t: Turn, roles: NightRole[]): void {
  for (const role of roles) {
    const seat = seatOf(t.s, role);
    if (seat !== null && todo(t.s, seat) === null) t.s.night.ghostDoneAt[role] = t.randomMoment(GHOST_MS);
  }
}

function ghostsDone(t: Turn): boolean {
  return Object.values(t.s.night.ghostDoneAt).every((at) => t.ctx.now >= at);
}

function noTodo(t: Turn): boolean {
  return aliveSeats(t.s).every((seat) => todo(t.s, seat) === null);
}

/** 第一段是否可以提前结束 */
export function nightActionsReady(t: Turn): boolean {
  return t.s.night.knife !== undefined && noTodo(t) && ghostsDone(t);
}

export function witchReady(t: Turn): boolean {
  return noTodo(t) && ghostsDone(t);
}

export function nightAction(t: Turn, seat: Seat, target: Seat): void {
  if (isWolf(t.s, seat)) return wolfVote(t, seat, target);
  if (t.s.roles[seat] === 'seer') return seerCheck(t, seat, target);
  if (t.s.roles[seat] === 'guard') return guard(t, seat, target);
  throw new GameError('NOT_YOUR_TURN', '你夜里没有可用的技能，等天亮即可');
}

function wolvesOnly(t: Turn): { audience: Seat[] } {
  return { audience: aliveWolves(t.s) };
}

function wolfVote(t: Turn, seat: Seat, target: Seat): void {
  const s = t.s;
  if (s.night.knife !== undefined) throw new GameError('ALREADY_SUBMITTED', '狼队意见已经一致，今晚的刀已定，不能再改');
  if (target !== 0 && !s.alive[target]) {
    throw new GameError('INVALID_TARGET', `${target} 号不能选。可选目标：${aliveSeats(s).join(' ')}，0 = 空刀`, 'night');
  }
  s.night.wolfVotes[seat] = target;
  t.emit('wolf_vote', 'wolves', `[狼队频道] ${t.label(seat)} 投刀：${target === 0 ? '空刀' : `${target} 号`}`, {
    seat, target, ...wolvesOnly(t),
  });
  const votes = aliveWolves(s).map((x) => s.night.wolfVotes[x]);
  if (votes.every((v) => v !== undefined && v === target)) lockKnife(t, target);
}

function lockKnife(t: Turn, target: Seat): void {
  t.s.night.knife = target;
  t.emit('knife', 'wolves', `[狼队频道] 今晚的刀已定：${target === 0 ? '空刀' : `${target} 号`}`, { target, ...wolvesOnly(t) });
}

/** 截止时仍未一致：多数决；平票按座位号最小的存活狼人；没人投 = 空刀 */
export function decideKnife(t: Turn): void {
  const s = t.s;
  if (s.night.knife !== undefined) return;
  const wolves = aliveWolves(s);
  const counts = new Map<Seat, number>();
  for (const wolf of wolves) {
    const vote = s.night.wolfVotes[wolf];
    if (vote !== undefined) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  }
  if (counts.size === 0) return lockKnife(t, 0);
  const top = Math.max(...counts.values());
  const tied = [...counts].filter(([, n]) => n === top).map(([target]) => target).sort((a, b) => a - b);
  const leaderVote = s.night.wolfVotes[wolves[0] as Seat];
  if (leaderVote !== undefined && tied.includes(leaderVote)) return lockKnife(t, leaderVote);
  lockKnife(t, tied.find((x) => x !== 0) ?? 0);
}

function seerCheck(t: Turn, seat: Seat, target: Seat): void {
  const s = t.s;
  if (s.night.seerTarget !== undefined) throw new GameError('ALREADY_SUBMITTED', '你今晚已经查验过了，等天亮即可');
  const options = seerTargets(s, seat);
  if (options.length === 0) throw new GameError('NOT_YOUR_TURN', '存活的玩家你都验过了，今晚不用查验');
  if (!options.includes(target)) {
    throw new GameError('INVALID_TARGET', `${target} 号不能查验。可选目标：${options.join(' ')}`, 'night');
  }
  s.night.seerTarget = target;
  const wolf = isWolf(s, target);
  s.seerChecks.push({ day: s.day, target, isWolf: wolf });
  t.tell(seat, 'seer_result', `查验结果：${target} 号是${wolf ? '狼人' : '好人'}。`, { seat, target, isWolf: wolf });
}

function guard(t: Turn, seat: Seat, target: Seat): void {
  const s = t.s;
  const options = guardTargets(s);
  if (target !== 0 && !options.includes(target)) {
    const why = target === s.guardLast ? `上一晚刚守过 ${target} 号，不能连续守同一人` : `${target} 号不能守护`;
    throw new GameError('INVALID_TARGET', `${why}。可选目标：${options.join(' ')}，0 = 空守`, 'night');
  }
  s.night.guardTarget = target;
  t.tell(seat, 'guard', target === 0 ? '你今晚选择空守。' : `你今晚守护 ${target} 号。`, { seat, target });
}

export function wolfChat(t: Turn, seat: Seat, raw: string): void {
  const s = t.s;
  const text = sanitizeText(raw);
  const length = charCount(text);
  if (length === 0) throw new GameError('BAD_REQUEST', '狼聊内容不能为空');
  if (length > WOLF_CHAT_MAX) throw new GameError('TOO_LONG', `这条狼聊有 ${length} 字，上限 ${WOLF_CHAT_MAX} 字，请缩短后重发`);
  const sent = s.night.wolfChatCount[seat] ?? 0;
  if (sent >= WOLF_CHAT_PER_NIGHT) throw new GameError('RATE_LIMITED', `每晚最多发 ${WOLF_CHAT_PER_NIGHT} 条狼聊，今晚已用完`);
  s.night.wolfChatCount[seat] = sent + 1;
  t.emit('wolf_chat', 'wolves', `[狼队频道] ${t.label(seat)}：${quote(text)}`, { seat, text, ...wolvesOnly(t) });
}

/** 第一段结束 → 女巫 */
export function startWitch(t: Turn): Step {
  const s = t.s;
  const seat = seatOf(s, 'witch');
  if (seat === null) return 'night_end';
  t.enter('NIGHT_WITCH');
  markGhosts(t, ['witch']);
  if (s.alive[seat] && s.witch.antidote) {
    const knife = s.night.knife ?? 0;
    t.tell(seat, 'witch_info', knife === 0 ? '今晚无人被刀。' : `今晚 ${knife} 号被刀。`, { seat, knife });
  }
  return null;
}

export function witchAction(t: Turn, seat: Seat, act: Extract<Action, { action: 'witch' }>): Step {
  const s = t.s;
  const knife = s.night.knife ?? 0;
  if (act.choice === 'save') {
    if (!s.witch.antidote) throw new GameError('INVALID_TARGET', '解药已经用完了', 'witch');
    if (knife === 0) throw new GameError('INVALID_TARGET', '今晚无人被刀，用不了解药', 'witch');
    if (!witchCanSave(s, seat, t.ctx.config.mode)) throw new GameError('INVALID_TARGET', '按规则你现在不能救自己', 'witch');
    s.witch.antidote = false;
    s.night.witch = { choice: 'save', target: knife };
    t.tell(seat, 'witch', `你用解药救了 ${knife} 号。`, { seat, choice: 'save', target: knife });
    return 'night_end';
  }
  if (act.choice === 'poison') {
    const options = aliveSeats(s).filter((x) => x !== seat);
    const target = act.target ?? 0;
    if (!s.witch.poison) throw new GameError('INVALID_TARGET', '毒药已经用完了', 'witch');
    if (!options.includes(target)) {
      throw new GameError('INVALID_TARGET', `${target === seat ? '不能毒自己' : '请选择一名存活玩家'}。可选目标：${options.join(' ')}`, 'witch');
    }
    s.witch.poison = false;
    s.night.witch = { choice: 'poison', target };
    t.tell(seat, 'witch', `你对 ${target} 号使用了毒药。`, { seat, choice: 'poison', target });
    return 'night_end';
  }
  s.night.witch = { choice: 'none' };
  if (witchHasPotion(s)) t.tell(seat, 'witch', '你今晚没有用药。', { seat, choice: 'none' });
  return 'night_end';
}

/** 夜晚结算。死者天亮才生效，这里只算出名单。 */
export function endNight(t: Turn): Step {
  const s = t.s;
  const { knife = 0, guardTarget = 0, witch } = s.night;
  const guarded = knife !== 0 && guardTarget === knife;
  const saved = knife !== 0 && witch?.choice === 'save';
  const causes = new Map<Seat, DeathCause>();
  // 守和救只有一样 → 活；都没有或同守同救 → 死
  if (knife !== 0 && guarded === saved) causes.set(knife, 'knife');
  // 同时被刀和被毒按毒算（猎人因此不能开枪）
  if (witch?.choice === 'poison' && witch.target) causes.set(witch.target, 'poison');
  s.guardLast = guardTarget === 0 ? null : guardTarget;
  s.night.deaths = [...causes].map(([seat, cause]) => ({ seat, cause })).sort((a, b) => a.seat - b.seat);
  t.emit('night_result', 'host', nightSummary(knife, guarded, saved, s.night.deaths.map((d) => d.seat)), {
    knife, guarded, saved, guardTarget, deaths: s.night.deaths,
  });
  return t.complex && s.day === 1 ? 'election' : 'dawn';
}

function nightSummary(knife: Seat, guarded: boolean, saved: boolean, dead: Seat[]): string {
  const attack = knife === 0 ? '狼队空刀' : `狼队刀 ${knife} 号${guarded ? '，被守卫守住' : ''}${saved ? '，被女巫救' : ''}${guarded && saved ? '（同守同救）' : ''}`;
  return `【房主】夜晚结算：${attack}；${dead.length === 0 ? '无人死亡' : `死亡：${dead.map((x) => `${x} 号`).join('、')}`}。`;
}
