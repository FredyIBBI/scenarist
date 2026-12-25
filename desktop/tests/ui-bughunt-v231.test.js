'use strict';
/* v2.3.1 UI bug hunt regressions (screenshot-probe verified in
   qa/ui-bughunt.cjs): narrow/200%-zoom chrome, scrollable menus,
   Write strip caption clipping, launcher long-title truncation,
   beat board fit, toast position, thumb code contrast, placeholders. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const css = read('app/styles.css');
const renderer = read('app/renderer.js');
const tail = css.slice(css.indexOf('v2.3.1 UI bug hunt fixes'));

test('v2.3.1 narrow/zoom chrome wrap re-asserted after v2 fixed heights', () => {
  assert.ok(tail.length > 500, 'v2.3.1 block present at end of styles.css');
  assert.match(tail, /@media \(max-width:760px\)\{[^}]*#topbar\{flex-wrap:wrap;height:auto/);
  assert.match(tail, /#modes\{order:3;flex:1 1 100%/);
  assert.match(tail, /#stageBar\{flex-wrap:wrap;height:auto/);
  assert.match(tail, /#statusbar\{flex-wrap:wrap;height:auto/);
  // the re-assert must come after the v2.0 fixed-height rules
  assert.ok(css.indexOf('v2.3.1 UI bug hunt') > css.indexOf('#topbar{height:48px'));
});

test('v2.3.1 overflow/settings menus cap height and scroll', () => {
  assert.match(tail, /#overflowMenu,#settingsPop\{max-height:calc\(100vh - 64px\);overflow-y:auto/);
  assert.match(tail, /\.helpCard\{max-height:calc\(100vh - 48px\);overflow-y:auto\}/);
});

test('v2.3.1 write strip captions not clipped', () => {
  assert.match(tail, /#writeStrip\{--ws-height:144px/); // v2.4.1 bigger frames
  assert.match(tail, /\.wsRow\{height:calc\(var\(--ws-height\) - 40px\)\}/);
  assert.ok(renderer.includes('let writeStripHeight = 144'));
  assert.ok(renderer.includes('h >= 120 && h <= 380'));
  assert.ok(renderer.includes('Math.max(120, Math.min(380,'));
});

test('v2.3.1 launcher continue truncates long titles', () => {
  assert.match(tail, /#startContinue\{max-width:min\(560px,72vw\)/);
  assert.match(tail, /#startContinue \.btnLabel\{overflow:hidden;text-overflow:ellipsis/);
  assert.match(tail, /#startClose\{flex:none\}/);
});

test('v2.3.1 beat board fits cards on first enter and reset', () => {
  assert.ok(renderer.includes('beatFitted = false'));
  assert.ok(renderer.includes('if (!beatFitted && visible.length'));
  assert.ok(renderer.includes("beatZoomReset').addEventListener('click', () => { beatFitted = false;"));
});

test('v2.3.1 toast clear of strip, thumb codes, placeholders', () => {
  assert.match(tail, /#toast\{bottom:44px/);
  assert.match(tail, /\.wsFrame \.wsGen span\{color:#f58a3c\}/);
  assert.match(tail, /input::placeholder,textarea::placeholder\{color:var\(--muted\);opacity:1\}/);
});

test('current version everywhere', () => {
  assert.ok(read('app/index.html').includes('Scenarist v2.4.13'));
  assert.ok(read('app/package.json').includes('"version": "2.4.13"'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.13'"));
  assert.ok(read('installer.nsi').includes('VIProductVersion "${VERSION}.0"'));
});
