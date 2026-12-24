// 各阶段行动提示（方案第 9 节“各阶段行动提示”表）。只负责拼中文，数值都由引擎传入。
import type { ActionName, Seat } from '../engine/types.ts';

export const CMD = {
  night: 'wolf night <座位号>',
  witch: 'wolf witch save / wolf witch poison <座位号> / wolf witch none',
  signup: 'wolf sheriff run / wolf sheriff no',
  withdraw: 'wolf sheriff stay / wolf sheriff withdraw',
  speak: "wolf speak - <<'EOF'\n（你的发言）\nEOF",
  vote: 'wolf vote <座位号>',
  order: 'wolf order up / wolf order down',
  shoot: 'wolf shoot <座位号>',
  badge: 'wolf badge <座位号>',
  explode: 'wolf explode "宣言"',
  wolfchat: 'wolf wolfchat "内容"',
  wait: 'wolf wait',
} as const;

/** 动作出错时，“下一步”该建议的命令 */
export const RETRY_CMD: Record<ActionName, string> = {
  speak: CMD.speak,
  vote: CMD.vote,
  night: CMD.night,
  witch: CMD.witch,
  wolf_chat: CMD.wolfchat,
  sheriff: 'wolf wait',
  order: CMD.order,
  shoot: CMD.shoot,
  badge: CMD.badge,
  explode: CMD.explode,
};

const seats = (list: Seat[]) => list.join(' ') || '无';

export function wolfNight(teammates: string[], targets: Seat[], sec: number): string {
  const mates = teammates.length > 0 ? teammates.join('、') : '无（只有你一名狼人）';
  return `天黑了。你的队友：${mates}。可刀：${seats(targets)}。用 wolf wolfchat "…" 商量，用 wolf night <座位号> 投刀（0 = 空刀）。剩余 ${sec} 秒。`;
}

export function seerNight(targets: Seat[], history: { target: Seat; isWolf: boolean }[], sec: number): string {
  const checked = history.map((c) => `${c.target} 号${c.isWolf ? '狼人' : '好人'}`).join('、') || '无';
  return `请查验一人。可选：${seats(targets)}。已验：${checked}。命令：wolf night <座位号>。剩余 ${sec} 秒。`;
}

export function guardNight(targets: Seat[], last: Seat | null, sec: number): string {
  const rule = last === null ? '上一晚没有守人。' : `上一晚守了 ${last} 号，今晚不能再守他。`;
  return `请守护一人（0 = 空守）。${rule}可选：${seats(targets)}。命令：wolf night <座位号>。剩余 ${sec} 秒。`;
}

export function witchNight(v: {
  antidote: boolean; poison: boolean; knife: Seat; selfBlocked: boolean; targets: Seat[]; sec: number;
}): string {
  const knife = !v.antidote ? '你的解药已用完，看不到刀口' : v.knife === 0 ? '今晚无人被刀' : `今晚 ${v.knife} 号被刀`;
  const self = v.selfBlocked ? '（就是你自己，按规则现在不能自救）' : '';
  const poison = v.poison ? `有（可毒：${seats(v.targets)}）` : '无';
  return `${knife}${self}。解药：${v.antidote ? '有' : '无'}，毒药：${poison}。命令：wolf witch save / wolf witch poison <座位号> / wolf witch none。剩余 ${v.sec} 秒。`;
}

export function sheriffSignup(sec: number): string {
  return `警长竞选报名：wolf sheriff run 上警，wolf sheriff no 不上。剩余 ${sec} 秒。`;
}

export function sheriffWithdraw(sec: number): string {
  return `是否退水：wolf sheriff stay 留下，wolf sheriff withdraw 退水。剩余 ${sec} 秒。`;
}

export function speak(kind: string, max: number, sec: number): string {
  return `轮到你${kind === '遗言' ? '发表遗言' : kind}（限 ${max} 字，剩余 ${sec} 秒）。`;
}

export function vote(targets: Seat[], sec: number): string {
  return `请投票。可投：${seats(targets)}，0 = 弃票。命令：wolf vote <座位号>。剩余 ${sec} 秒。`;
}

export function order(upStart: Seat, downStart: Seat, sec: number): string {
  return `你是警长，选择发言方向：wolf order up（从 ${upStart} 号开始）或 wolf order down（从 ${downStart} 号开始），你最后发言。剩余 ${sec} 秒。`;
}

export function shoot(targets: Seat[], sec: number): string {
  return `你出局了，可以开枪：wolf shoot <座位号>，0 = 不开。可选：${seats(targets)}。剩余 ${sec} 秒。`;
}

export function badge(targets: Seat[], sec: number): string {
  return `你出局了，移交警徽：wolf badge <座位号>，0 = 撕掉。可选：${seats(targets)}。剩余 ${sec} 秒。`;
}

export function explode(max: number, canTake: boolean): string {
  return `你可以随时自爆：wolf explode "宣言"（限 ${max} 字）${canTake ? '，可加 --take <座位号> 带走一人' : ''}。`;
}

export function wolfChat(max: number): string {
  return `你可以和狼队友商量：wolf wolfchat "内容"（限 ${max} 字）。可以先投刀再等队友回话，意见一致之前都能改。`;
}
