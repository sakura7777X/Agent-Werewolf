// 轮流发言：警上发言、PK 发言、白天发言共用。
import { checkSpeech } from './deaths.ts';
import { currentSpeaker } from './query.ts';
import { quote } from './text.ts';
import { GameError, type Turn } from './turn.ts';
import type { Phase, Seat, SpeechKind } from './types.ts';

const PHASE_OF: Record<SpeechKind, Phase> = {
  sheriff: 'SHERIFF_SPEECH',
  sheriff_pk: 'SHERIFF_PK_SPEECH',
  day: 'DAY_SPEECH',
  exile_pk: 'EXILE_PK_SPEECH',
};

export function startSpeeches(t: Turn, kind: SpeechKind, order: Seat[]): void {
  t.s.speech = { kind, order, idx: 0 };
  t.enter(PHASE_OF[kind]);
}

/** 记录当前发言并轮到下一位；返回 true 表示所有人都说完了。raw 为 null 表示超时。 */
export function recordSpeech(t: Turn, seat: Seat, raw: string | null): boolean {
  const s = t.s;
  const speech = s.speech;
  if (!speech || currentSpeaker(s) !== seat) {
    throw new GameError('NOT_YOUR_TURN', `现在是 ${currentSpeaker(s) ?? '别的玩家'} 号发言，还没轮到你`);
  }
  if (raw === null) {
    t.emit('speech', 'public', `[玩家发言] ${t.label(seat)}：（超时未发言）`, { seat, kind: speech.kind, text: '', timeout: true });
  } else {
    const text = checkSpeech(t, raw);
    t.emit('speech', 'public', `[玩家发言] ${t.label(seat)}：${quote(text)}`, { seat, kind: speech.kind, text, timeout: false });
  }
  speech.idx += 1;
  if (speech.idx >= speech.order.length) return true;
  t.enter(PHASE_OF[speech.kind]);
  return false;
}
