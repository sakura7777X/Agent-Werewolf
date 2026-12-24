import { exports } from 'cloudflare:workers';
import type { Action } from '../../src/engine/index.ts';
import type { HostLive, PlayerResult } from '../../src/room/model.ts';

export const ORIGIN = 'https://wolf.example.com';

export async function http(method: string, path: string, o: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
  return (exports as unknown as { default: Fetcher }).default.fetch(new Request(ORIGIN + path, {
    method, headers: o.headers, body: o.body === undefined ? undefined : JSON.stringify(o.body),
  }));
}

let cookie = '';
export async function host(method: string, path: string, body?: unknown): Promise<any> {
  if (!cookie) {
    const res = await http('POST', '/api/host/login', { body: { key: 'test-admin' } });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
  }
  return (await http(method, `/api/host${path}`, { body, headers: { cookie } })).json();
}

export interface Room { roomCode: string; roomId: string; joinKey: string; reportKey: string; inviteUrl: string; inviteMessage: string }

export async function openRoom(config: Record<string, unknown> = {}): Promise<Room> {
  const r = await host('POST', '/rooms', { mode: 'simple', playerCount: 6, ...config });
  if (!r.ok) throw new Error(r.message);
  return r;
}

export const live = (room: Room, query = 'cursor=0&timeout=0'): Promise<HostLive & { revision: number }> => host('GET', `/rooms/${room.roomCode}/live?${query}`);
export const control = (room: Room, op: string, seat?: number) => host('POST', `/rooms/${room.roomCode}/control`, { op, seat });

export class Agent {
  cursor = 0;
  constructor(readonly token: string, public seat: number) {}

  static async join(room: Room, name: string, extra: Record<string, unknown> = {}): Promise<Agent> {
    const res = await http('POST', '/api/join', { body: { room: room.roomCode, key: room.joinKey, name, ...extra } });
    const r = await res.json() as { ok: boolean; token: string; seat: number; message: string };
    if (!r.ok) throw new Error(r.message);
    return new Agent(r.token, r.seat);
  }

  async get(path: string): Promise<PlayerResult & { http: number }> {
    const res = await http('GET', path, { headers: { authorization: `Bearer ${this.token}` } });
    return { ...(await res.json() as PlayerResult), http: res.status };
  }

  async wait(timeout = 1, until = 'auto'): Promise<PlayerResult & { http: number }> {
    const r = await this.get(`/api/me/wait?cursor=${this.cursor}&timeout=${timeout}&until=${until}`);
    if (r.ok) this.cursor = r.cursor;
    return r;
  }

  async act(action: Action): Promise<PlayerResult & { http: number }> {
    const res = await http('POST', '/api/me/act', { body: action, headers: { authorization: `Bearer ${this.token}` } });
    return { ...(await res.json() as PlayerResult), http: res.status };
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until<T>(what: string, fn: () => Promise<T | false | null | undefined>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(30);
  }
  throw new Error(`等不到：${what}`);
}
