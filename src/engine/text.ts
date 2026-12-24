// 玩家文字的清洗与计数。目的：玩家写的任何内容都不能冒充法官消息或系统输出。

const INVISIBLE = /[\p{Cc}\p{Cf}]/gu;
/** 行首出现这些字样会被误认为系统输出，加前缀转义 */
const SYSTEM_LIKE = /^(\s*)(STATUS\s*[:：]|下一步|[\[【［]\s*(?:法官|玩家发言|狼队频道|AgentWolf|仅你可见|你的身份)|——)/iu;

function normalizeLines(raw: string): string[] {
  return raw
    .replace(/\r\n?|\u2028|\u2029|\u0085/g, '\n')
    .replace(/\t/g, ' ')
    .split('\n')
    .map((line) => line.replace(INVISIBLE, '').trimEnd());
}

function replaceBrackets(text: string): string {
  return text.replace(/【/g, '[').replace(/】/g, ']').replace(/「/g, '『').replace(/」/g, '』');
}

export function sanitizeText(raw: string): string {
  return normalizeLines(raw)
    .map(replaceBrackets)
    .map((line) => line.replace(SYSTEM_LIKE, '$1＞$2'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 单行文字（名字、模型名） */
export function sanitizeInline(raw: string): string {
  return replaceBrackets(normalizeLines(raw).join(' ')).replace(/\s+/g, ' ').trim();
}

export function charCount(text: string): number {
  return [...text].length;
}

/** 多行文字放进「」，后续行缩进 */
export function quote(text: string): string {
  return `「${text.split('\n').join('\n    ')}」`;
}
