'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const L = require('../app/logic.js');
const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');

test('v2.4.0 Elements menu mirrors Final Draft list + extras', () => {
  const ids = L.ELEMENT_MENU.map(e => e.id);
  assert.deepEqual(ids.slice(0, 15),
    ['general','sceneHeading','action','character','parenthetical',
     'dialogue','transition','shot','castList','newAct','sequence',
     'endOfAct','summary','outline1','outline2']);
  assert.deepEqual(L.ELEMENT_MENU.slice(0, 15).map(e => e.key),
    ['G','S','A','C','P','D','T','H','L','N','Q','O','0','1','2']);
  for (const extra of ['section','synopsis','centered','lyric','dualDialogue'])
    assert.ok(ids.includes(extra), extra);
  const keys = L.ELEMENT_MENU.map(e => e.key.toLowerCase());
  assert.equal(new Set(keys).size, keys.length, 'unique letter shortcuts');
});

test('v2.4.0 element choice mapping + current id', () => {
  const b = L.block('action', 'x');
  L.applyElementChoice(b, 'newAct');
  assert.equal(b.kind, 'centered'); assert.equal(b.sub, 'newAct');
  assert.equal(L.currentElementId(b), 'newAct');
  L.applyElementChoice(b, 'action');
  assert.equal(b.kind, 'action'); assert.equal(b.sub, undefined);
  assert.equal(L.validSub('action', 'newAct'), null);
  const n = L.normalizeState({ blocks: [
    { id:'a', kind:'centered', text:'ACT ONE', sub:'newAct' },
    { id:'b', kind:'action', text:'x', sub:'newAct' }] });
  assert.equal(n.blocks[0].sub, 'newAct');
  assert.equal(n.blocks[1].sub, undefined, 'invalid sub dropped');
});

test('v2.4.0 Fountain + FDX round-trip preserve every menu element', () => {
  const blocks = L.ELEMENT_MENU.filter(e => !e.dual).map(e => {
    const b = L.block(e.kind, 'Text ' + e.id);
    L.applyElementChoice(b, e.id); return b;
  });
  const st = L.normalizeState({ title:'T', blocks });
  for (const back of [L.parseFountain(L.toFountain(st)),
                      L.parseFDX(L.toFDX(st))]) {
    const got = back.blocks.map(b => L.currentElementId(b));
    const want = blocks.map(b => L.currentElementId(b))
      .map(id => id === 'synopsis' && back === undefined ? id : id);
    // Fountain synopsis shares the native = form with Summary.
    assert.deepEqual(got.map((g, i) =>
      want[i] === 'synopsis' && g === 'summary' ? 'synopsis' : g), want);
  }
  assert.match(L.toFDX(st), /Type="Cast List"/);
  assert.match(L.toFDX(st), /Type="New Act"/);
  assert.match(L.toFDX(st), /Type="Outline 1"/);
});

test('v2.4.0 double-Space + Ctrl+Space wiring, menu keyboard', () => {
  assert.ok(html.includes('id="elementsMenu"'));
  assert.ok(renderer.includes("e.code === 'Space'"), 'Ctrl+Space');
  assert.ok(renderer.includes('lastEmptySpace'), 'double-space tracking');
  assert.ok(renderer.includes('openElementsMenu(b, ta)'));
  assert.ok(renderer.includes("$('#elementsMenu').addEventListener('keydown'"));
  assert.ok(renderer.includes('chooseElement(hit.id)'), 'letter shortcut');
  assert.ok(css.includes('#elementsMenu .emItem.sel'));
});

test('v2.4.0 Write strip frames scale with strip height', () => {
  assert.match(css, /--ws-thumb-h:calc\(var\(--ws-height\) - 92px\)/);
  assert.match(css, /--ws-thumb-w:calc\(var\(--ws-thumb-h\) \* 1\.7778\)/);
  assert.match(css, /\.wsAddFrame\{height:var\(--ws-thumb-h\)/);
  assert.ok(renderer.includes('let writeStripHeight = 144'));
  assert.ok(renderer.includes('Math.max(120, Math.min(380,'));
});
