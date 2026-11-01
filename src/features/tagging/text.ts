/* Small text utilities shared by tagging, the token analyzer and local snapshots. */

/** Standard English function words (articles, pronouns, auxiliaries, prepositions, conjunctions…). */
const ENGLISH_STOPWORDS = `
a about above across after afterwards again against all almost alone along already also although always am among
amongst an and another any anyhow anyone anything anyway anywhere are aren't around as at back be became because become
becomes becoming been before beforehand behind being below beside besides between beyond both but by can can't cannot
could couldn't did didn't do does doesn't doing don't done down due during each either else elsewhere enough etc even
ever every everyone everything everywhere except few for former formerly from further had hadn't has hasn't have
haven't having he he'd he'll he's hence her here here's hereafter hereby herein hers herself him himself his how
how's however i i'd i'll i'm i've ie if in indeed instead into is isn't it it's its itself just last latter least
less many may maybe me meanwhile might mine more moreover most mostly much must my myself namely neither never
nevertheless next no nobody none noone nor not nothing now nowhere of off often on once one only onto or other
others otherwise our ours ourselves out over own per perhaps please quite rather re really same several she she'd
she'll she's should shouldn't since so some somehow someone something sometime sometimes somewhere still such than
that that's the their theirs them themselves then thence there there's thereafter thereby therefore therein these
they they'd they'll they're they've this those though through throughout thru thus to together too toward towards
under until up upon us very via was wasn't we we'd we'll we're we've well were weren't what what's whatever when
whence whenever where where's whereas whereby wherein whether which while who who's whoever whole whom whose why
will with within without won't would wouldn't yes yet you you'd you'll you're you've your yours yourself yourselves
`;

/**
 * Words that are common in chats with an assistant but say nothing about the topic:
 * request verbs, politeness, instruction adverbs and generic nouns. "carry", "build",
 * "fix", "draft", "error" etc. are here because they appear across every kind of chat.
 */
const CONVERSATIONAL_WORDS = `
add answer answers ask asked asking assist build building built carry carries change changes check claude chat
chats clear create created creating detail details draft drafts error errors example examples explain fix fixed
fixing get gets getting give given giving go goes going good great help helps helpful hello hi idea ideas include
including keep know let lets like look looking make makes making mean need needed needs new note ok okay part
point possible pretty provide provided question questions read reply response responses right run say says see
show sure take tell thank thanks thing things think thought try trying understand update use used uses using want
wanted wants way work works write writing yeah professional professionally concise concisely brief briefly
detailed simple simply quick quickly actually basically already able also best better big come doing easy first
kind lot lots small start version whole word words time times day days today message messages following based
`;

export const STOPWORDS = new Set(`${ENGLISH_STOPWORDS} ${CONVERSATIONAL_WORDS}`.split(/\s+/).filter(Boolean));

const TOKEN_RE = /[a-z0-9][a-z0-9+#]*(?:[.'-][a-z0-9+#]+)*/g;

/** Lowercased content words for keywords (stopwords, numbers and 1–2 letter tokens dropped). */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(TOKEN_RE)) {
    const t = m[0].replace(/'s$/, '');
    if (t.length < 3 || STOPWORDS.has(t) || /^\d+([.-]\d+)*$/.test(t)) continue;
    out.push(t);
  }
  return out;
}

/** Every lowercased word, no filtering — for dictionary matching (e.g. categories, where "build" is evidence). */
export function words(text: string): string[] {
  return [...text.toLowerCase().matchAll(TOKEN_RE)].map((m) => m[0]);
}

/** Adjacent content-word pairs, e.g. "inventory system". */
export function bigrams(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < tokens.length; i++) if (tokens[i] !== tokens[i + 1]) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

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

/**
 * Names claude.ai (or we) give a chat when it has no real title: "Untitled", "New chat",
 * "Incomplete conversation", "Incomplete message"… They say nothing about the topic, so their
 * words must never become tags, collections or a category.
 */
const PLACEHOLDER_TITLE = /^(untitled( chat| conversation)?|new (chat|conversation)|incomplete (conversation|message|chat))$/i;

export function isPlaceholderTitle(title: string): boolean {
  const t = title.trim();
  return t === '' || PLACEHOLDER_TITLE.test(t);
}

/** The title's words, or '' for a placeholder title. */
export function usableTitle(title: string): string {
  return isPlaceholderTitle(title) ? '' : title;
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
