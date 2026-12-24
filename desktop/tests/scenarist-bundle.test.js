'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
function fullState() {
  return L.normalizeState({
    title: 'IOANAS', author: 'Writer', projectId: L.newProjectId(),
    blocks: [L.block('sceneHeading', 'EXT. STRADA - NOAPTE'),
      L.block('action', 'Ștefan privește ținta.'), L.block('character', 'ȘTEFAN'),
      L.block('dialogue', 'Mergem.')],
    shots: [{ id: 's1', sceneId: 'x', size: 'CU', image: PNG, status: 'planned', takes: 2 }],
    tags: [{ id: 't1', category: 'props', label: 'ceas' }],
    boards: { activeId: 'b1', boards: [{ id: 'b1', name: 'Board', cards: [
      { id: 'c1', code: 'C1', image: PNG }, { id: 'c2', code: 'C2', image: JPG }],
      arrows: [{ id: 'a1', from: 'c1', to: 'c2' }] }] },
    comments: [{ id: 'cm1', text: 'nota', replies: [] }],
    snapshots: [{ id: 'sn1', label: 'draft', data: { blocks: [] } }],
    budget: { currency: 'RON', items: [{ id: 'i1', label: 'x', qty: 1, rate: 10 }] },
    titlePage: { contact: 'a@b.co', draftDate: '', copyright: '(c) 2026' },
  });
}

test('.scenarist round-trip is lossless incl. images, deduped assets', () => {
  const st = fullState();
  const { bytes, manifest } = L.createScenaristBundle(st, { appVersion: '2.4.11' });
  assert.equal(manifest.format, 'scenarist-project');
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.assets.length, 2); // PNG used twice, stored once
  const back = L.parseScenaristBundle(bytes);
  assert.deepEqual(back.state, JSON.parse(JSON.stringify(st)));
  assert.equal(back.state.boards.boards[0].cards[0].image, PNG);
});

test('.scenarist rejects path traversal, duplicates, future schema, corrupt', () => {
  const enc = new TextEncoder();
  const manifest = { format: 'scenarist-project', schema: 1, project: 'project.json', assets: [] };
  const evil = L.zipStore([
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)) },
    { name: '../evil.txt', data: enc.encode('x') },
    { name: 'project.json', data: enc.encode('{"blocks":[]}') }]);
  assert.throws(() => L.parseScenaristBundle(evil), /Unsafe path/);
  const dup = L.zipStore([
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)) },
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)) },
    { name: 'project.json', data: enc.encode('{"blocks":[]}') }]);
  assert.throws(() => L.parseScenaristBundle(dup), /Duplicate/);
  const future = L.zipStore([
    { name: 'manifest.json', data: enc.encode(JSON.stringify({ ...manifest, schema: 99 })) },
    { name: 'project.json', data: enc.encode('{"blocks":[]}') }]);
  assert.throws(() => L.parseScenaristBundle(future), /newer Scenarist/);
  assert.throws(() => L.parseScenaristBundle(enc.encode('not a zip')), /Not a .scenarist/);
  const missingImg = L.zipStore([
    { name: 'manifest.json', data: enc.encode(JSON.stringify({ ...manifest,
      assets: [{ name: 'assets/x.png', mime: 'image/png', bytes: 3 }] })) },
    { name: 'project.json', data: enc.encode('{"blocks":[]}') }]);
  assert.throws(() => L.parseScenaristBundle(missingImg), /Missing image/);
});

test('.scenarist wiring: export dialog, open, drag-drop, installer association', () => {
  const r = fs.readFileSync(path.join(__dirname, '../app/renderer.js'), 'utf8');
  const m = fs.readFileSync(path.join(__dirname, '../app/main.js'), 'utf8');
  const nsi = fs.readFileSync(path.join(__dirname, '../installer.nsi'), 'utf8');
  assert.match(r, /scenaristProjectLabel/);
  assert.match(r, /shareScenaristProject/);
  assert.match(r, /parseScenaristBundleAsync/);
  assert.match(r, /addEventListener\('drop'/);
  assert.match(m, /'scenarist'/);
  assert.match(m, /openFileFromArgv/);
  assert.match(nsi, /Software\\Classes\\.scenarist/);
  assert.match(nsi, /Scenarist\.Project\\shell\\open\\command/);
});
