import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenesOf, speakersInNodes } from '../src/breakdown.ts';
import { dialogueLines, actionText, evaluateBechdel, presenceGrid }
  from '../src/analytics.ts';
import { analyzeCoverage } from '../src/coverage.ts';
import { analyzeScript } from '../src/script-doctor.ts';
import { wrapText, paginate, sentenceSplit } from '../src/pagination.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { parseFdx, serializeFdx } from '../src/fdx.ts';
import { splitCharacterName, characterSuggestions, locationSuggestions }
  from '../src/keymap.ts';
import { normalizeBoards, addArrow } from '../src/storyboard-board.ts';
import { createReplica, applyOps as applySyncOps, makeOp }
  from '../src/collab-sync.ts';
import { diffNodes } from '../src/track-changes.ts';
import { readZip, writeZip, importHtml, importFadein } from '../src/importers.ts';
import { parseSemver, compareSemver } from '../src/update.ts';
import type { ScriptNode } from '../src/types.ts';

const n = (id: string, kind: ScriptNode['kind'], text: string,
  extra: object = {}): ScriptNode =>
  ({ id, kind, text, ...extra } as ScriptNode);

test('scenesOf: act section prefix, omitted flag, cue-only not speaker', () => {
  const nodes = [
    n('h1', 'sceneHeading', 'INT. A - DAY'),
    n('c1', 'character', 'ANA'), n('d1', 'dialogue', 'Hello.'),
    n('c2', 'character', 'BOB'), n('a1', 'action', 'Bob waits.'),
    n('s', 'section', 'ACT TWO', { depth: 1 }),
    n('h2', 'sceneHeading', 'INT. B - DAY', { omitted: true }),
    n('c3', 'character', 'EVE'), n('d2', 'dialogue', 'Secret.'),
  ];
  const scenes = scenesOf(nodes);
  assert.deepEqual(scenes[0].characters, ['ANA']);
  assert.deepEqual(scenes[0].nodes.map(x => x.id),
    ['h1', 'c1', 'd1', 'c2', 'a1']);
  assert.deepEqual(scenes[1].prefix.map(x => x.id), ['s']);
  assert.equal(scenes[1].omitted, true);
  assert.deepEqual(speakersInNodes(nodes), ['ANA', 'EVE']);
});

test('omitted scenes excluded from analytics, doctor, bechdel, coverage', () => {
  const nodes = [
    n('h1', 'sceneHeading', 'INT. A - DAY'),
    n('c1', 'character', 'ANA'), n('d1', 'dialogue', 'Hello.'),
    n('h2', 'sceneHeading', 'INT. B - DAY', { omitted: true }),
    n('c2', 'character', 'EVE'),
    n('d2', 'dialogue', 'As you know, our secret plan explains everything about the hidden key and the mission.'),
    n('c3', 'character', 'ANA'), n('d3', 'dialogue', 'Yes.'),
    n('a2', 'action', 'Omitted action.'),
  ];
  assert.deepEqual(dialogueLines(nodes).map(l => l.speaker), ['ANA']);
  assert.equal(actionText(nodes).length, 0);
  assert.ok(!analyzeScript(nodes).findings
    .some(f => f.sceneNumber === '2'));
  const bech = evaluateBechdel(nodes,
    { women: ['ANA', 'EVE'], topicNotAboutMan: true });
  assert.equal(bech.passes, false);
  assert.deepEqual(presenceGrid(nodes).characters, ['ANA']);
  const cov = analyzeCoverage(nodes, [{
    id: 's1', sceneId: 'h1', description: 'MASTER WIDE ANA',
    size: 'WS', movement: 'static', status: 'omit',
  }], []);
  assert.equal(cov.scenes[0].checks.master, false);
  assert.deepEqual(cov.scenes[0].speakingCharacters, ['ANA']);
});

test('wrapText display width: CJK, combining, emoji, emphasis', () => {
  assert.deepEqual(wrapText('你好世界你好', 4), ['你好', '世界', '你好']);
  assert.deepEqual(wrapText('e\u0301'.repeat(4), 2),
    ['e\u0301e\u0301', 'e\u0301e\u0301']);
  assert.deepEqual(wrapText('😀😀😀', 4), ['😀😀', '😀']);
  assert.deepEqual(wrapText('**bold** text here', 9),
    ['**bold** text', 'here']);
});

test('dual MORE/CONT\'D, V.O. extension, sentence abbreviations', () => {
  assert.equal(sentenceSplit(['Mr.', 'Smith went home.', 'More.'], 2), 2);
  const dual = n('dd', 'dualDialogue', '', {
    left: { character: 'ANA', extension: '(V.O.)',
      dialogue: Array.from({ length: 80 }, (_, i) =>
        `Left line ${i} words here now.`).join(' ') },
    right: { character: 'BOB',
      dialogue: Array.from({ length: 80 }, (_, i) =>
        `Right line ${i} words here now.`).join(' ') },
  });
  const lines = paginate([dual]).pages.flatMap(p => p.lines);
  assert.ok(lines.some(l => l.kind === 'more' && l.text === '(MORE)'));
  assert.ok(lines.some(l => l.kind === 'contdHeader' &&
    l.text === "ANA (V.O.) (CONT'D)"));

  const blocks: ScriptNode[] = [n('h', 'sceneHeading', 'INT. X - DAY')];
  for (let i = 0; i < 50; i++) blocks.push(n('a' + i, 'action', `Filler ${i}.`));
  blocks.push(n('c', 'character', 'ANA (V.O.)'));
  blocks.push(n('d', 'dialogue',
    Array.from({ length: 30 }, (_, i) => `Sentence ${i} here.`).join(' ')));
  const contds = paginate(blocks).pages.flatMap(p => p.lines)
    .filter(l => l.kind === 'contdHeader').map(l => l.text);
  assert.ok(contds.includes("ANA (V.O.) (CONT'D)"));
});

test('diacritics: cedilla canonicalization and folded suggestions', () => {
  assert.equal(splitCharacterName('ŞTEFAN (V.O.)').name, 'ȘTEFAN');
  const nodes = [n('h', 'sceneHeading', 'INT. ȘCOALĂ - ZI'),
    n('c', 'character', 'ȘTEFAN'), n('d', 'dialogue', 'Salut.')];
  assert.deepEqual(characterSuggestions(nodes, nodes.length, 'stef'),
    ['ȘTEFAN']);
  assert.deepEqual(locationSuggestions(nodes, 'scoala'), ['ȘCOALĂ']);
});

test('fountain: tab continuation, boneyard trailing, cue <, scene number', () => {
  const doc = parseFountain(
    'Title: X\n\tcontinued\nAuthor: Y\n\n/* cut */ INT. HOUSE - DAY #12A#\n\n@JOHN <\nHi\n');
  assert.equal(doc.titlePage.title, 'X\ncontinued');
  assert.equal(doc.nodes[0].kind, 'boneyard');
  assert.equal(doc.nodes[1].kind, 'sceneHeading');
  assert.equal((doc.nodes[1] as { sceneNumber?: string }).sceneNumber, '12A');
  assert.equal(doc.nodes[2].text, 'JOHN <');
  const round = parseFountain(serializeFountain(doc));
  assert.deepEqual(round.nodes.map(x => x.kind), doc.nodes.map(x => x.kind));
});

test('fdx: non-printing outline types and scene numbers off', () => {
  const doc = { id: 'd', titlePage: {}, pageSize: 'us-letter' as const,
    nodes: [
      n('1', 'section', 'ACT', { depth: 2 }),
      n('2', 'synopsis', 'syn'),
      n('3', 'boneyard', 'cut'),
      n('4', 'sceneHeading', 'INT. X - DAY', { sceneNumber: '12A' }),
    ] };
  const xml = serializeFdx(doc, { sceneNumbers: false });
  assert.match(xml, /Type="Outline 2"/);
  assert.match(xml, /Type="Summary"/);
  assert.match(xml, /Type="Note"/);
  assert.match(xml, /ShowNumbersOnLeft="No"/);
  const back = parseFdx(xml).nodes;
  assert.deepEqual(back.map(x => x.kind),
    ['section', 'synopsis', 'boneyard', 'sceneHeading']);
  assert.equal((back[3] as { sceneNumber?: string }).sceneNumber, '12A');
});

test('storyboard duplicate arrows deduped in normalize and addArrow', () => {
  const norm = normalizeBoards({ activeId: 'bd', boards: [{ id: 'bd',
    cards: [{ id: 'a', code: 'C1' }, { id: 'b', code: 'C2' }],
    arrows: [
      { id: '1', from: 'a', to: 'b', label: ' x ' },
      { id: '2', from: 'a', to: 'b', label: 'x' },
      { id: '3', from: 'a', to: 'b', label: 'y', transitionId: 't' },
      { id: '4', from: 'a', to: 'b', label: 'z', transitionId: 't' },
    ] }] });
  assert.equal(norm.boards[0].arrows.length, 2);
  const board = norm.boards[0];
  assert.equal(addArrow(board, 'a', 'b', { label: 'x' }), null);
  assert.equal(addArrow(board, 'a', 'b', { transitionId: 't' }), null);
});

test('collab long anchor chain iterative; diff is field-complete', () => {
  const ops = [];
  for (let i = 0; i < 3000; i++)
    ops.push(makeOp({ lamport: i } as never, 'a', { type: 'insert',
      node: n('b' + i, 'action', 'x' + i),
      afterId: i ? 'b' + (i - 1) : null }));
  const state = applySyncOps(createReplica([], 'a'), ops);
  assert.equal(state.nodes.length, 3000);
  assert.equal(state.nodes[2999].text, 'x2999');
  const ops2 = diffNodes(
    [n('1', 'section', 'hi', { depth: 1 })],
    [n('1', 'section', 'hi', { depth: 2 })],
    { author: 'a', createdAt: '2026-12-24' });
  assert.equal(ops2.length, 1);
  assert.equal(ops2[0].type, 'replace');
});

test('import hostile HTML/FadeIn completes; zip EOCD comment', () => {
  const t0 = Date.now();
  assert.equal(importHtml('<div>'.repeat(50000) + 'x').nodes.length >= 0, true);
  const fade = writeZip([{ name: 'document.xml',
    data: new TextEncoder().encode('<paragraph>'.repeat(20000)) }]);
  importFadein(fade);
  assert.ok(Date.now() - t0 < 5000);

  const zip = writeZip([{ name: 'a.txt',
    data: new TextEncoder().encode('hello') }]);
  const fake = new Uint8Array(22);
  new DataView(fake.buffer).setUint32(0, 0x06054b50, true);
  const comment = new Uint8Array(fake.length + 4);
  comment.set(fake); comment.set([1, 2, 3, 4], fake.length);
  const out = new Uint8Array(zip.length + comment.length);
  out.set(zip); out.set(comment, zip.length);
  new DataView(out.buffer).setUint16(zip.length - 2, comment.length, true);
  const { entries } = readZip(out);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'a.txt');
});

test('semver cap and precedence', () => {
  assert.equal(parseSemver('1.0.0-' + 'a'.repeat(300)), null);
  assert.equal(compareSemver('1.0.0-1', '1.0.0-alpha'), -1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
});

test('analyzeCoverage/analyzeScript scale', () => {
  const nodes: ScriptNode[] = [], shots = [], tags = [];
  for (let i = 0; i < 400; i++) {
    nodes.push(n('h' + i, 'sceneHeading', `INT. LOC${i} - DAY`));
    nodes.push(n('c' + i, 'character', 'ANA'));
    nodes.push(n('d' + i, 'dialogue', `Line ${i} here.`));
    shots.push({ id: 's' + i, sceneId: 'h' + i,
      description: 'MASTER ANA', size: 'WS' as const,
      movement: 'static' as const });
    tags.push({ id: 't' + i, sceneId: 'h' + i, nodeId: 'h' + i,
      category: 'props' as const, label: 'key' });
  }
  const t0 = Date.now();
  assert.equal(analyzeCoverage(nodes, shots, tags).scenes.length, 400);
  analyzeScript(nodes);
  assert.ok(Date.now() - t0 < 5000);
});
