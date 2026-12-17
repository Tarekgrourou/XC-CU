/* Small text utilities used by the local snapshot draft. */

/** Sentence-ish units: split on sentence punctuation (Latin, Arabic, CJK) and line breaks; list markers stripped. */
export function sentences(text: string): string[] {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/(?<=[.!?؟。！？])\s+|\n+/)
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)]|#+|>)\s*/, '').trim())
    .filter((s) => s.length > 0);
}

/** Comparison key for "the same sentence": case, punctuation and spacing ignored; any script kept. */
export function normalizeSentence(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}
