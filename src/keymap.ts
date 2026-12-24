// Pure keyboard state machine — exactly Fredy's Enter/Tab/Shift-Tab table.
// The ProseMirror plugin (Phase 1) is a thin adapter over these functions.
import type { ElementKind, ScriptNode } from './types.ts';

export type FlowKind = Exclude<ElementKind, 'dualDialogue' | 'section' | 'synopsis' | 'pageBreak' | 'note' | 'boneyard'>;

export const ON_ENTER: Record<FlowKind, FlowKind> = {
  sceneHeading: 'action',
  action: 'action',
  character: 'dialogue',
  parenthetical: 'dialogue',
  dialogue: 'action',       // configurable -> 'character' (settings)
  transition: 'sceneHeading',
  shot: 'action',
  centered: 'action',
  lyric: 'lyric',
};
export const ON_TAB: Record<FlowKind, FlowKind> = {
  sceneHeading: 'transition',
  action: 'character',
  character: 'parenthetical',
  parenthetical: 'dialogue',
  dialogue: 'parenthetical',
  transition: 'sceneHeading',
  shot: 'character',
  centered: 'action',
  lyric: 'action',
};
export const ON_SHIFT_TAB: Record<FlowKind, FlowKind> = {
  sceneHeading: 'shot',
  action: 'sceneHeading',
  character: 'transition',
  parenthetical: 'character',
  dialogue: 'character',
  transition: 'action',
  shot: 'sceneHeading',
  centered: 'action',
  lyric: 'dialogue',
};

const own = <T>(map: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
export function nextOnEnter(kind: FlowKind, opts?: { dialogueEnterGoesTo?: 'action' | 'character' }): FlowKind {
  if (kind === 'dialogue' && opts?.dialogueEnterGoesTo === 'character') return 'character';
  return own(ON_ENTER, kind) ?? 'action';
}
export const nextOnTab = (k: FlowKind): FlowKind => own(ON_TAB, k) ?? 'action';
export const nextOnShiftTab = (k: FlowKind): FlowKind => own(ON_SHIFT_TAB, k) ?? 'action';

/** Cmd/Ctrl+1..7 and Cmd/Ctrl+D. Returns null for anything else. */
export function shortcutKind(key: string): FlowKind | 'dualDialogue' | null {
  const map: Record<string, FlowKind | 'dualDialogue'> = {
    '1': 'sceneHeading', '2': 'action', '3': 'character', '4': 'parenthetical',
    '5': 'dialogue', '6': 'transition', '7': 'shot', d: 'dualDialogue', D: 'dualDialogue',
  };
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
}

// --- Scene-heading auto-detection -------------------------------------------
// Prefixes: INT / EXT / EST (establishing) / INT/EXT / EXT/INT / I/E, each
// with or without the trailing dot ("INT HOUSE" and "INT. HOUSE" both count;
// Fountain allows EST. too). The lookahead keeps "INTERNAL…"/"ESTABLISHED…"
// action lines from matching.
const SLUGLINE_PREFIX = String.raw`(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)`;
const SLUGLINE_RE = new RegExp(`^${SLUGLINE_PREFIX}(?=[\\s.])`, 'i');
export function isSceneHeadingText(text: string): boolean {
  const t = canonText(text).trim();
  // "INT." alone (still typing) counts, so the block converts as you type.
  return /^(INT\.|EXT\.|EST\.|INT\.\/EXT\.|EXT\.\/INT\.|I\/E\.)$/i.test(t) || SLUGLINE_RE.test(t);
}
export interface SluglineParts { intExt: 'INT' | 'EXT' | 'INT/EXT'; location: string; timeOfDay?: string; }
const TIMES = ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER',
  'ZI', 'NOAPTE', 'ZORI', 'AMURG', 'CONTINUU', 'MAI TÂRZIU', 'MAI TARZIU',
  'PUȚIN MAI TÂRZIU', 'PUTIN MAI TARZIU', 'IMEDIAT DUPĂ', 'IMEDIAT DUPA'];
export function parseSlugline(text: string): SluglineParts | null {
  if (!isSceneHeadingText(text)) return null;
  const m = text.trim().match(
    new RegExp(`^(${SLUGLINE_PREFIX})(?:\\.\\s*|\\s+)(.*)$`, 'i'));
  if (!m || !m[2].trim()) return null;
  const raw = m[1].toUpperCase();
  // EST. (establishing shot) is an exterior for breakdown/scheduling.
  const intExt = raw.includes('/') ? 'INT/EXT' : raw.startsWith('INT') ? 'INT' : 'EXT';
  const rest = m[2].trim();
  const dash = rest.lastIndexOf(' - ');
  if (dash > 0) {
    const tail = rest.slice(dash + 3).trim().toUpperCase();
    if (TIMES.includes(tail)) return { intExt, location: rest.slice(0, dash).trim(), timeOfDay: tail };
  }
  return { intExt, location: rest };
}

/* Canonical text: NFC + Romanian legacy cedilla (Ş/Ţ) folded to
   comma-below (Ș/Ț), so the same name typed two ways is one name.
   foldText additionally strips diacritics for matching. */
export const canonText = (v: string): string => String(v ?? '')
  .normalize('NFC')
  .replace(/\u015E/g, '\u0218').replace(/\u015F/g, '\u0219')
  .replace(/\u0162/g, '\u021A').replace(/\u0163/g, '\u021B');
export const foldText = (v: string): string => canonText(v)
  .normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLowerCase();

// --- Character extensions & Auto-(CONT'D) ------------------------------------
export const EXTENSIONS = ["(V.O.)", "(O.S.)", "(O.C.)", "(CONT'D)", '(PRE-LAP)', '(ON SCREEN)'] as const;
export function splitCharacterName(text: string): { name: string; extension?: string } {
  // Linear equivalent of /^(.*?)\s*(\([^)]*\))\s*$/: the extension is
  // the earliest '(' after the last ')' before the final one, through
  // the closing ')'. The regex backtracks quadratically on a cue like
  // "ANA (((((…" (100k parens took ~11s).
  const t = canonText(text).trim();
  if (t.endsWith(')')) {
    const prevClose = t.lastIndexOf(')', t.length - 2);
    const open = t.indexOf('(', prevClose + 1);
    if (open > 0) {
      const name = t.slice(0, open).trim();
      if (name) return { name: name.toUpperCase(),
        extension: t.slice(open).toUpperCase() };
    }
  }
  return { name: t.toUpperCase() };
}

/** Cue display text with its extension appended exactly once. The model
 *  stores extension both ways in the wild (cue text "ANA (V.O.)" plus
 *  extension "(V.O.)", from Fountain/FDX imports); appending blindly
 *  printed "ANA (V.O.) (V.O.)" in dual dialogue. Case-insensitive. */
export function cueWithExtension(name: string, extension?: string): string {
  const cue = (name ?? '').trim();
  const ext = (extension ?? '').trim();
  if (!ext) return cue;
  if (!cue) return ext;
  if (cue.toUpperCase().endsWith(ext.toUpperCase())) return cue;
  const existing = splitCharacterName(cue).extension;
  if (existing && existing.toUpperCase() === ext.toUpperCase()) return cue;
  return `${cue} ${ext}`;
}

/**
 * True when nodes[index] is a character cue for the same speaker as the
 * previous cue in the same scene, separated only by a short action beat —
 * the industry case for an automatic (CONT'D).
 */
export function shouldAutoContd(nodes: ScriptNode[], index: number, maxActionChars = 280): boolean {
  if (!Number.isFinite(maxActionChars) || maxActionChars < 0) maxActionChars = 280;
  const cur = nodes[index];
  if (!cur || cur.kind !== 'character') return false;
  const { name, extension } = splitCharacterName(cur.text);
  if (extension) return false;                       // author already chose one
  let actionChars = 0, sawAction = false;
  for (let i = index - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.kind === 'sceneHeading') return false;     // new scene: no CONT'D
    if (n.kind === 'action') { sawAction = true; actionChars += n.text.length; continue; }
    if (n.kind === 'character') {
      return sawAction && actionChars <= maxActionChars
        && splitCharacterName(n.text).name === name;
    }
    if (n.kind === 'dialogue' || n.kind === 'parenthetical') continue;
    return false; // transition/shot/etc. breaks the beat
  }
  return false;
}
export function applyAutoContd(nodes: ScriptNode[]): ScriptNode[] {
  return nodes.map((n, i) =>
    shouldAutoContd(nodes, i) && n.kind === 'character'
      ? { ...n, text: `${splitCharacterName(n.text).name} (CONT'D)`, extension: "(CONT'D)" }
      : n);
}

// --- SmartType autocomplete (pure ranking; UI renders the list) --------------
export function characterSuggestions(nodes: ScriptNode[], beforeIndex: number, prefix = ''): string[] {
  const recent: string[] = [], recentSet = new Set<string>();
  const freq = new Map<string, number>();
  let scenesBack = 0;
  for (let i = Math.min(beforeIndex, nodes.length) - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.kind === 'sceneHeading') { scenesBack++; continue; }
    if (n.kind !== 'character') continue;
    const { name } = splitCharacterName(n.text);
    freq.set(name, (freq.get(name) ?? 0) + 1);
    if (scenesBack < 3 && !recentSet.has(name)) {
      recentSet.add(name); recent.push(name);
    }
  }
  const rest = [...freq.keys()].filter(n => !recentSet.has(n))
    .sort((a, b) => (freq.get(b)! - freq.get(a)!) || a.localeCompare(b));
  const foldedPrefix = foldText(prefix);
  return [...recent, ...rest]
    .filter(n => foldText(n).startsWith(foldedPrefix));
}
export function locationSuggestions(nodes: ScriptNode[], prefix = ''): string[] {
  const seen: string[] = [], seenFolded = new Set<string>();
  for (const n of nodes) {
    if (n.kind !== 'sceneHeading') continue;
    const p = parseSlugline(n.text);
    if (!p?.location) continue;
    const loc = canonText(p.location);
    const key = foldText(loc);
    if (!seenFolded.has(key)) { seenFolded.add(key); seen.push(loc); }
  }
  const foldedPrefix = foldText(prefix);
  return seen.filter(l => foldText(l).startsWith(foldedPrefix));
}
export const TIME_OF_DAY_SUGGESTIONS = TIMES;
