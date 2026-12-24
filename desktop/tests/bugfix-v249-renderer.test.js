'use strict';
/* v2.4.11 renderer bug hunt: reset-example data loss, script-block undo,
   corkboard reorder, call-sheet/budget draft loss, change-rerender
   click/focus/folds, missing pushUndo sites, beat undo, Escape board
   menu, SmartType viewport, shot-delete phantom links + orphan
   reassign, table-read stop, EN/RO draft preservation.
   Pure helpers are unit-tested via vm extraction; DOM wiring is
   source-level assertions (style of bugfix-v221-renderer.test.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const r = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');

function slice(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers present: ' + start);
  return src.slice(a, b);
}

/* 1: reset example must not silently replace a real project */
test('resetExampleProject: real project gets confirmDiscard + preserve', () => {
  const fn = slice(r, 'async function resetExampleProject()',
    '/* ---- advanced shot list');
  assert.ok(fn.includes('if (!state.exampleProject)'),
    'non-example branch exists');
  const real = fn.slice(0, fn.indexOf('} else if (dirty'));
  assert.ok(real.includes('await confirmDiscard()'),
    'unsaved real project prompts');
  assert.ok(real.includes('preserveCurrentToLibrary() === false'),
    'real project preserved to library, failure blocks reset');
  assert.ok(real.includes('clearUndoHistory()'),
    'no undo back into replaced project');
  assert.ok(fn.includes("confirm(PT('exampleResetConfirm'))"),
    'dirty example copy still confirms');
  assert.ok(fn.includes('setCurrentLibraryId(null)'),
    'example never written over the preserved library entry');
});

/* 2: script blocks snapshot before first edit + dirty */
test('script blocks: input snapshots before mutation, marks dirty', () => {
  const wire = slice(r, 'function wireScriptBlocks()',
    'function renderStoryboard()');
  const input = slice(wire, "t.addEventListener('input'",
    "t.addEventListener('change'");
  assert.ok(input.indexOf('pushUndo(true)') <
    input.indexOf('b.text = t.value'),
    'snapshot precedes first mutation');
  assert.ok(input.includes('_sbSnapshotted'),
    'one snapshot per edit session, not per keystroke');
  assert.ok(input.includes('markDirty()'), 'typing marks dirty');
  const change = slice(wire, "t.addEventListener('change'",
    "document.querySelectorAll('[data-block-kind]')");
  assert.ok(change.includes('if (!t._sbSnapshotted) pushUndo(true)'),
    'change does not snapshot the already-edited text');
});

/* 3: corkboard Alt+Down + drop after last */
test('corkboard: Alt+Down lands after next, grid drop moves to end', () => {
  const board = slice(r, 'function renderCorkboard()',
    'function renderOutline()');
  assert.ok(board.includes("e.key === 'ArrowDown'"),
    'Alt+Down passes after=true');
  assert.ok(board.includes('cardsEl.ondrop') &&
    board.includes('reorderScenes(dragId, null)'),
    'drop on empty grid area = move to end');
  assert.ok(board.includes('e.clientY > r.top + r.height / 2'),
    'card drop before/after by pointer half (last card can go after)');
  const fn = slice(r, 'function reorderScenes(',
    'function renderOutline()');
  assert.ok(fn.includes('if (!toId) order.push(fromId)'),
    'null target appends at end');
  assert.ok(fn.includes('order.indexOf(toId) + (after ? 1 : 0)'),
    'after inserts past the target');
});

/* 4: call sheet harvest before rerender/export */
test('harvestCallSheetForm: typed values fold into state (unit)', () => {
  const code = slice(r, 'function harvestCallSheetForm()',
    'function renderCallSheets()');
  const fields = { csCall: { value: '06:45' }, csLocation: { value: 'Studio' },
    csWeather: { value: '' }, csHospital: { value: 'H' },
    csEmergency: { value: '112' }, csNotes: { value: 'n' } };
  const state = { callSheets: { d1: { callTime: '07:00', location: 'Old',
    crew: [{ role: 'Dir', name: 'A', call: '06:00' }], castCalls: {} } } };
  const crewEls = { '[data-crew-role="0"]': { value: '' },
    '[data-crew-name="0"]': { value: 'B' },
    '[data-crew-call="0"]': { value: '05:30' } };
  const ctx = {
    state, callSheetDayId: 'd1', ensureP4: () => {},
    $: sel => sel === '#csForm'
      ? { dataset: { csDay: 'd1' } } : fields[sel.slice(1)] || null,
    document: {
      querySelectorAll: () => [{ dataset: { castCall: 'ANA' }, value: '07:15' }],
      querySelector: sel => crewEls[sel] || null,
    },
  };
  const { harvestCallSheetForm } = vm.runInNewContext(
    code + ';({ harvestCallSheetForm })', ctx);
  assert.equal(harvestCallSheetForm(), true);
  const over = state.callSheets.d1;
  assert.equal(over.callTime, '06:45');
  assert.equal(over.location, 'Studio');
  assert.equal(over.castCalls.ANA, '07:15');
  assert.deepEqual(over.crew, [{ role: '', name: 'B', call: '05:30' }],
    'emptied crew field stays empty, not resurrected');
  // Stale form (other day/project) is never harvested.
  ctx.$ = sel => sel === '#csForm' ? { dataset: { csDay: 'other' } } : null;
  const again = vm.runInNewContext(code + ';({ harvestCallSheetForm })', ctx);
  assert.equal(again.harvestCallSheetForm(), false);
});

test('call sheets: harvest before day/add/delete/PDF/print/leave', () => {
  const fn = slice(r, 'function renderCallSheets()', '/* ---- sync folder');
  for (const marker of ["$('#csDay')", "$('#csCrewAdd')",
      "querySelectorAll('[data-crew-del]')", "$('#csPdf')", "$('#csPrint')"]) {
    const at = fn.indexOf(marker);
    assert.ok(at >= 0, marker);
    assert.ok(fn.slice(at, at + 220).includes('harvestCallSheetForm()'),
      marker + ' harvests typed form first');
  }
  const sw = slice(r, 'function switchView(v, anchor)',
    'function scrollToAnchor');
  assert.ok(sw.includes("currentView === 'callsheets'") &&
    sw.includes('harvestCallSheetForm()'),
    'leaving call sheets harvests');
  assert.ok(fn.includes('data-cs-day="'), 'form carries its day id');
});

/* 5: folds preserve + shot focus */
test('keyed folds remember open state across rerenders (unit)', () => {
  const code = slice(r, 'const foldOpenKeys', 'const EMPTY_ICONS');
  const esc = x => String(x);
  const { foldHTML, foldOpenKeys } = vm.runInNewContext(
    code + ';({ foldHTML, foldOpenKeys })', { esc });
  assert.ok(!foldHTML('L', 'B', '', false, 'k1').includes(' open'));
  foldOpenKeys.add('k1');
  const html = foldHTML('L', 'B', '', false, 'k1');
  assert.ok(html.includes('data-fold-key="k1"') && html.includes(' open'),
    'open fold re-renders open');
  assert.ok(!foldHTML('L', 'B', '', true, 'k2').includes(' open'),
    'keyed fold ignores stale open param');
});

test('budget/call folds are keyed and wired; shot focus preserved', () => {
  assert.ok(r.includes("'budget-currency'") && r.includes("'budget-add'") &&
    r.includes("'call-details'"), 'fold keys present');
  assert.ok(r.includes("wireFoldState($('#budget'))") &&
    r.includes("wireFoldState($('#callsheets'))"), 'toggle listeners wired');
  const wire = slice(r, 'function wireShotRows()',
    '/* snippet picker wiring */');
  assert.ok(wire.includes('setTimeout(() => {\n        renderProductionPreservingFocus();'),
    'shot change rerender deferred past the click');
  const helper = slice(r, 'function renderProductionPreservingFocus()',
    'function wireShotRows()');
  assert.ok(helper.includes('document.activeElement') &&
    helper.includes('el.focus()') &&
    helper.includes('setSelectionRange'),
    'focus + caret restored on rebuilt row');
});

/* 6: missing pushUndo sites */
test('pushUndo: budget/snapshot delete, bible, thread, dict, arc/bechdel, autotag reject', () => {
  const cases = [
    ["querySelectorAll('[data-budget-del]')", 'b.items = b.items.filter'],
    ["querySelectorAll('[data-delsnap]')", 'state.snapshots = state.snapshots.filter'],
    ["querySelectorAll('[data-deldict]')", 'state.dictionary ='],
    ["querySelectorAll('[data-thread-assign]')", 'sceneMetaEntry(s.id)'],
    ["querySelectorAll('[data-arc-thread]')", 'sceneMetaEntry(sceneId)'],
    ["querySelectorAll('[data-bechdel]')", 'state.bechdel[sceneId] = cur'],
    ["querySelectorAll('[data-sug-reject]')", 'state.dismissedTags.push'],
    ["querySelectorAll('[data-bible-char]')",
      'ensureBible().characters[el.dataset.bibleChar]'],
    ["querySelectorAll('[data-bible-loc]')",
      'ensureBible().locations[el.dataset.bibleLoc]'],
  ];
  for (const [start, mutation] of cases) {
    const at = r.indexOf(start);
    assert.ok(at >= 0, start);
    const seg = r.slice(at, at + 700);
    const push = seg.indexOf('pushUndo(');
    const mut = seg.indexOf(mutation);
    assert.ok(push >= 0 && mut > push,
      start + ' snapshots before ' + mutation);
  }
});

/* 7: beat drag/keyboard undo */
test('beats: drag snapshots before first move, keyboard per press', () => {
  const fn = slice(r, 'function renderBeats()', 'function applyBeatTransform()');
  assert.ok(fn.includes('if (!e.repeat) pushUndo(true)'),
    'arrow-key move undoable, hold = one step');
  const drag = slice(fn, "card.addEventListener('mousedown'",
    'function applyBeatTransform()'.slice(0, 0) || '});\n  });\n}');
  assert.ok(drag.indexOf('pushUndo(true)') <
    drag.indexOf('beat.x = Math.round(ox + dx)'),
    'drag snapshot before first position mutation');
  assert.ok(drag.includes('undoPushed'), 'one snapshot per drag');
});

/* 8: Escape board menu */
test('Escape closes board menu instead of jumping to Write', () => {
  const esc = slice(r, "if (!$('#findbar').hidden)",
    'const modK = e.ctrlKey');
  const menu = esc.indexOf("$('#boardMenu')");
  const jump = esc.indexOf("switchView('editor')");
  assert.ok(menu >= 0 && jump > menu, 'board menu handled before view jump');
  assert.ok(esc.includes("more.setAttribute('aria-expanded', 'false')") &&
    esc.includes('more.focus()'), 'aria + focus restored to menu button');
});

/* 9: SmartType flip/clamp */
test('qaAcPosition flips above and clamps to viewport (unit)', () => {
  const code = slice(r, 'function qaAcPosition(', '/* QA-PURE-END */');
  const { qaAcPosition } = vm.runInNewContext(
    code + ';({ qaAcPosition })', {});
  // Normal: below the block.
  assert.deepEqual(
    qaAcPosition({ left: 100, top: 100, bottom: 130 }, 220, 150, 1200, 800),
    { left: 100, top: 132 });
  // Near bottom: flips above.
  const flipped = qaAcPosition(
    { left: 100, top: 700, bottom: 730 }, 220, 150, 1200, 800);
  assert.equal(flipped.top, 548);
  // Near right edge: clamped left.
  assert.equal(qaAcPosition(
    { left: 1100, top: 100, bottom: 130 }, 220, 150, 1200, 800).left, 976);
  // Popup taller than viewport: pinned to margin, never negative.
  const huge = qaAcPosition(
    { left: -50, top: 10, bottom: 40 }, 2000, 2000, 800, 600);
  assert.equal(huge.left, 4);
  assert.equal(huge.top, 4);
  const show = slice(r, 'function showAutocomplete(b, ta)',
    'function moveAc(d)');
  assert.ok(show.indexOf('ac.hidden = false') <
    show.indexOf('qaAcPosition('), 'measured before positioning');
  assert.ok(css.includes('#autocomplete{') &&
    css.includes('max-width:calc(100vw - 8px)'),
    'popup cannot exceed viewport width');
});

/* 10: shot delete phantom links + orphan reassign */
test('shot delete clears board shotId and prev/next refs', () => {
  const wire = slice(r, 'function wireShotRows()',
    '/* snippet picker wiring */');
  const del = slice(wire, "querySelectorAll('[data-shot]')",
    "querySelectorAll('[data-shot-img]')");
  assert.ok(del.includes("if (c.shotId === deadId) c.shotId = ''"),
    'board cards lose phantom shot link');
  assert.ok(del.includes('ensureBoards(state).boards'),
    'all boards cleaned, not just active');
  assert.ok(del.includes("x.prevShotId = ''") &&
    del.includes("x.nextShotId = ''"), 'shot chains cleaned');
  assert.ok(del.includes('shotDetailsOpen.delete(deadId)'));
});

test('orphan shot can be reassigned to a scene from its details', () => {
  const row = slice(r, 'function shotRowHTML(sh, codes)',
    'function shotTableHTML()');
  assert.ok(row.includes('data-shot-scene="'),
    'scene select in shot details');
  assert.ok(row.includes("scenes().some(x => x.id === sh.sceneId)"),
    'orphan gets placeholder option');
  const wire = slice(r, 'function wireShotRows()',
    '/* snippet picker wiring */');
  const seg = slice(wire, "querySelectorAll('[data-shot-scene]')",
    "querySelectorAll('[data-strip-shot]')");
  assert.ok(seg.indexOf('pushUndo(true)') < seg.indexOf('sh.sceneId = sel.value'),
    'reassign is undoable');
  assert.ok(seg.includes('c.sceneId = sel.value'),
    'linked board cards follow the shot');
});

/* 11: table read stop on view/project switch */
test('table read stops on view switch and project switch', () => {
  const sw = slice(r, 'function switchView(v, anchor)',
    'function scrollToAnchor');
  assert.ok(sw.includes("v !== 'tableread'") &&
    sw.includes('stopTableRead(true)'), 'leaving table read stops speech');
  const clear = slice(r, 'function clearUndoHistory()',
    '/* sceneMeta is a plain object');
  assert.ok(clear.includes('stopTableRead(true)'),
    'project replacement chokepoint stops speech');
});

/* 12: EN/RO switch preserves drafts */
test('setLanguage harvests call sheet + shot field; budget draft live-synced', () => {
  const fn = slice(r, 'function setLanguage(l)', '/* ---- templates ---- */');
  assert.ok(fn.indexOf('harvestCallSheetForm()') <
    fn.indexOf('applyLanguage()'), 'call sheet harvested before rerender');
  assert.ok(fn.includes('ae.dataset.shotField'),
    'in-progress shot field committed before rerender');
  const budget = slice(r, 'function renderBudget()', '/* ---- call sheets');
  assert.ok(budget.includes("addEventListener('input', syncBudgetDraft)"),
    'budget add-item draft syncs on input');
  assert.ok(budget.includes("addEventListener('input', syncBudgetSettingsDraft)"),
    'budget currency draft syncs on input');
  assert.ok(budget.includes('esc(draft.name)') &&
    budget.includes('budgetDraft = null'),
    'draft re-rendered, cleared after submit');
});
