// P4: production budget — accounts/items, fringe, contingency, currency
// conversion, topsheet rollup, schedule-driven auto-suggestions, CSV export.
//
// Pure and deterministic: no Date.now(), no randomness; suggested ids are
// derived from account codes. Money is rounded to 2dp at every rollup
// boundary (item subtotal, converted subtotal, per-item fringe, account
// and category totals, contingency, grand total) so the topsheet always
// foots exactly: aboveLine + belowLine + post + other = subtotal + fringe,
// and grandTotal = subtotal + fringe + contingency.
//
// Currency model: a Budget has one baseCurrency; every figure on the
// topsheet is in that currency. `exchangeRates` maps a foreign currency
// code to how many units of BASE currency one unit of the foreign
// currency buys — e.g. base USD with { EUR: 1.08 } means €1 = $1.08, so a
// €100 item contributes $108. There is no live FX lookup; rates are
// caller-supplied and a missing rate is an error (see convert()).

/** ISO-style currency code, e.g. "USD", "EUR", "RON". Free-form string. */
export type Currency = string;

export type BudgetCategory = 'above-line' | 'below-line' | 'post' | 'other';

export interface BudgetItem {
  id: string;
  /** Owning account id, when the item is stored flat / suggested. */
  accountId?: string;
  description: string;
  quantity: number;
  /** Billing unit label: "day", "week", "flat", "each", … */
  unit: string;
  /** Price per unit, in `currency`. May be negative for credits/rebates. */
  rate: number;
  currency: Currency;
  /** Payroll fringe / employer charges for this item, in percent.
   *  Falls back to Budget.fringePctDefault, then 0. */
  fringePct?: number;
  notes?: string;
}

export interface BudgetAccount {
  id: string;
  /** Chart-of-accounts code, e.g. "1100" (cast), "2100" (post). */
  code: string;
  name: string;
  category: BudgetCategory;
  items: BudgetItem[];
}

export interface Budget {
  id: string;
  title: string;
  baseCurrency: Currency;
  accounts: BudgetAccount[];
  /** Contingency percent, applied to (subtotal + fringe). */
  contingencyPct: number;
  /** Default fringe percent for items without their own fringePct. */
  fringePctDefault?: number;
  /** Foreign currency -> units of baseCurrency per 1 unit foreign. */
  exchangeRates?: Record<string, number>;
}

/** Round to 2 decimal places, half away from zero. The epsilon guards
 *  against binary representation error (2.675 * 100 = 267.49999…). */
export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount))
    throw new RangeError(`amount must be finite, got ${amount}`);
  const sign = amount < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(amount) * 100 + 1e-9) / 100;
}

function requireFinite(value: number, what: string): number {
  if (!Number.isFinite(value))
    throw new RangeError(`${what} must be a finite number, got ${value}`);
  return value;
}

function requirePct(value: number, what: string): number {
  requireFinite(value, what);
  if (value < 0) throw new RangeError(`${what} must not be negative, got ${value}`);
  return value;
}

/** quantity × rate, in the item's own currency, rounded to 2dp. */
export function itemSubtotal(item: BudgetItem): number {
  requireFinite(item.quantity, `quantity of "${item.description}"`);
  requireFinite(item.rate, `rate of "${item.description}"`);
  return roundMoney(item.quantity * item.rate);
}

/**
 * Convert `amount` from one currency to another.
 *
 * `rates` follows the Budget convention: each entry is units of the
 * (common) base currency per 1 unit of the keyed currency. That supports
 * all three directions without naming the base explicitly:
 *   foreign -> base:  rates[from] set, rates[to] unset  => amount × rates[from]
 *   base -> foreign:  rates[to] set, rates[from] unset  => amount ÷ rates[to]
 *   foreign -> foreign (cross): both set => amount × rates[from] ÷ rates[to]
 * Same-currency conversion is the identity and needs no rate.
 * A missing (or non-positive) rate THROWS — silently treating an unknown
 * currency as 1:1 would corrupt the topsheet, so callers must supply it.
 * The result is rounded to 2dp.
 */
export function convert(
  amount: number, from: Currency, to: Currency,
  rates: Record<string, number> = {},
): number {
  requireFinite(amount, 'amount');
  if (from === to) return roundMoney(amount);
  const fromRate = Object.prototype.hasOwnProperty.call(rates, from)
    ? rates[from] : undefined;
  const toRate = Object.prototype.hasOwnProperty.call(rates, to)
    ? rates[to] : undefined;
  for (const [code, rate] of [[from, fromRate], [to, toRate]] as const)
    if (rate !== undefined && !(Number.isFinite(rate) && rate > 0))
      throw new RangeError(`exchange rate for ${code} must be positive, got ${rate}`);
  if (fromRate !== undefined && toRate !== undefined)
    return roundMoney(amount * fromRate / toRate);
  if (fromRate !== undefined) return roundMoney(amount * fromRate);
  if (toRate !== undefined) return roundMoney(amount / toRate);
  throw new RangeError(
    `missing exchange rate to convert ${from} -> ${to}: ` +
    `add exchangeRates["${from}"] (units of ${to} per 1 ${from}) to the budget`);
}

/** Conversion/fringe context for account-level rollups. A whole Budget
 *  satisfies this shape, so accountTotal(account, budget) just works. */
export interface BudgetContext {
  baseCurrency?: Currency;
  exchangeRates?: Record<string, number>;
  fringePctDefault?: number;
}

export interface MoneyBreakdown {
  /** Sum of converted item subtotals, before fringe. */
  subtotal: number;
  fringe: number;
  /** subtotal + fringe. */
  total: number;
}

/** Effective fringe percent for an item: its own, else the budget
 *  default, else 0. */
export function effectiveFringePct(item: BudgetItem, ctx: BudgetContext = {}): number {
  return requirePct(item.fringePct ?? ctx.fringePctDefault ?? 0,
    `fringePct of "${item.description}"`);
}

/** Per-item figures in base currency: converted subtotal and its fringe. */
function itemBreakdown(
  item: BudgetItem, baseCurrency: Currency, ctx: BudgetContext,
): MoneyBreakdown {
  const subtotal = convert(
    itemSubtotal(item), item.currency, baseCurrency, ctx.exchangeRates ?? {});
  const fringe = roundMoney(subtotal * effectiveFringePct(item, ctx) / 100);
  return { subtotal, fringe, total: roundMoney(subtotal + fringe) };
}

/**
 * Roll one account up into base currency. Without a context the base
 * currency is taken from the account's first item ("USD" when empty) and
 * no fringe default applies — pass the Budget as context for real use.
 */
export function accountBreakdown(
  account: BudgetAccount, ctx: BudgetContext = {},
): MoneyBreakdown {
  const baseCurrency = ctx.baseCurrency ?? account.items[0]?.currency ?? 'USD';
  let subtotal = 0, fringe = 0;
  for (const item of account.items) {
    const b = itemBreakdown(item, baseCurrency, ctx);
    subtotal += b.subtotal;
    fringe += b.fringe;
  }
  subtotal = roundMoney(subtotal);
  fringe = roundMoney(fringe);
  return { subtotal, fringe, total: roundMoney(subtotal + fringe) };
}

/** Account total including fringe, in base currency. */
export function accountTotal(account: BudgetAccount, ctx: BudgetContext = {}): number {
  return accountBreakdown(account, ctx).total;
}

const CATEGORIES: BudgetCategory[] = ['above-line', 'below-line', 'post', 'other'];

/** Subtotal/fringe/total per category, in base currency. Every category
 *  key is always present (zeros when the budget has no such account). */
export function categoryTotals(
  budget: Budget,
): Record<BudgetCategory, MoneyBreakdown> {
  const out = Object.fromEntries(
    CATEGORIES.map(c => [c, { subtotal: 0, fringe: 0, total: 0 }]),
  ) as Record<BudgetCategory, MoneyBreakdown>;
  for (const account of budget.accounts) {
    const b = accountBreakdown(account, budget);
    // Unknown/hostile category ('__proto__') must not reach Object.prototype.
    const bucket = CATEGORIES.includes(account.category)
      ? out[account.category] : out.other;
    bucket.subtotal = roundMoney(bucket.subtotal + b.subtotal);
    bucket.fringe = roundMoney(bucket.fringe + b.fringe);
    bucket.total = roundMoney(bucket.subtotal + bucket.fringe);
  }
  return out;
}

export interface TopsheetRow extends MoneyBreakdown {
  accountId: string;
  code: string;
  name: string;
  category: BudgetCategory;
}

export interface Topsheet {
  rows: TopsheetRow[];
  /** Category totals INCLUDING fringe. */
  aboveLine: number;
  belowLine: number;
  post: number;
  other: number;
  /** All accounts, before fringe. */
  subtotal: number;
  fringeTotal: number;
  /** contingencyPct applied to (subtotal + fringeTotal). */
  contingency: number;
  grandTotal: number;
  currency: Currency;
}

/** The one-page budget summary. All figures in budget.baseCurrency. */
export function topsheet(budget: Budget): Topsheet {
  requirePct(budget.contingencyPct, 'contingencyPct');
  const rows: TopsheetRow[] = budget.accounts.map(account => ({
    accountId: account.id,
    code: account.code,
    name: account.name,
    category: account.category,
    ...accountBreakdown(account, budget),
  }));
  const cats = categoryTotals(budget);
  const subtotal = roundMoney(rows.reduce((n, r) => n + r.subtotal, 0));
  const fringeTotal = roundMoney(rows.reduce((n, r) => n + r.fringe, 0));
  const contingency = roundMoney(
    (subtotal + fringeTotal) * budget.contingencyPct / 100);
  return {
    rows,
    aboveLine: cats['above-line'].total,
    belowLine: cats['below-line'].total,
    post: cats.post.total,
    other: cats.other.total,
    subtotal,
    fringeTotal,
    contingency,
    grandTotal: roundMoney(subtotal + fringeTotal + contingency),
    currency: budget.baseCurrency,
  };
}

// --- Auto-suggestions from a schedule ---------------------------------------

/** Minimal structural view of scheduling.ts's Schedule — the real Schedule
 *  type satisfies this, and tests/callers can pass a plain object. Only
 *  scheduled days count; unscheduled strips are ignored. */
export interface ScheduleLike {
  days: readonly {
    strips: readonly { cast: readonly string[]; location?: string }[];
  }[];
}

/** Placeholder day/flat rates in the suggestion currency. These are
 *  starting points for the user to edit, NOT union or market rates. */
export interface RateCard {
  castDayRate: number;
  /** Whole crew (all departments) per shooting day. */
  crewDayRate: number;
  locationDayRate: number;
  equipmentDayRate: number;
  cateringDayRate: number;
  editingFlat: number;
  soundFlat: number;
  colorFlat: number;
}

export const DEFAULT_RATE_CARD: RateCard = {
  castDayRate: 500,
  crewDayRate: 2500,
  locationDayRate: 750,
  equipmentDayRate: 1000,
  cateringDayRate: 350,
  editingFlat: 5000,
  soundFlat: 2500,
  colorFlat: 2500,
};

export interface SuggestBudgetInput {
  schedule?: ScheduleLike;
  /** Extra cast names. Anyone not found in the schedule is assumed to
   *  work every shooting day (or 1 day when no day count is known). */
  cast?: string[];
  /** Extra location names. Ones not found in the schedule get 1 day. */
  locations?: string[];
  /** Overrides the schedule's day count for per-day items. Cast work
   *  days still come from the schedule itself. */
  shootingDays?: number;
  rates?: Partial<RateCard>;
  /** Currency stamped on every suggested item. Default "USD". */
  currency?: Currency;
  /** Prefix for deterministic account/item ids. Default "suggested". */
  idPrefix?: string;
}

/**
 * Suggest starter budget accounts from a schedule and/or plain cast and
 * location lists:
 *   1100 Cast (above-line)      — one item per cast member, quantity =
 *                                 work days (days they appear in the
 *                                 schedule, DOOD-style)
 *   1200 Crew (below-line)      — per shooting day
 *   1300 Locations (below-line) — one item per unique location, quantity
 *                                 = days shot there
 *   1400 Equipment (below-line) — per shooting day
 *   1500 Catering (below-line)  — per shooting day
 *   2100 Post-production (post) — editing / sound / color flat items
 * Accounts with nothing to suggest are omitted (post is always present).
 * Every item's notes start with "auto-suggested" and state the basis, so
 * suggested lines are never mistaken for negotiated figures. Fringe is
 * left unset so the budget's fringePctDefault applies.
 */
export function suggestBudgetItems(input: SuggestBudgetInput = {}): BudgetAccount[] {
  const rates: RateCard = { ...DEFAULT_RATE_CARD, ...input.rates };
  for (const [key, value] of Object.entries(rates))
    requireFinite(value, `rates.${key}`);
  const currency = input.currency ?? 'USD';
  const prefix = input.idPrefix ?? 'suggested';
  const days = input.schedule?.days ?? [];
  const shootingDays = input.shootingDays ?? days.length;
  requireFinite(shootingDays, 'shootingDays');
  if (shootingDays < 0)
    throw new RangeError(`shootingDays must not be negative, got ${shootingDays}`);

  // Work days per cast member / shoot days per location, first-appearance
  // order preserved for deterministic output.
  const castDays = new Map<string, number>();
  const locationDays = new Map<string, number>();
  for (const day of days) {
    const castToday = new Set<string>();
    const locationsToday = new Set<string>();
    for (const strip of day.strips) {
      for (const name of strip.cast) if (name.trim()) castToday.add(name);
      if (strip.location?.trim()) locationsToday.add(strip.location);
    }
    for (const name of castToday) castDays.set(name, (castDays.get(name) ?? 0) + 1);
    for (const loc of locationsToday)
      locationDays.set(loc, (locationDays.get(loc) ?? 0) + 1);
  }
  for (const name of input.cast ?? [])
    if (name.trim() && !castDays.has(name))
      castDays.set(name, shootingDays > 0 ? shootingDays : 1);
  for (const loc of input.locations ?? [])
    if (loc.trim() && !locationDays.has(loc)) locationDays.set(loc, 1);

  const accounts: BudgetAccount[] = [];
  const addAccount = (
    code: string, name: string, category: BudgetCategory,
    items: Omit<BudgetItem, 'id' | 'accountId' | 'currency'>[],
  ) => {
    if (items.length === 0) return;
    const accountId = `${prefix}-${code}`;
    accounts.push({
      id: accountId, code, name, category,
      items: items.map((item, i) => ({
        ...item, id: `${accountId}-${i + 1}`, accountId, currency,
      })),
    });
  };
  const suggested = (basis: string) => `auto-suggested: ${basis}; edit rate before use.`;

  addAccount('1100', 'Cast', 'above-line',
    [...castDays].map(([name, workDays]) => ({
      description: `Cast — ${name}`,
      quantity: workDays, unit: 'day', rate: rates.castDayRate,
      notes: suggested(days.length
        ? `${workDays} work day(s) counted from the schedule`
        : `assumed ${workDays} day(s); no schedule supplied`),
    })));

  if (shootingDays > 0) {
    addAccount('1200', 'Crew', 'below-line', [{
      description: 'Crew (all departments)',
      quantity: shootingDays, unit: 'day', rate: rates.crewDayRate,
      notes: suggested(`${shootingDays} shooting day(s)`),
    }]);
  }

  addAccount('1300', 'Locations', 'below-line',
    [...locationDays].map(([loc, locDays]) => ({
      description: `Location fee — ${loc}`,
      quantity: locDays, unit: 'day', rate: rates.locationDayRate,
      notes: suggested(days.length
        ? `${locDays} day(s) at this location in the schedule`
        : '1 day assumed; no schedule supplied'),
    })));

  if (shootingDays > 0) {
    addAccount('1400', 'Equipment', 'below-line', [{
      description: 'Camera, lighting & grip package',
      quantity: shootingDays, unit: 'day', rate: rates.equipmentDayRate,
      notes: suggested(`${shootingDays} shooting day(s)`),
    }]);
    addAccount('1500', 'Catering & Craft Services', 'below-line', [{
      description: 'Catering & craft services',
      quantity: shootingDays, unit: 'day', rate: rates.cateringDayRate,
      notes: suggested(`${shootingDays} shooting day(s)`),
    }]);
  }

  addAccount('2100', 'Post-Production', 'post', [
    { description: 'Editing', quantity: 1, unit: 'flat', rate: rates.editingFlat,
      notes: suggested('flat post allowance') },
    { description: 'Sound design & mix', quantity: 1, unit: 'flat', rate: rates.soundFlat,
      notes: suggested('flat post allowance') },
    { description: 'Color grade', quantity: 1, unit: 'flat', rate: rates.colorFlat,
      notes: suggested('flat post allowance') },
  ]);

  return accounts;
}

// --- CSV export --------------------------------------------------------------
// RFC-4180 quoting, CRLF line endings, UTF-8 BOM so Excel reads diacritics
// (same convention as scheduling.ts).
const csvCell = (v: string | number | undefined) => {
  let s = String(v ?? '');
  // Formula injection: a text cell starting (after blanks) with = + - @
  // or a tab/CR is executed by Excel/Sheets; prefix with an apostrophe.
  if (typeof v === 'string' && /^[ \t\r]*[=+\-@\t\r|%]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const money = (n: number) => n.toFixed(2);

/**
 * Budget as CSV: a TOPSHEET section (one row per account plus category /
 * contingency / grand-total summary rows) followed by a DETAIL section
 * (one row per item, with converted subtotal/fringe/total in base
 * currency). Money columns are formatted to 2dp.
 */
export function budgetCsv(budget: Budget): string {
  const sheet = topsheet(budget);
  const rows: (string | number | undefined)[][] = [
    ['Budget', budget.title, 'Base currency', budget.baseCurrency],
    [],
    ['TOPSHEET'],
    ['Code', 'Account', 'Category', 'Subtotal', 'Fringe', 'Total', 'Currency'],
    ...sheet.rows.map(r => [
      r.code, r.name, r.category, money(r.subtotal), money(r.fringe),
      money(r.total), sheet.currency,
    ]),
    ['', 'Above-the-line total', 'above-line', '', '', money(sheet.aboveLine), sheet.currency],
    ['', 'Below-the-line total', 'below-line', '', '', money(sheet.belowLine), sheet.currency],
    ['', 'Post total', 'post', '', '', money(sheet.post), sheet.currency],
    ['', 'Other total', 'other', '', '', money(sheet.other), sheet.currency],
    ['', 'Subtotal (before fringe)', '', money(sheet.subtotal), '', '', sheet.currency],
    ['', 'Fringe total', '', '', money(sheet.fringeTotal), '', sheet.currency],
    ['', `Contingency (${budget.contingencyPct}%)`, '', '', '', money(sheet.contingency), sheet.currency],
    ['', 'GRAND TOTAL', '', '', '', money(sheet.grandTotal), sheet.currency],
    [],
    ['DETAIL'],
    ['Code', 'Account', 'Description', 'Quantity', 'Unit', 'Rate', 'Currency',
     `Subtotal (${sheet.currency})`, 'Fringe %', `Fringe (${sheet.currency})`,
     `Total (${sheet.currency})`, 'Notes'],
  ];
  for (const account of budget.accounts)
    for (const item of account.items) {
      const b = itemBreakdown(item, budget.baseCurrency, budget);
      rows.push([
        account.code, account.name, item.description, item.quantity, item.unit,
        item.rate, item.currency, money(b.subtotal),
        effectiveFringePct(item, budget), money(b.fringe), money(b.total),
        item.notes,
      ]);
    }
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
