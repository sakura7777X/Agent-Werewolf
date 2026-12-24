// 随机对局模拟：每个座位随机行动，按概率模拟超时、自爆、狼聊、乱操作，并逐步检查不变量和信息泄露。
import {
  canSee, npcDecide, npcShouldAct, pendingFor, optionalPrompts, reduce, Rng, ROLE_INFO, setupGame, viewFor, isWolfRole,
} from '../../src/engine/index.ts';
import type { Action, EngineEvent, GameEvent, GameState, Player, ReduceCtx, ReduceResult, Role, RoomConfig, Seat } from '../../src/engine/index.ts';

export interface SimOptions {
  config: RoomConfig;
  seed: number;
  /** 每次待办被放着不管、直到超时的概率 */
  timeoutRate: number;
}

export interface SimResult {
  winner: 'wolf' | 'good' | 'draw';
  reason: string;
  days: number;
  events: number;
  steps: number;
  types: Set<string>;
}

const CHAT_MARK = '狼聊暗号';

export function simulateGame(o: SimOptions): SimResult {
  const players = makePlayers(o.config.playerCount);
  const policy = new Rng(o.seed ^ 0x5bd1e995);
  let now = 0;
  const ctx = (): ReduceCtx => ({ now, config: o.config, players });
  const log = new EventLog();
  const types = new Set<string>();
  let steps = 0;

  let result = setupGame(o.config, players, o.seed, 1, now);
  let s = result.state;
  const apply = (r: ReduceResult) => {
    result = r;
    s = r.state;
    steps += 1;
    if (steps > 20_000) throw new Error('步数过多，疑似死循环');
    for (const e of r.events) {
      types.add(e.type);
      log.push(e);
      checkEventLeak(e, s);
    }
    checkInvariants(s);
    if (!s.result) checkViewLeak(s, ctx());
  };
  apply(result);

  while (!s.result) {
    const acted = playersMove(s, ctx(), policy, o.timeoutRate, apply, () => s);
    if (s.result) break;
    if (!acted) {
      if (result.nextWakeAt === null) throw new Error('没有人能行动，也没有下一次唤醒时间');
      if (result.nextWakeAt <= now) throw new Error('唤醒时间没有前进');
      now = result.nextWakeAt;
      apply(reduce(s, { kind: 'tick' }, ctx()));
    }
  }
  const final = s.result as NonNullable<GameState['result']>;
  return { winner: final.winner, reason: final.reason, days: s.day, events: log.length, steps, types };
}

/** 让所有有事可做的座位各试一次；返回是否有人成功行动 */
function playersMove(
  start: GameState, ctx: ReduceCtx, rng: Rng, timeoutRate: number, apply: (r: ReduceResult) => void, current: () => GameState,
): boolean {
  let acted = false;
  const submit = (seat: Seat, act: Action, mustPass: boolean) => {
    const before = current();
    const r = reduce(before, { kind: 'action', seat, act }, ctx);
    if (r.error) {
      if (mustPass) throw new Error(`合法动作被拒绝：${seat} 号 ${JSON.stringify(act)} → ${r.error.code} ${r.error.message}`);
      if (r.state !== before || r.events.length > 0) throw new Error('被拒绝的动作改变了状态');
      return;
    }
    acted = true;
    apply(r);
  };

  for (const seat of rng.shuffle(Object.keys(start.roles).map(Number))) {
    const s = current();
    if (s.result) return true;
    if (rng.next() < 0.02) submit(seat, randomAction(s, rng), false);
    if (current().result) return true;
    const extra = optionalAction(current(), seat, ctx, rng);
    if (extra) submit(seat, extra, true);
    const now = current();
    if (now.result) return true;
    if (!npcShouldAct(now, seat, ctx) || rng.next() < timeoutRate) continue;
    const act = npcDecide(now, seat, pendingFor(now, seat, ctx), rng, ctx);
    if (act) submit(seat, act, true);
  }
  return acted;
}

function optionalAction(s: GameState, seat: Seat, ctx: ReduceCtx, rng: Rng): Action | null {
  if (optionalPrompts(s, seat, ctx).length === 0) return null;
  if (s.phase === 'NIGHT_ACTIONS') {
    return (s.night.wolfChatCount[seat] ?? 0) < 10 && rng.next() < 0.3 ? { action: 'wolf_chat', text: `${CHAT_MARK}${rng.int(1, 1e6)}` } : null;
  }
  if (rng.next() >= 0.01) return null;
  const others = Object.keys(s.alive).map(Number).filter((x) => x !== seat && s.alive[x]);
  const target = s.roles[seat] === 'white_wolf_king' && rng.next() < 0.7 ? rng.pick(others) : 0;
  return { action: 'explode', text: '我是狼', target };
}

function randomAction(s: GameState, rng: Rng): Action {
  const target = rng.int(0, Object.keys(s.roles).length + 1);
  return rng.pick<Action>([
    { action: 'speak', text: '乱入' }, { action: 'vote', target }, { action: 'night', target }, { action: 'shoot', target },
    { action: 'badge', target }, { action: 'witch', choice: 'save' }, { action: 'witch', choice: 'poison', target },
    { action: 'sheriff', choice: 'run' }, { action: 'sheriff', choice: 'withdraw' }, { action: 'order', choice: 'down' },
  ]);
}

function makePlayers(n: number): Player[] {
  return Array.from({ length: n }, (_, i) => ({
    seat: i + 1, name: `P${i + 1}`, isNpc: true, delegated: false, tokenHash: '', lastSeenAt: 0, consecutiveTimeouts: 0,
  }));
}

/** 像房间那样编号，检查序号严格递增 */
class EventLog {
  private seq = 0;
  get length(): number { return this.seq; }
  push(e: EngineEvent): GameEvent {
    this.seq += 1;
    return { ...e, seq: this.seq, ts: 0 };
  }
}

export function checkInvariants(s: GameState): void {
  const seats = Object.keys(s.roles).map(Number);
  const alive = seats.filter((x) => s.alive[x]);
  const wolves = alive.filter((x) => isWolfRole(s.roles[x] as Role));
  const good = alive.filter((x) => !isWolfRole(s.roles[x] as Role));
  if (wolves.length + good.length !== alive.length) throw new Error('存活人数对不上');
  if (!s.result && wolves.length === 0) throw new Error('狼人已全部出局但游戏没有结束');
  if (!s.result && s.sheriff !== null && !s.alive[s.sheriff] && s.phase !== 'BADGE' && !s.deathQueue.some((d) => d.seat === s.sheriff)) {
    throw new Error('死去的警长没有移交警徽');
  }
}

const ROLE_NAMES = Object.values(ROLE_INFO).map((x) => x.name);
/** 这些公开消息本来就会写角色名：开局的角色清单、玩家自己说的话、自爆、结局 */
const MAY_NAME_ROLES = new Set(['game_start', 'speech', 'explode', 'game_over']);
const PRIVATE_TYPES = new Set(['wolf_chat', 'wolf_vote', 'knife', 'guard', 'seer_result', 'witch_info', 'witch', 'night_result', 'timeout', 'skill_pass', 'role_card']);

function checkEventLeak(e: EngineEvent, s: GameState): void {
  if (e.visibility === 'public') {
    if (PRIVATE_TYPES.has(e.type)) throw new Error(`私密事件被公开：${e.type}`);
    if (!MAY_NAME_ROLES.has(e.type)) {
      const found = ROLE_NAMES.find((name) => e.text.includes(name));
      if (found) throw new Error(`公开消息里出现身份名“${found}”：${e.text}`);
      if (/role/i.test(JSON.stringify(e.data))) throw new Error(`公开数据里带有身份：${e.type}`);
    }
  }
  for (const seat of Object.keys(s.roles).map(Number)) {
    if (!canSee(e, seat)) continue;
    const good = !isWolfRole(s.roles[seat] as Role);
    if (good && (e.visibility === 'wolves' || e.text.includes(CHAT_MARK))) throw new Error(`${seat} 号好人看到了狼队消息`);
    if (e.visibility.startsWith('seat:') && e.visibility !== `seat:${seat}`) throw new Error('看到了别人的私密消息');
    if (e.type === 'night_result' || e.type === 'timeout') throw new Error('玩家看到了房主消息');
  }
}

/** 对每个玩家的完整视图和提示文本做字符串搜索 */
export function checkViewLeak(s: GameState, ctx: ReduceCtx): void {
  const roleIds = Object.keys(ROLE_INFO);
  for (const seat of Object.keys(s.roles).map(Number)) {
    const role = s.roles[seat] as Role;
    const wolf = isWolfRole(role);
    const view = JSON.stringify(viewFor(s, seat, ctx));
    const allowed = new Set<string>(wolf ? ['werewolf', 'white_wolf_king'] : [role]);
    for (const id of roleIds) {
      if (!allowed.has(id) && view.includes(`"${id}"`)) throw new Error(`${seat} 号的视图里出现了 ${id}`);
    }
    const prompt = pendingFor(s, seat, ctx)?.prompt ?? '';
    if (!wolf && (prompt.includes('队友') || prompt.includes(CHAT_MARK))) throw new Error(`${seat} 号好人的提示里有狼队信息`);
    if (role !== 'witch' && prompt.includes('被刀')) throw new Error(`${seat} 号的提示里有刀口`);
  }
}
