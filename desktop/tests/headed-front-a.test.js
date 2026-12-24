'use strict';
/* Headed QA front A regressions (1366x768@125%, 1920x1080@150%):
   arrow labels over card text, toast over Write strip captions,
   strip-resize handle losing hit-testing, element picker leaking
   into other views, blocks mode mislabelling section blocks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const L = require('../app/logic.js');
const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'styles.css'), 'utf8');

const card = (id, x, y, extra) => Object.assign(
  { id, code: id, x, y, description: 'desc', size: 'WS', movement: 'Static', lens: '' }, extra || {});
const pillRect = (pos, label) => { const w = label.length * 7.2 + 18;
  return { x: pos.x - w / 2, y: pos.y - 9, w, h: 18 }; };
const overlap = (a, b) => Math.max(0,
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0,
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/* Card text zones for S cards: head, placeholder text, description/meta. */
function textOverlap(pos, label, cards) {
  const d = L.boardCardDims('S'), r = pillRect(pos, label);
  let total = 0;
  for (const c of cards) {
    const zones = [
      { x: c.x + 12, y: c.y + 4, w: d.w - 24, h: 24 },
      { x: c.x + 30, y: c.y + 30 + d.img * 0.28, w: d.w - 60, h: d.img * 0.44 },
      { x: c.x + 12, y: c.y + 34 + d.img, w: d.w - 24, h: d.h - d.img - 40 },
    ];
    for (const z of zones) total += overlap(r, z);
  }
  return total;
}

test('arrow label wider than the card gap clears card text', () => {
  const cards = [card('C1', 40, 40), card('C2', 284, 40), card('C3', 528, 40)];
  const d = L.boardCardDims('S');
  for (const label of ['SMASH CUT TO:', 'MATCH CUT TO:', 'DISSOLVE TO:']) {
    const pos = L.boardArrowLabelPos(cards[0], cards[1], d, label, cards, []);
    assert.equal(textOverlap(pos, label, cards), 0, label + ' at ' + JSON.stringify(pos));
  }
});

test('short arrow label stays in the gap above the line', () => {
  const cards = [card('C1', 40, 40), card('C2', 284, 40)];
  const pos = L.boardArrowLabelPos(cards[0], cards[1], L.boardCardDims('S'), 'Cut', cards, []);
  const r = pillRect(pos, 'Cut');
  for (const c of cards)
    assert.equal(overlap(r, { x: c.x, y: c.y, w: 180, h: 156 }), 0);
  assert.ok(pos.y < 40 + 78, 'above the arrow line');
});

test('parallel arrows stack labels instead of overprinting', () => {
  const cards = [card('C1', 40, 40), card('C2', 284, 40)];
  const d = L.boardCardDims('S');
  const first = L.boardArrowLabelPos(cards[0], cards[1], d, 'Match cut', cards, []);
  const second = L.boardArrowLabelPos(cards[0], cards[1], d, 'SMASH CUT TO:',
    cards, [pillRect(first, 'Match cut')]);
  assert.equal(overlap(pillRect(first, 'Match cut'), pillRect(second, 'SMASH CUT TO:')), 0);
  assert.equal(textOverlap(second, 'SMASH CUT TO:', cards), 0);
});

test('long diagonal arrow label clears card text', () => {
  const cards = [card('C4', 772, 40), card('C5', 40, 252), card('C6', 284, 252)];
  const pos = L.boardArrowLabelPos(cards[0], cards[1], L.boardCardDims('S'), 'Dissolve', cards, []);
  assert.equal(textOverlap(pos, 'Dissolve', cards), 0, JSON.stringify(pos));
});

test('transition arrow runs last card of scene to first of next', () => {
  const st = L.exampleProjectState({});
  L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  const smash = board.arrows.find(a => a.label === 'SMASH CUT TO:');
  assert.ok(smash, 'transition arrow exists');
  const code = id => board.cards.find(c => c.id === id).code;
  assert.equal(code(smash.from), 'C2', 'last card of scene 1');
  assert.equal(code(smash.to), 'C3', 'first card of scene 2');
  const match = board.arrows.find(a => a.label === 'MATCH CUT TO:');
  assert.equal(code(match.from), 'C6');
  assert.equal(code(match.to), 'C7');
});

test('board SVG labels are drawn above cards', () => {
  const st = L.exampleProjectState({});
  L.syncSceneCards(st);
  const svg = L.boardSVG(L.boardActive(st.boards), {});
  assert.ok(svg.indexOf('SMASH CUT TO:') > svg.lastIndexOf('<g><rect'),
    'label after card groups');
});

test('toast is positioned clear of bottom bars, not fixed 44px', () => {
  assert.match(renderer, /function positionToast\(\)/);
  assert.match(renderer, /#view-editor\.active #writeStrip/);
  assert.match(renderer, /#view-storyboard\.active \.boardHintBar/);
  assert.match(renderer, /positionToast\(\);\n  t\.setAttribute/);
});

test('strip resize handle has a real hit area above the page', () => {
  assert.match(css, /\.wsResize\{top:-7px;height:14px;z-index:5/);
  assert.match(css, /#writeStrip\{z-index:4;overflow:visible\}/);
});

test('switching views hides editor floaters', () => {
  const sw = renderer.slice(renderer.indexOf('function switchView'),
    renderer.indexOf('function scrollToAnchor'));
  assert.match(sw, /if \(v !== 'editor'\)/);
  assert.match(sw, /hideElementPicker\(\)/);
  assert.match(sw, /elementsMenu/);
});

test('blocks mode labels section/centered blocks correctly (EN+RO)', () => {
  assert.match(renderer, /boardBlockKind_section:'Section'/);
  assert.match(renderer, /boardBlockKind_section:'Secțiune'/);
  assert.match(renderer, /section:'boardBlockKind_section'/);
  assert.match(css, /\.sbPrev\.kind-section/);
  assert.match(css, /\.sbPrev\.kind-centered/);
});

test('custom accent hex live-applies and Enter commits', () => {
  assert.match(renderer, /acHex\.addEventListener\('input'/);
  assert.match(renderer, /acHex\.addEventListener\('keydown'/);
});
