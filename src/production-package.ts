// Production package: what a festival submission, a CNC (Romanian film
// fund) dossier, or a sales-agent pack needs, checked against what the
// project actually has. Pure model + index renderers (Markdown / standalone
// HTML); assembling the real files is the caller's job.
//
// completenessPct is over REQUIRED items only — 100 means submittable for
// that profile, optional extras never hold the bar down. The all-items
// figure is reported alongside as overallCompletenessPct. missingRequired
// holds item keys (labels live on the items). Warnings are quality problems
// in material that IS present (or inconsistent flags); a simply-missing
// required item is not also a warning.
import { words } from './analytics.ts';

export type PackageProfile = 'festival' | 'cnc' | 'sales';
export type ScriptFormat = 'pdf' | 'fountain' | 'fdx';

/** Loose structural views of sibling modules — the real BreakdownSheet[]
 *  (breakdown.ts), Schedule (scheduling.ts) and Budget/Topsheet (budget.ts)
 *  satisfy these without this module importing them. */
export interface BreakdownLike { length: number; }
export interface ScheduleLike {
  days: readonly { strips?: readonly unknown[] }[];
  unscheduled?: readonly unknown[];
}
export interface BudgetLike {
  accounts?: readonly unknown[];
  baseCurrency?: string;
  /** Topsheet shape: pass topsheet(budget) to get the total derived. */
  grandTotal?: number;
  currency?: string;
}

export interface PackageInput {
  title: string;
  author?: string;
  director?: string;
  logline?: string;
  synopsis?: string;
  treatment?: string;
  directorStatement?: string;
  scriptFormats: ScriptFormat[];
  hasBreakdown: boolean;
  hasSchedule: boolean;
  hasBudget: boolean;
  budgetTotal?: number;
  currency?: string;
  cast: string[];
  locations: string[];
  runtimeMin?: number;
  language?: string;
  country?: string;
  contactEmail?: string;
  stillsCount?: number;
  posterReady?: boolean;
  subtitles?: string[]; // language codes/names, e.g. ['en', 'fr']
  /** Optional loose sources: when given they can only turn a flag ON and
   *  fill a missing budget total/currency (explicit fields win). */
  breakdown?: BreakdownLike | readonly unknown[];
  schedule?: ScheduleLike;
  budget?: BudgetLike;
}

export interface PackageItem {
  key: string;
  label: string;
  required: boolean;
  present: boolean;
  /** Human detail: "PDF, Fountain", "142 words", "3 stills", "missing". */
  detail: string;
}

export interface ProductionPackage {
  profile: PackageProfile;
  items: PackageItem[];
  /** Present required / total required, 0-100, one decimal. */
  completenessPct: number;
  /** Present / total over all items, 0-100, one decimal. */
  overallCompletenessPct: number;
  /** Keys of required items not present, in item order. */
  missingRequired: string[];
  warnings: string[];
}

/** Length/sanity thresholds, exported so the UI can quote the same numbers. */
export const PACKAGE_LIMITS = {
  loglineMaxWords: 50,
  loglineMinWords: 5,
  synopsisMinWords: 30,
  synopsisMaxWords: 500,
  festivalMinStills: 3,
  runtimeMaxMin: 300,
} as const;

const clean = (s: string | undefined): string => (s ?? '').trim();
const wordTotal = (s: string | undefined): number => words(s ?? '').length;
const round1 = (n: number): number => Math.round(n * 10) / 10;
const uniqueClean = (xs: readonly string[] | undefined): string[] =>
  [...new Set((xs ?? []).map(x => x.trim()).filter(Boolean))];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isValidEmail = (s: string | undefined): boolean =>
  EMAIL_RE.test(clean(s));

interface Resolved {
  formats: ScriptFormat[];
  unknownFormats: string[];
  hasBreakdown: boolean;
  hasSchedule: boolean;
  hasBudget: boolean;
  budgetTotal?: number;
  currency?: string;
  cast: string[];
  locations: string[];
  subtitles: string[];
}

function resolve(input: PackageInput): Resolved {
  const rawFormats = (input.scriptFormats ?? []) as readonly string[];
  const known: ScriptFormat[] = ['pdf', 'fountain', 'fdx'];
  const formats = known.filter(f => rawFormats.includes(f));
  const breakdownCount = Array.isArray(input.breakdown)
    ? input.breakdown.length : input.breakdown?.length ?? 0;
  const scheduledScenes = (input.schedule?.days ?? [])
    .reduce((a, d) => a + (d.strips?.length ?? 0), 0);
  return {
    formats,
    unknownFormats: rawFormats.filter(f => !known.includes(f as ScriptFormat)),
    hasBreakdown: input.hasBreakdown === true || breakdownCount > 0,
    // A schedule object with days but no strips is an empty shell, not a
    // schedule; the explicit flag still counts on its own.
    hasSchedule: input.hasSchedule === true || scheduledScenes > 0,
    hasBudget: input.hasBudget === true ||
      (input.budget?.accounts?.length ?? 0) > 0 ||
      input.budget?.grandTotal !== undefined,
    budgetTotal: input.budgetTotal ?? input.budget?.grandTotal,
    currency: clean(input.currency) || clean(input.budget?.currency) ||
      clean(input.budget?.baseCurrency) || undefined,
    cast: uniqueClean(input.cast),
    locations: uniqueClean(input.locations),
    subtitles: uniqueClean(input.subtitles),
  };
}

// --- Item catalog -------------------------------------------------------------
// Each entry knows how to judge itself; profiles pick keys + required flags.

type ItemDef = {
  label: string;
  judge: (input: PackageInput, r: Resolved) => { present: boolean; detail: string };
};
const textItem = (
  label: string, get: (i: PackageInput) => string | undefined,
): ItemDef => ({
  label,
  judge: input => {
    const n = wordTotal(get(input));
    return n > 0
      ? { present: true, detail: `${n} word${n === 1 ? '' : 's'}` }
      : { present: false, detail: 'missing' };
  },
});
const nameItem = (
  label: string, get: (i: PackageInput) => string | undefined,
): ItemDef => ({
  label,
  judge: input => clean(get(input))
    ? { present: true, detail: clean(get(input)) }
    : { present: false, detail: 'missing' },
});
const formatLabel = (f: ScriptFormat): string =>
  f === 'pdf' ? 'PDF' : f === 'fdx' ? 'FDX' : 'Fountain';

const CATALOG: Record<string, ItemDef> = {
  title: nameItem('Title', i => i.title),
  author: nameItem('Author', i => i.author),
  director: nameItem('Director', i => i.director),
  logline: textItem('Logline', i => i.logline),
  synopsis: textItem('Synopsis', i => i.synopsis),
  treatment: textItem('Treatment', i => i.treatment),
  'director-statement': textItem('Director statement', i => i.directorStatement),
  'script-pdf': {
    label: 'Script (PDF)',
    judge: (_i, r) => r.formats.includes('pdf')
      ? { present: true, detail: r.formats.map(formatLabel).join(', ') }
      : { present: false, detail: r.formats.length
          ? `only ${r.formats.map(formatLabel).join(', ')}` : 'missing' },
  },
  script: {
    label: 'Script',
    judge: (_i, r) => r.formats.length
      ? { present: true, detail: r.formats.map(formatLabel).join(', ') }
      : { present: false, detail: 'missing' },
  },
  'script-source': {
    label: 'Script source (Fountain/FDX)',
    judge: (_i, r) => {
      const src = r.formats.filter(f => f !== 'pdf');
      return src.length
        ? { present: true, detail: src.map(formatLabel).join(', ') }
        : { present: false, detail: 'missing' };
    },
  },
  breakdown: {
    label: 'Breakdown',
    judge: (_i, r) => ({ present: r.hasBreakdown,
      detail: r.hasBreakdown ? 'included' : 'missing' }),
  },
  schedule: {
    label: 'Shooting schedule',
    judge: (_i, r) => ({ present: r.hasSchedule,
      detail: r.hasSchedule ? 'included' : 'missing' }),
  },
  budget: {
    label: 'Budget topsheet',
    judge: (_i, r) => {
      if (!r.hasBudget) return { present: false, detail: 'missing' };
      const total = r.budgetTotal !== undefined && r.budgetTotal > 0
        ? `${r.budgetTotal}${r.currency ? ` ${r.currency}` : ''}`
        : 'total not stated';
      return { present: true, detail: total };
    },
  },
  cast: {
    label: 'Cast list',
    judge: (_i, r) => r.cast.length
      ? { present: true, detail: r.cast.join(', ') }
      : { present: false, detail: 'missing' },
  },
  locations: {
    label: 'Locations list',
    judge: (_i, r) => r.locations.length
      ? { present: true, detail: r.locations.join(', ') }
      : { present: false, detail: 'missing' },
  },
  stills: {
    label: 'Stills',
    judge: input => {
      const n = input.stillsCount ?? 0;
      return n > 0
        ? { present: true, detail: `${n} still${n === 1 ? '' : 's'}` }
        : { present: false, detail: 'missing' };
    },
  },
  poster: {
    label: 'Poster / key art',
    judge: input => ({ present: input.posterReady === true,
      detail: input.posterReady === true ? 'ready' : 'missing' }),
  },
  subtitles: {
    label: 'Subtitles',
    judge: (_i, r) => r.subtitles.length
      ? { present: true, detail: r.subtitles.join(', ') }
      : { present: false, detail: 'missing' },
  },
  contact: {
    label: 'Contact email',
    judge: input => isValidEmail(input.contactEmail)
      ? { present: true, detail: clean(input.contactEmail) }
      : { present: false, detail: clean(input.contactEmail)
          ? 'invalid email' : 'missing' },
  },
  runtime: {
    label: 'Runtime',
    judge: input => input.runtimeMin !== undefined && input.runtimeMin > 0
      ? { present: true, detail: `${input.runtimeMin} min` }
      : { present: false, detail: 'missing' },
  },
  language: nameItem('Language', i => i.language),
  country: nameItem('Country', i => i.country),
};

/** [key, required] per profile, in dossier order. */
const PROFILES: Record<PackageProfile, readonly (readonly [string, boolean])[]> = {
  festival: [
    ['title', true], ['director', false], ['logline', false],
    ['synopsis', true], ['director-statement', true], ['script-pdf', true],
    ['script-source', false], ['stills', true], ['poster', false],
    ['subtitles', true], ['runtime', false], ['language', false],
    ['country', false], ['contact', true],
  ],
  cnc: [
    ['title', true], ['author', false], ['director', false],
    ['logline', false], ['synopsis', true], ['treatment', true],
    ['director-statement', true], ['script', true], ['breakdown', false],
    ['schedule', true], ['budget', true], ['cast', true],
    ['locations', true], ['runtime', false], ['language', false],
    ['country', false], ['contact', true],
  ],
  sales: [
    ['title', true], ['director', false], ['logline', true],
    ['synopsis', true], ['director-statement', false], ['script-pdf', false],
    ['budget', true], ['cast', true], ['locations', false],
    ['stills', false], ['poster', true], ['subtitles', false],
    ['runtime', false], ['language', false], ['country', false],
    ['contact', false],
  ],
};

export const PACKAGE_PROFILES: readonly PackageProfile[] =
  ['festival', 'cnc', 'sales'];

// --- Validation warnings --------------------------------------------------------

function validate(
  input: PackageInput, profile: PackageProfile, r: Resolved,
): string[] {
  const w: string[] = [];
  const L = PACKAGE_LIMITS;
  if (!clean(input.title)) w.push('Title is empty.');
  if (clean(input.contactEmail) && !isValidEmail(input.contactEmail))
    w.push(`Contact email "${clean(input.contactEmail)}" does not look like a valid email address.`);
  const loglineWords = wordTotal(input.logline);
  if (loglineWords > L.loglineMaxWords)
    w.push(`Logline is ${loglineWords} words; keep it under ${L.loglineMaxWords}.`);
  else if (loglineWords > 0 && loglineWords < L.loglineMinWords)
    w.push(`Logline is only ${loglineWords} words; it may be too thin to sell the film.`);
  const synopsisWords = wordTotal(input.synopsis);
  if (synopsisWords > L.synopsisMaxWords)
    w.push(`Synopsis is ${synopsisWords} words; most dossiers want at most ${L.synopsisMaxWords} (about a page).`);
  else if (synopsisWords > 0 && synopsisWords < L.synopsisMinWords)
    w.push(`Synopsis is only ${synopsisWords} words; under ${L.synopsisMinWords} reads as a logline, not a synopsis.`);
  if (input.runtimeMin !== undefined &&
      (!(input.runtimeMin > 0) || input.runtimeMin > L.runtimeMaxMin))
    w.push(`Runtime of ${input.runtimeMin} min is implausible; check the estimate.`);
  if (r.hasBudget && !(r.budgetTotal !== undefined && r.budgetTotal > 0))
    w.push('Budget is included but no positive budget total is stated.');
  if (!r.hasBudget && r.budgetTotal !== undefined && r.budgetTotal > 0)
    w.push('A budget total is stated but no budget topsheet is included.');
  if (r.budgetTotal !== undefined && r.budgetTotal > 0 && !r.currency)
    w.push('Budget total has no currency.');
  if (profile === 'festival' && r.formats.length > 0 &&
      !r.formats.includes('pdf'))
    w.push(`Festival script must include a PDF; only ${r.formats.map(formatLabel).join(', ')} supplied.`);
  if (r.unknownFormats.length)
    w.push(`Unknown script format(s): ${r.unknownFormats.join(', ')}.`);
  const stills = input.stillsCount ?? 0;
  if (stills < 0) w.push(`Stills count is negative (${stills}).`);
  else if (profile === 'festival' && stills > 0 && stills < L.festivalMinStills)
    w.push(`Only ${stills} still${stills === 1 ? '' : 's'}; festivals usually ask for at least ${L.festivalMinStills}.`);
  const dupes = (xs: readonly string[] | undefined): boolean => {
    const cleaned = (xs ?? []).map(x => x.trim()).filter(Boolean);
    return cleaned.length !== new Set(cleaned).size;
  };
  if (dupes(input.cast)) w.push('Cast list contains duplicates.');
  if (dupes(input.locations)) w.push('Locations list contains duplicates.');
  if (dupes(input.subtitles)) w.push('Subtitle list contains duplicates.');
  return w;
}

/**
 * Check `input` against a profile. Festival wants a PDF script, synopsis,
 * director statement, stills, subtitles and a contact; CNC wants treatment,
 * budget topsheet, schedule, cast/locations, director statement and the
 * script; sales wants logline, synopsis, budget, cast and poster.
 */
export function buildProductionPackage(
  input: PackageInput,
  profile: PackageProfile,
): ProductionPackage {
  const spec = Object.prototype.hasOwnProperty.call(PROFILES, profile)
    ? PROFILES[profile] : undefined;
  if (!spec) throw new RangeError(`unknown package profile: ${profile}`);
  const r = resolve(input);
  const items: PackageItem[] = spec.map(([key, required]) => ({
    key, label: CATALOG[key].label, required,
    ...CATALOG[key].judge(input, r),
  }));
  const requiredItems = items.filter(i => i.required);
  const pct = (xs: PackageItem[]): number => xs.length
    ? round1(xs.filter(i => i.present).length / xs.length * 100) : 100;
  return {
    profile,
    items,
    completenessPct: pct(requiredItems),
    overallCompletenessPct: pct(items),
    missingRequired: requiredItems.filter(i => !i.present).map(i => i.key),
    warnings: validate(input, profile, r),
  };
}

// --- Index renderers ------------------------------------------------------------

const PROFILE_LABEL: Record<PackageProfile, string> = {
  festival: 'Festival submission',
  cnc: 'CNC dossier',
  sales: 'Sales package',
};

function metaLines(input: PackageInput): [string, string][] {
  const rows: [string, string][] = [];
  const add = (label: string, value: string | undefined): void => {
    if (clean(value)) rows.push([label, clean(value)]);
  };
  add('Author', input.author);
  add('Director', input.director);
  add('Logline', input.logline);
  if (input.runtimeMin !== undefined && input.runtimeMin > 0)
    rows.push(['Runtime', `${input.runtimeMin} min`]);
  add('Language', input.language);
  add('Country', input.country);
  add('Contact', input.contactEmail);
  return rows;
}

const mdCell = (s: string): string =>
  s.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');

/** Markdown package index: checklist table, missing-required, warnings. */
export function renderPackageIndexMarkdown(
  pkg: ProductionPackage,
  input: PackageInput,
): string {
  const lines: string[] = [
    `# ${mdCell(clean(input.title) || 'Untitled')} — ${PROFILE_LABEL[pkg.profile]} package`,
    '',
    `Completeness: **${pkg.completenessPct}%** of required items ` +
      `(${pkg.overallCompletenessPct}% overall)`,
    '',
  ];
  for (const [label, value] of metaLines(input))
    lines.push(`- **${label}:** ${mdCell(value)}`);
  if (metaLines(input).length) lines.push('');
  lines.push('| | Item | Required | Detail |', '|---|---|---|---|');
  for (const item of pkg.items)
    lines.push(`| ${item.present ? '✓' : '✗'} | ${mdCell(item.label)} | ` +
      `${item.required ? 'yes' : 'no'} | ${mdCell(item.detail)} |`);
  if (pkg.missingRequired.length) {
    const labels = pkg.missingRequired.map(key =>
      pkg.items.find(i => i.key === key)?.label ?? key);
    lines.push('', '## Missing required', '',
      ...labels.map(l => `- ${mdCell(l)}`));
  }
  if (pkg.warnings.length)
    lines.push('', '## Warnings', '', ...pkg.warnings.map(w => `- ${mdCell(w)}`));
  return lines.join('\n') + '\n';
}

export const escapeHtml = (s: string): string => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Standalone HTML package index (inline CSS, no scripts, all text escaped). */
export function renderPackageIndexHtml(
  pkg: ProductionPackage,
  input: PackageInput,
): string {
  const title = clean(input.title) || 'Untitled';
  const meta = metaLines(input)
    .map(([l, v]) => `      <dt>${escapeHtml(l)}</dt><dd>${escapeHtml(v)}</dd>`)
    .join('\n');
  const rows = pkg.items.map(item =>
    `      <tr class="${item.present ? 'present' : 'missing'}">` +
    `<td>${item.present ? '✓' : '✗'}</td><td>${escapeHtml(item.label)}</td>` +
    `<td>${item.required ? 'yes' : 'no'}</td><td>${escapeHtml(item.detail)}</td></tr>`)
    .join('\n');
  const missing = pkg.missingRequired.length
    ? `\n    <h2>Missing required</h2>\n    <ul>\n${pkg.missingRequired
        .map(key => `      <li>${escapeHtml(
          pkg.items.find(i => i.key === key)?.label ?? key)}</li>`)
        .join('\n')}\n    </ul>`
    : '';
  const warnings = pkg.warnings.length
    ? `\n    <h2>Warnings</h2>\n    <ul>\n${pkg.warnings
        .map(w => `      <li>${escapeHtml(w)}</li>`).join('\n')}\n    </ul>`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)} — ${PROFILE_LABEL[pkg.profile]} package</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 44rem;
    padding: 0 1rem; line-height: 1.45; color: #1a1a1a; background: #fff; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #ccc; padding: .35rem .6rem; text-align: left; }
  tr.missing td { color: #8a1c1c; }
  dt { font-weight: 600; float: left; clear: left; width: 7rem; }
  dd { margin: 0 0 .25rem 7.5rem; }
  @media (prefers-color-scheme: dark) {
    body { color: #eee; background: #161616; }
    th, td { border-color: #444; }
    tr.missing td { color: #ff9c9c; }
  }
</style>
</head>
<body>
  <h1>${escapeHtml(title)} — ${PROFILE_LABEL[pkg.profile]} package</h1>
  <p>Completeness: <strong>${pkg.completenessPct}%</strong> of required items
    (${pkg.overallCompletenessPct}% overall)</p>
${meta ? `  <dl>\n${meta}\n  </dl>\n` : ''}  <table>
    <thead><tr><th></th><th>Item</th><th>Required</th><th>Detail</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>${missing}${warnings}
</body>
</html>
`;
}
