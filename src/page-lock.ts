// P3: page locking + scene-number locking (production draft convention).
//
// Once pages are locked, their labels never change: content inserted between
// locked pages 12 and 13 becomes 12A, 12B, …; a locked page whose content is
// entirely deleted is retained as an OMITTED placeholder so downstream page
// references (call sheets, sides) stay valid. Same rule for scene numbers:
// a scene inserted between 2 and 3 is 2A; a deleted locked scene stays in
// the list as OMITTED with its original number recorded.
//
// Choices, documented:
//  - Content inserted BEFORE locked page 1 / scene 1 is labelled "A", "B", …
//    (not "1A", which conventionally means "after 1").
//  - A new page is anchored to a locked page by its FIRST surviving node
//    (script order is assumed preserved; reordering locked content is not
//    tracked). A locked page whose content now spans two new pages keeps
//    its label on the first; the overflow page takes the next A/B suffix.
//  - Two locked pages merging onto one new page: the page takes the earlier
//    label; the later label is skipped (its content survives, so it is not
//    OMITTED).
//  - Explicit sceneNumber on a heading at lock time is preserved; otherwise
//    numbers are sequential 1, 2, 3…
import type { ScriptNode } from './types.ts';
import { scenesOf } from './breakdown.ts';
import { paginate, type PlacedLine } from './pagination.ts';

/** "A".."Z", "AA", "AB", … for i = 0, 1, 2, … (bijective base-26). */
export function suffixLetters(i: number): string {
  if (!Number.isFinite(i) || i < 0)
    throw new RangeError('suffix index must be a finite number >= 0');
  i = Math.floor(i);
  let n = i + 1, out = '';
  while (n > 0) {
    n--;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}
/** suffixLabel("12", 0) = "12A", ("12", 26) = "12AA", ("", 0) = "A". */
export const suffixLabel = (base: string, i: number) => base + suffixLetters(i);

export interface LockedPage {
  label: string;
  /** Real content node ids on the page at lock time, in order, unique. */
  nodeIds: string[];
  firstNodeId?: string;
  lastNodeId?: string;
}

export interface PageLockState {
  /** Caller-supplied ISO timestamp (kept out of the module for determinism). */
  lockedAt?: string;
  pageSize: 'us-letter' | 'a4';
  pages: LockedPage[];
  /** sceneId -> locked scene number ("12", "12A", …). */
  sceneNumbers: Record<string, string>;
  /** All scene ids in script order at lock time (omitted placement). */
  sceneOrder: string[];
  sceneSluglines: Record<string, string>;
  /** Scenes already marked omitted on their heading at lock time. */
  omittedSceneIds: string[];
}

export interface LockedPageResult {
  /** 1-based position in the output (physical page order). */
  number: number;
  label: string;
  lines: PlacedLine[];
  omitted?: boolean;
  /** True for A/B suffix pages (new or overflow content). */
  inserted?: boolean;
  /** Locked label this page derives from, when any. */
  sourceLockedLabel?: string;
}

export interface SceneNumberAssignment {
  /** Present for current scenes and for omitted placeholders (deleted id). */
  sceneId?: string;
  /** "12", "12A", "A" (before scene 1), or "OMITTED". */
  number: string;
  omitted?: boolean;
  inserted?: boolean;
  /** Original locked number, on omitted placeholders. */
  lockedNumber?: string;
  slugline?: string;
  /** Preceding present scene, on omitted placeholders (null = at the top). */
  afterSceneId?: string | null;
}

export interface LockedPagination {
  pages: LockedPageResult[];
  linesPerPage: number;
  sceneNumberById: Record<string, string>;
  sceneNumbers: SceneNumberAssignment[];
}

// --- Scene numbers -----------------------------------------------------------
export function lockSceneNumbers(nodes: ScriptNode[]): Record<string, string> {
  const out: Record<string, string> = {};
  scenesOf(nodes).forEach((scene, i) => {
    const heading = scene.nodes[0];
    const explicit = heading.kind === 'sceneHeading' ? heading.sceneNumber : undefined;
    Object.defineProperty(out, scene.sceneId, {
      value: explicit && explicit !== 'OMITTED' ? explicit : String(i + 1),
      writable: true, enumerable: true, configurable: true });
  });
  return out;
}

type SceneLockInput = Record<string, string> | PageLockState;
const isLockState = (x: SceneLockInput): x is PageLockState =>
  typeof x === 'object' && x !== null && 'sceneNumbers' in x && 'pages' in x;

/**
 * Assign scene numbers to the current script against a lock. Existing scenes
 * keep their number; inserted scenes take A/B suffixes of the preceding
 * locked number ("A", "B" before the first locked scene); deleted locked
 * scenes remain as OMITTED placeholders at their locked position.
 */
export function applySceneNumbers(
  nodes: ScriptNode[], locked: SceneLockInput,
): SceneNumberAssignment[] {
  const numbers = isLockState(locked) ? locked.sceneNumbers : locked;
  const lockedOrder = isLockState(locked) ? locked.sceneOrder : Object.keys(numbers);
  const sluglines = isLockState(locked) ? locked.sceneSluglines : {};
  const scenes = scenesOf(nodes);
  const present = new Set(scenes.map(s => s.sceneId));

  const assignments: SceneNumberAssignment[] = [];
  let base: string | null = null;   // last locked number seen
  let counter = 0;                  // suffix counter within base (or prefix)
  for (const scene of scenes) {
    const lockedNumber = Object.prototype.hasOwnProperty.call(numbers, scene.sceneId)
      ? numbers[scene.sceneId] : undefined;
    if (lockedNumber !== undefined) {
      assignments.push({ sceneId: scene.sceneId, number: lockedNumber, slugline: scene.slugline });
      base = lockedNumber; counter = 0;
    } else {
      assignments.push({
        sceneId: scene.sceneId, inserted: true, slugline: scene.slugline,
        number: suffixLabel(base ?? '', counter++),
      });
    }
  }

  // Splice OMITTED placeholders in at their locked position: immediately
  // after the nearest preceding locked scene that is still present (before
  // any scenes inserted after it), or at the top when none precedes.
  const omitted = lockedOrder.filter(id => !present.has(id)
    && Object.prototype.hasOwnProperty.call(numbers, id));
  let topInserted = 0;
  for (const sceneId of omitted) {
    const lockedIdx = lockedOrder.indexOf(sceneId);
    let afterSceneId: string | null = null;
    for (let i = lockedIdx - 1; i >= 0; i--)
      if (present.has(lockedOrder[i])) { afterSceneId = lockedOrder[i]; break; }
    const placeholder: SceneNumberAssignment = {
      sceneId, number: 'OMITTED', omitted: true,
      lockedNumber: numbers[sceneId],
      slugline: Object.prototype.hasOwnProperty.call(sluglines, sceneId)
        ? sluglines[sceneId] : undefined, afterSceneId,
    };
    if (afterSceneId === null) {
      assignments.splice(topInserted++, 0, placeholder);
    } else {
      let at = assignments.findIndex(a => a.sceneId === afterSceneId && !a.omitted) + 1;
      while (at < assignments.length && assignments[at].omitted) at++;
      assignments.splice(at, 0, placeholder);
    }
  }
  return assignments;
}

// --- Page lock ---------------------------------------------------------------
export interface LockPagesOptions {
  pageSize?: 'us-letter' | 'a4';
  lockedAt?: string;
}

const REAL_LINE = (l: PlacedLine) =>
  l.kind !== 'blank' && l.kind !== 'more' && l.kind !== 'contdHeader' && l.nodeId !== '';

export function lockPages(nodes: ScriptNode[], opts: LockPagesOptions = {}): PageLockState {
  const pageSize = opts.pageSize ?? 'us-letter';
  const { pages } = paginate(nodes, { pageSize });
  const scenes = scenesOf(nodes);
  return {
    lockedAt: opts.lockedAt,
    pageSize,
    pages: pages.map((page, i) => {
      const nodeIds = [...new Set(page.lines.filter(REAL_LINE).map(l => l.nodeId))];
      return {
        label: String(i + 1), nodeIds,
        firstNodeId: nodeIds[0], lastNodeId: nodeIds[nodeIds.length - 1],
      };
    }),
    sceneNumbers: lockSceneNumbers(nodes),
    sceneOrder: scenes.map(s => s.sceneId),
    sceneSluglines: Object.fromEntries(scenes.map(s => [s.sceneId, s.slugline])),
    omittedSceneIds: scenes
      .filter(s => s.nodes[0].kind === 'sceneHeading' && s.nodes[0].omitted)
      .map(s => s.sceneId),
  };
}

export const isLocked = (state: PageLockState | null | undefined): state is PageLockState =>
  !!state && state.pages.length > 0;

/** Drop the lock entirely (labels revert to plain pagination). */
export const unlock = (_state?: PageLockState | null): null => null;

/** Fresh lock on current content: labels renumber 1..N, suffixes absorbed. */
export function relock(
  nodes: ScriptNode[], state?: PageLockState | null, opts: LockPagesOptions = {},
): PageLockState {
  return lockPages(nodes, { pageSize: state?.pageSize, ...opts });
}

const omittedPage = (label: string): LockedPageResult => ({
  number: 0, label, omitted: true, sourceLockedLabel: label,
  lines: [{ nodeId: '', kind: 'action', text: 'OMITTED' }],
});

/**
 * Paginate `nodes` under a previous lock. See module header for the rules.
 * Also returns scene-number assignments under the same lock.
 */
export function applyPageLock(nodes: ScriptNode[], state: PageLockState): LockedPagination {
  const { pages: newPages, linesPerPage } = paginate(nodes, { pageSize: state.pageSize });
  const presentNodeIds = new Set(nodes.map(n => n.id));
  // nodeId -> locked page indices containing it (a long block can span pages)
  const lockedPagesOf = new Map<string, number[]>();
  state.pages.forEach((page, i) => {
    for (const id of page.nodeIds) {
      const list = lockedPagesOf.get(id) ?? [];
      list.push(i); lockedPagesOf.set(id, list);
    }
  });
  const deletedLocked = state.pages.map(
    page => page.nodeIds.length > 0 && page.nodeIds.every(id => !presentNodeIds.has(id)));

  const sceneNumbers = applySceneNumbers(nodes, state);
  const sceneNumberById = Object.fromEntries(
    sceneNumbers.filter(a => a.sceneId && !a.omitted).map(a => [a.sceneId!, a.number]));

  const hasContent = newPages.some(p => p.lines.some(REAL_LINE));
  if (!hasContent) {
    // Everything deleted: only OMITTED placeholders remain.
    const pages = state.pages
      .filter((_, i) => deletedLocked[i])
      .map((page, i) => ({ ...omittedPage(page.label), number: i + 1 }));
    return { pages, linesPerPage, sceneNumberById, sceneNumbers };
  }

  const out: LockedPageResult[] = [];
  const usedLocked = new Set<number>();
  const emittedOmitted = new Set<number>();
  const suffixCounters = new Map<string, number>();
  let lastLockedIndex = -1;
  let lastBaseLabel: string | null = null;

  const nextSuffix = (base: string) => {
    const n = suffixCounters.get(base) ?? 0;
    suffixCounters.set(base, n + 1);
    return suffixLabel(base, n);
  };
  const flushOmittedBefore = (lockedIndex: number) => {
    for (let i = 0; i < lockedIndex; i++)
      if (deletedLocked[i] && !emittedOmitted.has(i)) {
        emittedOmitted.add(i);
        out.push(omittedPage(state.pages[i].label));
      }
  };

  for (const page of newPages) {
    const anchors = [...new Set(page.lines.filter(REAL_LINE).map(l => l.nodeId))]
      .filter(id => lockedPagesOf.has(id));
    let primary: number | null = null;
    if (anchors.length) {
      const candidates = lockedPagesOf.get(anchors[0])!;
      primary = candidates.find(i => i >= lastLockedIndex) ?? candidates[0];
    }

    if (primary === null) {
      // Wholly new page: suffix of the preceding locked label, or a prefix
      // page "A"/"B" before locked page 1.
      out.push({
        number: 0, lines: page.lines, inserted: true,
        label: nextSuffix(lastBaseLabel ?? ''),
        sourceLockedLabel: lastBaseLabel ?? undefined,
      });
      continue;
    }

    flushOmittedBefore(primary);
    const lockedLabel = state.pages[primary].label;
    if (!usedLocked.has(primary)) {
      usedLocked.add(primary);
      out.push({ number: 0, label: lockedLabel, lines: page.lines, sourceLockedLabel: lockedLabel });
    } else {
      // Locked page content overflowed onto another new page.
      out.push({
        number: 0, lines: page.lines, inserted: true,
        label: nextSuffix(lockedLabel), sourceLockedLabel: lockedLabel,
      });
    }
    lastLockedIndex = Math.max(lastLockedIndex, primary);
    lastBaseLabel = lockedLabel;
  }
  flushOmittedBefore(state.pages.length);
  out.forEach((p, i) => { p.number = i + 1; });
  return { pages: out, linesPerPage, sceneNumberById, sceneNumbers };
}
