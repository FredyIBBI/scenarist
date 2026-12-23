// Regression tests for the v2.2 round-4 core fix batch G:
// Fountain @-forced transition-shaped cue ('@CUT TO:' was re-parsed
// as a transition), dot-first scene heading ('.ANA' serialized to
// '..ANA' and re-parsed as action), and marker-first dialogue
// parity with desktop (dialogue context wins).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string, extra: object = {}): ScriptNode =>
  ({ id: `n${++seq}`, kind, text, ...extra } as ScriptNode);
const doc = (nodes: ScriptNode[], titlePage = { title: 'T' }): ScriptDocument =>
  ({ id: 'd', titlePage, nodes, pageSize: 'us-letter' });
const rt = (nodes: ScriptNode[]) =>
  parseFountain(serializeFountain(doc(nodes))).nodes;
const kinds = (nodes: ScriptNode[]) => rt(nodes).map(x => [x.kind, x.text]);
const parse = (src: string) =>
  parseFountain(src).nodes.map(x => [x.kind, x.text]);

test('fountain: @-forced transition-shaped cue is a character, not a transition', () => {
  assert.deepEqual(parse('@CUT TO:\nHi\n'),
    [['character', 'CUT TO:'], ['dialogue', 'Hi']]);
  assert.deepEqual(parse('@DISSOLVE TO:\n(beat)\nHi\n'),
    [['character', 'DISSOLVE TO:'], ['parenthetical', '(beat)'],
     ['dialogue', 'Hi']]);
  for (const cue of ['CUT TO:', 'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.']) {
    assert.deepEqual(kinds([n('character', cue), n('dialogue', 'Hi')]),
      [['character', cue], ['dialogue', 'Hi']], cue);
  }
  // Dual-dialogue sides with a transition-shaped cue, either side.
  const left = rt([n('dualDialogue', '', {
    left: { character: 'CUT TO:', dialogue: 'Hi' },
    right: { character: 'BOB', dialogue: 'Yo' } })]);
  assert.equal(left[0].kind, 'dualDialogue');
  if (left[0].kind === 'dualDialogue')
    assert.equal(left[0].left.character, 'CUT TO:');
  const right = rt([n('dualDialogue', '', {
    left: { character: 'ANA', dialogue: 'Hi' },
    right: { character: 'CUT TO:', dialogue: 'Yo' } })]);
  assert.equal(right[0].kind, 'dualDialogue');
  if (right[0].kind === 'dualDialogue')
    assert.equal(right[0].right.character, 'CUT TO:');
  // A real transition stays a transition, bare and @-prefixed text.
  assert.deepEqual(kinds([n('transition', 'CUT TO:'), n('action', 'x')]),
    [['transition', 'CUT TO:'], ['action', 'x']]);
  assert.deepEqual(parse('CUT TO:\n\nINT. X - DAY\n'),
    [['transition', 'CUT TO:'], ['sceneHeading', 'INT. X - DAY']]);
  assert.deepEqual(kinds([n('transition', '@CUT TO:'), n('action', 'x')]),
    [['transition', '@CUT TO:'], ['action', 'x']]);
});

test('fountain: dot-first scene heading round-trips, .. action stays action', () => {
  for (const heading of ['.ANA', '...', '.', '..ANA',
      '.INT. HOUSE - DAY']) {
    assert.deepEqual(
      kinds([n('sceneHeading', heading), n('action', 'x')]),
      [['sceneHeading', heading], ['action', 'x']], heading);
  }
  // Dot-first heading keeps its scene number.
  const numbered = rt([n('sceneHeading', '.ANA', { sceneNumber: '12' })]);
  assert.deepEqual(numbered.map(x => [x.kind, x.text]),
    [['sceneHeading', '.ANA']]);
  assert.equal(numbered[0].kind === 'sceneHeading' &&
    numbered[0].sceneNumber, '12');
  // Serialized form is dot-space-text, never the action-shaped '..ANA'.
  assert.match(serializeFountain(doc([n('sceneHeading', '.ANA')])),
    /^\. \.ANA$/m);
  // '..ANA' in a file is still action, and ordinary headings are
  // unchanged (forced and slugline).
  assert.deepEqual(parse('..ANA\n'), [['action', '..ANA']]);
  assert.deepEqual(kinds([n('sceneHeading', 'JOHN'), n('action', 'x')]),
    [['sceneHeading', 'JOHN'], ['action', 'x']]);
  assert.deepEqual(
    kinds([n('sceneHeading', 'INT. HOUSE - DAY'), n('action', 'x')]),
    [['sceneHeading', 'INT. HOUSE - DAY'], ['action', 'x']]);
});

test('fountain: marker-first dialogue round-trips as dialogue (desktop parity)', () => {
  for (const line of ['@hello', '!hello', '> hello', '# hello',
      '.hello', 'INT. HOUSE - DAY', '/* hello */', '= hello']) {
    assert.deepEqual(
      kinds([n('character', 'ANA'), n('dialogue', line),
             n('action', 'After.')]),
      [['character', 'ANA'], ['dialogue', line], ['action', 'After.']],
      line);
  }
  // Backslash-paren action is action in core too.
  assert.deepEqual(kinds([n('action', '\\(beat)')]),
    [['action', '\\(beat)']]);
});
