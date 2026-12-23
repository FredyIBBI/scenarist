// P3 workstream B: analytics + track-changes. Synthetic script, hand-counted:
// dialogue lines 9/7/10/3/3 words (32 total), action 14 words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFountain } from '../src/fountain.ts';
import type { ScriptNode } from '../src/types.ts';
import {
  actionVsDialogue, adverbDensity, characterArc, dialogueLines, dialogueStats,
  estimatedRuntime, evaluateBechdel, isAdverb, longSentences, presenceGrid,
  readabilityReport, repeatedPhrases, repeatedWords, sceneLengthStats,
  sentenceLengthStats, stripMarkup, words,
} from '../src/analytics.ts';
import {
  acceptAll, acceptChange, applyAccepted, applyChanges, diffNodes,
  previewClean, recordDelete, recordInsert, rejectAll, rejectChange,
  serializeClean, serializeMarkup, summarizeChanges,
} from '../src/track-changes.ts';

const script = parseFountain(`INT. KITCHEN - DAY

Ana enters slowly. She looks around carefully.

ANA
I really need the key. The key is here.

MARIA
The key? I saw the key yesterday.

ANA
I don't know where the key is. I don't know!

EXT. STREET - NIGHT

Rain falls hard. Ana runs quickly home.

MARIA
Wait for me!

TOM
She left already.
`).nodes;

// --- Text utils ---
test('stripMarkup + unicode words (Romanian diacritics are letters)', () => {
  assert.equal(stripMarkup('**Bold** and *italic* [[a note]] _under_'),
    'Bold and italic under');
  assert.deepEqual(words('Încă mai aștept, Ștefan!'), ['Încă', 'mai', 'aștept', 'Ștefan']);
  assert.deepEqual(words("I don't know"), ['I', "don't", 'know']);
});

test('dialogueLines extraction incl. scenes and speakers', () => {
  const lines = dialogueLines(script);
  assert.equal(lines.length, 5);
  assert.deepEqual(lines.map(l => l.speaker), ['ANA', 'MARIA', 'ANA', 'MARIA', 'TOM']);
  assert.deepEqual(lines.map(l => l.sceneNumber), ['1', '1', '1', '2', '2']);
});

// --- Repetition ---
test('repeatedWords: exact counts, stopwords excluded, deterministic order', () => {
  assert.deepEqual(repeatedWords(script, { scope: 'dialogue', minCount: 2 }), [
    { word: 'key', count: 5, pct: 15.63 },
    { word: "don't", count: 2, pct: 6.25 },
    { word: 'know', count: 2, pct: 6.25 },
  ]);
});

test('repeatedPhrases: dialogue trigrams', () => {
  assert.deepEqual(repeatedPhrases(script, { n: 3, minCount: 2 }), [
    { phrase: "i don't know", count: 2, words: ['i', "don't", 'know'] },
    { phrase: 'the key is', count: 2, words: ['the', 'key', 'is'] },
  ]);
});

// --- Adverbs ---
test('adverb heuristic decisions + density', () => {
  assert.equal(isAdverb('really'), true);   // intensifier counts
  assert.equal(isAdverb('only'), false);    // focus particle excluded
  assert.equal(isAdverb('early'), false);   // usually adjective here
  assert.equal(isAdverb('family'), false);  // -ly noun exception
  assert.equal(isAdverb('încet'), true);    // RO list
  assert.equal(isAdverb('lentamente'), true); // RO -mente
  assert.equal(isAdverb('momente'), false); // RO -mente noun exception
  const r = adverbDensity(script); // slowly, carefully, quickly, really, already
  assert.equal(r.count, 5);
  assert.equal(r.totalWords, 46);
  assert.equal(r.per1000Words, 108.7);
  assert.deepEqual(r.examples.map(e => e.word),
    ['already', 'carefully', 'quickly', 'really', 'slowly']);
});

// --- Dialogue stats ---
test('dialogueStats: per-character share, distribution, buckets', () => {
  const s = dialogueStats(script);
  assert.equal(s.totalLines, 5);
  assert.equal(s.totalWords, 32);
  assert.deepEqual(s.perCharacter.map(c => [c.speaker, c.lines, c.words, c.sharePct]),
    [['ANA', 2, 19, 59.38], ['MARIA', 2, 10, 31.25], ['TOM', 1, 3, 9.38]]);
  assert.equal(s.perCharacter[0].avgWordsPerLine, 9.5);
  assert.equal(s.perCharacter[0].longestLine?.words, 10);
  assert.deepEqual(
    [s.distribution.mean, s.distribution.median, s.distribution.p90, s.distribution.max],
    [6.4, 7, 10, 10]);
  assert.deepEqual(s.distribution.buckets.map(b => b.count), [2, 3, 0, 0, 0]);
  assert.equal(s.longLines.length, 0);
});

test('longLines + 36+ bucket on a 40-word line', () => {
  const nodes = parseFountain(
    `INT. ROOM - DAY\n\nANA\n${'word '.repeat(40).trim()}.\n`).nodes;
  const s = dialogueStats(nodes);
  assert.equal(s.longLines.length, 1);
  assert.equal(s.longLines[0].words, 40);
  assert.equal(s.distribution.buckets[4].count, 1);
});

// --- Ratios / structure / runtime / sentences ---
test('actionVsDialogue, scene lengths, runtime, sentence stats', () => {
  assert.deepEqual(actionVsDialogue(script), {
    actionWords: 14, dialogueWords: 32, ratio: 2.29,
    dialoguePct: 69.57, actionPct: 30.43,
  });
  const scenes = sceneLengthStats(script);
  assert.equal(scenes.sceneCount, 2);
  assert.equal(scenes.longest?.number, '1');
  assert.equal(scenes.shortest?.number, '2');
  assert.ok(scenes.maxEighths >= scenes.minEighths);
  const rt = estimatedRuntime(script);
  assert.equal(rt.pages, 1);
  assert.equal(rt.dialogueWords, 32);
  assert.equal(rt.speakingMinutes, 0.21); // 32 words / 150 wpm
  const sent = sentenceLengthStats(script);
  assert.deepEqual(sent.dialogue, { sentences: 8, meanWords: 4, medianWords: 3.5, maxWords: 7 });
  assert.deepEqual(sent.action, { sentences: 4, meanWords: 3.5, medianWords: 3.5, maxWords: 4 });
  assert.equal(longSentences(script, { minWords: 7 }).length, 1);
  const report = readabilityReport(script);
  assert.equal(report.dialogue.totalWords, 32);
  assert.equal(report.adverbs.count, 5);
});

// --- Bechdel ---
test('Bechdel: pass / fail-topic / unknown when topic unassessed', () => {
  const base = { women: ['Ana', 'Maria'] };
  const unknown = evaluateBechdel(script, base);
  assert.equal(unknown.passes, 'unknown'); // never auto-judge topic
  assert.deepEqual(unknown.criteria.twoNamedWomen, { pass: true, names: ['ANA', 'MARIA'] });
  assert.deepEqual(unknown.criteria.theyTalkToEachOther, { pass: true, scenes: ['1'] });
  assert.deepEqual(unknown.criteria.notAboutMan, { pass: null, source: 'unassessed' });
  assert.equal(evaluateBechdel(script, { ...base, topicNotAboutMan: true }).passes, true);
  assert.equal(evaluateBechdel(script, { ...base, topicNotAboutMan: false }).passes, false);
  const sceneId = script.find(n => n.kind === 'sceneHeading')!.id;
  assert.equal(evaluateBechdel(script,
    { ...base, topicNotAboutMan: { [sceneId]: true } }).passes, true);
});

test('Bechdel: women present but only talk to a man fails criterion 2', () => {
  const nodes = parseFountain(`INT. OFFICE - DAY

ANA
Where is the file?

TOM
On the desk.

MARIA
And the report?

TOM
Also there.
`).nodes;
  const r = evaluateBechdel(nodes, { women: ['ANA', 'MARIA'], topicNotAboutMan: true });
  assert.equal(r.criteria.twoNamedWomen.pass, true);
  assert.equal(r.criteria.theyTalkToEachOther.pass, false);
  assert.equal(r.passes, false);
  // Only one named woman speaking fails criterion 1.
  assert.equal(evaluateBechdel(nodes, { women: ['ANA'] }).criteria.twoNamedWomen.pass, false);
});

// --- Presence / arc ---
test('presenceGrid matrix + mentions', () => {
  const g = presenceGrid(script, { includeActionMentions: true });
  assert.deepEqual(g.characters, ['ANA', 'MARIA', 'TOM']);
  assert.deepEqual(g.matrix, [[true, false], [true, true], [false, true]]);
  assert.deepEqual(g.mentions?.[0], [true, true]); // "Ana enters…", "Ana runs…"
});

test('characterArc: cumulative words, share, absence gap', () => {
  const nodes = parseFountain(`INT. A - DAY

ANA
One two three.

MARIA
Four five.

INT. B - DAY

MARIA
Six seven eight nine.

INT. C - DAY

ANA
Ten.
`).nodes;
  const arc = characterArc(nodes, 'ana'); // case-insensitive
  assert.equal(arc.firstAppearance, '1');
  assert.equal(arc.lastAppearance, '3');
  assert.equal(arc.longestAbsenceGap, 1);
  assert.equal(arc.totalWords, 4);
  assert.deepEqual(arc.perScene.map(p => p.cumulativeWords), [3, 3, 4]);
  assert.equal(arc.perScene[0].shareOfSceneDialogue, 60); // 3 of 5 words
});

// --- Track changes ---
const node = (id: string, kind: ScriptNode['kind'], text: string) =>
  ({ id, kind, text }) as ScriptNode;
const before: ScriptNode[] = [
  node('a1', 'sceneHeading', 'INT. KITCHEN - DAY'),
  node('a2', 'action', 'Old action.'),
  node('a3', 'character', 'ANA'),
  node('a4', 'dialogue', 'Hello there.'),
];
const after: ScriptNode[] = [
  node('a1', 'sceneHeading', 'INT. KITCHEN - DAY'),
  node('a2', 'action', 'New action.'),
  node('aX', 'action', 'Inserted beat.'),
  node('a3', 'character', 'ANA'),
];
const meta = { author: 'Fredy', createdAt: '2026-12-22T00:00:00Z' };

test('diffNodes detects replace + delete + insert, deterministic ids', () => {
  const ops = diffNodes(before, after, meta);
  assert.deepEqual(ops.map(o => [o.id, o.type, o.nodeId ?? o.afterNodeId]),
    [['chg-1', 'replace', 'a2'], ['chg-2', 'delete', 'a4'], ['chg-3', 'insert', 'a2']]);
  assert.ok(ops.every(o => o.status === 'pending' && o.author === 'Fredy'));
  assert.deepEqual(diffNodes(before, before, meta), []);
});

test('apply views: original / previewClean / applyAccepted', () => {
  const ops = diffNodes(before, after, meta);
  assert.deepEqual(applyChanges(before, ops, 'original').nodes.map(n => n.id),
    ['a1', 'a2', 'a3', 'a4']);
  assert.deepEqual(previewClean(before, ops).nodes.map(n => n.text),
    ['INT. KITCHEN - DAY', 'New action.', 'Inserted beat.', 'ANA']);
  // Nothing accepted yet: accepted view is the original.
  assert.deepEqual(applyAccepted(before, ops).nodes.map(n => n.id),
    ['a1', 'a2', 'a3', 'a4']);
  const oneAccepted = acceptChange(ops, 'chg-1');
  assert.deepEqual(applyAccepted(before, oneAccepted).nodes.map(n => n.text),
    ['INT. KITCHEN - DAY', 'New action.', 'ANA', 'Hello there.']);
  assert.throws(() => applyChanges(before, ops, 'markup'), /serializeMarkup/);
});

test('accept/reject single + all are immutable; summary counts', () => {
  const ops = diffNodes(before, after, meta);
  const rejected = rejectChange(ops, 'chg-3');
  assert.equal(ops[2].status, 'pending'); // original untouched
  assert.deepEqual(previewClean(before, rejected).nodes.map(n => n.id), ['a1', 'a2', 'a3']);
  assert.ok(acceptAll(ops).every(o => o.status === 'accepted'));
  assert.ok(rejectAll(ops).every(o => o.status === 'rejected'));
  assert.deepEqual(summarizeChanges(rejected), {
    total: 3,
    byType: { insert: 1, delete: 1, replace: 1 },
    byStatus: { pending: 2, accepted: 0, rejected: 1 },
    byAuthor: { Fredy: 3 },
  });
});

test('markup serialization shows markers; rejected omitted; clean round-trips', () => {
  const ops = diffNodes(before, after, meta);
  const markup = serializeMarkup(before, ops);
  assert.match(markup, /\/\* Track changes: 3 pending/);
  assert.ok(markup.includes('[[- Old action. -]]'));
  assert.ok(markup.includes('[[+ New action. +]]'));
  assert.ok(markup.includes('[[+ Inserted beat. +]]'));
  assert.ok(markup.includes('[[- Hello there. -]]'));
  const rejectedMarkup = serializeMarkup(before, rejectAll(ops));
  assert.ok(!rejectedMarkup.includes('[[+'));
  assert.ok(rejectedMarkup.includes('Old action.'));
  const clean = parseFountain(serializeClean(before, ops, { title: 'Test' }));
  assert.equal(clean.titlePage.title, 'Test');
  assert.deepEqual(clean.nodes.map(n => n.text),
    ['INT. KITCHEN - DAY', 'New action.', 'Inserted beat.', 'ANA']);
});

test('conflicts are skipped and reported, never thrown', () => {
  const ops = [
    recordDelete({ ...meta, id: 'x1' }, node('ghost', 'action', 'Gone.')),
    recordInsert({ ...meta, id: 'x2' }, node('aY', 'action', 'Orphan.'), 'missing-anchor'),
    recordInsert({ ...meta, id: 'x3' }, node('a0', 'action', 'First.'), null),
  ];
  const r = previewClean(before, ops);
  assert.deepEqual(r.skipped, ['x1', 'x2']);
  assert.equal(r.nodes[0].text, 'First.');
  assert.equal(r.nodes.length, before.length + 1);
  assert.throws(() => recordDelete(meta, before[0]), /meta\.id/);
});
