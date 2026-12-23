'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const renderer = fs.readFileSync(path.join(__dirname, '../app/renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '../app/styles.css'), 'utf8');

test('board: C-codes auto-number, fill gaps, duplicate detection', () => {
  const b = L.normalizeBoards(null).boards[0];
  assert.equal(L.boardAddCard(b).code, 'C1');
  assert.equal(L.boardAddCard(b).code, 'C2');
  b.cards[0].code = 'c7';
  assert.equal(L.boardNextCode(b.cards), 'C1');
  L.boardAddCard(b, { code: 'C1' });
  assert.equal(L.boardNextCode(b.cards), 'C3');
  b.cards[1].code = 'c1';
  assert.deepEqual(L.boardDuplicateCodes(b.cards), ['C1']);
});

test('board: arrows directed, self-loop and duplicate prevented, cascade', () => {
  const b = L.normalizeBoards(null).boards[0];
  const c1 = L.boardAddCard(b), c2 = L.boardAddCard(b), c3 = L.boardAddCard(b);
  assert.ok(L.boardAddArrow(b, c1.id, c2.id, { label: 'Cut' }));
  assert.equal(L.boardAddArrow(b, c1.id, c1.id), null);
  assert.equal(L.boardAddArrow(b, c1.id, c2.id, { label: 'Cut' }), null);
  assert.ok(L.boardAddArrow(b, c2.id, c1.id, { label: 'Cut' }));
  assert.ok(L.boardAddArrow(b, c2.id, c3.id, { style: 'dashed', color: '#60a5fa' }));
  assert.equal(L.boardAddArrow(b, c1.id, 'ghost'), null);
  assert.equal(L.boardRemoveCards(b, [c2.id]), 1);
  assert.equal(b.arrows.length, 0);
});

test('board: shot link sync both ways, duplicate unlinked, create shot', () => {
  const b = L.normalizeBoards(null).boards[0];
  const shot = { id: 's1', sceneId: 'sc1', desc: 'Andrei enters', size: 'MS',
    movement: 'Dolly', lens: '35mm', notes: '', image: PNG };
  const card = L.boardCardFromShot(b, shot, 10, 20);
  assert.equal(card.code, 'C1');
  assert.equal(L.boardCardFromShot(b, shot), card);
  card.description = 'Close on hands'; card.size = 'CU';
  L.boardSyncCardToShot(card, shot);
  assert.equal(shot.desc, 'Close on hands');
  shot.desc = 'From list'; delete shot.image;
  L.boardSyncShotToCard(shot, card);
  assert.equal(card.description, 'From list');
  assert.equal(card.image, undefined);
  const dup = L.boardDuplicateCard(b, card.id);
  assert.equal(dup.code, 'C2');
  assert.equal(dup.shotId, undefined);
  const free = L.boardAddCard(b, { description: 'Insert watch', size: 'INSERT' });
  const made = L.boardShotFromCard(free, 'sc9');
  assert.equal(made.sceneId, 'sc9');
  assert.equal(made.desc, 'Insert watch');
  assert.equal(L.boardCodesByShot({ boards: [b] }).s1, 'C1');
});

test('board: grid + chain layout with arrows, idempotent chain', () => {
  const b = L.normalizeBoards(null).boards[0];
  const cards = [1, 2, 3, 4, 5].map(() => L.boardAddCard(b));
  L.boardLayoutGrid(b, 2);
  assert.equal(cards[1].x, 40 + L.BOARD_CARD_W + 44);
  assert.ok(cards[2].y > cards[0].y);
  assert.equal(L.boardLayoutChain(b, cards.map(c => c.id), 2), 4);
  assert.ok(cards[2].x > cards[3].x); // snake row
  assert.equal(L.boardLayoutChain(b, cards.map(c => c.id), 2), 0);
});

test('board: grid 2 rows lays square-ish cards in exactly two rows', () => {
  const b = L.normalizeBoards(null).boards[0];
  const cards = Array.from({ length: 8 }, () => L.boardAddCard(b));
  assert.equal(L.boardLayoutGridRows(b, 2), 4);
  assert.equal(new Set(cards.map(c => c.y)).size, 2);
  assert.equal(new Set(cards.map(c => c.x)).size, 4);
  assert.deepEqual(cards.slice(0, 4).map(c => c.y), [40, 40, 40, 40]);
  assert.ok(cards[4].y > cards[0].y && cards[4].x === cards[3].x); // snake: drops under C4
  const odd = L.normalizeBoards(null).boards[0];
  const seven = Array.from({ length: 7 }, () => L.boardAddCard(odd));
  assert.equal(L.boardLayoutGridRows(odd, 2), 4);
  assert.equal(new Set(seven.map(c => c.y)).size, 2);
});

test('board: normalize repairs corrupt state, image validation', () => {
  const st = L.normalizeState({ blocks: [{ kind: 'action', text: 'x' }],
    boards: { activeId: 'nope', boards: [
      { id: 'b1', name: '', cards: [
        { id: 'a', code: '', x: 'zz', y: 1e12, image: 'data:image/svg+xml;base64,PHN2Zz4=' },
        { id: 'a', code: 'C9', x: 5, y: 5, image: PNG }, 'junk', null ],
        arrows: [{ from: 'a', to: 'a' }, { from: 'a', to: 'ghost' }] },
      { id: 'b1', name: 'Seq 2', cards: [], arrows: [] } ] } });
  assert.equal(st.boards.boards.length, 2);
  assert.equal(st.boards.activeId, st.boards.boards[0].id);
  const cards = st.boards.boards[0].cards;
  assert.equal(cards.length, 2);
  assert.notEqual(cards[0].id, cards[1].id);
  assert.equal(cards[0].image, undefined);
  assert.equal(cards[1].image, PNG);
  assert.ok(cards[0].code);
  assert.equal(st.boards.boards[0].arrows.length, 0);
  // default state always has one board
  assert.equal(L.normalizeState(null).boards.boards.length, 1);
  assert.ok(L.isBoardImage(PNG));
  assert.ok(!L.isBoardImage('data:image/gif;base64,R0lGODlh'));
  assert.ok(!L.isBoardImage('data:image/png;base64,' + 'A'.repeat(2900000)));
  assert.ok(!L.isBoardImage('https://example.com/x.png'));
});

test('board: SVG/print export escapes payloads, path follows moves', () => {
  const b = L.normalizeBoards(null).boards[0];
  const c1 = L.boardAddCard(b, { x: 0, y: 0, description: '<img onerror=x>',
    code: 'C1"><script>' });
  const c2 = L.boardAddCard(b, { x: 500, y: 300 });
  L.boardAddArrow(b, c1.id, c2.id, { label: 'Match <cut> & "go"' });
  const svg = L.boardSVG(b, { title: 'Seq <1>', dark: true });
  assert.ok(!svg.includes('<img onerror'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;img onerror=x&gt;'));
  assert.ok(svg.includes('marker-end'));
  assert.ok(L.boardPrintHTML(b, '<b>T</b>').includes('&lt;b&gt;'));
  const before = L.boardArrowPath(c1, c2);
  c2.x = 900; c2.y = 0;
  assert.notEqual(L.boardArrowPath(c1, c2), before);
});

test('board torture: 100 cards, 200 arrows, layout + svg stay sane', () => {
  const b = L.normalizeBoards(null).boards[0];
  const cards = [];
  for (let i = 0; i < 100; i++)
    cards.push(L.boardAddCard(b, { x: i * 13 % 2000, y: i * 29 % 1500,
      description: 'Frame ' + i }));
  assert.equal(cards[99].code, 'C100');
  let added = 0;
  for (let i = 0; i < 99; i++) if (L.boardAddArrow(b, cards[i].id, cards[i + 1].id)) added++;
  for (let i = 0; i < 98; i++)
    if (L.boardAddArrow(b, cards[i].id, cards[i + 2].id, { label: 'skip' })) added++;
  assert.equal(added, 197);
  L.boardLayoutChain(b, cards.map(c => c.id), 5);
  const svg = L.boardSVG(b, {});
  assert.ok(svg.length > 10000 && svg.includes('C100'));
  const round = L.normalizeBoards(JSON.parse(JSON.stringify({ boards: [b] })));
  assert.equal(round.boards[0].cards.length, 100);
  assert.equal(round.boards[0].arrows.length, 197);
});

test('board UI wiring: view, stage, commands, icons, i18n parity', () => {
  assert.ok(L.UI_VIEWS.includes('storyboard'));
  assert.equal(L.modeOfView('storyboard'), 'produce');
  assert.ok(indexHtml.includes('id="view-storyboard"'));
  assert.ok(!indexHtml.includes('storyboardPanel'));
  for (const id of ['boardAddCard', 'boardFromShots', 'boardExportPng', 'boardPrint'])
    assert.ok(L.COMMAND_DEFS.some(d => d.id === id), id);
  assert.ok(renderer.includes("views:['production','storyboard'"));
  assert.ok(renderer.includes('function renderStoryboard()'));
  assert.ok(renderer.includes('data-board-handle'));
  assert.ok(renderer.includes('sendShotToBoard'));
  assert.ok(styles.includes('.boardCard'));
  // EN/RO board strings parity (keys present in both catalogs)
  for (const key of ['boardHint', 'boardDupCode', 'boardClearArrows',
      'boardArrowAdded', 'boardCreateShot'])
    assert.equal(renderer.split(key + ":'").length - 1, 2, key);
});
