// P4: call sheet generation from a scheduled shooting day.
//
// Pure and deterministic: no Date.now(), no randomness — every time/date on
// the sheet is supplied by the caller (or taken from the ShootingDay).
// Renderers: standalone print-ready HTML (all user text escaped) and plain
// text for email / messaging apps.
import type { Schedule, ShootingDay, DayNight } from './scheduling.ts';
import { formatEighths } from './pagination.ts';

export interface CastCallInput {
  name: string;
  character?: string;
  /** Defaults to the general call when omitted. */
  callTime?: string;
  makeupTime?: string;
  notes?: string;
}
export interface CrewCallInput {
  name: string;
  role: string;
  /** Defaults to the general call when omitted. */
  callTime?: string;
}
export interface MealInput { label: string; time: string }

export interface CallSheetInput {
  productionTitle: string;
  /** The day to build for… */
  scheduleDay?: ShootingDay;
  /** …or a schedule + 0-based day index. scheduleDay wins if both given. */
  schedule?: Schedule;
  dayIndex?: number;
  generalCallTime: string;
  /** Overrides the ShootingDay's date when given. */
  date?: string;
  location?: string;
  address?: string;
  weather?: string;
  sunrise?: string;
  sunset?: string;
  /** Nearest hospital / emergency info, free text. */
  hospital?: string;
  notes?: string | string[];
  /**
   * Cast calls. When omitted, auto-derived from the day's strips (unique
   * cast names in first-appearance order, call = general call). Pass an
   * explicit empty array to have no cast section at all.
   */
  castCalls?: CastCallInput[];
  crewCalls?: CrewCallInput[];
  meals?: MealInput[];
  /** Free-text lines for the advance schedule (next days), verbatim. */
  advanceSchedule?: string[];
}

export interface CallSheetScene {
  number: string;
  slugline: string;
  intExt: string;
  location?: string;
  dayNight: DayNight;
  eighths: number;
  eighthsLabel: string;
  cast: string[];
  description?: string;
}
export interface CastCall {
  name: string;
  character?: string;
  callTime: string;
  makeupTime?: string;
  notes?: string;
}
export interface CrewCall { name: string; role: string; callTime: string }

export interface CallSheet {
  productionTitle: string;
  dayLabel: string;
  /** 1-based shooting day number (ShootingDay.index + 1). */
  dayNumber: number;
  date?: string;
  generalCall: string;
  location?: string;
  address?: string;
  weather?: string;
  sunrise?: string;
  sunset?: string;
  hospital?: string;
  scenes: CallSheetScene[];
  /** Banner strips for the day (company moves, meal breaks…), by position. */
  banners: { label: string; position: number }[];
  castCalls: CastCall[];
  crewCalls: CrewCall[];
  meals: MealInput[];
  notes: string[];
  advanceSchedule: string[];
  totalEighths: number;
  /** Total pages in eighths notation, e.g. "5 3/8". */
  totalEighthsLabel: string;
}

const clean = (s: string | undefined): string | undefined => {
  const t = s?.trim();
  return t ? t : undefined;
};

export function buildCallSheet(input: CallSheetInput): CallSheet {
  const productionTitle = clean(input.productionTitle);
  if (!productionTitle) throw new RangeError('productionTitle must not be empty');
  const generalCall = clean(input.generalCallTime);
  if (!generalCall) throw new RangeError('generalCallTime must not be empty');

  let day = input.scheduleDay;
  if (!day) {
    if (!input.schedule) throw new RangeError('provide scheduleDay, or schedule + dayIndex');
    const i = input.dayIndex ?? 0;
    day = input.schedule.days[i];
    if (!day) throw new RangeError(`dayIndex out of range: ${i} (schedule has ${input.schedule.days.length} days)`);
  }

  const scenes: CallSheetScene[] = day.strips.map(s => ({
    number: s.sceneNumber,
    slugline: s.slugline,
    intExt: s.intExt ?? '',
    location: s.location,
    dayNight: s.dayNight,
    eighths: s.eighths,
    eighthsLabel: s.eighthsLabel,
    cast: [...s.cast],
    description: clean(s.description ?? s.synopsis),
  }));
  const totalEighths = scenes.reduce((n, s) =>
    n + (Number.isFinite(s.eighths) && s.eighths > 0 ? s.eighths : 0), 0);

  // Auto-derived cast: strips carry character names, so `name` is that name
  // (the actor mapping is unknown to the schedule) and character is left
  // unset rather than duplicated. Supply castCalls to name real actors.
  const castCalls: CastCall[] = input.castCalls === undefined
    ? [...new Set(day.strips.flatMap(s => s.cast))].map(name => ({ name, callTime: generalCall }))
    : input.castCalls.map(c => ({
        name: c.name,
        character: clean(c.character),
        callTime: clean(c.callTime) ?? generalCall,
        makeupTime: clean(c.makeupTime),
        notes: clean(c.notes),
      }));

  return {
    productionTitle,
    dayLabel: day.label,
    dayNumber: day.index + 1,
    date: clean(input.date) ?? day.date,
    generalCall,
    location: clean(input.location),
    address: clean(input.address),
    weather: clean(input.weather),
    sunrise: clean(input.sunrise),
    sunset: clean(input.sunset),
    hospital: clean(input.hospital),
    scenes,
    banners: [...day.banners]
      .map(b => ({ label: b.label,
        position: Number.isFinite(b.position)
          ? Math.min(scenes.length, Math.max(0, Math.floor(b.position)))
          : scenes.length }))
      .sort((a, b) => a.position - b.position),
    castCalls,
    crewCalls: (input.crewCalls ?? []).map(c => ({
      name: c.name, role: c.role, callTime: clean(c.callTime) ?? generalCall,
    })),
    meals: (input.meals ?? []).map(m => ({ label: m.label, time: m.time })),
    notes: (Array.isArray(input.notes) ? input.notes : input.notes ? [input.notes] : [])
      .map(n => n.trim()).filter(Boolean),
    advanceSchedule: (input.advanceSchedule ?? []).map(n => n.trim()).filter(Boolean),
    totalEighths,
    totalEighthsLabel: formatEighths(totalEighths),
  };
}

// --- HTML rendering ----------------------------------------------------------
/** Escape text for safe interpolation into HTML (element + attribute). */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const esc = escapeHtml;

const CSS = `
  * { box-sizing: border-box; }
  body { font-family: Helvetica, Arial, sans-serif; margin: 24px; color: #111; font-size: 13px; }
  h1 { font-size: 22px; margin: 0 0 2px; text-transform: uppercase; letter-spacing: .04em; }
  h2 { font-size: 14px; margin: 20px 0 6px; text-transform: uppercase; letter-spacing: .06em;
       border-bottom: 2px solid #111; padding-bottom: 3px; }
  .sub { font-size: 14px; margin-bottom: 12px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 20px; }
  .grid div b { display: inline-block; min-width: 92px; text-transform: uppercase; font-size: 11px; color: #444; }
  table { border-collapse: collapse; width: 100%; margin-top: 4px; }
  th, td { border: 1px solid #999; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #eee; text-transform: uppercase; font-size: 11px; letter-spacing: .05em; }
  .banner td { background: #f5f5f5; font-weight: bold; text-align: center; }
  .total td { font-weight: bold; background: #eee; }
  ul { margin: 4px 0; padding-left: 18px; }
  @page { margin: 14mm; }
  @media print {
    body { margin: 0; }
    h2, table { break-inside: avoid; }
    th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;

/** Standalone print-ready HTML document. Every user string is escaped. */
export function renderCallSheetHtml(sheet: CallSheet): string {
  const info: [string, string | undefined][] = [
    ['General call', sheet.generalCall],
    ['Date', sheet.date],
    ['Location', sheet.location],
    ['Address', sheet.address],
    ['Weather', sheet.weather],
    ['Sunrise', sheet.sunrise],
    ['Sunset', sheet.sunset],
    ['Hospital', sheet.hospital],
  ];
  const infoHtml = info.filter(([, v]) => v)
    .map(([k, v]) => `<div><b>${esc(k)}</b> ${esc(v as string)}</div>`).join('\n      ');

  // Scene rows with banner strips interleaved at their strip positions.
  const rows: string[] = [];
  const banners = [...sheet.banners]
    .map(b => ({ ...b, position: Number.isFinite(b.position) ? b.position : Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.position - b.position);
  let bi = 0;
  const flushBanners = (upTo: number) => {
    while (bi < banners.length && banners[bi].position <= upTo)
      rows.push(`<tr class="banner"><td colspan="7">${esc(banners[bi++].label)}</td></tr>`);
  };
  sheet.scenes.forEach((s, i) => {
    flushBanners(i);
    rows.push('<tr>' +
      `<td>${esc(s.number)}</td><td>${esc(s.intExt)}</td><td>${esc(s.slugline)}</td>` +
      `<td>${esc(s.dayNight)}</td><td>${esc(s.eighthsLabel)}</td>` +
      `<td>${esc(s.cast.join(', '))}</td><td>${esc(s.description ?? '')}</td></tr>`);
  });
  flushBanners(Number.POSITIVE_INFINITY);
  rows.push(`<tr class="total"><td colspan="4">Total</td><td>${esc(sheet.totalEighthsLabel)}</td><td colspan="2">${sheet.scenes.length} scene(s)</td></tr>`);

  const section = (title: string, body: string) =>
    body ? `\n  <h2>${esc(title)}</h2>\n  ${body}` : '';
  const table = (heads: string[], bodyRows: string[]) =>
    `<table><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>` +
    `<tbody>${bodyRows.join('')}</tbody></table>`;

  const castHtml = sheet.castCalls.length ? table(
    ['Name', 'Character', 'Call', 'Makeup', 'Notes'],
    sheet.castCalls.map(c => '<tr>' +
      `<td>${esc(c.name)}</td><td>${esc(c.character ?? '')}</td><td>${esc(c.callTime)}</td>` +
      `<td>${esc(c.makeupTime ?? '')}</td><td>${esc(c.notes ?? '')}</td></tr>`)) : '';
  const crewHtml = sheet.crewCalls.length ? table(
    ['Name', 'Role', 'Call'],
    sheet.crewCalls.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.role)}</td><td>${esc(c.callTime)}</td></tr>`)) : '';
  const mealsHtml = sheet.meals.length ? table(
    ['Meal', 'Time'],
    sheet.meals.map(m => `<tr><td>${esc(m.label)}</td><td>${esc(m.time)}</td></tr>`)) : '';
  const list = (items: string[]) =>
    items.length ? `<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';

  const dayLine = [sheet.dayLabel, sheet.date].filter(Boolean).join(' — ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(sheet.productionTitle)} — Call Sheet — ${esc(sheet.dayLabel)}</title>
<style>${CSS}</style>
</head>
<body>
  <h1>${esc(sheet.productionTitle)}</h1>
  <div class="sub">Call Sheet · ${esc(dayLine)} · Day ${sheet.dayNumber}</div>
  <div class="grid">
      ${infoHtml}
  </div>
  <h2>Scenes</h2>
  ${table(['Sc.', 'Int/Ext', 'Slugline', 'D/N', 'Pages', 'Cast', 'Description'], rows)}${section('Cast Calls', castHtml)}${section('Crew Calls', crewHtml)}${section('Meals', mealsHtml)}${section('Notes', list(sheet.notes))}${section('Advance Schedule', list(sheet.advanceSchedule))}
</body>
</html>
`;
}

// --- Plain-text rendering ----------------------------------------------------
export function renderCallSheetText(sheet: CallSheet): string {
  const lines: string[] = [
    sheet.productionTitle.toUpperCase(),
    `CALL SHEET — ${sheet.dayLabel}${sheet.date ? ` — ${sheet.date}` : ''} (Day ${sheet.dayNumber})`,
    `General call: ${sheet.generalCall}`,
  ];
  const info: [string, string | undefined][] = [
    ['Location', sheet.location], ['Address', sheet.address],
    ['Weather', sheet.weather], ['Sunrise', sheet.sunrise],
    ['Sunset', sheet.sunset], ['Hospital', sheet.hospital],
  ];
  for (const [k, v] of info) if (v) lines.push(`${k}: ${v}`);

  lines.push('', 'SCENES');
  const banners = [...sheet.banners]
    .map(b => ({ ...b, position: Number.isFinite(b.position) ? b.position : Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.position - b.position);
  let bi = 0;
  const flushBanners = (upTo: number) => {
    while (bi < banners.length && banners[bi].position <= upTo)
      lines.push(`  --- ${banners[bi++].label} ---`);
  };
  sheet.scenes.forEach((s, i) => {
    flushBanners(i);
    lines.push(`  ${s.number}. ${s.slugline} [${s.dayNight}] ${s.eighthsLabel} pp.` +
      (s.cast.length ? ` Cast: ${s.cast.join(', ')}` : ''));
    if (s.description) lines.push(`     ${s.description}`);
  });
  flushBanners(Number.POSITIVE_INFINITY);
  lines.push(`  Total: ${sheet.totalEighthsLabel} pages, ${sheet.scenes.length} scene(s)`);

  if (sheet.castCalls.length) {
    lines.push('', 'CAST CALLS');
    for (const c of sheet.castCalls)
      lines.push(`  ${c.name}${c.character ? ` (${c.character})` : ''} — call ${c.callTime}` +
        (c.makeupTime ? `, makeup ${c.makeupTime}` : '') + (c.notes ? ` — ${c.notes}` : ''));
  }
  if (sheet.crewCalls.length) {
    lines.push('', 'CREW CALLS');
    for (const c of sheet.crewCalls) lines.push(`  ${c.name} — ${c.role} — call ${c.callTime}`);
  }
  if (sheet.meals.length) {
    lines.push('', 'MEALS');
    for (const m of sheet.meals) lines.push(`  ${m.label}: ${m.time}`);
  }
  if (sheet.notes.length) {
    lines.push('', 'NOTES');
    for (const n of sheet.notes) lines.push(`  - ${n}`);
  }
  if (sheet.advanceSchedule.length) {
    lines.push('', 'ADVANCE SCHEDULE');
    for (const a of sheet.advanceSchedule) lines.push(`  - ${a}`);
  }
  return lines.join('\n') + '\n';
}
