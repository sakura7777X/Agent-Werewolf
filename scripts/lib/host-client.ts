// 脚本用的房主客户端：登录、开房、看直播、取报告。
import type { HostLive } from '../../src/room/model.ts';
import type { Report } from '../../src/report/types.ts';

export interface CreatedRoom { roomCode: string; roomId: string; joinKey: string; inviteUrl: string; inviteMessage: string; reportKey: string }

export class HostClient {
  private readonly base: string;
  private cookie = '';

  constructor(base: string) {
    this.base = base;
  }

  async login(key: string): Promise<void> {
    const res = await fetch(`${this.base}/api/host/login`, { method: 'POST', body: JSON.stringify({ key }) });
    if (!res.ok) throw new Error(`登录失败：${await res.text()}`);
    this.cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.base}/api/host${path}`, {
      method, headers: { cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json() as { ok: boolean; message?: string };
    if (!data.ok) throw new Error(data.message ?? `HTTP ${res.status}`);
    return data as T;
  }

  createRoom(config: Record<string, unknown>): Promise<CreatedRoom> { return this.call('POST', '/rooms', config); }
  control(code: string, op: string, seat?: number): Promise<{ token?: string }> { return this.call('POST', `/rooms/${code}/control`, { op, seat }); }
  live(code: string): Promise<HostLive> { return this.call('GET', `/rooms/${code}/live?cursor=0&timeout=0`); }
  async report(roomId: string): Promise<Report> { return (await this.call<{ report: Report }>('GET', `/reports/${roomId}`)).report; }

  /** 等到报告生成；期间每秒看一次直播，把结果交给 onLive */
  async waitForReport(room: CreatedRoom, onLive: (live: HostLive) => void = () => {}): Promise<Report> {
    for (;;) {
      const live = await this.live(room.roomCode).catch(() => null);
      if (live) onLive(live);
      if (!live || live.room.reportSaved) return this.report(room.roomId);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}
