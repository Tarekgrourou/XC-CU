/* Small text utilities shared by tagging, the token analyzer and local snapshots. */

// English function words plus chat filler that never makes a useful tag.
const STOPWORDS_LIST = `
a about above after again against all almost also am an and any are aren't around as at be because been before being
below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each either
else enough etc even ever every few for from further get gets getting give go goes going gonna got had hasn't has have
haven't having he her here hers herself him himself his how however i i'd i'll i'm i've if in into is isn't it it's its
itself just keep know let let's like likely made make makes making many may maybe me might mine more most much must my
myself need needs no nor not now of off often ok okay on once one only or other others our ours ourselves out over own
per please put quite rather really right said same say says see seem seems shall she should shouldn't so some something
still such sure take than thank thanks that that's the their theirs them themselves then there there's these they
they're thing things think this those though through thus to too two under until up upon us use used using very via
want wants was wasn't way we we'd we'll we're we've well were weren't what what's when where whether which while who
whom whose why will with within without won't would wouldn't yes yet you you'd you'll you're you've your yours yourself
yourselves able actually already always another anything anyway back best better big come could done each easy
example first give good great help here hi hello how kind last less look lot lots new next part point possible pretty
question read really seem show simple since small start sure tell try understand version way whole work works yeah
answer answers claude chat message messages reply response write following based include including provide provided
`;

export const STOPWORDS = new Set(STOPWORDS_LIST.split(/\s+/).filter(Boolean));

const TOKEN_RE = /[a-z0-9][a-z0-9+#]*(?:[.'-][a-z0-9+#]+)*/g;

/** Lowercased content words (stopwords, numbers and 1–2 letter tokens dropped). */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(TOKEN_RE)) {
    const t = m[0].replace(/'s$/, '');
    if (t.length < 3 || STOPWORDS.has(t) || /^\d+([.-]\d+)*$/.test(t)) continue;
    out.push(t);
  }
  return out;
}

/** Adjacent content-word pairs, e.g. "inventory system". */
export function bigrams(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < tokens.length; i++) if (tokens[i] !== tokens[i + 1]) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

/** Sentence-ish units: split on sentence punctuation and line breaks; list markers stripped. */
export function sentences(text: string): string[] {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)]|#+|>)\s*/, '').trim())
    .filter((s) => s.length > 0);
}

/** Comparison key for "the same sentence": case, punctuation and spacing ignored. */
export function normalizeSentence(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function titleCase(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function countWords(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

/** Cheap stable hash for duplicate detection (FNV-1a). */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}
