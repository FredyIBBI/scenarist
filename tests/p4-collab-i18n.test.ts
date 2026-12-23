import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createReplica, makeOp, localOp, applyOp, applyOps, mergePresence,
  encodeMessage, decodeMessage, helloMessage, opsMessage, snapshotMessage,
  applySnapshot, catchUp, serializeReplica, deserializeReplica,
} from '../src/collab-sync.ts';
import type { ReplicaState, SyncOp } from '../src/collab-sync.ts';
import type { ScriptNode } from '../src/types.ts';
import {
  catalogs, t, createTranslator, elementName, missingKeys, isLocale,
  formatNumber, formatDate,
} from '../src/i18n.ts';

const node = (id: string, text: string): ScriptNode =>
  ({ id, kind: 'action', text });
const base = [node('a', 'Alpha'), node('b', 'Bravo'), node('c', 'Charlie')];
const ids = (s: ReplicaState) => s.nodes.map(n => n.id);
const texts = (s: ReplicaState) => s.nodes.map(n => n.text);

// Deterministic shuffle (seeded LCG) — no Math.random in tests.
function shuffled<T>(arr: T[], seed: number): T[] {
  const out = [...arr];
  let s = seed >>> 0;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A realistic concurrent op set from three divergent replicas. */
function concurrentOps(): SyncOp[] {
  const ops: SyncOp[] = [];
  let x = createReplica(base, 'x');
  let y = createReplica(base, 'y');
  let z = createReplica(base, 'z');
  const push = (r: { state: ReplicaState; op: SyncOp }) => { ops.push(r.op); return r.state; };
  // x and y concurrently insert after 'a'; z inserts at head.
  x = push(localOp(x, { type: 'insert', node: node('x1', 'X one'), afterId: 'a' }));
  y = push(localOp(y, { type: 'insert', node: node('y1', 'Y one'), afterId: 'a' }));
  z = push(localOp(z, { type: 'insert', node: node('z1', 'Z head'), afterId: null }));
  // Concurrent edits of 'b' (LWW), x edits 'c' while y moves 'c' to head.
  x = push(localOp(x, { type: 'update', nodeId: 'b', patch: { text: 'Bravo X' } }));
  y = push(localOp(y, { type: 'update', nodeId: 'b', patch: { text: 'Bravo Y' } }));
  x = push(localOp(x, { type: 'update', nodeId: 'c', patch: { text: 'Charlie X' } }));
  y = push(localOp(y, { type: 'move', nodeId: 'c', afterId: null }));
  // z deletes 'a' (children anchored to it must keep their place),
  // x inserts after the soon-tombstoned 'a' again, y deletes then x resurrects 'x1'...
  z = push(localOp(z, { type: 'delete', nodeId: 'a' }));
  x = push(localOp(x, { type: 'insert', node: node('x2', 'X two'), afterId: 'x1' }));
  y = push(localOp(y, { type: 'delete', nodeId: 'x1' }));
  // x has not seen y's delete; its later update (higher lamport after sync
  // of z's ops would differ — here craft causally: apply y delete first).
  x = applyOps(x, ops.filter(o => o.clientId === 'y'));
  x = push(localOp(x, { type: 'update', nodeId: 'x1', patch: { text: 'X one resurrected' } }));
  // Concurrent moves of 'b'.
  y = push(localOp(y, { type: 'move', nodeId: 'b', afterId: 'z1' }));
  z = push(localOp(z, { type: 'move', nodeId: 'b', afterId: null }));
  return ops;
}

test('convergence: same op set, many arrival orders, identical state', () => {
  const ops = concurrentOps();
  const reference = applyOps(createReplica(base, 'ref'), ops);
  for (let seed = 1; seed <= 25; seed++) {
    const order = shuffled(ops, seed);
    // Incremental one-by-one arrival.
    let s = createReplica(base, `r${seed}`);
    for (const op of order) s = applyOp(s, op);
    assert.deepEqual(s.nodes, reference.nodes, `nodes diverged seed ${seed}`);
    assert.deepEqual(s.tombstones, reference.tombstones);
    assert.deepEqual(s.versions, reference.versions);
    assert.deepEqual(s.orderStamps, reference.orderStamps);
    assert.deepEqual(s.vector, reference.vector);
    // Batch arrival in shuffled chunks.
    const mid = Math.floor(order.length / 2);
    const batched = applyOps(
      applyOps(createReplica(base, 'batch'), order.slice(0, mid)), order.slice(mid));
    assert.deepEqual(batched.nodes, reference.nodes, `batch diverged seed ${seed}`);
  }
  // Reversed arrival too.
  let rev = createReplica(base, 'rev');
  for (const op of [...ops].reverse()) rev = applyOp(rev, op);
  assert.deepEqual(rev.nodes, reference.nodes);
});

test('convergence semantics of the concurrent scenario', () => {
  const s = applyOps(createReplica(base, 'ref'), concurrentOps());
  assert.ok(!ids(s).includes('a'), 'a deleted');
  assert.ok(s.tombstones['a']);
  const x1 = s.nodes.find(n => n.id === 'x1');
  assert.equal(x1?.text, 'X one resurrected', 'update after delete resurrects');
  assert.ok(!s.tombstones['x1']);
  // LWW on b: x stamp (2,x) vs y stamp (2,y) -> y wins deterministically.
  assert.equal(s.nodes.find(n => n.id === 'b')?.text, 'Bravo Y');
  // Move vs edit both apply for c.
  assert.equal(s.nodes.find(n => n.id === 'c')?.text, 'Charlie X');
  assert.deepEqual([...ids(s)].sort(), ['b', 'c', 'x1', 'x2', 'y1', 'z1']);
});

test('makeOp stamps lamport+1 and opId; applyOp is idempotent + pure', () => {
  const s0 = createReplica(base, 'x');
  const op = makeOp(s0, 'x', { type: 'delete', nodeId: 'b' });
  assert.equal(op.lamport, 1);
  assert.equal(op.opId, 'x:1');
  const s1 = applyOp(s0, op);
  assert.deepEqual(ids(s1), ['a', 'c']);
  assert.deepEqual(ids(s0), ['a', 'b', 'c'], 'input not mutated');
  assert.equal(applyOp(s1, op), s1, 'duplicate opId is a no-op');
  assert.equal(applyOps(s1, [op, op]), s1);
});

test('delete vs update: higher stamp wins both ways', () => {
  const del: SyncOp = { opId: 'y:5', clientId: 'y', lamport: 5, type: 'delete', nodeId: 'b' };
  const updLow: SyncOp = { opId: 'x:3', clientId: 'x', lamport: 3, type: 'update', nodeId: 'b', patch: { text: 'low' } };
  const updHigh: SyncOp = { opId: 'x:9', clientId: 'x', lamport: 9, type: 'update', nodeId: 'b', patch: { text: 'high' } };
  for (const order of [[del, updLow], [updLow, del]]) {
    const s = applyOps(createReplica(base, 'r'), order);
    assert.deepEqual(ids(s), ['a', 'c']);
    assert.equal(s.tombstones['b'].lamport, 5);
  }
  for (const order of [[del, updHigh], [updHigh, del]]) {
    const s = applyOps(createReplica(base, 'r'), order);
    assert.equal(s.nodes.find(n => n.id === 'b')?.text, 'high');
    assert.ok(!s.tombstones['b']);
  }
});

test('insert of existing id ignored; tombstoned id needs beating stamp', () => {
  const dup: SyncOp = { opId: 'x:1', clientId: 'x', lamport: 1, type: 'insert', node: node('b', 'impostor'), afterId: null };
  assert.equal(applyOp(createReplica(base, 'r'), dup).nodes.find(n => n.id === 'b')?.text, 'Bravo');
  const del: SyncOp = { opId: 'y:5', clientId: 'y', lamport: 5, type: 'delete', nodeId: 'b' };
  const reLow: SyncOp = { opId: 'x:3', clientId: 'x', lamport: 3, type: 'insert', node: node('b', 're-low'), afterId: 'a' };
  const reHigh: SyncOp = { opId: 'x:9', clientId: 'x', lamport: 9, type: 'insert', node: node('b', 're-high'), afterId: null };
  assert.deepEqual(ids(applyOps(createReplica(base, 'r'), [del, reLow])), ['a', 'c']);
  const s = applyOps(createReplica(base, 'r'), [reHigh, del]);
  assert.equal(s.nodes.find(n => n.id === 'b')?.text, 're-high');
  assert.deepEqual(ids(s), ['b', 'c', 'a'], 'resurrected at its insert anchor (head; c was chained after b)');
});

test('concurrent inserts after same anchor: deterministic order; fresh insert lands after anchor', () => {
  const ins = (client: string, lamport: number, id: string): SyncOp => ({
    opId: `${client}:${lamport}`, clientId: client, lamport,
    type: 'insert', node: node(id, id), afterId: 'a',
  });
  const ops = [ins('x', 1, 'x1'), ins('y', 1, 'y1'), ins('x', 2, 'x2')];
  const s1 = applyOps(createReplica(base, 'r'), ops);
  const s2 = applyOps(createReplica(base, 'r'), [...ops].reverse());
  assert.deepEqual(ids(s1), ids(s2));
  // Newest sibling closest to anchor, all before pre-existing 'b'.
  assert.deepEqual(ids(s1), ['a', 'x2', 'y1', 'x1', 'b', 'c']);
});

test('concurrent moves LWW; move cycle breaks deterministically', () => {
  const mv = (client: string, lamport: number, nodeId: string, afterId: string | null): SyncOp => ({
    opId: `${client}:${lamport}`, clientId: client, lamport, type: 'move', nodeId, afterId,
  });
  const ops = [mv('x', 1, 'c', null), mv('y', 2, 'c', 'a')];
  assert.deepEqual(ids(applyOps(createReplica(base, 'r'), ops)), ['a', 'c', 'b']);
  assert.deepEqual(ids(applyOps(createReplica(base, 'r'), [...ops].reverse())), ['a', 'c', 'b']);
  // A after B and B after A concurrently: no hang, same result both orders.
  const cycle = [mv('x', 1, 'a', 'b'), mv('y', 1, 'b', 'a')];
  const c1 = applyOps(createReplica(base, 'r'), cycle);
  const c2 = applyOps(createReplica(base, 'r'), [...cycle].reverse());
  assert.deepEqual(ids(c1), ids(c2));
  assert.deepEqual([...ids(c1)].sort(), ['a', 'b', 'c']);
  // Self-move is a no-op.
  assert.deepEqual(ids(applyOp(createReplica(base, 'r'), mv('x', 1, 'b', 'b'))), ['a', 'b', 'c']);
});

test('ops before insert (shadow records) merge by stamp', () => {
  const upd: SyncOp = { opId: 'x:5', clientId: 'x', lamport: 5, type: 'update', nodeId: 'n1', patch: { text: 'patched' } };
  const ins: SyncOp = { opId: 'y:2', clientId: 'y', lamport: 2, type: 'insert', node: node('n1', 'orig'), afterId: 'a' };
  for (const order of [[upd, ins], [ins, upd]]) {
    const s = applyOps(createReplica(base, 'r'), order);
    assert.equal(s.nodes.find(n => n.id === 'n1')?.text, 'patched');
  }
});

test('presence merge: latest per client wins, expired pruned, sorted', () => {
  const now = 100_000;
  const list = [
    { clientId: 'y', user: 'Y', color: '#111', updatedAt: now - 1000 },
    { clientId: 'x', user: 'X old', color: '#222', cursorNodeId: 'a', updatedAt: now - 5000 },
    { clientId: 'gone', user: 'G', color: '#333', updatedAt: now - 60_000 },
  ];
  const merged = mergePresence(list,
    { clientId: 'x', user: 'X', color: '#222', cursorNodeId: 'b', updatedAt: now - 100 },
    now, 30_000);
  assert.deepEqual(merged.map(p => p.clientId), ['x', 'y']);
  assert.equal(merged[0].cursorNodeId, 'b');
  // Stale incoming does not overwrite fresher entry.
  const stale = mergePresence(merged,
    { clientId: 'x', user: 'X stale', color: '#222', updatedAt: now - 9000 }, now);
  assert.equal(stale[0].user, 'X');
});

test('wire protocol: round-trip, validation, catchUp, snapshot', () => {
  let x = createReplica(base, 'x');
  const ops: SyncOp[] = [];
  for (const input of [
    { type: 'insert', node: node('x1', 'X'), afterId: 'a' },
    { type: 'update', nodeId: 'b', patch: { text: 'B2' } },
    { type: 'delete', nodeId: 'c' },
  ] as const) {
    const r = localOp(x, input); x = r.state; ops.push(r.op);
  }
  assert.deepEqual(decodeMessage(encodeMessage(opsMessage(ops))),
    { type: 'ops', ops });
  assert.deepEqual(decodeMessage(encodeMessage(helloMessage(x))),
    helloMessage(x)); // v2.2.0: hello carries seenOpIds+ranges (hole-aware)
  const snap = decodeMessage(encodeMessage(snapshotMessage(x)));
  assert.equal(snap.type, 'snapshot');

  for (const bad of ['not json', '{}', '{"type":"nope"}',
    '{"type":"ops","ops":[{"type":"delete"}]}',
    '{"type":"hello","clientId":1,"lamport":0,"vector":{}}',
    '{"type":"presence","presence":{"clientId":"x"}}']) {
    assert.throws(() => decodeMessage(bad), /decodeMessage/, bad);
  }

  // catchUp by vector and by bare lamport.
  assert.deepEqual(catchUp(x, { x: 1 }).map(o => o.opId), ['x:2', 'x:3']);
  assert.deepEqual(catchUp(x, { x: 3 }), []);
  assert.deepEqual(catchUp(x, {}).map(o => o.opId), ['x:1', 'x:2', 'x:3']);
  assert.deepEqual(catchUp(x, 2).map(o => o.opId), ['x:3']);

  // Fresh replica adopts snapshot; peer then catchUp-syncs to same nodes.
  const fresh = applySnapshot(createReplica([], 'y'), snap);
  assert.deepEqual(fresh.nodes, x.nodes);
  const peer = applyOps(createReplica(base, 'y'),
    catchUp(x, (helloMessage(createReplica(base, 'y')) as { vector: Record<string, number> }).vector));
  assert.deepEqual(peer.nodes, x.nodes);

  // Older snapshot never regresses a newer replica / drops local ops.
  const older = snapshotMessage(applyOp(createReplica(base, 'x'), ops[0]));
  const regressed = applySnapshot(x, older);
  assert.deepEqual(regressed.nodes, x.nodes);
  assert.equal(regressed.lamport, 3);

  // Replica serialization round-trips through re-derivation.
  assert.deepEqual(deserializeReplica(serializeReplica(x)).nodes, x.nodes);
  assert.throws(() => deserializeReplica('{"base":[]}'), /deserializeReplica/);
  // State is plain JSON data.
  assert.deepEqual(JSON.parse(JSON.stringify(x)).nodes, x.nodes);
});

// --- i18n ---

test('i18n: EN and RO catalogs have identical, complete key sets', () => {
  assert.deepEqual(Object.keys(catalogs.ro).sort(), Object.keys(catalogs.en).sort());
  assert.deepEqual(missingKeys(), { en: [], ro: [] });
  assert.ok(Object.keys(catalogs.en).length >= 60);
  for (const [k, v] of Object.entries(catalogs.ro)) assert.ok(v.trim(), `empty ro ${k}`);
  // missingKeys actually detects gaps.
  assert.deepEqual(missingKeys({ en: { a: 'A', b: 'B' }, ro: { a: 'A' } }),
    { en: [], ro: ['b'] });
});

test('i18n: element names present in both locales, RO with diacritics', () => {
  const kinds = ['sceneHeading', 'action', 'character', 'parenthetical',
    'dialogue', 'transition', 'shot', 'centered', 'lyric', 'section',
    'synopsis'] as const;
  for (const kind of kinds) {
    assert.ok(elementName('en', kind).length > 0, kind);
    assert.ok(elementName('ro', kind).length > 0, kind);
  }
  assert.equal(elementName('ro', 'sceneHeading'), 'Titlu de scenă');
  assert.equal(elementName('ro', 'action'), 'Acțiune');
  assert.equal(elementName('ro', 'shot'), 'Cadru');
  assert.equal(elementName('en', 'shotList' as never), 'element.shotList'); // unknown -> key
  assert.equal(t('ro', 'ui.shotList'), 'Listă de cadre');
  assert.equal(t('ro', 'ui.callSheet'), 'Foaie de chemare');
});

test('i18n: interpolation, fallback chain, bound translator', () => {
  assert.equal(t('en', 'ui.pageOf', { page: 3, total: 90 }), 'Page 3 of 90');
  assert.equal(t('ro', 'ui.pageOf', { page: 3, total: 90 }), 'Pagina 3 din 90');
  assert.equal(t('ro', 'report.scenesCount', { count: 42 }), '42 scene');
  // Missing param leaves placeholder; unknown key returns itself.
  assert.equal(t('en', 'ui.pageOf', { page: 3 }), 'Page 3 of {total}');
  assert.equal(t('ro', 'no.such.key'), 'no.such.key');
  const ro = createTranslator('ro');
  assert.equal(ro('ui.save'), 'Salvează');
  assert.equal(ro('ui.pageOf', { page: 1, total: 2 }), 'Pagina 1 din 2');
  const en = createTranslator('en');
  assert.equal(en('ui.exportPdf'), 'Export PDF');
});

test('i18n: isLocale guard and Intl formatting', () => {
  assert.ok(isLocale('en') && isLocale('ro'));
  assert.ok(!isLocale('fr') && !isLocale(42) && !isLocale(null));
  assert.equal(formatNumber('en', 1234.5), '1,234.5');
  assert.match(formatNumber('ro', 1234.5), /1\.234,5/);
  const d = new Date(Date.UTC(2026, 11, 22));
  assert.match(formatDate('en', d, { timeZone: 'UTC', year: 'numeric' }), /2026/);
  assert.match(formatDate('ro', d, { timeZone: 'UTC', month: 'long' }), /decembrie/);
});
