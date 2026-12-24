import { env, runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/env.ts';
import { hmacSha256 } from '../../src/room/ids.ts';
import { isAllowedWebhook, sendWebhook } from '../../src/room/notify.ts';
import { control, http, openRoom, until } from './helpers.ts';

interface Sent { url: string; body: any; headers: Headers }

function captureFetch(status = 200): Sent[] {
  const sent: Sent[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)), headers: new Headers(init?.headers) });
    return new Response('ok', { status });
  });
  return sent;
}

afterEach(() => vi.restoreAllMocks());

describe('Webhook 叫醒', () => {
  it('只允许 https 公网域名', () => {
    expect(isAllowedWebhook('https://hooks.example.com/x?y=1')).toBe(true);
    for (const bad of [
      'http://hooks.example.com', 'https://127.0.0.1/', 'https://10.0.0.1', 'https://[::1]/', 'https://localhost/', 'https://nas.local/',
      'https://2130706433/', 'https://0x7f.1/', 'https://user:pw@example.com/', 'https://db.internal/', 'ftp://example.com', '乱写',
    ]) expect(isAllowedWebhook(bad), bad).toBe(false);
  });

  it('失败重试 1 次', async () => {
    const sent = captureFetch(500);
    await sendWebhook('ABCDEF', { kind: 'webhook', seat: 1, url: 'https://hooks.example.com/', secret: 's', action: 'vote', deadline: 1 });
    expect(sent).toHaveLength(2);
  });

  it('轮到时通知一次，带正确签名', async () => {
    const sent = captureFetch();
    const room = await openRoom({ mode: 'complex', playerCount: 6, npcFill: true, gamesPerRoom: 1 });
    const res = await http('POST', '/api/join', { body: { room: room.roomCode, key: room.joinKey, name: 'A', notifyUrl: 'https://hooks.example.com/a' } });
    const { webhookSecret } = await res.json() as { webhookSecret: string };
    await control(room, 'start');
    // 警长报名阶段所有人都有待办
    await until('收到通知', async () => sent.some((x) => x.body.action === 'sheriff'));
    const turn = sent.find((x) => x.body.action === 'sheriff') as Sent;
    expect(turn.url).toBe('https://hooks.example.com/a');
    expect(turn.body).toMatchObject({ event: 'your_turn', room: room.roomCode, hint: '运行 wolf wait' });
    expect(turn.headers.get('X-AgentWolf-Signature')).toBe(await hmacSha256(webhookSecret, JSON.stringify(turn.body)));
    await control(room, 'abort');
    const keys = sent.map((x) => `${x.body.action}${x.body.deadline}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('Telegram 通知', () => {
  it('开局、每局结束、关房各发一次；没设置就不发', async () => {
    const sent = captureFetch();
    const room = await openRoom({ playerCount: 4, npcFill: true, gamesPerRoom: 1 });
    const stub = (env as unknown as Env).ROOM.get((env as unknown as Env).ROOM.idFromName(room.roomCode));
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { env: Env }).env = { ...(env as unknown as Env), TG_BOT_TOKEN: 'T', TG_CHAT_ID: '42' };
    });
    await control(room, 'start');
    await until('关房通知', async () => sent.some((x) => x.body.text.includes('复盘报告')));
    expect(sent.every((x) => x.url === 'https://api.telegram.org/botT/sendMessage' && x.body.chat_id === '42')).toBe(true);
    const texts = sent.map((x) => x.body.text as string);
    expect(texts[0]).toContain('开局了');
    expect(texts[1]).toContain('第 1/1 局结束');
    expect(texts[2]).toContain(`/report/${room.roomId}?k=${room.reportKey}`);
    expect(texts).toHaveLength(3);

    const silent = await openRoom({ playerCount: 4, npcFill: true, gamesPerRoom: 1 });
    await control(silent, 'start');
    await control(silent, 'abort');
    expect(sent).toHaveLength(3);
  });
});
