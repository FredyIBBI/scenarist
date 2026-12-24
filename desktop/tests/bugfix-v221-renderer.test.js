'use strict';
/* v2.2.1 bug hunt: renderer/main/preload/index/styles partition.
   IPC fuzz guards, XSS sinks, a11y traps, i18n parity, races, leaks,
   pathological input, file-dialog and update safety. Pure helpers are
   extracted and unit-tested; the rest is source-level assertions in the
   style of bugfix-v211-renderer.test.js. Each assertion names the guard
   it protects so mutation-testing (deleting the guard) fails here. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'app', 'preload.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');
const L = require('../app/logic.js');

function slice(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers present: ' + start);
  return src.slice(a, b);
}

/* ---------- main: window, sender, store sanitization ---------- */

test('main: screen imported (window position restore not silently dead)', () => {
  assert.ok(main.includes(
    "const { app, BrowserWindow, Menu, dialog, ipcMain, screen, session, shell }"),
    'screen destructured from electron');
  assert.ok(main.includes('screen.getAllDisplays()'));
});

test('main: IPC sender check includes main-frame identity', () => {
  const fn = slice(main, 'function assertSender(e)', 'function checkText');
  assert.ok(fn.includes('e.sender !== win.webContents'));
  assert.ok(fn.includes('e.senderFrame !== mainFrame'),
    'subframe cannot inherit IPC rights');
  // Every channel asserts the sender before anything else.
  const handlers = [...main.matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)];
  assert.ok(handlers.length >= 24, 'channel inventory: ' + handlers.length);
  for (const m of handlers) {
    const head = main.slice(m.index, m.index + 160);
    assert.ok(head.includes('assertSender(e)'),
      m[1] + ' asserts sender first: ' + head.trim().slice(0, 80));
  }
});

test('main: tampered recent/sync stores cannot seed bad approvals', () => {
  assert.ok(main.includes("p.length <= MAX_PATH_CHARS\n  && !p.includes('\\0')"),
    'recent entries length/NUL filtered');
  assert.ok(main.includes("s.folder.length <= MAX_PATH_CHARS && !s.folder.includes('\\0')"),
    'persisted sync folder length/NUL filtered');
});

test('main: picking a new sync folder revokes the old folder grant', () => {
  const fn = slice(main, 'function approveSyncFolder', 'function isInsideFolder');
  assert.ok(fn.includes('approvedFolders.clear()'), 'old grants cleared on pick');
  assert.ok(fn.includes('approvedPaths.delete(old)'), 'old folder path revoked');
  assert.ok(fn.includes('!recent.includes(old)'),
    'individually-picked recent file keeps its approval');
});

test('main: sync:write folder must be a folder grant, not an approved file', () => {
  const fn = slice(main, "ipcMain.handle('sync:write'", '// ---- P4: auto-update');
  assert.ok(!fn.includes('approvedPaths.has(dir)'),
    'approved file path does not double as sync directory');
  assert.ok(fn.includes('approvedFolders.has(dir)'));
  assert.ok(fn.includes('containedInApprovedFolder(dir)'),
    'symlinked subfolder cannot escape');
});

/* ---------- main: IPC fuzz caps ---------- */

test('main: checkDefaultName strips traversal/ADS/reserved names (unit)', () => {
  const code = 'const MAX_NAME_CHARS = 512;\n' +
    slice(main, 'function checkDefaultName', 'function checkFilters');
  const { checkDefaultName } = vm.runInNewContext(
    code + ';({ checkDefaultName })', { path });
  assert.equal(checkDefaultName('../../etc/passwd'), 'passwd');
  assert.equal(checkDefaultName('C:\\Users\\x\\file.txt'), 'file.txt');
  assert.equal(checkDefaultName('file.txt:evil'), 'file.txt_evil');
  assert.equal(checkDefaultName('CON.txt'), '_CON.txt');
  assert.equal(checkDefaultName('nul'), '_nul');
  assert.equal(checkDefaultName('name...   '), 'name');
  assert.equal(checkDefaultName('a\0b.txt'), 'ab.txt');
  assert.equal(checkDefaultName('...'), undefined);
  assert.equal(checkDefaultName(null), undefined);
  assert.throws(() => checkDefaultName(42), /Invalid file name/);
  assert.throws(() => checkDefaultName({}), /Invalid file name/);
  assert.ok(checkDefaultName('x'.repeat(5000)).length <= 512);
});

test('main: dialog:save contentByExt key count capped', () => {
  const fn = slice(main, "ipcMain.handle('dialog:save'", "ipcMain.handle('file:write'");
  assert.ok(fn.includes('entries.length > 32'), 'variant count cap');
  assert.ok(fn.includes('checkText(content)'), 'main content capped');
  assert.ok(fn.includes('showOverwriteConfirmation: true'));
});

test('main: every save dialog confirms overwrite', () => {
  const saves = (main.match(/showSaveDialog/g) || []).length;
  const confirms = (main.match(/showOverwriteConfirmation: true/g) || []).length;
  assert.equal(confirms, saves, saves + ' save dialogs all confirm overwrite');
});

test('main: capped reads close the stat->read size race (unit)', () => {
  const code = slice(main, 'function readFileCappedSync', '/* Atomic file write');
  const { readFileCappedSync } = vm.runInNewContext(
    code + ';({ readFileCappedSync })', { fs, Buffer });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenarist-cap-'));
  try {
    const f = path.join(dir, 'f.bin');
    fs.writeFileSync(f, Buffer.alloc(3000, 65));
    assert.equal(readFileCappedSync(f, 3000).length, 3000);
    assert.equal(readFileCappedSync(f, 2999), null, 'over cap -> null, not OOM');
    fs.writeFileSync(f, '');
    assert.equal(readFileCappedSync(f, 10).length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // All size-checked reads go through the capped reader.
  for (const site of ['readFileCappedSync(p, MAX_READ_BYTES)',
      'readFileCappedSync(p, IMAGE_MAX_BYTES)',
      'readFileCappedSync(p, MAX_TEXT_BYTES)'])
    assert.ok(main.includes(site), site);
  assert.ok(!main.includes('const buf = fs.readFileSync(p);'),
    'no uncapped readFileSync of user files');
});

test('main: pdf html must be a string (no silent blank PDF)', () => {
  assert.ok((main.match(/typeof opts\.html !== 'string'/g) || []).length >= 2,
    'missing/wrong-type html rejected in export AND render paths');
  assert.ok(!main.includes("(opts && opts.html) || ''"),
    'no empty-string fallback masking a renderer bug');
});

test('main: update fetch rejects URL credentials, buffers utf8 body', () => {
  assert.ok((main.match(/parsed\.username \|\| parsed\.password/g) || []).length >= 1);
  assert.ok(main.includes('next.username || next.password'),
    'redirect credentials rejected too');
  assert.ok(main.includes('Buffer.concat(chunks, size).toString'),
    'feed body decoded once (no split-multibyte mangling)');
  assert.ok(main.includes("return { error: 'sha256-required' }"));
  assert.ok(main.includes("fs.openSync(candidate, 'wx', 0o600)"), 'O_EXCL download');
});

/* ---------- main: collab server protocol + races ---------- */

test('main: collab host start is single-flight, stop waits for start', () => {
  assert.ok(main.includes('let collabStarting = null'));
  assert.ok(main.includes('if (collabStarting) return collabStarting;'),
    'concurrent host calls share one server/token');
  const stop = slice(main, 'async function stopCollab()', "ipcMain.handle('collab:host'");
  assert.ok(stop.includes('await collabStarting'),
    'stop during start cannot leave a running server');
  assert.ok(main.includes('stopCollab(); });'),
    'window close stops the LAN server');
});

test('main: WS frame fuzz guards (rsv, close len, utf8, mask, control)', () => {
  const code = 'const WS_MAX_PAYLOAD = 5 * 1024 * 1024;\n' +
    slice(main, 'function decodeFrames', '// Protocol: clients send');
  const { decodeFrames } = vm.runInNewContext(code + ';({ decodeFrames })',
    { Buffer, BigInt });
  const masked = (b0, payload) => {
    const mask = Buffer.from([1, 2, 3, 4]);
    const body = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
    return Buffer.concat([Buffer.from([b0, 0x80 | payload.length]), mask, body]);
  };
  assert.equal(decodeFrames(masked(0x81, [104, 105])).frames[0].rsv, 0);
  assert.equal(decodeFrames(masked(0xc1, [104])).frames[0].rsv, 0x40,
    'RSV1 surfaced for rejection');
  assert.throws(() => decodeFrames(
    Buffer.from([0x81, 0xff, 0, 0, 0, 1, 0, 0, 0, 0])), /frame-too-large/);
  const onData = slice(main, 'const onData = chunk =>', 'socket.on(');
  assert.ok(onData.includes('!frame.masked || frame.rsv'), 'unmasked/RSV closed');
  assert.ok(onData.includes('frame.opcode === 8 && frame.payload.length === 1'),
    '1-byte close payload rejected');
  assert.ok(onData.includes("new TextDecoder('utf-8', { fatal: true })"),
    'invalid UTF-8 text frame fails (1007), not replacement chars');
  assert.ok(onData.includes('closeCollabClient(peerId, 1007)'));
  assert.ok(onData.includes('frame.payload.length > 125'), 'control frame cap');
});

test('preload: menu/collab subscriptions cannot stack', () => {
  assert.ok(preload.includes('let menuHandler = null, collabHandler = null'));
  assert.ok(preload.includes('if (!menuHandler) ipcRenderer.on('));
  assert.ok(preload.includes('if (!collabHandler) ipcRenderer.on('));
  assert.ok(!preload.includes('ipcRenderer.on(\'menu\', (_e, action) => cb(action))'),
    'no per-call listener registration');
  // Preload exposes named ops only, never ipcRenderer itself.
  assert.ok(!/exposeInMainWorld\('api',\s*\{[^}]*ipcRenderer[,}]/.test(preload));
  const mainChannels = new Set(
    [...main.matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)].map(x => x[1]));
  const preloadChannels = new Set(
    [...preload.matchAll(/ipcRenderer\.(?:invoke|send)\('([^']+)'/g)].map(x => x[1]));
  assert.deepEqual([...preloadChannels].sort(), [...mainChannels].sort(),
    'preload surface == main surface');
});

/* ---------- renderer: XSS sinks ---------- */

test('renderer: no eval/Function/document.write, img srcs allowlisted', () => {
  assert.ok(!/\beval\s*\(/.test(renderer));
  assert.ok(!renderer.includes('new Function'));
  assert.ok(!renderer.includes('document.write'));
  assert.ok(renderer.includes('esc(qaSafeImageSrc(card.image))'),
    'board image src allowlisted');
  assert.ok(renderer.includes('esc(qaSafeImageSrc(entry.thumbnail))'),
    'launcher thumbnail src allowlisted');
  assert.ok(renderer.includes("(Number(card.x) || 0)"),
    'board card coords coerced before style interpolation');
  assert.ok(!renderer.includes("style=\"left:' + card.x"),
    'no raw card.x in style attribute');
  // Every <img src=" interpolation goes through qaSafeImageSrc or is static.
  for (const m of renderer.matchAll(/<img[^>]*src="' \+ ([^)+]+)/g))
    assert.ok(m[1].includes('qaSafeImageSrc'),
      'img src sink allowlisted: ' + m[0].slice(0, 80));
});

/* ---------- renderer: data-loss / pathological input ---------- */

test('renderer: binary file via All Files cannot blank the project', () => {
  const fn = slice(renderer, 'async function openFrom(result)',
    'async function openProject()');
  assert.ok(fn.includes('result.base64 && !/\\.(highland|celtx|fadein|html|htm)$/'),
    'unknown binary rejected before text parser');
  assert.ok(fn.includes("toast(PT('unsupportedFileType'), true)"));
  assert.ok(fn.indexOf('unsupportedFileType') < fn.indexOf('parseFountain'),
    'rejection precedes parse/currentPath assignment');
});

test('renderer: huge paste/budget inserts are chunked, not spread', () => {
  assert.ok(!renderer.includes('state.blocks.splice(i + 1, 0, ...inserted)'),
    'no unbounded spread into splice (stack overflow)');
  assert.ok(renderer.includes('inserted.slice(off, off + 8192)'));
  assert.ok(!renderer.includes('b.items.push(...fresh)'));
  assert.ok(renderer.includes('fresh.slice(off, off + 8192)'));
});

test('renderer: sync interval clamped below setInterval overflow', () => {
  const fn = slice(renderer, 'function scheduleSync()', 'function openSyncModal()');
  assert.ok(fn.includes('Math.min(1440'), 'interval clamped to a day');
  assert.ok(fn.includes('Number(state.sync && state.sync.intervalMin)'),
    'project-file interval coerced, not trusted');
});

test('renderer: concurrent saves coalesce (no dialog/path race)', () => {
  assert.ok(renderer.includes('let saveInFlight = null;'));
  const fn = slice(renderer, 'function saveProject(saveAs)',
    'async function saveProjectInner');
  assert.ok(fn.includes('if (!saveAs) return saveInFlight;'));
  assert.ok(fn.includes('saveInFlight.then(() => saveProject(true))'),
    'Save-As queues after the in-flight save');
  assert.ok(fn.includes('.finally(() => { saveInFlight = null; })'));
});

/* ---------- renderer: collab races ---------- */

test('renderer: collab join validates port, replaces session, caps frames', () => {
  const fn = slice(renderer, 'async function collabJoinStart(code)',
    'async function collabLeave');
  assert.ok(fn.includes('port < 1 || port > 65535'), 'port range checked');
  assert.ok(fn.includes('if (collab.mode) await collabLeave(true);'),
    'previous session ended before joining');
  assert.ok(fn.includes('collab.ws !== ws'), 'stale socket handlers inert');
  assert.ok(fn.includes('collab.ws === ws && collab.mode'),
    'old socket close cannot null the new session');
  assert.ok(fn.includes('e.data.length > 5 * 1024 * 1024'),
    'inbound frame size capped before JSON.parse');
  const host = slice(renderer, 'async function collabHostStart()',
    'async function collabJoinStart');
  assert.ok(host.includes('await collabLeave(true)'),
    'hosting ends a client session first');
});

test('renderer: collab send failures are surfaced, not silent desync', () => {
  const fn = slice(renderer, 'function collabSendMsg(obj)',
    'function collabBroadcastOps');
  assert.ok(fn.includes('res.ok === false'), 'host send result checked');
  assert.ok(fn.includes('text.length > 5 * 1024 * 1024'),
    'client send size checked against frame cap');
  assert.ok(fn.includes('collabSendErrorAt'), 'toast throttled');
});

/* ---------- renderer: a11y + i18n ---------- */

test('a11y: Shift+Tab from combobox/launcher reaches the last item', () => {
  assert.ok(renderer.includes('e.shiftKey ? btns[btns.length - 1] : btns[0]'),
    'snippet picker shift-tab fixed');
  assert.ok(renderer.includes('e.shiftKey ? btns.length - 1 : 0'),
    'launcher shift-tab fixed');
  assert.ok(renderer.includes('.filter(el => !el.disabled && el.offsetParent !== null)'),
    'launcher trap skips disabled/hidden');
  // Modal traps exist for every aria-modal surface.
  for (const id of ['helpModal', 'docModal', 'palette', 'snippetPicker',
      'startScreen', 'overflowMenu', 'settingsPop', 'elementPicker'])
    assert.ok(renderer.includes("$('#" + id + "')"), id + ' wired');
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes(':focus-visible'));
});

test('i18n: EN/RO parity, every literal PT/T/html key resolves', () => {
  const a = renderer.indexOf('const POLISH_STRINGS = {');
  const b = renderer.indexOf('\nfunction polishLang()', a);
  const PS = vm.runInNewContext('(' +
    renderer.slice(a + 'const POLISH_STRINGS = '.length, b)
      .trim().replace(/;$/, '') + ')');
  assert.deepEqual(Object.keys(PS.en).sort(), Object.keys(PS.ro).sort(),
    'POLISH_STRINGS en/ro key parity');
  const ph = s => [...String(s).matchAll(/\{(\w+)\}/g)]
    .map(m => m[1]).sort().join(',');
  for (const k of Object.keys(PS.en))
    assert.equal(ph(PS.en[k]), ph(PS.ro[k]), 'placeholders match: ' + k);
  // Literal PT keys (excluding dynamic prefixes) must exist in the catalog:
  // PT('scenes') used to render the raw key in both languages.
  const dynamic = /^(sev_|contKind_|packageProfile_|next_|snippetCat_|shotStatus_|status|tut)$/;
  const ptUsed = new Set([...renderer.matchAll(/\bPT\('([A-Za-z0-9_]+)'/g)]
    .map(m => m[1]).filter(k => !dynamic.test(k)));
  assert.deepEqual([...ptUsed].filter(k => !(k in PS.en)), [],
    'all literal PT keys defined');
  assert.ok(!renderer.includes("PT('scenes')"));
  assert.ok(renderer.includes("STR('scenes')"), 'navigator heading localized');
  const htmlKeys = new Set(
    [...indexHtml.matchAll(/data-i18n(?:-[a-z]+)?="([A-Za-z0-9_]+)"/g)]
      .map(m => m[1]));
  for (const lang of ['en', 'ro'])
    assert.deepEqual([...htmlKeys].filter(k =>
      !(k in PS[lang]) && L.t(lang, k) === k), [],
      'html i18n keys resolve in ' + lang);
});

/* ---------- leaks / soak (static) ---------- */

test('leaks: intervals bounded, drag listeners removed, no render-time globals', () => {
  const intervals = renderer.match(/setInterval\(/g) || [];
  assert.equal(intervals.length, 3, 'sync + collab presence + 30min update re-check');
  assert.ok(renderer.includes('clearInterval(syncTimer)'));
  assert.ok(renderer.includes('if (collab.mode) collabSendMsg'),
    'presence interval inert when offline');
  const adds = (renderer.match(/document\.addEventListener\('mouse(?:move|up)'/g) || []).length;
  const removes = (renderer.match(/document\.removeEventListener\('mouse(?:move|up)'/g) || []).length;
  assert.equal(removes, adds, 'every drag document listener is removed');
  // document/window listeners inside render* functions would stack per
  // view switch; the one exception (board menu) is once-guarded.
  const renderFns = [...renderer.matchAll(
    /(?:async )?function (render\w+)\([^)]*\) \{([\s\S]*?)\n\}\n/g)];
  for (const [, name, body] of renderFns) {
    // Drag mousemove/mouseup pairs are allowed (removed on mouseup,
    // asserted above); anything else would stack per view switch.
    const globals = [...body.matchAll(
      /(?:document|window)\.addEventListener\('([a-z]+)'/g)]
      .map(m => m[1]).filter(t => t !== 'mousemove' && t !== 'mouseup');
    assert.deepEqual(globals, [], name + ' adds no global listeners');
  }
  assert.ok(renderer.includes('wireBoard._outsideWired'),
    'board outside-click listener once-guarded');
});

/* ---------- shell: CSP / navigation ---------- */

test('shell: CSP, navigation and permission guards intact', () => {
  const csp = indexHtml.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const dirs = {};
  for (const part of csp.split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name) dirs[name] = vals;
  }
  assert.deepEqual(dirs['script-src'], ["'self'"], 'no unsafe-inline scripts');
  assert.deepEqual(dirs['default-src'], ["'self'"]);
  assert.deepEqual(dirs['object-src'], ["'none'"]);
  assert.deepEqual(dirs['base-uri'], ["'none'"]);
  assert.deepEqual(dirs['frame-src'], ["'none'"]);
  assert.deepEqual(dirs['connect-src'], ['ws:']);
  assert.deepEqual(dirs['form-action'], ["'self'"]);
  assert.ok(!csp.includes('unsafe-eval'));
  assert.ok(!/on(click|load|error)=/.test(indexHtml), 'no inline handlers');
  assert.ok((main.match(/on\('will-navigate'/g) || []).length >= 2,
    'will-navigate denied on main AND pdf windows');
  for (const guard of ["on('will-redirect'",
      "on('will-attach-webview'", "setWindowOpenHandler(() => ({ action: 'deny' }))",
      'contextIsolation: true', 'nodeIntegration: false', 'sandbox: true'])
    assert.ok(main.includes(guard), guard);
  assert.ok(main.includes('github\\.com\\/FredyIBBI\\/scenarist'), 'openExternal github allowlist only');
  // v2.4.12 silent update: spawn surface is exactly one detached cmd
  // helper running the sha256-verified installer with /S.
  assert.equal((main.match(/spawn\(/g) || []).length, 1, 'one spawn site');
  assert.ok(!main.includes("spawn('powershell.exe'") &&
    main.includes("['/S', '/D=' + targetDir]"),
    'v2.4.12: installer spawned directly, no PowerShell helper, no loop');
});

test('main: IPC validators fuzzed with malformed payloads (unit)', () => {
  const code = [
    'const MAX_TEXT_BYTES = 1024;',
    'const MAX_BASE64_CHARS = 2048;',
    'const MAX_PATH_CHARS = 4096;',
    'const MAX_NAME_CHARS = 512;',
    'const FILTERS = [{ name: "All", extensions: ["*"] }];',
    slice(main, 'function checkText', 'function checkDefaultName'),
    slice(main, 'function checkFilters', 'const stripControls'),
  ].join('\n');
  const H = vm.runInNewContext(code +
    ';({ checkText, checkBase64, checkPathArg, checkFilters })',
    { Buffer, path });
  const bad = [undefined, null, 42, true, {}, [], ['x'],
    { __proto__: { polluted: 1 } }, Symbol.iterator];
  for (const v of bad) {
    assert.throws(() => H.checkText(v), /must be a string/);
    assert.throws(() => H.checkBase64(v), /base64/);
    assert.throws(() => H.checkPathArg(v), /Invalid path/);
  }
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  assert.throws(() => H.checkText('x'.repeat(1025)), /too large/);
  assert.throws(() => H.checkText('é'.repeat(600)), /too large/,
    'byte length, not char length');
  assert.throws(() => H.checkBase64('!!!not-base64!!!'), /not valid base64/);
  assert.throws(() => H.checkBase64('A'.repeat(2049)), /too large/);
  assert.equal(H.checkBase64('aGVsbG8='), 'aGVsbG8=');
  assert.throws(() => H.checkPathArg('/tmp/a\0b'), /Invalid path/);
  assert.throws(() => H.checkPathArg('x'.repeat(4097)), /Invalid path/);
  assert.throws(() => H.checkPathArg(''), /Invalid path/);
  assert.equal(H.checkPathArg('../../etc/passwd'), '../../etc/passwd',
    'traversal string passes shape check; approval set is the gate');
  assert.throws(() => H.checkFilters('x'), /Invalid file filters/);
  assert.throws(() => H.checkFilters([{ name: 'x', extensions: ['../exe'] }]),
    /Invalid file filters/);
  assert.throws(() => H.checkFilters(
    Array.from({ length: 21 }, () => ({ name: 'x', extensions: ['txt'] }))),
    /Invalid file filters/);
  assert.deepEqual(H.checkFilters(undefined),
    [{ name: 'All', extensions: ['*'] }]);
});

/* ---------- coordinator: collab self-apply + track-change cancel ---------- */
test('renderer self-applies own collab ops (origin recording)', () => {
  const fn = slice(renderer, 'function p4OnDirty()', 'function collabApplyRemote');
  assert.match(fn, /L\.applyCollabOps\(state, ops\)/,
    'own ops self-applied before broadcast');
  assert.ok(fn.indexOf('applyCollabOps') < fn.indexOf('collabBroadcastOps(ops)'),
    'self-apply precedes broadcast');
  // Behaviour: local insert self-applied, then remote move — order stable.
  const s = L.normalizeState({ blocks: [L.block('action', 'A'), L.block('action', 'B')] });
  const [a, b] = s.blocks;
  const x = L.block('action', 'X'); s.blocks.splice(1, 0, x);
  L.applyCollabOps(s, [L.makeCollabOp('me', 1, 'insert', { block: x, afterId: a.id, index: 1 })]);
  L.applyCollabOps(s, [L.makeCollabOp('peer', 1, 'move', { blockId: b.id, afterId: null, index: 0 })]);
  assert.deepEqual(s.blocks.map(z => z.text), ['B', 'A', 'X']);
});

test('track-change delete goes through recordChange (anchor rewrite)', () => {
  const del = slice(renderer, 'function tcRecordDelete', 'function manualRejectChange');
  assert.doesNotMatch(del, /state\.changes = state\.changes\.filter/,
    'no manual pending-cancel bypassing anchor rewrite');
  const ui = slice(renderer, 'function recordChangeUI', 'function tcFocusBlock');
  assert.doesNotMatch(ui, /length > before/,
    'null return from recordChange is handled, not re-pushed');
});
