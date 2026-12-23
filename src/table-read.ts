// Table read: turn a script into an ordered queue of spoken cues with a
// distinct synthetic voice per character and an estimated running time.
//
// Pure + deterministic, zero dependencies. The queue is the contract a TTS
// player (Web Speech API `speechSynthesis`, whose utterance pitch/rate are
// 0.5-2 / 0.1-10 — we stay inside 0.5-2 for both) consumes cue by cue:
// speak `text` with `voice`, then wait `pauseAfterSec`.
//
// Timing model (documented, not hidden):
//   estSec = words * 60 / (wpm * voice.rate)
// Dialogue/lyric use wpmDialogue (default 150, conversational delivery),
// everything the narrator reads uses wpmAction (default 160 — action is
// skimmed faster than performed dialogue at a table read). Optional
// micro-pauses (opts.microPauses, OFF by default so the base math stays
// exact): +sentencePauseSec (0.25) per . ! ? … and +clausePauseSec (0.12)
// per , ; : — added after the rate division, i.e. not scaled by rate.
// pauseAfterSec is pauseBeatSec (default 0.3) between cues, pauseSceneSec
// (default 1.0) on the last cue before a new scene, and 0 on the final cue
// (no trailing silence in the total). perCharacterSec sums estSec only —
// pauses belong to nobody.
import type { ScriptNode } from './types.ts';
import { stripMarkup, words, normalizeName } from './analytics.ts';
import { splitCharacterName } from './keymap.ts';

export const NARRATOR = 'NARRATOR';

export interface VoiceAssignment {
  character: string;
  /** Platform voice name (speechSynthesis voiceURI/name); unset = default. */
  voiceName?: string;
  /** 0.5-2, 1 = natural. Clamped on assignment. */
  pitch: number;
  /** 0.5-2, 1 = natural. Clamped on assignment; also divides estSec. */
  rate: number;
  /** 0-1 when set. */
  volume?: number;
}
/** What buildTableRead/assignVoices accept as overrides: a list, or a map
 *  keyed by character name (case/diacritic-insensitive). */
export type VoiceOverrides =
  | readonly Partial<VoiceAssignment>[]
  | Readonly<Record<string, Partial<VoiceAssignment>>>;

export interface AssignVoicesOptions {
  overrides?: VoiceOverrides;
  /** Narrator tweak; defaults pitch 1, rate 1, volume 1. */
  narrator?: Partial<VoiceAssignment>;
  /** Platform voices to cycle through for characters without an override
   *  voiceName. Pitch/rate still differentiate when names repeat. */
  voiceNames?: readonly string[];
}

const clamp = (n: number, lo: number, hi: number): number =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 1;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The narrator reads sluglines, action, transitions and directions. */
export function narratorAssignment(
  override: Partial<VoiceAssignment> = {},
): VoiceAssignment {
  return {
    character: NARRATOR,
    voiceName: override.voiceName,
    pitch: clamp(override.pitch ?? 1, 0.5, 2),
    rate: clamp(override.rate ?? 1, 0.5, 2),
    volume: override.volume === undefined ? 1 : clamp(override.volume, 0, 1),
  };
}

// Curated first picks: perceptibly apart in pitch first, rate second, none
// equal to the narrator's (1, 1). Beyond the palette a fine grid continues
// (see nextCombo), so combos stay distinct for any realistic cast.
const PALETTE: readonly (readonly [number, number])[] = [
  [0.85, 1.0], [1.25, 1.02], [0.65, 0.92], [1.45, 0.95], [1.0, 1.12],
  [0.75, 1.08], [1.35, 1.1], [0.95, 0.88], [1.15, 0.9], [0.55, 1.0],
  [1.65, 1.0], [0.8, 0.85], [1.2, 1.15], [0.7, 1.15], [1.55, 1.08],
  [0.9, 0.95], [1.1, 1.05], [0.6, 1.05], [1.8, 0.92], [1.05, 0.85],
];
const comboKey = (pitch: number, rate: number): string =>
  `${round2(pitch)}|${round2(rate)}`;

/** First unused (pitch, rate): palette order, then a 0.6-1.8 x 0.85-1.15
 *  grid stepped co-prime so neighbours in the queue sound far apart. */
function nextCombo(used: ReadonlySet<string>): [number, number] {
  for (const [p, r] of PALETTE) if (!used.has(comboKey(p, r))) return [p, r];
  for (let i = 0; i < 13 * 7; i++) {
    const pitch = round2(0.6 + ((i * 5) % 13) * 0.1);
    const rate = round2(0.85 + ((i * 3) % 7) * 0.05);
    if (!used.has(comboKey(pitch, rate))) return [pitch, rate];
  }
  // Absurd cast sizes: fine 0.01 grid over the full range (151 x 151).
  for (let i = 0; ; i++) {
    const pitch = round2(0.5 + (i % 151) * 0.01);
    const rate = round2(0.5 + Math.floor(i / 151) * 0.01);
    if (!used.has(comboKey(pitch, rate))) return [pitch, rate];
  }
}

function overrideMap(
  overrides: VoiceOverrides | undefined,
): Map<string, Partial<VoiceAssignment>> {
  const map = new Map<string, Partial<VoiceAssignment>>();
  if (!overrides) return map;
  if (Array.isArray(overrides)) {
    for (const o of overrides)
      if (o.character) map.set(normalizeName(o.character), o);
  } else {
    for (const [name, o] of Object.entries(overrides))
      map.set(normalizeName(o.character ?? name), { character: name, ...o });
  }
  return map;
}

/**
 * Deterministic voice per character: narrator first, then `characters` in
 * input order (duplicates by normalized name collapse, first spelling kept;
 * a literal "NARRATOR" in the list folds into the narrator assignment).
 * Overrides are respected field-by-field: a fully specified pitch+rate is
 * kept exactly even if it collides with another override; a partial
 * override keeps its given fields and takes the rest from the auto pick,
 * nudging rate by 0.03 steps (inside 0.5-2) if that would collide with an
 * already-taken combo. Auto picks never reuse a taken combo.
 */
export function assignVoices(
  characters: readonly string[],
  opts: AssignVoicesOptions = {},
): VoiceAssignment[] {
  const overrides = overrideMap(opts.overrides);
  const narratorOverride = {
    ...overrides.get(normalizeName(NARRATOR)),
    ...opts.narrator,
  };
  const narrator = narratorAssignment(narratorOverride);
  const used = new Set<string>([comboKey(narrator.pitch, narrator.rate)]);
  // Reserve fully-specified override combos up front so auto picks (even for
  // characters listed before the overridden one) never steal them.
  for (const o of overrides.values())
    if (o.pitch !== undefined && o.rate !== undefined)
      used.add(comboKey(clamp(o.pitch, 0.5, 2), clamp(o.rate, 0.5, 2)));

  const seen = new Set<string>([normalizeName(NARRATOR)]);
  const out: VoiceAssignment[] = [narrator];
  let voiceIdx = 0;
  for (const raw of characters) {
    const character = raw.trim();
    if (!character) continue;
    const key = normalizeName(character);
    if (seen.has(key)) continue;
    seen.add(key);
    const o = overrides.get(key) ?? {};
    const [autoPitch, autoRate] = nextCombo(used);
    let pitch = clamp(o.pitch ?? autoPitch, 0.5, 2);
    let rate = clamp(o.rate ?? autoRate, 0.5, 2);
    const fullySpecified = o.pitch !== undefined && o.rate !== undefined;
    if (!fullySpecified) {
      // Partial override landed on a taken combo: walk rate, then pitch.
      for (let step = 0; used.has(comboKey(pitch, rate)) && step < 100; step++) {
        rate = round2(rate + 0.03);
        if (rate > 2) { rate = 0.5; pitch = round2(pitch + 0.05); }
        if (pitch > 2) pitch = 0.5;
      }
    }
    used.add(comboKey(pitch, rate));
    out.push({
      character,
      voiceName: o.voiceName ??
        (opts.voiceNames?.length
          ? opts.voiceNames[voiceIdx++ % opts.voiceNames.length]
          : undefined),
      pitch, rate,
      volume: o.volume === undefined ? undefined : clamp(o.volume, 0, 1),
    });
  }
  return out;
}

// --- Queue building -----------------------------------------------------------

export type ReadingCueKind =
  | 'slugline' | 'action' | 'dialogue' | 'direction'
  | 'transition' | 'lyric' | 'shot' | 'centered';

export interface ReadingCue {
  index: number;
  /** Explicit scene number or sequential "1", "2", …; '' before scene 1. */
  sceneNumber: string;
  /** Character cue name (extensions stripped), or 'NARRATOR'. */
  speaker: string;
  kind: ReadingCueKind;
  /** Plain spoken text: markup and inline [[notes]] stripped. Directions
   *  carry no surrounding parentheses (renderers add them). */
  text: string;
  voice: VoiceAssignment;
  estSec: number;
  pauseAfterSec: number;
}

export interface TableReadOptions {
  wpmDialogue?: number;   // default 150
  wpmAction?: number;     // default 160
  pauseSceneSec?: number; // default 1.0, after the last cue of a scene
  pauseBeatSec?: number;  // default 0.3, between cues
  /** Sluglines read by the narrator; false = scene changes are silent. */
  readSluglines?: boolean; // default true
  /** Parentheticals as narrator 'direction' cues; false = dropped. */
  includeParentheticals?: boolean; // default true
  /** Transitions read by the narrator; false = dropped. */
  readTransitions?: boolean; // default true
  /** Punctuation micro-pauses added to estSec (see header). Default false. */
  microPauses?: boolean;
  sentencePauseSec?: number; // default 0.25, only with microPauses
  clausePauseSec?: number;   // default 0.12, only with microPauses
  /** Passed through to assignVoices for speakers without an assignment. */
  voiceNames?: readonly string[];
}

export interface TableRead {
  queue: ReadingCue[];
  /** Sum of estSec + pauseAfterSec over the queue. */
  totalSec: number;
  /** Speaking seconds per speaker (estSec only), narrator included. */
  perCharacterSec: Record<string, number>;
  /** The assignments actually used, narrator first. */
  assignments: VoiceAssignment[];
}

const DIALOGUE_KINDS: ReadonlySet<ReadingCueKind> = new Set(['dialogue', 'lyric']);

/** Seconds to speak `text` as `kind` with `voice` under `opts` (no pauses
 *  after the cue; micro-pauses included only when enabled). */
export function estimateCueSec(
  text: string,
  kind: ReadingCueKind,
  voice: VoiceAssignment,
  opts: TableReadOptions = {},
): number {
  const wpm = DIALOGUE_KINDS.has(kind)
    ? (opts.wpmDialogue ?? 150) : (opts.wpmAction ?? 160);
  if (!Number.isFinite(wpm) || wpm <= 0)
    throw new RangeError(`wpm must be a finite number > 0, got ${wpm}`);
  const rate = clamp(voice.rate, 0.5, 2);
  let sec = words(text).length * 60 / (wpm * rate);
  if (opts.microPauses) {
    const sentences = (text.match(/[.!?…]+/g) ?? []).length;
    const clauses = (text.match(/[,;:—]/g) ?? []).length;
    const sp = opts.sentencePauseSec, cp = opts.clausePauseSec;
    sec += sentences * (typeof sp === 'number' && Number.isFinite(sp) && sp > 0 ? sp : sp === 0 ? 0 : 0.25)
      + clauses * (typeof cp === 'number' && Number.isFinite(cp) && cp > 0 ? cp : cp === 0 ? 0 : 0.12);
  }
  return sec;
}

/** Speaking characters in first-appearance order (dual dialogue left, then
 *  right). Omitted scenes contribute nobody. */
export function speakingCharacters(nodes: readonly ScriptNode[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let omitted = false;
  const add = (name: string): void => {
    const key = normalizeName(name);
    if (name && !seen.has(key)) { seen.add(key); out.push(name); }
  };
  for (const n of nodes) {
    if (n.kind === 'sceneHeading') omitted = n.omitted === true;
    else if (omitted) continue;
    else if (n.kind === 'character') add(splitCharacterName(n.text).name);
    else if (n.kind === 'dualDialogue') {
      add(splitCharacterName(n.left.character).name);
      add(splitCharacterName(n.right.character).name);
    }
  }
  return out;
}

/**
 * Build the reading queue. Character cues set the current speaker (they are
 * not spoken); dialogue/lyric go to that speaker ('UNKNOWN' when a line has
 * no cue), dual dialogue reads sequentially left then right, parentheticals
 * become narrator direction cues, sluglines/action/transitions/shots/
 * centered text go to the narrator. Notes, boneyard, sections, synopses and
 * page breaks are excluded, as is every cue of an omitted scene. Speakers
 * missing from `assignments` are auto-assigned (distinct combos, first-
 * appearance order); supplied assignments are respected as in assignVoices.
 */
export function buildTableRead(
  nodes: readonly ScriptNode[],
  assignments?: VoiceOverrides,
  opts: TableReadOptions = {},
): TableRead {
  const pauseOr = (v: number | undefined, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : d;
  const pauseBeat = pauseOr(opts.pauseBeatSec, 0.3);
  const pauseScene = pauseOr(opts.pauseSceneSec, 1.0);
  const cast = speakingCharacters(nodes);
  // A dialogue line with no character cue still needs a voice.
  let needsUnknown = false;
  {
    let hasSpeaker = false;
    let inOmitted = false;
    for (const n of nodes) {
      if (n.kind === 'sceneHeading') {
        hasSpeaker = false;
        inOmitted = n.omitted === true;
      } else if (inOmitted) continue;
      else if (n.kind === 'character') hasSpeaker = true;
      else if (n.kind === 'dualDialogue') hasSpeaker = false;
      else if ((n.kind === 'dialogue' || n.kind === 'lyric') && !hasSpeaker)
        needsUnknown = true;
    }
  }
  const resolved = assignVoices(
    needsUnknown ? [...cast, 'UNKNOWN'] : cast,
    { overrides: assignments, voiceNames: opts.voiceNames },
  );
  const byName = new Map(resolved.map(a => [normalizeName(a.character), a]));
  const narrator = resolved[0];
  const voiceFor = (speaker: string): VoiceAssignment =>
    byName.get(normalizeName(speaker)) ?? narrator;

  const queue: ReadingCue[] = [];
  const push = (
    sceneNumber: string, speaker: string, kind: ReadingCueKind, raw: string,
  ): void => {
    const text = stripMarkup(raw);
    if (!text) return;
    const voice = voiceFor(speaker);
    queue.push({
      index: queue.length, sceneNumber, speaker, kind, text,
      voice: { ...voice },
      estSec: estimateCueSec(text, kind, voice, opts),
      pauseAfterSec: pauseBeat,
    });
  };
  const direction = (sceneNumber: string, raw: string): void => {
    if (opts.includeParentheticals === false) return;
    push(sceneNumber, NARRATOR, 'direction',
      raw.trim().replace(/^\(([\s\S]*)\)$/, '$1'));
  };

  let sceneNumber = '';
  let sceneIdx = 0;
  let speaker = '';
  let omitted = false;
  for (const n of nodes) {
    if (n.kind === 'sceneHeading') {
      sceneIdx++;
      sceneNumber = n.sceneNumber ?? String(sceneIdx);
      speaker = '';
      omitted = n.omitted === true;
      if (!omitted && opts.readSluglines !== false)
        push(sceneNumber, NARRATOR, 'slugline', n.text);
      continue;
    }
    if (omitted) continue;
    switch (n.kind) {
      case 'character':
        speaker = splitCharacterName(n.text).name;
        break;
      case 'dialogue':
        push(sceneNumber, speaker || 'UNKNOWN', 'dialogue', n.text);
        break;
      case 'lyric':
        push(sceneNumber, speaker || 'UNKNOWN', 'lyric', n.text);
        break;
      case 'parenthetical':
        direction(sceneNumber, n.text);
        break;
      case 'dualDialogue':
        for (const side of [n.left, n.right]) {
          if (side.parenthetical) direction(sceneNumber, side.parenthetical);
          push(sceneNumber, splitCharacterName(side.character).name,
            'dialogue', side.dialogue);
        }
        speaker = '';
        break;
      case 'action': push(sceneNumber, NARRATOR, 'action', n.text); break;
      case 'transition':
        if (opts.readTransitions !== false)
          push(sceneNumber, NARRATOR, 'transition', n.text);
        break;
      case 'shot': push(sceneNumber, NARRATOR, 'shot', n.text); break;
      case 'centered': push(sceneNumber, NARRATOR, 'centered', n.text); break;
      // note | boneyard | section | synopsis | pageBreak: never read aloud.
      default: break;
    }
  }

  // Scene pause replaces the beat pause on a scene's last cue; the final
  // cue carries no trailing pause.
  queue.forEach((cue, i) => {
    const next = queue[i + 1];
    cue.pauseAfterSec = !next ? 0
      : next.sceneNumber !== cue.sceneNumber ? pauseScene : pauseBeat;
  });
  const perCharacterSec: Record<string, number> = {};
  let totalSec = 0;
  for (const cue of queue) {
    totalSec += cue.estSec + cue.pauseAfterSec;
    const prev = Object.prototype.hasOwnProperty.call(perCharacterSec, cue.speaker)
      ? perCharacterSec[cue.speaker] : 0;
    Object.defineProperty(perCharacterSec, cue.speaker, {
      value: prev + cue.estSec, enumerable: true, writable: true, configurable: true,
    });
  }
  return { queue, totalSec, perCharacterSec, assignments: resolved };
}

// --- Plain-text reading script ------------------------------------------------

/** mm:ss, or h:mm:ss past an hour. Seconds floor (a marker is a start time). */
export function formatTimestamp(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const pad = (n: number): string => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/**
 * Printable cue sheet:
 *   [00:00] [SCENE 1] INT. KITCHEN - DAY
 *   NARRATOR: Ana enters.
 *   ANA: Hello.
 *   (whispering)
 * A [mm:ss] start marker opens every scene (also when sluglines were
 * skipped, as a bare [SCENE n] line). Cues before scene 1 get no header.
 */
export function renderReadingScript(
  queue: readonly ReadingCue[],
  title?: string,
): string {
  const lines: string[] = [];
  const total = queue.reduce((a, c) => a + c.estSec + c.pauseAfterSec, 0);
  if (title?.trim()) lines.push(title.trim().toUpperCase());
  lines.push(`Table read — estimated ${formatTimestamp(total)}, ` +
    `${queue.length} cue${queue.length === 1 ? '' : 's'}`);
  if (!queue.length) lines.push('', '(no cues)');
  let elapsed = 0;
  let currentScene: string | null = null;
  for (const cue of queue) {
    const newScene = cue.sceneNumber !== currentScene;
    if (newScene && cue.sceneNumber) {
      lines.push('');
      lines.push(cue.kind === 'slugline'
        ? `[${formatTimestamp(elapsed)}] [SCENE ${cue.sceneNumber}] ${cue.text}`
        : `[${formatTimestamp(elapsed)}] [SCENE ${cue.sceneNumber}]`);
      currentScene = cue.sceneNumber;
      if (cue.kind === 'slugline') {
        elapsed += cue.estSec + cue.pauseAfterSec;
        continue;
      }
    } else if (newScene) {
      currentScene = cue.sceneNumber;
    }
    lines.push(
      cue.kind === 'direction' ? `(${cue.text})`
      : cue.kind === 'lyric' ? `${cue.speaker} (lyric): ${cue.text}`
      : `${cue.speaker}: ${cue.text}`);
    elapsed += cue.estSec + cue.pauseAfterSec;
  }
  return lines.join('\n') + '\n';
}
