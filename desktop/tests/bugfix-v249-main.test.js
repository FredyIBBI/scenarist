'use strict';
/* v2.4.13 main/installer bugfix tranche: GUI upgrade wait + verified
   install, verified-installer re-hash, per-window close state,
   owned-file-only uninstall/upgrade + association backup/restore,
   /D precedence + wizard fallback, project-only Recent, sync-folder
   approval revocation, parallel-download guard, second-instance
   cwd + open queue, version sync/stale artifacts/makensis-required,
   Electron zip .part + pinned SHA-256, atomic-save directory fsync. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path'); const os = require('os');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const main = read('app/main.js'), nsi = read('installer.nsi');
const winSh = read('package-windows.sh'), allSh = read('package-all.sh');
const slice = (src, a, b) => {
  const i = src.indexOf(a); assert.ok(i >= 0, 'missing: ' + a);
  const j = b ? src.indexOf(b, i) : src.length; assert.ok(j > i, 'missing end: ' + b);
  return src.slice(i, j);
};

test('1 GUI installer upgrade waits for running app; payload verified before registry/log-ok', () => {
  const wait = slice(nsi, 'Function WaitForAppExit', 'Function .onInit');
  assert.ok(wait.includes('MB_RETRYCANCEL'), 'GUI prompts Retry/Cancel');
  assert.ok(wait.includes('Scenarist is still running'));
  assert.ok(nsi.includes('Call WaitForAppExit'), '.onInit waits (not silent-only)');
  const sec = slice(nsi, 'Section "Scenarist"', 'Section "Uninstall"');
  const verifyAt = sec.indexOf('$InstallFailed');
  const registryAt = sec.indexOf('"DisplayVersion" "${VERSION}"');
  const logOkAt = sec.indexOf('install ok version=');
  assert.ok(verifyAt > 0 && verifyAt < registryAt, 'verify before DisplayVersion');
  assert.ok(registryAt < logOkAt, 'log ok only after registry');
  assert.ok(sec.includes('${If} ${Errors}'), 'extraction errors checked');
  assert.ok(sec.includes('VerifyPayloadVersion'), 'payload version checked');
  assert.ok(sec.includes('DisplayVersion readback'), 'registry read back, not blind');
  assert.ok(!sec.includes('install ok; relaunching'), 'no blind ok+relaunch');
});

test('2 verified installer re-hashed before launch/spawn, never renderer-approved', () => {
  const dl = slice(main, "ipcMain.handle('update:download'", '// ---- P4: LAN');
  assert.ok(!dl.includes('approvedPaths.add(dest);\n  lastDownloadedUpdate'),
    'download dest not approved');
  assert.ok(main.includes('lastDownloadedUpdateSha256 = digest'));
  assert.ok(main.includes('function verifyDownloadedUpdate(p)'));
  assert.ok(main.includes('hashFileCappedSync(lastDownloadedUpdate, UPDATE_MAX_BYTES)'));
  const launch = slice(main, "ipcMain.handle('update:launch'", "ipcMain.handle('app:openExternal'");
  assert.ok(launch.includes('verifyDownloadedUpdate(p)'), 'launch re-hashes');
  const silent = slice(main, "ipcMain.handle('update:install-silent'", '// ---- P4: LAN collaboration');
  assert.ok(silent.includes('verifyDownloadedUpdate(p)'), 'silent spawn re-hashes');
  assert.ok(silent.indexOf('verifyDownloadedUpdate(p)') < silent.indexOf('spawn(lastDownloadedUpdate'),
    're-hash before spawn');
});

test('3 allowClose/docDirty reset per window (macOS reopen)', () => {
  const create = slice(main, 'function createWindow()', 'const FILTERS');
  assert.ok(create.includes('allowClose = false; docDirty = false;'),
    'reset on create');
  assert.ok(create.includes("win.on('closed', () => { win = null; allowClose = false; docDirty = false;"),
    'reset on closed');
});

test('4 uninstall/upgrade delete owned files only; association backup/restore guarded', () => {
  assert.ok(!nsi.includes('RMDir /r "$INSTDIR"'), 'no recursive wipe of install dir');
  assert.ok(!nsi.includes('Delete "$INSTDIR\\*.dll"'), 'no wildcard deletes');
  assert.ok(!nsi.includes('RMDir /r "$INSTDIR\\resources"'));
  assert.ok(nsi.includes('!macro DeleteOwnedFiles DIR'));
  assert.ok(nsi.includes('Delete "${DIR}\\Scenarist.exe"'));
  assert.ok(nsi.includes('RMDir "$INSTDIR"'), 'non-recursive final RMDir');
  const sec = slice(nsi, 'Section "Scenarist"', 'Section "Uninstall"');
  assert.ok(sec.includes('$ExistingDir == $INSTDIR'),
    'pre-delete only when upgrading the registered folder');
  assert.ok(sec.includes('PrevScenaristAssoc'), 'association backed up');
  assert.ok(sec.includes('$PrevAssoc != "Scenarist.Project"'),
    'own ProgId never backed up on upgrade');
  const un = slice(nsi, 'Section "Uninstall"', '');
  assert.ok(un.includes('$CurrentAssoc == "Scenarist.Project"'),
    'restore only if association still ours');
  assert.ok(un.includes('WriteRegStr HKCU "Software\\Classes\\.scenarist" "" "$PrevAssoc"'),
    'previous handler restored');
  assert.ok(un.includes('$CurrentCommand == \'"$INSTDIR\\Scenarist.exe" "%1"\''),
    'ProgId deleted only if it points at this install');
  assert.ok(un.includes('$RegisteredDir == $INSTDIR'),
    'uninstall registration deleted only if it is this install');
});

test('5 explicit /D wins over registry; wizard fallback keeps /D', () => {
  assert.ok(!/^InstallDirRegKey/m.test(nsi), 'registry cannot pre-overwrite /D');
  const init = slice(nsi, 'Function .onInit', '; Upgrading:');
  assert.ok(init.includes('${StrStr} $1 $CMDLINE " /D="'), '/D parsed from cmdline');
  assert.ok(init.indexOf('$ExplicitDir != ""') < init.indexOf('$ExistingDir != ""'),
    '/D checked before registry dir');
  const fallbacks = nsi.match(/Exec '"\$EXEPATH" \/D=\$INSTDIR'/g) || [];
  assert.ok(fallbacks.length >= 2, 'timeout + install-fail fallbacks keep /D');
  assert.ok(!nsi.includes('Exec \'"$EXEPATH"\''), 'no bare wizard fallback');
});

test('6 only project files enter Recent (exports approved, not listed)', () => {
  const code = slice(main, 'const PROJECT_RECENT_EXTS', 'let recent =')
    + slice(main, 'function addRecent(p)', '/* Clearing Recent');
  const ctx = { path, approvedPaths: new Set(), syncApprovedPaths: new Set(),
    recent: [], writeJSON: () => true, buildMenu: () => {} };
  vm.runInNewContext(code + ';({ addRecent, isProjectRecentPath })', ctx);
  ctx.addRecent('/p/novel.fountain');
  ctx.addRecent('/p/novel.pdf');
  ctx.addRecent('/p/board.png');
  ctx.addRecent('/p/novel.docx');
  ctx.addRecent('/p/project.scenarist');
  assert.deepEqual(ctx.recent, ['/p/project.scenarist', '/p/novel.fountain']);
  assert.ok(ctx.approvedPaths.has('/p/novel.pdf'), 'export dest still approved');
  assert.ok(main.includes('!approvedPaths.has(p)'),
    'approved non-project (html argv) still openable via openPath');
  assert.ok(main.includes('&& isProjectRecentPath(p)).slice(0, 10)'),
    'stored Recent filtered on load too');
});

test('7 sync folder switch revokes old sync file approvals', () => {
  const code = slice(main, 'function approveSyncFolder', 'function realpathSafe');
  const oldDir = path.join(os.tmpdir(), 'sync-old'), newDir = path.join(os.tmpdir(), 'sync-new');
  const syncFile = path.join(oldDir, 'proj.json');
  const recentFile = path.join(oldDir, 'keep.fountain');
  const ctx = { path, approvedFolders: new Set([oldDir]),
    approvedPaths: new Set([oldDir, syncFile, recentFile]),
    syncApprovedPaths: new Set([syncFile, recentFile]),
    recent: [recentFile], savedSyncFolder: oldDir, writeJSON: () => true };
  vm.runInNewContext(code + ';({ approveSyncFolder })', ctx);
  ctx.approveSyncFolder(newDir, true);
  assert.ok(!ctx.approvedPaths.has(syncFile), 'old sync file approval revoked');
  assert.ok(!ctx.approvedPaths.has(oldDir), 'old folder approval revoked');
  assert.ok(ctx.approvedPaths.has(recentFile), 'recent project keeps approval');
  assert.ok(ctx.approvedFolders.has(newDir) && !ctx.approvedFolders.has(oldDir));
  assert.ok(main.includes('syncApprovedPaths.add(dest)'),
    'sync:write records provenance');
});

test('8 parallel update downloads guarded synchronously', () => {
  const handler = slice(main, "ipcMain.handle('update:download'", 'async function downloadUpdate');
  assert.ok(handler.includes("return { error: 'download-in-progress' }"));
  assert.ok(handler.indexOf('updateDownloadInFlight = true')
    < handler.indexOf('await downloadUpdate'), 'flag set before await');
  assert.ok(handler.includes('finally { updateDownloadInFlight = false;'));
});

test('9 second-instance relative cwd + multiple files queue', (t) => {
  assert.ok(main.includes("app.on('second-instance', (_e, argv, workingDirectory)"));
  assert.ok(main.includes('openFileFromArgv(argv, workingDirectory)'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenarist-queue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.fountain'), 'A');
  fs.writeFileSync(path.join(dir, 'b.fountain'), 'B');
  const code = slice(main, 'const pendingOpenQueue', '// Native-menu i18n');
  let loading = true; const sent = [], recents = [];
  const ctx = { fs, path, MAX_PATH_CHARS: 4096, process,
    win: { isDestroyed: () => false,
      webContents: { isLoading: () => loading } },
    send: a => sent.push(a), addRecent: p => recents.push(p) };
  const q = vm.runInNewContext(code + ';({ queueOpenFile, openFileFromArgv, flushPendingOpenFiles, pendingOpenQueue })', ctx);
  ctx.openFileFromArgv = q.openFileFromArgv; ctx.flushPendingOpenFiles = q.flushPendingOpenFiles;
  ctx.pendingOpenQueue = q.pendingOpenQueue;
  // Relative paths from the launching cwd, while the window is loading:
  // both must queue (old single slot kept only the last).
  ctx.openFileFromArgv(['Scenarist.exe', 'a.fountain', 'b.fountain'], dir);
  assert.deepEqual([...ctx.pendingOpenQueue],
    [path.join(dir, 'a.fountain'), path.join(dir, 'b.fountain')]);
  assert.deepEqual(sent, []);
  loading = false; ctx.flushPendingOpenFiles();
  assert.deepEqual(sent, ['openPath:' + path.join(dir, 'a.fountain'),
    'openPath:' + path.join(dir, 'b.fountain')]);
  assert.equal(ctx.pendingOpenQueue.length, 0);
});

test('10 versions sync from app/package.json; stale artifacts removed; makensis required', () => {
  const appV = JSON.parse(read('app/package.json')).version;
  assert.equal(JSON.parse(read('package.json')).version, appV,
    'desktop/package.json in sync with app/package.json');
  for (const sh of [winSh, allSh]) {
    assert.ok(sh.includes("json.load(open('app/package.json'))['version']"),
      'version derived, not hardcoded');
    assert.ok(!/APP_VERSION="\d+\.\d+\.\d+"/.test(sh), 'no hardcoded APP_VERSION');
  }
  assert.ok(!nsi.includes('!define VERSION "'), 'no drifting default VERSION');
  assert.ok(nsi.includes('!error "VERSION not defined'));
  assert.ok(winSh.includes('rm -f "$ROOT/dist/Scenarist-Windows-x64.zip" "$ROOT/dist/Scenarist-Setup-x64.exe"'),
    'stale windows artifacts deleted up front');
  assert.ok(allSh.includes('rm -f "$DIST/Scenarist-Linux-x64.tar.gz"'));
  assert.ok(allSh.includes('rm -f "$DIST/Scenarist-macOS-$arch.zip"'),
    'stale mac artifacts deleted per arch');
  assert.ok(allSh.includes('build_mac_arch arm64 "Apple Silicon"'),
    'native Apple Silicon build (no Rosetta / macOS 28 warning)');
  assert.ok(allSh.includes('build_mac_arch x64 "Intel"'), 'Intel build kept');
  assert.ok(allSh.includes('Scenarist-macOS-universal.zip'), 'universal build');
  assert.ok(allSh.includes('codesign --force --deep --sign -'),
    'ad-hoc signing so Apple Silicon does not reject the app as damaged');
  assert.ok(allSh.includes('expected artifact missing'), 'missing artifact fails');
  assert.ok(winSh.includes('ERROR: makensis not found'), 'makensis missing fails');
  assert.ok(!winSh.includes('installer skipped'), 'installer never silently skipped');
  assert.ok(winSh.includes('-DVERSION="$APP_VERSION"'));
  assert.ok(winSh.includes('--set-file-version "$APP_VERSION.0"'),
    'exe metadata patched when rcedit available');
  assert.ok(nsi.includes('VIProductVersion "${VERSION}.0"'),
    'installer exe metadata from VERSION');
});

test('11 Electron zips download to .part, pinned SHA-256 verified, unzip validated', () => {
  assert.ok(winSh.includes('ELECTRON_WIN_SHA256="b87b2d6167845ece1d373eb37f5ce49868a07ec90203de44b6bd415d6c673c6d"'));
  assert.ok(allSh.includes('ELECTRON_LINUX_SHA256="368d155a2189e1056d111d334b712779e77066fce1f5ab935b22c4ef544eaa29"'));
  assert.ok(allSh.includes('ELECTRON_MAC_X64_SHA256="48a426bb5df999dd46c0700261a1a7f572b17581c4c0d1c28afade5ae600cdc9"'));
  assert.ok(allSh.includes('ELECTRON_MAC_ARM64_SHA256="2fe3a3cfad607a8c1627f6f2bb9834f959c665ef575b663206db11929634b92f"'));
  for (const sh of [winSh, allSh]) {
    assert.ok(sh.includes('.part'), 'downloads land in .part');
    assert.ok(sh.includes('sha256sum -c -'), 'checksum verified');
    assert.ok(sh.includes('unzip -t -q'), 'zip integrity validated');
    assert.ok(!/curl [^\n]*-o "\$ZIP"/.test(sh), 'never curl straight to final zip');
  }
});

test('12 atomic save fsyncs containing directory on POSIX', (t) => {
  const code = slice(main, 'function atomicWriteFileSync(dest', '\nfunction writeJSON(');
  let fsyncs = 0;
  const spyFs = Object.create(fs);
  spyFs.fsyncSync = fd => { fsyncs++; return fs.fsyncSync(fd); };
  const { atomicWriteFileSync } = vm.runInNewContext(
    code + ';({ atomicWriteFileSync })',
    { fs: spyFs, path, crypto: require('node:crypto'), process, console });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenarist-fsync-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  atomicWriteFileSync(path.join(dir, 'project.json'), '{"a":1}');
  assert.equal(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'), '{"a":1}');
  if (process.platform !== 'win32')
    assert.ok(fsyncs >= 2, 'file fsync + directory fsync, got ' + fsyncs);
  assert.ok(code.includes("process.platform !== 'win32'"));
  assert.ok(code.includes('fs.fsyncSync(dirFd)'));
});
