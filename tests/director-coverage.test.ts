import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BreakdownTag, ScriptNode, Shot } from '../src/types.ts';
import {
  analyzeCoverage, renderCoverageMarkdown, shotMentions, suggestedShotToShot,
} from '../src/coverage.ts';
import {
  parseSluglineTail, renderContinuityMarkdown, trackContinuity,
  type ContinuityAnnotation,
} from '../src/continuity.ts';
import { scenesOf } from '../src/breakdown.ts';

// --- Synthetic script builders -------------------------------------------------
let seq = 0;
const id = () => `n${++seq}`;
const slug = (text: string, extra: object = {}): ScriptNode =>
  ({ id: id(), kind: 'sceneHeading', text, ...extra } as ScriptNode);
const act = (text: string): ScriptNode => ({ id: id(), kind: 'action', text });
const say = (name: string, line: string): ScriptNode[] => [
  { id: id(), kind: 'character', text: name },
  { id: id(), kind: 'dialogue', text: line },
];
const shot = (sceneId: string, number: string, size: Shot['size'],
              description: string): Shot =>
  ({ id: `shot-${number}`, sceneId, number, size, movement: 'static', description });
const tag = (sceneId: string, category: BreakdownTag['category'],
             label: string): BreakdownTag =>
  ({ id: `tag-${label}-${sceneId}`, sceneId, nodeId: 'x', category, label });
const ann = (sceneId: string, subjectKind: ContinuityAnnotation['subjectKind'],
             subject: string, state: string, note?: string): ContinuityAnnotation =>
  ({ id: `ann-${subject}-${sceneId}`, sceneId, subjectKind, subject, state, note });

/** Two speakers + tagged prop, one new location. Returns nodes + sceneId. */
function kitchenScene() {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'),
    act('ANA holds a pistol. BOB watches from the door.'),
    ...say('ANA', 'Put it down.'),
    ...say('BOB', 'You first.'),
    ...say('ANA', 'I mean it, Bob.'),
  ];
  return { nodes, sceneId: nodes[0].id };
}

// --- Coverage: gaps -------------------------------------------------------------

test('coverage: no shots -> every gap kind, score 0, concrete suggestions', () => {
  const { nodes, sceneId } = kitchenScene();
  const r = analyzeCoverage(nodes, [], [tag(sceneId, 'props', 'pistol')]);
  assert.equal(r.scenes.length, 1);
  const s = r.scenes[0];
  assert.deepEqual(s.speakingCharacters, ['ANA', 'BOB']);
  assert.equal(s.actionBeats, 1);
  assert.deepEqual(s.props, ['pistol']);
  assert.equal(s.isNewLocation, true);
  assert.deepEqual(r.gaps.map(g => g.kind).sort(), [
    'missing-establishing', 'missing-insert', 'missing-master',
    'missing-reaction', 'missing-single', 'missing-single',
  ]);
  assert.equal(s.score, 0);
  assert.equal(r.filmScore, 0);
  assert.equal(r.gapsBySeverity.high, 2); // master + ANA (2 lines)
  const single = r.gaps.find(g => g.kind === 'missing-single' && g.subject === 'ANA')!;
  assert.equal(single.severity, 'high');
  assert.equal(single.suggestion.size, 'MCU');
  assert.match(single.suggestion.description, /ANA/);
  const bob = r.gaps.find(g => g.kind === 'missing-single' && g.subject === 'BOB')!;
  assert.equal(bob.severity, 'medium'); // one line only
  assert.match(r.gaps.find(g => g.kind === 'missing-master')!.message, /no shots/);
});

test('coverage: full coverage scores 100 with no gaps', () => {
  const { nodes, sceneId } = kitchenScene();
  const shots = [
    shot(sceneId, '1A', 'WS', 'Master wide of the KITCHEN, ANA and BOB in frame'),
    shot(sceneId, '1B', 'MCU', 'MCU single on ANA'),
    shot(sceneId, '1C', 'OTS', 'OTS over ANA onto BOB'),
    shot(sceneId, '1D', 'CU', 'CU reaction — BOB listening'),
    shot(sceneId, '1E', 'INSERT', 'Insert of the pistol on the table'),
  ];
  const r = analyzeCoverage(nodes, shots, [tag(sceneId, 'props', 'pistol')]);
  assert.equal(r.totalGaps, 0);
  assert.equal(r.scenes[0].score, 100);
  assert.equal(r.filmScore, 100);
  assert.equal(r.scenes[0].checks.establishing, true); // WS naming KITCHEN
});

test('coverage: diacritic-insensitive subject matching, word boundaries', () => {
  assert.equal(shotMentions('CU Stefan reacts', 'ȘTEFAN'), true);
  assert.equal(shotMentions('Insert cuțit pe masă', 'cutit'), true);
  assert.equal(shotMentions('the pistoleer waits', 'pistol'), false);
  const nodes: ScriptNode[] = [
    slug('EXT. CURTEA ȘCOLII - NOAPTE'),
    act('ȘTEFAN ține un cuțit.'),
    ...say('ȘTEFAN', 'Ai întârziat.'),
  ];
  const sceneId = nodes[0].id;
  const shots = [
    shot(sceneId, '1A', 'WS', 'Wide of curtea scolii at night'),
    shot(sceneId, '1B', 'CU', 'CU Stefan, silent'),
    shot(sceneId, '1C', 'INSERT', 'Insert cutit in his hand'),
  ];
  const r = analyzeCoverage(nodes, shots, [tag(sceneId, 'props', 'cuțit')]);
  assert.equal(r.totalGaps, 0, JSON.stringify(r.gaps));
  assert.equal(r.scenes[0].checks.reaction, null); // one speaker: n/a
});

test('coverage: establishing only on first appearance of a location', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('Ana cooks.'), ...say('ANA', 'Soup.'),
    slug('INT. KITCHEN - NIGHT'), act('Ana eats.'), ...say('ANA', 'Cold.'),
    slug('EXT. GARDEN - DAY'), act('Ana walks.'), ...say('ANA', 'Air.'),
  ];
  const r = analyzeCoverage(nodes, [], []);
  assert.deepEqual(r.scenes.map(s => s.isNewLocation), [true, false, true]);
  assert.deepEqual(r.scenes.map(s => s.checks.establishing), [false, null, false]);
  const est = r.gaps.filter(g => g.kind === 'missing-establishing');
  assert.deepEqual(est.map(g => g.sceneNumber), ['1', '3']);
  assert.equal(est[0].severity, 'low');    // INT
  assert.equal(est[1].severity, 'medium'); // EXT
  assert.equal(est[1].suggestion.size, 'AERIAL');
});

test('coverage: score math — applicable weights only, pro-rata singles', () => {
  // One speaker, no props, repeat location: applicable = master 30 + singles 30.
  const nodes: ScriptNode[] = [
    slug('INT. ROOM - DAY'), act('ANA sits.'), ...say('ANA', 'Hello there friend.'),
    slug('INT. ROOM - DAY'), act('ANA stands.'), ...say('ANA', 'Goodbye now friend.'),
  ];
  const [s1, s2] = scenesOf(nodes);
  const shots = [shot(s2.sceneId, '2A', 'WS', 'Master of the room')];
  const r = analyzeCoverage(nodes, shots, []);
  // Scene 1: nothing covered of master+singles+establishing(10) = 0/70.
  assert.equal(r.scenes[0].score, 0);
  // Scene 2: master only = 30/60 = 50.
  assert.equal(r.scenes[1].score, 50);
  // Equal word weights -> film score is the plain mean here.
  assert.equal(r.scenes[0].weight, r.scenes[1].weight);
  assert.equal(r.filmScore, 25);
});

test('coverage: film score weights long scenes more than one-liners', () => {
  const long = 'word '.repeat(40).trim();
  const nodes: ScriptNode[] = [
    slug('INT. HALL - DAY'), act(long), ...say('ANA', long),
    slug('INT. HALL - DAY'), act('ANA leaves.'), ...say('ANA', 'Bye.'),
  ];
  const [s1, s2] = scenesOf(nodes);
  const shots = [
    shot(s1.sceneId, '1A', 'WS', 'Master wide of the HALL'),
    shot(s1.sceneId, '1B', 'MCU', 'MCU on ANA'),
  ];
  const r = analyzeCoverage(nodes, shots, []);
  assert.equal(r.scenes[0].score, 100);
  assert.equal(r.scenes[1].score, 0);
  assert.ok(r.filmScore > 90, `filmScore ${r.filmScore} should favour the long scene`);
});

test('coverage: empty, omitted and no-scene scripts are handled', () => {
  assert.equal(analyzeCoverage([], [], []).filmScore, 100);
  const nodes: ScriptNode[] = [
    slug('INT. NOWHERE - DAY'),
    slug('INT. GONE - DAY', { omitted: true }),
    act('Nothing happens.'),
    slug('INT. SOMEWHERE - DAY'), act('ANA enters.'), ...say('ANA', 'Hi.'),
  ];
  const r = analyzeCoverage(nodes, [], []);
  assert.equal(r.scenes[0].empty, true);
  assert.equal(r.scenes[0].score, 100);
  assert.equal(r.scenes[0].gaps.length, 0);
  assert.equal(r.scenes[1].omitted, true);
  assert.equal(r.scenes[1].weight, 0);
  // The omitted GONE does not consume SOMEWHERE's establishing check.
  assert.equal(r.scenes[2].isNewLocation, true);
});

test('coverage: accepting suggestions one by one reaches 100, next-letter numbering', () => {
  const { nodes, sceneId } = kitchenScene();
  const tags = [tag(sceneId, 'props', 'pistol')];
  let shots: Shot[] = [shot(sceneId, '1A', 'MS', 'Two-shot, ANA and BOB')];
  // MS naming both already covers both singles; gaps remain for the rest.
  let r = analyzeCoverage(nodes, shots, tags);
  assert.deepEqual(r.scenes[0].checks.singles.missing, []);
  const numbers: string[] = [];
  for (let guard = 0; guard < 10 && r.totalGaps > 0; guard++) {
    const accepted = suggestedShotToShot(r.gaps[0], r.scenes[0]);
    numbers.push(accepted.number);
    shots = [...shots, accepted];
    r = analyzeCoverage(nodes, shots, tags);
  }
  assert.equal(r.totalGaps, 0);
  assert.equal(r.filmScore, 100);
  assert.deepEqual(numbers, ['1B', '1C', '1D']); // master, reaction, insert
});

test('coverage: suggestedShotToShot with a SceneSlice + explicit shots', () => {
  const { nodes, sceneId } = kitchenScene();
  const r = analyzeCoverage(nodes, [], []);
  const slice = scenesOf(nodes)[0];
  const existing = [shot(sceneId, '1A', 'WS', 'x'), shot(sceneId, '1Z', 'CU', 'y'),
    shot(sceneId, '1-3', 'CU', 'non-letter suffix ignored')];
  const accepted = suggestedShotToShot(r.gaps[0], slice, existing);
  assert.equal(accepted.number, '1AA');
  assert.equal(accepted.sceneId, sceneId);
});

test('coverage: markdown renders score, gaps and suggestions', () => {
  const { nodes, sceneId } = kitchenScene();
  const md = renderCoverageMarkdown(
    analyzeCoverage(nodes, [], [tag(sceneId, 'props', 'pistol')]));
  assert.match(md, /Film score: \*\*0\/100\*\*/);
  assert.match(md, /missing-master/);
  assert.match(md, /Suggested: INSERT/);
});

// --- Continuity -----------------------------------------------------------------

test('continuity: tracked prop reappears after a gap with no state note', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA takes the pistol.'), ...say('ANA', 'Mine.'),
    slug('INT. HALL - DAY'), act('ANA walks.'), ...say('ANA', 'Hmm.'),
    slug('INT. BEDROOM - NIGHT'), act('The pistol is on the bed.'), ...say('ANA', 'There.'),
  ];
  const [s1, , s3] = scenesOf(nodes);
  const tags = [tag(s1.sceneId, 'props', 'pistol'), tag(s3.sceneId, 'props', 'pistol')];
  const anns = [ann(s1.sceneId, 'prop', 'pistol', 'loaded, in ANA pocket'),
    ann(s1.sceneId, 'wardrobe', 'ANA — coat', 'dry')];
  const r = trackContinuity(nodes, tags, anns);
  const w = r.warnings.filter(x => x.kind === 'reappearance-state');
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, 'low'); // 1 absent scene
  assert.equal(w[0].sceneNumber, '3');
  assert.equal(w[0].relatedSceneNumber, '1');
  const tl = r.timelines.find(t => t.subject === 'pistol')!;
  assert.deepEqual(tl.absentSceneNumbers, ['2']);
  assert.equal(tl.appearances[0].state, 'loaded, in ANA pocket');
  assert.equal(tl.appearances[0].source, 'both');
});

test('continuity: reappearance severity scales with gap and state change', () => {
  const filler = (n: number): ScriptNode[] =>
    Array.from({ length: n }, (_, i) => [
      slug(`INT. ROOM ${i} - DAY`), act('ANA waits.'), ...say('ANA', '...'),
    ]).flat();
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA takes the pistol.'), ...say('ANA', 'Mine.'),
    ...filler(4),
    slug('INT. BEDROOM - NIGHT'), act('Pistol again.'), ...say('ANA', 'There.'),
  ];
  const scenes = scenesOf(nodes);
  const s1 = scenes[0], sLast = scenes[scenes.length - 1];
  const tags = [tag(s1.sceneId, 'props', 'pistol'), tag(sLast.sceneId, 'props', 'pistol')];
  const anns = [
    ann(s1.sceneId, 'prop', 'pistol', 'loaded'),
    ann(sLast.sceneId, 'prop', 'pistol', 'empty, safety on'),
    ann(s1.sceneId, 'wardrobe', 'ANA', 'dry'),
  ];
  const r = trackContinuity(nodes, tags, anns);
  const w = r.warnings.find(x => x.kind === 'reappearance-state')!;
  assert.equal(w.severity, 'high'); // 4 absent scenes, state also changed
  // Same state re-noted after the gap: no warning.
  const ok = trackContinuity(nodes, tags, [
    ann(s1.sceneId, 'prop', 'pistol', 'loaded'),
    ann(sLast.sceneId, 'prop', 'pistol', 'loaded'),
    ann(s1.sceneId, 'wardrobe', 'ANA', 'dry'),
  ]);
  assert.equal(ok.warnings.filter(x => x.kind === 'reappearance-state').length, 0);
  // Untracked prop (no annotations on it): no reappearance noise.
  const untracked = trackContinuity(nodes, tags,
    [ann(s1.sceneId, 'wardrobe', 'ANA', 'dry')]);
  assert.equal(untracked.warnings.filter(x => x.kind === 'reappearance-state').length, 0);
});

test('continuity: unexplained state change in adjacent scenes; note silences it', () => {
  const nodes: ScriptNode[] = [
    slug('INT. STREET - DAY'), act('ANA in a dry coat.'), ...say('ANA', 'Sunny.'),
    slug('INT. CAFE - DAY'), act('ANA sits.'), ...say('ANA', 'Coffee.'),
  ];
  const [s1, s2] = scenesOf(nodes);
  const tags = [tag(s1.sceneId, 'wardrobe', 'ANA — coat'),
    tag(s2.sceneId, 'wardrobe', 'ANA — coat')];
  const r = trackContinuity(nodes, tags, [
    ann(s1.sceneId, 'wardrobe', 'ANA — coat', 'dry'),
    ann(s2.sceneId, 'wardrobe', 'ANA — coat', 'soaked'),
  ]);
  const w = r.warnings.filter(x => x.kind === 'unexplained-state-change');
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, 'medium');
  const explained = trackContinuity(nodes, tags, [
    ann(s1.sceneId, 'wardrobe', 'ANA — coat', 'dry'),
    ann(s2.sceneId, 'wardrobe', 'ANA — coat', 'soaked', 'rain starts off-screen'),
  ]);
  assert.equal(explained.totalWarnings, 0);
});

test('continuity: CONTINUOUS chain, same character, two locations (EN)', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA cooks.'), ...say('ANA', 'Soup.'),
    slug('EXT. GARDEN - CONTINUOUS'), act('ANA is outside.'), ...say('ANA', 'Air.'),
  ];
  const r = trackContinuity(nodes, [], []);
  const w = r.warnings.filter(x => x.kind === 'continuous-location');
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, 'high');
  assert.equal(w[0].subject, 'ANA');
  // Travel written into the action explains it.
  const travelled: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA cooks.'), ...say('ANA', 'Soup.'),
    slug('EXT. GARDEN - CONTINUOUS'), act('ANA walks out into the garden.'),
    ...say('ANA', 'Air.'),
  ];
  assert.equal(trackContinuity(travelled, [], []).totalWarnings, 0);
  // Same location continuing: fine.
  const same: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA cooks.'), ...say('ANA', 'Soup.'),
    slug('INT. KITCHEN - CONTINUOUS'), act('ANA tastes.'), ...say('ANA', 'Salt.'),
  ];
  assert.equal(trackContinuity(same, [], []).totalWarnings, 0);
});

test('continuity: Romanian continuous sluglines (CONTINUU / PUȚIN MAI TÂRZIU)', () => {
  const nodes: ScriptNode[] = [
    slug('INT. BUCĂTĂRIE - ZI'), act('ANA gătește.'), ...say('ANA', 'Supă.'),
    slug('EXT. GRĂDINĂ - CONTINUU'), act('ANA e afară.'), ...say('ANA', 'Aer.'),
    slug('INT. DORMITOR - PUȚIN MAI TÂRZIU'), act('ANA se culcă.'), ...say('ANA', 'Noapte.'),
  ];
  const r = trackContinuity(nodes, [], []);
  const w = r.warnings.filter(x => x.kind === 'continuous-location');
  assert.equal(w.length, 2);
  assert.equal(w[0].severity, 'high');   // CONTINUU
  assert.equal(w[1].severity, 'medium'); // PUȚIN MAI TÂRZIU
  // Tail parser strips RO time words out of the location.
  const tails = scenesOf(nodes).map(parseSluglineTail);
  assert.deepEqual(tails.map(t => t.location), ['BUCĂTĂRIE', 'GRĂDINĂ', 'DORMITOR']);
  assert.deepEqual(tails.map(t => t.chain), [null, 'continuous', 'moments-later']);
  assert.equal(tails[0].dayNight, 'day');
});

test('continuity: cast-tag presence counts for the continuous check', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA and BOB cook.'), ...say('ANA', 'Soup.'),
    slug('EXT. GARDEN - MOMENTS LATER'), act('BOB stands alone.'), ...say('ANA', 'Bob?'),
  ];
  const [s1, s2] = scenesOf(nodes);
  const tags = [tag(s1.sceneId, 'cast', 'BOB'), tag(s2.sceneId, 'cast', 'BOB')];
  const r = trackContinuity(nodes, tags, []);
  const subjects = r.warnings.filter(w => w.kind === 'continuous-location')
    .map(w => w.subject).sort();
  assert.deepEqual(subjects, ['ANA', 'BOB']);
});

test('continuity: DAY/NIGHT flip inside a continuous chain (EN + RO)', () => {
  const en: ScriptNode[] = [
    slug('INT. HOUSE - DAY'), act('ANA wakes.'), ...say('ANA', 'Morning.'),
    slug('INT. HALL - CONTINUOUS'), act('ANA walks.'), ...say('ANA', 'Hmm.'),
    slug('INT. HALL - NIGHT - CONTINUOUS'), act('Dark now.'), ...say('ANA', 'What?'),
  ];
  const r = trackContinuity(en, [], []);
  const w = r.warnings.filter(x => x.kind === 'continuous-time-flip');
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, 'high');
  assert.equal(w[0].sceneNumber, '3'); // flip caught through the inherited DAY
  const ro: ScriptNode[] = [
    slug('INT. CASĂ - ZI'), act('ANA se trezește.'), ...say('ANA', 'Dimineață.'),
    slug('INT. HOL - NOAPTE - CONTINUU'), act('Întuneric.'), ...say('ANA', 'Ce?'),
  ];
  const w2 = trackContinuity(ro, [], []).warnings
    .filter(x => x.kind === 'continuous-time-flip');
  assert.equal(w2.length, 1);
  // A fresh NIGHT scene after DAY (no chain) is just evening: no warning.
  const fresh: ScriptNode[] = [
    slug('INT. HOUSE - DAY'), act('ANA wakes.'), ...say('ANA', 'Morning.'),
    slug('INT. HOUSE - NIGHT'), act('ANA sleeps.'), ...say('ANA', 'Night.'),
  ];
  assert.equal(trackContinuity(fresh, [], []).totalWarnings, 0);
});

test('continuity: no-wardrobe warning only once annotations exist', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA and BOB.'), ...say('ANA', 'Hi.'),
    ...say('BOB', 'Hello.'),
  ];
  const [s1] = scenesOf(nodes);
  assert.equal(trackContinuity(nodes, [], []).totalWarnings, 0);
  const r = trackContinuity(nodes, [], [ann(s1.sceneId, 'prop', 'pistol', 'loaded')]);
  const w = r.warnings.filter(x => x.kind === 'no-wardrobe-annotation');
  assert.deepEqual(w.map(x => x.subject).sort(), ['ANA', 'BOB']);
  assert.ok(w.every(x => x.severity === 'low'));
  const dressed = trackContinuity(nodes, [], [
    ann(s1.sceneId, 'wardrobe', 'ANA — red coat', 'dry'),
    ann(s1.sceneId, 'wardrobe', 'BOB', 'suit'),
  ]);
  assert.equal(dressed.totalWarnings, 0);
});

test('continuity: clean script has no warnings at all', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA holds the pistol, coat dry.'),
    ...say('ANA', 'Ready.'), ...say('BOB', 'Ready.'),
    slug('INT. KITCHEN - CONTINUOUS'), act('ANA lowers the pistol.'),
    ...say('ANA', 'Good.'),
    slug('EXT. GARDEN - LATER'), act('ANA walks out, pistol holstered.'),
    ...say('ANA', 'Air.'),
  ];
  const [s1, s2, s3] = scenesOf(nodes);
  const tags = [
    tag(s1.sceneId, 'props', 'pistol'), tag(s2.sceneId, 'props', 'pistol'),
    tag(s3.sceneId, 'props', 'pistol'),
    tag(s1.sceneId, 'wardrobe', 'ANA — coat'),
  ];
  const anns = [
    ann(s1.sceneId, 'prop', 'pistol', 'loaded, in hand'),
    ann(s2.sceneId, 'prop', 'pistol', 'loaded, lowered', 'she decides not to fire'),
    ann(s3.sceneId, 'prop', 'pistol', 'loaded, holstered', 'holstered on the way out'),
    ann(s1.sceneId, 'wardrobe', 'ANA — coat', 'dry'),
    ann(s1.sceneId, 'wardrobe', 'BOB — jacket', 'dry'),
    ann(s1.sceneId, 'character', 'ANA', 'calm'),
    ann(s2.sceneId, 'makeup', 'ANA — face', 'no makeup'),
  ];
  const r = trackContinuity(nodes, tags, anns);
  assert.equal(r.warningsBySeverity.high, 0);
  assert.equal(r.totalWarnings, 0, JSON.stringify(r.warnings, null, 2));
  assert.ok(r.timelines.length >= 4);
});

test('continuity: profile aliases canonicalize character subjects', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA MARIA cooks.'), ...say('ANA MARIA', 'Soup.'),
  ];
  const [s1] = scenesOf(nodes);
  const r = trackContinuity(nodes, [], [
    ann(s1.sceneId, 'wardrobe', 'ANA — coat', 'dry'),
  ], { characters: [{ id: 'c1', name: 'ANA', aliases: ['ANA MARIA'] }] });
  assert.equal(r.totalWarnings, 0);
});

test('continuity: markdown renders warnings and timelines', () => {
  const nodes: ScriptNode[] = [
    slug('INT. KITCHEN - DAY'), act('ANA cooks.'), ...say('ANA', 'Soup.'),
    slug('EXT. GARDEN - CONTINUOUS'), act('ANA outside.'), ...say('ANA', 'Air.'),
  ];
  const [s1] = scenesOf(nodes);
  const md = renderContinuityMarkdown(trackContinuity(nodes,
    [tag(s1.sceneId, 'props', 'pistol')],
    [ann(s1.sceneId, 'prop', 'pistol', 'loaded')]));
  assert.match(md, /continuous-location/);
  assert.match(md, /### pistol \(prop\)/);
  assert.match(md, /loaded/);
});
