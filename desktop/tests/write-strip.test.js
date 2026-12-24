'use strict';
/* v2.2.1 Write-tab storyboard strip + auto scene cards (Fredy:
   frames at the bottom of Write; every scene appears on the board). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function twoSceneState() {
  return L.normalizeState({ title: 'T', blocks: [
    { id: 's1', kind: 'sceneHeading', text: 'INT. KITCHEN - DAY' },
    { id: 'a1', kind: 'action', text: 'Ana enters.' },
    { id: 's2', kind: 'sceneHeading', text: 'EXT. STREET - NIGHT' },
    { id: 'a2', kind: 'action', text: 'Rain.' },
  ] });
}

test('auto scene cards: one per scene, slugline title, chained, idempotent', () => {
  const st = twoSceneState();
  const r = L.syncSceneCards(st);
  assert.equal(r.added, 2);
  const board = L.boardActive(st.boards);
  assert.deepEqual(board.cards.map(c => [c.code, c.description, c.sceneId]),
    [['C1', 'INT. KITCHEN - DAY', 's1'], ['C2', 'EXT. STREET - NIGHT', 's2']]);
  assert.ok(board.cards.every(c => c.autoScene));
  assert.equal(board.arrows.length, 1, 'auto-chain arrow');
  assert.equal(board.arrows[0].auto, true);
  // reload/import: normalize + resync adds nothing
  const re = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.equal(L.syncSceneCards(re).added, 0);
  assert.equal(L.boardActive(re.boards).cards.length, 2);
  assert.equal(L.syncSceneCards(st).changed, false);
});

test('auto scene cards: slugline rename updates title, user edit respected', () => {
  const st = twoSceneState();
  L.syncSceneCards(st);
  st.blocks[0].text = 'INT. KITCHEN - NIGHT';
  L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  assert.equal(board.cards[0].description, 'INT. KITCHEN - NIGHT');
  board.cards[0].description = 'My own note';
  st.blocks[0].text = 'INT. KITCHEN - DAWN';
  L.syncSceneCards(st);
  assert.equal(board.cards[0].description, 'My own note',
    'custom description not overwritten');
  assert.equal(board.cards[0].autoTitle, 'INT. KITCHEN - DAWN');
});

test('auto scene cards: scene deleted -> orphan kept, undo un-orphans', () => {
  const st = twoSceneState();
  L.syncSceneCards(st);
  const board = L.boardActive(st.boards);
  board.cards[1].image = PNG;
  st.blocks = st.blocks.filter(b => b.id !== 's2' && b.id !== 'a2');
  const r = L.syncSceneCards(st);
  assert.equal(r.orphaned, 1);
  assert.equal(board.cards.length, 2, 'card kept, image not lost');
  assert.equal(board.cards[1].orphan, true);
  assert.equal(board.cards[1].image, PNG);
  st.blocks.push({ id: 's2', kind: 'sceneHeading', text: 'EXT. STREET - NIGHT' });
  L.syncSceneCards(st);
  assert.equal(board.cards[1].orphan, undefined);
});

test('auto scene cards: manual coverage + example get no duplicates', () => {
  const ex = L.exampleProjectState();
  assert.equal(L.syncSceneCards(ex).added, 0);
  assert.equal(L.boardActive(ex.boards).cards.length, 8, 'example stays C1..C8');
  const st = twoSceneState();
  const board = L.boardActive(st.boards);
  L.boardAddCard(board, { sceneId: 's1', description: 'Manual frame' });
  const r = L.syncSceneCards(st);
  assert.equal(r.added, 1, 'only uncovered scene gets an auto card');
  assert.equal(board.cards.length, 2);
});

test('auto scene cards: toggle off stops sync, persisted in settings', () => {
  const st = twoSceneState();
  st.settings.autoSceneCards = false;
  assert.equal(L.syncSceneCards(st).added, 0);
  const re = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.equal(re.settings.autoSceneCards, false);
  assert.equal(L.normalizeState({}).settings.autoSceneCards, true,
    'default ON');
});

test('write strip frames: current scene first, scene scope, shot-only frames', () => {
  const st = twoSceneState();
  L.syncSceneCards(st);
  st.shots = [L.normalizeShotFields({ id: 'sh1', sceneId: 's2',
    desc: 'CU rain', size: 'CU', movement: 'Static', lens: '50mm',
    estShootMin: 12 })];
  const all = L.writeStripFrames(st, 's2', 'all');
  assert.equal(all[0].sceneId, 's2', 'current scene frames first');
  assert.ok(all[0].inCurrentScene);
  const shotFrame = all.find(f => f.shotId === 'sh1');
  assert.ok(shotFrame, 'uncarded shot still appears');
  assert.equal(shotFrame.code, '2A');
  assert.equal(shotFrame.durationMin, 12);
  const sceneOnly = L.writeStripFrames(st, 's1', 'scene');
  assert.deepEqual(sceneOnly.map(f => f.code), ['C1']);
  assert.equal(L.writeStripFrames(null, '', 'all').length, 0);
  assert.equal(L.writeStripFrames({}, 'x', 'scene').length, 0);
});

test('write strip UI: bottom of Write, collapse/scope/add/dblclick, Zen hidden', () => {
  assert.ok(indexHtml.includes('id="editorScroll"'), 'editor scroll area');
  assert.ok(indexHtml.includes('id="writeStrip"'), 'strip in Write tab');
  assert.ok(indexHtml.indexOf('id="writeStrip"') >
    indexHtml.indexOf('id="pageWrap"'), 'strip below the page');
  assert.ok(renderer.includes('function renderWriteStrip'));
  assert.ok(renderer.includes('data-ws-scope'), 'scene/all toggle');
  assert.ok(renderer.includes('writeStripAddFrame'), 'add frame');
  assert.ok(renderer.includes("addEventListener('dblclick'"), 'dblclick board');
  assert.ok(renderer.includes('scenarist-writestrip-collapsed'), 'persisted');
  assert.ok(renderer.includes("e.key.toLowerCase() === 'j'"), 'Ctrl+Shift+J');
  assert.ok(renderer.includes('syncSceneCardsNow'), 'auto sync wired');
  assert.ok(renderer.includes("checkRow('setAutoSceneCards'"), 'settings toggle');
  assert.ok(css.includes('#view-editor.active{display:flex;flex-direction:column'));
  assert.ok(css.includes('body.zen #writeStrip{display:none!important}'));
  assert.ok(css.includes('.wsRow{'), 'horizontal frame row');
  assert.ok(css.includes('.boardCard.orphan'), 'orphan styling');
  const cmd = L.COMMAND_DEFS.find(d => d.id === 'writeStrip');
  assert.ok(cmd && cmd.shortcut === 'Ctrl+Shift+J', 'palette command');
  assert.equal(L.t('en', 'writeStripToggle'),
    'Toggle storyboard strip in Write');
  assert.ok(L.t('ro', 'writeStripToggle').includes('banda de cadre'));
});

test('v2.4.1 version everywhere', () => {
  assert.ok(indexHtml.includes('Scenarist v2.4.12'));
  assert.ok(fs.readFileSync(path.join(root, 'app', 'package.json'), 'utf8')
    .includes('"version": "2.4.12"'));
  assert.ok(fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8')
    .includes('VIProductVersion "${VERSION}.0"'));
});
