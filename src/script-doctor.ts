// Director-POV script analysis ("script doctor").
//
// HONEST LABEL: this is a LOCAL, RULE-BASED heuristic engine. There is no
// external LLM, no network call, and no semantic understanding of the story.
// Every finding is a pattern/threshold match over the text, shipped with the
// quoted evidence that triggered it and a concrete suggestion. Heuristics
// false-positive (a deliberate static scene, an intentional on-the-nose line)
// and false-negative (subtext a regex cannot see). The writer decides; this
// module only points at places worth a second look from the director's chair:
// can the camera see it, does the scene turn, does the protagonist act?
//
// Pure + deterministic: same nodes + options in -> same report out
// (deterministic finding ids, stable sort, no clock, no I/O). Zero deps.
// Patterns cover English and Romanian (diacritic-folded matching, so
// "mi-e frică" and "mi-e frica" both match; evidence quotes the original).
import type { ScriptNode } from './types.ts';
import { scenesOf, type SceneSlice } from './breakdown.ts';
import {
  actionText, characterArc, dialogueLines, dialogueStats, normalizeName,
  sceneLengthStats, stripMarkup, words,
} from './analytics.ts';
import { TEMPLATES, type TemplateId } from './templates.ts';

export const DOCTOR_METHOD_NOTE =
  'Local rule-based heuristics — no external LLM. Each finding quotes its ' +
  'evidence; patterns can false-positive on deliberate choices. Writer decides.';

export type DoctorSeverity = 'high' | 'medium' | 'low';
export type DoctorCategory =
  | 'scene-function' | 'exposition' | 'show-dont-tell' | 'on-the-nose'
  | 'disappearance' | 'scene-length' | 'location-monotony' | 'structure'
  | 'protagonist-agency' | 'slugline';

export interface Finding {
  /** Deterministic: category:scene:subkind:occurrence (same input -> same id). */
  id: string;
  category: DoctorCategory;
  severity: DoctorSeverity;
  sceneId?: string;
  sceneNumber?: string;
  title: string;
  /** Quoted line/slugline that triggered the finding, truncated. */
  evidence: string;
  /** Concrete, shootable next step — not "make it better". */
  suggestion: string;
}

export interface DoctorThresholds {
  /** Dialogue words >= ratio x action words in a scene = exposition-heavy. */
  expositionRatio: number;
  /** Minimum dialogue words before the ratio check fires (short scenes exempt). */
  expositionMinDialogueWords: number;
  /** Dialogue line at/above this many words + exposition marker = info dump. */
  infoDumpWords: number;
  /** Dialogue line strictly above this many words = on-the-nose (long). */
  longLineWords: number;
  /** Absence gap (scenes) that flags a disappearance. Default effective
   *  value is min(8, ceil(25% of scenes)) — see analyzeScript; setting this
   *  overrides that computation entirely. */
  absenceScenes?: number;
  /** Scene eighths > multiple x median eighths = length outlier. */
  sceneLengthMultiple: number;
  /** Consecutive tiny scenes (<=1 content line) that form a flagged cluster. */
  tinyCluster: number;
  /** Consecutive scenes in the same location that flag monotony. */
  locationRun: number;
  /** Consecutive INT. scenes that flag visual monotony. */
  intOnlyRun: number;
  /** Minimum scenes before missing act-break section headings are flagged. */
  structureMinScenes: number;
  /** Protagonist share of dialogue in their own scenes below this % flags. */
  protagonistOwnSceneMinSharePct: number;
  /** Protagonist share of ALL dialogue below this % flags (low severity). */
  protagonistMinSharePct: number;
}

export const DEFAULT_THRESHOLDS: Required<Omit<DoctorThresholds, 'absenceScenes'>> = {
  expositionRatio: 3,
  expositionMinDialogueWords: 30,
  infoDumpWords: 20,
  longLineWords: 35,
  sceneLengthMultiple: 2,
  tinyCluster: 3,
  locationRun: 4,
  intOnlyRun: 8,
  structureMinScenes: 12,
  protagonistOwnSceneMinSharePct: 25,
  protagonistMinSharePct: 15,
};

export interface ProtagonistStats {
  name: string;
  dialogueWords: number;
  dialogueSharePct: number;
  lines: number;
  questionLines: number;
  statementLines: number;
  scenesPresent: number;
  sceneCount: number;
  /** Protagonist words / all dialogue words in scenes where they speak. */
  shareInOwnScenesPct: number;
  actionBlocksNaming: number;
  activeVerbBlocks: number;
  passiveMarkerBlocks: number;
  /** activeVerbBlocks / actionBlocksNaming (0 when never named in action). */
  activeVerbDensity: number;
}

export interface DoctorReport {
  methodNote: string;
  findings: Finding[];
  summary: {
    total: number;
    bySeverity: Record<DoctorSeverity, number>;
    byCategory: Record<DoctorCategory, number>;
  };
  protagonist?: ProtagonistStats;
  stats: {
    sceneCount: number;
    dialogueLines: number;
    dialogueWords: number;
    actionWords: number;
    characterCount: number;
    medianSceneEighths: number;
    templateId?: TemplateId;
  };
}

export interface DoctorOptions {
  templateId?: TemplateId;
  /** Cue name; default = speaker with the most dialogue words. */
  protagonist?: string;
  thresholds?: Partial<DoctorThresholds>;
}

// --- Pattern tables (matched on diacritic-folded, lowercased text) ----------

/** Lowercase + strip diacritics + normalise apostrophes, for EN/RO matching. */
const fold = (text: string): string => stripMarkup(text)
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[’‘]/g, "'").toLowerCase();

const TURN_MARKERS: RegExp[] = [
  /\?/, // a question is pressure, however small
  /\b(no|not|never|don't|doesn't|can't|won't|isn't|aren't|nu|niciodata|nici|n-am)\b/,
  /\b(decide|decided|choose|chose|choice|promise|refuse|refused|agree|agreed|decid|aleg|ales|hotarasc|promit|refuz)\b/,
  /\b(enter|enters|entered|arrive|arrives|arrived|leave|leaves|left|exit|exits|return|returns|intra|intru|soseste|pleaca|plec|iese|revine)\b/,
  /\b(realize|realise|discover|discovered|truth|secret|reveal|reveals|lied|aflu|descopar|adevarul|secretul|mintit)\b/,
  /\b(stop|enough|shut up|fight|grab|grabs|push|pushes|slap|opreste|ajunge|taci|lupta)\b/,
];

const EXPOSITION_MARKERS: RegExp[] = [
  /\bas you know\b/, /\bremember when\b/, /\byou know that\b/,
  /\byears ago\b/, /\bever since\b/, /\bthe reason (is|was)\b/,
  /\blet me explain\b/, /\bwhat you don't know\b/,
  /\bstii ca\b/, /\btii ca\b/, /\biti amintesti\b/, /\bdupa cum stii\b/,
  /\bacum (multi )?ani\b/, /\bde cand\b/, /\bmotivul este\b/,
  /\blasa-ma sa-ti explic\b/, /\btrebuie sa stii\b/,
];

const SHOW_DONT_TELL: RegExp[] = [
  /\bi (am|'m) (so |really |very )?(angry|afraid|scared|in love|sad|happy|furious|terrified|ashamed|jealous|lonely|nervous)\b/,
  /\bi feel (so |really )?(angry|afraid|scared|sad|happy|ashamed|alone|lost)\b/,
  /\bi love you\b/,
  /\bsunt (furios|furioasa|trist|trista|fericit|fericita|indragostit|indragostita|speriat|speriata|singur|singura)\b/,
  /\bmi-e (frica|rusine|dor)\b/,
  /\bte iubesc\b/,
  /\bma simt (trist|trista|singur|singura|pierdut|pierduta)\b/,
];

const ON_THE_NOSE: RegExp[] = [
  /\bi hate you because\b/, /\bthe truth is,? i\b/,
  /\bi('ve| have) always (loved|hated|wanted|feared)\b/,
  /\byou never (loved|wanted|understood) me\b/,
  /\bbecause i (love|hate|fear|need) you\b/,
  /\bwhat i really want is\b/,
  /\badevarul este ca (eu|te|nu)\b/, /\bte urasc pentru ca\b/,
  /\bintotdeauna te-am (iubit|urat)\b/,
  /\bce vreau cu adevarat este\b/, /\bpentru ca te (iubesc|urasc)\b/,
];

const ACTIVE_VERBS = new RegExp(
  '\\b(grab|grabs|run|runs|open|opens|slam|slams|take|takes|give|gives|build|builds|' +
  'break|breaks|chase|chases|hide|hides|steal|steals|fight|fights|kiss|kisses|call|calls|' +
  'drive|drives|write|writes|sign|signs|choose|chooses|decide|decides|push|pushes|' +
  'pull|pulls|throw|throws|catch|catches|climb|climbs|jump|jumps|apuca|fuge|deschide|' +
  'construieste|rupe|ascunde|fura|lupta|suna|scrie|semneaza|alege|decide|impinge|' +
  'arunca|prinde|sare|loveste|impusca)\\b');
const PASSIVE_MARKERS = new RegExp(
  '\\b(waits|waiting|watches|watching|listens|listening|shrugs|nods|sits|sitting|' +
  'stands|standing|stares|is told|is given|is handed|asteapta|priveste|asculta|' +
  'ridica din umeri|da din cap|se uita)\\b');

// --- Helpers ------------------------------------------------------------------

const truncate = (text: string, max = 160): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const SEVERITY_RANK: Record<DoctorSeverity, number> = { high: 0, medium: 1, low: 2 };
const CATEGORIES: DoctorCategory[] = [
  'scene-function', 'exposition', 'show-dont-tell', 'on-the-nose',
  'disappearance', 'scene-length', 'location-monotony', 'structure',
  'protagonist-agency', 'slugline',
];

interface Draft { finding: Finding; sceneIndex: number; }

/**
 * Analyse a script from the director's chair. See the file header for the
 * honest limits: local heuristics with quoted evidence, writer decides.
 */
export function analyzeScript(
  nodes: ScriptNode[], opts: DoctorOptions = {},
): DoctorReport {
  const th = { ...DEFAULT_THRESHOLDS, ...opts.thresholds };
  // Omitted scenes are out of the film: no findings or stats.
  const scenes = scenesOf(nodes).filter(s => !s.omitted);
  const lines = dialogueLines(nodes);
  const actions = actionText(nodes);
  const dStats = dialogueStats(nodes, { longLineWords: th.longLineWords });
  const lengths = sceneLengthStats(nodes);
  const template = opts.templateId ? TEMPLATES[opts.templateId] : undefined;

  const drafts: Draft[] = [];
  const idCounters = new Map<string, number>();
  const add = (
    category: DoctorCategory, severity: DoctorSeverity, subkind: string,
    sceneIndex: number, title: string, evidence: string, suggestion: string,
  ) => {
    const scene = scenes[sceneIndex];
    const base = `${category}:${scene?.number ?? 'global'}:${subkind}`;
    const n = (idCounters.get(base) ?? 0) + 1;
    idCounters.set(base, n);
    drafts.push({
      sceneIndex,
      finding: {
        id: `${base}:${n}`, category, severity,
        ...(scene ? { sceneId: scene.sceneId, sceneNumber: scene.number } : {}),
        title, evidence: truncate(evidence), suggestion,
      },
    });
  };
  // Occurrence-aware buckets: duplicate heading ids must not merge scenes,
  // and content before the first heading belongs to no scene (index -1),
  // never silently to scene 1. Lines/actions are in document order.
  const bucketByScene = <T extends { sceneId: string }>(items: T[]): T[][] => {
    const buckets: T[][] = scenes.map(() => []);
    let cur = -1;
    for (const item of items) {
      if (!item.sceneId) continue;
      let at = -1;
      for (let i = Math.max(0, cur); i < scenes.length; i++)
        if (scenes[i].sceneId === item.sceneId) { at = i; break; }
      if (at < 0) continue;
      cur = at;
      buckets[at].push(item);
    }
    return buckets;
  };
  const lineSceneIndex = new Map<object, number>();
  const linesByScene = bucketByScene(lines);
  linesByScene.forEach((bucket, i) => bucket.forEach(l => lineSceneIndex.set(l, i)));
  const actionsByScene = bucketByScene(actions);
  const sceneIndexOfLine = (line: object) => lineSceneIndex.get(line) ?? -1;
  const sceneIndexById = new Map(scenes.map((s, i) => [s.sceneId, i]));
  const sceneIndexOf = (sceneId: string) =>
    sceneIndexById.get(sceneId) ?? -1;
  const sceneText = (i: number) => fold([
    ...actionsByScene[i].map(a => a.text),
    ...linesByScene[i].map(l => l.text),
  ].join(' '));

  if (scenes.length === 0) {
    add('structure', 'high', 'no-scenes', -1, 'No scenes found',
      '(no scene headings in the script)',
      'Add sluglines (INT./EXT. LOCATION - DAY) so scenes can be shot, scheduled and analysed.');
  }

  // 1. Scene function: no turn/conflict marker AND same speaking cast as the
  //    previous scene -> nothing visibly changes. First scene exempt (the
  //    opening-image check covers it; there is no "previous" to compare).
  for (let i = 1; i < scenes.length; i++) {
    const cast = [...scenes[i].characters].sort().join('|');
    const prevCast = [...scenes[i - 1].characters].sort().join('|');
    if (cast !== prevCast) continue;
    const text = sceneText(i);
    if (!text.trim() || TURN_MARKERS.some(re => re.test(text))) continue;
    const firstLine = linesByScene[i][0]?.text ?? actionsByScene[i][0]?.text ?? scenes[i].slugline;
    add('scene-function', 'medium', 'no-turn', i,
      `Scene ${scenes[i].number} may not turn`,
      firstLine,
      'Give the scene a turn the camera can register: a decision, a refusal, an arrival/departure, or new information that changes what a character does next — or cut/merge it.');
  }

  // 2. Expository dialogue: ratio per scene + info-dump lines.
  scenes.forEach((scene, i) => {
    const dWords = linesByScene[i].reduce((a, l) => a + words(l.text).length, 0);
    const aWords = actionsByScene[i].reduce((a, b) => a + words(b.text).length, 0);
    if (dWords >= th.expositionMinDialogueWords &&
        dWords >= th.expositionRatio * Math.max(aWords, 1)) {
      const ratio = aWords ? round2(dWords / aWords) : dWords;
      add('exposition', ratio >= th.expositionRatio * 2 ? 'high' : 'medium',
        'dialogue-heavy', i,
        `Scene ${scene.number} is dialogue-heavy (${dWords} dialogue vs ${aWords} action words)`,
        linesByScene[i][0]?.text ?? scene.slugline,
        'Move information into behaviour, props or a visual reveal; let characters do something while they talk, or split the scene around an action beat.');
    }
  });
  for (const line of lines) {
    const wc = words(line.text).length;
    if (wc >= th.infoDumpWords && EXPOSITION_MARKERS.some(re => re.test(fold(line.text)))) {
      add('exposition', wc > th.longLineWords ? 'high' : 'medium', 'info-dump',
        sceneIndexOfLine(line),
        `${line.speaker} delivers an info dump (${wc} words)`,
        line.text,
        'Characters rarely explain what both already know. Cut to the one new fact, show the rest (photo, scar, empty chair), or let the other character force it out.');
    }
  }

  // 3. Show-don't-tell + 4. On-the-nose (incl. very long lines).
  for (const line of lines) {
    const folded = fold(line.text);
    if (SHOW_DONT_TELL.some(re => re.test(folded))) {
      add('show-dont-tell', 'medium', 'stated-emotion', sceneIndexOfLine(line),
        `${line.speaker} states an emotion the camera could show`,
        line.text,
        'Externalise it: a gesture, a prop handled wrong, distance closed/opened, a look held a beat too long. If the line stays, it should cost the character something to say.');
    }
    const wc = words(line.text).length;
    const nosePattern = ON_THE_NOSE.some(re => re.test(folded));
    if (nosePattern || wc > th.longLineWords) {
      add('on-the-nose', nosePattern && wc > th.longLineWords ? 'high' : 'medium',
        nosePattern ? 'named-subtext' : 'long-line', sceneIndexOf(line.sceneId),
        nosePattern
          ? `${line.speaker} names the subtext directly`
          : `${line.speaker} speaks ${wc} words without interruption`,
        line.text,
        nosePattern
          ? 'Let the audience infer it: talk about the object/errand, not the feeling; keep the true sentence for the one moment it breaks through.'
          : 'Break it with an interruption, a reaction shot, or business with a prop — or cut to the sentence the scene actually turns on.');
    }
  }

  // Protagonist resolution (needed by 5 + 9).
  const protagonistName = opts.protagonist
    ? (dStats.perCharacter.find(c =>
        normalizeName(c.speaker) === normalizeName(opts.protagonist!))?.speaker
       ?? opts.protagonist.toUpperCase())
    : dStats.perCharacter[0]?.speaker;

  // 5. Character disappearance: internal speaking gaps. Default threshold is
  //    min(8, ceil(25% of scenes)) so short scripts flag shorter vanishes and
  //    features cap at 8 scenes; opts.thresholds.absenceScenes overrides.
  const absenceThreshold = opts.thresholds?.absenceScenes
    ?? Math.min(8, Math.max(1, Math.ceil(scenes.length * 0.25)));
  const speakers = [...new Set(lines.map(l => l.speaker))];
  const speakerScenes = new Map<string, Set<number>>();
  linesByScene.forEach((bucket, i) => {
    for (const l of bucket) {
      if (!speakerScenes.has(l.speaker)) speakerScenes.set(l.speaker, new Set());
      speakerScenes.get(l.speaker)!.add(i);
    }
  });
  for (const speaker of speakers) {
    const presentSet = speakerScenes.get(speaker) ?? new Set<number>();
    const present = scenes.map((s, i) => presentSet.has(i));
    const idx = present.map((p, i) => p ? i : -1).filter(i => i >= 0);
    if (idx.length < 2) continue;
    let runStart = -1;
    for (let i = idx[0]; i <= idx[idx.length - 1]; i++) {
      if (!present[i] && runStart < 0) runStart = i;
      if ((present[i] || i === idx[idx.length - 1]) && runStart >= 0) {
        const gap = (present[i] ? i : i + 1) - runStart;
        if (gap >= absenceThreshold) {
          const isProtagonist = protagonistName !== undefined &&
            normalizeName(speaker) === normalizeName(protagonistName);
          add('disappearance', isProtagonist ? 'high' : 'medium', 'absence-gap',
            runStart,
            `${speaker} disappears for ${gap} scenes (from scene ${scenes[runStart].number})`,
            scenes[runStart].slugline,
            isProtagonist
              ? 'The audience follows the protagonist; if they vanish, plant a reminder (their objective advancing off-screen, a consequence arriving) or shorten the detour.'
              : 'Either reintroduce them with a changed status, mention them so the return lands, or accept the exit and make the return a turn.');
        }
        runStart = -1;
      }
    }
  }

  // 6. Scene-length outliers + tiny-scene clusters.
  if (lengths.medianEighths > 0) {
    for (const s of lengths.scenes) {
      if (s.eighths > th.sceneLengthMultiple * lengths.medianEighths && s.eighths >= 4) {
        add('scene-length',
          s.eighths > th.sceneLengthMultiple * 1.5 * lengths.medianEighths ? 'high' : 'medium',
          'long-scene', sceneIndexOf(s.sceneId),
          `Scene ${s.number} runs ${s.label} pages vs a ${lengths.medianEighths}/8-page median`,
          s.slugline,
          'Long scenes sag unless they contain their own turns. Split at the reversal, move a beat to another location, or cut the throat-clearing first half-page.');
      }
    }
  }
  const contentCounts = scenes.map(s =>
    s.nodes.filter(n => n.kind !== 'sceneHeading' && n.kind !== 'section' &&
      stripMarkup(n.text).trim()).length);
  for (let i = 0; i < scenes.length;) {
    if (contentCounts[i] > 1) { i++; continue; }
    let j = i;
    while (j < scenes.length && contentCounts[j] <= 1) j++;
    if (j - i >= th.tinyCluster) {
      add('scene-length', 'low', 'tiny-cluster', i,
        `${j - i} tiny scenes in a row (from scene ${scenes[i].number})`,
        scenes[i].slugline,
        'A run of one-line scenes reads as montage or fragmentation. If that is not the intent, merge beats or give one scene room to breathe.');
    }
    i = j;
  }

  // 7. Location monotony + INT-only stretches (one finding per run).
  const runs = (key: (s: SceneSlice) => string | null) => {
    const out: { start: number; length: number; key: string }[] = [];
    for (let i = 0; i < scenes.length;) {
      const k = key(scenes[i]);
      if (k === null) { i++; continue; }
      let j = i + 1;
      while (j < scenes.length && key(scenes[j]) === k) j++;
      out.push({ start: i, length: j - i, key: k });
      i = j;
    }
    return out;
  };
  for (const run of runs(s => s.location ? normalizeName(s.location) : null)) {
    if (run.length >= th.locationRun) {
      add('location-monotony', run.length >= th.locationRun * 2 ? 'high' : 'medium',
        'same-location', run.start,
        `${run.length} consecutive scenes in ${scenes[run.start].location}`,
        scenes[run.start].slugline,
        'Same walls, same light: vary the visual grammar (time of day, a corner never used, one scene moved outside) or consolidate so the return to this place means something.');
    }
  }
  for (const run of runs(s => s.intExt === 'INT' ? 'INT' : null)) {
    if (run.length >= th.intOnlyRun) {
      add('location-monotony', 'low', 'int-only', run.start,
        `${run.length} consecutive interior scenes (from scene ${scenes[run.start].number})`,
        scenes[run.start].slugline,
        'A long INT-only stretch can feel airless on screen. Consider one exterior beat, a window/threshold scene, or a deliberate reason the film never goes outside.');
    }
  }

  // 8. Act structure: section headings near 25% / 75% of the scene count
  //    (template beats, when supplied, name the nearest checkpoint beat),
  //    plus opening / closing image checks.
  if (scenes.length >= th.structureMinScenes) {
    const sectionFractions: number[] = [];
    let seen = 0;
    const activeIds = new Set(scenes.map(s => s.sceneId));
    for (const n of nodes) {
      if (n.kind === 'sceneHeading' && activeIds.has(n.id)) seen++;
      else if (n.kind === 'section') sectionFractions.push(seen / scenes.length);
    }
    const midTarget = template
      ? (template.targetPages.min + template.targetPages.max) / 2 : 0;
    for (const fraction of [0.25, 0.75]) {
      if (sectionFractions.some(f => Math.abs(f - fraction) <= 0.12)) continue;
      const atScene = Math.min(scenes.length - 1, Math.floor(fraction * scenes.length));
      const beat = template && midTarget
        ? template.structureBeats.reduce((best, b) => {
            const bf = (b.pageTarget ?? 0) / midTarget;
            const bestF = (best.pageTarget ?? 0) / midTarget;
            return Math.abs(bf - fraction) < Math.abs(bestF - fraction) ? b : best;
          }, template.structureBeats[0])
        : undefined;
      add('structure', 'medium', `act-break-${Math.round(fraction * 100)}`, atScene,
        `No section heading near the ${Math.round(fraction * 100)}% mark` +
          (beat ? ` (${template!.name} checkpoint: ${beat.title})` : ''),
        scenes[atScene].slugline,
        'Mark the act break with a section heading (# ACT II) where the story commits/turns, so structure is visible in the outline — or confirm the turn really lands here.');
    }
  }
  const hasVisual = (i: number) => scenes[i].nodes.some(n =>
    (n.kind === 'action' || n.kind === 'shot' || n.kind === 'centered') &&
    stripMarkup(n.text).trim());
  if (scenes.length && !hasVisual(0)) {
    add('structure', 'medium', 'opening-image', 0,
      'Opening scene has no action/visual element',
      scenes[0].slugline,
      'Open on an image, not a voice: one action line that states the world and tone before anyone speaks.');
  }
  if (scenes.length > 1 && !hasVisual(scenes.length - 1)) {
    add('structure', 'medium', 'closing-image', scenes.length - 1,
      'Closing scene has no action/visual element',
      scenes[scenes.length - 1].slugline,
      'End on a final image that answers the opening one; a last line of dialogue alone rarely holds the cut to black.');
  }

  // 9. Protagonist agency.
  let protagonist: ProtagonistStats | undefined;
  if (protagonistName) {
    const arc = characterArc(nodes, protagonistName);
    const mine = lines.filter(l =>
      normalizeName(l.speaker) === normalizeName(protagonistName));
    const myWords = mine.reduce((a, l) => a + words(l.text).length, 0);
    const ownSceneWords = arc.perScene.reduce((a, p, i) =>
      p.speaking ? a + linesByScene[i].reduce((x, l) => x + words(l.text).length, 0) : a, 0);
    // Numerator must come from the same scene buckets: lines before the
    // first heading belong to no scene and must not inflate the share.
    const myOwnSceneWords = arc.perScene.reduce((a, p, i) =>
      p.speaking ? a + linesByScene[i]
        .filter(l => normalizeName(l.speaker) === normalizeName(protagonistName))
        .reduce((x, l) => x + words(l.text).length, 0) : a, 0);
    const nameTokens = fold(protagonistName).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const naming = actions.filter(a => {
      const toks = fold(a.text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return nameTokens.length > 0 && toks.some((_, i) =>
        nameTokens.every((t, j) => toks[i + j] === t));
    });
    const activeBlocks = naming.filter(a => ACTIVE_VERBS.test(fold(a.text))).length;
    const passiveBlocks = naming.filter(a => PASSIVE_MARKERS.test(fold(a.text))).length;
    const questions = mine.filter(l => l.text.includes('?')).length;
    protagonist = {
      name: protagonistName,
      dialogueWords: myWords,
      dialogueSharePct: dStats.totalWords ? round2(myWords / dStats.totalWords * 100) : 0,
      lines: mine.length,
      questionLines: questions,
      statementLines: mine.length - questions,
      scenesPresent: arc.perScene.filter(p => p.speaking).length,
      sceneCount: scenes.length,
      shareInOwnScenesPct: ownSceneWords ? round2(myOwnSceneWords / ownSceneWords * 100) : 0,
      actionBlocksNaming: naming.length,
      activeVerbBlocks: activeBlocks,
      passiveMarkerBlocks: passiveBlocks,
      activeVerbDensity: naming.length ? round2(activeBlocks / naming.length) : 0,
    };
    const globalIndex = scenes.length; // global findings sort after scene ones
    if (protagonist.scenesPresent >= 3 &&
        protagonist.shareInOwnScenesPct < th.protagonistOwnSceneMinSharePct) {
      add('protagonist-agency', 'medium', 'low-own-scene-share', globalIndex,
        `${protagonistName} holds only ${protagonist.shareInOwnScenesPct}% of dialogue in their own scenes`,
        `${protagonistName}: ${myOwnSceneWords} of ${ownSceneWords} dialogue words in scenes where they speak`,
        'Others explain the film to your protagonist. Give them the deciding line, the refusal, or the action that ends the scene.');
    }
    if (questions >= 5 && questions > protagonist.statementLines) {
      add('protagonist-agency', 'medium', 'mostly-questions', globalIndex,
        `${protagonistName} asks ${questions} questions vs ${protagonist.statementLines} statements`,
        mine.find(l => l.text.includes('?'))?.text ?? protagonistName,
        'A protagonist who mostly asks is being led. Convert some questions into accusations, offers or decisions other characters must react to.');
    }
    if (naming.length >= 3 &&
        (protagonist.activeVerbDensity < 0.34 || passiveBlocks > activeBlocks)) {
      add('protagonist-agency', 'medium', 'passive-in-action', globalIndex,
        `${protagonistName} is passive in action lines (${activeBlocks} active vs ${passiveBlocks} passive of ${naming.length} naming blocks)`,
        naming.find(a => PASSIVE_MARKERS.test(fold(a.text)))?.text ?? naming[0].text,
        'Put verbs in their hands: they grab, hide, sign, run, break — instead of watching, waiting and being told.');
    }
    if (dStats.totalWords > 0 &&
        protagonist.dialogueSharePct < th.protagonistMinSharePct) {
      add('protagonist-agency', 'low', 'low-dialogue-share', globalIndex,
        `${protagonistName} has only ${protagonist.dialogueSharePct}% of all dialogue`,
        `${protagonistName}: ${myWords} of ${dStats.totalWords} dialogue words`,
        'Fine for an ensemble or a silent lead — otherwise check the film is still told through the person you named protagonist.');
    }
  }

  // 10. Slugline hygiene.
  scenes.forEach((scene, i) => {
    if (!scene.intExt) {
      add('slugline', 'medium', 'missing-int-ext', i,
        `Scene ${scene.number} slugline has no INT./EXT.`,
        scene.slugline,
        'Start the slugline with INT., EXT. or INT./EXT. so scheduling, lighting and the breakdown can parse it.');
    } else if (!scene.timeOfDay) {
      add('slugline', 'low', 'missing-time-of-day', i,
        `Scene ${scene.number} slugline has no time of day`,
        scene.slugline,
        'End the slugline with - DAY / - NIGHT (ZI / NOAPTE) so the shooting schedule and lighting plan are unambiguous.');
    }
  });

  // Sort: severity, then scene order, then id (fully deterministic).
  drafts.sort((a, b) =>
    SEVERITY_RANK[a.finding.severity] - SEVERITY_RANK[b.finding.severity] ||
    a.sceneIndex - b.sceneIndex ||
    a.finding.id.localeCompare(b.finding.id));
  const findings = drafts.map(d => d.finding);

  const bySeverity: Record<DoctorSeverity, number> = { high: 0, medium: 0, low: 0 };
  const byCategory = Object.fromEntries(
    CATEGORIES.map(c => [c, 0])) as Record<DoctorCategory, number>;
  for (const f of findings) { bySeverity[f.severity]++; byCategory[f.category]++; }

  return {
    methodNote: DOCTOR_METHOD_NOTE,
    findings,
    summary: { total: findings.length, bySeverity, byCategory },
    ...(protagonist ? { protagonist } : {}),
    stats: {
      sceneCount: scenes.length,
      dialogueLines: dStats.totalLines,
      dialogueWords: dStats.totalWords,
      actionWords: actions.reduce((a, b) => a + words(b.text).length, 0),
      characterCount: speakers.length,
      medianSceneEighths: lengths.medianEighths,
      ...(opts.templateId ? { templateId: opts.templateId } : {}),
    },
  };
}

/** Markdown report. Header carries the honest method label, always. */
export function renderDoctorMarkdown(report: DoctorReport, title?: string): string {
  const out: string[] = [
    `# Script Doctor${title ? ` — ${title}` : ''}`,
    '',
    `> ${report.methodNote}`,
    '',
    `Scenes: ${report.stats.sceneCount} · Dialogue lines: ${report.stats.dialogueLines} · ` +
      `Dialogue words: ${report.stats.dialogueWords} · Action words: ${report.stats.actionWords}` +
      (report.stats.templateId ? ` · Template: ${report.stats.templateId}` : ''),
    '',
    `Findings: ${report.summary.total} ` +
      `(high ${report.summary.bySeverity.high}, medium ${report.summary.bySeverity.medium}, ` +
      `low ${report.summary.bySeverity.low})`,
  ];
  if (report.protagonist) {
    const p = report.protagonist;
    out.push('',
      `Protagonist: **${p.name}** — ${p.dialogueSharePct}% of dialogue, ` +
      `present in ${p.scenesPresent}/${p.sceneCount} scenes, ` +
      `${p.questionLines} questions vs ${p.statementLines} statements, ` +
      `active-verb density ${p.activeVerbDensity} in action lines naming them.`);
  }
  const cats = CATEGORIES.filter(c => report.summary.byCategory[c] > 0);
  if (cats.length) {
    out.push('', '| Category | Findings |', '|---|---:|',
      ...cats.map(c => `| ${c} | ${report.summary.byCategory[c]} |`));
  }
  if (!report.findings.length) {
    out.push('', 'No findings. That means no heuristic fired — not that the script is finished.');
  }
  for (const f of report.findings) {
    out.push('',
      `## [${f.severity.toUpperCase()}] ${f.title}`,
      '',
      `Category: ${f.category}` +
        (f.sceneNumber ? ` · Scene ${f.sceneNumber}` : '') + ` · \`${f.id}\``,
      '',
      `> ${f.evidence}`,
      '',
      `**Suggestion:** ${f.suggestion}`);
  }
  return out.join('\n') + '\n';
}
