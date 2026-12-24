// 引擎对外的全部入口。房间层只从这里导入。
export { setupGame } from './setup.ts';
export { reduce } from './machine.ts';
export { extendPhase, nextWakeAt, pauseGame, resumeGame, skipPhase } from './clock.ts';
export { optionalPrompts, pendingFor, secondsLeft } from './pending.ts';
export { canSee, hostView, publicView, viewFor, wolvesView } from './views.ts';
export type { HostView, PlayerView, PublicView, SeatInfo } from './views.ts';
export { npcDecide, npcShouldAct } from './npc.ts';
export * from './render.ts';
export * from './constants.ts';
export { Rng } from './rng.ts';
export { charCount, quote, sanitizeInline, sanitizeText } from './text.ts';
export type * from './types.ts';
