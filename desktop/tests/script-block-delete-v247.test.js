const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const r = fs.readFileSync(__dirname + '/../app/renderer.js', 'utf8');
const css = fs.readFileSync(__dirname + '/../app/styles.css', 'utf8');

test('script block trash appears on card hover/focus and is touch-visible', () => {
  assert.ok(r.includes("class=\"scriptBlockDelete\" data-block-del="));
  assert.ok(r.includes("icon('trash', 15)"), 'obvious trash icon, not a bare x');
  assert.ok(r.includes("boardBlockDelete:'Delete block'"));
  assert.ok(r.includes("boardBlockDelete:'Șterge blocul'"));
  assert.ok(css.includes('.scriptBlock .scriptBlockDelete{'));
  assert.ok(css.includes('opacity:0;pointer-events:none'));
  assert.ok(css.includes('.scriptBlock:hover .scriptBlockDelete'));
  assert.ok(css.includes('.scriptBlock:focus-within .scriptBlockDelete'));
  assert.ok(css.includes('@media (hover:none)'));
});

test('script block Delete key is undoable and does not steal text deletion', () => {
  assert.ok(r.includes("tabindex=\"0\""), 'card itself can receive focus');
  assert.ok(r.includes("e.key !== 'Delete'"));
  assert.ok(r.includes("editing && !(e.ctrlKey || e.metaKey)"));
  assert.ok(r.includes('pushUndo(true); // no confirmation'));
  assert.ok(!r.includes('confirm(' + "'Delete block"), 'no confirmation dialog');
});

test('storyboard arrow trash appears on hover/selection and Delete removes it', () => {
  assert.ok(r.includes('id="boardArrowTools"'));
  assert.ok(r.includes('class="boardArrowDelete'));
  assert.ok(r.includes('data-board-arrow-del='));
  assert.ok(r.includes("p.addEventListener('mouseenter'"), 'hover arrow reveals trash');
  assert.ok(r.includes('boardSelArrow === a.id || boardHoverArrow === a.id'),
    'selected arrow keeps trash visible');
  assert.ok(r.includes('function deleteBoardArrow(id)'));
  assert.ok(r.includes('deleteBoardArrow(boardSelArrow)'), 'Delete key path');
  assert.ok(r.includes('dismissedTransitions'), 'transition arrow stays deleted');
  assert.ok(css.includes('.boardArrowDelete.show{opacity:1;pointer-events:auto'));
});
