// 从发言里识别“自称预言家”和报出的验人结果。只按常见说法匹配，结果仅供参考。
import type { Seat } from '../engine/types.ts';

const CLAIM = /(?:我(?:才|就)?是(?:真|全场唯一的?|唯一的?)?\s*预言家|(?:本|真)?预言家(?:在此|在这|报一?下?验人|跳了)|我跳(?:一?个)?预言家|我(?:这|是)?(?:张)?预言家牌)/;
const DENIAL = /我(?:并)?不是(?:真)?预言家|不会跳预言家|假如我是预言家|如果我是预言家/g;

export function claimsSeer(text: string): boolean {
  return CLAIM.test(text.replace(DENIAL, ''));
}

const WOLF_WORD = '狼人|查杀|狼|铁狼';
const GOOD_WORD = '好人|金水';

/** 报出的验人结果，如“验了 6 号，是狼人”“3 号金水”“查杀 5 号” */
export function parseChecks(text: string): { target: Seat; claimedWolf: boolean }[] {
  const out = new Map<Seat, boolean>();
  const add = (seat: string | undefined, wolf: boolean) => {
    if (seat && !out.has(Number(seat))) out.set(Number(seat), wolf);
  };
  const verified = new RegExp(`(?:验|查)了?\\s*(\\d{1,2})\\s*号?[^\\d。；;\\n]{0,8}?(${WOLF_WORD}|${GOOD_WORD})`, 'g');
  for (const m of text.matchAll(verified)) add(m[1], isWolfWord(m[2]));
  for (const m of text.matchAll(/(\d{1,2})\s*号?\s*(?:是|为)?(?:我的)?\s*(金水|查杀)/g)) add(m[1], isWolfWord(m[2]));
  for (const m of text.matchAll(/(金水|查杀)\s*(?:是|给)?\s*(\d{1,2})/g)) add(m[2], isWolfWord(m[1]));
  return [...out].map(([target, claimedWolf]) => ({ target, claimedWolf }));
}

function isWolfWord(word: string | undefined): boolean {
  return word !== undefined && !GOOD_WORD.split('|').includes(word);
}
