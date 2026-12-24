// 把外部传来的动作参数校验成引擎的 Action。只查格式，不含规则。
import type { Action } from '../engine/index.ts';

export const ACTION_NAMES = ['speak', 'vote', 'night', 'witch', 'wolf_chat', 'sheriff', 'order', 'shoot', 'badge', 'explode'] as const;

export interface RawAction {
  action?: unknown;
  target?: unknown;
  text?: unknown;
  choice?: unknown;
}

/** 合法则返回 Action，否则返回说明怎么改的中文 */
export function parseAction(raw: RawAction): Action | string {
  switch (raw.action) {
    case 'speak':
    case 'wolf_chat':
      return typeof raw.text === 'string' ? { action: raw.action, text: raw.text } : `${raw.action} 需要文字参数 text`;
    case 'vote':
    case 'night':
    case 'shoot':
    case 'badge': {
      const target = seat(raw.target);
      return target === null ? `${raw.action} 需要座位号 target（整数，0 表示不选）` : { action: raw.action, target };
    }
    case 'witch': {
      if (raw.choice !== 'save' && raw.choice !== 'poison' && raw.choice !== 'none') return 'witch 需要 choice：save、poison 或 none';
      if (raw.choice !== 'poison') return { action: 'witch', choice: raw.choice };
      const target = seat(raw.target);
      return target ? { action: 'witch', choice: 'poison', target } : '用毒药需要座位号 target';
    }
    case 'sheriff':
      return raw.choice === 'run' || raw.choice === 'no' || raw.choice === 'stay' || raw.choice === 'withdraw'
        ? { action: 'sheriff', choice: raw.choice }
        : 'sheriff 需要 choice：run、no、stay 或 withdraw';
    case 'order':
      return raw.choice === 'up' || raw.choice === 'down' ? { action: 'order', choice: raw.choice } : 'order 需要 choice：up 或 down';
    case 'explode': {
      if (typeof raw.text !== 'string') return 'explode 需要宣言 text';
      const target = raw.target === undefined || raw.target === null ? 0 : seat(raw.target);
      return target === null ? '座位号 target 应为整数' : { action: 'explode', text: raw.text, target };
    }
    default:
      return `不认识的动作；可用：${ACTION_NAMES.join('、')}`;
  }
}

function seat(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 99 ? raw : null;
}
