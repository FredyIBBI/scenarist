'use strict';
/* QA regression tests for renderer.js pure helpers + i18n catalogs.
   renderer.js is a browser script, so the pure section and the string
   catalog are extracted and evaluated; the rest is source-level checks. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const renderer = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');

function extract(startMarker, endMarker) {
  const a = renderer.indexOf(startMarker);
  const b = renderer.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, 'markers present: ' + startMarker);
  return renderer.slice(a, b);
}
const pureCode = extract('/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pureCode + `;({ qaSafeColor, qaSafeImageSrc, qaStableStringify,
  qaSyncHashInput, qaJoinPasteText, qaPlanPaste, qaCueSuggestions, qaCapStack,
  qaLoadSession, qaWriteSession })`);
const polishCode = extract('const POLISH_STRINGS = {', '\nfunction polishLang()');
const POLISH = vm.runInNewContext('(' + polishCode.replace('const POLISH_STRINGS =', '').trim().replace(/;$/, '') + ')');

test('safeColor / safeImageSrc reject injection', () => {
  assert.equal(H.qaSafeColor('#f07818'), '#f07818');
  assert.equal(H.qaSafeColor('red'), 'red');
  assert.equal(H.qaSafeColor('red; background:url(x)'), '#f07818');
  assert.equal(H.qaSafeColor('"><script>'), '#f07818');
  assert.equal(H.qaSafeColor(null, '#000000'), '#000000');
  assert.ok(H.qaSafeImageSrc('data:image/png;base64,iVBORw0KGgo='));
  assert.equal(H.qaSafeImageSrc('data:text/html;base64,PHNjcmlwdD4='), '');
  assert.equal(H.qaSafeImageSrc('x" onerror="alert(1)'), '');
});

test('sync hash input ignores sync/collab volatile state, key order stable', () => {
  const a = { title: 'T', blocks: [{ id: '1', kind: 'action', text: 'hi' }],
    sync: { folder: '/a', lastHash: 'x', lastSyncAt: '2026-01-01' }, collab: { name: 'A' } };
  const b = { collab: { name: 'B' }, sync: { folder: '/b', lastHash: 'y', lastSyncAt: '2027-01-01' },
    blocks: [{ text: 'hi', kind: 'action', id: '1' }], title: 'T' };
  assert.equal(H.qaSyncHashInput(a), H.qaSyncHashInput(b));
  assert.equal(L.hashString(H.qaSyncHashInput(a)), L.hashString(H.qaSyncHashInput(b)));
  const c = JSON.parse(JSON.stringify(a)); c.blocks[0].text = 'changed';
  assert.notEqual(H.qaSyncHashInput(a), H.qaSyncHashInput(c));
});

test('paste plan: slugline kind respected, spaces joined, no empty tail', () => {
  const slug = [{ kind: 'sceneHeading', text: 'INT. HOUSE - DAY' }, { kind: 'action', text: 'Dark.' }];
  let plan = H.qaPlanPaste(slug, 'action', '', '');
  assert.equal(plan.firstKind, 'sceneHeading');
  assert.equal(plan.insert.length, 1);
  assert.equal(plan.insert[0].kind, 'action'); // no always-empty tail block
  plan = H.qaPlanPaste([{ kind: 'action', text: 'world.' }], 'action', 'Hello', '');
  assert.equal(plan.firstText, 'Hello world.');
  assert.equal(plan.insert.length, 0);
  plan = H.qaPlanPaste([{ kind: 'action', text: 'world' }], 'action', 'Hello ', 'again.');
  assert.equal(plan.firstText, 'Hello world again.');
  plan = H.qaPlanPaste(slug, 'dialogue', 'Wait', 'more.');
  assert.equal(plan.firstText, 'Wait'); // current block kept, slugline inserted whole
  assert.deepEqual(plan.insert.map(x => x.kind), ['sceneHeading', 'action', 'dialogue']);
  assert.equal(plan.insert[2].text, 'more.');
  assert.equal(H.qaJoinPasteText('Hello', ', she said'), 'Hello, she said');
  assert.equal(H.qaJoinPasteText('Hello (', 'whispering)'), 'Hello (whispering)');
});

test('cue suggestions: partial extension, no bogus extension for partial name', () => {
  const names = ['ANDREI', 'STEFAN', "ANDREI (CONT'D)"];
  assert.deepEqual(H.qaCueSuggestions('ANDREI (V', names), ['ANDREI (V.O.)']);
  assert.ok(H.qaCueSuggestions('ANDREI', names).includes('ANDREI (V.O.)'));
  assert.ok(!H.qaCueSuggestions('AND', names).some(x => x.startsWith('AND (')));
  assert.ok(H.qaCueSuggestions('AND', names).includes('ANDREI'));
  assert.deepEqual(H.qaCueSuggestions('ANDREI (V.O.)', names), []);
});

test('redo/undo stack cap', () => {
  const st = Array.from({ length: 150 }, (_, i) => i);
  H.qaCapStack(st, 100);
  assert.equal(st.length, 100);
  assert.equal(st[0], 50);
});

function fakeStorage(map) {
  return {
    getItem: k => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: k => { delete map[k]; },
  };
}
const normalize = x => ({ blocks: x.blocks, title: x.title || '' });
const sample = () => ({ blocks: [{ kind: 'action', text: 'sample' }], title: 'SAMPLE' });

test('loadSession: corrupt main falls back to backup, corrupt meta keeps project', () => {
  const good = JSON.stringify({ title: 'Good', blocks: [{ kind: 'action', text: 'x' }] });
  const backup = JSON.stringify({ title: 'Backup', blocks: [{ kind: 'action', text: 'y' }] });
  let r = H.qaLoadSession(fakeStorage({
    'scenarist-project': '{corrupt', 'scenarist-project-backup': backup,
    'scenarist-session': '{"path":"/tmp/a.fountain","dirty":false}',
  }), normalize, sample);
  assert.equal(r.state.title, 'Backup');
  assert.equal(r.recoveredFromBackup, true);
  assert.equal(r.dirty, true);
  r = H.qaLoadSession(fakeStorage({
    'scenarist-project': good, 'scenarist-session': '{corrupt meta',
  }), normalize, sample);
  assert.equal(r.state.title, 'Good'); // meta corruption does not nuke project
  assert.equal(r.path, null);
  r = H.qaLoadSession(fakeStorage({
    'scenarist-project': '{"not":"a project"}', 'scenarist-project-backup': backup,
  }), normalize, sample);
  assert.equal(r.state.title, 'Backup'); // invalid shape treated as corrupt
  r = H.qaLoadSession(fakeStorage({
    'scenarist-project': '{bad', 'scenarist-project-backup': '{also bad',
  }), normalize, sample);
  assert.equal(r.state.title, 'SAMPLE');
});

test('writeSession: project written before backup, quota prunes backup', () => {
  // capacity fits project+session but not project+backup+session
  const map = { 'scenarist-project': 'OLD-PROJECT-CONTENT',
    'scenarist-project-backup': 'OLDER-BACKUP-CONTENT' };
  const storage = {
    getItem: k => (k in map ? map[k] : null),
    removeItem: k => { delete map[k]; },
    setItem: (k, v) => {
      const next = { ...map, [k]: String(v) };
      const total = Object.values(next).reduce((a, x) => a + x.length, 0);
      if (total > 44) throw new Error('QuotaExceededError');
      map[k] = String(v);
    },
  };
  const r = H.qaWriteSession(storage, 'NEW-PROJECT-CONTENT-123456', '{"dirty":true}');
  assert.equal(r.ok, true);
  assert.equal(map['scenarist-project'], 'NEW-PROJECT-CONTENT-123456');
  assert.equal(r.prunedBackup, true);
  // totally full: project cannot fit even after pruning -> ok:false, no throw
  const full = { getItem: () => 'x'.repeat(10), removeItem: () => {},
    setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(H.qaWriteSession(full, 'p', 's').ok, false);
});

test('POLISH_STRINGS EN/RO parity, no empty strings', () => {
  assert.deepEqual(Object.keys(POLISH.en).sort(), Object.keys(POLISH.ro).sort());
  for (const lang of ['en', 'ro'])
    for (const [k, v] of Object.entries(POLISH[lang]))
      assert.ok(typeof v === 'string' && v.trim(), lang + '.' + k);
});

test('every static data-i18n key exists in EN and RO catalogs', () => {
  const keys = [...indexHtml.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)].map(m => m[1]);
  assert.ok(keys.length > 40, 'static shell is keyed: ' + keys.length);
  for (const k of new Set(keys)) {
    const inPolish = POLISH.en[k] != null && POLISH.ro[k] != null;
    const inLogic = L.I18N.en[k] != null && L.I18N.ro[k] != null;
    assert.ok(inPolish || inLogic, 'missing i18n key: ' + k);
  }
});

test('no substring i18n mutation remains', () => {
  assert.ok(!renderer.includes('EXTRA_RO'));
  assert.ok(!/split\(en\)\.join\(ro\)/.test(renderer));
  assert.ok(renderer.includes("all('[data-i18n]')"));
});

test('Enter snapshots undo before truncating the split tail', () => {
  const onKey = renderer.slice(renderer.indexOf('function onKey('),
    renderer.indexOf('/* autocomplete */'));
  const push = onKey.indexOf('pushUndo(true); // snapshot BEFORE truncating');
  const trunc = onKey.indexOf('b.text = before;');
  assert.ok(push >= 0 && trunc > push);
  assert.ok(onKey.includes('insertAfter(b, L.ON_ENTER[b.kind]'));
});

test('focus/persistence wiring present', () => {
  for (const needle of ['welcomeShortcuts', 'aria-activedescendant', 'cycleRegions',
    "addEventListener('beforeunload'", 'persistNow', 'closePopovers(true)',
    'closeFind(true)', 'hideElementPicker(true)', 'aria-pressed',
    'anchor-readability', 'anchor-bechdel', 'anchor-reports',
    "PT('newSceneLabel')", 'qaSyncHashInput(state)', "type: 'move'".replace('type: ', ''),
    "'move',", 'syncDocState(); // remote edits']) {
    assert.ok(renderer.includes(needle), 'missing: ' + needle);
  }
  // exactly one Esc row in help
  assert.equal((indexHtml.match(/<td>Esc<\/td>/g) || []).length, 1);
  assert.ok(indexHtml.includes('F6 / Ctrl+Tab'));
  assert.ok(indexHtml.includes('+ New scene'));
});
