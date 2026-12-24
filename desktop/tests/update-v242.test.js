'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const renderer = read('app/renderer.js'), css = read('app/styles.css');
test('v2.4.10 update modal above launcher', () => {
  assert.match(css, /#docModal\{[^}]*z-index:110/);
  assert.match(css, /#startScreen\{[^}]*z-index:97/);
});
test('v2.4.10 periodic + focus re-check, default on', () => {
  assert.ok(renderer.includes('setInterval(maybeAutoCheckUpdates, 30 * 60 * 1000)'));
  assert.ok(renderer.includes("window.addEventListener('focus', maybeAutoCheckUpdates)"));
  assert.ok(renderer.includes("localStorage.setItem('scenarist-update-check-on-start', '1')"));
});
test('v2.4.10 UI text not selectable, editor selectable', () => {
  assert.ok(css.includes('-webkit-user-select:none;user-select:none}'));
  assert.match(css, /textarea,input,select,[^}]*user-select:text/);
});
test('v2.4.10 Ctrl+A storyboard cards only', () => {
  assert.ok(renderer.includes("currentView === 'storyboard'"));
  assert.ok(renderer.includes('boardSel = new Set(curBoard().cards.map'));
});
test('v2.4.10 version', () => {
  assert.ok(read('app/package.json').includes('"version": "2.4.10"'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.10'"));
});
test('v2.4.10 auto CONT-D default on + slugline conversion paths', () => {
  assert.ok(renderer.includes('state.settings.autoContd === undefined'));
  assert.ok(renderer.includes('function maybeConvertSlugline'));
  assert.ok(renderer.includes('maybeConvertSlugline(b, ta)'));
  assert.ok(renderer.includes('maybeConvertSlugline(b, null)'));
  const L = require('../app/logic.js');
  const b = [{id:'1',kind:'character',text:'ANDREI'},{id:'2',kind:'dialogue',text:'Hi'},
    {id:'3',kind:'action',text:'Beat.'},{id:'4',kind:'character',text:'ANDREI'}];
  L.applyAutoContd(b, true); assert.equal(b[3].text, "ANDREI (CONT'D)");
  assert.ok(L.isSlugline('INT. HOUSE - DAY') && L.isSlugline('ext. street - night'));
});
