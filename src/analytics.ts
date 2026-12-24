// Script analytics: repetition, adverbs, dialogue distribution, structure,
// readability, Bechdel evaluation, character presence/arcs.
// Pure + deterministic: same nodes in -> same report out, no clock, no I/O.
//
// Honest limits (documented, not hidden):
// - Adverb detection is a heuristic (EN -ly + word lists, RO word list +
//   -mente). It will miss adverbs and occasionally flag non-adverbs; treat
//   the density as a relative signal between drafts, not a grammar verdict.
// - No Flesch/Flesch-Kincaid score: those formulas are calibrated on English
//   syllable counts and mislead on Romanian text. Sentence-length stats are
//   language-neutral and are what we report instead.
// - Bechdel criterion 3 ("not about a man") is never auto-judged from text;
//   it is a manual flag supplied by the writer (see evaluateBechdel).
import type { CharacterProfile, ScriptNode } from './types.ts';
import { scenesOf } from './breakdown.ts';
import { paginate } from './pagination.ts';
import { canonText, splitCharacterName } from './keymap.ts';

// --- Text utilities -----------------------------------------------------------

/** Remove non-greedy [[...]] / /*...*​/ spans in linear time. The regex
 *  form (/\[\[[\s\S]*?\]\]/g) is quadratic on hostile text like
 *  '[[[[[[…' with no closer — a 200KB paste would hang word counting.
 *  Semantics match the regex: first closer ends the span, an opener with
 *  no closer stays literal. */
export function removeDelimitedSpans(
  text: string, open: string, close: string,
  replace: (inner: string) => string,
): string {
  let out = '', i = 0;
  for (;;) {
    const start = text.indexOf(open, i);
    if (start < 0) return out + text.slice(i);
    const end = text.indexOf(close, start + open.length);
    if (end < 0) return out + text.slice(i);
    out += text.slice(i, start) + replace(text.slice(start + open.length, end));
    i = end + close.length;
  }
}

/** Remove Fountain emphasis (**bold**, *italic*, _underline_, ~~strike~~),
 *  inline [[notes]] and /*boneyard*​/ spans, leaving plain text. */
export function stripMarkup(text: string): string {
  return removeDelimitedSpans(
    removeDelimitedSpans(text, '[[', ']]', () => ' '),
    '/*', '*/', () => ' ')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(?<![\p{L}\p{N}*])\*([^\s*][^*]*?[^\s*]|[^\s*])\*(?![\p{L}\p{N}*])/gu, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(?<![\p{L}\p{N}_])_([^_]+)_(?![\p{L}\p{N}_])/gu, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Unicode-aware word tokens: Romanian diacritics (ăâîșț) are letters, so
 *  "încă" is one token. Internal apostrophes/hyphens keep "don't" /
 *  "well-known" together. Markup is stripped first. Case is preserved. */
export function words(text: string): string[] {
  return stripMarkup(text).match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? [];
}
export const wordCount = (text: string): number => words(text).length;

/** Naive sentence split on . ! ? … (abbreviations like "Mr." will split —
 *  acceptable for length statistics, documented rather than papered over). */
export function sentences(text: string): string[] {
  return stripMarkup(text)
    .split(/(?<=[.!?…])["'”’)]?\s+/)
    .map(s => s.trim())
    .filter(s => /[\p{L}\p{N}]/u.test(s));
}

/** Case- and diacritic-insensitive key: "ȘTEFAN" / "Stefan" / "ștefan" match. */
export function normalizeName(name: string): string {
  return canonText(name).normalize('NFD').replace(/\p{M}/gu, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const maxOf = (xs: number[]): number => {
  let m = -Infinity; for (const x of xs) if (x > m) m = x; return m;
};
const minOf = (xs: number[]): number => {
  let m = Infinity; for (const x of xs) if (x < m) m = x; return m;
};
const validCount = (v: number | undefined, d: number, min = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : d;
const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

// --- Extraction ---------------------------------------------------------------

export interface DialogueLine {
  speaker: string; text: string; sceneNumber: string; sceneId: string;
  /** characterId of the cue node, when the script assigns one. Identity
   *  for analytics that must not conflate same-named speakers. */
  characterId?: string;
}
export interface ActionBlock { text: string; sceneNumber: string; sceneId: string; }

/** Every spoken line with its speaker. Dual-dialogue sides count as two
 *  lines (left, then right). Dialogue before the first slugline gets
 *  sceneNumber '' / sceneId ''. Speaker names are cue names, extensions
 *  stripped ("ANA (V.O.)" -> "ANA"). */
export function dialogueLines(nodes: ScriptNode[]): DialogueLine[] {
  const out: DialogueLine[] = [];
  let sceneNumber = '', sceneId = '', sceneIdx = 0, speaker = '';
  let speakerId: string | undefined;
  let omitted = false;
  for (const n of nodes) {
    if (n.kind === 'sceneHeading') {
      sceneIdx++; sceneId = n.id; sceneNumber = n.sceneNumber ?? String(sceneIdx);
      speaker = ''; speakerId = undefined;
      omitted = !!n.omitted; // omitted scenes are out of the film
    } else if (omitted) continue;
    else if (n.kind === 'character') {
      speaker = splitCharacterName(n.text).name;
      speakerId = n.characterId;
    } else if ((n.kind === 'dialogue' || n.kind === 'lyric') && speaker) {
      const text = stripMarkup(n.text);
      if (text.trim()) out.push({ speaker, text, sceneNumber, sceneId,
        ...(speakerId ? { characterId: speakerId } : {}) });
    } else if (n.kind === 'dualDialogue') {
      for (const side of [n.left, n.right]) {
        const speakerName = splitCharacterName(side?.character ?? '').name;
        const text = stripMarkup(side?.dialogue ?? '');
        if (speakerName && text.trim()) out.push({ speaker: speakerName,
          text, sceneNumber, sceneId });
      }
    }
  }
  return out;
}

/** Every action block (markup stripped) with its scene. */
export function actionText(nodes: ScriptNode[]): ActionBlock[] {
  const out: ActionBlock[] = [];
  let sceneNumber = '', sceneId = '', sceneIdx = 0;
  let omitted = false;
  for (const n of nodes) {
    if (n.kind === 'sceneHeading') {
      sceneIdx++; sceneId = n.id; sceneNumber = n.sceneNumber ?? String(sceneIdx);
      omitted = !!n.omitted;
    } else if (omitted) continue;
    else if (n.kind === 'action')
      out.push({ text: stripMarkup(n.text), sceneNumber, sceneId });
  }
  return out;
}

export type TextScope = 'dialogue' | 'action' | 'all';
function scopedTexts(nodes: ScriptNode[], scope: TextScope): string[] {
  const d = scope !== 'action' ? dialogueLines(nodes).map(l => l.text) : [];
  const a = scope !== 'dialogue' ? actionText(nodes).map(b => b.text) : [];
  return [...d, ...a];
}

// --- Repetition ---------------------------------------------------------------

export const EN_STOPWORDS: readonly string[] = [
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'of', 'at', 'by',
  'for', 'with', 'about', 'into', 'through', 'after', 'over', 'between', 'out',
  'against', 'during', 'without', 'before', 'under', 'around', 'among', 'to',
  'from', 'in', 'on', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must', 'i', 'you', 'he', 'she', 'it', 'we',
  'they', 'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'its', 'our',
  'their', 'mine', 'yours', 'this', 'that', 'these', 'those', 'there', 'here',
  'what', 'which', 'who', 'whom', 'when', 'where', 'why', 'how', 'not', 'no',
  'yes', 'as', 'so', 'than', 'too', 'very', 'just', 's', 't',
];
export const RO_STOPWORDS: readonly string[] = [
  'și', 'si', 'în', 'in', 'la', 'de', 'pe', 'cu', 'un', 'o', 'este', 'sunt',
  'era', 'erau', 'a', 'al', 'ai', 'ale', 'cel', 'cea', 'cei', 'cele', 'care',
  'ce', 'cine', 'cum', 'când', 'cand', 'unde', 'de ce', 'nu', 'da', 'eu', 'tu',
  'el', 'ea', 'noi', 'voi', 'ei', 'ele', 'mine', 'tine', 'lui', 'ei', 'lor',
  'meu', 'mea', 'tău', 'tau', 'său', 'sau', 'nostru', 'vostru', 'acest',
  'aceasta', 'acela', 'aceea', 'pentru', 'prin', 'după', 'dupa', 'sub', 'peste',
  'între', 'intre', 'fără', 'fara', 'dar', 'sau', 'dacă', 'daca', 'că', 'ca',
  'să', 'sa', 'mai', 'foarte', 'tot', 'toți', 'toate', 'îi', 'ii', 'îl', 'il',
  'ne', 'vă', 'va', 'le', 'se', 'mă', 'ma', 'te', 'îmi', 'imi', 'îți', 'iti',
];

export interface RepeatedWord { word: string; count: number; pct: number; }
/**
 * Most-repeated content words in scope. Stopwords (EN+RO lists above) are
 * excluded by default; pass `stopwords: false` to keep everything or an
 * array to use a custom list. `pct` is share of all words in scope.
 * Sorted count desc, then alphabetically (deterministic ties).
 */
export function repeatedWords(
  nodes: ScriptNode[],
  opts: { minCount?: number; scope?: TextScope; stopwords?: string[] | false;
          minLength?: number; limit?: number } = {},
): RepeatedWord[] {
  const scope = opts.scope ?? 'all', minCount = validCount(opts.minCount, 3);
  const stop = opts.stopwords === false ? new Set<string>()
    : new Set((opts.stopwords ?? [...EN_STOPWORDS, ...RO_STOPWORDS])
        .map(w => w.toLowerCase()));
  const counts = new Map<string, number>(); let total = 0;
  for (const text of scopedTexts(nodes, scope))
    for (const w of words(text)) {
      total++;
      const key = w.toLowerCase();
      if (stop.has(key) || key.length < validCount(opts.minLength, 2)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return [...counts.entries()]
    .filter(([, c]) => c >= minCount)
    .map(([word, count]) => ({ word, count, pct: total ? round2(count / total * 100) : 0 }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, opts.limit === undefined ? Infinity : validCount(opts.limit, Infinity));
}

export interface RepeatedPhrase { phrase: string; count: number; words: string[]; }
/** Repeated n-grams (default trigrams, dialogue scope). N-grams never cross
 *  a line/block boundary. Stopwords are kept — "i don't know" is the point. */
export function repeatedPhrases(
  nodes: ScriptNode[],
  opts: { n?: number; minCount?: number; scope?: TextScope; limit?: number } = {},
): RepeatedPhrase[] {
  const n = validCount(opts.n, 3, 1), minCount = validCount(opts.minCount, 2);
  const counts = new Map<string, number>();
  for (const text of scopedTexts(nodes, opts.scope ?? 'dialogue')) {
    const ws = words(text).map(w => w.toLowerCase());
    for (let i = 0; i + n <= ws.length; i++) {
      const key = ws.slice(i, i + n).join(' ');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= minCount)
    .map(([phrase, count]) => ({ phrase, count, words: phrase.split(' ') }))
    .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
    .slice(0, opts.limit === undefined ? Infinity : validCount(opts.limit, Infinity));
}

// --- Adverbs (heuristic — see header) -----------------------------------------
// EN decisions, documented: "really"/"truly"/"actually" COUNT (intensifier
// adverbs are exactly the crutch writers hunt). "only" does NOT count (focus
// particle, inflates every script). "early" does NOT count (usually an
// adjective in action lines). Non-adverb -ly words are exception-listed.
const EN_LY_EXCEPTIONS = new Set([
  'family', 'fly', 'apply', 'reply', 'supply', 'rely', 'july', 'ally', 'belly',
  'jelly', 'silly', 'ugly', 'holy', 'lonely', 'lovely', 'friendly', 'likely',
  'early', 'only', 'assembly', 'butterfly', 'firefly', 'dragonfly', 'italy',
  'lily', 'emily', 'molly', 'sally', 'billy', 'willy', 'italy', 'monopoly',
]);
const EN_ADVERBS = new Set([
  'very', 'quite', 'rather', 'almost', 'already', 'always', 'never', 'often',
  'sometimes', 'soon', 'now', 'then', 'perhaps', 'maybe', 'probably',
  'certainly', 'indeed', 'instead', 'however', 'therefore', 'meanwhile',
  'otherwise', 'besides', 'anyway', 'somehow', 'somewhere', 'everywhere',
]);
const RO_ADVERBS = new Set([
  'foarte', 'deja', 'încă', 'inca', 'mereu', 'niciodată', 'niciodata', 'încet',
  'incet', 'repede', 'acum', 'atunci', 'aici', 'acolo', 'bine', 'rău', 'rau',
  'mult', 'puțin', 'putin', 'prea', 'chiar', 'doar', 'așa', 'asa', 'des',
  'rar', 'uneori', 'întotdeauna', 'intotdeauna', 'aproape', 'probabil',
  'poate', 'sigur', 'desigur', 'într-adevăr', 'cu adevărat', 'din nou',
  'imediat', 'curând', 'curand', 'târziu', 'tarziu', 'devreme', 'azi',
  'mâine', 'maine', 'ieri', 'sus', 'jos', 'afară', 'afara', 'înăuntru',
  'inauntru', 'departe', 'aproape', 'împreună', 'impreuna',
]);
// RO nouns ending -mente that are not adverbs.
const RO_MENTE_EXCEPTIONS = new Set([
  'momente', 'elemente', 'documente', 'argumente', 'instrumente',
  'sentimente', 'apartamente', 'echipamente', 'evenimente', 'fundamente',
  'medicamente', 'parlamente', 'departamente', 'compartimente',
]);

export function isAdverb(word: string): boolean {
  const w = word.toLowerCase();
  if (EN_ADVERBS.has(w) || RO_ADVERBS.has(w)) return true;
  if (w.endsWith('ly') && w.length >= 4 && !EN_LY_EXCEPTIONS.has(w)) return true;
  if (w.endsWith('mente') && w.length >= 7 && !RO_MENTE_EXCEPTIONS.has(w)) return true;
  return false;
}

export interface AdverbReport {
  count: number; totalWords: number; per1000Words: number;
  examples: { word: string; count: number }[];
}
/** Adverb density over action + dialogue (heuristic; see header comment). */
export function adverbDensity(nodes: ScriptNode[], opts: { limit?: number } = {}): AdverbReport {
  const counts = new Map<string, number>(); let total = 0, count = 0;
  for (const text of scopedTexts(nodes, 'all'))
    for (const w of words(text)) {
      total++;
      if (isAdverb(w)) { count++; const k = w.toLowerCase();
        counts.set(k, (counts.get(k) ?? 0) + 1); }
    }
  return {
    count, totalWords: total,
    per1000Words: total ? round2(count / total * 1000) : 0,
    examples: [...counts.entries()].map(([word, c]) => ({ word, count: c }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, opts.limit === undefined ? 20 : validCount(opts.limit, 20)),
  };
}

// --- Dialogue statistics --------------------------------------------------------

export interface CharacterDialogueStats {
  speaker: string; lines: number; words: number; avgWordsPerLine: number;
  longestLine: { text: string; words: number; sceneNumber: string } | null;
  sharePct: number; // share of all dialogue words
}
export interface DialogueStats {
  totalLines: number; totalWords: number;
  perCharacter: CharacterDialogueStats[];
  distribution: { mean: number; median: number; p90: number; max: number;
    buckets: { label: string; min: number; max: number | null; count: number }[] };
  longLines: { speaker: string; text: string; words: number;
    sceneNumber: string; sceneId: string }[];
}
const BUCKETS: [string, number, number | null][] = [
  ['1-5', 1, 5], ['6-10', 6, 10], ['11-20', 11, 20], ['21-35', 21, 35],
  ['36+', 36, null],
];
export function dialogueStats(
  nodes: ScriptNode[], opts: { longLineWords?: number } = {},
): DialogueStats {
  const lines = dialogueLines(nodes);
  const threshold = typeof opts.longLineWords === 'number'
      && Number.isFinite(opts.longLineWords) ? opts.longLineWords : 35;
  const sizes = lines.map(l => wordCount(l.text));
  const totalWords = sizes.reduce((a, b) => a + b, 0);
  const bySpeaker = new Map<string, { lines: DialogueLine[]; sizes: number[] }>();
  lines.forEach((l, i) => {
    const r = bySpeaker.get(l.speaker) ?? { lines: [], sizes: [] };
    r.lines.push(l); r.sizes.push(sizes[i]); bySpeaker.set(l.speaker, r);
  });
  const perCharacter = [...bySpeaker.entries()].map(([speaker, r]) => {
    const w = r.sizes.reduce((a, b) => a + b, 0);
    const li = r.sizes.indexOf(maxOf(r.sizes));
    return {
      speaker, lines: r.lines.length, words: w,
      avgWordsPerLine: round2(w / r.lines.length),
      longestLine: { text: r.lines[li].text, words: r.sizes[li],
        sceneNumber: r.lines[li].sceneNumber },
      sharePct: totalWords ? round2(w / totalWords * 100) : 0,
    };
  }).sort((a, b) => b.words - a.words || a.speaker.localeCompare(b.speaker));
  const sorted = [...sizes].sort((a, b) => a - b);
  const p90 = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1)] : 0;
  return {
    totalLines: lines.length, totalWords, perCharacter,
    distribution: {
      mean: round2(mean(sizes)), median: median(sizes), p90,
      max: sorted[sorted.length - 1] ?? 0,
      buckets: BUCKETS.map(([label, min, max]) => ({
        label, min, max,
        count: sizes.filter(s => s >= min && (max === null || s <= max)).length,
      })),
    },
    longLines: lines
      .map((l, i) => ({ speaker: l.speaker, text: l.text, words: sizes[i],
        sceneNumber: l.sceneNumber, sceneId: l.sceneId }))
      .filter(l => l.words > threshold)
      .sort((a, b) => b.words - a.words),
  };
}

// --- Ratios, structure, runtime -------------------------------------------------

export interface ActionVsDialogue {
  actionWords: number; dialogueWords: number;
  /** dialogueWords / actionWords (0 when there is no action). */
  ratio: number; dialoguePct: number; actionPct: number;
}
export function actionVsDialogue(nodes: ScriptNode[]): ActionVsDialogue {
  const actionWords = actionText(nodes).reduce((a, b) => a + wordCount(b.text), 0);
  const dialogueWords = dialogueLines(nodes).reduce((a, l) => a + wordCount(l.text), 0);
  const total = actionWords + dialogueWords;
  return {
    actionWords, dialogueWords,
    ratio: actionWords ? round2(dialogueWords / actionWords) : 0,
    dialoguePct: total ? round2(dialogueWords / total * 100) : 0,
    actionPct: total ? round2(actionWords / total * 100) : 0,
  };
}

export interface SceneLengthStats {
  sceneCount: number; totalEighths: number;
  meanEighths: number; medianEighths: number; minEighths: number; maxEighths: number;
  longest: { sceneId: string; number: string; slugline: string; eighths: number; label: string } | null;
  shortest: { sceneId: string; number: string; slugline: string; eighths: number; label: string } | null;
  scenes: { sceneId: string; number: string; slugline: string; eighths: number; label: string }[];
}
/** Scene lengths from real pagination (eighths of a page, ceil per scene). */
export function sceneLengthStats(
  nodes: ScriptNode[], opts: { pageSize?: 'us-letter' | 'a4' } = {},
): SceneLengthStats {
  const allScenes = scenesOf(nodes);
  const numbers = new Map(allScenes.map(s => [s.sceneId, s.number]));
  const omittedIds = new Set(allScenes.filter(s => s.omitted)
    .map(s => s.sceneId));
  const scenes = paginate(nodes, { pageSize: opts.pageSize }).sceneEighths
    .filter(e => !omittedIds.has(e.sceneId)).map(e => ({
    sceneId: e.sceneId, number: numbers.get(e.sceneId) ?? '', slugline: e.slugline,
    eighths: e.eighths, label: e.label,
  }));
  const es = scenes.map(s => s.eighths);
  const longest = scenes.length
    ? scenes.reduce((a, b) => (b.eighths > a.eighths ? b : a)) : null;
  const shortest = scenes.length
    ? scenes.reduce((a, b) => (b.eighths < a.eighths ? b : a)) : null;
  return {
    sceneCount: scenes.length, totalEighths: es.reduce((a, b) => a + b, 0),
    meanEighths: round2(mean(es)), medianEighths: median(es),
    minEighths: es.length ? minOf(es) : 0,
    maxEighths: es.length ? maxOf(es) : 0,
    longest, shortest, scenes,
  };
}

export interface RuntimeEstimate {
  pages: number;            // physical pages from pagination
  fractionalPages: number;  // total scene eighths / 8 (last page may be part)
  minutes: number;          // 1 page ≈ 1 minute, on fractional pages
  dialogueWords: number;
  speakingMinutes: number;  // dialogue words / wpm
  wpm: number;
}
/**
 * Runtime estimate. Page rule: 1 script page ≈ 1 minute of screen time
 * (industry rule of thumb; action-heavy scripts run longer, dialogue-heavy
 * shorter). Speaking time assumes 150 wpm conversational delivery — pauses,
 * action and silence are not in that number, which is why both are reported.
 */
export function estimatedRuntime(
  nodes: ScriptNode[], opts: { pageSize?: 'us-letter' | 'a4'; wpm?: number } = {},
): RuntimeEstimate {
  const { pages } = paginate(nodes, { pageSize: opts.pageSize });
  const fractionalPages = sceneLengthStats(nodes, opts).totalEighths / 8;
  const dialogueWords = dialogueLines(nodes).reduce((a, l) => a + wordCount(l.text), 0);
  const wpm = typeof opts.wpm === 'number' && Number.isFinite(opts.wpm)
      && opts.wpm > 0 ? opts.wpm : 150;
  return {
    pages: pages.length, fractionalPages: round2(fractionalPages),
    minutes: round2(fractionalPages), dialogueWords,
    speakingMinutes: round2(dialogueWords / wpm), wpm,
  };
}
export const estimatedRuntimeMinutes = (
  nodes: ScriptNode[], opts: { pageSize?: 'us-letter' | 'a4' } = {},
): number => estimatedRuntime(nodes, opts).minutes;

// --- Sentence length / readability ----------------------------------------------

export interface SentenceStats {
  sentences: number; meanWords: number; medianWords: number; maxWords: number;
}
function statsOf(texts: string[]): SentenceStats {
  const sizes = texts.flatMap(t => sentences(t).map(s => wordCount(s)));
  return { sentences: sizes.length, meanWords: round2(mean(sizes)),
    medianWords: median(sizes), maxWords: sizes.length ? maxOf(sizes) : 0 };
}
export function sentenceLengthStats(nodes: ScriptNode[]):
  { action: SentenceStats; dialogue: SentenceStats } {
  return {
    action: statsOf(actionText(nodes).map(b => b.text)),
    dialogue: statsOf(dialogueLines(nodes).map(l => l.text)),
  };
}
export interface LongSentence {
  text: string; words: number; source: 'action' | 'dialogue';
  speaker?: string; sceneNumber: string;
}
export function longSentences(
  nodes: ScriptNode[], opts: { minWords?: number } = {},
): LongSentence[] {
  const min = typeof opts.minWords === 'number' && Number.isFinite(opts.minWords)
      ? opts.minWords : 25, out: LongSentence[] = [];
  for (const b of actionText(nodes))
    for (const s of sentences(b.text))
      if (wordCount(s) >= min)
        out.push({ text: s, words: wordCount(s), source: 'action', sceneNumber: b.sceneNumber });
  for (const l of dialogueLines(nodes))
    for (const s of sentences(l.text))
      if (wordCount(s) >= min)
        out.push({ text: s, words: wordCount(s), source: 'dialogue',
          speaker: l.speaker, sceneNumber: l.sceneNumber });
  return out.sort((a, b) => b.words - a.words);
}

// --- Bechdel --------------------------------------------------------------------

export interface BechdelCharacter {
  name: string;
  gender?: 'female' | 'male' | 'nonbinary' | 'unknown';
  named?: boolean; // default true when listed
  /** Profile id: cue nodes carrying this characterId are this person,
   *  whatever cue name/alias they use. */
  id?: string;
  /** Other cue names for the same person ("ANA" for "Ana Maria"). */
  aliases?: string[];
}
export interface BechdelOptions {
  /** Named women, by name. Case/diacritic-insensitive. A listed name
   *  matches a longer cue starting with it ("Ana" matches "ANA MARIA")
   *  and a short cue that starts the listed name ("ANA" matches listed
   *  "Ana Maria") — unless that short cue is ambiguous between two
   *  listed women ("ANA" for both "Ana Maria" and "Ana Elena"), in
   *  which case it matches neither. Exact matches always win. */
  women?: string[];
  /** Alternative input: profiles (CharacterProfile has no gender field, so
   *  gender is supplied here). Entries with gender 'female' count as women. */
  characters?: (BechdelCharacter | (CharacterProfile & { gender?: BechdelCharacter['gender'] }))[];
  /** Criterion 3 is manual: true/false globally, or per sceneId. Absent =
   *  unassessed, and the overall result is 'unknown' (never auto-judged). */
  topicNotAboutMan?: boolean | Record<string, boolean>;
}
export interface BechdelConversation {
  sceneId: string; sceneNumber: string; women: [string, string];
  lines: { speaker: string; text: string }[];
}
export interface BechdelResult {
  passes: boolean | 'unknown';
  criteria: {
    twoNamedWomen: { pass: boolean; names: string[] };
    theyTalkToEachOther: { pass: boolean; scenes: string[] };
    notAboutMan: { pass: boolean | null; source: 'manual' | 'unassessed' };
  };
  conversations: BechdelConversation[];
}
/**
 * Bechdel test from structured scene data. Criterion 2 uses adjacent speaker
 * turns: two different women speaking in consecutive dialogue turns within
 * the same scene (action/parentheticals between turns do not break it; a
 * third speaker's turn does). Dual-dialogue sides are adjacent turns.
 */
export function evaluateBechdel(nodes: ScriptNode[], opts: BechdelOptions): BechdelResult {
  interface Identity {
    key: string; display: string; names: string[]; profileId?: string;
  }
  const entries: Identity[] = [
    ...(opts.women ?? []).map(w => ({ key: '', display: w, names: [w] })),
    ...(opts.characters ?? [])
      .filter(c => 'gender' in c && c.gender === 'female' &&
        ('named' in c ? c.named !== false : true))
      .map(c => ({ key: '', display: c.name,
        names: [c.name, ...((c as BechdelCharacter).aliases ?? [])],
        profileId: (c as BechdelCharacter).id })),
  ];
  // Merge entries that are plainly the same person (shared profile id or
  // an exact shared name/alias), unless both carry different profile ids.
  const identities: Identity[] = [];
  for (const e of entries) {
    const norm = e.names.map(normalizeName).filter(Boolean);
    if (!norm.length && !e.profileId) continue;
    const found = identities.find(id =>
      !(id.profileId && e.profileId && id.profileId !== e.profileId)
      && ((id.profileId && id.profileId === e.profileId)
        || id.names.some(n => norm.includes(normalizeName(n)))));
    if (found) {
      found.names = [...new Set([...found.names, ...e.names])];
      if (normalizeName(e.display).length > normalizeName(found.display).length)
        found.display = e.display;
      found.profileId = found.profileId ?? e.profileId;
    } else identities.push({ ...e, names: [...e.names] });
  }
  identities.forEach((id, i) => { id.key = `woman-${i}`; });

  const matchIdentity = (l: DialogueLine): Identity | null => {
    if (l.characterId) {
      const byId = identities.find(id => id.profileId === l.characterId);
      if (byId) return byId;
    }
    const s = normalizeName(l.speaker);
    if (!s) return null;
    // A cue carrying a different profile's characterId is not this woman,
    // even if the cue name matches.
    const candidates = identities.filter(id =>
      !(l.characterId && id.profileId && id.profileId !== l.characterId));
    const exact = candidates.filter(id =>
      id.names.some(n => normalizeName(n) === s));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null; // shared alias, no id to disambiguate
    const prefix: { id: Identity; listedShort: boolean; len: number }[] = [];
    for (const id of candidates) {
      let best: { listedShort: boolean; len: number } | null = null;
      for (const n0 of id.names) {
        const n = normalizeName(n0);
        if (!n) continue;
        if (s.startsWith(n + ' '))
          best = { listedShort: true, len: n.length };
        else if (n.startsWith(s + ' ') && !best)
          best = { listedShort: false, len: s.length };
      }
      if (best) prefix.push({ id, ...best });
    }
    if (prefix.length === 1) return prefix[0].id;
    if (prefix.length > 1 && prefix.every(p => p.listedShort)) {
      // Longer cue than every listed name: the longest listed name that
      // prefixes it is the specific match ("ANA MARIA ELENA" -> Ana Maria
      // over Ana). Short-cue ambiguity (ANA -> Ana Maria / Ana Elena)
      // matches neither.
      const sorted = [...prefix].sort((a, b) => b.len - a.len);
      if (sorted[0].len > sorted[1].len) return sorted[0].id;
    }
    return null;
  };

  // Empty dialogue is not speech: a cue with a blank dialogue block
  // (or a dual side with no line) must not count as a named woman
  // speaking, nor as one half of a conversation.
  const lines = dialogueLines(nodes).filter(l => l.text.trim() !== '');
  const matched = lines.map(matchIdentity);
  // characterId identity is primary: one characterId is one person even
  // under different cue names matching different listed women, and two
  // characterIds are two people even under the same cue. A no-id cue
  // joins the identity's sole characterId when there is exactly one, so
  // mixed id/no-id cues for the same woman still count once.
  const idsPerIdentity = new Map<string, Set<string>>();
  lines.forEach((l, i) => {
    const id = matched[i];
    if (id && l.characterId) {
      const set = idsPerIdentity.get(id.key) ?? new Set<string>();
      set.add(l.characterId); idsPerIdentity.set(id.key, set);
    }
  });
  const effKey = (i: number): string | null => {
    const id = matched[i];
    if (!id) return null;
    if (lines[i].characterId) return `cid:${lines[i].characterId}`;
    const ids = idsPerIdentity.get(id.key);
    return ids && ids.size === 1 ? `cid:${[...ids][0]}` : id.key;
  };
  const displayOf = (i: number): string =>
    normalizeName((matched[i] as Identity).display);

  const displayByWoman = new Map<string, string>();
  lines.forEach((l, i) => {
    const k = effKey(i);
    if (k && !displayByWoman.has(k)) displayByWoman.set(k, displayOf(i));
  });
  const speakingWomen = [...displayByWoman.values()].sort();
  const conversations: BechdelConversation[] = [];
  const convLastIndex: number[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i], b = lines[i + 1];
    if (a.sceneId !== b.sceneId) continue;
    const ka = effKey(i), kb = effKey(i + 1);
    if (!ka || !kb || ka === kb) continue;
    const last = conversations[conversations.length - 1];
    if (last && convLastIndex[convLastIndex.length - 1] === i
        && last.sceneId === a.sceneId) {
      // Extend the running conversation. The women pair is the first two
      // distinct women and is never overwritten by a third speaker.
      last.lines.push({ speaker: b.speaker, text: b.text });
      convLastIndex[convLastIndex.length - 1] = i + 1;
    } else {
      conversations.push({ sceneId: a.sceneId, sceneNumber: a.sceneNumber,
        women: [displayOf(i), displayOf(i + 1)],
        lines: [{ speaker: a.speaker, text: a.text },
                { speaker: b.speaker, text: b.text }] });
      convLastIndex.push(i + 1);
    }
  }
  const c1 = speakingWomen.length >= 2;
  const c2 = conversations.length > 0;
  let topicPass: boolean | null = null;
  if (typeof opts.topicNotAboutMan === 'boolean') topicPass = opts.topicNotAboutMan;
  else if (opts.topicNotAboutMan) {
    const flags = conversations.map(c => opts.topicNotAboutMan as Record<string, boolean>)
      .map((rec, i) => rec[conversations[i].sceneId]);
    if (flags.some(f => f === true)) topicPass = true;
    else if (flags.length && flags.every(f => f === false)) topicPass = false;
  }
  return {
    passes: !c1 || !c2 ? false : topicPass === null ? 'unknown' : topicPass,
    criteria: {
      twoNamedWomen: { pass: c1, names: speakingWomen },
      theyTalkToEachOther: { pass: c2,
        scenes: [...new Set(conversations.map(c => c.sceneNumber))] },
      notAboutMan: { pass: topicPass,
        source: topicPass === null ? 'unassessed' : 'manual' },
    },
    conversations,
  };
}

// --- Presence / arc ---------------------------------------------------------------

export interface PresenceGrid {
  characters: string[]; // speaking characters, first-appearance order
  scenes: { number: string; sceneId: string; slugline: string }[];
  /** matrix[characterIndex][sceneIndex] = speaks in that scene. */
  matrix: boolean[][];
  /** Only when opts.includeActionMentions: name appears in action text. */
  mentions?: boolean[][];
}
export function presenceGrid(
  nodes: ScriptNode[], opts: { includeActionMentions?: boolean } = {},
): PresenceGrid {
  const scenes = scenesOf(nodes).filter(s => !s.omitted);
  const lines = dialogueLines(nodes);
  const characters: string[] = [], charSeen = new Set<string>();
  const speaksIn = new Map<string, Set<string>>();
  for (const l of lines) {
    if (!charSeen.has(l.speaker)) { charSeen.add(l.speaker); characters.push(l.speaker); }
    if (!speaksIn.has(l.speaker)) speaksIn.set(l.speaker, new Set());
    speaksIn.get(l.speaker)!.add(l.sceneId);
  }
  const matrix = characters.map(c =>
    scenes.map(s => speaksIn.get(c)?.has(s.sceneId) ?? false));
  const grid: PresenceGrid = {
    characters,
    scenes: scenes.map(s => ({ number: s.number, sceneId: s.sceneId, slugline: s.slugline })),
    matrix,
  };
  if (opts.includeActionMentions) {
    const actionByScene = new Map<string, string[][]>();
    for (const b of actionText(nodes)) {
      if (!actionByScene.has(b.sceneId)) actionByScene.set(b.sceneId, []);
      actionByScene.get(b.sceneId)!.push(words(normalizeName(b.text)));
    }
    grid.mentions = characters.map(c => {
      const nameTokens = words(normalizeName(c));
      return scenes.map(s => (actionByScene.get(s.sceneId) ?? [])
        .some(toks => nameTokens.length > 0 && toks.some((_, i) =>
          nameTokens.every((t, j) => toks[i + j] === t))));
    });
  }
  return grid;
}

export interface CharacterArc {
  name: string;
  perScene: { sceneNumber: string; sceneId: string; speaking: boolean;
    lines: number; words: number; cumulativeWords: number;
    shareOfSceneDialogue: number }[]; // share as pct 0-100
  firstAppearance: string | null; lastAppearance: string | null;
  /** Longest run of consecutive scenes between first and last appearance in
   *  which the character does not speak (all scenes if they never speak). */
  longestAbsenceGap: number;
  totalLines: number; totalWords: number;
}
export function characterArc(nodes: ScriptNode[], name: string): CharacterArc {
  const scenes = scenesOf(nodes).filter(s => !s.omitted);
  const lines = dialogueLines(nodes);
  const linesByScene = new Map<string, DialogueLine[]>();
  for (const l of lines) {
    if (!linesByScene.has(l.sceneId)) linesByScene.set(l.sceneId, []);
    linesByScene.get(l.sceneId)!.push(l);
  }
  const key = normalizeName(name);
  let cumulative = 0;
  const perScene = scenes.map(s => {
    const sceneLines = linesByScene.get(s.sceneId) ?? [];
    const mine = sceneLines.filter(l => normalizeName(l.speaker) === key);
    const w = mine.reduce((a, l) => a + wordCount(l.text), 0);
    const sceneWords = sceneLines.reduce((a, l) => a + wordCount(l.text), 0);
    cumulative += w;
    return { sceneNumber: s.number, sceneId: s.sceneId, speaking: mine.length > 0,
      lines: mine.length, words: w, cumulativeWords: cumulative,
      shareOfSceneDialogue: sceneWords ? round2(w / sceneWords * 100) : 0 };
  });
  const speakingIdx = perScene.map((p, i) => p.speaking ? i : -1).filter(i => i >= 0);
  let gap = perScene.length;
  if (speakingIdx.length) {
    gap = 0; let run = 0;
    for (let i = speakingIdx[0]; i <= speakingIdx[speakingIdx.length - 1]; i++) {
      run = perScene[i].speaking ? 0 : run + 1;
      gap = Math.max(gap, run);
    }
  }
  return {
    name,
    perScene,
    firstAppearance: speakingIdx.length ? perScene[speakingIdx[0]].sceneNumber : null,
    lastAppearance: speakingIdx.length
      ? perScene[speakingIdx[speakingIdx.length - 1]].sceneNumber : null,
    longestAbsenceGap: gap,
    totalLines: perScene.reduce((a, p) => a + p.lines, 0),
    totalWords: perScene.reduce((a, p) => a + p.words, 0),
  };
}

// --- Aggregate report -------------------------------------------------------------

export interface ReadabilityReport {
  actionVsDialogue: ActionVsDialogue;
  dialogue: DialogueStats;
  adverbs: AdverbReport;
  repeatedWords: RepeatedWord[];
  repeatedPhrases: RepeatedPhrase[];
  sentences: { action: SentenceStats; dialogue: SentenceStats };
  longSentences: LongSentence[];
  sceneLengths: SceneLengthStats;
  runtime: RuntimeEstimate;
}
/** One-object aggregate of everything above. No Flesch score (see header). */
export function readabilityReport(
  nodes: ScriptNode[], opts: { pageSize?: 'us-letter' | 'a4' } = {},
): ReadabilityReport {
  return {
    actionVsDialogue: actionVsDialogue(nodes),
    dialogue: dialogueStats(nodes),
    adverbs: adverbDensity(nodes),
    repeatedWords: repeatedWords(nodes),
    repeatedPhrases: repeatedPhrases(nodes),
    sentences: sentenceLengthStats(nodes),
    longSentences: longSentences(nodes),
    sceneLengths: sceneLengthStats(nodes, opts),
    runtime: estimatedRuntime(nodes, opts),
  };
}
