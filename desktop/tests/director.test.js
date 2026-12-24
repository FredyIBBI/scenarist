'use strict';
/* v1.5.0 director workflow: logic parity vs core examples + UI wiring.
   Core reference: examples/sample-coverage.md (filmScore 46.3),
   examples/sample-script-doctor.md (0 findings, protagonist ȘTEFAN 53.85%). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');
const mainJs = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');
const preloadJs = fs.readFileSync(path.join(root, 'app', 'preload.js'), 'utf8');

const B = (id, kind, text) => ({ id, kind, text });
function sampleState() {
  return L.normalizeState({
    title: 'Bacău, 2026', author: 'Fredy',
    blocks: [
      B('sec', 'section', 'ACT I'),
      B('s1', 'sceneHeading', 'INT. LICEU - CORIDOR - ZI'),
      B('a1', 'action', 'O lumină **rece** taie coridorul. ANDREI (17) ține un ceas de buzunar.'),
      B('a2', 'action', 'CLOSE UP - CEASUL'),
      B('c1', 'character', 'ANDREI'), B('p1', 'parenthetical', '(șoptind)'),
      B('d1', 'dialogue', 'Nu trebuia să fii aici, Ștefan.'),
      B('c2', 'character', 'ȘTEFAN'),
      B('d2', 'dialogue', 'Ba da. Și tu știi de ce.'),
      B('a3', 'action', 'TRACKING SHOT - ANDREI MERGE SPRE UȘĂ'),
      B('s2', 'sceneHeading', 'EXT. CURTEA ȘCOLII - NOAPTE'),
      B('a4', 'action', 'ȘTEFAN așteaptă lângă poartă.'),
      B('cen', 'centered', 'THE END'),
    ],
    shots: [
      { id: 'sh1', sceneId: 's1', desc: 'Master — INT. LICEU - CORIDOR - ZI', size: 'WS', movement: 'Static' },
      { id: 'sh2', sceneId: 's2', desc: 'Master — EXT. CURTEA ȘCOLII - NOAPTE', size: 'WS', movement: 'Static' },
    ],
    tags: [{ id: 't1', sceneId: 's1', category: 'Props', label: 'ceas de buzunar' }],
  });
}

test('coverage parity: core sample filmScore 46.3, scene scores, gap kinds', () => {
  const r = L.analyzeCoverage(sampleState());
  assert.equal(r.filmScore, 46.3);
  assert.equal(r.scenes[0].score, 40);
  assert.equal(r.scenes[1].score, 100);
  assert.equal(r.totalGaps, 4);
  assert.deepEqual(r.gapsBySeverity, { high: 0, medium: 4, low: 0 });
  assert.deepEqual(r.gaps.map(g => g.kind),
    ['missing-single', 'missing-single', 'missing-reaction', 'missing-insert']);
  assert.match(r.gaps[0].suggestion.description, /MCU single on ANDREI/);
  assert.ok(r.gaps.every(g => g.key && g.key.startsWith(g.sceneId + '|')));
});

test('coverage: accept suggestion adds covering shot; dismiss key stable', () => {
  const st = sampleState();
  const gap = L.analyzeCoverage(st).gaps[0];
  const shot = L.coverageSuggestionShot(gap);
  assert.equal(shot.movement, 'Static', 'desktop movement capitalised');
  st.shots.push(Object.assign({ id: 'new1' }, shot));
  const after = L.analyzeCoverage(st);
  assert.ok(!after.gaps.some(g => g.key === gap.key), 'accepted gap resolved');
  assert.ok(after.filmScore > 46.3);
  // diacritic-insensitive subject matching (core shotMentions)
  assert.ok(L.shotMentions('MCU single on Stefan', 'ȘTEFAN'));
  assert.ok(!L.shotMentions('CU on the pistoleer', 'pistol'));
  // empty + omitted scenes score 100, zero weight
  const st2 = L.normalizeState({ blocks: [
    B('s1', 'sceneHeading', 'INT. A - DAY'),
    B('s2', 'sceneHeading', 'INT. B - DAY'), B('a', 'action', 'Something happens.')],
    sceneMeta: { s2: { omitted: true } } });
  const r2 = L.analyzeCoverage(st2);
  assert.deepEqual(r2.scenes.map(s => [s.score, s.weight]), [[100, 0], [100, 0]]);
  assert.equal(r2.filmScore, 100);
  // no shots at all -> missing-master high
  const st3 = sampleState(); st3.shots = [];
  assert.ok(L.analyzeCoverage(st3).gaps.some(g =>
    g.kind === 'missing-master' && g.severity === 'high'));
});

test('doctor parity: core sample 0 findings, protagonist stats', () => {
  const r = L.analyzeScript(sampleState(), { templateId: 'short' });
  assert.equal(r.summary.total, 0);
  assert.equal(r.protagonist.name, 'ȘTEFAN');
  assert.equal(r.protagonist.dialogueSharePct, 53.85);
  assert.equal(r.stats.dialogueWords, 13);
  assert.equal(r.stats.actionWords, 25);
  assert.match(r.methodNote, /rule-based/);
  assert.match(r.methodNote, /no external LLM/);
});

test('doctor fixtures: exposition, show-dont-tell, slugline, disappearance', () => {
  const longExpo = 'As you know, years ago we promised mother that the house ' +
    'would stay in the family forever and ever no matter what happened to us all.';
  const blocks = [
    B('s1', 'sceneHeading', 'KITCHEN'), // no INT/EXT, no time
    B('a1', 'action', 'Ana waits.'),
    B('c1', 'character', 'ANA'), B('d1', 'dialogue', longExpo),
    B('c2', 'character', 'BOB'), B('d2', 'dialogue', 'I am so angry and I love you.'),
  ];
  // BOB vanishes for many scenes, returns at the end
  for (let i = 2; i <= 7; i++) {
    blocks.push(B('s' + i, 'sceneHeading', 'INT. ROOM ' + i + ' - DAY'));
    blocks.push(B('a' + i, 'action', 'Ana opens the door and runs out.'));
    blocks.push(B('c' + i, 'character', 'ANA'));
    blocks.push(B('d' + i, 'dialogue', 'No. We leave now, not later.'));
  }
  blocks.push(B('s8', 'sceneHeading', 'EXT. STREET - NIGHT'));
  blocks.push(B('a8', 'action', 'Bob returns.'));
  blocks.push(B('c8', 'character', 'BOB'), B('d8', 'dialogue', 'Wait for me.'));
  const st = L.normalizeState({ blocks });
  const r = L.analyzeScript(st, { templateId: 'feature' });
  const cats = new Set(r.findings.map(f => f.category));
  assert.ok(cats.has('exposition'), 'info dump: ' + [...cats]);
  assert.ok(cats.has('show-dont-tell'));
  assert.ok(cats.has('slugline'));
  assert.ok(r.findings.some(f => f.category === 'disappearance' &&
    /BOB disappears/.test(f.title)));
  assert.ok(r.findings.every(f => f.evidence && f.suggestion && f.id));
  assert.ok(r.findings.some(f => f.blockId === 'd1'), 'jump target blockId');
  // severity sort: high first
  const rank = { high: 0, medium: 1, low: 2 };
  const ranks = r.findings.map(f => rank[f.severity]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  // thresholds override: huge long-line threshold kills long-line finding
  const r2 = L.analyzeScript(st, { thresholds: { longLineWords: 500, infoDumpWords: 500 } });
  assert.ok(!r2.findings.some(f => /info dump/.test(f.title)));
});

test('continuity: timelines + continuous/time-flip/reappearance warnings', () => {
  const st = L.normalizeState({
    blocks: [
      B('s1', 'sceneHeading', 'INT. KITCHEN - DAY'),
      B('a1', 'action', 'Ana holds the pistol.'),
      B('c1', 'character', 'ANA'), B('d1', 'dialogue', 'Stay back.'),
      B('s2', 'sceneHeading', 'EXT. STREET - NIGHT - CONTINUOUS'),
      B('a2', 'action', 'Ana stands in the rain.'),
      B('c2', 'character', 'ANA'), B('d2', 'dialogue', 'Where is it?'),
      B('s3', 'sceneHeading', 'INT. OFFICE - DAY'),
      B('a3', 'action', 'Later.'),
      B('s4', 'sceneHeading', 'INT. KITCHEN - DAY'),
      B('a4', 'action', 'The pistol is back.'),
    ],
    tags: [
      { id: 't1', sceneId: 's1', category: 'Props', label: 'pistol' },
      { id: 't2', sceneId: 's4', category: 'Props', label: 'pistol' },
      { id: 't3', sceneId: 's1', category: 'Wardrobe', label: 'ANA — red coat' },
    ],
  });
  const ann = [{ id: 'n1', sceneId: 's1', subjectKind: 'prop', subject: 'pistol',
    state: 'loaded', note: '' }];
  const r = L.trackContinuity(st, ann);
  const kinds = r.warnings.map(w => w.kind);
  assert.ok(kinds.includes('continuous-location'), kinds.join(','));
  assert.ok(kinds.includes('continuous-time-flip'), kinds.join(','));
  assert.ok(kinds.includes('reappearance-state'), kinds.join(','));
  const pistol = r.timelines.find(t => t.subject === 'pistol');
  assert.deepEqual(pistol.absentSceneNumbers, ['2', '3']);
  assert.equal(pistol.appearances[0].state, 'loaded');
  // explained change silences unexplained-state-change
  const ann2 = [
    { id: 'n1', sceneId: 's1', subjectKind: 'wardrobe', subject: 'ANA — red coat', state: 'dry', note: '' },
    { id: 'n2', sceneId: 's2', subjectKind: 'wardrobe', subject: 'ANA — red coat', state: 'wet', note: 'rain outside' },
  ];
  const r2 = L.trackContinuity(st, ann2);
  assert.ok(!r2.warnings.some(w => w.kind === 'unexplained-state-change'));
  const ann3 = ann2.map(a => Object.assign({}, a, { note: '' }));
  assert.ok(L.trackContinuity(st, ann3).warnings
    .some(w => w.kind === 'unexplained-state-change' && w.severity === 'high'),
    'continuous chain unexplained change is high');
});

test('table read: queue, timing, distinct voices, overrides, reading script', () => {
  const st = sampleState();
  const read = L.buildTableRead(st);
  assert.equal(read.assignments[0].character, 'NARRATOR');
  assert.deepEqual(L.speakingCharacters(st), ['ANDREI', 'ȘTEFAN']);
  const combos = new Set(read.assignments.map(a => a.pitch + '|' + a.rate));
  assert.equal(combos.size, read.assignments.length, 'distinct pitch/rate');
  assert.ok(read.queue.some(c => c.kind === 'direction' && c.text === 'șoptind'));
  assert.ok(read.queue.every(c => c.blockId), 'cue jump targets');
  assert.equal(read.queue[read.queue.length - 1].pauseAfterSec, 0);
  const scenePause = read.queue.find((c, i) =>
    read.queue[i + 1] && read.queue[i + 1].sceneNumber !== c.sceneNumber);
  assert.equal(scenePause.pauseAfterSec, 1.0);
  assert.ok(read.totalSec > 0 && read.perCharacterSec.NARRATOR > 0);
  const script = L.renderReadingScript(read.queue, st.title);
  assert.match(script, /\[00:00\] \[SCENE 1\] INT\. LICEU/);
  assert.match(script, /ANDREI: Nu trebuia/);
  assert.match(script, /\(șoptind\)/);
  // override respected + clamped
  const read2 = L.buildTableRead(st, { ANDREI: { pitch: 9, rate: 0.1, voiceName: 'V1' } });
  const andrei = read2.assignments.find(a => a.character === 'ANDREI');
  assert.deepEqual([andrei.pitch, andrei.rate, andrei.voiceName], [2, 0.5, 'V1']);
  // dialogue with no cue -> UNKNOWN voice; omitted scene excluded
  const st2 = L.normalizeState({ blocks: [
    B('d0', 'dialogue', 'Orphan line.'),
    B('s1', 'sceneHeading', 'INT. A - DAY'), B('c1', 'character', 'ANA'),
    B('d1', 'dialogue', 'Hello there.'),
    B('s2', 'sceneHeading', 'INT. B - DAY'), B('c2', 'character', 'BOB'),
    B('d2', 'dialogue', 'Never read.')],
    sceneMeta: { s2: { omitted: true } } });
  const read3 = L.buildTableRead(st2);
  assert.ok(read3.queue.some(c => c.speaker === 'UNKNOWN'));
  assert.ok(!read3.queue.some(c => /Never read/.test(c.text)));
  assert.equal(L.formatTimestamp(65), '01:05');
  assert.equal(L.formatTimestamp(3661), '1:01:01');
});

test('production package: profiles, completeness, warnings, XSS-safe index', () => {
  const input = { title: '<script>alert(1)</script>', author: 'Fredy',
    director: 'Fredy', logline: 'A boy shoots a film without permission at school.',
    synopsis: Array(40).fill('word').join(' '),
    directorStatement: 'Because cinema.',
    scriptFormats: ['pdf', 'fountain'], hasBreakdown: true, hasSchedule: true,
    hasBudget: true, budgetTotal: 5000, currency: 'RON',
    cast: ['ANDREI', 'ȘTEFAN'], locations: ['LICEU'],
    contactEmail: 'fredy@example.com', stillsCount: 3, posterReady: true,
    subtitles: ['en'], runtimeMin: 12, language: 'Romanian', country: 'Romania' };
  const fest = L.buildProductionPackage(input, 'festival');
  assert.equal(fest.completenessPct, 100);
  assert.deepEqual(fest.missingRequired, []);
  const cnc = L.buildProductionPackage(input, 'cnc');
  assert.ok(cnc.missingRequired.includes('treatment'));
  assert.ok(cnc.completenessPct < 100);
  const sales = L.buildProductionPackage(
    Object.assign({}, input, { posterReady: false }), 'sales');
  assert.ok(sales.missingRequired.includes('poster'));
  const bad = L.buildProductionPackage(
    Object.assign({}, input, { contactEmail: 'nope', logline: 'x'.repeat(60) }),
    'festival');
  assert.ok(bad.warnings.some(w => /valid email/.test(w)));
  assert.ok(bad.warnings.some(w => /Logline is/.test(w)));
  assert.throws(() => L.buildProductionPackage(input, 'bogus'), RangeError);
  const html = L.renderPackageIndexHtml(fest, input);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'title escaped in HTML');
  assert.ok(html.includes('&lt;script&gt;'));
  const md = L.renderPackageIndexMarkdown(fest, input);
  assert.match(md, /Completeness: \*\*100%\*\*/);
  assert.ok(L.isValidEmail('a@b.co') && !L.isValidEmail('a@b'));
});

test('director state persists through normalizeState, corrupt values repaired', () => {
  const st = sampleState();
  st.director.dismissedCoverage = ['s1|missing-single|ANDREI'];
  st.director.continuityAnnotations = [{ id: 'n1', sceneId: 's1',
    subjectKind: 'prop', subject: 'pistol', state: 'loaded', note: 'x' }];
  st.director.voices = { ANDREI: { pitch: 1.4, rate: 0.9, voiceName: 'V' } };
  st.director.package.logline = 'A logline here now.';
  st.director.package.profile = 'cnc';
  st.director.doctorThresholds = { longLineWords: 20 };
  const round = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(round.director.dismissedCoverage, st.director.dismissedCoverage);
  assert.equal(round.director.continuityAnnotations[0].subject, 'pistol');
  assert.equal(round.director.voices.ANDREI.pitch, 1.4);
  assert.equal(round.director.package.profile, 'cnc');
  assert.equal(round.director.doctorThresholds.longLineWords, 20);
  const corrupt = L.normalizeState({ director: { voices: { X: { pitch: 99 } },
    package: { profile: 'bogus', stillsCount: -3 }, doctorThresholds: { longLineWords: -1 },
    continuityAnnotations: [{ subjectKind: 'bogus', sceneId: 42 }] } });
  assert.equal(corrupt.director.voices.X.pitch, 2, 'pitch clamped');
  assert.equal(corrupt.director.package.profile, 'festival');
  assert.equal(corrupt.director.package.stillsCount, 0);
  assert.deepEqual(corrupt.director.doctorThresholds, {});
  assert.equal(corrupt.director.continuityAnnotations[0].subjectKind, 'prop');
});

test('UI wiring: views, stages, commands, icons, overflow, thresholds, pdf bundle', () => {
  for (const v of ['coverage', 'continuity', 'doctor', 'tableread', 'package']) {
    assert.ok(L.UI_VIEWS.includes(v), v);
    assert.ok(indexHtml.includes('id="view-' + v + '"'), 'container ' + v);
    assert.ok(indexHtml.includes('id="' + v + '"'), 'mount ' + v);
    assert.ok(renderer.includes("v === '" + v + "'"), 'switchView ' + v);
    assert.ok(L.t('en', v) !== v && L.t('ro', v) !== v, 'label EN+RO ' + v);
  }
  assert.equal(L.modeOfView('coverage'), 'produce');
  assert.equal(L.modeOfView('continuity'), 'produce');
  assert.equal(L.modeOfView('package'), 'produce');
  assert.equal(L.modeOfView('doctor'), 'analyze');
  assert.equal(L.modeOfView('tableread'), 'analyze');
  for (const id of ['coverageAcceptAll', 'doctorThresholds', 'tableReadPlay',
      'tableReadExport', 'packageExportZip', 'packageExportIndex']) {
    assert.ok(L.COMMAND_DEFS.some(d => d.id === id), 'command ' + id);
    assert.ok(renderer.includes(id + ':'), 'handler ' + id);
  }
  for (const name of ['coverage', 'continuity', 'doctor', 'tableread', 'package',
      'play', 'pause', 'stop'])
    assert.ok(renderer.includes(name + ":'<"), 'icon ' + name);
  assert.ok(renderer.includes("['view:tableread','']"), 'overflow table read');
  assert.ok(renderer.includes("['view:package','']"), 'overflow package');
  assert.ok(renderer.includes('data-doctor-th'), 'thresholds in settings popover');
  assert.ok(renderer.includes('speechSynthesis'), 'TTS player');
  assert.ok(renderer.includes('tableReadNoTts'), 'no-TTS fallback labelled');
  assert.ok(renderer.includes('st.director = n.director'), 'ensureP4 keeps director');
  assert.ok(mainJs.includes("'pdf:render'"), 'pdf bytes IPC');
  assert.ok(preloadJs.includes('renderPdf'), 'preload renderPdf');
  assert.ok(renderer.includes('window.api.renderPdf'), 'zip bundles real PDF');
  assert.ok(renderer.includes('L.zipStore(entries)'), 'zip bundle');
  assert.ok(styles.includes('.dirFinding') && styles.includes('.cueRow.playing'));
  assert.ok(indexHtml.includes('v2.4.10'), 'shell version');
  // XSS: director renderers escape user text
  for (const needle of ['esc(g.message)', 'esc(f.evidence)', 'esc(f.title)',
      'esc(cue.kind === ', 'esc(w.message)', 'esc(item.detail)', 'esc(t.subject)'])
    assert.ok(renderer.includes(needle), 'escaped: ' + needle);
});

test('workflow: coverage/doctor progress + next steps', () => {
  const a = renderer.indexOf('/* QA-PURE-BEGIN');
  const b = renderer.indexOf('/* QA-PURE-END */', a);
  const H = vm.runInNewContext(renderer.slice(a, b) +
    ';({ qaWorkflowProgress, qaNextStep, qaNextStepSig })');
  const base = { scenes: 4, synopses: 4, beats: 2, shots: 5, tags: 3,
    scheduledScenes: 4, budgetItems: 2, callSheets: 1,
    coverageScore: 46.3, doctorFindings: 0 };
  assert.equal(H.qaNextStep(base, 'produce').id, 'produceCoverage');
  assert.equal(H.qaNextStep(Object.assign({}, base, { coverageScore: 90 }),
    'produce').id, 'analyzeReports');
  assert.equal(H.qaNextStep(Object.assign({}, base,
    { coverageScore: 90, doctorFindings: 3 }), 'produce').id, 'analyzeDoctor');
  assert.equal(H.qaNextStep(Object.assign({}, base,
    { coverageScore: 90, doctorFindings: 0 }), 'analyze').id, 'exportPdf');
  const p = H.qaWorkflowProgress({ blocks: [] },
    { coverageScore: 46.3, doctorFindings: 2 });
  assert.equal(p.coverageScore, 46.3);
  assert.equal(p.doctorFindings, 2);
});
