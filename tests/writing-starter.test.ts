// v1.8.0 writing-starter tranche: snippets, shot templates, example
// project, advanced shot fields (totals/filters/CSV).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SNIPPET_CATALOG, listSnippets, getSnippet, searchSnippets,
  snippetPlaceholders, insertSnippet, validateSnippet, createCustomSnippet,
  buildSlugline, normalizeExtension, getCharacterExtension,
  setCharacterExtension, toggleCharacterExtension, toggleExtensionOnNode,
} from '../src/writing-starter.ts';
import {
  SHOT_TEMPLATES, applyShotTemplate, templateFromShots,
  validateShotTemplate, serializeShotTemplate, parseShotTemplate,
} from '../src/shot-templates.ts';
import { buildExampleProject, validateExampleProject } from '../src/example-project.ts';
import { shotTotals, filterShots, shotListCsv, scenesOf } from '../src/breakdown.ts';
import { analyzeCoverage } from '../src/coverage.ts';
import { parseSlugline } from '../src/keymap.ts';
import { ELEMENT_KINDS, type ScriptNode, type Shot } from '../src/types.ts';

const REQUIRED_SNIPPETS = [
  // shots
  'close-up', 'extreme-close-up', 'pov', 'over-the-shoulder', 'insert',
  'tracking', 'dolly-in', 'dolly-out', 'crane', 'aerial', 'handheld',
  'steadicam', 'whip-pan', 'rack-focus', 'match-cut-to', 'smash-cut-to',
  'jump-cut',
  // dialogue
  'dialogue-contd', 'dialogue-voice-over', 'dialogue-off-screen',
  'dialogue-pre-lap', 'dialogue-beat', 'dialogue-pause',
  'dialogue-whispering', 'dialogue-overlapping',
  // transitions
  'cut-to', 'dissolve-to', 'fade-in', 'fade-out', 'match-cut', 'time-cut',
  // structures
  'montage', 'series-of-shots', 'intercut', 'flashback', 'flashforward',
  'dream-sequence', 'title-sequence', 'opening-image', 'act-break',
  'coverage-scene', 'dialogue-scene', 'ending',
];

test('snippet catalog: >=45, all required ids, valid kinds/labels/caret', () => {
  assert.ok(SNIPPET_CATALOG.length >= 45, `catalog has ${SNIPPET_CATALOG.length}`);
  for (const id of REQUIRED_SNIPPETS) assert.ok(getSnippet(id), `missing ${id}`);
  assert.equal(new Set(SNIPPET_CATALOG.map(s => s.id)).size, SNIPPET_CATALOG.length);
  for (const category of ['shots', 'dialogue', 'transitions', 'structures'] as const)
    assert.ok(listSnippets(category).length >= 6, category);
  for (const sn of SNIPPET_CATALOG) {
    assert.ok(sn.labelEn.trim() && sn.labelRo.trim(), sn.id);
    assert.ok(sn.blocks.length >= 1, sn.id);
    for (const block of sn.blocks)
      assert.ok(ELEMENT_KINDS.includes(block.kind), `${sn.id}: ${block.kind}`);
    const placeholders = snippetPlaceholders(sn);
    assert.ok(placeholders.length >= 1, `${sn.id} has no placeholder`);
    assert.ok(sn.caretPlaceholderIndex >= 0 &&
      sn.caretPlaceholderIndex < placeholders.length, sn.id);
    assert.equal(validateSnippet(sn).ok, true, sn.id);
  }
  // Romanian labels carry real diacritics somewhere in the catalog.
  assert.ok(SNIPPET_CATALOG.some(s => /[ăâîșț]/i.test(s.labelRo)));
  assert.ok(searchSnippets('plan apropiat').some(s => s.id === 'close-up'));
  assert.ok(searchSnippets('șoptit').some(s => s.id === 'dialogue-whispering'));
  assert.ok(searchSnippets('tranzitii').length >= 6);
});

test('insertSnippet: splices, substitutes, selection on caret placeholder', () => {
  const base: ScriptNode[] = [
    { id: 'a', kind: 'sceneHeading', text: 'INT. KITCHEN - DAY' },
    { id: 'b', kind: 'action', text: 'Ana waits.' },
  ];
  const r = insertSnippet(base, 2, 'dialogue-voice-over', { character: 'ANA' });
  assert.equal(base.length, 2, 'input not mutated');
  assert.equal(r.nodes.length, 4);
  assert.deepEqual(r.insertedIds, r.nodes.slice(2).map(n => n.id));
  const cue = r.nodes[2];
  assert.equal(cue.kind, 'character');
  assert.equal(cue.text, 'ANA (V.O.)');
  assert.equal((cue as { extension?: string }).extension, '(V.O.)');
  assert.equal(r.nodes[3].text, '{{line}}', 'unfilled placeholder stays literal');
  assert.equal(r.selection.placeholder, 'character');
  assert.equal(r.selection.offset, 3, 'caret after substituted value');
  assert.equal(r.placeholders.length, 2);
  assert.equal(r.placeholders[1].filled, false);

  // Unfilled caret placeholder is selected whole for type-over.
  const r2 = insertSnippet(base, 1, 'close-up');
  assert.equal(r2.nodes[1].kind, 'shot');
  assert.equal(r2.selection.nodeIndex, 1);
  assert.equal(r2.nodes[1].text.slice(r2.selection.offset,
    r2.selection.offset + r2.selection.selectionLength), '{{subject}}');
  // Repeated insertion at the same spot still yields unique ids.
  const r3 = insertSnippet(r2.nodes, 1, 'close-up');
  assert.equal(new Set(r3.nodes.map(n => n.id)).size, r3.nodes.length);
  // Out-of-range index clamps; unknown id throws.
  assert.equal(insertSnippet(base, 99, 'cut-to').nodes.length, 4);
  assert.throws(() => insertSnippet(base, 0, 'nope'), RangeError);
  // Structure skeleton inserts a whole scene.
  const scene = insertSnippet([], 0, 'dialogue-scene',
    { location: 'CAFÉ', character_a: 'ANA', character_b: 'ȘTEFAN' });
  assert.equal(scene.nodes[0].text, 'INT. CAFÉ - DAY');
  assert.equal(scenesOf(scene.nodes)[0].characters.join(','), 'ANA,ȘTEFAN');
});

test('custom snippet validation: accepts good, lists every problem', () => {
  const good = createCustomSnippet({
    id: 'my-beat', category: 'dialogue', labelEn: 'My beat', labelRo: 'Pauza mea',
    blocks: [{ kind: 'parenthetical', text: '(beat)' },
             { kind: 'dialogue', text: '{{line}}' }],
  });
  assert.equal(good.caretPlaceholderIndex, 0);
  const bad = validateSnippet({
    id: 'Bad ID!', category: 'nope', labelEn: '', labelRo: 'x',
    blocks: [{ kind: 'banana', text: '' }, { kind: 'action', text: '{{oops' }],
    caretPlaceholderIndex: 9,
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 5, bad.errors.join(' | '));
  assert.throws(() => createCustomSnippet(null), TypeError);
  assert.equal(validateSnippet('nope').ok, false);
});

test('slugline builder: EN/RO times round-trip through parseSlugline', () => {
  assert.equal(buildSlugline({ intExt: 'INT', location: 'liceu', sublocation: 'coridor', time: 'day' }),
    'INT. LICEU - CORIDOR - DAY');
  assert.equal(buildSlugline({ intExt: 'EXT', location: 'curtea școlii', time: 'night', lang: 'ro' }),
    'EXT. CURTEA ȘCOLII - NOAPTE');
  assert.equal(buildSlugline({ intExt: 'I/E', location: 'car', time: 'continuous' }),
    'INT/EXT. CAR - CONTINUOUS');
  for (const lang of ['en', 'ro'] as const)
    for (const time of ['day', 'night', 'dawn', 'dusk', 'continuous', 'later', 'momentsLater'] as const) {
      const slug = buildSlugline({ intExt: 'INT', location: 'HOUSE', time, lang });
      const parsed = parseSlugline(slug);
      assert.equal(parsed?.location, 'HOUSE', slug);
      assert.ok(parsed?.timeOfDay, slug);
    }
  assert.equal(buildSlugline({ intExt: 'INT', location: 'HOUSE' }), 'INT. HOUSE');
  assert.throws(() => buildSlugline({ intExt: 'INT', location: '  ' }), RangeError);
});

test('character extension toggle: add / swap / remove, node sync', () => {
  assert.equal(toggleCharacterExtension('ANA', 'V.O.'), 'ANA (V.O.)');
  assert.equal(toggleCharacterExtension('ANA (V.O.)', 'vo'), 'ANA');
  assert.equal(toggleCharacterExtension('ANA (V.O.)', 'O.S.'), 'ANA (O.S.)');
  assert.equal(toggleCharacterExtension('ȘTEFAN', "CONT'D"), "ȘTEFAN (CONT'D)");
  assert.equal(setCharacterExtension('ANA (PRE-LAP)', null), 'ANA');
  assert.equal(getCharacterExtension('ANA (V.O.)'), 'V.O.');
  assert.equal(getCharacterExtension('ANA'), null);
  assert.equal(normalizeExtension('(contd)'), "CONT'D");
  assert.throws(() => toggleCharacterExtension('ANA', 'banana'), RangeError);
  const node = toggleExtensionOnNode(
    { id: 'c1', kind: 'character', text: 'ANA' }, 'O.S.');
  assert.equal(node.text, 'ANA (O.S.)');
  assert.equal(node.extension, '(O.S.)');
  assert.equal(toggleExtensionOnNode(node, 'O.S.').extension, undefined);
});

test('shot templates: dialogue coverage package + cards + arrow chain', () => {
  assert.deepEqual(SHOT_TEMPLATES.map(t => t.id), [
    'dialogue-coverage', 'action-sequence', 'establishing',
    'insert-set', 'interview', 'music-video']);
  const applied = applyShotTemplate('dialogue-coverage', {
    sceneId: 'sc12', sceneNumber: '12', location: 'KITCHEN',
    characters: ['ANA', 'BOGDAN'],
  });
  // master + OTS pair + 2 singles + reaction
  assert.equal(applied.shots.length, 6);
  assert.deepEqual(applied.shots.map(s => s.number),
    ['12A', '12B', '12C', '12D', '12E', '12F']);
  assert.equal(applied.shots[0].size, 'WS');
  assert.match(applied.shots[0].description, /Master wide — ANA and BOGDAN in KITCHEN/);
  assert.deepEqual(applied.shots.slice(1, 3).map(s => s.size), ['OTS', 'OTS']);
  assert.match(applied.shots[3].description, /single on ANA/);
  assert.match(applied.shots[5].description, /reaction — BOGDAN listening/);
  for (const shot of applied.shots) {
    assert.equal(shot.status, 'planned');
    assert.ok((shot.estSetupMin ?? 0) > 0 && (shot.estShootMin ?? 0) > 0);
    assert.ok(shot.setupGroup);
  }
  assert.equal(applied.shots[0].nextShotId, applied.shots[1].id);
  assert.equal(applied.shots[5].prevShotId, applied.shots[4].id);
  // Card specs: code placeholder, linked to shots; arrows chain pairs.
  assert.equal(applied.cards.length, 6);
  assert.ok(applied.cards.every(c => c.code === '{{code}}'));
  assert.deepEqual(applied.cards.map(c => c.shotId), applied.shots.map(s => s.id));
  assert.equal(applied.arrows.length, 5);
  assert.deepEqual(applied.arrows.map(a => [a.fromIndex, a.toIndex]),
    [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
  // Three speakers -> three singles; startIndex appends numbering.
  const trio = applyShotTemplate('dialogue-coverage',
    { sceneId: 's', sceneNumber: '3', location: 'BAR', characters: ['A', 'B', 'C'] },
    { startIndex: 6 });
  assert.equal(trio.shots.length, 7);
  assert.equal(trio.shots[0].number, '3G');
  assert.throws(() => applyShotTemplate('nope', { sceneId: 's' }), RangeError);
});

test('shot templates: every preset applies with named subjects', () => {
  const scene = { sceneId: 'sc1', sceneNumber: '1', location: 'DEPOT',
    characters: ['ANA', 'ȘTEFAN'], props: ['brass key', 'letter'], subject: 'ANA' };
  const counts: Record<string, number> = {};
  for (const tpl of SHOT_TEMPLATES) {
    const applied = applyShotTemplate(tpl.id, scene);
    counts[tpl.id] = applied.shots.length;
    assert.ok(applied.shots.length >= 4, tpl.id);
    assert.equal(applied.cards.length, applied.shots.length, tpl.id);
    assert.equal(applied.arrows.length, applied.shots.length - 1, tpl.id);
    for (const shot of applied.shots) {
      assert.ok(shot.lens, `${tpl.id} ${shot.number} lens`);
      assert.ok(!shot.description.includes('{{'), `${tpl.id}: ${shot.description}`);
    }
  }
  assert.equal(counts['insert-set'], 4, '2 props + ECU + hands');
  const inserts = applyShotTemplate('insert-set', scene);
  assert.match(inserts.shots[0].description, /Insert close-up of brass key/);
  const mv = applyShotTemplate('music-video', scene);
  assert.ok(mv.shots.some(s => s.movement === 'pan'), 'whip pan');
  assert.ok(mv.shots.some(s => s.size === 'AERIAL'), 'aerial finale');
});

test('user shot template: from shots, serialize/parse/validate, re-apply', () => {
  const source = applyShotTemplate('interview', {
    sceneId: 'a', sceneNumber: '2', location: 'STUDIO',
    characters: ['ANA', 'HOST'], props: ['letter'],
  }).shots;
  const tpl = templateFromShots(source,
    { id: 'my-interview', labelEn: 'My interview', labelRo: 'Interviul meu' });
  assert.equal(tpl.shots.length, source.length);
  const roundTripped = parseShotTemplate(serializeShotTemplate(tpl));
  assert.deepEqual(roundTripped, tpl);
  const reapplied = applyShotTemplate(roundTripped,
    { sceneId: 'b', sceneNumber: '9', location: 'ELSEWHERE', characters: ['X', 'Y'] });
  assert.equal(reapplied.shots[0].number, '9A');
  assert.equal(reapplied.shots.length, source.length);
  assert.equal(validateShotTemplate({ id: 'x' }).ok, false);
  assert.ok(validateShotTemplate({
    id: 'x', labelEn: 'a', labelRo: 'b',
    shots: [{ size: 'HUGE', movement: 'fly', description: '', estSetupMin: -1 }],
  }).errors.length >= 4);
  assert.throws(() => parseShotTemplate('{nope'), TypeError);
  assert.throws(() => templateFromShots([], { id: 'x', labelEn: 'a', labelRo: 'b' }),
    RangeError);
});

test('example project: complete, deterministic, integrity + coverage', () => {
  const a = buildExampleProject();
  const b = buildExampleProject();
  assert.deepEqual(a, b, 'deterministic builder');
  const v = validateExampleProject(a);
  assert.equal(v.ok, true, v.errors.join(' | '));
  assert.deepEqual(v.warnings, []);
  assert.equal(v.stats.scenes, 7);
  assert.equal(v.stats.scheduleDays, 2);
  assert.equal(v.stats.beats, 7);
  assert.ok(v.stats.shots >= 35 && v.stats.cards === v.stats.shots);
  assert.equal(v.stats.arrows, v.stats.cards - 1);
  assert.ok(v.stats.tags >= 15 && v.stats.budgetItems >= 8);
  // EN script with Romanian diacritics present.
  const text = a.project.document.nodes.map(n => n.text).join('\n');
  assert.match(text, /ȘTEFAN/);
  assert.match(text, /STAȚIA/);
  // Board codes run C1..Cn in order.
  assert.deepEqual(a.board.cards.map(c => c.code),
    a.board.cards.map((_, i) => `C${i + 1}`));
  // Coverage is meaningful: high score, exactly the one deliberate gap.
  assert.ok(v.stats.coverageScore >= 90 && v.stats.coverageScore < 100,
    `score ${v.stats.coverageScore}`);
  assert.equal(v.stats.coverageGaps, 1);
  const report = analyzeCoverage(a.project.document.nodes,
    a.project.shots, a.project.tags);
  assert.equal(report.gaps[0].kind, 'missing-reaction');
  assert.equal(report.gaps[0].sceneNumber, '4');
  // Advanced shot fields are exercised somewhere in the demo.
  assert.ok(a.project.shots.some(s => s.status === 'approved' && s.circledTake));
  assert.ok(a.project.shots.some(s => s.status === 'omit'));
  assert.ok(a.project.shots.some(s => s.continuityNote));
  // Schedule covers every scene exactly once across the 2 days.
  const scheduled = a.schedule.days.flatMap(d => d.strips.map(s => s.sceneNumber));
  assert.deepEqual([...scheduled].sort(), ['1', '2', '3', '4', '5', '6', '7']);
  assert.ok(a.budgetItems.every(i => i.currency === 'RON'));
});

test('example integrity catches broken references', () => {
  const broken = buildExampleProject();
  broken.board.arrows[0].to = 'missing-card';
  broken.project.shots[0].sceneId = 'missing-scene';
  broken.project.tags[0].nodeId = 'missing-node';
  const v = validateExampleProject(broken);
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 3, v.errors.join(' | '));
});

const SHOTS: Shot[] = [
  { id: 's1', sceneId: 'sc1', number: '1A', description: 'Master', size: 'WS',
    movement: 'static', estSetupMin: 15, estShootMin: 10, setupGroup: 'master' },
  { id: 's2', sceneId: 'sc1', number: '1B', description: 'Single ANA', size: 'MCU',
    movement: 'static', status: 'shot', takes: 3, circledTake: 2,
    estSetupMin: 8, estShootMin: 8, setupGroup: 'singles', nextShotId: 's3' },
  { id: 's3', sceneId: 'sc2', number: '2A', description: 'Insert key', size: 'INSERT',
    movement: 'static', status: 'omit', estSetupMin: 5, estShootMin: 4,
    prevShotId: 's2' },
  { id: 's4', sceneId: 'sc2', number: '2B', description: 'Wide depot', size: 'WS',
    movement: 'crane', status: 'approved' },
];

test('shotTotals: scene/day minutes, omit excluded, missing counted', () => {
  const totals = shotTotals(SHOTS, { sceneDay: { sc1: 'Day 1', sc2: 'Day 2' } });
  assert.equal(totals.shotCount, 4);
  assert.equal(totals.omittedCount, 1);
  assert.equal(totals.setupMin, 23);
  assert.equal(totals.shootMin, 18);
  assert.equal(totals.totalMin, 41);
  assert.equal(totals.missingEstimates, 1, 's4 has no estimates');
  assert.deepEqual(totals.byStatus, { planned: 1, shot: 1, approved: 1, omit: 1 });
  assert.equal(totals.byScene.find(b => b.key === 'sc1')?.totalMin, 41);
  assert.equal(totals.byScene.find(b => b.key === 'sc2')?.totalMin, 0);
  assert.deepEqual(totals.byDay.map(b => [b.key, b.totalMin]),
    [['Day 1', 41], ['Day 2', 0]]);
  assert.equal(totals.bySetupGroup.find(b => b.key === 'singles')?.totalMin, 16);
  // Schedule-shaped input works too, unscheduled bucket last.
  const ex = buildExampleProject();
  const exTotals = shotTotals(ex.project.shots, { schedule: ex.schedule });
  assert.equal(exTotals.byDay.length, 2);
  assert.match(exTotals.byDay[0].key, /^Day 1/);
  assert.ok(exTotals.totalMin > 0 && exTotals.missingEstimates === 0);
});

test('filterShots: by status (absent = planned) and scene', () => {
  assert.deepEqual(filterShots(SHOTS, { status: 'planned' }).map(s => s.id), ['s1']);
  assert.deepEqual(filterShots(SHOTS, { statuses: ['shot', 'approved'] }).map(s => s.id),
    ['s2', 's4']);
  assert.deepEqual(filterShots(SHOTS, { sceneId: 'sc2' }).map(s => s.id), ['s3', 's4']);
  assert.deepEqual(filterShots(SHOTS, { sceneIds: ['sc1'], status: 'shot' }).map(s => s.id),
    ['s2']);
  assert.equal(filterShots(SHOTS).length, 4);
});

test('shotListCsv: original columns first, advanced appended', () => {
  const nodes: ScriptNode[] = [
    { id: 'sc1', kind: 'sceneHeading', text: 'INT. KITCHEN - DAY' },
    { id: 'n1', kind: 'action', text: 'Ana, waiting.' },
    { id: 'sc2', kind: 'sceneHeading', text: 'EXT. DEPOT - DAY' },
  ];
  const csv = shotListCsv(SHOTS, nodes);
  const [header, ...rows] = csv.replace(/^﻿/, '').trimEnd().split('\r\n');
  assert.ok(header.startsWith(
    'Shot,Scene,Slugline,Size,Movement,Lens,Description,Lighting,Sound,Duration (s),Status,'),
    header);
  for (const col of ['Takes', 'Circled Take', 'Take Notes', 'Continuity Note',
                     'Prev Shot', 'Next Shot', 'Setup Group',
                     'Est. Setup (min)', 'Est. Shoot (min)', 'Est. Total (min)'])
    assert.ok(header.includes(col), col);
  assert.match(rows[1], /shot,3,2/);
  assert.match(rows[1], /,2A,singles,8,8,16$/, 'next shot number + estimates');
  assert.match(rows[2], /omit/);
  assert.match(rows[2], /,1B,,,5,4,9$/, 'prev shot number resolved');
});
