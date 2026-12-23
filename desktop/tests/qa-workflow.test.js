'use strict';
/* Minimalist workflow: stage flow completeness, progress computation,
   next-step matrix, start screen, new-string i18n parity, control counts. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');

function extract(src, start, end) {
  const a = src.indexOf(start); const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers: ' + start);
  return src.slice(a, b);
}
const pure = extract(renderer, '/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pure + `;({ STAGE_DEFS, qaWorkflowProgress,
  qaNextStep, qaNextStepSig })`);
const polishCode = extract(renderer, 'const POLISH_STRINGS = {', '\nfunction polishLang()');
const POLISH = vm.runInNewContext('(' +
  polishCode.replace('const POLISH_STRINGS =', '').trim().replace(/;$/, '') + ')');

test('stages: Write->Plan->Produce->Analyze, every view in exactly one stage', () => {
  assert.deepEqual(H.STAGE_DEFS.map(d => d.id),
    ['write', 'plan', 'produce', 'analyze']);
  const seen = H.STAGE_DEFS.flatMap(d => d.views);
  assert.deepEqual([...seen].sort(), [...L.UI_VIEWS].sort(),
    'stage views cover UI_VIEWS exactly');
  assert.equal(new Set(seen).size, seen.length, 'no view in two stages');
  // stage definitions stay in sync with logic UI_MODES (parity, no drift)
  for (const mode of L.UI_MODES) {
    const stage = H.STAGE_DEFS.find(d => d.id === mode.id);
    assert.ok(stage, mode.id);
    assert.deepEqual(stage.views, mode.views, mode.id + ' views');
    assert.deepEqual(stage.tools, mode.sub.map(x => x.labelKey), mode.id + ' tools');
  }
  for (const d of H.STAGE_DEFS) {
    assert.ok(POLISH.en[d.purposeKey] && POLISH.ro[d.purposeKey],
      'purpose EN+RO ' + d.id);
  }
});

function fixture(over) {
  return Object.assign({
    blocks: [
      { id: 's1', kind: 'sceneHeading', text: 'INT. A - DAY' },
      { id: 'a1', kind: 'action', text: 'one two three four' },
      { id: 'c1', kind: 'character', text: 'MARA' },
      { id: 'd1', kind: 'dialogue', text: 'five six' },
      { id: 's2', kind: 'sceneHeading', text: 'EXT. B - NIGHT' },
      { id: 'a2', kind: 'action', text: 'seven eight' },
    ],
    sceneMeta: { s1: { synopsis: 'Opening.' }, s2: { synopsis: '  ' } },
    beats: [{ id: 'b1' }], threads: [{ id: 't1' }, { id: 't2' }],
    shots: [{ id: 'sh1' }, { id: 'sh2' }, { id: 'sh3' }],
    tags: [{ id: 'tg1' }],
    schedule: { days: [{ id: 'day1', sceneIds: ['s1', 's2'] }, { id: 'day2', sceneIds: ['s1'] }] },
    budget: { currency: 'EUR', items: [{ qty: 2, rate: 50 }, { qty: 1, rate: 25.5 }] },
    callSheets: { day1: { callTime: '07:00', crew: [] }, day2: { callTime: '', crew: [] } },
  }, over || {});
}

test('progress summary computed from project state', () => {
  const p = H.qaWorkflowProgress(fixture(), { pages: 12, readabilityFlags: 4 });
  assert.equal(p.scenes, 2);
  assert.equal(p.pages, 12);
  assert.equal(p.beats, 1);
  assert.equal(p.threads, 2);
  assert.equal(p.synopses, 1, 'blank synopsis does not count');
  assert.equal(p.shots, 3);
  assert.equal(p.tags, 1);
  assert.equal(p.days, 2);
  assert.equal(p.scheduledScenes, 2, 'unique scheduled scenes');
  assert.equal(p.budgetItems, 2);
  assert.equal(p.budgetTotal, 125.5);
  assert.equal(p.budgetCurrency, 'EUR');
  assert.equal(p.callSheets, 1, 'only started call sheets count');
  assert.equal(p.dialogueShare, 25, '2 dialogue words of 8');
  assert.equal(p.readabilityFlags, 4);
  const empty = H.qaWorkflowProgress({}, {});
  assert.deepEqual([empty.scenes, empty.shots, empty.budgetTotal, empty.dialogueShare],
    [0, 0, 0, 0], 'empty state is safe');
  assert.equal(H.qaWorkflowProgress(null, null).scenes, 0);
});

test('next-step matrix walks the pipeline in order', () => {
  const base = { scenes: 4, synopses: 4, beats: 2, shots: 5, tags: 3,
    scheduledScenes: 4, budgetItems: 2, callSheets: 1 };
  const step = (over, stage) => H.qaNextStep(Object.assign({}, base, over), stage || 'write').id;
  assert.equal(step({ scenes: 0 }), 'writeScene');
  assert.equal(step({ beats: 0, synopses: 1 }), 'planOutline');
  assert.equal(step({ beats: 0, synopses: 2, shots: 0 }), 'produceShots',
    'half the scenes outlined is enough to move on');
  assert.equal(step({ shots: 0 }), 'produceShots');
  assert.equal(step({ tags: 0 }), 'produceBreakdown');
  assert.equal(step({ scheduledScenes: 0 }), 'produceSchedule');
  assert.equal(step({ budgetItems: 0 }), 'produceBudget');
  assert.equal(step({ callSheets: 0 }), 'produceCallSheet');
  assert.equal(step({}), 'analyzeReports');
  assert.equal(step({}, 'analyze'), 'exportPdf');
  assert.equal(H.qaNextStep(base, 'analyze').action, 'exportPdf');
  assert.equal(H.qaNextStep(Object.assign({}, base, { shots: 0 }), 'plan').view,
    'production');
  // dismissal signature changes when progress changes (not nagging, not stuck)
  assert.notEqual(H.qaNextStepSig(base, 'produceShots'),
    H.qaNextStepSig(Object.assign({}, base, { shots: 1 }), 'produceShots'));
  for (const id of ['writeScene', 'planOutline', 'produceShots', 'produceBreakdown',
      'produceSchedule', 'produceBudget', 'produceCallSheet', 'analyzeReports',
      'exportPdf'])
    assert.ok(POLISH.en['next_' + id] && POLISH.ro['next_' + id],
      'next-step label EN+RO ' + id);
});

test('new workflow/start strings: EN+RO parity, no empties', () => {
  const keys = ['stageWritePurpose', 'stagePlanPurpose', 'stageProducePurpose',
    'stageAnalyzePurpose', 'progWrite', 'progPlan', 'progProduce', 'progAnalyze',
    'nextStepLabel', 'nextDismiss', 'homeLabel', 'startTitle', 'startContinue',
    'startContinueMeta', 'startRecent', 'startNoRecent', 'startClose', 'startHint'];
  for (const k of keys) {
    assert.ok(POLISH.en[k] && POLISH.en[k].trim(), 'en.' + k);
    assert.ok(POLISH.ro[k] && POLISH.ro[k].trim(), 'ro.' + k);
  }
  assert.deepEqual(Object.keys(POLISH.en).sort(), Object.keys(POLISH.ro).sort(),
    'whole catalog parity holds');
});

test('launcher: actions present, opens on launch, Esc/close returns', () => {
  assert.ok(indexHtml.includes('id="startScreen"'), 'overlay in shell');
  assert.ok(indexHtml.includes('id="homeBtn"'), 'logo is the Home button');
  assert.ok(indexHtml.includes('id="splash"'), 'splash in shell');
  for (const needle of ['startContinue', 'launcherNew', 'launcherOpen',
      'launcherImport', 'projCard', 'openStartScreen', 'closeStartScreen',
      'recordRecent', 'preserveCurrentToLibrary',
      "e.key === 'Escape'", 'scenarist-recents', 'scenarist-library'])
    assert.ok(renderer.includes(needle), needle);
  assert.ok(!renderer.includes('renderWelcome();\n/* Icon-only'),
    'welcome card no longer auto-shows on launch');
  assert.ok(styles.includes('#startScreen{position:fixed'));
  assert.ok(styles.includes('@media print{#stageBar,#startScreen{display:none!important}}'));
});

test('stage flow in shell: connected steps, aria-current, keyboard arrows kept', () => {
  assert.equal((indexHtml.match(/class="stageSep"/g) || []).length, 3,
    'three connectors between four stages');
  assert.ok(indexHtml.includes('aria-current="step"'));
  assert.ok(renderer.includes("b.setAttribute('aria-current', 'step')"));
  assert.ok(renderer.includes("$('#modes').addEventListener('keydown'"),
    'arrow-key stage navigation kept');
  for (const id of ['stageBar', 'stagePurpose', 'stageProgress', 'nextStep', 'subnav'])
    assert.ok(indexHtml.includes('id="' + id + '"'), id);
  assert.ok(styles.includes('body.zen #stageBar{display:none!important}'),
    'zen hides workflow chrome too');
});

test('minimalist chrome: counts and defaults', () => {
  const topbar = indexHtml.slice(indexHtml.indexOf('<header id="topbar">'),
    indexHtml.indexOf('</header>'));
  const topButtons = (topbar.match(/<button/g) || []).length;
  // 4 stages + Export PDF + overflow = 6 buttons, as v1.3.2; the logo
  // itself became the Home control, so no new visible control was added.
  assert.equal(topButtons, 6, 'topbar buttons');
  assert.ok(topbar.includes('id="homeBtn"') && topbar.includes('role="button"'),
    'logo is the Home control');
  const statusbar = indexHtml.slice(indexHtml.indexOf('<footer id="statusbar">'),
    indexHtml.indexOf('</footer>'));
  assert.equal((statusbar.match(/<button/g) || []).length, 2,
    'status bar keeps exactly palette + inspector toggles');
  assert.ok(renderer.includes("pref === null || pref === '1'"),
    'navigator rail collapsed by default, saved preference respected');
  assert.ok(indexHtml.includes('class="inspector-hidden"'),
    'inspector hidden by default');
  assert.ok(styles.includes('#view-editor{padding:44px 0 60vh}'),
    'more whitespace around the page');
});

test('QA round2 blocker: no TDZ — workflow/collab state declared before initial render', () => {
  const src = require('fs').readFileSync(__dirname + '/../app/renderer.js', 'utf8');
  const init = src.indexOf('\nrenderEditor(); setZoom(zoom);');
  assert.ok(init > 0);
  assert.ok(src.indexOf('let lastNextSig') < init, 'lastNextSig declared before initial render');
  assert.ok(src.indexOf('const collab =') < init, 'collab declared before initial render');
  assert.equal((src.match(/let lastNextSig/g) || []).length, 1);
  assert.equal((src.match(/const collab =/g) || []).length, 1);
});
