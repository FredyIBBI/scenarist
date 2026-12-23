// P3: production scheduling — stripboard model, auto-pack + manual moves,
// day-out-of-days (DOOD), validation warnings, stripboard/DOOD CSV export.
//
// Pure and deterministic: no Date.now(), no randomness. Every manual op is
// IMMUTABLE — it returns a new Schedule and never mutates its input (strips
// are shallow-copied, cast arrays copied), so callers can keep undo history
// by simply retaining previous Schedule values.
import type { ScriptNode } from './types.ts';
import { scenesOf } from './breakdown.ts';
import { paginate, formatEighths } from './pagination.ts';
import { splitCharacterName } from './keymap.ts';

export type DayNight = 'DAY' | 'NIGHT' | 'DAWN' | 'DUSK' | 'CONTINUOUS' | 'UNKNOWN';
export type StripKind = 'scene' | 'banner' | 'dayBreak';

export interface SceneStrip {
  kind: 'scene';
  sceneId: string;
  sceneNumber: string;
  slugline: string;
  intExt?: string;
  location?: string;
  /** Raw time-of-day token from the slugline ("DAY", "NOAPTE", …). */
  timeOfDay?: string;
  dayNight: DayNight;
  /** Page count in eighths (8 = one page). */
  eighths: number;
  eighthsLabel: string;
  /** Speaking cast, uppercase-normalized, deduplicated, first-appearance order. */
  cast: string[];
  description?: string;
  /** Alias of description (synopsis node text or caller override). */
  synopsis?: string;
  /** 1-based script page where the scene heading falls. */
  pageStart?: number;
}

export interface BannerStrip {
  kind: 'banner';
  id: string;
  label: string;
  /** Insertion position among the day's scene strips (0 = before first). */
  position: number;
}

export interface ShootingDay {
  id: string;
  /** 0-based position in the schedule; kept in sync by every op. */
  index: number;
  /** ISO date "YYYY-MM-DD" when a start date was supplied. */
  date?: string;
  label: string;
  strips: SceneStrip[];
  banners: BannerStrip[];
}

export interface Schedule {
  days: ShootingDay[];
  unscheduled: SceneStrip[];
}

// --- Day/night derivation (EN + RO) -----------------------------------------
const stripDiacritics = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

const DAY_NIGHT_TOKENS: [RegExp, DayNight][] = [
  [/\b(DAWN|SUNRISE|ZORI|RASARIT)\b/, 'DAWN'],
  [/\b(DUSK|SUNSET|EVENING|AMURG|APUS|SEARA)\b/, 'DUSK'],
  [/\b(NIGHT|NOAPTE|MIDNIGHT|MISEZUL NOPTII)\b/, 'NIGHT'],
  [/\b(CONTINUOUS|CONTINUU|CONTINUA|LATER|MAI TARZIU|MOMENTS LATER)\b/, 'CONTINUOUS'],
  [/\b(DAY|MORNING|AFTERNOON|ZI|DIMINEATA|DUPA-AMIAZA)\b/, 'DAY'],
];

/**
 * Classify a slugline time-of-day token. EN and RO spellings, diacritics
 * optional ("AMURG", "NOAPTE", "ZORI", "ZI", "CONTINUU"). LATER / MAI TÂRZIU
 * classify as CONTINUOUS (same lighting block as the previous scene for
 * scheduling purposes). Unrecognized/absent → 'UNKNOWN'.
 */
export function deriveDayNight(timeOfDay: string | undefined | null): DayNight {
  if (!timeOfDay) return 'UNKNOWN';
  const t = stripDiacritics(timeOfDay);
  for (const [re, kind] of DAY_NIGHT_TOKENS) if (re.test(t)) return kind;
  return 'UNKNOWN';
}

const normalizeCast = (names: string[]): string[] => {
  const out: string[] = [];
  for (const n of names) {
    const name = splitCharacterName(n).name.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
};

// --- Strip building ----------------------------------------------------------
export interface BuildStripsOptions {
  pageSize?: 'us-letter' | 'a4';
  /** Extra cast per sceneId, merged after speaking cast (e.g. silent roles). */
  castByScene?: Record<string, string[]>;
  extraCast?: Record<string, string[]>;
  /** Description override per sceneId; falls back to the scene's synopsis node. */
  synopses?: Record<string, string>;
}

export function buildStrips(nodes: ScriptNode[], opts: BuildStripsOptions = {}): SceneStrip[] {
  const pageSize = opts.pageSize ?? 'us-letter';
  const pagination = paginate(nodes, { pageSize });
  const eighthsByScene = new Map(pagination.sceneEighths.map(e => [e.sceneId, e]));
  const pageStartByScene = new Map<string, number>();
  for (const page of pagination.pages)
    for (const line of page.lines)
      if (line.kind === 'sceneHeading' && !pageStartByScene.has(line.nodeId))
        pageStartByScene.set(line.nodeId, page.number);

  return scenesOf(nodes).map(scene => {
    const e = eighthsByScene.get(scene.sceneId);
    const eighths = e?.eighths ?? 1;
    const synopsisNode = scene.nodes.find(n => n.kind === 'synopsis');
    const description = opts.synopses?.[scene.sceneId] ?? synopsisNode?.text;
    return {
      kind: 'scene' as const,
      sceneId: scene.sceneId,
      sceneNumber: scene.number,
      slugline: scene.slugline,
      intExt: scene.intExt,
      location: scene.location,
      timeOfDay: scene.timeOfDay,
      // Fall back to scanning the whole slugline when the parser found no
      // exact time token (e.g. "INT. HOUSE - NIGHT - FLASHBACK").
      dayNight: deriveDayNight(scene.timeOfDay ?? scene.slugline),
      eighths,
      eighthsLabel: e?.label ?? formatEighths(eighths),
      cast: normalizeCast([
        ...scene.characters,
        ...(opts.castByScene?.[scene.sceneId] ?? []),
        ...(opts.extraCast?.[scene.sceneId] ?? []),
      ]),
      description,
      synopsis: description,
      pageStart: pageStartByScene.get(scene.sceneId),
    };
  });
}

// --- Schedule construction ---------------------------------------------------
export interface CreateScheduleOptions {
  /** Eighths cap per shooting day. Default 64 (= 8 pages). */
  maxEighthsPerDay?: number;
  /** ISO "YYYY-MM-DD" of the first shooting day. */
  startDate?: string;
  /**
   * Weekdays shot, JS convention 0=Sunday … 6=Saturday. Only used with
   * startDate; default Mon–Fri [1,2,3,4,5]. Pass [0,1,2,3,4,5,6] for
   * consecutive calendar days.
   */
  shootWeekdays?: number[];
}

const DAY_MS = 86_400_000;
function parseIsoDate(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new RangeError(`startDate must be YYYY-MM-DD, got "${iso}"`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1
      || d.getUTCDate() !== Number(m[3]))
    throw new RangeError(`startDate is not a real calendar date: "${iso}"`);
  return ms;
}
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Shooting dates for `count` days from startDate, skipping non-shoot weekdays. */
function shootDates(count: number, opts: CreateScheduleOptions): (string | undefined)[] {
  if (!opts.startDate) return Array.from({ length: count }, () => undefined);
  const weekdays = opts.shootWeekdays ?? [1, 2, 3, 4, 5];
  // Invalid weekdays ([7], [1.5], ['x']) never match getUTCDay() and the
  // loop below would hang forever; validate up front.
  if (!Array.isArray(weekdays) || weekdays.length === 0
      || !weekdays.every(d => Number.isInteger(d) && d >= 0 && d <= 6))
    throw new RangeError('shootWeekdays must be integers 0 (Sun) .. 6 (Sat)');
  let ms = parseIsoDate(opts.startDate);
  const out: string[] = [];
  while (out.length < count) {
    if (weekdays.includes(new Date(ms).getUTCDay())) out.push(isoOf(ms));
    ms += DAY_MS;
  }
  return out;
}

const safeEighths = (n: number): number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 1;
const cloneStrip = (s: SceneStrip): SceneStrip => {
  const eighths = safeEighths(s.eighths);
  return { ...s, cast: [...(s.cast ?? [])], eighths,
    eighthsLabel: eighths === s.eighths && s.eighthsLabel
      ? s.eighthsLabel : formatEighths(eighths) };
};
export function cloneSchedule(schedule: Schedule): Schedule {
  return {
    days: schedule.days.map(d => ({
      ...d, strips: d.strips.map(cloneStrip), banners: d.banners.map(b => ({ ...b })),
    })),
    unscheduled: schedule.unscheduled.map(cloneStrip),
  };
}

/** Re-sync index + auto labels ("Day N") after structural changes. */
function renumber(schedule: Schedule): Schedule {
  schedule.days.forEach((d, i) => {
    d.index = i;
    if (/^Day \d+$/.test(d.label)) d.label = `Day ${i + 1}`;
  });
  return schedule;
}

/**
 * Greedy auto-pack: strips in script order, each day filled until adding the
 * next strip would exceed maxEighthsPerDay. A single strip larger than the
 * cap gets its own (over-capacity) day rather than being dropped.
 */
export function createSchedule(strips: SceneStrip[], opts: CreateScheduleOptions = {}): Schedule {
  const cap = opts.maxEighthsPerDay ?? 64;
  if (!(cap > 0) || !Number.isFinite(cap))
    throw new RangeError('maxEighthsPerDay must be positive');
  const packed: SceneStrip[][] = [];
  let cur: SceneStrip[] = [], curEighths = 0;
  for (const raw of strips) {
    const strip = cloneStrip(raw);
    if (cur.length > 0 && curEighths + strip.eighths > cap) {
      packed.push(cur); cur = []; curEighths = 0;
    }
    cur.push(strip); curEighths += strip.eighths;
  }
  if (cur.length) packed.push(cur);
  const dates = shootDates(packed.length, opts);
  return {
    days: packed.map((dayStrips, i) => ({
      id: `day-${i + 1}`, index: i, date: dates[i],
      label: `Day ${i + 1}`, strips: dayStrips, banners: [],
    })),
    unscheduled: [],
  };
}

export const emptySchedule = (): Schedule => ({ days: [], unscheduled: [] });

// --- Manual ops (immutable: input schedule is never mutated) -----------------
function takeStrip(schedule: Schedule, sceneId: string): { next: Schedule; strip: SceneStrip } {
  const next = cloneSchedule(schedule);
  for (const day of next.days) {
    const i = day.strips.findIndex(s => s.sceneId === sceneId);
    if (i >= 0) return { next, strip: day.strips.splice(i, 1)[0] };
  }
  const i = next.unscheduled.findIndex(s => s.sceneId === sceneId);
  if (i >= 0) return { next, strip: next.unscheduled.splice(i, 1)[0] };
  throw new RangeError(`scene not in schedule: ${sceneId}`);
}

/** Move a strip (from any day or unscheduled) into a day at `position` (clamped). */
export function assignStrip(
  schedule: Schedule, sceneId: string, dayIndex: number, position?: number,
): Schedule {
  if (!Number.isInteger(dayIndex) || dayIndex < 0
      || dayIndex >= schedule.days.length)
    throw new RangeError(`dayIndex out of range: ${dayIndex} (addDay first)`);
  const { next, strip } = takeStrip(schedule, sceneId);
  const day = next.days[dayIndex];
  const at = position === undefined || !Number.isFinite(position)
    ? day.strips.length
    : Math.max(0, Math.min(Math.floor(position), day.strips.length));
  day.strips.splice(at, 0, strip);
  return renumber(next);
}
/** Alias of assignStrip — same semantics whether the strip was scheduled or not. */
export const moveStrip = assignStrip;

export function unschedule(schedule: Schedule, sceneId: string): Schedule {
  const { next, strip } = takeStrip(schedule, sceneId);
  next.unscheduled.push(strip);
  return renumber(next);
}

export function addDay(
  schedule: Schedule,
  opts: { index?: number; date?: string; label?: string } = {},
): Schedule {
  const next = cloneSchedule(schedule);
  const at = opts.index === undefined || !Number.isFinite(opts.index)
    ? next.days.length
    : Math.max(0, Math.min(Math.floor(opts.index), next.days.length));
  const used = new Set(next.days.map(d => d.id));
  let n = next.days.length + 1;
  while (used.has(`day-${n}`)) n++;
  next.days.splice(at, 0, {
    id: `day-${n}`, index: at, date: opts.date,
    label: opts.label ?? `Day ${at + 1}`, strips: [], banners: [],
  });
  return renumber(next);
}

/** Remove a day; its strips go to `unscheduled` (default) or are dropped. */
export function removeDay(
  schedule: Schedule, dayIndex: number, opts: { unscheduleStrips?: boolean } = {},
): Schedule {
  if (!Number.isInteger(dayIndex) || dayIndex < 0
      || dayIndex >= schedule.days.length)
    throw new RangeError(`dayIndex out of range: ${dayIndex}`);
  const next = cloneSchedule(schedule);
  const [removed] = next.days.splice(dayIndex, 1);
  if (opts.unscheduleStrips ?? true) next.unscheduled.push(...removed.strips);
  return renumber(next);
}

export function addBanner(
  schedule: Schedule, dayIndex: number, label: string, position?: number,
): Schedule {
  if (!Number.isInteger(dayIndex) || dayIndex < 0
      || dayIndex >= schedule.days.length)
    throw new RangeError(`dayIndex out of range: ${dayIndex}`);
  const next = cloneSchedule(schedule);
  const day = next.days[dayIndex];
  const at = position === undefined || !Number.isFinite(position)
    ? day.strips.length
    : Math.max(0, Math.min(Math.floor(position), day.strips.length));
  const usedBannerIds = new Set(day.banners.map(b => b.id));
  let bannerN = day.banners.length + 1;
  while (usedBannerIds.has(`banner-${day.id}-${bannerN}`)) bannerN++;
  day.banners.push({ kind: 'banner', id: `banner-${day.id}-${bannerN}`, label, position: at });
  day.banners.sort((a, b) => a.position - b.position);
  return next;
}

// --- Totals ------------------------------------------------------------------
export interface DayTotals {
  dayIndex: number; dayId: string; date?: string; dayLabel: string;
  eighths: number;
  /** Eighths formatted ("5 3/8"); same value as eighthsLabel. */
  label: string; eighthsLabel: string;
  sceneCount: number;
  locations: string[];
  cast: string[];
}
const uniqueInOrder = (xs: string[]) => [...new Set(xs)];

export function dayTotals(schedule: Schedule): DayTotals[] {
  return schedule.days.map(day => {
    const eighths = day.strips.reduce((sum, s) => sum + safeEighths(s.eighths), 0);
    return {
      dayIndex: day.index, dayId: day.id, date: day.date, dayLabel: day.label,
      eighths, label: formatEighths(eighths), eighthsLabel: formatEighths(eighths),
      sceneCount: day.strips.length,
      locations: uniqueInOrder(day.strips.map(s => s.location ?? s.slugline)),
      cast: uniqueInOrder(day.strips.flatMap(s => s.cast)),
    };
  });
}

export interface ScheduleTotals {
  dayCount: number; scheduledScenes: number; unscheduledScenes: number;
  scheduledEighths: number; unscheduledEighths: number; totalEighths: number;
  eighthsLabel: string; cast: string[]; locations: string[];
}
export function scheduleTotals(schedule: Schedule): ScheduleTotals {
  const scheduled = schedule.days.flatMap(d => d.strips);
  const scheduledEighths = scheduled.reduce((n, s) => n + safeEighths(s.eighths), 0);
  const unscheduledEighths = schedule.unscheduled.reduce((n, s) => n + safeEighths(s.eighths), 0);
  const all = [...scheduled, ...schedule.unscheduled];
  return {
    dayCount: schedule.days.length,
    scheduledScenes: scheduled.length,
    unscheduledScenes: schedule.unscheduled.length,
    scheduledEighths, unscheduledEighths,
    totalEighths: scheduledEighths + unscheduledEighths,
    eighthsLabel: formatEighths(scheduledEighths + unscheduledEighths),
    cast: uniqueInOrder(all.flatMap(s => s.cast)).sort(),
    locations: uniqueInOrder(all.map(s => s.location ?? s.slugline)),
  };
}

// --- Day out of days ---------------------------------------------------------
export type DoodCode = 'W' | 'H' | 'T' | 'O';
export interface DoodRow {
  cast: string;
  /** One code per shooting day, aligned with DoodReport.days. */
  codes: DoodCode[];
  work: number; hold: number; travel: number; off: number;
  /** 1-based first/last work day; null when the member never works. */
  firstDay: number | null; lastDay: number | null;
  firstDayIndex: number | null; lastDayIndex: number | null;
  totals: { work: number; hold: number; travel: number; off: number;
            firstDay: number | null; lastDay: number | null };
}
export interface DoodReport {
  days: { index: number; label: string; date?: string }[];
  rows: DoodRow[];
}
export interface DoodOptions {
  /** Cast to report; default: everyone scheduled, alphabetical. */
  cast?: string[];
  /** Mark the (non-work) day before the first work day 'T' when it exists
   *  inside the schedule. A first work day of Day 1 has no travel slot. */
  travelBeforeFirst?: boolean;
  travelAfterLast?: boolean;
}

/**
 * Codes: W work, H hold (between first and last work day, not working —
 * paid but idle), T travel (adjacent day outside the work span, only when
 * the travel options are on), O off (outside the work span otherwise).
 */
export function doodReport(schedule: Schedule, opts: DoodOptions = {}): DoodReport {
  const cast = opts.cast
    ? normalizeCast(opts.cast)
    : uniqueInOrder(schedule.days.flatMap(d => d.strips.flatMap(s => s.cast))).sort();
  const rows = cast.map(name => {
    const works = schedule.days.map(day => day.strips.some(s => s.cast.includes(name)));
    const first = works.indexOf(true), last = works.lastIndexOf(true);
    const codes: DoodCode[] = schedule.days.map((_, i) => {
      if (first < 0) return 'O';
      if (works[i]) return 'W';
      if (i > first && i < last) return 'H';
      if (opts.travelBeforeFirst && i === first - 1) return 'T';
      if (opts.travelAfterLast && i === last + 1) return 'T';
      return 'O';
    });
    const count = (c: DoodCode) => codes.filter(x => x === c).length;
    const totals = {
      work: count('W'), hold: count('H'), travel: count('T'), off: count('O'),
      firstDay: first < 0 ? null : first + 1,
      lastDay: last < 0 ? null : last + 1,
    };
    return {
      cast: name, codes, ...totals,
      firstDayIndex: first < 0 ? null : first,
      lastDayIndex: last < 0 ? null : last,
      totals,
    };
  });
  return {
    days: schedule.days.map(d => ({ index: d.index, label: d.label, date: d.date })),
    rows,
  };
}

// --- Validation --------------------------------------------------------------
export interface ScheduleWarning {
  code: string;
  severity: 'error' | 'warning' | 'info';
  dayIndex?: number;
  sceneId?: string;
  message: string;
}
export interface ValidateScheduleOptions {
  maxEighthsPerDay?: number;
  /** Warn when a day changes location more than this many times. Default 2. */
  maxLocationChangesPerDay?: number;
  /** Warn when a cast member's consecutive hold run exceeds this. Default 4. */
  maxHoldDays?: number;
}

const locationKey = (s: SceneStrip) =>
  stripDiacritics(s.location ?? s.slugline).replace(/\s+/g, ' ').trim();

/**
 * Warning codes:
 *  day-over-capacity (error), duplicate-scene (error), empty-day,
 *  unscheduled-scene, day-after-night / day-after-dusk (a DAY strip after a
 *  NIGHT/DUSK strip the same day — turnaround problem; DAY→NIGHT split days
 *  and NIGHT→DAWN are fine), dawn-after-day, magic-hour-conflict (DAWN and
 *  DUSK the same day), too-many-location-changes, location-split (same
 *  location returns after a gap day — company move back), cast-long-hold,
 *  unknown-time-of-day (info).
 */
export function validateSchedule(
  schedule: Schedule, opts: ValidateScheduleOptions = {},
): ScheduleWarning[] {
  const cap = opts.maxEighthsPerDay ?? 64;
  const maxChanges = opts.maxLocationChangesPerDay ?? 2;
  const maxHold = opts.maxHoldDays ?? 4;
  const warnings: ScheduleWarning[] = [];
  const push = (w: ScheduleWarning) => warnings.push(w);

  const seenScenes = new Map<string, number>();
  for (const day of schedule.days) for (const s of day.strips)
    seenScenes.set(s.sceneId, (seenScenes.get(s.sceneId) ?? 0) + 1);
  for (const [sceneId, n] of seenScenes)
    if (n > 1) push({ code: 'duplicate-scene', severity: 'error', sceneId,
      message: `Scene ${sceneId} is scheduled ${n} times.` });

  const locationDays = new Map<string, { label: string; days: number[] }>();
  for (const day of schedule.days) {
    const eighths = day.strips.reduce((n, s) => n + safeEighths(s.eighths), 0);
    if (day.strips.length === 0)
      push({ code: 'empty-day', severity: 'warning', dayIndex: day.index,
        message: `${day.label} has no scenes.` });
    if (eighths > cap)
      push({ code: 'day-over-capacity', severity: 'error', dayIndex: day.index,
        message: `${day.label} is ${formatEighths(eighths)} pages, over the ${formatEighths(cap)}-page cap.` });

    let changes = 0;
    for (let i = 1; i < day.strips.length; i++)
      if (locationKey(day.strips[i]) !== locationKey(day.strips[i - 1])) changes++;
    if (changes > maxChanges)
      push({ code: 'too-many-location-changes', severity: 'warning', dayIndex: day.index,
        message: `${day.label} changes location ${changes} times (max ${maxChanges}).` });

    const kinds = day.strips.map(s => s.dayNight);
    if (kinds.includes('DAWN') && kinds.includes('DUSK'))
      push({ code: 'magic-hour-conflict', severity: 'warning', dayIndex: day.index,
        message: `${day.label} has both DAWN and DUSK scenes — two magic hours in one day.` });
    let seenNight = false, seenDusk = false, seenDay = false;
    for (const strip of day.strips) {
      if (strip.dayNight === 'DAY' && seenNight)
        push({ code: 'day-after-night', severity: 'warning', dayIndex: day.index,
          sceneId: strip.sceneId,
          message: `Scene ${strip.sceneNumber} (DAY) follows a NIGHT scene on ${day.label}.` });
      else if (strip.dayNight === 'DAY' && seenDusk)
        push({ code: 'day-after-dusk', severity: 'warning', dayIndex: day.index,
          sceneId: strip.sceneId,
          message: `Scene ${strip.sceneNumber} (DAY) follows a DUSK scene on ${day.label}.` });
      if (strip.dayNight === 'DAWN' && (seenDay || seenDusk))
        push({ code: 'dawn-after-day', severity: 'warning', dayIndex: day.index,
          sceneId: strip.sceneId,
          message: `Scene ${strip.sceneNumber} (DAWN) is scheduled after DAY/DUSK work on ${day.label}.` });
      if (strip.dayNight === 'UNKNOWN')
        push({ code: 'unknown-time-of-day', severity: 'info', dayIndex: day.index,
          sceneId: strip.sceneId,
          message: `Scene ${strip.sceneNumber} has no recognized time of day ("${strip.slugline}").` });
      seenNight ||= strip.dayNight === 'NIGHT';
      seenDusk ||= strip.dayNight === 'DUSK';
      seenDay ||= strip.dayNight === 'DAY';
      const key = locationKey(strip);
      const rec = locationDays.get(key) ?? { label: strip.location ?? strip.slugline, days: [] };
      if (!rec.days.includes(day.index)) rec.days.push(day.index);
      locationDays.set(key, rec);
    }
  }

  for (const rec of locationDays.values()) {
    const days = [...rec.days].sort((a, b) => a - b);
    for (let i = 1; i < days.length; i++)
      if (days[i] > days[i - 1] + 1)
        push({ code: 'location-split', severity: 'warning', dayIndex: days[i],
          message: `Location "${rec.label}" returns on Day ${days[i] + 1} after a gap — company moves back.` });
  }

  for (const strip of schedule.unscheduled)
    push({ code: 'unscheduled-scene', severity: 'warning', sceneId: strip.sceneId,
      message: `Scene ${strip.sceneNumber} (${strip.slugline}) is not scheduled.` });

  for (const row of doodReport(schedule).rows) {
    let run = 0, worst = 0;
    for (const c of row.codes) { run = c === 'H' ? run + 1 : 0; worst = Math.max(worst, run); }
    if (worst > maxHold)
      push({ code: 'cast-long-hold', severity: 'warning',
        message: `${row.cast} is on hold ${worst} consecutive days (max ${maxHold}).` });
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

export function scheduleCsv(schedule: Schedule): string {
  const rows: (string | number | undefined)[][] = [
    ['Day', 'Date', 'Scene', 'Int/Ext', 'Location', 'Time', 'Pages', 'Cast', 'Description'],
  ];
  const stripRow = (day: string, date: string | undefined, s: SceneStrip) => [
    day, date, s.sceneNumber, s.intExt, s.location ?? s.slugline,
    s.timeOfDay ?? s.dayNight, s.eighthsLabel, s.cast.join('; '), s.description,
  ];
  for (const day of schedule.days) {
    const banners = [...day.banners].sort((a, b) => a.position - b.position);
    let bi = 0;
    const flushBanners = (upTo: number) => {
      while (bi < banners.length && banners[bi].position <= upTo)
        rows.push([day.index + 1, day.date, '', '', banners[bi++].label, '', '', '', '']);
    };
    day.strips.forEach((strip, i) => { flushBanners(i); rows.push(stripRow(String(day.index + 1), day.date, strip)); });
    flushBanners(Number.POSITIVE_INFINITY); // position past the end: clamp, don't drop
  }
  for (const strip of schedule.unscheduled)
    rows.push(stripRow('UNSCHEDULED', undefined, strip));
  return toCsv(rows);
}

export function doodCsv(dood: DoodReport): string {
  return toCsv([
    ['Cast', ...dood.days.map(d => d.date ? `Day ${d.index + 1} (${d.date})` : `Day ${d.index + 1}`),
     'Work', 'Hold', 'Travel', 'Off', 'First Day', 'Last Day'],
    ...dood.rows.map(r => [
      r.cast, ...r.codes, r.work, r.hold, r.travel, r.off,
      r.firstDay ?? '', r.lastDay ?? '',
    ]),
  ]);
}
