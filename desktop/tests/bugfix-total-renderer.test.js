'use strict';
/* Total renderer bugfix regression tests: pure helpers unit-tested via
   vm extraction, DOM wiring checked at source level (renderer.js is a
   browser script; no jsdom in this repo). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const r = fs.readFileSync(path.join(__dirname, '..', 'app', 'renderer.js'), 'utf8');
function extract(a, b) {
  const i = r.indexOf(a), j = r.indexOf(b, i);
  assert.ok(i >= 0 && j > i, 'markers: ' + a);
  return r.slice(i, j);
}
function slice(a, b) { return extract(a, b); }
const pure = extract('/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pure + `;({ qaPlanPaste, qaJoinPasteText,
  qaNormalizeDual, qaDecodeTextBytes, qaLamportSeed, qaParseStoredProject,
  qaLoadSession, qaWriteSession, qaStripMachineState, qaSyncPayload })`,
  { TextDecoder, console });

test('paste caret lands at junction, not 0 / past tail', () => {
  let p = H.qaPlanPaste([{ kind: 'action', text: 'one' },
    { kind: 'action', text: 'two' }], 'action', '', '');
  assert.equal(p.focusCaret, 3); // end of last pasted block
  p = H.qaPlanPaste([{ kind: 'action', text: 'mid' }], 'action', 'Hello ', ' tail');
  assert.equal(p.firstText, 'Hello mid tail');
  assert.equal(p.focusCaret, 'Hello mid'.length);
  p = H.qaPlanPaste([{ kind: 'sceneHeading', text: 'INT. A - DAY' }],
    'action', 'Before', 'After');
  assert.equal(p.insert[p.focusInsert].text, 'After');
  assert.equal(p.focusCaret, 0); // junction = start of split-off tail
  assert.equal(H.qaJoinPasteText('well-', 'known'), 'well-known');
  assert.equal(H.qaJoinPasteText('Hello', 'world'), 'Hello world');
});

test('qaNormalizeDual clears invalid pairs, keeps valid pair', () => {
  const B = (kind, dual) => ({ kind, text: 'x', ...(dual ? { dual } : {}) });
  const valid = [B('character', 'left'), B('dialogue', 'left'),
    B('character', 'right'), B('dialogue', 'right')];
  assert.equal(H.qaNormalizeDual(valid), false);
  const orphan = [B('action', 'left'), B('character', 'left'),
    B('dialogue', 'left')];
  assert.equal(H.qaNormalizeDual(orphan), true);
  assert.ok(orphan.every(b => !b.dual));
  const rightOnly = [B('character', 'right'), B('dialogue', 'right')];
  H.qaNormalizeDual(rightOnly);
  assert.ok(rightOnly.every(b => !b.dual));
  const memberFix = [B('character', 'left'), B('dialogue'),
    B('character', 'right'), B('parenthetical', 'left')];
  H.qaNormalizeDual(memberFix);
  assert.equal(memberFix[1].dual, 'left');
  assert.equal(memberFix[3].dual, 'right');
});

test('qaDecodeTextBytes handles UTF-16LE/BE and UTF-8 BOM', () => {
  const le = new Uint8Array([0xff, 0xfe, 0x49, 0x00, 0x4e, 0x00, 0x54, 0x00]);
  assert.equal(H.qaDecodeTextBytes(le), 'INT');
  const be = new Uint8Array([0xfe, 0xff, 0x00, 0x49, 0x00, 0x4e, 0x00, 0x54]);
  assert.equal(H.qaDecodeTextBytes(be), 'INT');
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x49, 0x4e, 0x54]);
  assert.equal(H.qaDecodeTextBytes(bom), 'INT');
});

test('qaLamportSeed finds max stamp in collab meta', () => {
  assert.equal(H.qaLamportSeed({ stamps: { a: [7, 'c1'] },
    tombstones: { b: 12 }, pending: [{ lamport: 3 }] }), 12);
  assert.equal(H.qaLamportSeed(null), 0);
  assert.equal(H.qaLamportSeed({ x: 1e13 }), 0); // poison guard
});

test('shared/sync payload strips machine state incl. language/snippets', () => {
  const st = { title: 'T', projectId: 'p_1234567890abcdef',
    blocks: [{ id: '1', kind: 'action', text: 'x' }],
    sync: { folder: '/secret' }, collab: { name: 'A' },
    writer: { customSnippets: [{ name: 's' }] },
    settings: { language: 'ro', updateFeedUrl: 'https://x', pageSize: 'A4' } };
  const shared = H.qaSyncPayload(st);
  assert.equal(shared.sync, undefined);
  assert.equal(shared.collab, undefined);
  assert.equal(shared.writer, undefined);
  assert.equal(shared.settings.language, undefined);
  assert.equal(shared.settings.updateFeedUrl, undefined);
  assert.equal(shared.settings.pageSize, 'A4');
  assert.equal(shared.projectId, 'p_1234567890abcdef');
});

test('session envelope binds path/dirty/libraryId; backup rotation valid only', () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const norm = s => s;
  const env = JSON.stringify({ __scenaristSession: 1, gen: 5,
    path: '/new.fountain', dirty: true, libraryId: 'lib2',
    state: { title: 'New', blocks: [{ id: '1', kind: 'action', text: 'x' }] } });
  store.set('scenarist-project', env);
  store.set('scenarist-session', JSON.stringify(
    { path: '/old.fountain', dirty: false, gen: 4, libraryId: 'lib1' }));
  const s = H.qaLoadSession(storage, norm, () => ({ blocks: [] }));
  assert.equal(s.path, '/new.fountain');
  assert.equal(s.dirty, true);
  assert.equal(s.libraryId, 'lib2');
  // corrupt prev must not rotate into backup
  store.set('scenarist-project-backup', env);
  store.set('scenarist-project', '{corrupt');
  const good = JSON.stringify({ title: 'G', blocks: [] });
  H.qaWriteSession(storage, good, '{}');
  assert.equal(store.get('scenarist-project-backup'), env);
  // valid prev rotates
  H.qaWriteSession(storage, JSON.stringify({ title: 'H', blocks: [] }), '{}');
  assert.equal(store.get('scenarist-project-backup'), good);
});

test('editor guards: newline, ß caret, Tab/Backspace modifiers, double-space', () => {
  const seg = slice('function syncSegment(b, ta)', 'function fullCaret');
  assert.ok(seg.includes('[\\r\\n]'), 'segment newline stripped');
  const input = slice('function onInput(b, ta)', 'let lastEmptySpace');
  assert.ok(input.includes('toUpperCase().length'), 'caps caret mapped');
  const key = slice('function onKey(e, b, ta)', '/* autocomplete */');
  assert.ok(key.includes("e.key === 'Tab' && !mod && !e.altKey"));
  assert.ok(key.includes("e.key === 'Backspace' && !mod && !e.altKey"));
  assert.ok(key.includes("e.key === 'Delete' && !mod && !e.altKey"));
  assert.ok(key.includes('delete b.sub'), 'Tab clears sub');
  assert.ok(!key.includes('swallow first Space'), 'first space not eaten');
  assert.ok(key.includes('acItems[0]'), 'SmartType Enter accepts first');
  assert.ok(key.includes('qaNormalizeDual(state.blocks)'));
});

test('undo typing after structural; find by blockId; Elements one undo', () => {
  const push = slice('function pushUndo(force)', 'function doUndo()');
  assert.ok(push.includes('typingSnapshotAt = force ? 0 : now'));
  assert.ok(r.includes('state.blocks.find(x => x.id === findCursor.blockId)'));
  const el = slice('function setElementKind(kind)', 'function chooseElement');
  assert.ok(el.includes('dualNeedSecond'), 'dual validated before mutation');
  assert.ok(el.indexOf('dualNeedSecond') < el.indexOf('pushUndo(true)'));
  assert.ok(el.includes('skipUndo: true'), 'Elements dual = one undo');
  assert.ok(el.includes('elementsMenuCaret'), 'caret preserved');
  assert.equal((el.match(/pushUndo\(true\)/g) || []).length, 1);
});

test('undo coverage: callsheets/schedule/voices/thresholds+clamp', () => {
  assert.ok(r.includes("pushUndo(true); // before harvest folds typed values"));
  assert.ok(r.includes('d.label !== inp.value') && r.includes('d.date !== inp.value'));
  assert.ok(r.includes('pushUndo(false); // coalesced: slider drags'));
  assert.ok(r.includes('RANGES = { expositionRatio'));
  const cs = slice('function harvestCallSheetForm()', 'function renderCallSheets');
  assert.ok(cs.includes('derived.location'), 'callsheet location not frozen');
  assert.ok(cs.includes('derivedCall'), 'cast call not frozen');
});

test('package/board/beat/bechdel/shot/tableread/coverage/png', () => {
  assert.ok(r.includes('function harvestPackageForm()'));
  assert.ok(r.includes('harvestPackageForm(); // unsaved typed fields'));
  assert.ok(r.includes('dismissedSceneCards'), 'board card stays deleted');
  assert.ok(r.includes('copy.sceneId = card.sceneId'), 'duplicate keeps scene');
  assert.ok(r.includes('4096 / Math.max(img.naturalHeight'), 'PNG height cap');
  assert.ok(r.includes('saveFields(); // unlink reopens'));
  assert.ok(!r.includes('twoWomen: row.twoWomen'), 'bechdel not frozen');
  assert.ok(r.includes('boardSyncLinked(); // linked board card'));
  assert.ok(r.includes('generation++'), 'tableread generation');
  assert.ok(r.includes('gen !== tablePlayer.generation'));
  const cov = slice('function renderCoverage()', '/* ---- Script Doctor');
  assert.ok(cov.includes("visibleGaps.filter(g => g.severity === 'high')"));
  assert.ok(cov.includes('const candidates = visibleGaps'));
  assert.ok(!cov.includes('coverageReportNow();\n      const next'),
    'accept-all single report');
  assert.ok(cov.includes('candidates.length > CAP'), 'cap message');
});

test('library/open/collab/import/pdf/export/language', () => {
  const open = slice('async function openFrom(result)', 'async function openProject()');
  assert.ok(open.includes('preserveBeforeReplace()'));
  assert.ok(open.includes('empty project (corrupt file?)'));
  assert.ok(open.includes('finishProjectSwitch()'), 'closes launcher, persistNow');
  assert.ok(open.includes('const realPath'), 'fake drop path rejected');
  assert.ok(r.includes('openInFlight'), 'open reentrancy guard');
  assert.ok(r.includes('gen !== openGeneration'), 'open serialization');
  assert.ok(r.includes('scenarist-library-corrupt'), 'quarantine');
  assert.ok(r.includes('scenarist-library-tombstone'), 'tombstone persists');
  assert.ok(r.includes('Open the project first, then duplicate it'));
  assert.ok(r.includes('was evicted from the library'), 'eviction warn');
  assert.ok(r.includes('preserveCurrentToLibrary(true); } catch (e) {}'),
    'save updates library');
  assert.ok(r.includes('state !== saveState'), 'save-as race identity');
  assert.ok(r.includes('New edits during save'), 'saveAndClose stale');
  const collab = slice('async function collabJoinStart(code)', 'async function collabLeave');
  assert.ok(collab.includes('preserveBeforeReplace()'));
  assert.ok(collab.includes('offlineQueue.length'), 'rejoin dirty prompt');
  assert.ok(r.includes('queueOfflineOps'), 'offline queue');
  assert.ok(r.includes('if (delivered) collab.prevBlocks'),
    'no prevBlocks advance on drop');
  assert.ok(r.includes('(old.sub || null) !== (b.sub || null)'), 'sub diff');
  assert.ok(r.includes('qaLamportSeed(state.collab)'), 'lamport seed');
  assert.ok(r.includes("headerText: '', pageNumStyle: 'none'"),
    'PDF no duplicate header/numbers');
  assert.ok(r.includes('qaSyncPayload(src || state)'), 'shared bundle stripped');
  assert.ok(r.includes('syncPayloadJSON()'), 'sync package stripped');
  assert.ok(r.includes('Autosave slimmed for space'), 'quota warning explicit');
  assert.ok(r.includes('qaDecodeTextBytes(buf)'), 'drop UTF16 decode');
  assert.ok(r.includes('64 * 1024 * 1024'), 'drop size cap');
  assert.ok(r.includes('Only the first file opens'), 'multi drop warned');
  const langFn = slice('function setLanguage(l)', '/* ---- templates ---- */');
  assert.ok(!langFn.includes('markDirty(); applyLanguage()'),
    'language not dirty');
  assert.ok(r.includes('function applyMachineLanguageToState()'));
  const exp = slice('function exportStateClone(includeTitle, opts)',
    'function openExportModal()');
  assert.ok(!exp.includes('if (includeTitle) return state'),
    'export always clones');
  assert.ok(r.includes('opts.revision'), 'revision on clone only');
});

test('update modal/focus/Ctrl+Y/accent/perf/modal guards', () => {
  const upd = slice('function openUpdateModal(res)', '/* ---- P4 init ---- */');
  assert.ok(!upd.includes('markDirty(); };'), 'update prefs not dirty');
  assert.ok(upd.includes('https:'), 'feed https validation');
  assert.ok(upd.includes('modalGen !== updateModalGeneration'));
  assert.ok(r.includes('scenarist-update-dismissed'), 'dismiss recorded');
  assert.ok(r.includes('modalFocusStack'), 'focus stack');
  assert.ok(r.includes("e.key.toLowerCase() === 'y'") &&
    r.includes('inField'), 'Ctrl+Y field guard');
  assert.ok(r.includes('accentContrast(text, bg) < 4.5'), 'accent contrast');
  assert.ok(r.includes('function shotNumberMap()'));
  assert.ok(r.includes('function fillShotLinkOptions(sel)'), 'lazy options');
  assert.ok(r.includes("stage !== 'write'"), 'no coverage in Write workflow');
  assert.ok(r.includes('requestAnimationFrame(applyMove)'), 'board drag rAF');
  const start = slice('function openStartScreen()', 'function closeStartScreen');
  assert.ok(start.includes('closeDocModal()'), 'launcher closes modal layers');
});
