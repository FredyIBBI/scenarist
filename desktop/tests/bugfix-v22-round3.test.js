'use strict';
/* v2.2 round-3 fix batch F (desktop): Fountain serializer parity with
   core (cue markers, empty blocks, ~/(/[[ action, title-like first
   block), libraryUpsert projectId owner collision, Bechdel empty
   dialogue + short cue, collab lamport stepping batch / stored stamp
   poison / pending lamport normalize, sync hash snapshot machine
   fields (includeCommentsPdf + writer), qaAdoptLamport type coercion. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const renderer = fs.readFileSync(
  path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const pureCode = renderer.slice(renderer.indexOf('/* QA-PURE-BEGIN'),
  renderer.indexOf('/* QA-PURE-END */'));
const H = vm.runInNewContext(pureCode +
  ';({ qaSyncHashInput, qaSyncPayload, qaAdoptLamport })');

const B = (kind, text, extra) =>
  Object.assign({ id: kind + '-' + text, kind, text }, extra || {});
const rt = blocks => {
  const f = L.toFountain(L.normalizeState({ title: 'T', blocks }));
  return L.parseFountain(f).blocks.map(b => [b.kind, b.text]);
};

/* ---------- 1. desktop Fountain parity ---------- */

test('fountain cue marker prefixes are @-forced, name preserved', () => {
  for (const name of ['@JOHN', '!JOHN', '.JOHN', '>JOHN', '~JOHN',
      '# JOHN', '=JOHN', '[[JOHN]]', '/*JOHN', '(JOHN)', 'MARY ^']) {
    assert.deepEqual(rt([B('character', name), B('dialogue', 'Hi')]),
      [['character', name], ['dialogue', 'Hi']], name);
  }
});

test('fountain empty dialogue/action/section/character preserved', () => {
  assert.deepEqual(
    rt([B('character', 'ANA'), B('dialogue', ''), B('action', 'Leaves.')]),
    [['character', 'ANA'], ['dialogue', ''], ['action', 'Leaves.']]);
  assert.deepEqual(
    rt([B('character', 'ANA'), B('dialogue', ''),
        B('character', 'MARIA'), B('dialogue', 'Hi')]),
    [['character', 'ANA'], ['dialogue', ''],
     ['character', 'MARIA'], ['dialogue', 'Hi']]);
  assert.deepEqual(rt([B('character', 'ANA'), B('dialogue', '')]),
    [['character', 'ANA'], ['dialogue', '']]); // at EOF
  assert.deepEqual(
    rt([B('action', ''), B('section', ''), B('action', 'Next.')]),
    [['action', ''], ['section', ''], ['action', 'Next.']]);
  assert.deepEqual(rt([B('character', ''), B('dialogue', 'Hi')]),
    [['character', ''], ['dialogue', 'Hi']]);
  assert.deepEqual(
    rt([B('sceneHeading', ''), B('action', 'x')]),
    [['sceneHeading', ''], ['action', 'x']]);
  // Empty parenthetical keeps its kind (text becomes the () wrapper,
  // same as core).
  assert.deepEqual(
    rt([B('character', 'ANA'), B('parenthetical', ''),
        B('dialogue', 'Hi')]).map(x => x[0]),
    ['character', 'parenthetical', 'dialogue']);
  // Dual dialogue with empty lines keeps both sides + dual flags.
  const dual = L.parseFountain(L.toFountain(L.normalizeState({
    title: 'T', blocks: [
      B('character', 'ANA', { dual: 'left' }),
      B('dialogue', '', { dual: 'left' }),
      B('character', 'BOB', { dual: 'right' }),
      B('dialogue', '', { dual: 'right' })] })));
  assert.deepEqual(dual.blocks.map(b => [b.kind, b.text, b.dual || null]),
    [['character', 'ANA', 'left'], ['dialogue', '', 'left'],
     ['character', 'BOB', 'right'], ['dialogue', '', 'right']]);
});

test('fountain action markers ~/([[ and title-like first block', () => {
  assert.deepEqual(rt([B('action', '~la la')]), [['action', '~la la']]);
  assert.deepEqual(rt([B('action', '(beat)')]), [['action', '(beat)']]);
  assert.deepEqual(rt([B('action', '[[JOHN]]')]), [['action', '[[JOHN]]']]);
  // No title header: a title-like first action/cue is not eaten as
  // the title page.
  const noTitle = blocks => L.parseFountain(
    L.toFountain(L.normalizeState({ blocks }))).blocks
    .map(b => [b.kind, b.text]);
  assert.deepEqual(noTitle([B('action', 'Title: Foo')]),
    [['action', 'Title: Foo']]);
  assert.deepEqual(noTitle([B('action', 'Author: Ana'),
    B('action', 'Next.')]),
    [['action', 'Author: Ana'], ['action', 'Next.']]);
  // With a title header the same action is already safe.
  assert.deepEqual(rt([B('action', 'Title: Foo')]),
    [['action', 'Title: Foo']]);
  // Literal \( dialogue keeps its backslash.
  assert.deepEqual(
    rt([B('character', 'ANA'), B('dialogue', '\\(beat)')]),
    [['character', 'ANA'], ['dialogue', '\\(beat)']]);
});

/* ---------- 2. libraryUpsert owner collision ---------- */

test('libraryUpsert: replacing an entry cannot steal another projectId', () => {
  const st1 = L.normalizeState({ title: 'One',
    blocks: [{ id: 'b1', kind: 'action', text: '1' }] });
  const st2 = L.normalizeState({ title: 'Two',
    blocks: [{ id: 'b1', kind: 'action', text: '2' }] });
  const lib = L.normalizeLibrary(
    [{ id: 'e1', state: st1 }, { id: 'e2', state: st2 }]);
  const up = L.libraryUpsert(lib, L.makeLibraryEntry(st2, { id: 'e1' }));
  const e1 = up.find(e => e.id === 'e1');
  const e2 = up.find(e => e.id === 'e2');
  assert.equal(e2.state.projectId, st2.projectId,
    'original owner keeps its identity');
  assert.notEqual(e1.state.projectId, st2.projectId,
    'copy in the replaced slot is reidentified');
  assert.notEqual(e1.state.projectId, st1.projectId);
  // Renormalizing must not reidentify the owner after the fact.
  const again = L.normalizeLibrary(up);
  assert.equal(again.find(e => e.id === 'e2').state.projectId,
    st2.projectId);
  assert.equal(again.find(e => e.id === 'e1').state.projectId,
    e1.state.projectId, 'derived identity stable');
  // Updating the owning entry itself still keeps identity.
  const own = L.libraryUpsert(lib, L.makeLibraryEntry(st2, { id: 'e2' }));
  assert.equal(own.find(e => e.id === 'e2').state.projectId,
    st2.projectId);
});

/* ---------- 3. Bechdel empty dialogue / short cue ---------- */

test('bechdel desktop: short cue resolves, empty dialogue is not speech', () => {
  const mk = (anaLine, mariaLine, bible) => L.normalizeState({ blocks: [
    { id: 's1', kind: 'sceneHeading', text: 'INT. X - DAY' },
    { id: 'b1', kind: 'character', text: 'ANA' },
    { id: 'b2', kind: 'dialogue', text: anaLine },
    { id: 'b3', kind: 'character', text: 'MARIA' },
    { id: 'b4', kind: 'dialogue', text: mariaLine }],
    bible: { characters: bible } });
  const bible = { 'ANA MARIA': { gender: 'female' },
    MARIA: { gender: 'female' } };
  const r = L.bechdelReport(mk('hi', 'yo', bible));
  assert.deepEqual(r.scenes[0].women, ['ANA MARIA', 'MARIA']);
  assert.equal(r.verdict, 'pass');
  // Empty dialogue: present but not talking.
  const empty = L.bechdelReport(mk('', '', bible));
  assert.equal(empty.scenes[0].suggested.talk, false);
  assert.equal(empty.verdict, 'fail');
  // Ambiguous short cue resolves to neither long name.
  const amb = L.bechdelReport(mk('hi', 'yo',
    { 'ANA MARIA': { gender: 'female' },
      'ANA ELENA': { gender: 'female' }, MARIA: { gender: 'female' } }));
  assert.deepEqual(amb.scenes[0].women, ['MARIA']);
  assert.equal(amb.verdict, 'fail');
});

/* ---------- 4. collab lamport guards ---------- */

test('collab: stepping batch cannot walk the clock up per op', () => {
  const st = L.normalizeState(
    { blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  const ops = [];
  for (let i = 1; i <= 20; i++) ops.push({ id: 'evil-' + i,
    clientId: 'evil', lamport: i * 100000, type: 'update',
    blockId: 'b1', block: { id: 'b1', kind: 'action', text: 'evil' + i } });
  L.applyCollabOps(st, ops);
  assert.equal(st.blocks[0].text, 'evil1',
    'only the first in-window op applies');
  assert.equal(st.collab.stamps.b1[0], 100000);
  // A long dense legitimate batch still applies end to end.
  const st2 = L.normalizeState(
    { blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  const dense = [];
  for (let i = 1; i <= 150000; i++) dense.push({ id: 'me-' + i,
    clientId: 'me', lamport: i, type: 'update', blockId: 'b1',
    block: { id: 'b1', kind: 'action', text: 'v' + i } });
  L.applyCollabOps(st2, dense);
  assert.equal(st2.blocks[0].text, 'v150000');
  // String lamport does not coerce into a stamp.
  const st3 = L.normalizeState(
    { blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  L.applyCollabOps(st3, [{ id: 's1', clientId: 'evil',
    lamport: '999999', type: 'update', blockId: 'b1',
    block: { id: 'b1', kind: 'action', text: 'pwned' } }]);
  assert.equal(st3.blocks[0].text, 'orig');
});

test('collab: stored stamp poison + pending lamport normalize', () => {
  const st = L.normalizeState({ blocks: [
    { id: 'b1', kind: 'action', text: 'orig' }],
    collab: { stamps: { b1: [1e12, 'evil', 'e'] } } });
  assert.ok(!st.collab.stamps || !st.collab.stamps.b1,
    'poisoned stored stamp dropped at normalize');
  L.applyCollabOps(st, [{ id: 'me-1', clientId: 'me', lamport: 1,
    type: 'update', blockId: 'b1',
    block: { id: 'b1', kind: 'action', text: 'mine' } }]);
  assert.equal(st.blocks[0].text, 'mine', 'legit op wins after poison');
  // Poison arriving via meta directly (no normalize) is dropped too.
  const raw = L.normalizeState(
    { blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  raw.collab.stamps = { b1: [1e12, 'evil', 'e'] };
  L.applyCollabOps(raw, [{ id: 'me-1', clientId: 'me', lamport: 1,
    type: 'update', blockId: 'b1',
    block: { id: 'b1', kind: 'action', text: 'mine' } }]);
  assert.equal(raw.blocks[0].text, 'mine');
  // Far-future pending op dropped at normalize; legit pending kept.
  const pend = L.normalizeState({ blocks: [], collab: { pending: [
    { id: 'o1', clientId: 'c', lamport: 1e15, type: 'update',
      blockId: 'b1', block: { id: 'b1', kind: 'action', text: 'x' } },
    { id: 'o2', clientId: 'c', lamport: 5, type: 'update',
      blockId: 'b1', block: { id: 'b1', kind: 'action', text: 'y' } }] } });
  assert.deepEqual(pend.collab.pending.map(o => o.id), ['o2']);
});

/* ---------- 5. sync hash machine fields + qaAdoptLamport ---------- */

test('sync hash/payload: includeCommentsPdf + writer are machine-local', () => {
  const base = L.normalizeState({ title: 'T',
    blocks: [{ id: 'b1', kind: 'action', text: 'hi' }],
    snapshots: [{ id: 's1', label: 'x', data: { title: 'old',
      blocks: [], settings: { authorName: 'A', includeCommentsPdf: true },
      sync: { folder: '/a' }, collab: { name: 'A' },
      writer: { customSnippets: [{ id: 'x', name: 'L',
        blocks: [{ kind: 'action', text: 'mine' }] }] } } }] });
  base.settings.includeCommentsPdf = true;
  base.writer = { customSnippets: [{ id: 'x', name: 'L',
      blocks: [{ kind: 'action', text: 'mine' }] }],
    shotTemplates: [] };
  const other = JSON.parse(JSON.stringify(base));
  other.settings.includeCommentsPdf = false;
  other.writer.customSnippets[0].blocks[0].text = 'theirs';
  other.snapshots[0].data.settings.includeCommentsPdf = false;
  other.snapshots[0].data.settings.authorName = 'B';
  other.snapshots[0].data.sync.folder = '/b';
  other.snapshots[0].data.collab.name = 'B';
  other.snapshots[0].data.writer.customSnippets[0].blocks[0].text =
    'theirs';
  assert.equal(H.qaSyncHashInput(base), H.qaSyncHashInput(other),
    'machine fields (incl. snapshot) do not change the hash');
  const payload = H.qaSyncPayload(base);
  assert.equal(payload.settings.includeCommentsPdf, undefined);
  assert.equal(payload.writer, undefined);
  assert.equal(payload.snapshots[0].data.settings.includeCommentsPdf,
    undefined);
  assert.equal(payload.snapshots[0].data.writer, undefined);
  assert.equal(payload.snapshots[0].data.sync, undefined);
  assert.equal(H.qaSyncHashInput(payload), H.qaSyncHashInput(base),
    'stripped payload hashes like the full local state');
  // Nested snapshot inside snapshot data is stripped recursively.
  const nested = JSON.parse(JSON.stringify(base));
  nested.snapshots[0].data.snapshots = [{ id: 's2', label: 'y',
    data: { settings: { authorName: 'Deep' }, writer: { a: 1 },
      sync: { folder: '/deep' } } }];
  const nestedPayload = H.qaSyncPayload(nested);
  const deep = nestedPayload.snapshots[0].data.snapshots[0].data;
  assert.equal(deep.settings.authorName, undefined);
  assert.equal(deep.writer, undefined);
  assert.equal(deep.sync, undefined);
  // Pull/adopt keep the local values (wiring).
  assert.ok(renderer.includes(
    'includeCommentsPdf: settings().includeCommentsPdf'));
  assert.ok(renderer.includes('if (keepWriter) state.writer = keepWriter'));
});

test('qaAdoptLamport: string/bool lamports do not coerce', () => {
  const adopt = H.qaAdoptLamport;
  assert.equal(adopt(10, [{ lamport: '999999' }]), 10);
  assert.equal(adopt(10, [{ lamport: true }]), 10);
  assert.equal(adopt(10, [{ lamport: null }, { lamport: '25' }]), 10);
  assert.equal(adopt('999999', [{ lamport: 5 }]), 5,
    'string current clock is not adopted either');
  assert.equal(adopt(10, [{ lamport: 25 }]), 25, 'numeric still adopts');
});
