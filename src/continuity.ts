// Continuity tracker: prop/wardrobe/makeup/character state across scenes,
// plus the two slugline impossibilities a script supervisor circles in red:
// a character in two places under a CONTINUOUS chain, and a DAY<->NIGHT
// flip inside one. Pure + deterministic: no clock, no I/O.
//
// Model: breakdown tags say a subject is PRESENT in a scene; manual
// ContinuityAnnotations say what STATE it is in ("pistol: loaded, in ANA's
// pocket"). The tracker builds a timeline per subject and warns when the
// state story has a hole in it.
//
// Honest limits (documented, not hidden):
// - State comparison is textual (case/diacritic-insensitive). "wet coat" ->
//   "soaked coat" reads as a change; a note on the annotation is how the
//   supervisor says "yes, intentional" and silences the warning.
// - Reappearance warnings only fire for subjects that carry at least one
//   annotation somewhere: an untracked prop vanishing for a scene is normal
//   filmmaking, a TRACKED one reappearing with no state note is a hole.
// - Presence = speaking (character cues / dual dialogue) + 'cast' tags.
//   A character silently in frame via action text is not detected.
// - Slugline tails are parsed here, not via parseSlugline: its TIMES list
//   lacks PUȚIN MAI TÂRZIU and cannot hold both a day/night word and a
//   CONTINUOUS word ("- NIGHT - CONTINUOUS"), which is exactly the flip
//   case. Location comparison strips all time words from the tail.
import type {
  BreakdownTag, CharacterProfile, ID, LocationProfile, ScriptNode,
} from './types.ts';
import { scenesOf, type SceneSlice } from './breakdown.ts';
import { normalizeName, stripMarkup } from './analytics.ts';
import type { Severity } from './coverage.ts';

export type ContinuitySubjectKind = 'prop' | 'wardrobe' | 'character' | 'makeup';

export interface ContinuityAnnotation {
  id: ID; sceneId: ID;
  subjectKind: ContinuitySubjectKind;
  /** Label matching the breakdown tag / character name, e.g. "pistol",
   *  "ANA — red coat", "ANA". Case/diacritic-insensitive. */
  subject: string;
  /** Free-text state: "loaded, in pocket", "wet", "bleeding from forehead". */
  state: string;
  /** Why the state is what it is. A note explains a change and silences
   *  the unexplained-change warning. */
  note?: string;
}

export interface ContinuityAppearance {
  sceneId: ID; sceneNumber: string; sceneIndex: number;
  source: 'tag' | 'annotation' | 'both';
  state?: string; note?: string;
}
export interface ContinuityTimeline {
  kind: ContinuitySubjectKind;
  subject: string; // display label (first-seen spelling)
  appearances: ContinuityAppearance[]; // scene order
  firstSceneNumber: string; lastSceneNumber: string;
  /** Scenes between first and last appearance where the subject is absent. */
  absentSceneNumbers: string[];
}

export type ContinuityWarningKind =
  | 'reappearance-state'        // tracked subject back after a gap, state unknown/changed
  | 'unexplained-state-change'  // adjacent scenes, state changed, no note
  | 'continuous-location'       // same character, CONTINUOUS chain, two locations
  | 'continuous-time-flip'      // DAY<->NIGHT inside a CONTINUOUS chain
  | 'no-wardrobe-annotation';   // speaking character never wardrobe-annotated

export interface ContinuityWarning {
  kind: ContinuityWarningKind; severity: Severity;
  sceneId: ID; sceneNumber: string;
  subject?: string;
  /** The earlier scene the warning compares against, when there is one. */
  relatedSceneNumber?: string;
  message: string;
}

export interface ContinuityReport {
  timelines: ContinuityTimeline[];
  warnings: ContinuityWarning[];
  totalWarnings: number;
  warningsBySeverity: Record<Severity, number>;
  warningsByKind: Record<ContinuityWarningKind, number>;
}

export interface ContinuityProfiles {
  /** Aliases canonicalize presence/subjects ("ANA MARIA" -> profile "ANA"). */
  characters?: CharacterProfile[];
  locations?: LocationProfile[]; // accepted for API symmetry; not yet used
}

// --- Slugline tail parsing (EN + RO) ------------------------------------------

type ChainKind = 'continuous' | 'moments-later' | null;
type DayNight = 'day' | 'night' | null;
interface SluglineTail {
  /** Location with every time/chain word stripped from the tail. */
  location: string;
  chain: ChainKind;        // this scene continues from the previous one
  dayNight: DayNight;      // explicit DAY/NIGHT/ZI/NOAPTE, if written
}
const CONTINUOUS_WORDS = new Set(['CONTINUOUS', 'CONTINUU']);
const MOMENTS_WORDS = new Set([
  'MOMENTS LATER', 'LATER', 'PUȚIN MAI TÂRZIU', 'PUTIN MAI TARZIU',
  'MAI TÂRZIU', 'MAI TARZIU',
]);
const DAY_WORDS = new Set(['DAY', 'ZI']);
const NIGHT_WORDS = new Set(['NIGHT', 'NOAPTE']);
// Recognised tail words that are neither chain nor day/night (dawn/dusk are
// transitions: they never count as a flip, but they are not location either).
const OTHER_TIME_WORDS = new Set([
  'DAWN', 'DUSK', 'ZORI', 'AMURG', 'MORNING', 'EVENING', 'AFTERNOON',
  'DIMINEAȚĂ', 'DIMINEATA', 'SEARĂ', 'SEARA', 'DUPĂ-AMIAZĂ', 'DUPA-AMIAZA',
  'SAME TIME', 'ACELAȘI TIMP', 'ACELASI TIMP', 'FLASHBACK', 'FLASH FORWARD',
]);

export function parseSluglineTail(scene: SceneSlice): SluglineTail {
  // Drop the INT./EXT. prefix, then classify each " - " segment.
  const body = scene.slugline.replace(
    /^\s*(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s+/i, '');
  let chain: ChainKind = null, dayNight: DayNight = null;
  const locationParts: string[] = [];
  for (const seg of body.split(/\s+-\s+/)) {
    const key = normalizeName(seg);
    if (CONTINUOUS_WORDS.has(key)) chain = 'continuous';
    else if (MOMENTS_WORDS.has(key)) chain ??= 'moments-later';
    else if (DAY_WORDS.has(key)) dayNight = 'day';
    else if (NIGHT_WORDS.has(key)) dayNight = 'night';
    else if (OTHER_TIME_WORDS.has(key)) { /* transition time, not location */ }
    else if (seg.trim()) locationParts.push(seg.trim());
  }
  return { location: locationParts.join(' - ') || (scene.location ?? scene.slugline),
    chain, dayNight };
}

// Travel that explains a continuous location change (EN + RO verbs).
const TRAVEL_RE = new RegExp(
  '\\b(driv\\w*|walk\\w*|run\\w*|arriv\\w*|enter\\w*|travel\\w*|ride\\w*|rid\\w*|' +
  'ajunge|ajung\\w*|intr\\w*|merge|merg\\w*|alearg\\w*|conduc\\w*|drum|pleac\\w*)\\b', 'i');

// --- Tracker ------------------------------------------------------------------

const TAG_KIND: Partial<Record<BreakdownTag['category'], ContinuitySubjectKind>> = {
  props: 'prop', wardrobe: 'wardrobe', makeupHair: 'makeup',
};
const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
const bump = (s: Severity): Severity =>
  s === 'low' ? 'medium' : 'high';

export function trackContinuity(
  nodes: ScriptNode[], tags: BreakdownTag[],
  annotations: ContinuityAnnotation[],
  profiles: ContinuityProfiles = {},
): ContinuityReport {
  const scenes = scenesOf(nodes);
  const sceneIndex = new Map(scenes.map((s, i) => [s.sceneId, i]));
  const tails = scenes.map(parseSluglineTail);

  // Character canonicalization via profile name + aliases.
  const aliasOf = new Map<string, string>();
  for (const p of profiles.characters ?? [])
    for (const name of [p.name, ...(p.aliases ?? [])])
      aliasOf.set(normalizeName(name), p.name);
  const canonChar = (name: string) => aliasOf.get(normalizeName(name)) ?? name;

  // Presence per scene: speaking + cast tags (canonical character names).
  const presence: string[][] = scenes.map(scene => {
    const present: string[] = [];
    const add = (name: string) => {
      const c = canonChar(name);
      if (!present.some(p => normalizeName(p) === normalizeName(c))) present.push(c);
    };
    scene.characters.forEach(add);
    for (const t of tags)
      if (t.sceneId === scene.sceneId && t.category === 'cast') add(t.label);
    return present;
  });

  // --- Timelines ---------------------------------------------------------------
  interface SubjectAcc {
    kind: ContinuitySubjectKind; subject: string;
    byScene: Map<number, ContinuityAppearance>;
    annotated: boolean;
  }
  const subjects = new Map<string, SubjectAcc>();
  const acc = (kind: ContinuitySubjectKind, subject: string): SubjectAcc => {
    const key = `${kind}|${normalizeName(subject)}`;
    let a = subjects.get(key);
    if (!a) { a = { kind, subject, byScene: new Map(), annotated: false };
      subjects.set(key, a); }
    return a;
  };
  for (const t of tags) {
    const kind = TAG_KIND[t.category];
    const idx = sceneIndex.get(t.sceneId);
    if (!kind || idx === undefined) continue;
    const a = acc(kind, t.label);
    if (!a.byScene.has(idx)) a.byScene.set(idx, {
      sceneId: t.sceneId, sceneNumber: scenes[idx].number, sceneIndex: idx,
      source: 'tag' });
  }
  for (const ann of annotations) {
    const idx = sceneIndex.get(ann.sceneId);
    if (idx === undefined) continue;
    const subject = ann.subjectKind === 'character'
      ? canonChar(ann.subject) : ann.subject;
    const a = acc(ann.subjectKind, subject);
    a.annotated = true;
    const prev = a.byScene.get(idx);
    a.byScene.set(idx, {
      sceneId: ann.sceneId, sceneNumber: scenes[idx].number, sceneIndex: idx,
      source: prev ? 'both' : 'annotation',
      state: ann.state, note: ann.note });
  }

  const timelines: ContinuityTimeline[] = [...subjects.values()]
    .map(a => {
      const appearances = [...a.byScene.values()]
        .sort((x, y) => x.sceneIndex - y.sceneIndex);
      const first = appearances[0].sceneIndex, last = appearances[appearances.length - 1].sceneIndex;
      const absent: string[] = [];
      for (let i = first; i <= last; i++)
        if (!a.byScene.has(i)) absent.push(scenes[i].number);
      return {
        kind: a.kind, subject: a.subject, appearances,
        firstSceneNumber: appearances[0].sceneNumber,
        lastSceneNumber: appearances[appearances.length - 1].sceneNumber,
        absentSceneNumbers: absent,
      };
    })
    .sort((x, y) => x.appearances[0].sceneIndex - y.appearances[0].sceneIndex ||
      x.kind.localeCompare(y.kind) || x.subject.localeCompare(y.subject));

  // --- Warnings ------------------------------------------------------------------
  const warnings: ContinuityWarning[] = [];
  const warn = (w: ContinuityWarning) => warnings.push(w);

  for (const a of subjects.values()) {
    const apps = [...a.byScene.values()].sort((x, y) => x.sceneIndex - y.sceneIndex);
    for (let i = 1; i < apps.length; i++) {
      const prev = apps[i - 1], cur = apps[i];
      const gap = cur.sceneIndex - prev.sceneIndex - 1; // absent scenes between
      const prevState = prev.state ? normalizeName(prev.state) : null;
      const curState = cur.state ? normalizeName(cur.state) : null;
      const stateChanged = !!(prevState && curState && prevState !== curState);
      if (gap >= 1) {
        // Reappearance: only for tracked (annotated) subjects, and only when
        // the state story is missing or changed without an explaining note.
        if (!a.annotated || cur.note) continue;
        if (curState && prevState && !stateChanged) continue; // same state: fine
        if (curState && !prevState) continue; // first state ever recorded: fine
        let severity: Severity = gap >= 4 ? 'high' : gap >= 2 ? 'medium' : 'low';
        if (stateChanged) severity = bump(severity);
        warn({
          kind: 'reappearance-state', severity,
          sceneId: cur.sceneId, sceneNumber: cur.sceneNumber,
          subject: a.subject, relatedSceneNumber: prev.sceneNumber,
          message: stateChanged
            ? `${a.subject} (${a.kind}) reappears in scene ${cur.sceneNumber} after ${gap} absent scene(s) with state "${cur.state}", was "${prev.state}" in scene ${prev.sceneNumber}, and no note explains the change.`
            : `${a.subject} (${a.kind}) reappears in scene ${cur.sceneNumber} after ${gap} absent scene(s) with no state annotation${prev.state ? ` (last known: "${prev.state}" in scene ${prev.sceneNumber})` : ''}.`,
        });
      } else if (stateChanged && !cur.note) {
        // Adjacent scenes: state flipped with no explanation. Inside a
        // CONTINUOUS chain there was no time for it to change: high.
        const chained = tails[cur.sceneIndex].chain === 'continuous';
        warn({
          kind: 'unexplained-state-change', severity: chained ? 'high' : 'medium',
          sceneId: cur.sceneId, sceneNumber: cur.sceneNumber,
          subject: a.subject, relatedSceneNumber: prev.sceneNumber,
          message: `${a.subject} (${a.kind}) state changes "${prev.state}" (scene ${prev.sceneNumber}) -> "${cur.state}" (scene ${cur.sceneNumber}) with no note explaining it${chained ? ' — and the scenes are CONTINUOUS' : ''}.`,
        });
      }
    }
  }

  // Continuous-chain impossibilities, scene pair by scene pair.
  let effectiveDayNight: DayNight = null;
  for (let i = 0; i < scenes.length; i++) {
    const tail = tails[i];
    if (i > 0 && tail.chain) {
      const prev = scenes[i - 1], cur = scenes[i];
      const prevLoc = normalizeName(tails[i - 1].location);
      const curLoc = normalizeName(tail.location);
      if (prevLoc !== curLoc) {
        const actionText = cur.nodes.filter(n => n.kind === 'action')
          .map(n => stripMarkup(n.text)).join(' ');
        for (const name of presence[i]) {
          if (!presence[i - 1].some(p => normalizeName(p) === normalizeName(name)))
            continue;
          const travelNoted = TRAVEL_RE.test(actionText) ||
            annotations.some(ann => ann.sceneId === cur.sceneId &&
              normalizeName(ann.subject).startsWith(normalizeName(name)) &&
              ann.note && TRAVEL_RE.test(ann.note));
          if (travelNoted) continue;
          warn({
            kind: 'continuous-location',
            severity: tail.chain === 'continuous' ? 'high' : 'medium',
            sceneId: cur.sceneId, sceneNumber: cur.number, subject: name,
            relatedSceneNumber: prev.number,
            message: `${name} is in ${tails[i - 1].location} (scene ${prev.number}) and ${tail.location} (scene ${cur.number}) under a ${tail.chain === 'continuous' ? 'CONTINUOUS' : 'MOMENTS LATER'} slugline, with no travel noted.`,
          });
        }
      }
      if (tail.dayNight && effectiveDayNight && tail.dayNight !== effectiveDayNight)
        warn({
          kind: 'continuous-time-flip',
          severity: tail.chain === 'continuous' ? 'high' : 'medium',
          sceneId: scenes[i].sceneId, sceneNumber: scenes[i].number,
          relatedSceneNumber: scenes[i - 1].number,
          message: `Scene ${scenes[i].number} is ${tail.dayNight.toUpperCase()} but continues ${tail.chain === 'continuous' ? 'CONTINUOUS' : 'MOMENTS LATER'} from a ${effectiveDayNight.toUpperCase()} scene (${scenes[i - 1].number}) — day/night cannot flip inside the chain.`,
        });
    }
    // Effective day/night: explicit wins; a chain scene inherits; a fresh
    // scene with no explicit time resets to unknown (no flip can be proven).
    if (tail.dayNight) effectiveDayNight = tail.dayNight;
    else if (!tail.chain) effectiveDayNight = null;
  }

  // Speaking characters with no wardrobe annotation ever — only once the
  // supervisor is annotating at all, otherwise it is pure noise.
  if (annotations.length) {
    const wardrobeSubjects = annotations
      .filter(a => a.subjectKind === 'wardrobe')
      .map(a => normalizeName(a.subject));
    const firstSpeaking = new Map<string, number>();
    scenes.forEach((scene, i) => {
      for (const name of scene.characters) {
        const c = canonChar(name);
        if (!firstSpeaking.has(normalizeName(c))) firstSpeaking.set(normalizeName(c), i);
      }
    });
    for (const [key, idx] of firstSpeaking) {
      const covered = wardrobeSubjects.some(s =>
        s === key || s.startsWith(key + ' ') || s.startsWith(key + '—') ||
        s.startsWith(key + '-') || s.startsWith(key + '('));
      if (covered) continue;
      const display = presence[idx].find(p => normalizeName(p) === key) ?? key;
      warn({
        kind: 'no-wardrobe-annotation', severity: 'low',
        sceneId: scenes[idx].sceneId, sceneNumber: scenes[idx].number,
        subject: display,
        message: `${display} speaks (first in scene ${scenes[idx].number}) but has no wardrobe annotation anywhere.`,
      });
    }
  }

  warnings.sort((x, y) =>
    (sceneIndex.get(x.sceneId) ?? 0) - (sceneIndex.get(y.sceneId) ?? 0) ||
    SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity] ||
    x.kind.localeCompare(y.kind) ||
    (x.subject ?? '').localeCompare(y.subject ?? ''));

  const warningsBySeverity: Record<Severity, number> = { high: 0, medium: 0, low: 0 };
  const warningsByKind: Record<ContinuityWarningKind, number> = {
    'reappearance-state': 0, 'unexplained-state-change': 0,
    'continuous-location': 0, 'continuous-time-flip': 0,
    'no-wardrobe-annotation': 0,
  };
  for (const w of warnings) { warningsBySeverity[w.severity]++; warningsByKind[w.kind]++; }
  return { timelines, warnings, totalWarnings: warnings.length,
    warningsBySeverity, warningsByKind };
}

// --- Markdown -----------------------------------------------------------------

export function renderContinuityMarkdown(report: ContinuityReport): string {
  const out: string[] = [
    `# Continuity report`, ``,
    `${report.totalWarnings} warning(s) (${report.warningsBySeverity.high} high, ` +
      `${report.warningsBySeverity.medium} medium, ${report.warningsBySeverity.low} low) · ` +
      `${report.timelines.length} tracked subject(s)`, ``,
    `## Warnings`, ``,
  ];
  if (!report.warnings.length) out.push(`✓ No continuity warnings.`, ``);
  for (const w of report.warnings)
    out.push(`- **[${w.severity}] ${w.kind}** (scene ${w.sceneNumber}) — ${w.message}`);
  if (report.warnings.length) out.push(``);
  out.push(`## Timelines`, ``);
  for (const t of report.timelines) {
    out.push(`### ${t.subject} (${t.kind}) — scenes ${t.firstSceneNumber}–${t.lastSceneNumber}`, ``);
    for (const a of t.appearances)
      out.push(`- Scene ${a.sceneNumber}: ${a.state ?? '(present, no state note)'}` +
        `${a.note ? ` — ${a.note}` : ''} [${a.source}]`);
    if (t.absentSceneNumbers.length)
      out.push(`- Absent in scene(s): ${t.absentSceneNumbers.join(', ')}`);
    out.push(``);
  }
  return out.join('\n');
}
