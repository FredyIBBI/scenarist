// P3: story threads / arcs — which scenes belong to which storyline,
// presence timelines, gap statistics, coverage and overlap reports.
//
// Pure and deterministic. Thread ops are immutable (return a new thread).
// Scene ids in a thread that don't exist in the script are ignored by the
// stats/timeline functions and reported by validateThreads.
import type { ScriptNode } from './types.ts';
import { scenesOf, type SceneSlice } from './breakdown.ts';
import { splitCharacterName } from './keymap.ts';

export interface StoryThread {
  id: string;
  name: string;
  color?: string;
  description?: string;
  sceneIds: string[];
}

export function createThread(
  id: string, name: string,
  opts: { color?: string; description?: string; sceneIds?: string[] } = {},
): StoryThread {
  return { id, name, color: opts.color, description: opts.description,
           sceneIds: [...new Set(opts.sceneIds ?? [])] };
}

export const assignScene = (thread: StoryThread, sceneId: string): StoryThread =>
  thread.sceneIds.includes(sceneId) ? { ...thread, sceneIds: [...thread.sceneIds] }
    : { ...thread, sceneIds: [...thread.sceneIds, sceneId] };

export const unassignScene = (thread: StoryThread, sceneId: string): StoryThread =>
  ({ ...thread, sceneIds: thread.sceneIds.filter(id => id !== sceneId) });

export const setThreadScenes = (thread: StoryThread, sceneIds: string[]): StoryThread =>
  ({ ...thread, sceneIds: [...new Set(sceneIds)] });

export const threadsForScene = (threads: StoryThread[], sceneId: string): StoryThread[] =>
  threads.filter(t => t.sceneIds.includes(sceneId));

/** Scene ids where a character speaks — a starting point for a thread. */
export function scenesForCharacter(nodes: ScriptNode[], characterName: string): string[] {
  const name = splitCharacterName(characterName).name;
  return scenesOf(nodes)
    .filter(s => s.characters.some(c => splitCharacterName(c).name === name))
    .map(s => s.sceneId);
}

// --- Timeline ----------------------------------------------------------------
export interface ArcPoint {
  /** 0-based index among the script's scenes. */
  sceneIndex: number;
  sceneNumber: string;
  sceneId: string;
  present: boolean;
}
export interface ArcAppearance { sceneIndex: number; sceneNumber: string; sceneId: string; }
export interface ArcTimeline {
  threadId: string;
  name: string;
  color?: string;
  points: ArcPoint[];
  /** Presence vector aligned with points (convenience for charting). */
  presence: boolean[];
  firstAppearance: ArcAppearance | null;
  lastAppearance: ArcAppearance | null;
}

const validSceneIds = (thread: StoryThread, scenes: SceneSlice[]): Set<string> => {
  const known = new Set(scenes.map(s => s.sceneId));
  return new Set(thread.sceneIds.filter(id => known.has(id)));
};

export function arcTimeline(threads: StoryThread[], nodes: ScriptNode[]): ArcTimeline[] {
  const scenes = scenesOf(nodes);
  return threads.map(thread => {
    const mine = validSceneIds(thread, scenes);
    const points = scenes.map((scene, sceneIndex) => ({
      sceneIndex, sceneNumber: scene.number, sceneId: scene.sceneId,
      present: mine.has(scene.sceneId),
    }));
    const present = points.filter(p => p.present);
    const appearance = (p: ArcPoint | undefined): ArcAppearance | null =>
      p ? { sceneIndex: p.sceneIndex, sceneNumber: p.sceneNumber, sceneId: p.sceneId } : null;
    return {
      threadId: thread.id, name: thread.name, color: thread.color,
      points, presence: points.map(p => p.present),
      firstAppearance: appearance(present[0]),
      lastAppearance: appearance(present[present.length - 1]),
    };
  });
}

// --- Stats -------------------------------------------------------------------
export interface ThreadGap {
  fromScene: string; toScene: string;
  fromSceneIndex: number; toSceneIndex: number;
  /** Consecutive scenes without the thread between the two appearances. */
  length: number;
}
export interface ThreadStats {
  threadId: string;
  name: string;
  color?: string;
  /** Valid, unique scenes in the thread. */
  sceneCount: number;
  totalScenes: number;
  /** sceneCount / totalScenes as a percentage, rounded to 1 decimal. */
  coveragePct: number;
  firstScene: string | null;
  lastScene: string | null;
  firstSceneIndex: number | null;
  lastSceneIndex: number | null;
  /** Scenes before the first appearance (totalScenes when never present). */
  leadingGap: number;
  /** Scenes after the last appearance (0 when never present). */
  trailingGap: number;
  /** Longest run of absent scenes between appearances (totalScenes when
   *  never present, 0 when present in consecutive scenes / once). */
  longestGap: number;
  /** Positive-length gaps between consecutive appearances, in order. */
  gaps: ThreadGap[];
  /** Mean absent-scene run between consecutive appearances (zero runs
   *  included), rounded to 2 decimals; 0 with fewer than 2 appearances. */
  avgGap: number;
}

const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

export function threadStats(threads: StoryThread[], nodes: ScriptNode[]): ThreadStats[] {
  const scenes = scenesOf(nodes);
  const total = scenes.length;
  return threads.map(thread => {
    const mine = validSceneIds(thread, scenes);
    const indices = scenes.flatMap((s, i) => (mine.has(s.sceneId) ? [i] : []));
    const first = indices[0], last = indices[indices.length - 1];
    const gaps: ThreadGap[] = [];
    let longestGap = indices.length === 0 ? total : 0;
    let gapSum = 0;
    for (let k = 1; k < indices.length; k++) {
      const length = indices[k] - indices[k - 1] - 1;
      gapSum += length;
      longestGap = Math.max(longestGap, length);
      if (length > 0) gaps.push({
        fromScene: scenes[indices[k - 1]].number, toScene: scenes[indices[k]].number,
        fromSceneIndex: indices[k - 1], toSceneIndex: indices[k], length,
      });
    }
    return {
      threadId: thread.id, name: thread.name, color: thread.color,
      sceneCount: indices.length, totalScenes: total,
      coveragePct: total === 0 ? 0 : round((indices.length / total) * 100, 1),
      firstScene: first === undefined ? null : scenes[first].number,
      lastScene: last === undefined ? null : scenes[last].number,
      firstSceneIndex: first ?? null, lastSceneIndex: last ?? null,
      leadingGap: first ?? total,
      trailingGap: last === undefined ? 0 : total - 1 - last,
      longestGap, gaps,
      avgGap: indices.length < 2 ? 0 : round(gapSum / (indices.length - 1), 2),
    };
  });
}

// --- Coverage / overlap ------------------------------------------------------
export interface CoverageReport {
  totalScenes: number;
  coveredScenes: number;
  coveragePct: number;
  uncoveredScenes: { sceneId: string; sceneNumber: string; slugline: string }[];
  multiThreadScenes: {
    sceneId: string; sceneNumber: string; slugline: string;
    threadIds: string[]; threadNames: string[];
  }[];
  /** Every unordered thread pair, in input order (zero overlaps included). */
  overlaps: {
    threadAId: string; threadBId: string; threadA: string; threadB: string;
    sharedScenes: number; sceneIds: string[];
  }[];
}

export function coverageReport(threads: StoryThread[], nodes: ScriptNode[]): CoverageReport {
  const scenes = scenesOf(nodes);
  const sets = threads.map(t => validSceneIds(t, scenes));
  const uncoveredScenes: CoverageReport['uncoveredScenes'] = [];
  const multiThreadScenes: CoverageReport['multiThreadScenes'] = [];
  let coveredScenes = 0;
  for (const scene of scenes) {
    const inThreads = threads.filter((_, i) => sets[i].has(scene.sceneId));
    if (inThreads.length === 0)
      uncoveredScenes.push({ sceneId: scene.sceneId, sceneNumber: scene.number, slugline: scene.slugline });
    else {
      coveredScenes++;
      if (inThreads.length > 1) multiThreadScenes.push({
        sceneId: scene.sceneId, sceneNumber: scene.number, slugline: scene.slugline,
        threadIds: inThreads.map(t => t.id), threadNames: inThreads.map(t => t.name),
      });
    }
  }
  const overlaps: CoverageReport['overlaps'] = [];
  for (let i = 0; i < threads.length; i++)
    for (let j = i + 1; j < threads.length; j++) {
      const sceneIds = scenes.filter(s => sets[i].has(s.sceneId) && sets[j].has(s.sceneId))
        .map(s => s.sceneId);
      overlaps.push({
        threadAId: threads[i].id, threadBId: threads[j].id,
        threadA: threads[i].name, threadB: threads[j].name,
        sharedScenes: sceneIds.length, sceneIds,
      });
    }
  return {
    totalScenes: scenes.length, coveredScenes,
    coveragePct: scenes.length === 0 ? 0 : round((coveredScenes / scenes.length) * 100, 1),
    uncoveredScenes, multiThreadScenes, overlaps,
  };
}

// --- Validation --------------------------------------------------------------
export interface ThreadWarning {
  code: string;
  severity: 'error' | 'warning' | 'info';
  threadId?: string;
  sceneId?: string;
  message: string;
}

/** Codes: unknown-scene, duplicate-scene, empty-thread, duplicate-thread-id,
 *  missing-name. */
export function validateThreads(threads: StoryThread[], nodes: ScriptNode[]): ThreadWarning[] {
  const known = new Set(scenesOf(nodes).map(s => s.sceneId));
  const warnings: ThreadWarning[] = [];
  const seenThreadIds = new Set<string>();
  for (const thread of threads) {
    if (seenThreadIds.has(thread.id))
      warnings.push({ code: 'duplicate-thread-id', severity: 'error', threadId: thread.id,
        message: `Thread id "${thread.id}" is used more than once.` });
    seenThreadIds.add(thread.id);
    if (!thread.name.trim())
      warnings.push({ code: 'missing-name', severity: 'warning', threadId: thread.id,
        message: `Thread "${thread.id}" has no name.` });
    if (thread.sceneIds.length === 0)
      warnings.push({ code: 'empty-thread', severity: 'warning', threadId: thread.id,
        message: `Thread "${thread.name}" has no scenes.` });
    const seen = new Set<string>();
    for (const sceneId of thread.sceneIds) {
      if (seen.has(sceneId))
        warnings.push({ code: 'duplicate-scene', severity: 'warning',
          threadId: thread.id, sceneId,
          message: `Thread "${thread.name}" lists scene ${sceneId} more than once.` });
      seen.add(sceneId);
      if (!known.has(sceneId))
        warnings.push({ code: 'unknown-scene', severity: 'warning',
          threadId: thread.id, sceneId,
          message: `Thread "${thread.name}" references unknown scene ${sceneId}.` });
    }
  }
  return warnings;
}

// --- CSV (RFC-4180 quoting; UTF-8 BOM so Excel reads diacritics) --------------
const csvCell = (v: string | number | undefined) => {
  let s = String(v ?? '');
  // Formula injection: a text cell starting (after blanks) with = + - @
  // or a tab/CR is executed by Excel/Sheets; prefix with an apostrophe.
  if (typeof v === 'string' && /^[ \t\r]*[=+\-@\t\r|%]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows: (string | number | undefined)[][]) =>
  '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export function threadCsv(stats: ThreadStats[]): string {
  return toCsv([
    ['Thread', 'Scenes', 'Coverage %', 'First Scene', 'Last Scene',
     'Longest Gap', 'Avg Gap', 'Leading Gap', 'Trailing Gap'],
    ...stats.map(s => [
      s.name, s.sceneCount, s.coveragePct, s.firstScene ?? '', s.lastScene ?? '',
      s.longestGap, s.avgGap, s.leadingGap, s.trailingGap,
    ]),
  ]);
}
