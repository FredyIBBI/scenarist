'use strict';
/* v2.4.1 Fredy real-PC regressions:
   1. Navigator rail clipped empty-state text letter by letter —
      rail rules hid h3/addScene/sceneMain but not .emptyState.
   2. Export dialog clipped left; checkboxes stretched to 100%. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const css = read('app/styles.css');
const renderer = read('app/renderer.js');
const index = read('app/index.html');

test('v2.4.1 rail hides empty state in every rail mode', () => {
  assert.ok(css.includes('body.nav-collapsed #sceneList .emptyState'));
  assert.ok(css.includes('body.nav-rail #sceneList .emptyState'));
  assert.ok(css.includes('#sceneList .emptyState{display:none!important}'));
});
test('v2.4.1 navigator drag-resize snap rail', () => {
  assert.ok(index.includes('id="navResize"'));
  assert.ok(renderer.includes('function applyNavWidth'));
  assert.ok(renderer.includes('w < 150'));
  assert.ok(renderer.includes('scenarist-nav-width'));
  assert.ok(css.includes('#sceneList .emptyState{display:flex'));
});
test('v2.4.1 export dialog fits, checkboxes not stretched', () => {
  assert.ok(css.includes('#docCard:has(.exportGrid){width:min(880px,94vw)'));
  assert.ok(css.includes('grid-template-columns:minmax(0,1fr) minmax(0,1fr)'));
  assert.ok(css.includes('#docCard .exportCheck input[type="checkbox"]{width:16px'));
});
test('v2.4.1 version everywhere', () => {
  assert.ok(read('app/package.json').includes('"version": "2.4.10"'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.10'"));
  assert.ok(index.includes('v2.4.10'));
});
