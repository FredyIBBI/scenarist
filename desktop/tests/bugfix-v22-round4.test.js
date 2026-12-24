'use strict';
/* v2.2 round-4 fix batch G (desktop): Fountain dialogue starting with
   an element marker (@ ! > # . INT. /* = …) re-parsed as that element
   or deleted — dialogue context now wins in the parser (core parity);
   transition-shaped cue ('CUT TO:') @-forced in the serializer;
   backslash-paren action ('\(beat)') !-forced instead of re-parsing
   as an orphan parenthetical. */
const test = require('node:test');
const assert = require('node:assert');
const L = require('../app/logic.js');

const B = (kind, text, extra) =>
  Object.assign({ id: kind + '-' + text, kind, text }, extra || {});
const fountain = blocks =>
  L.toFountain(L.normalizeState({ title: 'T', blocks }));
const rt = blocks => L.parseFountain(fountain(blocks)).blocks
  .map(b => [b.kind, b.text]);
const parse = src => L.parseFountain(src).blocks.map(b => [b.kind, b.text]);

test('fountain: marker-first dialogue round-trips as dialogue', () => {
  for (const line of ['@hello', '!hello', '> hello', '> hello <',
      '# hello', '.hello', '..hello', 'INT. HOUSE - DAY',
      'EXT. ROAD - NIGHT #12#', '/* hello */', '= hello', '~hello',
      '!! hello', '\\> hello', '[[hello]]', '===', 'CUT TO:']) {
    assert.deepEqual(
      rt([B('character', 'ANA'), B('dialogue', line),
          B('action', 'After.')]),
      [['character', 'ANA'], ['dialogue', line], ['action', 'After.']],
      line);
  }
  // Slugline-shaped dialogue forces the cue (@ANA) so cue detection
  // cannot read caps + slugline as action + heading.
  assert.match(
    fountain([B('character', 'ANA'),
      B('dialogue', 'INT. HOUSE - DAY')]),
    /@ANA\nINT\. HOUSE - DAY/);
  // Marker dialogue after a parenthetical, and in dual dialogue.
  assert.deepEqual(
    rt([B('character', 'ANA'), B('parenthetical', '(beat)'),
        B('dialogue', 'INT. HOUSE - DAY')]),
    [['character', 'ANA'], ['parenthetical', '(beat)'],
     ['dialogue', 'INT. HOUSE - DAY']]);
  const dual = L.parseFountain(fountain([
    B('character', 'ANA', { dual: 'left' }),
    B('dialogue', 'INT. HOUSE - DAY', { dual: 'left' }),
    B('character', 'BOB', { dual: 'right' }),
    B('dialogue', '@yo', { dual: 'right' })]));
  assert.deepEqual(dual.blocks.map(b => [b.kind, b.text, b.dual || null]),
    [['character', 'ANA', 'left'],
     ['dialogue', 'INT. HOUSE - DAY', 'left'],
     ['character', 'BOB', 'right'], ['dialogue', '@yo', 'right']]);
});

test('fountain: dialogue context wins on raw import, markers outside speech unchanged', () => {
  assert.deepEqual(parse('ANA\n@hello\n\nBOB\n> hello\n'),
    [['character', 'ANA'], ['dialogue', '@hello'],
     ['character', 'BOB'], ['dialogue', '> hello']]);
  assert.deepEqual(parse('ANA\n/* spoken */\n'),
    [['character', 'ANA'], ['dialogue', '/* spoken */']]);
  assert.deepEqual(parse('ANA\n= spoken\n'),
    [['character', 'ANA'], ['dialogue', '= spoken']]);
  // Outside a speech the same markers keep their element meaning:
  // boneyard preserved as a non-printing block; '=' is a synopsis.
  assert.deepEqual(
    parse('/* cut\nmore */\n\n= synopsis\n\n# Act One\n\nCUT TO:\n\n' +
      'INT. HOUSE - DAY\n'),
    [['action', 'cut more'], ['section', 'synopsis'], ['section', 'Act One'], ['transition', 'CUT TO:'],
     ['sceneHeading', 'INT. HOUSE - DAY']]);
  // Ambiguous raw caps line before a slugline is still action +
  // heading (only the serializer knows it was a cue, and @-forces it).
  assert.deepEqual(parse('SOMETHING HAPPENS\nINT. HOUSE - DAY\n'),
    [['action', 'SOMETHING HAPPENS'],
     ['sceneHeading', 'INT. HOUSE - DAY']]);
  // A parenthetical-shaped line still splits out of a speech.
  assert.deepEqual(parse('ANA\nHello\n(beat)\nAgain\n'),
    [['character', 'ANA'], ['dialogue', 'Hello'],
     ['parenthetical', '(beat)'], ['dialogue', 'Again']]);
});

test('fountain: transition-shaped cue is @-forced, real transition stays', () => {
  for (const cue of ['CUT TO:', 'DISSOLVE TO:', 'FADE IN:', 'FADE OUT']) {
    assert.deepEqual(
      rt([B('character', cue), B('dialogue', 'Hi')]),
      [['character', cue], ['dialogue', 'Hi']], cue);
    assert.match(fountain([B('character', cue), B('dialogue', 'Hi')]),
      new RegExp('@' + cue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.deepEqual(
    rt([B('character', 'DISSOLVE TO:'), B('parenthetical', '(beat)'),
        B('dialogue', 'Hi')]),
    [['character', 'DISSOLVE TO:'], ['parenthetical', '(beat)'],
     ['dialogue', 'Hi']]);
  // Extension after the colon is not transition-shaped; still a cue.
  assert.deepEqual(
    rt([B('character', 'CUT TO: (V.O.)'), B('dialogue', 'Hi')]),
    [['character', 'CUT TO: (V.O.)'], ['dialogue', 'Hi']]);
  // @-forced cue parses as character; bare line is a transition.
  assert.deepEqual(parse('@CUT TO:\nHi\n'),
    [['character', 'CUT TO:'], ['dialogue', 'Hi']]);
  assert.deepEqual(rt([B('transition', 'CUT TO:'), B('action', 'x')]),
    [['transition', 'CUT TO:'], ['action', 'x']]);
});

test('fountain: backslash-paren action is !-forced, not a parenthetical', () => {
  assert.match(fountain([B('action', '\\(beat)')]), /!\\\(beat\)/);
  assert.deepEqual(rt([B('action', '\\(beat)')]),
    [['action', '\\(beat)']]);
  assert.deepEqual(
    rt([B('action', '\\(beat)'), B('action', 'Leaves.')]),
    [['action', '\\(beat)'], ['action', 'Leaves.']]);
  // Same backslash class: '\> …' action is not orphan dialogue.
  assert.deepEqual(rt([B('action', '\\> hi')]), [['action', '\\> hi']]);
  // The orphan-parenthetical encoding itself still parses as one,
  // and dialogue '\(beat)' keeps its backslash.
  assert.deepEqual(parse('\\(beat)\nHello\n'),
    [['parenthetical', '(beat)'], ['dialogue', 'Hello']]);
  assert.deepEqual(
    rt([B('character', 'ANA'), B('dialogue', '\\(beat)')]),
    [['character', 'ANA'], ['dialogue', '\\(beat)']]);
});

test('fountain: dot-first scene heading round-trips (core parity)', () => {
  assert.deepEqual(rt([B('sceneHeading', '.ANA'), B('action', 'x')]),
    [['sceneHeading', '.ANA'], ['action', 'x']]);
  assert.deepEqual(rt([B('sceneHeading', '...'), B('action', 'x')]),
    [['sceneHeading', '...'], ['action', 'x']]);
});
