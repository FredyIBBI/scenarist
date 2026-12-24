'use strict';
/* v2.4.1 regression: Fredy's real-use bug — clicking the storyboard
   card shot-size select (CU/WS/...) closed the dropdown instantly.
   Root causes: (1) attribute collision: card-size buttons S/M/L and
   card shot-size selects both used data-board-size, so the button
   click handler also fired on the select, set board.cardSize to a
   card id and re-rendered the board, destroying the open dropdown;
   (2) canvas mousedown on a field of an unselected card re-rendered
   the whole board under the opening native select.
   Same class audited app-wide: data-syn (thesaurus buttons vs
   outline synopsis textareas). Interaction coverage: qa/interaction-audit.cjs */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');

test('card-size buttons no longer share data-board-size with shot-size selects', () => {
  assert.match(renderer, /data-board-cardsize=/);
  assert.match(renderer, /querySelectorAll\('button\[data-board-cardsize\]'\)/);
  assert.doesNotMatch(renderer, /querySelectorAll\('\[data-board-size\]'\)/);
  // the only remaining data-board-size uses are the card selects + field wiring
  const uses = renderer.match(/data-board-size/g) || [];
  assert.strictEqual(uses.length, 1, 'only the select template uses data-board-size');
});

test('card-size handler validates S/M/L (a card id can never become cardSize)', () => {
  assert.match(renderer, /\['S','M','L'\]\.includes\(b\.dataset\.boardCardsize\)/);
});

test('canvas mousedown on a card field never re-renders the board', () => {
  const seg = renderer.slice(renderer.indexOf('canvas.onmousedown'));
  const fieldBranch = seg.slice(seg.indexOf('if (cardEl) {'), seg.indexOf('// background:'));
  assert.doesNotMatch(fieldBranch, /renderStoryboard\(\)/);
  assert.match(fieldBranch, /refreshBoardInspector\(\)/);
});

test('inspector refreshes in place without rebuilding the canvas', () => {
  const seg = renderer.slice(renderer.indexOf('function refreshBoardInspector'),
    renderer.indexOf('function wireBoardInspector'));
  assert.match(seg, /insertAdjacentHTML\('beforebegin', html\)/);
  assert.match(seg, /wireBoardInspector\(curBoard\(\)\)/);
  assert.doesNotMatch(seg, /renderStoryboard/);
});

test('data-syn handlers are scoped by element type (thesaurus vs synopsis)', () => {
  assert.match(renderer, /querySelectorAll\('textarea\[data-syn\]'\)/);
  assert.match(renderer, /querySelectorAll\('button\[data-syn\]'\)/);
  assert.doesNotMatch(renderer, /querySelectorAll\('\[data-syn\]'\)/);
});

test('no data attribute is shared across element types with unscoped handlers', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  const src = renderer + html;
  const byAttr = new Map();
  for (const m of src.matchAll(/<(\w+)[^>]*?\s(data-[a-z-]+)=/g)) {
    if (!byAttr.has(m[2])) byAttr.set(m[2], new Set());
    byAttr.get(m[2]).add(m[1]);
  }
  // intentional, single-handler attributes may span input/select/textarea
  const allowed = new Set(['data-bible-char', 'data-bible-loc', 'data-shot-field', 'data-syn', 'data-i']);
  for (const [attr, tags] of byAttr) {
    if (tags.size > 1) assert.ok(allowed.has(attr),
      attr + ' shared across ' + [...tags].join(',') + ' — scope its handlers');
  }
});

test('version 2.4.10', () => {
  assert.match(renderer, /APP_VERSION = '2\.4\.10'/);
  const pkg = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'app', 'package.json'), 'utf8'));
  assert.strictEqual(pkg.version, '2.4.10');
});
