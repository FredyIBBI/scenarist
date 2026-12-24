'use strict';
/* Independent re-attack of the total-bugfix tree (branch verify/*):
   variants that reopened fixed bugs. Each test failed before its fix. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');
const r = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
const B = (id, kind, text, x = {}) => ({ id, kind, text, ...x });

test('find: astral chars before a match do not shift offsets', () => {
  const blocks = [B('1', 'action', '😀 Mara Mara')];
  const m = L.findMatches(blocks, 'Mara', {});
  assert.deepEqual(m.map(x => [x.start, x.end, x.text]),
    [[3, 7, 'Mara'], [8, 12, 'Mara']]);
  assert.equal(L.replaceInBlocks(blocks, 'Mara', 'X', {}).blocks[0].text,
    '😀 X X');
  const emoji = [B('1', 'action', 'a 😀 b 😀')];
  assert.deepEqual(L.findMatches(emoji, '😀', {}).map(x => x.text),
    ['😀', '😀']);
  assert.equal(L.replaceInBlocks(emoji, '😀', 'X', {}).blocks[0].text,
    'a X b X');
});

test('board: dismissed scene card survives normalize + sync (no resurrect)', () => {
  const st = L.normalizeState({ title: 'T', blocks: [
    B('1', 'sceneHeading', 'INT. A - DAY'), B('2', 'action', 'x'),
    B('3', 'sceneHeading', 'EXT. B - NIGHT')] });
  L.syncSceneCards(st);
  const bd = L.boardActive(st.boards);
  const victim = bd.cards.find(c => c.sceneId === '1');
  bd.dismissedSceneCards = ['1'];
  L.boardRemoveCards(bd, [victim.id]);
  const reloaded = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(L.boardActive(reloaded.boards).dismissedSceneCards, ['1']);
  L.syncSceneCards(reloaded);
  assert.ok(!L.boardActive(reloaded.boards).cards
    .some(c => c.sceneId === '1'), 'dismissed card resurrected');
  assert.ok(L.boardActive(reloaded.boards).cards
    .some(c => c.sceneId === '3'), 'kept card lost');
});

test('collab: sceneNumber survives pending/shadow normalize whitelist', () => {
  const st = L.normalizeState({ blocks: [
    B('1', 'sceneHeading', 'INT. A - DAY', { sceneNumber: '1A' })],
    collab: { name: 'A',
      shadow: { 1: B('1', 'sceneHeading', 'INT. A - DAY',
        { sceneNumber: '1A' }) },
      pending: [{ id: 'o1', clientId: 'c', lamport: 3, type: 'update',
        blockId: '1', block: B('1', 'sceneHeading', 'INT. A - DAY',
          { sceneNumber: null }) }] } });
  assert.equal(st.collab.shadow['1'].sceneNumber, '1A');
  assert.equal(st.collab.pending[0].block.sceneNumber, null);
});

test('bundle: empty-blocks project is corrupt, not a blank replacement', () => {
  const bundle = L.createScenaristBundle({ title: 'E', blocks: [] }, {});
  assert.throws(() => L.parseScenaristBundle(bundle.bytes), /no script blocks/);
});

test('renderer: segment sibling shift, find query guard, collab diff/join, quota slim', () => {
  const seg = r.slice(r.indexOf('function syncSegment'),
    r.indexOf('function fullCaret'));
  assert.ok(seg.includes('other.dataset.start = +other.dataset.start + delta'),
    'sibling segments shifted by edit delta');
  assert.ok(seg.includes('mapPos'), 'CRLF caret mapped');
  assert.ok(r.includes('findCursor.query !== q'), 'replace-one query guard');
  assert.ok(r.includes("findCursor.matchLen === 0 ? 1 : 0"),
    'zero-width find advances');
  assert.ok(r.includes('(old.sceneNumber || null) !== (b.sceneNumber || null)'),
    'sceneNumber-only edit broadcasts');
  assert.ok(r.includes('sceneNumber: b.sceneNumber || null'),
    'sceneNumber deletion explicit');
  assert.ok(r.includes('collabMeta'), 'join carries convergence meta');
  assert.ok(r.includes('qaLamportSeed(state.collab)'),
    'lamport seeded from adopted host meta');
  const slim = r.slice(r.indexOf('function qaSlimStateForAutosave'),
    r.indexOf('function qaCapStackBytes'));
  assert.ok(slim.includes("delete copy.collab[k]"), 'quota slim drops collab bulk');
  assert.ok(r.includes("thumbnail: ''"), 'library slim drops thumbnails');
  assert.ok(r.includes('import produced an empty project (corrupt file?)'),
    'bundle empty guard in openFrom');
});

test('main: failed update re-check invalidates previous feed', () => {
  const fn = main.slice(main.indexOf('async function checkUpdateFeed'),
    main.indexOf("ipcMain.handle('update:download'"));
  assert.ok(fn.indexOf('lastUpdateFeed = null;')
    < fn.indexOf("typeof feedUrl !== 'string'"),
    'feed binding cleared before validation/fetch');
});
