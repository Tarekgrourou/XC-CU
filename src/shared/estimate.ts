/* Script-aware token estimation — the only place characters become tokens.
 *
 * claude.ai doesn't expose token counts, so every token figure the extension
 * shows is an estimate (and is displayed with "~"). Text is segmented by
 * Unicode script and each segment is divided by its own characters-per-token
 * ratio. The ratios are APPROXIMATIONS of how Claude's tokenizer behaves on
 * typical text; they are not exact and vary with vocabulary and formatting. */

export const CHARS_PER_TOKEN = {
  /** Latin script, digits, punctuation, whitespace — and anything not listed below */
  latin: 4,
  /** fenced code blocks (``` … ```): symbols and identifiers tokenize densely */
  code: 3,
  /** Arabic and Hebrew script */
  rtl: 2,
  /** Chinese, Japanese and Korean (Han, Hiragana, Katakana, Hangul) */
  cjk: 1,
} as const;

export type ScriptClass = keyof typeof CHARS_PER_TOKEN;

const FENCE_RE = /```[\s\S]*?(?:```|$)/g;
const RTL_RE = /[\p{Script=Arabic}\p{Script=Hebrew}]/gu;
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/** Count of characters (UTF-16 code units, matching string length elsewhere) per script class. */
export function segmentByScript(text: string): Record<ScriptClass, number> {
  let code = 0;
  const prose = text.replace(FENCE_RE, (block) => {
    code += block.length;
    return '';
  });
  const rtl = prose.length - prose.replace(RTL_RE, '').length;
  const cjk = prose.length - prose.replace(CJK_RE, '').length;
  return { latin: prose.length - rtl - cjk, code, rtl, cjk };
}

/** Estimated tokens for a piece of text. Empty text is 0; any non-empty text is at least 1. */
export function estimateTokens(text: string | null | undefined): number {
  if (!text) return 0;
  const seg = segmentByScript(text);
  const tokens =
    seg.latin / CHARS_PER_TOKEN.latin +
    seg.code / CHARS_PER_TOKEN.code +
    seg.rtl / CHARS_PER_TOKEN.rtl +
    seg.cjk / CHARS_PER_TOKEN.cjk;
  return Math.max(1, Math.round(tokens));
}

/** Context size of a tracked conversation; v1.0/1.1 records stored characters, not tokens. */
export function conversationContextTokens(c: { contextTokens?: number; contextChars?: number } | null | undefined): number | null {
  if (!c) return null;
  if (typeof c.contextTokens === 'number') return c.contextTokens;
  return typeof c.contextChars === 'number' ? tokensFromChars(c.contextChars) : null;
}

/** For callers that only have a character count (legacy data): the Latin ratio. */
export function tokensFromChars(chars: number): number {
  return Math.round(Math.max(0, chars) / CHARS_PER_TOKEN.latin);
}
