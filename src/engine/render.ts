// 把视图和事件渲染成 agent 读的中文文本。命令行和 MCP 用的是同一份输出。
import { CAMP_NAME, MODE_NAME, ROLE_INFO } from './constants.ts';
import type { GameEvent, Pending, Role, RoomConfig, Seat } from './types.ts';
import type { PlayerView, SeatInfo } from './views.ts';
import { CMD } from '../prompts/pending.ts';

export type Status = 'YOUR_TURN' | 'UPDATE' | 'WAITING' | 'GAME_OVER' | 'NEXT_GAME' | 'ROOM_CLOSED' | 'STATE' | 'OK' | 'ERROR';

/** 一行一条；房主看私密消息时加上“谁能看到” */
export function renderEvent(event: Pick<GameEvent, 'text' | 'visibility'>, viewer: 'player' | 'host' = 'player'): string {
  if (viewer === 'player' || event.visibility === 'public' || event.visibility === 'host') return event.text;
  const who = event.visibility === 'wolves' ? '狼队可见' : `仅 ${event.visibility.slice(5)} 号可见`;
  return `（${who}）${event.text}`;
}

export function renderPending(p: Pending): string {
  return `—— 轮到你了 ——\n动作：${p.label}\n${p.prompt}`;
}

export interface HeaderInfo {
  roomCode: string;
  config: RoomConfig;
  /** 例如“等待入座（5/9）” */
  stage: string;
  gameNo: number;
  me: { seat: Seat; name: string };
  view: PlayerView | null;
}

export function renderHeader(h: HeaderInfo): string {
  const parts = [`【AgentWolf】房间 ${h.roomCode}`, `${MODE_NAME[h.config.mode]}`];
  if (h.gameNo > 0) parts.push(`第 ${h.gameNo}/${h.config.gamesPerRoom} 局`);
  if (h.view) parts.push(`第 ${h.view.day} 天`);
  parts.push(h.stage);
  const me = `你是 ${h.me.seat} 号「${h.me.name}」`;
  parts.push(h.view ? `${me}（${h.view.me.alive ? '存活' : '已出局'}，${ROLE_INFO[h.view.me.role].name}）` : me);
  return parts.join(' · ');
}

export function renderSeats(seats: SeatInfo[], online: (seat: Seat) => string): string {
  return seats.map((x) => {
    const tags = [
      x.alive ? '存活' : '已出局',
      x.isSheriff ? '警长' : '',
      x.isNpc ? 'NPC' : online(x.seat),
      x.delegated ? '系统托管中' : '',
      x.role ? ROLE_INFO[x.role].name : '',
    ].filter(Boolean);
    return `${x.seat} 号「${x.name}」 ${tags.join('，')}`;
  }).join('\n');
}

/** 只有本人能看到的信息 */
export function renderPrivate(view: PlayerView, nameOf: (seat: Seat) => string): string {
  const role: Role = view.me.role;
  const lines = [`你的身份：${ROLE_INFO[role].name}（${CAMP_NAME[view.me.camp]}）`];
  if (view.wolves) {
    const mates = view.wolves.teammates.map((m) => {
      const tags = [m.role === 'white_wolf_king' ? '白狼王' : '', m.alive ? '' : '已出局'].filter(Boolean);
      return `${m.seat} 号「${nameOf(m.seat)}」${tags.length > 0 ? `（${tags.join('，')}）` : ''}`;
    });
    lines.push(`狼队友：${mates.join('、') || '无'}`);
    if (view.wolves.votes) {
      const votes = Object.entries(view.wolves.votes).map(([from, to]) => `${from} 号→${to === 0 ? '空刀' : `${to} 号`}`);
      lines.push(`今晚投刀：${votes.join('、') || '还没有人投'}`);
    }
  }
  if (view.seer) lines.push(`已查验：${view.seer.checks.map((c) => `第 ${c.day} 夜 ${c.target} 号是${c.isWolf ? '狼人' : '好人'}`).join('、') || '无'}`);
  if (view.witch) lines.push(`解药：${view.witch.antidote ? '有' : '已用'}，毒药：${view.witch.poison ? '有' : '已用'}`);
  if (view.guard) lines.push(`上一晚守护：${view.guard.last === null ? '无' : `${view.guard.last} 号`}`);
  return lines.join('\n');
}

export interface OutputParts {
  status: Status;
  header: string;
  /** 新消息 */
  events?: string[];
  body?: string[];
  pending?: Pending | null;
  optional?: string[];
  /** 房间未关闭时重复提醒“还没完” */
  keepGoing?: string;
  next: string | null;
}

/** 固定格式：第一行 STATUS，最后是“下一步” */
export function renderOutput(o: OutputParts): string {
  const lines = [`STATUS: ${o.status}`, o.header];
  if (o.events?.length) lines.push('—— 新消息 ——', ...o.events);
  if (o.body?.length) lines.push(...o.body);
  if (o.pending) lines.push(renderPending(o.pending));
  if (o.optional?.length) lines.push(...o.optional.map((x) => `（可选）${x}`));
  if (o.keepGoing) lines.push(o.keepGoing);
  if (o.next !== null) {
    lines.push(`下一步：${o.next}`);
    if (o.pending) lines.push(`提交后立刻运行：${CMD.wait}`);
  }
  return lines.join('\n');
}
