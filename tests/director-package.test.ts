// Director package: table read (voices, timing, cue sheet) + production
// package (festival/CNC/sales profiles, validation, index renderers).
// Run: node --test tests/director-package.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NARRATOR, assignVoices, narratorAssignment, buildTableRead,
  estimateCueSec, renderReadingScript, formatTimestamp, speakingCharacters,
} from '../src/table-read.ts';
import type { ReadingCue } from '../src/table-read.ts';
import {
  buildProductionPackage, renderPackageIndexMarkdown,
  renderPackageIndexHtml, escapeHtml, isValidEmail,
} from '../src/production-package.ts';
import type { PackageInput } from '../src/production-package.ts';
import type { ScriptNode } from '../src/types.ts';

let seq = 0;
const node = (kind: ScriptNode['kind'], text: string,
  extra: Record<string, unknown> = {}): ScriptNode =>
  ({ id: `n${seq++}`, kind, text, ...extra }) as ScriptNode;
const wordsOf = (n: number, w = 'word'): string => Array(n).fill(w).join(' ');
const close = (a: number, b: number): void =>
  assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// --- Voice assignment ---------------------------------------------------------

test('voices: narrator first, distinct combos, deterministic', () => {
  const cast = Array.from({ length: 30 }, (_, i) => `CHAR ${i + 1}`);
  const a = assignVoices(cast);
  const b = assignVoices(cast);
  assert.deepEqual(a, b);
  assert.equal(a[0].character, NARRATOR);
  assert.equal(a.length, 31);
  const combos = new Set(a.map(v => `${v.pitch}|${v.rate}`));
  assert.equal(combos.size, a.length, 'every combo distinct incl. narrator');
  for (const v of a) {
    assert.ok(v.pitch >= 0.5 && v.pitch <= 2, `pitch ${v.pitch}`);
    assert.ok(v.rate >= 0.5 && v.rate <= 2, `rate ${v.rate}`);
  }
  // Duplicates collapse case/diacritic-insensitively; narrator folds in.
  const dedup = assignVoices(['ANA', 'ana', 'ȘTEFAN', 'Stefan', 'NARRATOR', ' ']);
  assert.deepEqual(dedup.map(v => v.character), [NARRATOR, 'ANA', 'ȘTEFAN']);
});

test('voices: overrides respected, never stolen by earlier auto picks', () => {
  const [narrator, ana, bob] = assignVoices(['ANA', 'BOB'], {
    // BOB claims the first palette combo; ANA (listed first) must not take it.
    overrides: [{ character: 'bob', pitch: 0.85, rate: 1, voiceName: 'Deep' }],
    narrator: { pitch: 0.9, voiceName: 'Narr' },
  });
  assert.equal(narrator.pitch, 0.9);
  assert.equal(narrator.voiceName, 'Narr');
  assert.deepEqual([bob.pitch, bob.rate, bob.voiceName], [0.85, 1, 'Deep']);
  assert.notDeepEqual([ana.pitch, ana.rate], [0.85, 1]);
  // Partial override keeps its field, fills the rest, stays distinct.
  const [, cara] = assignVoices(['CARA'], {
    overrides: { CARA: { pitch: 1.7 } },
  });
  assert.equal(cara.pitch, 1.7);
  assert.ok(cara.rate >= 0.5 && cara.rate <= 2);
  // Out-of-range values clamp; platform voices cycle.
  const clamped = assignVoices(['X', 'Y', 'Z'], {
    overrides: [{ character: 'X', pitch: 9, rate: 0.1, volume: 4 }],
    voiceNames: ['V1', 'V2'],
  });
  assert.deepEqual(
    [clamped[1].pitch, clamped[1].rate, clamped[1].volume], [2, 0.5, 1]);
  // X has no override voiceName, so it takes the first cycled voice.
  assert.deepEqual(clamped.slice(1).map(v => v.voiceName), ['V1', 'V2', 'V1']);
  assert.equal(narratorAssignment().rate, 1);
});

// --- Table read queue -----------------------------------------------------------

const script = (): ScriptNode[] => [
  node('section', 'ACT ONE'),
  node('synopsis', 'Ana comes home.'),
  node('sceneHeading', 'INT. KITCHEN - DAY'),
  node('action', 'Ana enters, drops her bag.'),
  node('note', 'remember the bag'),
  node('character', 'ANA (V.O.)'),
  node('parenthetical', '(whispering)'),
  node('dialogue', '**Hello?** [[check name]] Anyone home?'),
  node('boneyard', 'ANA: old line'),
  node('dualDialogue', '', {
    left: { character: 'ANA', dialogue: 'Wait for me.' },
    right: { character: 'BOB', parenthetical: '(laughing)',
      dialogue: 'Never.' },
  }),
  node('transition', 'CUT TO:'),
  node('pageBreak', ''),
  node('sceneHeading', 'EXT. STREET - NIGHT', { sceneNumber: '12A' }),
  node('action', 'Rain.'),
  node('character', 'BOB'),
  node('dialogue', 'Run.'),
  node('sceneHeading', 'INT. CELLAR - NIGHT', { omitted: true }),
  node('action', 'Nobody reads this.'),
  node('character', 'GHOST'),
  node('dialogue', 'Boo.'),
];

test('queue: order, speakers, dual sequential, exclusions, omitted scene', () => {
  const { queue, assignments } = buildTableRead(script());
  assert.deepEqual(queue.map(c => [c.sceneNumber, c.speaker, c.kind]), [
    ['1', NARRATOR, 'slugline'],
    ['1', NARRATOR, 'action'],
    ['1', NARRATOR, 'direction'],
    ['1', 'ANA', 'dialogue'],
    ['1', 'ANA', 'dialogue'],       // dual left
    ['1', NARRATOR, 'direction'],   // dual right parenthetical
    ['1', 'BOB', 'dialogue'],       // dual right
    ['1', NARRATOR, 'transition'],
    ['12A', NARRATOR, 'slugline'],
    ['12A', NARRATOR, 'action'],
    ['12A', 'BOB', 'dialogue'],
  ]);
  assert.deepEqual(queue.map(c => c.index), queue.map((_, i) => i));
  assert.equal(queue[2].text, 'whispering'); // parens stripped
  assert.equal(queue[3].text, 'Hello? Anyone home?'); // markup/notes stripped
  assert.ok(!queue.some(c => /remember|old line|Nobody|Boo|ACT ONE/.test(c.text)));
  assert.deepEqual(speakingCharacters(script()), ['ANA', 'BOB']);
  // Auto voices: narrator + ANA + BOB, all distinct; cues carry their voice.
  assert.equal(assignments.length, 3);
  assert.equal(queue[3].voice.character, 'ANA');
  assert.equal(queue[0].voice.character, NARRATOR);
});

test('queue: skip options for sluglines, parentheticals, transitions', () => {
  const { queue } = buildTableRead(script(), undefined, {
    readSluglines: false, includeParentheticals: false,
    readTransitions: false,
  });
  assert.ok(!queue.some(c =>
    ['slugline', 'direction', 'transition'].includes(c.kind)));
  assert.equal(queue[0].kind, 'action');
  assert.equal(queue[0].sceneNumber, '1');
});

test('timing: exact words/wpm/rate math, pauses, per-character sums', () => {
  const nodes = [
    node('sceneHeading', 'INT. KITCHEN - DAY'),      // 3 words, narrator
    node('action', wordsOf(16)),                     // 16 words, narrator
    node('character', 'ANA'),
    node('dialogue', wordsOf(30, 'hello')),          // 30 words, rate 2
    node('sceneHeading', 'EXT. STREET - NIGHT'),
    node('character', 'ANA'),
    node('dialogue', wordsOf(15, 'again')),          // 15 words, rate 2
  ];
  const { queue, totalSec, perCharacterSec } = buildTableRead(nodes,
    [{ character: 'ANA', pitch: 1.2, rate: 2 }],
    { pauseBeatSec: 0.5, pauseSceneSec: 2 });
  close(queue[0].estSec, 3 * 60 / 160);        // slugline at wpmAction
  close(queue[1].estSec, 16 * 60 / 160);
  close(queue[2].estSec, 30 * 60 / (150 * 2)); // dialogue at wpmDialogue/rate
  close(queue[4].estSec, 15 * 60 / (150 * 2));
  // Beat pauses inside a scene, scene pause before scene 2, none at the end.
  assert.deepEqual(queue.map(c => c.pauseAfterSec), [0.5, 0.5, 2, 0.5, 0]);
  close(totalSec, queue.reduce((a, c) => a + c.estSec + c.pauseAfterSec, 0));
  close(perCharacterSec.ANA, 6 + 3);           // speaking only, no pauses
  close(perCharacterSec[NARRATOR], 3 * 60 / 160 + 6 + 3 * 60 / 160);
  // Custom wpm and micro-pauses.
  close(estimateCueSec(wordsOf(20), 'dialogue',
    { character: 'X', pitch: 1, rate: 1 }, { wpmDialogue: 120 }), 10);
  close(estimateCueSec('Wait, stop. Go!', 'dialogue',
    { character: 'X', pitch: 1, rate: 1 }, { microPauses: true }),
    3 * 60 / 150 + 2 * 0.25 + 1 * 0.12);
  close(estimateCueSec('Wait, stop. Go!', 'dialogue',
    { character: 'X', pitch: 1, rate: 1 }), 3 * 60 / 150);
  assert.throws(() => buildTableRead(nodes, undefined, { wpmDialogue: 0 }),
    RangeError);
});

test('reading script: scene headers, cues, timing markers', () => {
  const voice = narratorAssignment();
  const cue = (partial: Partial<ReadingCue>): ReadingCue => ({
    index: 0, sceneNumber: '1', speaker: NARRATOR, kind: 'action',
    text: '', voice, estSec: 0, pauseAfterSec: 0, ...partial,
  });
  const txt = renderReadingScript([
    cue({ kind: 'slugline', text: 'INT. KITCHEN - DAY', estSec: 10 }),
    cue({ speaker: 'ANA', kind: 'dialogue', text: 'Hello.', estSec: 50,
      pauseAfterSec: 5 }),
    cue({ kind: 'direction', text: 'whispering', estSec: 0 }),
    cue({ sceneNumber: '2', kind: 'slugline', text: 'EXT. STREET - NIGHT' }),
    cue({ sceneNumber: '2', speaker: 'BOB', kind: 'dialogue', text: 'Run.' }),
  ], 'My Film');
  assert.match(txt, /^MY FILM\nTable read — estimated 01:05, 5 cues\n/);
  assert.ok(txt.includes('[00:00] [SCENE 1] INT. KITCHEN - DAY'));
  assert.ok(txt.includes('ANA: Hello.'));
  assert.ok(txt.includes('(whispering)'));
  assert.ok(txt.includes('[01:05] [SCENE 2] EXT. STREET - NIGHT'));
  assert.ok(txt.includes('BOB: Run.'));
  // Sluglines skipped: bare scene header still carries the marker.
  const bare = renderReadingScript([
    cue({ sceneNumber: '2', speaker: 'BOB', kind: 'dialogue', text: 'Run.' }),
  ]);
  assert.ok(bare.includes('[00:00] [SCENE 2]\nBOB: Run.'));
  assert.equal(formatTimestamp(65), '01:05');
  assert.equal(formatTimestamp(3725), '1:02:05');
  assert.match(renderReadingScript([]), /\(no cues\)/);
});

// --- Production package ---------------------------------------------------------

const full = (extra: Partial<PackageInput> = {}): PackageInput => ({
  title: 'Post Decembrie',
  author: 'Fredy',
  director: 'Fredy',
  logline: wordsOf(12, 'story'),
  synopsis: wordsOf(60, 'scene'),
  treatment: wordsOf(400, 'beat'),
  directorStatement: wordsOf(80, 'vision'),
  scriptFormats: ['pdf', 'fountain'],
  hasBreakdown: true,
  hasSchedule: true,
  hasBudget: true,
  budgetTotal: 25000,
  currency: 'RON',
  cast: ['ANA', 'BOB'],
  locations: ['Kitchen', 'Street'],
  runtimeMin: 14,
  language: 'Romanian',
  country: 'Romania',
  contactEmail: 'fredy@example.com',
  stillsCount: 5,
  posterReady: true,
  subtitles: ['en'],
  ...extra,
});
const bare = (extra: Partial<PackageInput> = {}): PackageInput => ({
  title: 'Untitled Draft',
  scriptFormats: [],
  hasBreakdown: false,
  hasSchedule: false,
  hasBudget: false,
  cast: [],
  locations: [],
  ...extra,
});

test('package: complete input is 100% on every profile, no warnings', () => {
  for (const profile of ['festival', 'cnc', 'sales'] as const) {
    const pkg = buildProductionPackage(full(), profile);
    assert.equal(pkg.completenessPct, 100, profile);
    assert.deepEqual(pkg.missingRequired, [], profile);
    assert.deepEqual(pkg.warnings, [], profile);
    assert.ok(pkg.items.every(i => i.present), profile);
  }
});

test('package: profiles demand different things; completeness is required-only', () => {
  const fest = buildProductionPackage(bare(), 'festival');
  assert.deepEqual(fest.missingRequired, [
    'synopsis', 'director-statement', 'script-pdf', 'stills',
    'subtitles', 'contact',
  ]);
  assert.equal(fest.completenessPct, 14.3); // title only, of 7 required
  const cnc = buildProductionPackage(bare(), 'cnc');
  assert.deepEqual(cnc.missingRequired, [
    'synopsis', 'treatment', 'director-statement', 'script',
    'schedule', 'budget', 'cast', 'locations', 'contact',
  ]);
  const sales = buildProductionPackage(bare(), 'sales');
  assert.deepEqual(sales.missingRequired,
    ['logline', 'synopsis', 'budget', 'cast', 'poster']);
  // Same material, different verdicts: fountain-only + no stills hurts
  // festival, not CNC (script in any format) — sales does not need stills.
  const input = full({ scriptFormats: ['fountain'], stillsCount: 0 });
  assert.deepEqual(buildProductionPackage(input, 'festival').missingRequired,
    ['script-pdf', 'stills']);
  assert.equal(buildProductionPackage(input, 'cnc').completenessPct, 100);
  assert.equal(buildProductionPackage(input, 'sales').completenessPct, 100);
  // Optional extras missing do not drag required completeness down.
  const lean = buildProductionPackage(full({
    logline: undefined, posterReady: false, runtimeMin: undefined,
    language: undefined, country: undefined, director: undefined,
    scriptFormats: ['pdf'],
  }), 'festival');
  assert.equal(lean.completenessPct, 100);
  assert.ok(lean.overallCompletenessPct < 100);
  assert.throws(
    () => buildProductionPackage(full(), 'bogus' as 'festival'), RangeError);
});

test('package: validation warnings', () => {
  const pkg = buildProductionPackage(full({
    contactEmail: 'not-an-email',
    logline: wordsOf(51),
    synopsis: wordsOf(10),
    runtimeMin: 400,
    budgetTotal: undefined,
    currency: undefined,
    scriptFormats: ['fountain'],
    stillsCount: 2,
    cast: ['ANA', 'ANA'],
  }), 'festival');
  const all = pkg.warnings.join('\n');
  assert.match(all, /valid email/);
  assert.match(all, /Logline is 51 words/);
  assert.match(all, /Synopsis is only 10 words/);
  assert.match(all, /Runtime of 400 min is implausible/);
  assert.match(all, /no positive budget total/);
  assert.match(all, /must include a PDF; only Fountain/);
  assert.match(all, /Only 2 stills/);
  assert.match(all, /Cast list contains duplicates/);
  // Invalid email also fails the contact item itself.
  assert.ok(pkg.missingRequired.includes('contact'));
  assert.ok(pkg.missingRequired.includes('script-pdf'));
  // Long synopsis, total without currency, total without topsheet.
  const other = buildProductionPackage(full({
    synopsis: wordsOf(501), currency: undefined,
  }), 'cnc');
  assert.match(other.warnings.join('\n'), /Synopsis is 501 words/);
  assert.match(other.warnings.join('\n'), /no currency/);
  const orphan = buildProductionPackage(
    bare({ budgetTotal: 1000, currency: 'EUR' }), 'sales');
  assert.match(orphan.warnings.join('\n'), /no budget topsheet/);
  assert.equal(isValidEmail('a@b.co'), true);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail(undefined), false);
});

test('package: loose breakdown/schedule/budget objects fill the flags', () => {
  const pkg = buildProductionPackage(bare({
    synopsis: wordsOf(60), treatment: wordsOf(100),
    directorStatement: wordsOf(50), scriptFormats: ['pdf'],
    cast: ['ANA'], locations: ['Kitchen'],
    contactEmail: 'a@b.co',
    breakdown: [{ scene: 1 }],
    schedule: { days: [{ strips: [{}, {}] }], unscheduled: [] },
    budget: { grandTotal: 9000, currency: 'RON' },
  }), 'cnc');
  assert.equal(pkg.completenessPct, 100);
  assert.deepEqual(pkg.warnings, []);
  const budgetItem = pkg.items.find(i => i.key === 'budget');
  assert.equal(budgetItem?.detail, '9000 RON');
  // An empty schedule shell does not count as a schedule.
  const empty = buildProductionPackage(bare({
    schedule: { days: [{ strips: [] }] },
  }), 'cnc');
  assert.ok(empty.missingRequired.includes('schedule'));
});

test('package index: markdown table, missing, warnings, pipe escaping', () => {
  const input = bare({ title: 'A | B', logline: wordsOf(60) });
  const pkg = buildProductionPackage(input, 'sales');
  const md = renderPackageIndexMarkdown(pkg, input);
  assert.match(md, /^# A \\\| B — Sales package package/m);
  assert.match(md, /Completeness: \*\*33\.3%\*\* of required items/);
  assert.ok(md.includes('| ✓ | Logline | yes | 60 words |'));
  assert.match(md, /## Missing required\n\n- Synopsis/);
  assert.match(md, /## Warnings\n\n- Logline is 60 words/);
});

test('package index: HTML is standalone and escapes injected markup', () => {
  const input = full({
    title: '<script>alert(1)</script>',
    author: 'A & "B" <C>',
    logline: "It's <b>bold</b>",
  });
  const pkg = buildProductionPackage(input, 'festival');
  const html = renderPackageIndexHtml(pkg, input);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('A &amp; &quot;B&quot; &lt;C&gt;'));
  assert.ok(html.includes('It&#39;s &lt;b&gt;bold&lt;/b&gt;'));
  assert.ok(html.includes('<strong>100%</strong>'));
  assert.ok(html.includes('Festival submission package'));
  assert.equal(escapeHtml('<a href="x">&</a>'),
    '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});
