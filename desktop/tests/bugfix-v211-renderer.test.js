'use strict';
/* v2.1.1 bugfix batch B: sync safety, atomic writes, library-save
   propagation, collab/update trust boundaries, undo/sceneMeta guards.
   Renderer/main are browser/Electron scripts, so pure helpers are
   extracted and evaluated; the rest is source-level assertions. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');

function slice(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers present: ' + start);
  return src.slice(a, b);
}
const pureCode = slice(renderer, '/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pureCode + ';({ qaWriteSession })');

test('qaWriteSession: meta failure -> ok:false/metaFailed, backup kept', () => {
  const map = { 'scenarist-project': 'OLD', 'scenarist-project-backup': 'BACKUP' };
  const storage = {
    getItem: k => (k in map ? map[k] : null),
    removeItem: k => { delete map[k]; },
    setItem: (k, v) => {
      if (k === 'scenarist-session') throw new Error('QuotaExceededError');
      map[k] = String(v);
    },
  };
  const r = H.qaWriteSession(storage, 'NEW-PROJECT', '{"dirty":true}');
  assert.equal(r.ok, false);
  assert.equal(r.metaFailed, true);
  assert.equal(map['scenarist-project'], 'NEW-PROJECT', 'project still written');
  assert.ok('scenarist-project-backup' in map, 'backup not pruned for meta');
  // Caller surfaces it and does not slim-retry over the full project.
  const persist = slice(renderer, 'function persistNow()', 'function persist()');
  assert.ok(persist.includes('!r.ok && !r.metaFailed'), 'no slim retry on meta failure');
  assert.ok(persist.includes("PT('autosaveFailed')"), 'failure surfaced in saved note');
});

test('sync: remote validated, rev guard, deleted sides, stable filename', () => {
  const sync = slice(renderer, '/* ---- sync folder ---- */', 'function scheduleSync()');
  // Stable name from project id, title fallback, legacy migration.
  assert.ok(sync.includes('currentLibraryId'), 'project id source');
  assert.ok(sync.includes("'scenarist-' + safeId + '.scenarist.json'"), 'id filename');
  assert.ok(sync.includes('syncLegacyFileName'), 'title fallback/legacy');
  assert.ok(sync.includes('migrating'), 'legacy file migrated, not orphaned');
  // Validation before pull: parsed blocks array checked before decision use.
  assert.ok(sync.includes('!Array.isArray(remoteParsed.blocks)'), 'blocks validated');
  assert.ok(sync.indexOf('!Array.isArray(remoteParsed.blocks)') <
    sync.indexOf("decision === 'pull'"), 'validation precedes pull');
  assert.ok(!sync.includes('JSON.parse(remote.content)') ||
    sync.indexOf('remoteParsed = JSON.parse') >= 0, 'single validated parse');
  // Changed-during-awaits abort (edit rev + project identity).
  assert.ok(sync.includes('state !== stateAtStart || stateRev !== revAtStart'));
  assert.ok((sync.match(/changedDuringSync\(\)/g) || []).length >= 5,
    'rev checked after awaits / before pull / before push');
  // Deleted sides are explicit no-ops with toast, never resurrect.
  assert.ok(sync.includes("decision === 'deleted-remote'"));
  assert.ok(sync.includes("decision === 'deleted-local'"));
  assert.ok(sync.includes('not recreating it automatically'));
  // Stat/read errors are not guessed as missing.
  assert.ok(sync.includes('.catch(() => null)'), 'stat error sentinel');
  assert.ok(!sync.includes("catch(() => ({ exists: false }))"), 'no fake missing');
  // Pull does not adopt the remote update feed.
  assert.ok(sync.includes('keepFeed'), 'local update feed preserved on pull');
});

test('main: atomic writes everywhere, writeJSON surfaces errors', () => {
  assert.ok(main.includes('function atomicWriteFileSync(dest, data'));
  assert.ok(main.includes("fs.openSync(tmp, 'wx', 0o600)"), 'temp file exclusive');
  assert.ok(main.includes('fs.renameSync(tmp, target)'), 'rename over dest');
  assert.ok(main.includes("'.scenarist-tmp-'"), 'temp in same directory');
  // No direct truncating writes to destination paths remain (fd write is
  // inside the atomic helper).
  const direct = main.match(/fs\.writeFileSync\((?!fd)/g) || [];
  assert.equal(direct.length, 0, 'no direct writeFileSync to paths');
  for (const site of ['atomicWriteFileSync(r.filePath, body)',
      'atomicWriteFileSync(filePath, content)',
      'atomicWriteFileSync(dest, buf, { followSymlink: false })',
      'atomicWriteFileSync(r.filePath, data)'])
    assert.ok(main.includes(site), site);
  const writeJSON = slice(main, 'function writeJSON(', 'let recent =');
  assert.ok(writeJSON.includes('return true') && writeJSON.includes('return false'));
  assert.ok(writeJSON.includes('console.error'), 'error logged, not swallowed');
  assert.ok(writeJSON.includes('atomicWriteFileSync(storeFile(name)'));
});

test('library: save failure propagates, blocks switch, rolls back actions', () => {
  const preserve = slice(renderer, 'function preserveCurrentToLibrary(force)',
    'let lastRecentKey');
  assert.ok(preserve.includes('if (!saveLibrary())'), 'preserve checks return');
  assert.ok(preserve.includes('return false'), 'failure sentinel vs null no-op');
  assert.ok(preserve.includes('librarySaveFailedToast()'), 'toast on failure');
  assert.ok(preserve.indexOf('if (!saveLibrary())') <
    preserve.indexOf('lastPreservedRev = stateRev'),
    'rev only marked preserved after successful save');
  for (const fn of ['async function openLibraryProject(id)',
      'async function launcherOpenFile()',
      'async function launcherNewProject(kind)']) {
    const body = slice(renderer, fn, '\n}\n');
    assert.ok(body.includes('preserveCurrentToLibrary() === false'),
      fn + ' blocks switch on failed preserve');
  }
  const actions = slice(renderer, 'function launcherCardAction(id, act)',
    'function openStartScreen()');
  assert.ok((actions.match(/if \(!saveLibrary\(\)\)/g) || []).length >= 3,
    'duplicate/rename/delete check saveLibrary');
  assert.ok(actions.includes('projectLibrary = beforeDup'), 'duplicate rollback');
  assert.ok(actions.includes('projectLibrary = beforeRename'), 'rename rollback');
  assert.ok(actions.includes('projectLibrary = beforeDelete'), 'delete rollback');
});

test('collab adoption: clears path/library, keeps local sync/feed, lamport loop', () => {
  const adopt = slice(renderer, "if (msg.kind === 'state'", "if (msg.kind === 'ops'");
  assert.ok(adopt.includes('currentPath = null'), 'host doc does not save over open file');
  assert.ok(adopt.includes('setCurrentLibraryId(null)'), 'library id cleared');
  assert.ok(adopt.includes('state.sync = keepSync'), 'host sync folder not adopted');
  assert.ok(adopt.includes('state.settings.updateFeedUrl = keepFeed.updateFeedUrl'));
  assert.ok(adopt.includes('!Array.isArray(msg.state.blocks)'), 'malformed state rejected');
  assert.ok(adopt.includes('clearUndoHistory()'), 'no undo into pre-join project');
  assert.ok(!renderer.includes('Math.max(collab.lamport, ...'),
    'lamport not spread over ops');
  assert.ok(renderer.includes('for (const o of ops)'), 'lamport loop');
});

test('update: project feed cannot auto-check; sha256 + installer ext + O_EXCL', () => {
  const upd = slice(renderer, '/* ---- auto-update ---- */', '/* ---- P4 init ---- */');
  assert.ok(upd.includes("localStorage.getItem('scenarist-update-feed-url')"),
    'app-level feed');
  assert.ok(upd.includes(': appUpdateFeed();'), 'auto check uses app feed only');
  assert.ok(renderer.includes('if (appCheckUpdatesOnStart())'),
    'start check gated on app-level flag (GitHub feed default)');
  assert.ok(renderer.includes('releases/latest/download/update.json'),
    'GitHub Releases update feed');
  assert.ok(!renderer.includes('if (settings().checkUpdatesOnStart)'),
    'project flag alone never auto-checks');
  assert.ok(upd.includes('downloadUpdate(res.url, res.sha256)'), 'sha passed');
  assert.ok(upd.includes('/^[0-9a-fA-F]{64}$/.test(res.sha256'),
    'download button requires sha256');
  const dl = slice(main, "ipcMain.handle('update:download'", '// ---- P4: LAN');
  assert.ok(dl.includes("return { error: 'sha256-required' }"));
  assert.ok(dl.includes("'.exe', '.msi', '.dmg', '.pkg', '.appimage', '.deb', '.rpm'"),
    'installer extensions only');
  assert.ok(dl.includes("return { error: 'bad-installer-type' }"));
  assert.ok(dl.includes("fs.openSync(candidate, 'wx', 0o600)"),
    'O_EXCL fresh filename, no symlink follow');
  assert.ok(!dl.includes('fs.existsSync(dest)'), 'no exists-then-truncate race');
  assert.ok(dl.includes('if (digest !== expected)'), 'digest always verified');
});

test('main: clearRecent revokes, read cap/representation, collab hardening', () => {
  const clear = slice(main, 'function clearRecent()', 'function send(action)');
  assert.ok(clear.includes('approvedPaths.delete(p)'), 'approval revoked');
  assert.ok(clear.includes('approvedPaths.delete(path.resolve(p))'));
  assert.ok(main.includes('click: () => clearRecent()'), 'menu uses it');
  assert.ok(main.includes('const MAX_READ_BYTES = 64 * 1024 * 1024'));
  const payload = slice(main, 'function readFilePayload(p)', "ipcMain.handle('dialog:open'");
  assert.ok(payload.includes("content: '', base64: buf.toString('base64')"),
    'binary: base64 only');
  assert.ok(payload.includes("content: buf.toString('utf8'), base64: ''"),
    'text: content only');
  // Collab: chunk list, ping limit, header timeout, control-frame guard.
  assert.ok(main.includes('let inChunks = [], inBytes = 0'), 'chunk-list buffer');
  assert.ok(main.includes('firstFrameLength()'), 'concat only on whole frame');
  assert.ok(!main.includes('buffer = Buffer.concat([buffer, chunk])'),
    'no per-chunk re-concat');
  assert.ok(main.includes('COLLAB_PING_MAX_PER_WINDOW'), 'ping rate limit');
  assert.ok(main.includes('client.pingTimes'), 'per-peer ping window');
  assert.ok(main.includes('server.headersTimeout = 10000'), 'header timeout');
  assert.ok(main.includes('frame.payload.length > 125'), 'control frame cap');
});

test('title page preserves credit/extra; undo cleared on project switch', () => {
  const tp = slice(renderer, 'function openTitlePage()', 'function renderSnapshots()');
  assert.ok(tp.includes('Object.assign({}, state.titlePage, {'),
    'credit/extra survive dialog save');
  assert.ok(renderer.includes('function clearUndoHistory()'));
  const clears = (renderer.match(/clearUndoHistory\(\);/g) || []).length;
  assert.ok(clears >= 8, 'open/new/template/library/example/import/collab clear undo: ' + clears);
  const activate = slice(renderer, 'function activateLibraryState(entry)', '\n}\n');
  assert.ok(activate.includes('clearUndoHistory()'), 'library switch clears');
  assert.ok(!activate.includes('pushUndo(true)'), 'no cross-project snapshot');
});

test('inspector sceneMeta: constructor-id guard via own-entry helper', () => {
  assert.ok(renderer.includes('function sceneMetaEntry(id)'));
  assert.ok(renderer.includes('Object.prototype.hasOwnProperty.call(state.sceneMeta, id)'),
    'hasOwnProperty guard');
  assert.ok(renderer.includes('Object.defineProperty(state.sceneMeta, id'),
    "'__proto__' created as data entry");
  const inspector = slice(renderer, 'function renderInspector()', 'function wireInspectorDoc()');
  assert.ok(inspector.includes('const m = sceneMetaEntry(s.id);'),
    'inspector uses guarded entry');
  assert.ok(!/state\.sceneMeta\[[^\]]+\] \|\| \(state\.sceneMeta\[/.test(renderer),
    'no prototype-chain sceneMeta creation left');
  assert.ok(!renderer.includes('state.sceneMeta[t.dataset.syn].synopsis'),
    'outline synopsis write guarded');
});
