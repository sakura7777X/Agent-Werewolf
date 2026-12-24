// 对外通知：Webhook 叫醒玩家、Telegram 通知房主。失败只记日志，不影响游戏。
import { pendingFor } from '../engine/index.ts';
import type { Seat } from '../engine/index.ts';
import { hmacSha256 } from './ids.ts';
import type { Effect, RoomData } from './model.ts';

const TIMEOUT_MS = 5_000;

/** 只允许 https 的公网域名；不允许 IP、内网名和带账号密码的地址 */
export function isAllowedWebhook(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return false;
  return !/\.(?:localhost|local|internal|intranet|lan|home|corp|home\.arpa)$/.test(host);
}

/** 找出“刚刚轮到”且留了 webhook 的玩家，每个待办只通知一次 */
export class TurnNotifier {
  private readonly sent = new Map<Seat, string>();

  collect(data: RoomData, now: number): Effect[] {
    const { game, record } = data;
    if (!game || record.status !== 'PLAYING') return [];
    const ctx = { now, config: record.config, players: data.players };
    const out: Effect[] = [];
    for (const p of data.players) {
      if (!p.notifyUrl || !p.webhookSecret) continue;
      const pending = pendingFor(game, p.seat, ctx);
      if (!pending) continue;
      const key = [game.gameNo, game.day, game.phase, game.speech?.idx ?? ''].join('.');
      if (this.sent.get(p.seat) === key) continue;
      this.sent.set(p.seat, key);
      out.push({ kind: 'webhook', seat: p.seat, url: p.notifyUrl, secret: p.webhookSecret, action: pending.action, deadline: pending.deadline });
    }
    return out;
  }
}

export async function sendWebhook(roomCode: string, e: Extract<Effect, { kind: 'webhook' }>): Promise<void> {
  const body = JSON.stringify({ event: 'your_turn', room: roomCode, seat: e.seat, action: e.action, deadline: e.deadline, hint: '运行 wolf wait' });
  const signature = await hmacSha256(e.secret, body);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(e.url, {
        method: 'POST',
        body,
        redirect: 'manual',
        headers: { 'content-type': 'application/json', 'X-AgentWolf-Signature': signature },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await res.body?.cancel();
      if (res.ok) return;
    } catch {
      // 网络错误或超时：再试一次
    }
  }
  console.warn(`webhook 通知 ${e.seat} 号失败`);
}

export async function sendTelegram(token: string | undefined, chatId: string | undefined, text: string): Promise<void> {
  if (!token || !chatId) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) console.warn(`Telegram 通知失败：HTTP ${res.status}`);
  } catch {
    console.warn('Telegram 通知失败：网络错误');
  }
}
