// P4: templates + budget. Run: node --test tests/p4-templates-budget.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEMPLATES, TEMPLATE_IDS, listTemplates, getTemplate, instantiateTemplate,
} from '../src/templates.ts';
import type { TemplateId } from '../src/templates.ts';
import { PAGE_SPECS } from '../src/pagination.ts';
import {
  roundMoney, itemSubtotal, convert, accountTotal, accountBreakdown,
  categoryTotals, topsheet, suggestBudgetItems, budgetCsv, DEFAULT_RATE_CARD,
} from '../src/budget.ts';
import type { Budget } from '../src/budget.ts';

const VALID_KINDS = new Set([
  'sceneHeading', 'action', 'character', 'parenthetical', 'dialogue',
  'dualDialogue', 'transition', 'shot', 'centered', 'lyric',
  'section', 'synopsis', 'pageBreak', 'note', 'boneyard',
]);

// --- Templates ---------------------------------------------------------------

test('templates: all 7 present, listed in canonical order', () => {
  assert.deepEqual(TEMPLATE_IDS,
    ['feature', 'short', 'tv-hour', 'tv-half-hour', 'sitcom-multicam', 'stage', 'comic']);
  assert.equal(Object.keys(TEMPLATES).length, 7);
  assert.deepEqual(listTemplates().map(t => t.id), TEMPLATE_IDS);
  for (const id of TEMPLATE_IDS) assert.equal(getTemplate(id).id, id);
  assert.throws(() => getTemplate('novel' as TemplateId), /unknown template id/);
});

test('templates: invariants hold for every template', () => {
  for (const t of listTemplates()) {
    assert.ok(t.name && t.description, t.id);
    assert.ok(t.targetPages.min > 0 && t.targetPages.min <= t.targetPages.max, t.id);
    assert.ok(t.targetRuntimeMin.min > 0
      && t.targetRuntimeMin.min <= t.targetRuntimeMin.max, t.id);
    assert.ok(t.linesPerPage > 0, t.id);
    // Beats: non-empty, unique ids, page targets non-decreasing (ordered).
    assert.ok(t.structureBeats.length >= 4, t.id);
    assert.equal(new Set(t.structureBeats.map(b => b.id)).size,
      t.structureBeats.length, t.id);
    const targets = t.structureBeats.map(b => b.pageTarget).filter(p => p !== undefined);
    assert.deepEqual(targets, [...targets].sort((a, b) => a! - b!), t.id);
    for (const b of t.structureBeats) assert.ok(b.title && b.act && b.synopsis, t.id);
    // Starter nodes use valid kinds and carry text.
    assert.ok(t.starterNodes.length >= 4, t.id);
    for (const s of t.starterNodes) {
      assert.ok(VALID_KINDS.has(s.kind), `${t.id}: ${s.kind}`);
      assert.ok(s.text.trim().length > 0, t.id);
    }
    // Element margins fit inside the page width, leaving printable room.
    const width = PAGE_SPECS[t.pageSize].widthIn;
    assert.ok(Object.keys(t.elements).length >= 5, t.id);
    for (const [kind, fmt] of Object.entries(t.elements)) {
      assert.ok(VALID_KINDS.has(kind), `${t.id}: ${kind}`);
      assert.ok(fmt!.leftIn >= 0 && fmt!.rightIn >= 0, `${t.id} ${kind}`);
      assert.ok(fmt!.leftIn + fmt!.rightIn < width, `${t.id} ${kind} margins`);
    }
    assert.ok(t.titlePageDefaults.title && t.titlePageDefaults.author, t.id);
  }
});

test('templates: medium-specific structure', () => {
  const feature = getTemplate('feature');
  assert.equal(feature.structureBeats.length, 8);
  assert.deepEqual([...new Set(feature.structureBeats.map(b => b.act))],
    ['Act 1', 'Act 2', 'Act 3']);
  assert.ok(feature.targetPages.min >= 90);

  const tvHour = getTemplate('tv-hour');
  assert.equal(tvHour.structureBeats[0].act, 'Teaser');
  assert.ok(tvHour.structureBeats.some(b => b.act === 'Act 4'));

  const sitcom = getTemplate('sitcom-multicam');
  assert.equal(sitcom.structureBeats[0].act, 'Cold Open');
  assert.equal(sitcom.structureBeats.at(-1)!.act, 'Tag');
  // Double-spaced dialogue: fewer lines per page, wider dialogue block.
  assert.ok(sitcom.linesPerPage < feature.linesPerPage);
  assert.equal(sitcom.elements.dialogue!.lineSpacing, 2);
  const block = (t: typeof feature) =>
    t.elements.dialogue!.leftIn + t.elements.dialogue!.rightIn;
  assert.ok(block(sitcom) < block(feature), 'sitcom dialogue is wider');

  const stage = getTemplate('stage');
  assert.equal(stage.elements.character!.alignment, 'center');
  assert.ok(block(stage) < block(feature), 'stage dialogue is full-width');
  assert.equal(stage.elements.action!.italic, true);

  const comic = getTemplate('comic');
  assert.ok(comic.elements.shot && comic.elements.centered);
  assert.match(comic.elements.shot!.note!, /PANEL/);
  assert.match(comic.elements.centered!.note!, /Caption/);
  assert.ok(comic.starterNodes.some(s => s.kind === 'shot' && /PANEL/.test(s.text)));
  assert.ok(comic.starterNodes.some(s => s.kind === 'centered'));
  assert.match(comic.starterNodes[0].text, /^PAGE ONE/);
});

test('instantiateTemplate: deterministic ids, overrides, isolation', () => {
  const a = instantiateTemplate('feature', { title: 'My Film', author: 'Fredy' });
  assert.equal(a.template.id, 'feature');
  assert.equal(a.titlePage.title, 'My Film');
  assert.equal(a.titlePage.author, 'Fredy');
  assert.deepEqual(a.nodes.map(n => n.id),
    a.nodes.map((_, i) => `feature-${i + 1}`));
  assert.equal(a.nodes[0].kind, 'transition');
  assert.equal(a.nodes[0].text, 'FADE IN:');
  assert.ok(a.nodes.some(n => n.kind === 'sceneHeading' && n.text.startsWith('INT.')));
  assert.equal(a.beats.length, 8);

  const b = instantiateTemplate('tv-hour', { idPrefix: 'ep101' });
  assert.equal(b.nodes[0].id, 'ep101-1');
  assert.equal(b.nodes[0].kind, 'section');
  assert.equal((b.nodes[0] as { depth?: number }).depth, 1);

  // Deterministic: same call, deep-equal result.
  assert.deepEqual(instantiateTemplate('comic'), instantiateTemplate('comic'));

  // Mutating an instance never touches the shared template definitions.
  a.titlePage.title = 'Changed';
  a.beats[0].title = 'Changed';
  a.nodes[0].text = 'Changed';
  const fresh = instantiateTemplate('feature');
  assert.equal(fresh.titlePage.title, 'UNTITLED FEATURE');
  assert.notEqual(fresh.beats[0].title, 'Changed');
  assert.equal(fresh.nodes[0].text, 'FADE IN:');
  assert.throws(() => instantiateTemplate('nope' as TemplateId), /unknown template/);
});

// --- Budget math ---------------------------------------------------------------

const budget: Budget = {
  id: 'b1', title: 'Test Production', baseCurrency: 'USD',
  contingencyPct: 10, fringePctDefault: 20, exchangeRates: { EUR: 1.08 },
  accounts: [
    { id: 'a1100', code: '1100', name: 'Cast', category: 'above-line', items: [
      { id: 'i1', description: 'Lead actor', quantity: 2, unit: 'day',
        rate: 1000, currency: 'USD', fringePct: 25 },
      { id: 'i2', description: 'Supporting (EU contract)', quantity: 1, unit: 'flat',
        rate: 100, currency: 'EUR' }, // fringe falls back to the 20% default
    ] },
    { id: 'a1200', code: '1200', name: 'Crew', category: 'below-line', items: [
      { id: 'i3', description: 'Crew', quantity: 3, unit: 'day',
        rate: 500, currency: 'USD', fringePct: 0 },
    ] },
    { id: 'a2100', code: '2100', name: 'Post', category: 'post', items: [
      { id: 'i4', description: 'Edit', quantity: 1, unit: 'flat',
        rate: 2000, currency: 'USD', fringePct: 0 },
    ] },
    { id: 'a3000', code: '3000', name: 'Insurance', category: 'other', items: [
      { id: 'i5', description: 'Policy', quantity: 1, unit: 'flat',
        rate: 100, currency: 'USD', fringePct: 0 },
    ] },
  ],
};

test('budget: item subtotal and rounding', () => {
  assert.equal(itemSubtotal(budget.accounts[0].items[0]), 2000);
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(2.675), 2.68);
  assert.equal(roundMoney(-1.005), -1.01); // half away from zero
  assert.equal(roundMoney(10.004), 10);
  assert.equal(itemSubtotal({ id: 'x', description: 'x', quantity: 3,
    unit: 'each', rate: 33.335, currency: 'USD' }), 100.01);
  assert.throws(() => roundMoney(Number.NaN), /finite/);
});

test('budget: currency conversion directions and missing-rate throw', () => {
  assert.equal(convert(100, 'EUR', 'USD', { EUR: 1.08 }), 108);   // foreign -> base
  assert.equal(convert(108, 'USD', 'EUR', { EUR: 1.08 }), 100);   // base -> foreign
  assert.equal(convert(100, 'EUR', 'RON', { EUR: 1.08, RON: 0.22 }), 490.91); // cross
  assert.equal(convert(42.5, 'USD', 'USD'), 42.5);                // identity, no rate
  assert.throws(() => convert(100, 'GBP', 'USD', { EUR: 1.08 }),
    /missing exchange rate.*GBP -> USD/);
  assert.throws(() => convert(100, 'EUR', 'USD', { EUR: 0 }), /must be positive/);
});

test('budget: account/category rollups apply fringe after conversion', () => {
  // Cast: 2000 + 25% fringe, plus €100 -> $108 + 20% default fringe ($21.60).
  assert.deepEqual(accountBreakdown(budget.accounts[0], budget),
    { subtotal: 2108, fringe: 521.6, total: 2629.6 });
  assert.equal(accountTotal(budget.accounts[0], budget), 2629.6);
  const cats = categoryTotals(budget);
  assert.equal(cats['above-line'].total, 2629.6);
  assert.equal(cats['below-line'].total, 1500);
  assert.equal(cats.post.total, 2000);
  assert.equal(cats.other.total, 100);
  // Empty categories are present as zeros.
  const sparse = categoryTotals({ ...budget, accounts: [budget.accounts[1]] });
  assert.deepEqual(sparse.post, { subtotal: 0, fringe: 0, total: 0 });
});

test('budget: topsheet foots — fringe, contingency, grand total', () => {
  const sheet = topsheet(budget);
  assert.equal(sheet.currency, 'USD');
  assert.equal(sheet.rows.length, 4);
  assert.deepEqual(sheet.rows[0], {
    accountId: 'a1100', code: '1100', name: 'Cast', category: 'above-line',
    subtotal: 2108, fringe: 521.6, total: 2629.6,
  });
  assert.equal(sheet.aboveLine, 2629.6);
  assert.equal(sheet.belowLine, 1500);
  assert.equal(sheet.post, 2000);
  assert.equal(sheet.other, 100);
  assert.equal(sheet.subtotal, 5708);
  assert.equal(sheet.fringeTotal, 521.6);
  assert.equal(sheet.contingency, 622.96); // 10% of (5708 + 521.6)
  assert.equal(sheet.grandTotal, 6852.56);
  // Footing invariants.
  assert.equal(roundMoney(sheet.aboveLine + sheet.belowLine + sheet.post + sheet.other),
    roundMoney(sheet.subtotal + sheet.fringeTotal));
  assert.equal(sheet.grandTotal,
    roundMoney(sheet.subtotal + sheet.fringeTotal + sheet.contingency));
});

test('budget: invalid percentages and missing rates surface as errors', () => {
  assert.throws(() => topsheet({ ...budget, contingencyPct: -5 }), /contingencyPct/);
  assert.throws(() => topsheet({ ...budget, exchangeRates: {} }),
    /missing exchange rate/);
  const badFringe: Budget = { ...budget, accounts: [
    { id: 'a', code: '1', name: 'X', category: 'other', items: [
      { id: 'i', description: 'x', quantity: 1, unit: 'flat', rate: 10,
        currency: 'USD', fringePct: -1 } ] } ] };
  assert.throws(() => topsheet(badFringe), /fringePct/);
});

// --- Suggestions ---------------------------------------------------------------

const fakeSchedule = {
  days: [
    { strips: [
      { cast: ['ANA', 'BOGDAN'], location: 'HOUSE' },
      { cast: ['ANA'], location: 'HOUSE' },
    ] },
    { strips: [{ cast: ['ANA', 'CARLA'], location: 'STREET' }] },
    { strips: [{ cast: ['BOGDAN'], location: 'HOUSE' }] },
  ],
};

test('suggest: counts work days and location days from a schedule', () => {
  const accounts = suggestBudgetItems({ schedule: fakeSchedule });
  assert.deepEqual(accounts.map(a => a.code),
    ['1100', '1200', '1300', '1400', '1500', '2100']);
  const byCode = Object.fromEntries(accounts.map(a => [a.code, a]));

  // DOOD-style work days: ANA days 1-2, BOGDAN days 1+3, CARLA day 2.
  assert.deepEqual(byCode['1100'].items.map(i => [i.description, i.quantity]), [
    ['Cast — ANA', 2], ['Cast — BOGDAN', 2], ['Cast — CARLA', 1],
  ]);
  assert.equal(byCode['1100'].category, 'above-line');
  assert.equal(byCode['1100'].items[0].rate, DEFAULT_RATE_CARD.castDayRate);

  assert.equal(byCode['1200'].items[0].quantity, 3); // crew per shooting day
  assert.deepEqual(byCode['1300'].items.map(i => [i.description, i.quantity]), [
    ['Location fee — HOUSE', 2], ['Location fee — STREET', 1],
  ]);
  assert.equal(byCode['1400'].items[0].quantity, 3); // equipment
  assert.equal(byCode['1500'].items[0].quantity, 3); // catering
  assert.equal(byCode['2100'].category, 'post');
  assert.equal(byCode['2100'].items.length, 3);
  assert.ok(byCode['2100'].items.every(i => i.unit === 'flat' && i.quantity === 1));

  // Every suggested item is labelled, ids are deterministic, fringe unset.
  for (const account of accounts) for (const item of account.items) {
    assert.match(item.notes!, /^auto-suggested:/);
    assert.equal(item.accountId, account.id);
    assert.equal(item.fringePct, undefined);
    assert.equal(item.currency, 'USD');
  }
  assert.equal(byCode['1100'].id, 'suggested-1100');
  assert.equal(byCode['1100'].items[1].id, 'suggested-1100-2');
  assert.deepEqual(suggestBudgetItems({ schedule: fakeSchedule }), accounts);
});

test('suggest: rate card, currency, extra cast/locations, day override', () => {
  const accounts = suggestBudgetItems({
    schedule: fakeSchedule, cast: ['DAN'], locations: ['STUDIO'],
    shootingDays: 5, currency: 'RON', idPrefix: 'est',
    rates: { castDayRate: 900 },
  });
  const byCode = Object.fromEntries(accounts.map(a => [a.code, a]));
  const dan = byCode['1100'].items.find(i => i.description === 'Cast — DAN')!;
  assert.equal(dan.quantity, 5);            // not in schedule: works every day
  assert.equal(dan.rate, 900);              // rate-card override
  assert.equal(dan.currency, 'RON');
  assert.equal(byCode['1100'].items[0].quantity, 2); // schedule counts unchanged
  assert.equal(byCode['1200'].items[0].quantity, 5); // shootingDays override
  assert.equal(
    byCode['1300'].items.find(i => i.description.includes('STUDIO'))!.quantity, 1);
  assert.equal(byCode['1100'].id, 'est-1100');
});

test('suggest: empty input yields post only; list-only input still works', () => {
  assert.deepEqual(suggestBudgetItems().map(a => a.code), ['2100']);
  const listed = suggestBudgetItems({ cast: ['ANA'], locations: ['HOUSE'] });
  assert.deepEqual(listed.map(a => a.code), ['1100', '1300', '2100']);
  assert.equal(listed[0].items[0].quantity, 1);
  // Suggested accounts drop straight into a Budget and foot on the topsheet.
  const sheet = topsheet({
    id: 'b2', title: 'Suggested', baseCurrency: 'USD', contingencyPct: 10,
    fringePctDefault: 20,
    accounts: suggestBudgetItems({ schedule: fakeSchedule }),
  });
  assert.ok(sheet.grandTotal > sheet.subtotal);
  assert.equal(sheet.grandTotal,
    roundMoney(sheet.subtotal + sheet.fringeTotal + sheet.contingency));
});

// --- CSV -----------------------------------------------------------------------

test('budgetCsv: BOM, topsheet + detail sections, RFC4180 escaping', () => {
  const tricky: Budget = {
    ...budget,
    title: 'Film "Quoted", Ltd.',
    accounts: [
      { id: 'a1', code: '1100', name: 'Cast, principal', category: 'above-line',
        items: [{ id: 'i1', description: 'Lead "star"\n(second line)',
          quantity: 2, unit: 'day', rate: 1000, currency: 'USD',
          fringePct: 25, notes: 'deal, pending' }] },
    ],
  };
  const csv = budgetCsv(tricky);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('\r\n'));
  assert.ok(csv.includes('TOPSHEET'));
  assert.ok(csv.includes('DETAIL'));
  assert.ok(csv.includes('"Film ""Quoted"", Ltd."'));
  assert.ok(csv.includes('"Cast, principal"'));
  assert.ok(csv.includes('"Lead ""star""\n(second line)"'));
  assert.ok(csv.includes('"deal, pending"'));
  // 2000 subtotal + 500 fringe = 2500; contingency 10% = 250; grand 2750.
  assert.ok(csv.includes('Contingency (10%)'));
  assert.ok(csv.includes(',GRAND TOTAL,,,,2750.00,USD'));
  assert.ok(csv.includes('Subtotal (USD)'));
});
