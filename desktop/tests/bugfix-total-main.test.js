'use strict';
/* bugfix-total MAIN+CSS+CI: feed-bound update hash + native confirm,
   collab join/buffer/fragment caps, approval expiry/modes, openPath
   symlink containment, installer staging/rollback/mutex/same-dir
   wait/associations, update concurrency/cancel/platform/cleanup,
   save-as extension validation + SaveAs fallback, bounds flush, mac
   activate, preload listener guard, CSS chrome fixes, CI able to
   fail + release unit-test gate. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const main = read('app/main.js'), preload = read('app/preload.js');
const css = read('app/styles.css'), nsi = read('installer.nsi');
const ci = read('qa/windows-ui-ci.cjs');
const wfUi = fs.readFileSync(path.join(__dirname, '..', '..',
  '.github/workflows/windows-ui-test.yml'), 'utf8');
const wfRel = fs.readFileSync(path.join(__dirname, '..', '..',
  '.github/workflows/release-windows.yml'), 'utf8');
const slice = (src, a, b) => {
  const i = src.indexOf(a); assert.ok(i >= 0, 'missing: ' + a);
  const j = b ? src.indexOf(b, i) : src.length;
  assert.ok(j > i, 'missing end: ' + b);
  return src.slice(i, j);
};

test('update IPC: main feed hash only, renderer hash rejected, native confirm', () => {
  const dl = slice(main, 'async function downloadUpdate', "ipcMain.handle('update:launch'");
  assert.ok(dl.includes("return { error: 'renderer-sha256-rejected' }"));
  assert.ok(dl.includes("return { error: 'feed-check-required' }"));
  assert.ok(dl.includes("return { error: 'feed-check-expired' }"));
  assert.ok(dl.includes('const expected = feed.sha256;'));
  assert.ok(!dl.includes('expectedSha256.trim()'), 'renderer hash never used');
  assert.ok(dl.includes('dialog.showMessageBox(win'), 'native confirm');
  assert.ok(dl.includes('defaultId: 1, cancelId: 1'), 'confirm defaults to cancel');
  assert.ok(dl.indexOf('dialog.showMessageBox') < dl.indexOf('fetchFollowing'),
    'confirm before any download bytes');
  assert.ok(main.includes('expiresAt: Date.now() + UPDATE_FEED_TTL_MS'),
    'feed binding expires');
  assert.ok(preload.includes("downloadUpdate: (url) => ipcRenderer.invoke('update:download', url)"),
    'preload does not forward a renderer hash');
});

test('update concurrency, cancel-early, platform gate, download cleanup', () => {
  const handler = slice(main, "ipcMain.handle('update:download'", 'function cleanupUpdatePart');
  assert.ok(handler.includes('const token = { cancelled: false'),
    'cancel token created synchronously');
  assert.ok(handler.indexOf('activeUpdateDownload = token')
    < handler.indexOf('await downloadUpdate'), 'token live before await');
  const cancel = slice(main, "ipcMain.handle('update:cancel'", '/* Silent in-app update');
  assert.ok(cancel.includes('token.req.destroy'), 'cancel destroys in-flight request');
  assert.ok(main.includes("return { ok: false, error: 'check-in-progress', current }"));
  assert.ok(main.includes("return { error: 'install-in-progress' }"));
  assert.ok(main.includes('PLATFORM_INSTALLER_EXTS'));
  assert.ok(main.includes('unsupportedPlatform: true'),
    'mac/linux never offered a Windows exe (and vice versa)');
  assert.ok(main.includes("win32: INSTALLER_EXTS.slice(0, 2)"));
  assert.ok(main.includes("darwin: INSTALLER_EXTS.slice(2, 4)"));
  assert.ok(main.includes("linux: INSTALLER_EXTS.slice(4)"));
  const dl = slice(main, 'async function downloadUpdate', "ipcMain.handle('update:launch'");
  assert.ok(dl.includes("ext + '.part'"), 'downloads land in .part');
  assert.ok(dl.includes('fs.linkSync(token.partPath, candidate)'),
    'final name claimed only after hash verification');
  assert.ok(dl.indexOf('digest !== expected') < dl.indexOf('fs.linkSync'),
    'hash checked before claiming final name');
  assert.ok(dl.includes('cleanupUpdatePart(token)'), 'partial cleanup on failure');
  assert.ok(dl.includes("name.endsWith(ext + '.part')"), 'stale partials cleaned');
  assert.ok(main.includes('cleanupUpdatePart(activeUpdateDownload)'),
    'partial cleaned on quit');
});

test('collab: per-IP join rate limit, buffer caps, fragment cap, heartbeat ping', () => {
  assert.ok(main.includes('COLLAB_JOIN_MAX_PER_IP'));
  assert.ok(main.includes('function collabJoinAllowed(ip)'));
  const up = slice(main, 'function onCollabUpgrade', 'function startCollabServer');
  assert.ok(up.includes('collabJoinAllowed(remoteIp)'));
  assert.ok(up.includes('429 Too Many Requests'));
  assert.ok(up.includes('COLLAB_PENDING_MAX_PER_IP'));
  assert.ok(up.includes('inBytes > COLLAB_SOCKET_BUFFER_MAX'),
    'inbound socket buffer cap');
  assert.ok(main.includes('socket.writableLength > COLLAB_OUT_BUFFER_MAX'),
    'outbound slow-consumer cap');
  assert.ok(up.includes('++fragCount > COLLAB_MAX_FRAGMENTS'),
    'fragment count cap');
  assert.ok(main.includes('COLLAB_HEARTBEAT_MS'));
  assert.ok(main.includes('collabWrite(client.socket, Buffer.alloc(0), 9)'),
    'server ping');
  assert.ok(up.includes('client.alive = true'), 'pong marks peer alive');
});

test('approvedPaths expiry/modes/extension binding (extracted unit)', () => {
  const code = slice(main, 'const approvedPaths = new Set();', 'const storeFile');
  const ctx = { path };
  const api = vm.runInNewContext(code
    + ';({ approvePath, approvalFor, hasApprovedPath, revokeApprovedPath,'
    + ' pruneApprovedPaths, approvedPathMeta })', ctx);
  api.approvePath('/p/novel.fountain', 'write');
  assert.ok(api.hasApprovedPath('/p/novel.fountain', ['write']));
  assert.ok(!api.hasApprovedPath('/p/novel.fountain', ['export']));
  api.approvePath('/p/out.pdf', 'export');
  assert.ok(!api.hasApprovedPath('/p/out.pdf', ['read', 'write', 'sync']),
    'export destination is not readable/writable via file IPC');
  // Expiry: force the grant into the past, prune, gone.
  api.approvedPathMeta.get(path.resolve('/p/novel.fountain')).expiresAt = 1;
  assert.ok(!api.hasApprovedPath('/p/novel.fountain', ['write']),
    'expired grant revoked');
  api.approvePath('/p/a.json', 'read');
  api.revokeApprovedPath('/p/a.json');
  assert.ok(!api.hasApprovedPath('/p/a.json', ['read']));
  assert.ok(main.includes("recent.forEach(p => approvePath(p, 'read'))"),
    'restored Recent is read-only until opened');
  const writable = slice(main, 'function isWritableApprovedPath', 'function sha256');
  assert.ok(writable.includes('meta.ext !== ext'), 'grant bound to extension');
  assert.ok(writable.includes("['write', 'sync'].includes(meta.mode)"));
});

test('openPath symlink containment + save-as validation + SaveAs fallback', () => {
  const open = slice(main, "ipcMain.handle('file:openPath'", "ipcMain.handle('dialog:save'");
  assert.ok(open.includes("hasApprovedPath(p, ['read', 'write', 'sync'])"),
    'unexpired grant required, bare Recent listing is not enough');
  assert.ok(open.includes('containedInApprovedFolder(resolved)'));
  assert.ok(open.includes('fs.realpathSync(resolved)'));
  assert.ok(open.includes('isInsideFolder(real, path.dirname(resolved))'),
    'symlink target must stay in-folder, be approved, or be confirmed');
  assert.ok(open.includes('defaultId: 1, cancelId: 1'), 'link confirm defaults cancel');
  assert.ok(main.includes('async function showValidatedSaveDialog'));
  assert.ok(main.includes('function allowedSaveExts(filters, kind)'));
  const write = slice(main, "ipcMain.handle('file:write'", "ipcMain.handle('dialog:saveBinary'");
  assert.ok(write.includes("showValidatedSaveDialog({ title: 'Save As'"),
    'unapproved text path falls back to Save-As');
  assert.ok(write.includes('if (!r || !r.filePath) return null;'), 'cancel is not a fake success');
  const wb = slice(main, "ipcMain.handle('file:writeBinary'", 'const IMAGE_MIME');
  assert.ok(wb.includes("showValidatedSaveDialog({ title: 'Save As'"),
    'unapproved binary path falls back to Save-As');
  // allowedSaveExts unit: offered ∩ global, '*' never widens the set.
  const code = slice(main, 'const TEXT_WRITE_EXTS', 'function pruneApprovedPaths')
    + slice(main, 'function allowedSaveExts', 'async function showValidatedSaveDialog');
  const ctx2 = {};
  const allowed = vm.runInNewContext(code + ';allowedSaveExts', ctx2);
  assert.deepEqual([...allowed([{ extensions: ['fountain', '*'] }], 'text')],
    ['fountain']);
  assert.ok(!allowed([{ extensions: ['*'] }], 'text').has('exe'));
  assert.ok(!allowed([{ extensions: ['exe'] }], 'binary').has('exe'),
    'renderer-offered exe filter cannot widen the global set');
});

test('window bounds flush + mac activate ignores hidden PDF window', () => {
  const create = slice(main, 'function createWindow()', 'const FILTERS');
  assert.ok(create.includes("win.on('close', flushBounds)"));
  assert.ok(create.includes("app.once('before-quit', flushBounds)"));
  assert.ok(create.includes('getNormalBounds'), 'maximized size not persisted as restore size');
  assert.ok(main.includes("app.on('activate', () => { if (!win || win.isDestroyed()) createWindow();"));
  assert.ok(!main.includes('BrowserWindow.getAllWindows().length === 0'),
    'hidden PDF window no longer suppresses macOS reopen');
});

test('preload listener guard: update progress registered once', () => {
  assert.ok(preload.includes('let menuHandler = null, collabHandler = null, updateProgressHandler = null;'));
  const prog = slice(preload, 'onUpdateProgress:', 'cancelUpdate:');
  assert.ok(prog.includes('if (!updateProgressHandler)'));
  assert.ok(prog.includes('updateProgressHandler = cb;'));
  assert.equal((preload.match(/ipcRenderer\.on\('update:progress'/g) || []).length, 1);
});

test('installer: staging extract, backup swap, rollback, mutex, same-dir wait', () => {
  const sec = slice(nsi, 'Section "Scenarist"', 'Section "Uninstall"');
  assert.ok(sec.includes('StrCpy $StagingDir "$INSTDIR\\.scenarist-staging"'));
  assert.ok(sec.includes('SetOutPath "$StagingDir"'), 'extract to staging, not in place');
  assert.ok(sec.indexOf('SetOutPath "$StagingDir"')
    < sec.indexOf('MoveOwnedFiles "$INSTDIR" "$BackupDir"'),
    'verify staging before backing up current install');
  assert.ok(sec.includes('MoveOwnedFiles "$StagingDir" "$INSTDIR"'), 'swap in');
  assert.ok(sec.includes('rolling back to the previous version'));
  assert.ok(sec.lastIndexOf('MoveOwnedFiles "$BackupDir" "$INSTDIR"')
    > sec.indexOf('SwapFailed != ""'), 'rollback restores backup on swap failure');
  assert.ok(sec.indexOf('"DisplayVersion" "${VERSION}"')
    > sec.indexOf('Swap verified'), 'registry only after verified swap');
  assert.ok(nsi.includes('!macro MoveOwnedFiles DIR DEST'));
  assert.ok(nsi.includes('CreateMutexW'), 'installer mutex');
  assert.ok(nsi.includes('Call AcquireInstallerMutex'));
  assert.ok(nsi.includes('Call un.AcquireInstallerMutex'));
  assert.ok(nsi.includes('ExecutablePath -eq'), 'wait only for same-dir process');
  assert.ok(nsi.includes('SCENARIST_EXE=$INSTDIR\\Scenarist.exe'));
});

test('installer: uninstall ordering + fountain/fdx associations', () => {
  const un = slice(nsi, 'Section "Uninstall"', '');
  assert.ok(un.indexOf('DeleteOwnedFiles "$INSTDIR" "keep"')
    < un.indexOf('Delete "$DESKTOP\\Scenarist.lnk"'),
    'files deleted before shortcuts/registry');
  assert.ok(un.indexOf('Abort') < un.indexOf('DeleteRegKey HKCU "Software\\Microsoft'),
    'locked files abort before unregistering');
  assert.ok(un.indexOf('Delete "$INSTDIR\\Uninstall.exe"')
    > un.indexOf('SHChangeNotify'), 'uninstaller deleted last');
  const sec = slice(nsi, 'Section "Scenarist"', 'Section "Uninstall"');
  assert.ok(sec.includes('Software\\Classes\\.fountain\\OpenWithProgids'));
  assert.ok(sec.includes('Scenarist.Fountain'));
  assert.ok(sec.includes('Software\\Classes\\.fdx\\OpenWithProgids'));
  assert.ok(sec.includes('Scenarist.FinalDraft'));
  assert.ok(sec.includes('Capabilities\\FileAssociations'));
  assert.ok(!sec.includes('WriteRegStr HKCU "Software\\Classes\\.fountain" ""'),
    'fountain default handler not stolen');
  assert.ok(!sec.includes('WriteRegStr HKCU "Software\\Classes\\.fdx" ""'),
    'fdx default handler not stolen');
  assert.ok(un.includes('DeleteRegKey HKCU "Software\\Classes\\Scenarist.Fountain"'));
  assert.ok(un.includes('DeleteRegKey HKCU "Software\\Classes\\Scenarist.FinalDraft"'));
});

test('CSS: topbar 900 RO, subnav, thumb contrast, board chrome, dialogs, pill/arc, navResize, hint targets', () => {
  const tail = css.slice(css.indexOf('bugfix-total: chrome'));
  assert.ok(tail.length > 500, 'final override block present');
  assert.ok(tail.includes('@media (max-width:1020px)'), 'reflow at real desktop widths');
  assert.ok(tail.includes('#topbar{flex-wrap:wrap'));
  assert.ok(tail.includes('#subnav{flex:1 1 auto;min-width:0;overflow-x:auto'));
  assert.ok(tail.includes('#stageProgress{flex:0 1 auto;min-width:0;max-width:42vw'));
  assert.ok(tail.includes('.shotThumbGen span') && tail.includes('color:#ffb37a'),
    'production thumb code contrast on dark thumb');
  assert.ok(tail.includes('background:linear-gradient(160deg,#26262b,#141416 70%);color:#f4f4f5'),
    'thumb ground dark in light/sepia too');
  assert.ok(tail.includes('#boardMinimap{opacity:.18;pointer-events:none}'),
    'board chrome overlay does not hide/intercept cards');
  assert.ok(tail.includes('.boardTools{flex-wrap:wrap'));
  assert.ok(tail.includes('#docCard{width:min(560px,calc(100vw - 24px))'),
    'RO dialog fits viewport');
  assert.ok(tail.includes('#findbar{flex-wrap:wrap'), 'findbar wraps instead of clipping');
  assert.ok(tail.includes('.boardArrowPill{fill:var(--panel);fill-opacity:.98'));
  assert.ok(tail.includes('.boardArrowLabel{fill:var(--text)'));
  assert.ok(tail.includes('.arcCell{min-width:26px;height:26px'));
  assert.ok(tail.includes('#navResize:focus-visible{outline:2px solid var(--accentText)'),
    'navResize focus ring');
  assert.ok(tail.includes('.boardHintBar button') && tail.includes('min-width:24px;min-height:24px'),
    'hint target size');
});

test('CI: Windows UI able to fail; release gated on unit tests', () => {
  assert.ok(!/^\s*continue-on-error:/m.test(wfUi), 'UI failures are not swallowed');
  assert.ok(wfUi.includes('fail-fast: false'), 'matrix legs independent');
  assert.ok(wfUi.includes('throw "No UI report produced'));
  assert.ok(wfUi.includes('900'), '900px minimum-width leg');
  assert.ok(ci.includes('HARNESS TIMEOUT'), 'watchdog fails hung harness');
  assert.ok(ci.includes('harness ran the full check suite'));
  assert.ok(ci.includes("setLanguage('ro')"), 'RO chrome probe');
  assert.ok(ci.includes('app.exit(fail ? 1 : 0)'));
  assert.ok(wfRel.includes('unit-tests:'));
  assert.ok(wfRel.includes('needs: unit-tests'), 'release build gated on tests');
  assert.ok(wfRel.indexOf('unit-tests:') < wfRel.indexOf('build-windows:'));
});
