// Run: node --test tests/director-doctor.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeScript, renderDoctorMarkdown } from '../src/script-doctor.ts';
import type { ScriptNode } from '../src/types.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string): ScriptNode =>
  ({ id: `n${++seq}`, kind, text } as ScriptNode);
const scene = (slug: string, ...body: ScriptNode[]): ScriptNode[] =>
  [n('sceneHeading', slug), ...body];
const say = (who: string, line: string): ScriptNode[] =>
  [n('character', who), n('dialogue', line)];
const act = (text: string) => n('action', text);
const cats = (nodes: ScriptNode[], opts?: Parameters<typeof analyzeScript>[1]) =>
  analyzeScript(nodes, opts).findings.map(f => f.category);

test('scene-function: same cast, no turn markers', () => {
  const nodes = [
    ...scene('INT. KITCHEN - DAY', act('ANA enters with a letter.'),
      ...say('ANA', 'Did you read it?'), ...say('BOB', 'I refuse to open it.')),
    ...scene('INT. KITCHEN - DAY', act('Ana sits. Bob sits.'),
      ...say('ANA', 'The tea is warm.'), ...say('BOB', 'The room is quiet.')),
  ];
  const r = analyzeScript(nodes);
  const f = r.findings.find(x => x.category === 'scene-function');
  assert.ok(f); assert.equal(f.sceneNumber, '2');
  assert.match(f.evidence, /tea is warm/);
});

test('exposition: dialogue-heavy scene + EN/RO info dumps', () => {
  const long = 'As you know, remember when we sold the house years ago and ' +
    'ever since then the money from the orchard kept this family alive ' +
    'through every winter and every debt we owed the bank in town.';
  const ro = 'Știi că, îți amintești când am vândut casa acum mulți ani și ' +
    'de când am plecat banii din livadă au ținut familia asta în viață ' +
    'prin fiecare iarnă și fiecare datorie către bancă.';
  const nodes = [
    ...scene('INT. OFFICE - DAY', act('Ana waits.'), ...say('ANA', long)),
    ...scene('EXT. GARDEN - DAY', act('Bob digs.'), ...say('BOB', ro)),
  ];
  const r = analyzeScript(nodes);
  assert.ok(r.findings.some(f => f.category === 'exposition' &&
    f.id.includes('dialogue-heavy')));
  assert.ok(r.findings.filter(f => f.id.includes('info-dump')).length >= 2);
});

test('show-dont-tell: EN + RO stated emotion', () => {
  const nodes = [
    ...scene('INT. HALL - NIGHT', act('ANA stops at the door.'),
      ...say('ANA', 'I am afraid.'), ...say('BOB', 'Sunt furios. Mi-e frică.')),
  ];
  const r = analyzeScript(nodes);
  assert.equal(r.summary.byCategory['show-dont-tell'], 2);
  assert.match(r.findings.find(f => f.category === 'show-dont-tell')!.suggestion,
    /Externalise/);
});

test('on-the-nose: named subtext, RO equivalent, and >35-word line', () => {
  const longLine = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ') + '.';
  const nodes = [
    ...scene('INT. CAR - DAY', act('Rain on the windshield.'),
      ...say('ANA', 'I hate you because you left.'),
      ...say('BOB', 'Adevărul este că eu te-am iubit mereu.'),
      ...say('ANA', longLine)),
  ];
  const r = analyzeScript(nodes);
  assert.ok(r.summary.byCategory['on-the-nose'] >= 3);
  assert.ok(r.findings.some(f => f.id.includes('long-line')));
  // Threshold is overridable: raise it and the long-line finding disappears.
  const r2 = analyzeScript(nodes, { thresholds: { longLineWords: 100 } });
  assert.ok(!r2.findings.some(f => f.id.includes('long-line')));
});

test('disappearance: protagonist gap flagged high; threshold override', () => {
  const nodes: ScriptNode[] = [
    ...scene('INT. HOME - DAY', act('ANA grabs her coat and runs out.'),
      ...say('ANA', 'I will find the letter tonight, whatever it costs me.')),
  ];
  for (let i = 0; i < 10; i++)
    nodes.push(...scene(`EXT. STREET ${i} - DAY`, act('BOB crosses.'),
      ...say('BOB', 'Wait — did she pass here?')));
  nodes.push(...scene('INT. HOME - NIGHT', act('ANA returns, letter in hand.'),
    ...say('ANA', 'I found it. Now we decide.')));
  const r = analyzeScript(nodes, { protagonist: 'ANA' });
  const f = r.findings.find(x => x.category === 'disappearance');
  assert.ok(f); assert.equal(f.severity, 'high');
  assert.match(f.title, /10 scenes/);
  const r2 = analyzeScript(nodes,
    { protagonist: 'ANA', thresholds: { absenceScenes: 20 } });
  assert.ok(!r2.findings.some(x => x.category === 'disappearance'));
});

test('scene-length: outlier vs median + tiny cluster', () => {
  const nodes: ScriptNode[] = [];
  for (let i = 0; i < 6; i++)
    nodes.push(...scene(`INT. ROOM ${i} - DAY`,
      act('ANA enters and opens the window.'), ...say('ANA', 'Ready?')));
  const huge: ScriptNode[] = [act('ANA begins the long account.')];
  for (let i = 0; i < 60; i++)
    huge.push(act(`She crosses the warehouse floor, counting crates, ` +
      `checking seals, marking the ledger page ${i} with a pencil stub.`));
  nodes.push(...scene('INT. WAREHOUSE - NIGHT', ...huge,
    ...say('ANA', 'That is everything.')));
  const r = analyzeScript(nodes);
  assert.ok(r.findings.some(f => f.category === 'scene-length' &&
    f.id.includes('long-scene')));

  const tiny: ScriptNode[] = [];
  for (let i = 0; i < 3; i++)
    tiny.push(...scene(`EXT. FIELD ${i} - DAY`, act('Wind.')));
  tiny.push(...scene('INT. BARN - DAY', act('ANA enters and grabs the lantern.'),
    ...say('ANA', 'Who is there?')));
  assert.ok(analyzeScript(tiny).findings.some(f =>
    f.category === 'scene-length' && f.id.includes('tiny-cluster')));
});

test('location-monotony: same location run + INT-only stretch', () => {
  const nodes: ScriptNode[] = [];
  for (let i = 0; i < 9; i++)
    nodes.push(...scene('INT. APARTMENT - DAY',
      act('ANA opens the door and enters.'), ...say('ANA', 'Anyone home?')));
  const r = analyzeScript(nodes);
  assert.ok(r.findings.some(f => f.id.includes('same-location')));
  assert.ok(r.findings.some(f => f.id.includes('int-only')));
});

test('structure: missing act breaks, opening/closing image, template beat named', () => {
  const nodes: ScriptNode[] = [];
  for (let i = 0; i < 12; i++)
    nodes.push(...scene(`${i % 2 ? 'EXT' : 'INT'}. PLACE ${i} - DAY`,
      ...(i === 0 || i === 11
        ? say('ANA', 'Hello?')
        : [act('ANA runs in and grabs the map.'), ...say('ANA', 'We go now?')])));
  const r = analyzeScript(nodes, { templateId: 'feature' });
  assert.ok(r.findings.some(f => f.id.includes('act-break-25')));
  assert.ok(r.findings.some(f => f.id.includes('act-break-75')));
  assert.ok(r.findings.some(f => f.id.includes('opening-image')));
  assert.ok(r.findings.some(f => f.id.includes('closing-image')));
  assert.match(r.findings.find(f => f.id.includes('act-break'))!.title,
    /Feature Film checkpoint/);
  // With section headings near the marks, act-break findings clear.
  const withSections: ScriptNode[] = [];
  let sceneNo = 0;
  for (const node of nodes) {
    if (node.kind === 'sceneHeading') {
      sceneNo++;
      if (sceneNo === 4) withSections.push({ id: 'sec1', kind: 'section', text: 'ACT II', depth: 1 });
      if (sceneNo === 10) withSections.push({ id: 'sec2', kind: 'section', text: 'ACT III', depth: 1 });
    }
    withSections.push(node);
  }
  assert.ok(!analyzeScript(withSections).findings.some(f =>
    f.id.includes('act-break')));
});

test('protagonist-agency: questions + passive action lines', () => {
  const nodes: ScriptNode[] = [];
  for (let i = 0; i < 4; i++)
    nodes.push(...scene(`${i % 2 ? 'EXT' : 'INT'}. PLACE ${i} - DAY`,
      act('ANA waits and watches the door.'),
      act('ANA listens and shrugs.'),
      ...say('ANA', 'Where are we going now, and why does nobody answer me?'),
      ...say('ANA', 'What happens if the train leaves without us tonight?'),
      ...say('BOB', 'We walk.')));
  const r = analyzeScript(nodes, { protagonist: 'ANA' });
  assert.equal(r.protagonist?.name, 'ANA');
  assert.ok(r.findings.some(f => f.id.includes('mostly-questions')));
  assert.ok(r.findings.some(f => f.id.includes('passive-in-action')));
});

test('slugline hygiene: missing INT/EXT and missing time of day', () => {
  const nodes = [
    ...scene('SOMEWHERE', act('ANA enters.'), ...say('ANA', 'Hello?')),
    ...scene('INT. HOUSE', act('ANA opens the door.'), ...say('ANA', 'Home?')),
    ...scene('EXT. FIELD - ZI', act('ANA runs.'), ...say('ANA', 'Wait!')),
  ];
  const r = analyzeScript(nodes);
  assert.ok(r.findings.some(f => f.id.includes('missing-int-ext')));
  assert.ok(r.findings.some(f => f.id.includes('missing-time-of-day')));
  assert.equal(r.summary.byCategory.slugline, 2);
});

test('clean-ish script: no high findings', () => {
  const nodes = [
    ...scene('EXT. VILLAGE ROAD - DAY',
      act('ANA runs along the road, letter clutched in her fist. She stops at the gate.'),
      ...say('ANA', 'Open it. I decide who reads this.'),
      ...say('BOB', 'You came back?')),
    ...scene('INT. KITCHEN - DAY',
      act('ANA slams the letter on the table. BOB grabs a chair, sits slowly.'),
      ...say('ANA', 'Read the last line aloud.'),
      ...say('BOB', 'It says the house is yours.')),
    ...scene('EXT. ORCHARD - DUSK',
      act('ANA climbs the ladder and throws down apples. BOB catches them in his shirt.'),
      ...say('ANA', 'We sell half, we keep half. Agreed?'),
      ...say('BOB', 'Agreed.')),
    ...scene('INT. KITCHEN - NIGHT',
      act('ANA signs the paper and pushes it across. BOB nods, then smiles.'),
      ...say('ANA', 'Then we start tomorrow.'),
      ...say('BOB', 'Tomorrow.')),
  ];
  const r = analyzeScript(nodes);
  assert.equal(r.summary.bySeverity.high, 0, JSON.stringify(r.findings, null, 2));
  assert.equal(r.protagonist?.name, 'ANA');
});

test('deterministic ids, severity sort, summary counts', () => {
  const nodes = [
    ...scene('SOMEWHERE', act('Ana waits.'),
      ...say('ANA', 'I am afraid and the truth is I have always loved you.')),
  ];
  const a = analyzeScript(nodes), b = analyzeScript(nodes);
  assert.deepEqual(a.findings.map(f => f.id), b.findings.map(f => f.id));
  assert.equal(a.summary.total, a.findings.length);
  const ranks = a.findings.map(f => ({ high: 0, medium: 1, low: 2 }[f.severity]));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y));
  for (const f of a.findings) {
    assert.ok(f.evidence.length > 0 && f.evidence.length <= 160);
    assert.ok(f.suggestion.length > 10);
  }
});

test('markdown: honest label, evidence and suggestion present', () => {
  const nodes = [
    ...scene('INT. HALL - NIGHT', act('ANA stops.'),
      ...say('ANA', 'I am afraid.')),
  ];
  const md = renderDoctorMarkdown(analyzeScript(nodes), 'Test Script');
  assert.match(md, /# Script Doctor — Test Script/);
  assert.match(md, /Local rule-based heuristics — no external LLM/);
  assert.match(md, /Writer decides/);
  assert.match(md, /> I am afraid\./);
  assert.match(md, /\*\*Suggestion:\*\*/);
  assert.match(md, /Protagonist: \*\*ANA\*\*/);
});

test('empty script: structure finding, no crash', () => {
  const r = analyzeScript([]);
  assert.equal(r.stats.sceneCount, 0);
  assert.ok(r.findings.some(f => f.category === 'structure'));
  assert.match(renderDoctorMarkdown(r), /no external LLM/);
});
