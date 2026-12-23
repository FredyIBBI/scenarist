const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const r = fs.readFileSync(__dirname + '/../app/renderer.js', 'utf8');
const css = fs.readFileSync(__dirname + '/../app/styles.css', 'utf8');
test('script blocks mode: kinds, add/edit/reorder/delete wired to state.blocks', () => {
  for (const k of ['scene','action','character','dialogue','transition','shot'])
    assert.ok(r.includes("'" + k + "'"), k);
  assert.ok(r.includes('data-add-block') && r.includes('data-block-text'));
  assert.ok(r.includes('data-block-move') && r.includes('data-block-del'));
  assert.ok(r.includes('state.blocks.splice(to, 0, moved)'), 'drag reorder = script order');
  assert.ok(r.includes("boardMode = 'frames'") && r.includes('data-board-mode'));
  assert.ok(r.includes('boardModeScript') && r.includes('Blocuri scenariu'), 'EN+RO');
});
test('board bug fixes: handles hover-only small, drag cleanup, meta fits', () => {
  assert.ok(css.includes('.boardHandle{width:10px;height:10px'));
  assert.ok(css.includes('#boardCanvas.boardDragging .boardHandle{opacity:0'));
  assert.ok(r.includes("window.addEventListener('blur', cancel)"), 'stray dashed arrow cleanup');
  assert.ok(r.includes("ev.key === 'Escape'"), 'escape cancels arrow drag');
  assert.ok(css.includes('.boardMeta input{flex:0 0 44px;min-width:0}'));
  assert.ok(css.includes('.boardMeta select{flex:1 1 0;min-width:0}'));
});
test('SmartType slugline prefixes from action blocks i/e/int/ext', () => {
  assert.ok(r.includes("i|in|int"), 'i/in/int prefix regex');
  assert.ok(r.includes("e|ex|ext"), 'e/ex/ext prefix regex');
  assert.ok(r.includes("b.kind = 'sceneHeading'"), 'accept converts kind');
});
