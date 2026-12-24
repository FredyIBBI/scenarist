// Coverage planner: does the shot list actually cover each scene?
// Pure + deterministic: same nodes/shots/tags in -> same report out.
//
// Checks per scene (a director's minimum viable coverage):
//   master       a wide (WS/AERIAL, or a description saying MASTER/WIDE/
//                ESTABLISHING) that holds the geography and blocking
//   singles      a CU/MCU/MS/OTS naming each speaking character
//   reaction     (2+ speakers) a CU/MCU/ECU/OTS described as a reaction /
//                listening shot — the cutaway that makes dialogue editable
//   inserts      each tagged prop appears in an INSERT or is named in any
//                shot description
//   establishing the first time a location appears in the film, a wide
//                naming that location (or saying ESTABLISHING)
//
// Honest limits (documented, not hidden):
// - Shot-to-subject matching is textual: the shot description must name the
//   character/prop. "CU on her" covers nobody; "OTS over BOB onto ANA"
//   counts as a single for BOTH names it mentions. Naming subjects in shot
//   descriptions is the convention this module rewards.
// - Matching is case/diacritic-insensitive and word-boundary aware:
//   "Stefan" covers ȘTEFAN, "pistol" does not match "pistoleer". Light
//   EN/RO stemming (see stemWord/stemWordsMatch below) additionally covers
//   inflected forms: prop "ceas de buzunar" is covered by "CLOSE UP -
//   CEASUL", "scrisoare" by "scrisorile", "watch" by "watches".
// - A scene with no content (heading only) or an omitted scene scores 100
//   with no gaps and zero film weight: there is nothing to cover yet.
import type { BreakdownTag, CameraMove, ScriptNode, Shot, ShotSize } from './types.ts';
import { scenesOf, type SceneSlice } from './breakdown.ts';
import { dialogueLines, normalizeName, words } from './analytics.ts';

export type CoverageGapKind =
  | 'missing-master' | 'missing-single' | 'missing-reaction'
  | 'missing-insert' | 'missing-establishing';
export type Severity = 'high' | 'medium' | 'low';

export interface ShotSuggestion {
  size: ShotSize; movement: CameraMove; description: string;
}
export interface CoverageGap {
  kind: CoverageGapKind; severity: Severity;
  sceneId: string; sceneNumber: string;
  /** Character/prop/location the gap is about, when it has one. */
  subject?: string;
  message: string;
  /** A concrete shot the director can accept as-is (see suggestedShotToShot). */
  suggestion: ShotSuggestion;
}

export interface SceneCoverage {
  sceneId: string; sceneNumber: string; slugline: string;
  location?: string; intExt?: string;
  /** First scene in the film at this location (establishing applies). */
  isNewLocation: boolean;
  empty: boolean; omitted: boolean;
  speakingCharacters: string[];
  /** Action blocks in the scene (beats to cover visually). */
  actionBeats: number;
  /** Tagged props (category 'props'), deduped, tag order. */
  props: string[];
  shots: Shot[];
  checks: {
    master: boolean;
    singles: { covered: string[]; missing: string[] };
    /** null = not applicable (fewer than reactionMinSpeakers speakers). */
    reaction: boolean | null;
    inserts: { covered: string[]; missing: string[] };
    /** null = not applicable (location already established earlier). */
    establishing: boolean | null;
  };
  gaps: CoverageGap[];
  /** 0-100, weighted over applicable checks only (see DEFAULT_WEIGHTS). */
  score: number;
  /** Film-score weight: dialogue + action words in the scene (min 1 when
   *  the scene has content, 0 when empty/omitted). */
  weight: number;
}

export interface CoverageReport {
  scenes: SceneCoverage[];
  /** Every gap, scene order. */
  gaps: CoverageGap[];
  totalGaps: number;
  gapsBySeverity: Record<Severity, number>;
  gapsByKind: Record<CoverageGapKind, number>;
  /** Weighted mean of scene scores, weight = dialogue+action words, so a
   *  3-page dialogue scene counts more than a one-line transition scene.
   *  100 when there is nothing to cover (no scenes / all empty). */
  filmScore: number;
}

export interface CoverageWeights {
  master: number; singles: number; reaction: number;
  inserts: number; establishing: number;
}
/** Singles and master dominate: without them a scene cannot be cut at all.
 *  Reaction/inserts make it editable; establishing orients the audience. */
export const DEFAULT_WEIGHTS: CoverageWeights = {
  master: 30, singles: 30, reaction: 15, inserts: 15, establishing: 10,
};
export interface CoverageOptions {
  weights?: Partial<CoverageWeights>;
  /** Speakers needed before a reaction shot is expected. Default 2. */
  reactionMinSpeakers?: number;
}

const SINGLE_SIZES: ShotSize[] = ['CU', 'MCU', 'MS', 'OTS'];
const REACTION_SIZES: ShotSize[] = ['CU', 'MCU', 'ECU', 'OTS'];
const WIDE_SIZES: ShotSize[] = ['WS', 'AERIAL'];
const round1 = (n: number) => Math.round(n * 10) / 10;

// --- Light EN/RO stemming for subject matching ------------------------------
//
// Goal: a tagged prop "ceas de buzunar" must count as covered by the shot
// "CLOSE UP - CEASUL", and "scrisoare" by "scrisorile", without opening the
// door to prefix false positives ("masa" must not match "masina", "cat"
// must not match "cathedral" — matching is whole-token, never prefix).
//
// Pipeline: fold diacritics + case (normalizeName, lowercased), tokenize on
// non-alphanumerics (possessive 's stripped), drop EN/RO stopwords from the
// subject, then compare tokens by stem. For a multi-word subject only the
// head phrase — the content words before the first stopword — must match:
// Romanian noun phrases are head-initial, so "ceas de buzunar" (pocket
// watch) and "cheie de masina" are covered by naming the head noun, while
// "ANA MARIA" or "pocket watch" (no stopword) still need every word.
//
// Stemming rules (applied iteratively, longest suffix first, never leaving
// a stem shorter than 3 chars; words of <=3 chars are exact-only):
//   RO definite article / case / plural:
//     -ului (ceasului), -ul (ceasul), -lor (meselor->mese, scrisorilor),
//     -le (mesele, scrisorile, cheile), -uri (ceasuri), -ei (mesei, casei),
//     -i after a consonant (scrisori, carti; iterative, so scrisorii and
//     cartii also reduce), -a (masa, cheia, scrisoarea), -e (mese, cheie,
//     scrisoare), -u after a consonant (lucru).
//   EN plural / possessive:
//     -ies -> -y (stories), -es after s/x/z/ch/sh (watches, glasses),
//     -s unless -ss/-us/-is (letters, keys); possessive 's / ' in the
//     tokenizer (letter's, letters').
// Two alternations a suffix stripper cannot canonicalise are handled as
// match-time variants in stemWordsMatch, gated so minimal pairs stay apart:
//   a/e vowel alternation (masa~mesei, fata~fete) only when one side took
//     the -a suffix and the other an -e/-ei/-le/-lor/-i suffix, so
//     "mare" (sea) never matches "mere" (apples);
//   oa->o / ea->e diphthong reduction (scrisoare~scrisorile, floare~flori,
//     seara~seri) only for stems of >=5 chars (ea: >=4) with complementary
//     suffixes, so "soare" (sun) never matches "sora" (sister).
// Known limits of light stemming (documented, accepted): names differing
// only in a final -a/-e ("Maria"/"Marie") stem alike; short words never
// stem ("om"/"omul", "cat"/"cats" do not match); irregulars ("om"/"oameni"
// reduce to om/oamen and do not match).

const COVERAGE_STOPWORDS = new Set([
  // Romanian (diacritic-folded)
  'de', 'la', 'pe', 'cu', 'un', 'o', 'in', 'din', 'spre', 'pentru', 'si',
  'a', 'al', 'ai', 'ale', 'cel', 'cea', 'cei', 'cele', 'este', 'sunt',
  'nu', 'mai', 'ca', 'sa', 'prin', 'sub', 'peste', 'langa', 'intre',
  'dupa', 'fara', 'lui', 'ei', 'lor', 'acest', 'aceasta',
  // English
  'the', 'of', 'an', 'and', 'or', 'to', 'on', 'at', 'by', 'for', 'with',
  'from', 'into', 'over', 'under', 'is', 'are', 'was', 'were', 'be',
  'this', 'that', 'it', 'its', 'as', 's',
]);

/** Folded lowercase word tokens; possessive 's / trailing ' removed. */
export function coverageTokens(text: string): string[] {
  const folded = normalizeName(text).toLowerCase();
  const raw = folded.match(/[\p{L}\p{N}]+(?:['’][\p{L}]*)?/gu) ?? [];
  return raw.map(t => t.replace(/['’]s$/, '').replace(/['’]$/, ''));
}

interface StemInfo { stem: string; suffixes: string[] }
const RO_SUFFIXES = ['ului', 'lor', 'uri', 'ul', 'le', 'ei'];
function stemInfo(word: string): StemInfo {
  const w = coverageTokens(word)[0] ?? '';
  const suffixes: string[] = [];
  if (w.length <= 3 || /^\d+$/.test(w)) return { stem: w, suffixes };
  let stem = w;
  for (let pass = 0; pass < 4; pass++) {
    const before = stem;
    // English -ies -> -y is a rewrite, not a strip; do it once up front.
    if (pass === 0 && stem.endsWith('ies') && stem.length - 3 >= 2) {
      stem = stem.slice(0, -3) + 'y'; suffixes.push('ies'); continue;
    }
    // -ul after a vowel is really stem-final -u + article -l (liceu/liceul,
    // birou/biroul): strip only the -l so the stem keeps its -u.
    if (stem.endsWith('ul') && /[aeiou]/.test(stem[stem.length - 3] ?? '')
        && stem.length - 1 >= 3) {
      stem = stem.slice(0, -1); suffixes.push('l'); continue;
    }
    const ro = RO_SUFFIXES.find(s =>
      stem.endsWith(s) && stem.length - s.length >= 3);
    if (ro) { stem = stem.slice(0, -ro.length); suffixes.push(ro); continue; }
    const last = stem[stem.length - 1];
    const prev = stem[stem.length - 2] ?? '';
    if (stem.endsWith('es') && /(?:s|x|z|ch|sh)$/.test(stem.slice(0, -2))
        && stem.length - 2 >= 3) {
      stem = stem.slice(0, -2); suffixes.push('es'); continue;
    }
    // -i after a consonant (scrisori, carti) or after another -i, so the
    // genitive -ii reduces iteratively (scrisorii -> scrisori -> scrisor,
    // cheii -> chei, then the vowel before stops further stripping).
    if ((last === 'i' && (/[bcdfghjklmnpqrstvwxz]/.test(prev) || prev === 'i')
         || last === 'u' && /[bcdfghjklmnpqrstvwxz]/.test(prev))
        && stem.length - 1 >= 3) {
      stem = stem.slice(0, -1); suffixes.push(last); continue;
    }
    if ((last === 'a' || last === 'e') && stem.length - 1 >= 3) {
      stem = stem.slice(0, -1); suffixes.push(last); continue;
    }
    // EN -s plural, but keep >=4 stem chars so Romanian stems ending in
    // -s survive (ceas must not stem to cea; letters/props/shots still do).
    if (last === 's' && !/(?:ss|us|is)$/.test(stem) && stem.length - 1 >= 4) {
      stem = stem.slice(0, -1); suffixes.push('s'); continue;
    }
    if (stem === before) break;
  }
  return { stem, suffixes };
}

/** Light EN/RO stem of one word (diacritic/case folded). Words of <=3
 *  chars are returned folded but unstemmed. See the rule list above;
 *  stemWordsMatch additionally handles a/e and oa/ea alternations, so
 *  equal stems are sufficient but not necessary for a match. */
export function stemWord(word: string): string {
  return stemInfo(word).stem;
}

const hasSuffix = (info: StemInfo, set: string[]) =>
  info.suffixes.some(s => set.includes(s));

/** Do two single words match under light EN/RO stemming? Whole-token only:
 *  "masa"~"masina" and "cat"~"cathedral" are false; words of <=3 chars
 *  match exact-only ("cat"~"cats" is false by design). */
export function stemWordsMatch(a: string, b: string): boolean {
  const wa = coverageTokens(a)[0] ?? '';
  const wb = coverageTokens(b)[0] ?? '';
  if (!wa || !wb) return false;
  if (wa === wb) return true;
  if (wa.length <= 3 || wb.length <= 3) return false;
  const ia = stemInfo(wa), ib = stemInfo(wb);
  if (ia.stem === ib.stem) return true;
  // a/e alternation: masa (mas, -a) ~ mesei (mes, -ei) / mese (mes, -e).
  const aSide = hasSuffix(ia, ['a']) && hasSuffix(ib, ['e', 'ei', 'le', 'lor', 'i']);
  const bSide = hasSuffix(ib, ['a']) && hasSuffix(ia, ['e', 'ei', 'le', 'lor', 'i']);
  if ((aSide || bSide) && ia.stem.length === ib.stem.length) {
    let diffs = 0;
    for (let i = 0; i < ia.stem.length; i++)
      if (ia.stem[i] !== ib.stem[i]) {
        if ([ia.stem[i], ib.stem[i]].sort().join('') !== 'ae') { diffs = 99; break; }
        diffs++;
      }
    if (diffs === 1) return true;
  }
  // Diphthong reduction: scrisoare (scris-oar) ~ scrisorile (scris-or),
  // floare ~ flori, seara (sear) ~ seri (ser). Gated on stem length and
  // complementary suffixes so soare/sora stay apart.
  const diphthong = (x: StemInfo, y: StemInfo, pair: string, minLen: number) =>
    x.stem.length >= minLen &&
    x.stem.replace(pair, pair[0]) === y.stem &&
    x.suffixes.length > 0 && y.suffixes.length > 0 &&
    !(hasSuffix(x, ['a']) && hasSuffix(y, ['a']));
  if (diphthong(ia, ib, 'oa', 5) || diphthong(ib, ia, 'oa', 5)) return true;
  if (diphthong(ia, ib, 'ea', 4) || diphthong(ib, ia, 'ea', 4)) return true;
  return false;
}

/** Does a shot description name this subject? Diacritic/case-insensitive,
 *  whole-token, with light EN/RO stemming (stemWordsMatch) and stopword
 *  handling: every head-phrase word of the subject (content words before
 *  the first stopword; all content words when there is none) must match a
 *  description token. "ceas de buzunar" matches "CLOSE UP - CEASUL";
 *  "ANA MARIA" does not match "CU ANA" alone. */
export function shotMentions(description: string, subject: string): boolean {
  const descTokens = coverageTokens(description);
  const subjectTokens = coverageTokens(subject);
  if (!descTokens.length || !subjectTokens.length) return false;
  const firstStop = subjectTokens.findIndex(t => COVERAGE_STOPWORDS.has(t));
  const head = (firstStop > 0 ? subjectTokens.slice(0, firstStop) : subjectTokens)
    .filter(t => !COVERAGE_STOPWORDS.has(t));
  const needed = head.length ? head : subjectTokens;
  return needed.every(t => descTokens.some(d => stemWordsMatch(d, t)));
}
const descHas = (shot: Shot, re: RegExp) => re.test(normalizeName(shot.description));

function isMaster(shot: Shot): boolean {
  return WIDE_SIZES.includes(shot.size) || descHas(shot, /\b(MASTER|WIDE|ESTABLISHING)\b/);
}
function isEstablishing(shot: Shot, location?: string): boolean {
  if (descHas(shot, /\bESTABLISHING\b/)) return true;
  if (!WIDE_SIZES.includes(shot.size) || !location) return false;
  // Full location, or any one segment of it ("LICEU - CORIDOR" <- "corridor").
  if (shotMentions(shot.description, location)) return true;
  return location.split(/\s+-\s+/).some(seg =>
    seg.trim().length >= 3 && shotMentions(shot.description, seg.trim()));
}

export function analyzeCoverage(
  nodes: ScriptNode[], shots: Shot[], tags: BreakdownTag[],
  opts: CoverageOptions = {},
): CoverageReport {
  const weights = { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(DEFAULT_WEIGHTS) as (keyof CoverageWeights)[]) {
    const v = opts.weights?.[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) weights[k] = v;
  }
  const reactionMin = typeof opts.reactionMinSpeakers === 'number'
      && Number.isFinite(opts.reactionMinSpeakers)
    ? Math.max(1, Math.floor(opts.reactionMinSpeakers)) : 2;
  const lines = dialogueLines(nodes);
  const seenLocations = new Set<string>();
  // Group once: per-scene filters over all shots/tags/lines were
  // quadratic on feature-length scripts.
  const shotsByScene = new Map<string, Shot[]>();
  for (const sh of shots) {
    if (!shotsByScene.has(sh.sceneId)) shotsByScene.set(sh.sceneId, []);
    shotsByScene.get(sh.sceneId)!.push(sh);
  }
  const propsByScene = new Map<string, { list: string[]; seen: Set<string> }>();
  for (const t of tags) {
    if (t.category !== 'props') continue;
    if (!propsByScene.has(t.sceneId))
      propsByScene.set(t.sceneId, { list: [], seen: new Set() });
    const rec = propsByScene.get(t.sceneId)!;
    const k = normalizeName(t.label);
    if (!rec.seen.has(k)) { rec.seen.add(k); rec.list.push(t.label); }
  }
  const lineCounts = new Map<string, number>();
  for (const l of lines) {
    const k = l.sceneId + '|' + normalizeName(l.speaker);
    lineCounts.set(k, (lineCounts.get(k) ?? 0) + 1);
  }

  const scenes: SceneCoverage[] = scenesOf(nodes).map(scene => {
    const omitted = !!scene.omitted;
    const content = scene.nodes.filter(n =>
      n.kind === 'dualDialogue'
        ? !!((n.left?.dialogue ?? '').trim() || (n.right?.dialogue ?? '').trim()
            || (n.left?.character ?? '').trim() || (n.right?.character ?? '').trim())
        : ['action', 'dialogue', 'character', 'lyric', 'centered']
            .includes(n.kind) && n.text.trim());
    const empty = content.length === 0;
    const sceneShots = shotsByScene.get(scene.sceneId) ?? [];
    // Omitted shots will not be shot: they cannot cover anything.
    const activeShots = sceneShots.filter(s => s.status !== 'omit');
    const props = propsByScene.get(scene.sceneId)?.list ?? [];

    const locKey = normalizeName(scene.location ?? scene.slugline);
    const isNewLocation = !omitted && !empty && !seenLocations.has(locKey);
    if (!omitted && !empty) seenLocations.add(locKey);

    const speakers = scene.characters;
    const lineCount = (name: string) =>
      lineCounts.get(scene.sceneId + '|' + normalizeName(name)) ?? 0;

    const master = activeShots.some(isMaster);
    const singlesCovered = speakers.filter(name => activeShots.some(s =>
      SINGLE_SIZES.includes(s.size) && shotMentions(s.description, name)));
    const singlesCoveredSet = new Set(singlesCovered);
    const singlesMissing = speakers.filter(n => !singlesCoveredSet.has(n));
    const reactionApplies = speakers.length >= reactionMin;
    const reaction = reactionApplies
      ? activeShots.some(s => REACTION_SIZES.includes(s.size) &&
          descHas(s, /\b(REACT|REACTION|REACTS|LISTEN|LISTENING|LISTENS)\b/))
      : null;
    const insertsCovered = props.filter(p => activeShots.some(s =>
      (s.size === 'INSERT' && shotMentions(s.description, p)) ||
      shotMentions(s.description, p)));
    const insertsCoveredSet = new Set(insertsCovered);
    const insertsMissing = props.filter(p => !insertsCoveredSet.has(p));
    const establishing = isNewLocation
      ? activeShots.some(s => isEstablishing(s, scene.location))
      : null;

    const gaps: CoverageGap[] = [];
    const gap = (kind: CoverageGapKind, severity: Severity,
                 subject: string | undefined, message: string,
                 suggestion: ShotSuggestion) =>
      gaps.push({ kind, severity, sceneId: scene.sceneId,
        sceneNumber: scene.number, subject, message, suggestion });

    if (!empty && !omitted) {
      const noShots = activeShots.length === 0;
      if (!master) gap('missing-master', 'high', undefined,
        `Scene ${scene.number} has no master/wide${noShots ? ' (no shots planned at all)' : ''} — geography and blocking are uncovered.`,
        { size: 'WS', movement: 'static',
          description: `Master wide — ${scene.slugline}: full geography, all blocking in frame` });
      if (establishing === false) gap('missing-establishing',
        scene.intExt === 'EXT' ? 'medium' : 'low', scene.location,
        `Scene ${scene.number} is the first at ${scene.location ?? 'this location'} with no establishing wide naming it.`,
        { size: scene.intExt === 'EXT' ? 'AERIAL' : 'WS', movement: 'static',
          description: `Establishing wide of ${scene.location ?? scene.slugline} (${scene.intExt ?? 'INT'}) before the action starts` });
      for (const name of singlesMissing) {
        const other = speakers.find(s => s !== name);
        gap('missing-single', lineCount(name) >= 2 ? 'high' : 'medium', name,
          `${name} speaks in scene ${scene.number} but has no single (CU/MCU/MS/OTS naming them).`,
          { size: 'MCU', movement: 'static',
            description: `MCU single on ${name}${other ? ` — eyeline to ${other}` : ''}, hold through the lines for reaction cutaways` });
      }
      if (reaction === false) {
        const listener = speakers[1] ?? speakers[0];
        gap('missing-reaction', 'medium', listener,
          `Scene ${scene.number} has ${speakers.length} speakers but no reaction/listening shot — dialogue will cut on the speaker every time.`,
          { size: 'MCU', movement: 'static',
            description: `MCU reaction — ${listener} listening, silent, while the others speak` });
      }
      for (const prop of insertsMissing) gap('missing-insert', 'medium', prop,
        `Tagged prop "${prop}" in scene ${scene.number} is never shown in an insert or named in a shot.`,
        { size: 'INSERT', movement: 'static',
          description: `Insert close-up of ${prop} — the moment it matters, hands in frame` });
    }

    // Score: earned / applicable weight. Singles/inserts earn pro-rata.
    let earned = 0, applicable = 0;
    if (!empty && !omitted) {
      applicable += weights.master; if (master) earned += weights.master;
      if (speakers.length) {
        applicable += weights.singles;
        earned += weights.singles * singlesCovered.length / speakers.length;
      }
      if (reaction !== null) {
        applicable += weights.reaction; if (reaction) earned += weights.reaction;
      }
      if (props.length) {
        applicable += weights.inserts;
        earned += weights.inserts * insertsCovered.length / props.length;
      }
      if (establishing !== null) {
        applicable += weights.establishing;
        if (establishing) earned += weights.establishing;
      }
    }
    const score = applicable ? round1(earned / applicable * 100) : 100;
    const weightWords = content.reduce((a, n) => a + (n.kind === 'dualDialogue'
      ? words(n.left?.dialogue ?? '').length + words(n.right?.dialogue ?? '').length
      : n.kind === 'action' || n.kind === 'dialogue' ? words(n.text).length : 0), 0);

    return {
      sceneId: scene.sceneId, sceneNumber: scene.number, slugline: scene.slugline,
      location: scene.location, intExt: scene.intExt, isNewLocation,
      empty, omitted, speakingCharacters: speakers,
      actionBeats: scene.nodes.filter(n => n.kind === 'action' && n.text.trim()).length,
      props, shots: sceneShots,
      checks: {
        master,
        singles: { covered: singlesCovered, missing: singlesMissing },
        reaction,
        inserts: { covered: insertsCovered, missing: insertsMissing },
        establishing,
      },
      gaps, score,
      weight: empty || omitted ? 0 : Math.max(1, weightWords),
    };
  });

  const gaps = scenes.flatMap(s => s.gaps);
  const gapsBySeverity: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  const gapsByKind: Record<CoverageGapKind, number> = {
    'missing-master': 0, 'missing-single': 0, 'missing-reaction': 0,
    'missing-insert': 0, 'missing-establishing': 0,
  };
  for (const g of gaps) { gapsBySeverity[g.severity]++; gapsByKind[g.kind]++; }
  const totalWeight = scenes.reduce((a, s) => a + s.weight, 0);
  const filmScore = totalWeight
    ? round1(scenes.reduce((a, s) => a + s.score * s.weight, 0) / totalWeight)
    : 100;
  return { scenes, gaps, totalGaps: gaps.length, gapsBySeverity, gapsByKind, filmScore };
}

// --- Accepting a suggestion ---------------------------------------------------

/** Production suffix after the scene number: 12A -> 0, 12B -> 1, 12AA -> 26.
 *  Non-letter suffixes ("12-3") return -1 and don't block the next letter. */
function suffixIndex(number: string, sceneNumber: string): number {
  if (!number.startsWith(sceneNumber)) return -1;
  const suffix = number.slice(sceneNumber.length);
  if (!/^[A-Z]+$/.test(suffix)) return -1;
  let idx = 0;
  for (const ch of suffix) idx = idx * 26 + (ch.charCodeAt(0) - 64);
  return idx - 1;
}
const letterSuffix = (i: number): string => {
  let s = '', n = i + 1;
  while (n > 0) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); }
  return s;
};

/**
 * Turn a gap's suggestion into a real Shot with the next production number
 * for the scene (existing 12A/12B -> 12C). `scene` may be a SceneCoverage
 * (its shots are used) or a SceneSlice plus explicit existingShots.
 * Deterministic id: accepting, re-analyzing, accepting again is the loop.
 */
export function suggestedShotToShot(
  gap: CoverageGap, scene: SceneCoverage | SceneSlice,
  existingShots?: Shot[],
): Shot {
  const sceneNumber = 'sceneNumber' in scene ? scene.sceneNumber : scene.number;
  const existing = existingShots ??
    ('shots' in scene ? scene.shots : []);
  const next = existing
    .filter(s => s.sceneId === gap.sceneId)
    .reduce((max, s) => Math.max(max, suffixIndex(s.number, sceneNumber)), -1) + 1;
  const slug = normalizeName(gap.subject ?? gap.kind)
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const baseId = `shot-${gap.sceneId}-suggested-${gap.kind}-${slug}`;
  const taken = new Set(existing.map(s => s.id));
  let id = baseId, dup = 2;
  while (taken.has(id)) id = `${baseId}-${dup++}`;
  return {
    id,
    sceneId: gap.sceneId,
    number: `${sceneNumber}${letterSuffix(next)}`,
    description: gap.suggestion.description,
    size: gap.suggestion.size,
    movement: gap.suggestion.movement,
  };
}

// --- Markdown -----------------------------------------------------------------

export function renderCoverageMarkdown(report: CoverageReport): string {
  const out: string[] = [
    `# Coverage report`,
    ``,
    `Film score: **${report.filmScore}/100** · ${report.totalGaps} gap(s) ` +
      `(${report.gapsBySeverity.high} high, ${report.gapsBySeverity.medium} medium, ` +
      `${report.gapsBySeverity.low} low)`,
    ``,
  ];
  for (const s of report.scenes) {
    out.push(`## Scene ${s.sceneNumber} — ${s.slugline} (${s.score}/100)`, ``);
    if (s.omitted) { out.push(`_Omitted scene — not scored._`, ``); continue; }
    if (s.empty) { out.push(`_Empty scene (heading only) — nothing to cover._`, ``); continue; }
    out.push(
      `- Speakers: ${s.speakingCharacters.join(', ') || '—'} · ` +
      `action beats: ${s.actionBeats} · props: ${s.props.join(', ') || '—'} · ` +
      `shots planned: ${s.shots.length}${s.isNewLocation ? ' · new location' : ''}`);
    if (!s.gaps.length) out.push(`- ✓ Fully covered.`);
    for (const g of s.gaps)
      out.push(`- **[${g.severity}] ${g.kind}** — ${g.message}`,
        `  - Suggested: ${g.suggestion.size} ${g.suggestion.movement} — ${g.suggestion.description}`);
    out.push(``);
  }
  return out.join('\n');
}
