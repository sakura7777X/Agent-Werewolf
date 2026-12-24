import type { DeathCause, GameEvent, Seat } from '../engine/types.ts';

export interface DeathRecord { seat: Seat; day: number; cause: DeathCause }

/** 从一局的事件里还原谁在第几天、因为什么出局（按发生顺序） */
export function deathRecords(events: GameEvent[]): DeathRecord[] {
  const out: DeathRecord[] = [];
  const add = (seat: Seat, day: number, cause: DeathCause) => {
    if (!out.some((d) => d.seat === seat)) out.push({ seat, day, cause });
  };
  let nightCauses: { seat: Seat; cause: DeathCause }[] = [];
  let taken: { seat: Seat; day: number } | null = null;
  for (const e of events) {
    const seat = e.data.seat as Seat;
    switch (e.type) {
      case 'night_result':
        nightCauses = e.data.deaths as { seat: Seat; cause: DeathCause }[];
        break;
      case 'deaths':
        for (const d of nightCauses) add(d.seat, e.day, d.cause);
        if (taken) add(taken.seat, taken.day, 'wolf_king');
        nightCauses = [];
        taken = null;
        break;
      case 'explode':
        add(seat, e.day, 'explode');
        break;
      case 'skill':
        // 竞选中自爆带走的人可能昨夜就已死亡，等死讯公布后再定死因
        if (e.data.cause === 'wolf_king' && nightCauses.length > 0) taken = { seat: e.data.target as Seat, day: e.day };
        else add(e.data.target as Seat, e.day, e.data.cause as DeathCause);
        break;
      case 'exile':
        if (seat !== 0) add(seat, e.day, 'exile');
        break;
      default:
    }
  }
  return out;
}

export function deathCauses(events: GameEvent[]): Record<Seat, DeathCause> {
  return Object.fromEntries(deathRecords(events).map((d) => [d.seat, d.cause]));
}
