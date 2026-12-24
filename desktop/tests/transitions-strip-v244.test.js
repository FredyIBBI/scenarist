'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const L = require('../app/logic.js');
const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'app', 'styles.css'), 'utf8');

function script() {
  return L.normalizeState({ title: 'T', blocks: [
    { id: 's1', kind: 'sceneHeading', text: 'INT. LAB - DAY' },
    { id: 'a1', kind: 'action', text: 'A watch ticks.' },
    { id: 't1', kind: 'transition', text: 'CUT TO:' },
    { id: 's2', kind: 'sceneHeading', text: 'EXT. STREET - NIGHT' },
    { id: 't2', kind: 'transition', text: 'dissolve to' },
    { id: 's3', kind: 'sceneHeading', text: 'INT. HOME - NIGHT' },
  ] });
}

test('transitions become labelled arrows between scene cards, no duplicates', () => {
  const st = script();
  L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  const trans = board.arrows.filter(a => a.transitionId);
  assert.equal(trans.length, 2);
  assert.deepEqual(trans.map(a => a.label), ['CUT TO:', 'DISSOLVE TO:']);
  assert.equal(trans[1].style, 'dashed');
  assert.equal(board.arrows.length, 2, 'auto-chain adopted, not paralleled');
  const again = L.syncSceneCards(st);
  assert.equal(again.transitionsAdded, 0);
  assert.equal(L.boardActive(st.boards).arrows.length, 2);
});

test('script edit updates label; deleting transition removes arrow', () => {
  const st = script(); L.syncSceneCards(st);
  st.blocks.find(b => b.id === 't1').text = 'SMASH CUT TO:';
  L.syncSceneCards(st);
  let board = L.boardActive(st.boards);
  assert.equal(board.arrows.find(a => a.transitionId === 't1').label, 'SMASH CUT TO:');
  st.blocks = st.blocks.filter(b => b.id !== 't1');
  L.syncSceneCards(st);
  board = L.boardActive(st.boards);
  assert.ok(!board.arrows.some(a => a.transitionId === 't1'));
});

test('dismissed transition arrow is never re-forced and survives reload', () => {
  const st = script(); L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  board.dismissedTransitions = ['t1'];
  board.arrows = board.arrows.filter(a => a.transitionId !== 't1');
  L.syncSceneCards(st);
  assert.ok(!L.boardActive(st.boards).arrows.some(a => a.transitionId === 't1'));
  const re = L.normalizeState(JSON.parse(JSON.stringify(st)));
  L.syncSceneCards(re);
  assert.ok(!L.boardActive(re.boards).arrows.some(a => a.transitionId === 't1'));
  assert.ok(L.boardActive(re.boards).arrows.some(a => a.transitionId === 't2'));
});

test('storyboard export includes transition in data, CSV, JSON, HTML', () => {
  const st = script(); L.syncSceneCards(st);
  const data = L.storyboardExportData(st, {});
  assert.equal(data.frames[0].transition, 'CUT TO:');
  assert.match(L.storyboardExportCSV(data), /Transition/);
  assert.match(L.storyboardExportCSV(data), /CUT TO:/);
  assert.match(L.storyboardExportJSON(data), /"transition": "CUT TO:"/);
  assert.match(L.storyboardExportHTML(data), /sbTrans">CUT TO:/);
  assert.match(L.storyboardContactSheetSVG(data), /CUT TO:/);
});

test('strip double-click is reliable and obvious', () => {
  assert.match(renderer, /wsLastClick/);
  assert.match(renderer, /now - wsLastClick\.at < 500/);
  assert.match(renderer, /writeStripOpenShort/);
  assert.match(renderer, /classList\.add\('flash'\)/);
  assert.match(css, /\.wsFrame:hover \.wsOpen/);
  // first click must not re-render strip / focus editor (old bug)
  const click = renderer.slice(renderer.indexOf('wsLastClick = { id: frame.id'));
  assert.ok(!click.slice(0, 900).includes('renderWriteStrip(true)'));
  assert.ok(!click.slice(0, 900).includes('ta.focus()'));
});

test('arrow label edit writes back to script; delete dismisses', () => {
  assert.match(renderer, /blk\.kind === 'transition'\) blk\.text = a\.label/);
  assert.match(renderer, /dismissedTransitions/);
  assert.match(renderer, /boardTransitionHint/);
});

test('v2.4.11 elegant arrows: muted gray, accent hover/selection, label pill', () => {
  const st = script(); L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  for (const a of board.arrows.filter(x => x.transitionId))
    assert.equal(a.color, L.ARROW_COLORS[0], 'transition arrow muted gray');
  // v2.4.11 orange transition arrows migrate back to gray on sync
  board.arrows[0].color = L.ARROW_COLORS[1];
  board.arrows[0].label = 'OLD:'; // force update path
  L.syncSceneCards(st);
  assert.equal(board.arrows[0].color, L.ARROW_COLORS[0]);
  assert.match(css, /\.boardArrow\{stroke-width:1\.75;opacity:\.55\}/);
  assert.match(css, /\.boardArrow\.trans\{stroke:var\(--muted\)/);
  assert.match(css, /\.boardArrowHit:hover \+ \.boardArrow\.trans\{stroke:var\(--accent\)\}/);
  assert.match(css, /\.boardArrowPill\{/);
  assert.match(css, /\.boardArrowLabel\{font-size:11px;font-weight:600/);
  assert.ok(!/\.boardArrowLabel\{[^}]*font-weight:800/.test(css));
  assert.match(renderer, /boardArrowPill/);
  assert.match(L.boardSVG(board, { dark: true }), /CUT TO:/);
});
