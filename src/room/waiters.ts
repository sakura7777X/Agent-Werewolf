// 长轮询等待队列。房间有任何变化就全部叫醒，由各自重新判断该不该返回。
import type { Seat } from '../engine/index.ts';

export class Waiters {
  private readonly items = new Set<{ seat: Seat | null; wake: () => void }>();

  /** 等到有变化或到点。seat 为 null 表示房主直播页。 */
  wait(seat: Seat | null, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const item = {
        seat,
        wake: () => {
          clearTimeout(timer);
          this.items.delete(item);
          resolve();
        },
      };
      const timer = setTimeout(item.wake, Math.max(0, ms));
      this.items.add(item);
    });
  }

  wakeAll(): void {
    for (const item of [...this.items]) item.wake();
  }

  has(seat: Seat): boolean {
    return [...this.items].some((x) => x.seat === seat);
  }
}
