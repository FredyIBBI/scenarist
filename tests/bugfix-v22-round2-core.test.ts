// Regression tests for the v2.2 round-2 core fix batch (items 1-9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';
import * as CS from '../src/collab-sync.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { paginate } from '../src/pagination.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import { renderDocx, unzipEntries } from '../src/docx.ts';
import { renderRtf } from '../src/rtf.ts';
import { evaluateBechdel } from '../src/analytics.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string, extra: object = {}): ScriptNode =>
  ({ id: `n${++seq}`, kind, text, ...extra } as ScriptNode);
const doc = (nodes: ScriptNode[]): ScriptDocument =>
  ({ id: 'd', titlePage: {}, nodes, pageSize: 'us-letter' });
const rt = (nodes: ScriptNode[]) =>
  parseFountain(serializeFountain(doc(nodes))).nodes;

// --- 1: hello seen/ranges + CatchUpRequest as SyncMessage -------------------
test('1: helloMessage emits seenOpIds/ranges; catchUp request encode/decode', () => {
  let st = CS.createReplica([], 's');
  const made: CS.SyncOp[] = [];
  for (let i = 0; i < 3; i++) {
    const r = CS.localOp(st, { type: 'insert',
      node: { id: `m${i}`, kind: 'action', text: `${i}` },
      afterId: i ? `m${i - 1}` : null });
    st = r.state; made.push(r.op);
  }
  const hello = CS.decodeMessage(CS.encodeMessage(CS.helloMessage(st)));
  assert.equal(hello.type, 'hello');
  if (hello.type === 'hello') {
    assert.deepEqual(hello.seenOpIds, st.seenOpIds);
    assert.deepEqual(hello.ranges, st.ranges);
    assert.deepEqual(CS.catchUp(st, hello), []); // nothing missing
  }
  // Hole-aware through the wire: peer saw only lamport 3.
  const peer = CS.applyOp(CS.createReplica([], 'p'), made[2]);
  const peerHello = CS.decodeMessage(CS.encodeMessage(CS.helloMessage(peer)));
  assert.deepEqual(CS.catchUp(st, peerHello).map(o => o.opId), ['s:1', 's:2']);
  // CatchUpRequest is a SyncMessage end to end.
  const req = CS.decodeMessage(CS.encodeMessage(CS.catchUpRequest(peer)));
  assert.equal(req.type, 'catchUp');
  assert.deepEqual(CS.catchUp(st, req).map(o => o.opId), ['s:1', 's:2']);
  assert.throws(() => CS.decodeMessage('{"type":"catchUp"}'), /malformed catchUp/);
  assert.throws(() => CS.decodeMessage(
    '{"type":"catchUp","seenOpIds":[1]}'), /malformed catchUp/);
  assert.throws(() => CS.decodeMessage(
    '{"type":"catchUp","ranges":{"s":[[3,1]]}}'), /malformed catchUp/);
});

// --- 2: nonce-aware ranges / opId-array catch-up ----------------------------
test('2: catchUp nonce-aware: bare opId and ranges never lose a fork op', () => {
  const fork = (nonce: string, id: string): CS.SyncOp => ({
    opId: 's:1', clientId: 's', lamport: 1, nonce, type: 'insert',
    node: { id, kind: 'action', text: id }, afterId: null });
  const st = CS.applyOps(CS.createReplica([], 'me'), [fork('a', 'x'), fork('b', 'y')]);
  // Bare opId is ambiguous between forks: resend both (peer dedupes).
  assert.deepEqual(CS.catchUp(st, ['s:1']).map(o => o.nonce), ['a', 'b']);
  // Exact opKey proves one fork; the other is still sent.
  assert.deepEqual(CS.catchUp(st, ['s:1#a']).map(o => o.nonce), ['b']);
  // Ranges alone cannot tell colliding forks apart: resend both.
  assert.deepEqual(
    CS.catchUp(st, { ranges: { s: [[1, 1]] } }).map(o => o.nonce), ['a', 'b']);
  assert.deepEqual(CS.catchUp(st,
    { seenOpIds: ['s:1#a'], ranges: { s: [[1, 1]] } }).map(o => o.nonce), ['b']);
  // Legacy no-nonce op: bare opId and ranges both prove it.
  const legacy: CS.SyncOp = { opId: 's:1', clientId: 's', lamport: 1,
    type: 'insert', node: { id: 'x', kind: 'action', text: 'x' }, afterId: null };
  const lst = CS.applyOp(CS.createReplica([], 'me'), legacy);
  assert.deepEqual(CS.catchUp(lst, ['s:1']), []);
  assert.deepEqual(CS.catchUp(lst, { ranges: { s: [[1, 1]] } }), []);
  // Partial seenOpIds + full ranges: no needless resend.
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

// --- 3: actionNeedsForce checks all lines -----------------------------------
test('3: fountain action with slugline on line 2+ is forced', () => {
  assert.deepEqual(
    rt([n('action', 'He enters.\nINT. HOUSE - DAY')]).map(x => [x.kind, x.text]),
    [['action', 'He enters.\nINT. HOUSE - DAY']]);
  assert.deepEqual(
    rt([n('action', 'He enters.\nSlowly.\nEXT. STREET - NIGHT\nMore.')])
      .map(x => [x.kind, x.text]),
    [['action', 'He enters.\nSlowly.\nEXT. STREET - NIGHT\nMore.']]);
  assert.match(serializeFountain(doc([n('action', 'He enters.\nINT. HOUSE - DAY')])),
    /^!He enters\./);
});

// --- 4: cue marker prefixes + trailing caret --------------------------------
test('4: fountain cue marker prefixes @-forced; trailing ^ escaped, no merge', () => {
  for (const name of ['@JOHN', '!JOHN', '.JOHN', '>JOHN', '~JOHN', '# JOHN',
      '=JOHN', '[[JOHN]]', '/*JOHN', '(JOHN)']) {
    assert.deepEqual(
      rt([n('character', name), n('dialogue', 'Hi')]).map(x => [x.kind, x.text]),
      [['character', name], ['dialogue', 'Hi']], name);
  }
  for (const name of ['MARY ^', 'MARY^']) {
    const nodes = rt([n('character', 'ANA'), n('dialogue', 'Hi'),
      n('character', name), n('dialogue', 'Yo')]);
    assert.deepEqual(nodes.map(x => [x.kind, x.text]),
      [['character', 'ANA'], ['dialogue', 'Hi'],
       ['character', name], ['dialogue', 'Yo']], name);
    assert.ok(!nodes.some(x => x.kind === 'dualDialogue'));
  }
  // Dual sides whose names end in ^ keep the caret and still merge.
  const dual = rt([n('dualDialogue', '', {
    left: { character: 'MARY ^', dialogue: 'Hi' },
    right: { character: 'BOB ^', dialogue: 'Yo' } })]);
  assert.equal(dual[0].kind, 'dualDialogue');
  if (dual[0].kind === 'dualDialogue') {
    assert.equal(dual[0].left.character, 'MARY ^');
    assert.equal(dual[0].right.character, 'BOB ^');
  }
});

// --- 5: empty/blank dialogue, action, section; orphan parenthetical --------
test('5: fountain empty/leading-blank dialogue, empty action/section, orphan paren', () => {
  const kinds = (nodes: ScriptNode[]) => rt(nodes).map(x => [x.kind, x.text]);
  assert.deepEqual(kinds([n('character', 'JOHN'), n('dialogue', ''),
    n('action', 'Leaves.')]),
    [['character', 'JOHN'], ['dialogue', ''], ['action', 'Leaves.']]);
  assert.deepEqual(kinds([n('character', 'JOHN'), n('dialogue', '')]),
    [['character', 'JOHN'], ['dialogue', '']]); // at EOF
  assert.deepEqual(kinds([n('character', 'JOHN'), n('dialogue', '\nHello')]),
    [['character', 'JOHN'], ['dialogue', '\nHello']]);
  assert.deepEqual(kinds([n('character', 'JOHN'), n('dialogue', 'Hello\n')]),
    [['character', 'JOHN'], ['dialogue', 'Hello\n']]);
  assert.deepEqual(kinds([n('character', 'JOHN'), n('dialogue', '\n')]),
    [['character', 'JOHN'], ['dialogue', '\n']]);
  assert.deepEqual(kinds([n('action', ''), n('action', 'Next.')]),
    [['action', ''], ['action', 'Next.']]);
  assert.deepEqual(kinds([n('action', '\nHello'), n('action', 'Next.')]),
    [['action', '\nHello'], ['action', 'Next.']]);
  assert.deepEqual(kinds([n('action', 'Hello\n\nWorld'), n('action', 'Next.')]),
    [['action', 'Hello\n\nWorld'], ['action', 'Next.']]);
  const sec = rt([n('section', '', { depth: 2 }), n('action', 'Next.')]);
  assert.deepEqual(sec.map(x => [x.kind, x.text]),
    [['section', ''], ['action', 'Next.']]);
  assert.equal(sec[0].kind === 'section' && sec[0].depth, 2);
  assert.deepEqual(kinds([n('action', 'He waits.'),
    n('parenthetical', '(beat)'), n('action', 'Leaves.')]),
    [['action', 'He waits.'], ['parenthetical', '(beat)'],
     ['action', 'Leaves.']]);
  assert.deepEqual(kinds([n('parenthetical', '(beat)'), n('dialogue', 'Hello')]),
    [['parenthetical', '(beat)'], ['dialogue', 'Hello']]);
  assert.deepEqual(kinds([n('parenthetical', '(beat)'), n('dialogue', ''),
    n('action', 'Leaves.')]),
    [['parenthetical', '(beat)'], ['dialogue', ''], ['action', 'Leaves.']]);
});

// --- 6: localOp sanitized broadcast op ---------------------------------------
test('6: localOp returns sanitized wire-valid op', () => {
  const st = CS.createReplica([{ id: 'a', kind: 'action', text: 'A' }], 'me');
  const r = CS.localOp(st, { type: 'update', nodeId: 'a',
    patch: { text: 'ok', bogus: 1, category: 'bogus',
      kind: 'dualDialogue' } as never });
  assert.equal(CS.isSyncOp(r.op), true);
  assert.deepEqual(r.op.type === 'update' && r.op.patch, { text: 'ok' });
  const wire = CS.decodeMessage(CS.encodeMessage(CS.opsMessage([r.op])));
  assert.equal(wire.type, 'ops');
  assert.equal(r.state.nodes[0].text, 'ok');
  // Insert with junk fields / bogus category / note category sanitizes too.
  const ins = CS.localOp(st, { type: 'insert', afterId: 'a',
    node: { id: 'b', kind: 'note', text: 'hi', category: 'bogus',
      notes: [{ id: 'x', text: 't', category: 'bogus', evil: 1 }],
      hacker: true } as never });
  assert.equal(CS.isSyncOp(ins.op), true);
  assert.ok(!JSON.stringify(ins.op).includes('bogus'));
  assert.ok(!JSON.stringify(ins.op).includes('hacker'));
});

// --- 7: dual extension dedupe -------------------------------------------------
test('7: dual dialogue extension printed once in pagination/PDF/DOCX/RTF', () => {
  const dual = n('dualDialogue', '', {
    left: { character: 'ANA (V.O.)', extension: '(V.O.)', dialogue: 'hi' },
    right: { character: 'BOB', extension: '(O.S.)', dialogue: 'yo' } });
  const lines = paginate([dual]).pages[0].lines;
  assert.equal(lines[0].text, 'ANA (V.O.)');
  assert.equal(lines[0].rightText, 'BOB (O.S.)');
  const pdfTexts = buildPdfLayout(doc([dual]))
    .pages.flatMap(p => p.draw.map(d => d.text));
  assert.ok(pdfTexts.includes('ANA (V.O.)'));
  assert.ok(!pdfTexts.some(t => t.includes('(V.O.) (V.O.)')));
  const xml = new TextDecoder().decode(
    unzipEntries(renderDocx(doc([dual]))).get('word/document.xml'));
  assert.equal((xml.match(/\(V\.O\.\)/g) ?? []).length, 1);
  assert.ok(xml.includes('BOB (O.S.)'));
  const rtf = renderRtf(doc([dual]));
  assert.equal((rtf.match(/\(V\.O\.\)/g) ?? []).length, 1);
  assert.ok(rtf.includes('BOB (O.S.)'));
});

// --- 8: Bechdel aliases / pair / characterId ----------------------------------
test('8: Bechdel short-cue->long-name, aliases, pair kept, characterId identity', () => {
  const scene = (...turns: [string, string, object?][]) => [
    n('sceneHeading', 'INT. X - DAY'),
    ...turns.flatMap(([cue, line, extra]) =>
      [n('character', cue, extra ?? {}), n('dialogue', line)])];
  // Short cue matches the long listed name; display is the long name.
  const short = evaluateBechdel(scene(['ANA', 'hi'], ['MARIA', 'yo']),
    { women: ['Ana Maria', 'Maria'], topicNotAboutMan: true });
  assert.equal(short.passes, true);
  assert.deepEqual(short.criteria.twoNamedWomen.names, ['ANA MARIA', 'MARIA']);
  assert.deepEqual(short.conversations[0].women, ['ANA MARIA', 'MARIA']);
  // Profile aliases match; ambiguous short cue matches neither woman.
  const alias = evaluateBechdel(scene(['ANI', 'hi'], ['MARIA', 'yo']),
    { characters: [{ id: 'c1', name: 'Ana Maria', aliases: ['Ani'], gender: 'female' },
                   { id: 'c2', name: 'Maria', gender: 'female' }],
      topicNotAboutMan: true });
  assert.equal(alias.passes, true);
  const amb = evaluateBechdel(scene(['ANA', 'hi'], ['MARIA', 'yo']),
    { women: ['Ana Maria', 'Ana Elena', 'Maria'], topicNotAboutMan: true });
  assert.deepEqual(amb.criteria.twoNamedWomen.names, ['MARIA']);
  // Three women talking: the pair is the first two, never overwritten.
  const trio = evaluateBechdel(
    scene(['ANA', 'hi'], ['MARIA', 'yo'], ['ELENA', 'hey']),
    { women: ['Ana', 'Maria', 'Elena'], topicNotAboutMan: true });
  assert.deepEqual(trio.conversations[0].women, ['ANA', 'MARIA']);
  assert.equal(trio.conversations[0].lines.length, 3);
  // Same characterId under two cue names = one person (no self-conversation).
  const sameId = evaluateBechdel(scene(
    ['ANA', 'hi', { characterId: 'c1' }],
    ['ANA MARIA', 'yo', { characterId: 'c1' }],
    ['MARIA', 'hey']),
    { women: ['Ana', 'Ana Maria', 'Maria'], topicNotAboutMan: true });
  assert.deepEqual(sameId.criteria.twoNamedWomen.names, ['ANA', 'MARIA']);
  assert.equal(sameId.conversations.length, 1);
  // Two characterIds under one cue name = two people.
  const diffId = evaluateBechdel(scene(
    ['ANA', 'hi', { characterId: 'c1' }],
    ['ANA', 'yo', { characterId: 'c2' }]),
    { women: ['Ana'], topicNotAboutMan: true });
  assert.equal(diffId.criteria.twoNamedWomen.pass, true);
  assert.equal(diffId.passes, true);
  // characterId resolves a profile even under an unlisted alias cue, and
  // a foreign characterId does not claim a name-matched profile.
  const byId = evaluateBechdel(scene(
    ['ANI', 'hi', { characterId: 'c1' }], ['MARIA', 'yo']),
    { characters: [{ id: 'c1', name: 'Ana Maria', gender: 'female' }],
      women: ['Maria'], topicNotAboutMan: true });
  assert.equal(byId.passes, true);
  const foreign = evaluateBechdel(scene(
    ['ANA', 'hi', { characterId: 'c9' }], ['MARIA', 'yo']),
    { characters: [{ id: 'c1', name: 'Ana', gender: 'female' },
                   { id: 'c2', name: 'Maria', gender: 'female' }],
      topicNotAboutMan: true });
  assert.deepEqual(foreign.criteria.twoNamedWomen.names, ['MARIA']);
});

// --- 9: blank page semantics / eighths ----------------------------------------
test('9: blank pages consistent; synthetic blank line does not inflate eighths', () => {
  const blankKinds = (nodes: ScriptNode[]) =>
    paginate(nodes).pages.map(p => p.lines.map(l => l.kind));
  assert.deepEqual(blankKinds([]), [['blank']]);                 // empty doc
  assert.deepEqual(blankKinds([n('section', 'Act', { depth: 1 })]),
    [['blank']]);                                                // non-printing only
  assert.deepEqual(blankKinds([n('pageBreak', '')]),
    [['blank'], ['blank']]);
  assert.deepEqual(blankKinds([n('pageBreak', ''), n('action', 'x')]),
    [['blank'], ['action']]);
  assert.deepEqual(blankKinds([n('action', 'x'), n('pageBreak', '')]),
    [['action'], ['blank']]);
  assert.deepEqual(blankKinds([n('action', 'x'), n('pageBreak', ''),
    n('pageBreak', ''), n('action', 'y')]),
    [['action'], ['blank'], ['action']]);
  // A blank page inside a scene adds no eighths lines.
  const scene = [n('sceneHeading', 'INT. X - DAY'),
    n('action', 'one'), n('action', 'two')];
  const plain = paginate(scene).sceneEighths[0];
  const withBlank = paginate([...scene, n('pageBreak', ''), n('pageBreak', ''),
    n('sceneHeading', 'INT. Y - DAY'), n('action', 'three')]).sceneEighths;
  assert.equal(withBlank[0].lines, plain.lines);
  assert.equal(withBlank[0].eighths, plain.eighths);
  assert.equal(withBlank.length, 2);
});
