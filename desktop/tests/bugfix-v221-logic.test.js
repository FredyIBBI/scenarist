const test = require('node:test'); const assert = require('node:assert');
const L = require('../app/logic.js');

/* Regression tests for the v2.2.1 desktop-logic bug hunt (seeded
   property fuzzing): collab order/content convergence across arrival
   batching, reject-all track-changes order restoration, and the
   long-session collab metadata growth bound. */

function rng(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
}
const clone = o => JSON.parse(JSON.stringify(o));

test('collab: same op set converges in content AND order across batching', () => {
  const rnd = rng(987654321);
  const ri = n => Math.floor(rnd() * n), pick = a => a[ri(a.length)];
  const shuffle = a => { a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1);
      [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (let iter = 0; iter < 120; iter++) {
    const base = Array.from({ length: 8 }, (_, i) =>
      ({ id: 'b' + i, kind: pick(L.KINDS), text: 'base' + i }));
    const ops = []; const ids = base.map(b => b.id); let lamp = 0, newN = 0;
    for (let i = 0; i < 30; i++) {
      lamp++; const c = pick(['alice', 'bob', 'carol']);
      const type = pick(['insert', 'update', 'delete', 'move', 'update', 'update']);
      if (type === 'insert') { const id = 'n' + (newN++); ids.push(id);
        ops.push(L.makeCollabOp(c, lamp, 'insert',
          { blockId: id, block: { id, kind: pick(L.KINDS), text: 'ins' + lamp },
            afterId: pick(ids.concat(['', 'missing'])) }));
      } else if (type === 'update') { const id = pick(ids);
        ops.push(L.makeCollabOp(c, lamp, 'update',
          { blockId: id, block: { id, kind: pick(L.KINDS), text: 'upd' + lamp } }));
      } else if (type === 'delete') {
        ops.push(L.makeCollabOp(c, lamp, 'delete', { blockId: pick(ids) }));
      } else {
        ops.push(L.makeCollabOp(c, lamp, 'move',
          { blockId: pick(ids), afterId: pick(ids.concat([''])) }));
      }
    }
    const run = (order, batch) => {
      let blocks = clone(base);
      if (batch) for (let i = 0; i < order.length; i += 7)
        blocks = L.applyCollabOps(blocks, order.slice(i, i + 7));
      else blocks = L.applyCollabOps(blocks, order);
      return blocks.map(b => b.id + '|' + b.kind + '|' + b.text).join('\n');
    };
    const expected = run(ops, false);
    assert.equal(run(shuffle(ops), false), expected, 'shuffle iter ' + iter);
    assert.equal(run(shuffle(ops), true), expected, 'batched iter ' + iter);
    assert.equal(run(ops.slice().reverse(), true), expected,
      'reverse-batched iter ' + iter);
  }
});

test('collab: update buffered before insert resurrects after delete', () => {
  const base = [{ id: 'a', kind: 'action', text: 'A' }];
  const ins = L.makeCollabOp('ana', 1, 'insert',
    { block: { id: 'x', kind: 'action', text: 'X' }, afterId: 'a' });
  const del = L.makeCollabOp('ana', 2, 'delete', { blockId: 'x' });
  const upd = L.makeCollabOp('ana', 3, 'update', { blockId: 'x', text: 'X2' });
  // Causal order: insert -> delete -> update resurrects.
  assert.deepEqual(L.applyCollabOps(base, [ins, del, upd]).map(b => b.id),
    ['a', 'x']);
  // Update first (buffered), then delete, then insert (dropped as
  // replay-after-delete): same final state, not a lost block.
  let r = L.applyCollabOps(base, [upd]);
  r = L.applyCollabOps(r, [del]);
  r = L.applyCollabOps(r, [ins]);
  assert.deepEqual(r.map(b => [b.id, b.text]), [['a', 'A'], ['x', 'X2']]);
});

test('collab: append vs head anchors survive normalizeState', () => {
  const base = [{ id: 'a', kind: 'action', text: 'A' }];
  const append = L.makeCollabOp('ana', 1, 'insert',
    { block: { id: 'x', kind: 'action', text: 'X' } }); // no anchor: append
  const head = L.makeCollabOp('ana', 2, 'insert',
    { block: { id: 'y', kind: 'action', text: 'Y' }, index: 0 });
  let st = L.normalizeState({ blocks: base });
  st = L.applyCollabOps(st, [append, head]);
  assert.deepEqual(st.blocks.map(b => b.id), ['y', 'a', 'x']);
  const st2 = L.normalizeState(clone(st));
  assert.equal(st2.collab.origins.x.afterId, null);
  assert.equal(st2.collab.origins.y.afterId, '');
  // A later no-op batch must not reshuffle the canonical order.
  const st3 = L.applyCollabOps(st2,
    [L.makeCollabOp('ana', 3, 'update', { blockId: 'a', text: 'A2' })]);
  assert.deepEqual(st3.blocks.map(b => b.id), ['y', 'a', 'x']);
});

test('collab: metadata for deleted blocks is pruned past the cap', () => {
  let blocks = [{ id: 'a', kind: 'action', text: 'A' }];
  // 10,050 insert+delete pairs in batches: origins/shadow must stay
  // bounded near the 10k cap instead of growing per deleted block.
  let lamp = 0;
  for (let batch = 0; batch < 21; batch++) {
    const ops = [];
    for (let i = 0; i < 500; i++) {
      const id = 'd' + (batch * 500 + i);
      ops.push(L.makeCollabOp('p', ++lamp, 'insert',
        { block: { id, kind: 'action', text: 'x' }, afterId: 'a' }));
      ops.push(L.makeCollabOp('p', ++lamp, 'delete', { blockId: id }));
    }
    blocks = L.applyCollabOps(blocks, ops);
  }
  assert.deepEqual(blocks.map(b => b.id), ['a']);
  assert.ok(Object.keys(blocks.collabMeta.origins).length <= 10001,
    'origins bounded: ' + Object.keys(blocks.collabMeta.origins).length);
  assert.ok(Object.keys(blocks.collabMeta.shadow).length <= 10001,
    'shadow bounded: ' + Object.keys(blocks.collabMeta.shadow).length);
});

test('track changes: reject-all restores original order (fuzz)', () => {
  const rnd = rng(24680);
  const ri = n => Math.floor(rnd() * n), pick = a => a[ri(a.length)];
  const TEXTS = ['', 'Hello.', 'INT. HOUSE - DAY', 'JOHN', '(beat)', 'CUT TO:'];
  for (let iter = 0; iter < 200; iter++) {
    let st = L.normalizeState({ blocks: Array.from({ length: 8 }, (_, i) =>
      ({ id: 'b' + i, kind: pick(L.KINDS), text: pick(TEXTS) })) });
    const original = clone(st.blocks);
    for (let step = 0; step < 15; step++) {
      const act = ri(3);
      if (act === 0 && st.blocks.length) {
        const b = pick(st.blocks); const old = b.text, oldKind = b.kind;
        b.text = pick(TEXTS); if (rnd() < 0.3) b.kind = pick(L.KINDS);
        L.recordChange(st, { type: 'modify', blockId: b.id, oldText: old,
          newText: b.text, oldKind, newKind: b.kind });
      } else if (act === 1) {
        const nb = { id: 'ins' + iter + '_' + step, kind: pick(L.KINDS),
          text: pick(TEXTS) };
        const at = ri(st.blocks.length + 1);
        st.blocks.splice(at, 0, nb);
        L.recordChange(st, { type: 'insert', blockId: nb.id,
          newText: nb.text, kind: nb.kind, index: at,
          afterBlockId: at > 0 ? st.blocks[at - 1].id : '' });
      } else if (act === 2 && st.blocks.length > 1) {
        const at = ri(st.blocks.length);
        const [b] = st.blocks.splice(at, 1);
        L.recordChange(st, { type: 'delete', blockId: b.id, oldText: b.text,
          kind: b.kind, index: at,
          afterBlockId: at > 0 ? st.blocks[at - 1].id : '' });
      }
    }
    const rejected = L.rejectAllChanges(clone(st));
    assert.deepEqual(rejected.blocks.map(b => [b.id, b.kind, b.text]),
      original.map(b => [b.id, b.kind, b.text]), 'iter ' + iter);
    assert.equal(rejected.changes.length, 0);
    const accepted = L.acceptAllChanges(clone(st));
    assert.deepEqual(accepted.blocks.map(b => b.id),
      st.blocks.map(b => b.id), 'accept iter ' + iter);
  }
});

test('track changes: reject-all after inserted predecessor is deleted', () => {
  // A B C; insert X after A; delete B (predecessor X); delete X.
  // Reject-all must restore A B C, not B A C.
  const st = L.normalizeState({ blocks: [
    { id: 'a', kind: 'action', text: 'A' },
    { id: 'b', kind: 'action', text: 'B' },
    { id: 'c', kind: 'action', text: 'C' }] });
  st.blocks.splice(1, 0, { id: 'x', kind: 'action', text: 'X' });
  L.recordChange(st, { type: 'insert', blockId: 'x', newText: 'X',
    kind: 'action', index: 1, afterBlockId: 'a' });
  st.blocks.splice(2, 1); // delete B, predecessor X
  L.recordChange(st, { type: 'delete', blockId: 'b', oldText: 'B',
    kind: 'action', index: 2, afterBlockId: 'x' });
  st.blocks.splice(1, 1); // delete X (cancels its insert change)
  L.recordChange(st, { type: 'delete', blockId: 'x', oldText: 'X',
    kind: 'action', index: 1, afterBlockId: 'a' });
  const rejected = L.rejectAllChanges(st);
  assert.deepEqual(rejected.blocks.map(b => b.id), ['a', 'b', 'c']);
});

test('collab: replaying the same ops is idempotent (dedupe by op id)', () => {
  const base = [{ id: 'a', kind: 'action', text: 'A' },
    { id: 'b', kind: 'action', text: 'B' }];
  const ops = [
    L.makeCollabOp('ana', 1, 'insert',
      { block: { id: 'x', kind: 'action', text: 'X' }, afterId: 'a' }),
    L.makeCollabOp('ana', 2, 'update', { blockId: 'b', text: 'B2' }),
    L.makeCollabOp('ana', 3, 'move', { blockId: 'b', afterId: '' }),
    L.makeCollabOp('ana', 4, 'delete', { blockId: 'a' }),
  ];
  const once = L.applyCollabOps(base, ops);
  const twice = L.applyCollabOps(once, ops);
  assert.deepEqual(twice.map(b => [b.id, b.text]),
    once.map(b => [b.id, b.text]));
  // A replayed insert after its delete must not resurrect the block.
  const thrice = L.applyCollabOps(twice, [ops[0], ops[3]]);
  assert.deepEqual(thrice.map(b => b.id), once.map(b => b.id));
});
