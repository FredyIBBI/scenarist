'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const app = f => fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
const css = app('styles.css');
const renderer = app('renderer.js');
const logic = app('logic.js');
const indexHtml = app('index.html');

test('v1.9.1 scrollbars: thin rounded themed, no OS arrows, all themes', () => {
  assert.ok(css.includes('::-webkit-scrollbar{width:10px;height:10px}'));
  assert.ok(css.includes('::-webkit-scrollbar-track{background:transparent}'));
  assert.ok(css.includes('::-webkit-scrollbar-button{display:none'));
  assert.ok(css.includes('border-radius:99px'), 'rounded thumb');
  assert.ok(css.includes('--scroll-thumb:color-mix'), 'theme-aware thumb');
  assert.ok(css.includes('::-webkit-scrollbar-thumb:hover'), 'hover state');
  assert.ok(css.includes('::-webkit-scrollbar-thumb:active'), 'active state');
  assert.ok(css.includes('@supports not selector(::-webkit-scrollbar)'),
    'standard fallback only where webkit pseudo unsupported');
  assert.ok(css.includes('scrollbar-color:var(--scroll-thumb) transparent'));
  const mobile = fs.readFileSync(
    path.join(__dirname, '..', 'mobile', 'styles.css'), 'utf8');
  assert.ok(mobile.includes('::-webkit-scrollbar{width:10px'), 'mobile too');
});

test('v1.9.1 declutter: folds hide secondary controls, ids preserved', () => {
  for (const id of ['shotForm','tagForm','shotCsv','tagCsv'])
    assert.ok(indexHtml.includes('id="' + id + '"'), id);
  assert.ok(indexHtml.includes('<details class="fold"><summary data-i18n="addShotLabel">'));
  assert.ok(indexHtml.includes('<details class="fold"><summary data-i18n="tagElementLabel">'));
  for (const frag of [
    "foldHTML(PT('foldNewThread')", "foldHTML(PT('foldExports')",
    "foldHTML(PT('shotTplTitle')", "foldHTML(PT('foldFilters')",
    "foldHTML(PT('foldCurrency')", "foldHTML(PT('foldCallDetails')",
    "foldHTML(PT('foldPackageFields')", "foldHTML(PT('foldProfile')",
    "foldHTML(PT('foldMore')",
  ]) assert.ok(renderer.includes(frag), frag);
  for (const id of ['corkThreadFilter','newThreadName','addThreadBtn',
      'printCardsBtn','shotTplSelect','shotTplApply','autoTagRefresh',
      'repLocation','repCsv','schedAddDay','schedCsv','bgSuggest','bgCsv',
      'csDay','csPdf','csForm','contForm','pkgZip','pkgMd','pkgForm',
      'trPlay','trExport','launcherViewBtn'])
    assert.ok(renderer.includes(id), 'id preserved: ' + id);
  assert.ok(!renderer.includes('launcherGridBtn'), 'grid/list merged');
  assert.ok(css.includes('.stripCol .del,.dirGapBtns .quiet{opacity:0'),
    'row actions hover-reveal');
  assert.ok(css.includes('@media (hover:none)'), 'touch fallback');
  assert.ok(css.includes('details.fold>summary'), 'fold styling');
  assert.ok(css.includes('details.fold:not([open])>.foldBody{display:none'),
    'closed folds truly hide (inline flex must not override)');
});

test('v1.9.1 schedule minutes placeholder actually interpolates', () => {
  assert.ok(!renderer.includes('{ min:'), 'no {min} mismatch left');
  assert.ok(renderer.includes("{ minutes:"), 'minutes param passed');
});

test('v1.9.1 tutorial: 7 steps, persistence, replay paths, a11y', () => {
  assert.ok(renderer.includes('const TUTORIAL_STEPS = ['));
  assert.equal((renderer.match(/\{ icon: '/g) || []).length >= 7, true);
  for (let i = 1; i <= 7; i++) {
    assert.ok(renderer.includes("tut" + i + "Title:'"), 'EN step ' + i);
    assert.ok((renderer.match(new RegExp("tut" + i + "Title:'", 'g')) || [])
      .length >= 2, 'EN+RO step ' + i);
  }
  assert.ok(renderer.includes("localStorage.getItem('scenarist-tutorial-seen')"));
  assert.ok(renderer.includes("localStorage.setItem('scenarist-tutorial-seen', '1')"));
  assert.ok(renderer.includes('maybeStartTutorial'), 'first-open auto start');
  assert.ok(renderer.includes("['tutorial','']"), 'overflow replay');
  assert.ok(renderer.includes('tutorial: () => startTutorial()'), 'command');
  assert.ok(renderer.includes('id="setTutorial"'), 'settings replay/reset');
  assert.ok(logic.includes("{id:'tutorial',labelKey:'tutorialReplay'"),
    'palette command');
  assert.ok(renderer.includes("aria-modal', 'true'"), 'modal aria');
  assert.ok(renderer.includes('trapTab(el, e)'), 'focus trap');
  assert.ok(renderer.includes("e.key === 'Escape'"), 'Esc skips');
  assert.ok(renderer.includes("e.key === 'ArrowRight'"), 'arrow next');
  assert.ok(css.includes('#tutRing'), 'spotlight ring');
  assert.ok(css.includes('prefers-reduced-motion'), 'reduced motion');
  assert.ok(css.includes('.tutDots'), 'progress dots');
});

test('v2.4.1 version everywhere', () => {
  assert.ok(indexHtml.includes('v2.4.13'));
  assert.ok(app('package.json').includes('"version": "2.4.13"'));
  const nsi = fs.readFileSync(
    path.join(__dirname, '..', 'installer.nsi'), 'utf8');
  assert.ok(nsi.includes('VIProductVersion "${VERSION}.0"'));
  assert.ok(!nsi.includes('1.9.0'), 'no stale installer version');
});
