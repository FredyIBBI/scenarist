// Phase-2-first module (Fredy's decision): Shot List + Breakdown.
// Pure functions over ScriptNode[]/tags — the UI (table, tagging popover,
// storyboard attach) is a shell over these; CSV is the set-ready export.
import type { BreakdownCategory, BreakdownTag, ScriptNode, Shot, ShotStatus } from './types.ts';
import { paginate } from './pagination.ts';
import { parseSlugline, splitCharacterName } from './keymap.ts';

export interface SceneSlice {
  sceneId: string; number: string; slugline: string;
  intExt?: string; location?: string; timeOfDay?: string;
  omitted?: boolean;
  /** Structural section(s) introducing this scene (act breaks). */
  prefix: ScriptNode[];
  nodes: ScriptNode[]; characters: string[];
}
/** Speaking characters of a node list: cue + non-empty dialogue.
 *  A cue alone (or a dual side with no dialogue) is not a speaker. */
export function speakersInNodes(nodes: ScriptNode[]): string[] {
  const out: string[] = [], seen = new Set<string>();
  let pending = '';
  const add = (name: string) => {
    if (name && !seen.has(name)) { seen.add(name); out.push(name); }
  };
  for (const n of nodes) {
    if (n.kind === 'character') pending = splitCharacterName(n.text).name;
    else if ((n.kind === 'dialogue' || n.kind === 'lyric') && pending) {
      if (n.text.trim()) add(pending);
    } else if (n.kind === 'dualDialogue') {
      for (const side of [n.left, n.right])
        if (side?.dialogue?.trim())
          add(splitCharacterName(side.character ?? '').name);
      pending = '';
    } else if (n.kind !== 'parenthetical') pending = '';
  }
  return out;
}
/** Split a script into scenes; scene numbers: explicit or sequential 1,2,3…
 *  A structural section (act break) introduces the FOLLOWING scene:
 *  it travels with that scene on reorder instead of stranding on the
 *  previous one. characters = speaking characters only. */
export function scenesOf(nodes: ScriptNode[]): SceneSlice[] {
  const scenes: SceneSlice[] = []; let n = 0;
  let prefix: ScriptNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'sceneHeading') {
      n++;
      const p = parseSlugline(node.text);
      scenes.push({ sceneId: node.id, number: node.sceneNumber ?? String(n),
        slugline: node.text, intExt: p?.intExt, location: p?.location,
        timeOfDay: p?.timeOfDay, omitted: !!node.omitted,
        prefix, nodes: [...prefix, node], characters: [] });
      prefix = [];
      continue;
    }
    if (node.kind === 'section') { prefix.push(node); continue; }
    if (prefix.length) { prefix.push(node); continue; }
    const cur = scenes[scenes.length - 1]; if (!cur) continue;
    cur.nodes.push(node);
  }
  if (prefix.length && scenes.length)
    scenes[scenes.length - 1].nodes.push(...prefix);
  for (const scene of scenes) scene.characters = speakersInNodes(scene.nodes);
  return scenes;
}

// Most specific first: MEDIUM CLOSE-UP is MCU, not CU; word boundaries so
// PANEL/JAPAN do not read as a pan and MCU does not read as CU.
const SIZE_HINTS: [RegExp, Shot['size']][] = [
  [/\bEXTREME CLOSE(?:.?UP)?\b|\bECU\b/i, 'ECU'],
  [/\bMEDIUM CLOSE(?:.?UP)?\b|\bMCU\b/i, 'MCU'],
  [/\bCLOSE.?UP\b|\bCU\b/i, 'CU'],
  [/\bOVER.THE.SHOULDER\b|\bOTS\b/i, 'OTS'], [/\bPOV\b|\bPOINT OF VIEW\b/i, 'POV'],
  [/\bINSERT\b/i, 'INSERT'], [/\bAERIAL\b|\bDRONE\b/i, 'AERIAL'],
  [/\bWIDE\b|\bWS\b|\bESTABLISHING\b/i, 'WS'],
  [/\bMEDIUM\b|\bMS\b/i, 'MS'],
];
const MOVE_HINTS: [RegExp, Shot['movement']][] = [
  [/\bDOLLY\b|\bPUSH IN\b|\bPULL BACK\b/i, 'dolly'], [/\bHANDHELD\b/i, 'handheld'],
  [/\bSTEADICAM\b|\bGIMBAL\b/i, 'steadicam'], [/\bCRANE\b|\bJIB\b/i, 'crane'],
  [/\bTRACKING\b|\bFOLLOW\b/i, 'tracking'], [/\bPAN(?:S|NED|NING)?\b/i, 'pan'],
  [/\bTILT(?:S|ED|ING)?\b/i, 'tilt'],
];
export function inferShot(text: string): { size: Shot['size']; movement: Shot['movement'] } {
  return {
    size: SIZE_HINTS.find(([re]) => re.test(text))?.[1] ?? 'MS',
    movement: MOVE_HINTS.find(([re]) => re.test(text))?.[1] ?? 'static',
  };
}

/**
 * Shot list from script: every `shot` element becomes a shot; scenes with no
 * shot elements get one master (WS) so coverage planning starts complete.
 * Numbering is production-style: scene 12 -> 12A, 12B, 12C…
 * Explicit Shot records (from the UI/storyboard) override by nodeId.
 */
export function generateShotList(nodes: ScriptNode[], explicit: Shot[] = []): Shot[] {
  const byNode = new Map(explicit.filter(s => s.nodeId).map(s => [s.nodeId!, s]));
  const out: Shot[] = [];
  for (const scene of scenesOf(nodes)) {
    const shotNodes = scene.nodes.filter(n => n.kind === 'shot');
    const letter = (i: number) => String.fromCharCode(65 + i); // A,B,C… (>26: AA handled below)
    const suffix = (i: number) => i < 26 ? letter(i) : letter(Math.floor(i / 26) - 1) + letter(i % 26);
    if (shotNodes.length === 0) {
      out.push({ id: `shot-${scene.sceneId}-master`, sceneId: scene.sceneId,
        number: `${scene.number}A`, description: `Master — ${scene.slugline}`,
        size: 'WS', movement: 'static' });
      continue;
    }
    shotNodes.forEach((node, i) => {
      const ex = byNode.get(node.id);
      out.push(ex ?? { id: `shot-${node.id}`, sceneId: scene.sceneId,
        number: `${scene.number}${suffix(i)}`, nodeId: node.id,
        description: node.text, ...inferShot(node.text) });
    });
  }
  return out;
}
export const groupShotsByScene = (shots: Shot[], nodes: ScriptNode[]) => {
  const byScene = new Map<string, Shot[]>();
  for (const s of shots) {
    if (!byScene.has(s.sceneId)) byScene.set(s.sceneId, []);
    byScene.get(s.sceneId)!.push(s);
  }
  return scenesOf(nodes).map(scene =>
    ({ scene, shots: byScene.get(scene.sceneId) ?? [] }));
};

// --- Breakdown sheets ---------------------------------------------------------
export interface BreakdownSheet {
  scene: SceneSlice; eighthsLabel: string;
  byCategory: Partial<Record<BreakdownCategory, BreakdownTag[]>>;
  cast: string[]; // speaking characters, auto-derived even without tags
}
export function breakdownSheets(nodes: ScriptNode[], tags: BreakdownTag[],
                                pageSize: 'us-letter' | 'a4' = 'us-letter'): BreakdownSheet[] {
  const eighths = new Map(paginate(nodes, { pageSize }).sceneEighths.map(e => [e.sceneId, e.label]));
  const tagsByScene = new Map<string, BreakdownTag[]>();
  for (const t of tags) {
    if (!tagsByScene.has(t.sceneId)) tagsByScene.set(t.sceneId, []);
    tagsByScene.get(t.sceneId)!.push(t);
  }
  const CATEGORIES = new Set(['cast','extras','props','wardrobe','makeupHair','vfx',
    'sfx','soundMusic','vehicles','animals','setDressing','stunts']);
  return scenesOf(nodes).map(scene => {
    const byCategory: BreakdownSheet['byCategory'] = Object.create(null);
    for (const t of tagsByScene.get(scene.sceneId) ?? [])
      if (CATEGORIES.has(t.category))
        (byCategory[t.category] ??= []).push(t);
    return { scene, eighthsLabel: eighths.get(scene.sceneId) ?? '1/8',
             byCategory, cast: scene.characters };
  });
}

// --- Reports ------------------------------------------------------------------
export function castReport(nodes: ScriptNode[]) {
  const map = new Map<string, { name: string; scenes: string[]; lines: number; words: number }>();
  const sceneSets = new Map<string, Set<string>>();
  for (const scene of scenesOf(nodes)) {
    if (scene.omitted) continue;
    let speaker: string | null = null;
    const addLine = (name: string, text: string) => {
      if (!name || !text.trim()) return;
      const r = map.get(name) ?? { name, scenes: [], lines: 0, words: 0 };
      if (!sceneSets.has(name)) sceneSets.set(name, new Set());
      if (!sceneSets.get(name)!.has(scene.number)) {
        sceneSets.get(name)!.add(scene.number); r.scenes.push(scene.number);
      }
      r.lines++; r.words += text.split(/\s+/).filter(Boolean).length;
      map.set(name, r);
    };
    for (const n of scene.nodes) {
      if (n.kind === 'character') speaker = splitCharacterName(n.text).name;
      else if (n.kind === 'dialogue' && speaker) addLine(speaker, n.text);
      else if (n.kind === 'dualDialogue')
        for (const side of [n.left, n.right])
          addLine(splitCharacterName(side?.character ?? '').name,
            side?.dialogue ?? '');
    }
  }
  return [...map.values()].sort((a, b) => b.words - a.words);
}
export function locationReport(nodes: ScriptNode[]) {
  const map = new Map<string, { location: string; intExt: string; day: number; night: number; scenes: string[] }>();
  for (const s of scenesOf(nodes)) {
    const key = `${s.intExt ?? '?'}|${s.location ?? s.slugline}`;
    const r = map.get(key) ?? { location: s.location ?? s.slugline, intExt: s.intExt ?? '?', day: 0, night: 0, scenes: [] };
    if (/NIGHT|NOAPTE/.test(s.timeOfDay ?? '')) r.night++; else r.day++;
    r.scenes.push(s.number); map.set(key, r);
  }
  return [...map.values()].sort((a, b) => b.scenes.length - a.scenes.length);
}
export const sceneEighthsReport = (nodes: ScriptNode[], pageSize: 'us-letter' | 'a4' = 'us-letter') =>
  paginate(nodes, { pageSize }).sceneEighths;

// --- CSV (RFC-4180 quoting; UTF-8 BOM so Excel reads diacritics) --------------
const csvCell = (v: string | number | undefined) => {
  let s = String(v ?? '');
  // Formula injection: a text cell starting (after blanks) with = + - @
  // or a tab/CR is executed by Excel/Sheets; prefix with an apostrophe.
  if (typeof v === 'string' && /^[ \t\r]*[=+\-@\t\r|%]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows: (string | number | undefined)[][]) =>
  '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// --- Advanced shot fields: totals + filtering (v1.8.0) -----------------------
export const shotStatus = (s: Shot): ShotStatus =>
  s.status && ['planned', 'shot', 'approved', 'omit'].includes(s.status)
    ? s.status : 'planned';
const estMin = (n: number | undefined): number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
/** Estimated minutes for one shot (setup + shoot; missing estimates = 0). */
export const shotEstMinutes = (s: Shot): number =>
  estMin(s.estSetupMin) + estMin(s.estShootMin);

export interface ShotFilter {
  status?: ShotStatus; statuses?: ShotStatus[];
  sceneId?: string; sceneIds?: string[];
  setupGroup?: string;
}
/** Filter by status (absent status counts as 'planned') and/or scene/group. */
export function filterShots(shots: Shot[], filter: ShotFilter = {}): Shot[] {
  const statuses = filter.statuses ?? (filter.status ? [filter.status] : null);
  const sceneIds = filter.sceneIds ?? (filter.sceneId ? [filter.sceneId] : null);
  return shots.filter(s =>
    (!statuses || statuses.includes(shotStatus(s))) &&
    (!sceneIds || sceneIds.includes(s.sceneId)) &&
    (filter.setupGroup === undefined || s.setupGroup === filter.setupGroup));
}

export interface ShotMinuteBucket {
  key: string; shotCount: number;
  setupMin: number; shootMin: number; totalMin: number;
  /** Shots in the bucket with neither estimate set (counted as 0 minutes). */
  missingEstimates: number;
}
export interface ShotTotals {
  shotCount: number;
  /** 'omit' shots are counted here but excluded from every minute total. */
  omittedCount: number;
  setupMin: number; shootMin: number; totalMin: number;
  missingEstimates: number;
  byStatus: Record<ShotStatus, number>;
  byScene: ShotMinuteBucket[];
  /** Present only when a scene->day mapping was supplied (see options). */
  byDay: ShotMinuteBucket[];
  bySetupGroup: ShotMinuteBucket[];
}
export interface ShotTotalsOptions {
  /** sceneId -> shooting-day label/index, e.g. from a Schedule's strips. */
  sceneDay?: Record<string, string | number> | Map<string, string | number>;
  /** Structural view of scheduling.ts Schedule (avoids a circular import). */
  schedule?: { days: readonly { label?: string;
    strips: readonly { sceneId: string }[] }[] };
}
/**
 * Planning totals from estSetupMin/estShootMin. Omitted shots contribute
 * no minutes (they will not be shot); missing estimates count as 0 and are
 * reported in missingEstimates so a too-low total is never silent.
 * byDay needs opts.sceneDay or opts.schedule; shots whose scene is in
 * neither land in an 'unscheduled' day bucket.
 */
export function shotTotals(shots: Shot[], opts: ShotTotalsOptions = {}): ShotTotals {
  const dayOf = new Map<string, string>();
  if (opts.sceneDay) {
    const entries = opts.sceneDay instanceof Map
      ? opts.sceneDay.entries() : Object.entries(opts.sceneDay);
    for (const [sceneId, day] of entries) dayOf.set(sceneId, String(day));
  }
  const dayOrder: string[] = [];
  opts.schedule?.days.forEach((day, i) => {
    const label = day.label ?? `Day ${i + 1}`;
    if (!dayOrder.includes(label)) dayOrder.push(label);
    for (const strip of day.strips)
      if (!dayOf.has(strip.sceneId)) dayOf.set(strip.sceneId, label);
  });
  const hasDays = dayOf.size > 0;

  const bucket = (map: Map<string, ShotMinuteBucket>, key: string, s: Shot) => {
    const b = map.get(key) ?? { key, shotCount: 0, setupMin: 0, shootMin: 0,
      totalMin: 0, missingEstimates: 0 };
    b.shotCount++;
    b.setupMin += estMin(s.estSetupMin);
    b.shootMin += estMin(s.estShootMin);
    b.totalMin += shotEstMinutes(s);
    if (s.estSetupMin === undefined && s.estShootMin === undefined) b.missingEstimates++;
    map.set(key, b);
  };
  const byScene = new Map<string, ShotMinuteBucket>();
  const byDay = new Map<string, ShotMinuteBucket>();
  const bySetupGroup = new Map<string, ShotMinuteBucket>();
  const byStatus: Record<ShotStatus, number> =
    { planned: 0, shot: 0, approved: 0, omit: 0 };
  let setupMin = 0, shootMin = 0, missingEstimates = 0, omittedCount = 0;
  for (const s of shots) {
    byStatus[shotStatus(s)]++;
    if (shotStatus(s) === 'omit') { omittedCount++; continue; }
    setupMin += estMin(s.estSetupMin);
    shootMin += estMin(s.estShootMin);
    if (s.estSetupMin === undefined && s.estShootMin === undefined) missingEstimates++;
    bucket(byScene, s.sceneId, s);
    if (hasDays) bucket(byDay, dayOf.get(s.sceneId) ?? 'unscheduled', s);
    if (s.setupGroup) bucket(bySetupGroup, s.setupGroup, s);
  }
  return {
    shotCount: shots.length, omittedCount,
    setupMin, shootMin, totalMin: setupMin + shootMin, missingEstimates,
    byStatus,
    byScene: [...byScene.values()],
    // Schedule order when known; 'unscheduled' always last.
    byDay: [...byDay.values()].sort((a, b) =>
      (dayOrder.indexOf(a.key) < 0 ? dayOrder.length : dayOrder.indexOf(a.key)) -
      (dayOrder.indexOf(b.key) < 0 ? dayOrder.length : dayOrder.indexOf(b.key))),
    bySetupGroup: [...bySetupGroup.values()],
  };
}

export function shotListCsv(shots: Shot[], nodes: ScriptNode[]): string {
  const slug = new Map(scenesOf(nodes).map(s => [s.sceneId, s]));
  const numberOf = new Map(shots.map(s => [s.id, s.number]));
  // v1.8.0: advanced columns are APPENDED after the original ten so
  // existing consumers reading the old prefix keep working.
  return toCsv([
    ['Shot', 'Scene', 'Slugline', 'Size', 'Movement', 'Lens', 'Description', 'Lighting', 'Sound', 'Duration (s)',
     'Status', 'Takes', 'Circled Take', 'Take Notes', 'Continuity Note',
     'Prev Shot', 'Next Shot', 'Setup Group', 'Est. Setup (min)', 'Est. Shoot (min)', 'Est. Total (min)'],
    ...shots.map(s => [s.number, slug.get(s.sceneId)?.number, slug.get(s.sceneId)?.slugline,
      s.size, s.movement, s.lens, s.description, s.lightingNote, s.soundNote, s.durationSec,
      shotStatus(s), s.takes, s.circledTake, s.takeNotes, s.continuityNote,
      s.prevShotId ? numberOf.get(s.prevShotId) ?? s.prevShotId : undefined,
      s.nextShotId ? numberOf.get(s.nextShotId) ?? s.nextShotId : undefined,
      s.setupGroup, s.estSetupMin, s.estShootMin,
      (s.estSetupMin === undefined && s.estShootMin === undefined)
        ? undefined : shotEstMinutes(s)]),
  ]);
}
export function breakdownCsv(sheets: BreakdownSheet[]): string {
  const rows: (string | undefined)[][] = [['Scene', 'Slugline', 'Pages (eighths)', 'Category', 'Element', 'Qty', 'Note']];
  for (const sheet of sheets) {
    for (const name of sheet.cast)
      rows.push([sheet.scene.number, sheet.scene.slugline, sheet.eighthsLabel, 'cast', name, '', 'speaking']);
    for (const [cat, tags] of Object.entries(sheet.byCategory))
      for (const t of tags!) rows.push([sheet.scene.number, sheet.scene.slugline,
        sheet.eighthsLabel, cat, t.label, t.quantity ? String(t.quantity) : '', t.note]);
  }
  return toCsv(rows);
}
