// 房间码、密钥、令牌的生成与解析。
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const ROOM_CODE_LENGTH = 6;
export const JOIN_KEY_LENGTH = 10;

/** 均匀随机字符串（丢弃会造成偏差的字节） */
export function randomString(alphabet: string, length: number): string {
  const limit = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && out.length < length) out += alphabet[byte % alphabet.length];
    }
  }
  return out;
}

export const newRoomCode = () => randomString(CODE_ALPHABET, ROOM_CODE_LENGTH);
export const newJoinKey = () => randomString(CODE_ALPHABET, JOIN_KEY_LENGTH);
export const newSecret = (length = 32) => randomString(BASE62, length);
export const newToken = (roomCode: string) => `wolf_${roomCode}_${newSecret(32)}`;

export function random32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] as number;
}

export function isRoomCode(value: string): boolean {
  return value.length === ROOM_CODE_LENGTH && [...value].every((c) => CODE_ALPHABET.includes(c));
}

export function parseToken(token: string): { roomCode: string } | null {
  const match = /^wolf_([A-Z2-9]{6})_[0-9A-Za-z]{32}$/.exec(token.trim());
  return match?.[1] && isRoomCode(match[1]) ? { roomCode: match[1] } : null;
}

export async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export async function hmacSha256(secret: string, text: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
