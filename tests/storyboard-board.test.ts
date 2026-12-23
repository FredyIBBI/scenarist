import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addArrow, addCard, arrowPath, boardBounds, boardSVG, cardFromShot,
  duplicateCard, duplicateCodes, isBoardImage, layoutChain, layoutGrid,
  nextCardCode, normalizeBoards, removeCards, shotFromCard, syncCardToShot,
  syncShotToCard, BOARD_CARD_W, type ShotLike,
} from '../src/storyboard-board.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('auto-naming fills gaps, case-insensitive', () => {
  const b = normalizeBoards(null).boards[0];
  assert.equal(addCard(b).code, 'C1');
  assert.equal(addCard(b).code, 'C2');
  b.cards[0].code = 'c7';
  assert.equal(nextCardCode(b.cards), 'C1');
  addCard(b, { code: 'C1' });
  assert.equal(nextCardCode(b.cards), 'C3');
  b.cards.push({ ...b.cards[1], id: 'x1', code: 'c2' });
  assert.deepEqual(duplicateCodes(b.cards), ['C2']);
});

test('arrows: directed, no self-loop, no exact duplicate, cascade delete', () => {
  const b = normalizeBoards(null).boards[0];
  const c1 = addCard(b), c2 = addCard(b), c3 = addCard(b);
  assert.ok(addArrow(b, c1.id, c2.id, { label: 'Cut' }));
  assert.equal(addArrow(b, c1.id, c1.id), null);
  assert.equal(addArrow(b, c1.id, c2.id, { label: 'Cut' }), null);
  assert.ok(addArrow(b, c2.id, c1.id, { label: 'Cut' })); // reverse is distinct
  assert.ok(addArrow(b, c2.id, c3.id, { style: 'dashed', color: '#60a5fa' }));
  assert.equal(addArrow(b, c1.id, 'missing'), null);
  assert.equal(removeCards(b, [c2.id]), 1);
  assert.equal(b.arrows.length, 0);
});

test('duplicate card is free (unlinked) with fresh code', () => {
  const b = normalizeBoards(null).boards[0];
  const shot: ShotLike = { id: 's1', sceneId: 'sc1', desc: 'Andrei enters',
    size: 'MS', movement: 'Dolly', lens: '35mm', image: PNG };
  const c1 = cardFromShot(b, shot);
  const dup = duplicateCard(b, c1.id)!;
  assert.equal(dup.code, 'C2');
  assert.equal(dup.shotId, undefined);
  assert.equal(dup.description, 'Andrei enters');
  assert.equal(dup.image, PNG);
  assert.equal(dup.x, c1.x + 32);
});

test('shot link sync both ways + create shot from card', () => {
  const b = normalizeBoards(null).boards[0];
  const shot: ShotLike = { id: 's1', sceneId: 'sc1', desc: 'Wide',
    size: 'WS', movement: 'Static', lens: '' };
  const card = cardFromShot(b, shot);
  assert.equal(cardFromShot(b, shot), card); // no duplicate card per shot
  card.description = 'Close on hands'; card.size = 'CU'; card.image = PNG;
  syncCardToShot(card, shot);
  assert.equal(shot.desc, 'Close on hands');
  assert.equal(shot.image, PNG);
  shot.desc = 'Edited in list'; delete shot.image;
  syncShotToCard(shot, card);
  assert.equal(card.description, 'Edited in list');
  assert.equal(card.image, undefined);
  const free = addCard(b, { description: 'Insert watch', size: 'INSERT' });
  const made = shotFromCard(free, 'sc9');
  assert.equal(made.sceneId, 'sc9');
  assert.equal(made.desc, 'Insert watch');
});

test('layout grid + chain snake with arrows', () => {
  const b = normalizeBoards(null).boards[0];
  const cards = [addCard(b), addCard(b), addCard(b), addCard(b), addCard(b)];
  layoutGrid(b, 2);
  assert.equal(cards[1].x, 40 + BOARD_CARD_W + 48);
  assert.ok(cards[2].y > cards[0].y);
  const added = layoutChain(b, cards.map(c => c.id), 2);
  assert.equal(added, 4);
  assert.equal(b.arrows.length, 4);
  // snake: card 3 (index 2) starts row 2 at the right column
  assert.ok(cards[2].x > cards[3].x);
  assert.equal(layoutChain(b, cards.map(c => c.id), 2), 0); // idempotent
});

test('normalize repairs corrupt boards, drops bad arrows/images', () => {
  const st = normalizeBoards({ activeId: 'nope', boards: [
    { id: 'b1', name: '', cards: [
      { id: 'a', code: '', x: 'zz', y: 1e12, image: 'data:image/svg+xml;base64,PHN2Zz4=' },
      { id: 'a', code: 'C9', x: 10, y: 10, image: PNG },
      'garbage', null ],
      arrows: [
        { id: 'r1', from: 'a', to: 'a' },
        { id: 'r2', from: 'a', to: 'ghost' },
        { id: 'r3', from: 'a', to: 'a', label: '<script>' } ] },
    { id: 'b1', name: 'Second', cards: [], arrows: [] },
    'junk' ] });
  assert.equal(st.boards.length, 2);
  assert.equal(st.activeId, st.boards[0].id);
  assert.equal(st.boards[0].name, 'Storyboard');
  assert.equal(st.boards[0].cards.length, 2);
  assert.notEqual(st.boards[0].cards[0].id, st.boards[0].cards[1].id);
  assert.equal(st.boards[0].cards[0].image, undefined); // svg rejected
  assert.equal(st.boards[0].cards[1].image, PNG);
  assert.ok(st.boards[0].cards[0].code); // auto-filled
  assert.equal(st.boards[0].arrows.length, 0);
  assert.notEqual(st.boards[0].id, st.boards[1].id);
  const empty = normalizeBoards(undefined);
  assert.equal(empty.boards.length, 1);
  assert.equal(empty.activeId, empty.boards[0].id);
});

test('image validation: png/jpeg/webp only, size cap', () => {
  assert.ok(isBoardImage(PNG));
  assert.ok(isBoardImage('data:image/jpeg;base64,/9j/4AAQ'));
  assert.ok(isBoardImage('data:image/webp;base64,UklGRg=='));
  assert.ok(!isBoardImage('data:image/gif;base64,R0lGODlh'));
  assert.ok(!isBoardImage('data:image/png;base64,' + 'A'.repeat(2_900_000)));
  assert.ok(!isBoardImage('https://example.com/x.png'));
  assert.ok(!isBoardImage('data:image/png;base64,"><script>'));
});

test('SVG export escapes labels, arrow path follows card positions', () => {
  const b = normalizeBoards(null).boards[0];
  const c1 = addCard(b, { x: 0, y: 0, description: '<img onerror=x>' });
  const c2 = addCard(b, { x: 500, y: 300 });
  addArrow(b, c1.id, c2.id, { label: 'Match <cut> & "go"' });
  const svg = boardSVG(b, { title: 'Seq <1>', dark: true });
  assert.ok(!svg.includes('<img onerror'));
  assert.ok(svg.includes('&lt;img onerror=x&gt;'));
  assert.ok(svg.includes('Match &lt;cut&gt; &amp; &quot;go&quot;'));
  assert.ok(svg.includes('marker-end'));
  const before = arrowPath(c1, c2);
  c2.x = 900; c2.y = 0;
  assert.notEqual(arrowPath(c1, c2), before);
  const bounds = boardBounds(b);
  assert.ok(bounds.w >= 900 + BOARD_CARD_W);
  assert.deepEqual(boardBounds(normalizeBoards(null).boards[0]),
    { x: 0, y: 0, w: 800, h: 600 });
});
