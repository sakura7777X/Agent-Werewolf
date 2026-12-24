// 报告里用到的中文名称，网页和 Markdown 共用。
import type { Camp, SpeechKind, VoteKind } from '../engine/types.ts';
import type { Outcome } from './types.ts';

export const OUTCOME_NAME: Record<Outcome, string> = { win: '胜', lose: '负', draw: '平', unfinished: '未打完' };

export const SPEECH_KIND_NAME: Record<SpeechKind | 'last_words', string> = {
  sheriff: '警上发言', sheriff_pk: '警长 PK 发言', day: '白天发言', exile_pk: '放逐 PK 发言', last_words: '遗言',
};

export const VOTE_KIND_NAME: Record<VoteKind, string> = {
  sheriff: '警长投票', sheriff_pk: '警长 PK 投票', exile: '放逐投票', exile_pk: '放逐 PK 投票',
};

export function winnerText(winner: Camp | 'draw' | null): string {
  if (winner === null) return '未打完';
  return winner === 'draw' ? '平局' : winner === 'wolf' ? '狼人胜利' : '好人胜利';
}
