'use strict';
/* v1.9.1 project launcher + branded installer. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');
const renderer = fs.readFileSync(path.join(__dirname, '../app/renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '../app/styles.css'), 'utf8');
const installer = fs.readFileSync(path.join(__dirname, '../installer.nsi'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../app/package.json'), 'utf8'));

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

function sampleState(title) {
  const st = L.templateState('short', { title: title || 'Alpha' });
  st.shots = [{ id: 's1', sceneId: st.blocks[1].id, desc: 'WS master',
    size: 'WS', movement: 'Static', lens: '24mm', notes: '', image: IMG }];
  return L.normalizeState(st);
}

test('v1.9: version + splash + launcher shell', () => {
  assert.equal(pkg.version, '2.4.13');
  assert.ok(indexHtml.includes('v2.4.13'));
  assert.ok(indexHtml.includes('id="splash"'));
  assert.ok(indexHtml.includes('id="startScreen"'));
  assert.ok(renderer.includes('openStartScreen();'));
  assert.ok(renderer.includes('splashDone'));
  // in-app chrome untouched: modes stay in the top bar, no pages bar added
  const topbar = indexHtml.slice(indexHtml.indexOf('<header id="topbar">'),
    indexHtml.indexOf('</header>'));
  assert.ok(topbar.includes('id="modes"'), 'modes remain in top bar');
  assert.ok(!indexHtml.includes('pagesBar'), 'no in-app pages bar redesign');
});

test('library: entry stats, thumbnail from shot/board, template badge data', () => {
  const st = sampleState();
  const entry = L.makeLibraryEntry(st, { now: 5000, filePath: '/tmp/alpha.fountain' });
  assert.equal(entry.name, 'Alpha');
  assert.equal(entry.templateId, 'short');
  assert.equal(entry.filePath, '/tmp/alpha.fountain');
  assert.equal(entry.thumbnail, IMG);
  assert.ok(entry.stats.scenes >= 1);
  assert.ok(entry.stats.pages >= 1);
  assert.equal(entry.stats.shots, 1);
  assert.ok(entry.stats.coverage === null ||
    (entry.stats.coverage >= 0 && entry.stats.coverage <= 100));
  // board reference image wins over shot image
  const st2 = sampleState('Beta');
  st2.boards.boards[0].cards = [{ id: 'c1', code: 'C1', x: 0, y: 0,
    description: 'ref', size: 'CU', movement: 'Static', lens: '',
    image: 'data:image/jpeg;base64,/9j/4AAQ' }];
  const clean2 = L.normalizeState(st2);
  assert.equal(L.libraryThumbnail(clean2), 'data:image/jpeg;base64,/9j/4AAQ');
  // no image anywhere -> empty thumbnail (generated title card in UI)
  const st3 = sampleState('Gamma');
  st3.shots = [];
  assert.equal(L.libraryThumbnail(L.normalizeState(st3)), '');
});

test('library: CRUD upsert/duplicate/rename/remove', () => {
  const a = L.makeLibraryEntry(sampleState('Alpha'), { id: 'a', now: 1000 });
  const b = L.makeLibraryEntry(sampleState('Beta'), { id: 'b', now: 2000 });
  let list = L.libraryUpsert([], a);
  list = L.libraryUpsert(list, b);
  assert.equal(list.length, 2);
  // upsert same id replaces, keeps createdAt
  const a2 = L.makeLibraryEntry(sampleState('Alpha 2'), { id: 'a', now: 3000 });
  list = L.libraryUpsert(list, a2);
  assert.equal(list.length, 2);
  assert.equal(list.find(e => e.id === 'a').name, 'Alpha 2');
  assert.equal(list.find(e => e.id === 'a').createdAt, 1000);
  // duplicate: new id, copy suffix, no file path, state title follows
  list = L.libraryDuplicate(list, 'a', { now: 4000, newId: 'a-copy', suffix: ' copy' });
  const copy = list.find(e => e.id === 'a-copy');
  assert.ok(copy);
  assert.equal(copy.name, 'Alpha 2 copy');
  assert.equal(copy.filePath, '');
  assert.equal(copy.state.title, 'Alpha 2 copy');
  assert.equal(copy.pinned, false);
  // duplicate of file-only entry keeps path (still openable)
  const fileOnly = L.normalizeLibraryEntry({ id: 'f', name: 'File Only',
    filePath: '/tmp/x.fountain', modifiedAt: 10 });
  const dupFile = L.libraryDuplicate([fileOnly], 'f', { newId: 'f2' })
    .find(e => e.id === 'f2');
  assert.equal(dupFile.filePath, '/tmp/x.fountain');
  assert.equal(dupFile.state, null);
  // rename updates entry + stored state title; blank rename is a no-op
  list = L.libraryRename(list, 'b', 'Beta Renamed');
  assert.equal(list.find(e => e.id === 'b').name, 'Beta Renamed');
  assert.equal(list.find(e => e.id === 'b').state.title, 'Beta Renamed');
  assert.equal(L.libraryRename(list, 'b', '   ')
    .find(e => e.id === 'b').name, 'Beta Renamed');
  // remove
  list = L.libraryRemove(list, 'b');
  assert.ok(!list.some(e => e.id === 'b'));
  assert.equal(L.libraryDuplicate(list, 'missing').length, list.length);
});

test('library: search + sort (pinned first, recent/name)', () => {
  const mk = (id, name, at, extra) => L.normalizeLibraryEntry(
    Object.assign({ id, name, modifiedAt: at, createdAt: at,
      templateId: 'feature', filePath: '/tmp/' + id + '.fountain' }, extra || {}));
  const list = [mk('1', 'Zebra', 300), mk('2', 'apple', 100),
    mk('3', 'Mango', 200), mk('4', 'Example', 50, { pinned: true, example: true })];
  assert.deepEqual(L.librarySort(list, 'recent').map(e => e.id),
    ['4', '1', '3', '2']);
  assert.deepEqual(L.librarySort(list, 'name').map(e => e.id),
    ['4', '2', '3', '1']);
  assert.deepEqual(L.librarySearch(list, 'zeb').map(e => e.id), ['1']);
  assert.deepEqual(L.librarySearch(list, 'FEATURE').length, 4);
  assert.deepEqual(L.librarySearch(list, '/tmp/2').map(e => e.id), ['2']);
  assert.deepEqual(L.libraryFilterSort(list, { query: 'a', sort: 'name' })
    .map(e => e.id), ['4', '2', '3', '1']);
  assert.equal(L.librarySearch(list, 'nope-nope').length, 0);
  assert.equal(L.librarySearch(list, '').length, 4);
});

test('library: corrupt data repairs, never throws', () => {
  assert.deepEqual(L.normalizeLibrary(null), []);
  assert.deepEqual(L.normalizeLibrary('garbage'), []);
  assert.deepEqual(L.normalizeLibrary({ projects: 'x' }), []);
  const repaired = L.normalizeLibrary([
    null, 42, 'x', [], {},
    { id: 'ok', name: 'OK', modifiedAt: 'not-a-date', stats: { scenes: -5 },
      thumbnail: 'javascript:alert(1)', state: { blocks: 'nope' } },
    { id: 'ok', name: 'Dupe id dropped' },
    { name: '<script>alert(1)</script>', filePath: '/tmp/<b>.fountain',
      modifiedAt: 99999999999999999 },
  ]);
  assert.ok(repaired.length >= 2);
  const ok = repaired.find(e => e.id === 'ok');
  assert.equal(ok.thumbnail, '', 'unsafe thumbnail dropped');
  assert.ok(ok.state && Array.isArray(ok.state.blocks), 'state normalized');
  assert.equal(repaired.filter(e => e.id === 'ok').length, 1, 'ids deduped');
  for (const e of repaired) {
    assert.ok(e.id && e.name);
    assert.ok(Number.isFinite(e.modifiedAt));
    assert.ok(e.stats && e.stats.scenes >= 0);
  }
  // oversized thumbnail dropped
  const big = L.normalizeLibraryEntry({ id: 'big', name: 'Big',
    thumbnail: 'data:image/png;base64,' + 'A'.repeat(700000) });
  assert.equal(big.thumbnail, '');
});

test('launcher UI wiring: grid/list, actions, dirty-safe, example pinned', () => {
  for (const needle of ['launcherNew', 'launcherOpen', 'launcherImport',
      'launcherSearchInput', 'launcherSort', 'launcherViewBtn',
      'data-newtpl', 'projCard', 'preserveCurrentToLibrary', 'openLibraryProject',
      'launcherCardAction', 'exampleLibraryCard', 'scenarist-library',
      'scenarist-current-library-id', "act === 'duplicate'", "act === 'rename'",
      "act === 'delete'", "act === 'info'", 'dblclick'])
    assert.ok(renderer.includes(needle), needle);
  for (const cls of ['.launcher{', '.projGrid{', '.projCard{', '.projPoster{',
      '.projList .projCard', '#splash{', '.launcherEmpty'])
    assert.ok(styles.includes(cls), cls);
  assert.ok(styles.includes('#startScreen{position:fixed'));
});

test('launcher strings: EN+RO parity for new keys', () => {
  const start = renderer.indexOf('const POLISH_STRINGS');
  const chunk = renderer.slice(start, renderer.indexOf('/* QA-PURE', start) > 0
    ? renderer.indexOf('/* QA-PURE', start) : start + 200000);
  for (const key of ['launcherSubtitle', 'launcherNew', 'launcherSearch',
      'launcherSortRecent', 'launcherGrid', 'launcherList', 'launcherDuplicate',
      'launcherRename', 'launcherDelete', 'launcherInfo', 'launcherEmpty',
      'launcherDeleteConfirm', 'splashTagline']) {
    const hits = chunk.split(key + ':').length - 1;
    assert.ok(hits >= 2, key + ' present EN+RO (' + hits + ')');
  }
});

test('installer: branded NSIS welcome/finish, icons, shortcuts, launch', () => {
  assert.ok(installer.includes('!error') && !installer.includes('!define VERSION "'), 'installer version injected, no stale default');
  assert.ok(/MUI2|MUI_PAGE_WELCOME|Page custom/.test(installer),
    'welcome page present');
  assert.ok(/MUI_PAGE_FINISH|Launch Scenarist|Run.*Scenarist\.exe/.test(installer),
    'finish launch option present');
  assert.ok(installer.includes('scenarist.ico'), 'logo icon wired');
  assert.ok(installer.includes('CreateShortcut "$DESKTOP\\Scenarist.lnk"'));
  assert.ok(installer.includes('CreateShortcut "$SMPROGRAMS\\Scenarist\\Scenarist.lnk"'));
  assert.ok(installer.includes('WriteUninstaller'));
  assert.ok(installer.includes('DisplayIcon'));
  assert.ok(/\.bmp/.test(installer), 'branding bitmaps referenced');
  const assetsDir = path.join(__dirname, '../installer-assets');
  assert.ok(fs.existsSync(assetsDir), 'installer-assets dir exists');
  const bmps = fs.readdirSync(assetsDir).filter(f => f.endsWith('.bmp'));
  assert.ok(bmps.length >= 2, 'welcome + header bitmaps: ' + bmps.join(','));
  for (const bmp of bmps) {
    const buf = fs.readFileSync(path.join(assetsDir, bmp));
    assert.equal(buf.slice(0, 2).toString(), 'BM', bmp + ' is a BMP');
    assert.ok(buf.length > 1000, bmp + ' non-trivial');
  }
});
