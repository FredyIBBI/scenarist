// Regression tests for the v2.2 round-3 core fix batch F:
// Fountain first-action title-page-like, (beat) action, dialogue
// starting with a parenthetical line, empty scene heading + number;
// Bechdel empty dialogue; collab-sync catchUp fork via hello +
// integer validation in decodeMessage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';
import * as CS from '../src/collab-sync.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { evaluateBechdel } from '../src/analytics.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string, extra: object = {}): ScriptNode =>
  ({ id: `n${++seq}`, kind, text, ...extra } as ScriptNode);
const doc = (nodes: ScriptNode[], titlePage = {}): ScriptDocument =>
  ({ id: 'd', titlePage, nodes, pageSize: 'us-letter' });
const rt = (nodes: ScriptNode[]) =>
  parseFountain(serializeFountain(doc(nodes))).nodes;
const kinds = (nodes: ScriptNode[]) => rt(nodes).map(x => [x.kind, x.text]);

test('fountain: first action title-page-like is forced, not eaten', () => {
  assert.deepEqual(kinds([n('action', 'Title: Foo\nBar')]),
    [['action', 'Title: Foo\nBar']]);
  assert.deepEqual(kinds([n('action', 'Author: Ana'), n('action', 'Next.')]),
    [['action', 'Author: Ana'], ['action', 'Next.']]);
  // Unknown key padded by another key line also triggers the parser.
  assert.deepEqual(kinds([n('action', 'Foo: bar'), n('action', 'Baz: qux')]),
    [['action', 'Foo: bar'], ['action', 'Baz: qux']]);
  // With a real title page the same action needs no force and survives.
  const withTp = parseFountain(serializeFountain(
    doc([n('action', 'Title: Foo')], { title: 'Real' })));
  assert.equal(withTp.titlePage.title, 'Real');
  assert.deepEqual(withTp.nodes.map(x => [x.kind, x.text]),
    [['action', 'Title: Foo']]);
  // A real title page still parses as metadata.
  const tp = parseFountain('Title: My Film\nAuthor: Ana\n\nINT. X - DAY\n');
  assert.equal(tp.titlePage.title, 'My Film');
  assert.equal(tp.nodes[0].kind, 'sceneHeading');
});

test('fountain: (beat) action and paren-first dialogue round-trip', () => {
  assert.deepEqual(kinds([n('action', '(beat)\nLeaves.')]),
    [['action', '(beat)\nLeaves.']]);
  assert.deepEqual(kinds([n('action', '(BEAT)'), n('action', 'Leaves.')]),
    [['action', '(BEAT)'], ['action', 'Leaves.']]);
  assert.deepEqual(
    kinds([n('character', 'ANA'), n('dialogue', '(beat)\nHello')]),
    [['character', 'ANA'], ['dialogue', '(beat)\nHello']]);
  assert.deepEqual(
    kinds([n('character', 'ANA'), n('dialogue', '(beat)')]),
    [['character', 'ANA'], ['dialogue', '(beat)']]);
  assert.deepEqual(
    kinds([n('character', 'ANA'), n('dialogue', '\\(beat)')]),
    [['character', 'ANA'], ['dialogue', '\\(beat)']]);
  // A real parenthetical still parses as one.
  assert.deepEqual(
    kinds([n('character', 'ANA'), n('parenthetical', '(beat)'),
      n('dialogue', 'Hello')]),
    [['character', 'ANA'], ['parenthetical', '(beat)'],
     ['dialogue', 'Hello']]);
  // Dual side dialogue starting with '(' (no parenthetical field).
  const dual = rt([n('dualDialogue', '', {
    left: { character: 'ANA', dialogue: '(beat)\nHi' },
    right: { character: 'BOB', dialogue: 'Yo' } })]);
  assert.equal(dual[0].kind, 'dualDialogue');
  if (dual[0].kind === 'dualDialogue')
    assert.equal(dual[0].left.dialogue, '(beat)\nHi');
});

test('fountain: empty scene heading + scene number; empty dual', () => {
  const scene = rt([n('sceneHeading', '', { sceneNumber: '12' }),
    n('action', 'x')]);
  assert.deepEqual(scene.map(x => [x.kind, x.text]),
    [['sceneHeading', ''], ['action', 'x']]);
  assert.equal(scene[0].kind === 'sceneHeading' && scene[0].sceneNumber,
    '12');
  const forced = rt([n('sceneHeading', 'JOHN', { sceneNumber: '3' })]);
  assert.deepEqual(forced.map(x => [x.kind, x.text]),
    [['sceneHeading', 'JOHN']]);
  assert.equal(forced[0].kind === 'sceneHeading' && forced[0].sceneNumber,
    '3');
  const dual = rt([n('dualDialogue', '', {
    left: { character: 'ANA', dialogue: '' },
    right: { character: 'BOB', dialogue: '' } })]);
  assert.equal(dual[0].kind, 'dualDialogue');
  if (dual[0].kind === 'dualDialogue') {
    assert.equal(dual[0].left.dialogue, '');
    assert.equal(dual[0].right.dialogue, '');
  }
});

test('bechdel: empty dialogue is not speech (incl. dual sides)', () => {
  const scene = (...turns: [string, string][]) => [
    n('sceneHeading', 'INT. X - DAY'),
    ...turns.flatMap(([cue, line]) =>
      [n('character', cue), n('dialogue', line)])];
  const empty = evaluateBechdel(scene(['ANA', ''], ['MARIA', '']),
    { women: ['Ana', 'Maria'], topicNotAboutMan: true });
  assert.equal(empty.passes, false);
  assert.deepEqual(empty.criteria.twoNamedWomen.names, []);
  assert.deepEqual(empty.conversations, []);
  const oneEmpty = evaluateBechdel(scene(['ANA', 'hi'], ['MARIA', '  ']),
    { women: ['Ana', 'Maria'], topicNotAboutMan: true });
  assert.equal(oneEmpty.passes, false);
  assert.deepEqual(oneEmpty.criteria.twoNamedWomen.names, ['ANA']);
  const dual = evaluateBechdel([
    n('sceneHeading', 'INT. X - DAY'),
    n('dualDialogue', '', { left: { character: 'ANA', dialogue: '' },
      right: { character: 'MARIA', dialogue: '' } })],
    { women: ['Ana', 'Maria'], topicNotAboutMan: true });
  assert.equal(dual.passes, false);
  // Real lines still pass.
  const real = evaluateBechdel(scene(['ANA', 'hi'], ['MARIA', 'yo']),
    { women: ['Ana', 'Maria'], topicNotAboutMan: true });
  assert.equal(real.passes, true);
});

test('collab-sync: catchUp heals a fork seen through hello', () => {
  const fork = (nonce: string, id: string): CS.SyncOp => ({
    opId: 's:1', clientId: 's', lamport: 1, nonce, type: 'insert',
    node: { id, kind: 'action', text: id }, afterId: null });
  const a = CS.applyOp(CS.createReplica([], 'A'), fork('a', 'x'));
  const b = CS.applyOp(CS.createReplica([], 'B'), fork('b', 'y'));
  const helloB = CS.decodeMessage(CS.encodeMessage(CS.helloMessage(b)));
  const helloA = CS.decodeMessage(CS.encodeMessage(CS.helloMessage(a)));
  assert.deepEqual(CS.catchUp(a, helloB).map(o => o.nonce), ['a'],
    'A sends its fork op to B despite B ranges covering lamport 1');
  assert.deepEqual(CS.catchUp(b, helloA).map(o => o.nonce), ['b']);
  // Bare opId + ranges: bare form is ambiguous, resend the nonce op.
  assert.deepEqual(
    CS.catchUp(a, { seenOpIds: ['s:1'], ranges: { s: [[1, 1]] } })
      .map(o => o.nonce), ['a']);
  // Exact opKey seen: nothing to send. Partial seen + ranges still
  // combines for non-forked ops (no needless resend).
  assert.deepEqual(CS.catchUp(a, helloA), []);
  let s2 = CS.createReplica([], 's');
  const ops: CS.SyncOp[] = [];
  for (let i = 0; i < 3; i++) {
    const r = CS.localOp(s2, { type: 'insert',
      node: { id: `m${i}`, kind: 'action', text: `${i}` }, afterId: null });
    s2 = r.state; ops.push(r.op);
  }
  assert.deepEqual(CS.catchUp(s2,
    { seenOpIds: [CS.opKey(ops[2])], ranges: s2.ranges }), []);
  assert.deepEqual(CS.catchUp(s2, { ranges: s2.ranges }), []);
});

test('collab-sync: decodeMessage rejects fractional lamport/vector/ranges', () => {
  assert.throws(() => CS.decodeMessage(
    '{"type":"hello","clientId":"x","lamport":1.5,' +
    '"vector":{"s":1.5},"seenOpIds":[],"ranges":{"s":[[0.5,1.5]]}}'),
    /malformed hello/);
  assert.throws(() => CS.decodeMessage(
    '{"type":"hello","clientId":"x","lamport":1,"vector":{"s":1.5}}'),
    /malformed hello/);
  assert.throws(() => CS.decodeMessage(
    '{"type":"catchUp","ranges":{"s":[[0.5,1]]}}'),
    /malformed catchUp/);
  assert.throws(() => CS.decodeMessage(
    '{"type":"catchUp","ranges":{"__proto__":[[0,1]]}}'),
    /malformed catchUp/);
  // Integer forms still decode.
  const ok = CS.decodeMessage(
    '{"type":"hello","clientId":"x","lamport":1,"vector":{"s":1},' +
    '"seenOpIds":[],"ranges":{"s":[[0,1]]}}');
  assert.equal(ok.type, 'hello');
});
