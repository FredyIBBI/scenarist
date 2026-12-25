'use strict';
/* v2.0.1 visual defect fixes (found by inspecting v2.0.0 screenshots):
   1. launcher-light-en.png shipped as the dark editor (stale frame in a
      later smoke overwrote the good capture, unchecked).
   2. Produce stats clipped at the right edge at 1280px ("coverage
      100/10", RO worse) — subnav + nowrap stats overflowed #stageBar.
   3. Example C1/1A used the giant logo as reference placeholder.
   Plus: orange dirty dot + "Unsaved" vs "Autosaved locally" clarity. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const css = read('app/styles.css');
const renderer = read('app/renderer.js');
const logic = read('app/logic.js');
const shots = read('qa/screenshots.cjs');
const launcherSmoke = read('qa/launcher-smoke.cjs');

test('v2.0.1 stats never clip: subnav yields, stats flex-none + title', () => {
  assert.ok(css.includes('v2.0.1 defect fixes'), 'fix block present');
  assert.ok(css.includes('#stageProgress{flex:none;white-space:nowrap}'),
    'stats line never shrinks');
  assert.ok(css.includes('#subnav{min-width:0;flex:0 1 auto;overflow-x:auto'),
    'subnav absorbs overflow instead');
  assert.ok(css.includes('@media (max-width:1400px)') &&
    css.includes('#subnav button .ic{display:none}'),
    'subnav icons yield at 1280px, labels stay');
  assert.ok(renderer.includes('prog.title = prog.textContent'),
    'full stats value accessible via tooltip');
  assert.ok(shots.includes('statsClipped'),
    'screenshot harness asserts stats inside viewport');
});

test('v2.0.1 example frames: no logo placeholder anywhere in matrix', () => {
  assert.ok(!shots.includes("setAttribute('src', 'assets/logo.png')"),
    'harness no longer attaches logo to example C1');
  assert.ok(!shots.includes('boardAttachImage(card.id'),
    'example seeded pristine (neutral empty frames)');
  assert.ok(shots.includes('logoPlaceholder'),
    'harness fails if a logo thumb/strip/board image reappears');
  /* neutral generated thumb (code + shot size) is the empty-frame path */
  assert.ok(renderer.includes('shotThumbGen') &&
    renderer.includes('stripGen'), 'generated frame placeholders exist');
});

test('v2.0.1 launcher capture verified + stale frame discarded', () => {
  assert.ok(shots.includes('launcherVisible') &&
    shots.includes("throw new Error('launcher probe failed"),
    'matrix harness probes launcher DOM + theme before capture');
  assert.ok(launcherSmoke.includes('stale frame') &&
    launcherSmoke.includes('launcher light actually visible'),
    'launcher smoke cannot overwrite with a stale editor frame');
  for (const f of ['qa/tutorial-smoke.cjs', 'qa/board-smoke.cjs'])
    assert.ok(read(f).includes('discard stale frame'), f + ' stale-safe');
});

test('v2.0.1 dirty state clear vs autosave (EN+RO)', () => {
  assert.ok(logic.includes("unsaved:'Unsaved to file'"), 'EN label');
  assert.ok(logic.includes("unsaved:'Nesalvat în fișier'"), 'RO label');
  assert.ok(renderer.includes('unsavedFileTitle') &&
    renderer.includes('autosaved locally, but not yet saved to a file'),
    'EN explanation tooltip');
  assert.ok(renderer.includes('salvate automat local, dar nu încă'),
    'RO explanation tooltip');
  assert.ok(renderer.includes("dot.title = PT('unsavedFileTitle')"),
    'orange dot explained on hover');
  assert.ok(renderer.includes(
    "ss.title = PT(dirty ? 'unsavedFileTitle' : 'savedFileTitle')"),
    'save-state label explained on hover');
});

test('v2.0.1 version + hybrid direction untouched', () => {
  assert.ok(read('app/package.json').includes('"version": "2.4.13"'));
  assert.ok(read('app/index.html').includes('Scenarist v2.4.13'));
  assert.ok(css.includes('v2.0.0 UI redesign: hybrid 2+4'),
    'hybrid 2+4 direction kept');
  assert.ok(read('app/index.html').includes('src="assets/logo.svg"'),
    'exact logo still in chrome');
});
