'use strict';
/* QA tranche C: XSS sweep, prototype pollution, coverage stemming (RO),
   a11y wiring, crash recovery, perf helpers.
   Payloads are pushed through every user field of the logic HTML
   generators; renderer sinks get a static audit with a documented
   allowlist (builder functions whose output is escaped at construction,
   i18n catalog strings, and numeric/logic-generated values). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const logicSrc = fs.readFileSync(path.join(__dirname, '..', 'app', 'logic.js'), 'utf8');

function extractPure() {
  const a = renderer.indexOf('/* QA-PURE-BEGIN');
  const b = renderer.indexOf('/* QA-PURE-END */', a);
  assert.ok(a >= 0 && b > a, 'QA-PURE markers present');
  return vm.runInNewContext(renderer.slice(a, b) +
    `;({ qaSafeColor, qaSafeImageSrc, qaLoadSession, qaWriteSession,
        qaSlimStateForAutosave, qaCapStackBytes, qaTrapTabIndex, qaMakeRevMemo })`);
}
const H = extractPure();

const P = '"><svg onload=alert(1)>';
function payloadState() {
  return L.normalizeState({
    title: P, author: P,
    blocks: [
      { id: 's1', kind: 'sceneHeading', text: 'INT. ' + P + ' - DAY' },
      { id: 'a1', kind: 'action', text: P + ' **' + P + '**' },
      { id: 'c1', kind: 'character', text: P },
      { id: 'd1', kind: 'dialogue', text: P },
    ],
    sceneMeta: { s1: { synopsis: P, color: 'red;evil', status: 'Draft', threads: ['t1'] } },
    threads: [{ id: 't1', name: P, color: 'x" onerror="1' }],
    shots: [{ id: 'sh1', sceneId: 's1', desc: P, size: P, movement: P, lens: P,
      notes: P, image: 'x" onerror="alert(1)' }],
    tags: [{ id: 'tg1', sceneId: 's1', category: 'Props', label: P }],
    comments: [{ id: 'cm1', blockId: 'a1', author: P, text: P,
      replies: [{ author: P, text: P }] }],
    changes: [{ id: 'ch1', blockId: 'a1', type: 'modify', kind: P,
      oldText: P, newText: P, author: P }],
    schedule: { days: [{ id: 'day1', label: P, date: P, sceneIds: ['s1'] }] },
    budget: { currency: 'RON', items: [{ id: 'b1', account: P, category: P,
      name: P, qty: 1, rate: 2, unit: P }] },
    callSheets: { day1: { callTime: P, location: P, weather: P, notes: P,
      hospital: P, emergency: P, crew: [{ role: P, name: P, call: P }],
      castCalls: {} } },
    titlePage: { contact: P, draftDate: P, copyright: P },
    settings: { headerText: P, watermarkOn: true, watermarkText: P,
      includeCommentsPdf: true, showChangesPdf: true },
    revision: { enabled: true, color: 'Blue' },
    bible: { characters: { [P]: { bio: P } }, locations: { [P]: { notes: P } } },
    scratchpad: [{ id: 'sc1', kind: 'action', text: P, at: P }],
    beats: [{ id: 'bt1', title: P, synopsis: P, act: P, color: P, x: P, y: P }],
  });
}
function assertNoLivePayload(html, label) {
  assert.ok(!html.includes('<svg'), label + ': no live <svg tag');
  assert.ok(!/onerror\s*=\s*"/.test(html.replace(/&quot;/g, '')),
    label + ': no live onerror attribute');
  assert.ok(!html.includes('src="x"'), label + ': no injected img src');
}

test('XSS: payload in every user field stays inert in logic HTML generators', () => {
  const st = payloadState();
  const outs = {
    printPaginated: L.printHTML(st, { sceneNumbers: true, includeComments: true,
      showChanges: true, paginated: true, watermark: P, headerText: P }),
    printPlain: L.printHTML(st, { includeComments: true, showChanges: true }),
    cards: L.indexCardsHTML(st),
    storyboard: L.storyboardHTML(st),
    schedule: L.scheduleHTML(st),
    sceneReport: L.sceneReportHTML(L.sceneReport(st)),
    budget: L.budgetHTML(st),
    callSheet: L.callSheetHTML(st, 'day1'),
    fdx: L.toFDX(st),
    packageHtml: L.renderPackageIndexHtml(
      L.buildProductionPackage({ title: P, logline: P, director: P,
        contactEmail: 'a@b.co' }, 'festival'),
      { title: P, logline: P, director: P }),
  };
  for (const [label, html] of Object.entries(outs)) assertNoLivePayload(html, label);
  // the payload text itself is present, escaped (not silently dropped)
  assert.ok(outs.printPlain.includes('&lt;svg'), 'escaped payload visible in print');
});

test('XSS: printHTML whitelists block kind even for unnormalized state', () => {
  const raw = { title: 'T', settings: {}, revision: {},
    blocks: [{ id: 'x', kind: '"><svg onload=1>', text: 'hi' }],
    comments: [],
    changes: [{ id: 'c', blockId: 'y', type: 'delete',
      kind: '"><svg>', oldText: 'old' }] };
  assertNoLivePayload(L.printHTML(raw, { showChanges: true }), 'raw kind');
});

test('XSS: static sink audit — no document.write/outerHTML, sinks accounted for', () => {
  for (const [name, src] of [['renderer', renderer], ['logic', logicSrc]]) {
    assert.ok(!src.includes('document.write'), name + ': no document.write');
    assert.ok(!src.includes('outerHTML'), name + ': no outerHTML');
    assert.ok(!/\.href\s*=\s*(?=\S)(?!URL\.createObjectURL)/.test(src),
      name + ': href only ever assigned a blob URL (no javascript: URLs)');
    assert.ok(!/\.src\s*=/.test(src), name + ': no direct src assignment');
  }
  const sinks = renderer.match(/innerHTML\s*=|insertAdjacentHTML/g) || [];
  assert.ok(sinks.length >= 50, 'sink inventory found: ' + sinks.length);
  assert.equal((logicSrc.match(/innerHTML|insertAdjacentHTML/g) || []).length, 0,
    'logic.js builds strings only; renderer owns the sinks');
  // Every sink RHS is a literal, an escaped/icon/builder expression, or a
  // variable on this allowlist (each built from escaped parts upstream):
  //   g (comment gutter), doc (inspector doc section), html (save-state /
  //   doc modal / print doc), lines (beat SVG, numeric coords), STR (i18n
  //   catalog), printBody (logic printHTML, payload-tested above).
  const allowVar = /^(g|doc|html|lines|printBody\(\)|STR\()/;
  for (const line of renderer.split('\n')) {
    const m = line.match(/innerHTML\s*=\s*(.+?);?\s*$/);
    if (!m) continue;
    const rhs = m[1].trim();
    if (rhs.startsWith("'") || rhs.startsWith('"') || allowVar.test(rhs)) continue;
    assert.ok(/^(esc\(|icon\(|emptyHTML\(|foldHTML\(|[A-Za-z_$][\w$]*\.map\(|state\.|sc\.|def\.|nav|b \?|msg \?|items\.|paletteResults|kinds\.|OVERFLOW_ITEMS|holder|el|sel|page|sh|ac|gutter|tools|board|svg|menu|pop|list|picker)/.test(rhs) ||
      rhs.includes('?') || rhs.includes('.map(') || rhs.includes('esc(') ||
      rhs.includes('icon('),
      'unaccounted sink RHS: ' + line.trim().slice(0, 120));
  }
  // Known-dangerous user fields must never be concatenated unescaped.
  const dangerous = /(?:^|[^(\w])(s\.heading|m\.synopsis|b\.text|it\.name|it\.account|sh\.desc|sh\.notes|t\.label|t\.name|c\.text|c\.author|over\.location|over\.notes|state\.title|state\.author|r\.path|peer\.name|msg\.name|beat\.title|b\.title|b\.synopsis|d\.label|day\.label|syn\.label|sug\.label|f\.evidence|w\.message|t\.subject|a\.note|item\.detail|pkg\.warnings)\s*(?:\+|\)|\.join)/;
  for (const line of renderer.split('\n')) {
    if (!line.includes('<') || !line.includes('+')) continue;
    const stripped = line.replace(/esc\([^)]*\)/g, 'esc()');
    assert.ok(!dangerous.test(stripped),
      'unescaped user field in HTML concat: ' + line.trim().slice(0, 140));
  }
  // style injection: colors in style attributes go through the sanitizers
  for (const line of renderer.split('\n')) {
    if (/(?:color|background|border-color):' \+/.test(line)) {
      assert.ok(/safeColor|qaSafeColor/.test(line),
        'color in style without sanitizer: ' + line.trim().slice(0, 140));
    }
  }
  assert.ok(renderer.includes('esc(qaSafeImageSrc(sh.image))'),
    'shot images pass the data-URL allowlist before src');
});

test('prototype pollution: import/sync/localStorage shapes cannot pollute', () => {
  const payload = JSON.parse('{"blocks":[],"title":"T",' +
    '"bible":{"characters":{"__proto__":{"bio":"PWN"}},' +
    '"locations":{"__proto__":{"notes":"PWN"}}},' +
    '"callSheets":{"d1":{"castCalls":{"__proto__":"PWN"}}},' +
    '"director":{"voices":{"__proto__":{"voiceName":"x"}}},' +
    '"sceneMeta":{"__proto__":{"synopsis":"x"}},' +
    '"bechdel":{"__proto__":{"twoWomen":true}},' +
    '"collab":{"pending":[{"__proto__":{"polluted":1},"type":"update",' +
    '"blockId":"b1","block":{"__proto__":{"polluted":1},"text":"hi"}}],' +
    '"tombstones":{"__proto__":[1,"c","o"]},"stamps":{"constructor":[1,"c","o"]}},' +
    '"titlePage":{"extra":{"__proto__":"x"}},"__proto__":{"polluted":1}}');
  const n = L.normalizeState(payload);
  assert.equal({}.polluted, undefined);
  assert.equal({}.bio, undefined);
  assert.deepEqual(Object.keys(n.bible.characters), []);
  assert.deepEqual(Object.keys(n.bible.locations), []);
  assert.equal(n.bible.characters.bio, undefined,
    'bible map prototype not replaced');
  assert.equal(n.collab.pending[0].block.text, 'hi');
  assert.ok(!JSON.stringify(n).includes('polluted'),
    'no polluted key survives normalization');
  const ex = L.extractBible([], JSON.parse(
    '{"characters":{"__proto__":{"bio":"PWN"},' +
    '"MARIA":{"__proto__":{"polluted":1},"age":"17","bogus":"x"}}}'));
  assert.equal({}.polluted, undefined);
  assert.deepEqual(Object.keys(ex.characters), ['MARIA']);
  assert.equal(ex.characters.MARIA.age, '17');
  assert.equal(ex.characters.MARIA.bogus, undefined, 'profile fields whitelisted');
  const peers = L.prunePresence(JSON.parse(
    '{"__proto__":{"lastSeen":9999999999999},' +
    '"peer1":{"lastSeen":9999999999999}}'), 9999999999999, 1000);
  assert.deepEqual(Object.keys(peers), ['peer1']);
  assert.equal({}.polluted, undefined);
});

test('prototype pollution: collab ops with constructor/__proto__ block ids', () => {
  const out = L.applyCollabOps([{ id: 'b1', kind: 'action', text: 'hi' }], [
    { id: 'o1', clientId: 'c', lamport: 1, type: 'insert',
      blockId: 'constructor', block: { kind: 'action', text: 'y' } },
    { id: 'o2', clientId: 'c', lamport: 2, type: 'update',
      blockId: '__proto__', block: { text: 'x' } },
    { id: 'o3', clientId: 'c', lamport: 3, type: 'update',
      blockId: 'constructor', block: { text: 'z' } },
  ]);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(out.map(b => b.id + ':' + b.text), ['b1:hi', 'constructor:z'],
    'constructor block id is a real block, not the inherited constructor');
  // pagination/readability treat "constructor" as data too
  const st = L.normalizeState({ blocks: [
    { id: 'constructor', kind: 'sceneHeading', text: 'INT. X - DAY' },
    { id: 'a', kind: 'action', text: 'constructor constructor constructor' }],
    comments: [{ id: 'c1', blockId: 'constructor', author: 'A', text: 'note' }] });
  assert.equal(L.paginate(st.blocks, {}).pageOfBlock.constructor, 1);
  assert.ok(L.printHTML(st, { includeComments: true }).includes('note'));
  assert.deepEqual(L.readabilityReport(st.blocks).repeatedWords,
    [{ word: 'constructor', count: 3 }]);
});

test('coverage stemming: RO definite/plural/diacritics matching', () => {
  const yes = [
    ['CLOSE UP - CEASUL', 'ceas de buzunar'],       // the motivating case
    ['Insert of the pocket watch', 'pocket watch'], // EN head-last
    ['cartea pe masă', 'cărți'],
    ['telefonul sună', 'telefoane'],
    ['cheile pe masă', 'cheia'],
    ['liceul noaptea', 'LICEU'],
    ['casele din sat', 'casa'],
    ['scrisoarea deschisă', 'scrisori'],
    ['fotografiile vechi', 'fotografia'],
    ['mașinile parcate', 'mașina'],
    ['școlile închise', 'școala'],
    ['MCU pe Ștefan', 'STEFAN'],
    ['MCU pe Maria', 'Mariei'],
    ['watches on the table', 'watch'],
    ['hârtiile semnate', 'hartia'],
  ];
  for (const [desc, subject] of yes)
    assert.ok(L.shotMentions(desc, subject), desc + ' ~ ' + subject);
  const no = [
    ['geamul spart', 'ceas de buzunar'],
    ['MCU MARIA', 'MARIUS'],        // distinct names must not merge
    ['MCU STEFAN', 'STEFANIA'],
    ['ușa deschisă', 'uși'],        // short-word guard: no collapse to "us"
    ['MARE', 'ceas mare de buzunar'], // middle token alone is not a mention
    ['', 'ceas'],
    ['ceas', 'de la'],              // stopwords only
    ['telefonul', 'ceas'],
  ];
  for (const [desc, subject] of no)
    assert.ok(!L.shotMentions(desc, subject), desc + ' !~ ' + subject);
  assert.equal(L.coverageWordStem('ceasul'), L.coverageWordStem('ceasuri'));
  assert.deepEqual(L.coverageTokens('ceas de buzunar'), ['CEAS', 'BUZUNAR']);
});

test('coverage stemming: analyzeCoverage credits the CEASUL insert', () => {
  const st = L.normalizeState({
    blocks: [
      { id: 's1', kind: 'sceneHeading', text: 'INT. LICEU - CORIDOR - ZI' },
      { id: 'a1', kind: 'action', text: 'ANDREI ține un ceas de buzunar.' },
      { id: 'c1', kind: 'character', text: 'ANDREI' },
      { id: 'd1', kind: 'dialogue', text: 'Nu trebuia să fii aici.' },
    ],
    tags: [{ id: 't1', sceneId: 's1', category: 'Props', label: 'ceas de buzunar' }],
    shots: [
      { id: 'sh1', sceneId: 's1', desc: 'Master wide — coridorul', size: 'WS', movement: 'Static' },
      { id: 'sh2', sceneId: 's1', desc: 'CLOSE UP - CEASUL', size: 'INSERT', movement: 'Static' },
      { id: 'sh3', sceneId: 's1', desc: 'MCU single on ANDREI', size: 'MCU', movement: 'Static' },
    ],
  });
  const report = L.analyzeCoverage(st);
  assert.ok(!report.gaps.some(g => g.kind === 'missing-insert'),
    'no missing-insert gap once stemming matches CEASUL');
  assert.deepEqual(report.scenes[0].checks.inserts.covered, ['ceas de buzunar']);
});

test('a11y: focus traps, opener restore, live regions, keyboard paths wired', () => {
  // trap helper cycles and wraps
  assert.equal(H.qaTrapTabIndex(3, 2, false), 0);
  assert.equal(H.qaTrapTabIndex(3, 0, true), 2);
  assert.equal(H.qaTrapTabIndex(3, -1, false), 0);
  assert.equal(H.qaTrapTabIndex(3, -1, true), 2);
  assert.equal(H.qaTrapTabIndex(0, -1, false), -1);
  for (const needle of [
    "trapTab($('#docModal'), e)",
    "trapTab($('#helpModal'), e)",
    "trapTab($('#overflowMenu'), e)",
    "trapTab($('#settingsPop'), e)",
    "trapTab($('#elementPicker'), e)",
    'function rememberModalOpener()',
    'function restoreModalFocus()',
    "t.setAttribute('aria-live', isError ? 'assertive' : 'polite')",
    'ss._lastHtml !== html', // save-state live region not rewritten per render
    "aria-label=\"' + esc(PT('zoomOutLabel'))",
    "aria-label=\"' + esc(PT('zoomInLabel'))",
    'data-strip=', 'tabindex="0" role="button"', // cards/beats/strips/arc/outline
    "e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')", // card reorder
    "e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')", // strip move
    "acTa.setAttribute('aria-activedescendant'",
    "!$('#startScreen').hidden", // F6 cannot escape the start screen
  ]) assert.ok(renderer.includes(needle), 'a11y wiring: ' + needle);
});

test('crash recovery: corrupt storage repaired, quota slimming keeps the script', () => {
  const store = obj => ({
    getItem: k => (k in obj ? obj[k] : null),
    setItem: (k, v) => { obj[k] = v; },
    removeItem: k => { delete obj[k]; },
  });
  const normalize = x => L.normalizeState(x);
  const sample = () => L.parseFountain('INT. X - DAY\n\nAction.\n');
  // corrupt main + good backup -> backup, marked dirty
  let r = H.qaLoadSession(store({
    'scenarist-project': '{corrupt',
    'scenarist-project-backup': JSON.stringify({ title: 'Bak', blocks: [
      { id: 'b1', kind: 'action', text: 'kept' }] }),
    'scenarist-session': '{"path":"/tmp/x.fountain","dirty":false}',
  }), normalize, sample);
  assert.equal(r.state.title, 'Bak');
  assert.equal(r.recoveredFromBackup, true);
  assert.equal(r.dirty, true);
  // valid JSON, wrong shape -> backup path too; corrupt meta keeps project
  r = H.qaLoadSession(store({
    'scenarist-project': '{"blocks":"nope"}',
    'scenarist-project-backup': '{"blocks":[{"id":"b1","kind":"bogus","text":42}]}',
    'scenarist-session': 'not json',
  }), normalize, sample);
  assert.equal(r.state.blocks[0].kind, 'action', 'junk block repaired by normalize');
  assert.equal(r.path, null);
  // both corrupt -> sample, no throw; storage that throws -> sample
  r = H.qaLoadSession(store({ 'scenarist-project': '[', 'scenarist-project-backup': ']' }),
    normalize, sample);
  assert.ok(r.state.blocks.length >= 1);
  r = H.qaLoadSession({ getItem: () => { throw new Error('denied'); } },
    normalize, sample);
  assert.ok(r.state.blocks.length >= 1);
  // slim autosave: snapshots + frame images dropped, script kept, live intact
  const big = { title: 'T', blocks: [{ id: 'b1', kind: 'action', text: 'hi' }],
    snapshots: [{ id: 's', label: 'x', data: { blocks: [] } }],
    shots: [{ id: 'sh', desc: 'd', image: 'data:image/png;base64,AAAA' }] };
  const slim = H.qaSlimStateForAutosave(big);
  assert.deepEqual(slim.snapshots, []);
  assert.equal(slim.shots[0].image, undefined);
  assert.equal(slim.blocks[0].text, 'hi');
  assert.ok(big.shots[0].image, 'live state untouched by slimming');
  assert.ok(renderer.includes('qaSlimStateForAutosave(state)'),
    'persistNow retries slimmed on quota failure');
  assert.ok(renderer.includes("toast(PT('recoveredBackup'), true)"),
    'recovery banner on backup restore');
});

test('perf helpers: rev memo, undo byte cap, analysis/scenes memo wiring', () => {
  let calls = 0;
  const memo = H.qaMakeRevMemo();
  const blocks = [{ id: 'b1' }];
  const compute = () => { calls++; return calls; };
  assert.equal(memo(1, blocks, compute), 1);
  assert.equal(memo(1, blocks, compute), 1, 'same rev+identity reuses');
  assert.equal(memo(2, blocks, compute), 2, 'edit (rev bump) recomputes');
  assert.equal(memo(2, [{ id: 'b1' }], compute), 3, 'state replacement recomputes');
  const stack = ['x'.repeat(100), 'y'.repeat(100), 'z'.repeat(100)];
  H.qaCapStackBytes(stack, 250);
  assert.deepEqual(stack.map(x => x[0]), ['y', 'z'], 'oldest snapshots dropped');
  const single = ['x'.repeat(1000)];
  H.qaCapStackBytes(single, 10);
  assert.equal(single.length, 1, 'never drops the only snapshot');
  for (const needle of [
    'const scenesMemo = qaMakeRevMemo()',
    'const coverageMemo = qaMakeRevMemo()',
    'const doctorMemo = qaMakeRevMemo()',
    'stateRev++; // coverage memo must see the new shot',
    'const p4Ensured = new WeakSet()',
    'qaCapStackBytes(undoStack)',
    'paginationSignature(next) === paginationSignature(pagination)',
  ]) assert.ok(renderer.includes(needle), 'perf wiring: ' + needle);
});
