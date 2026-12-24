'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, screen, session, shell } = require('electron');
const fs = require('fs'); const path = require('path');
const crypto = require('crypto'); const http = require('http');
const https = require('https'); const os = require('os');
const { spawn } = require('child_process');
app.setName('Scenarist');
let win = null, docDirty = false, allowClose = false;
const approvedPaths = new Set();
/* Approvals expire and are mode/extension-bound: a path the user picked
   for one export must not stay renderer-writable (in any format) for
   the whole session, and a Recent entry restored at startup is
   read-only until the user actually opens it. Modes: 'read' (Recent /
   menu), 'write' (opened or Save-As project), 'export' (dialog export
   destination: no file:write/read-back grant), 'sync' (sync-folder
   file). Write/read grants slide on use (see handlers). */
const approvedPathMeta = new Map(); // resolved path -> {expiresAt, mode, ext}
const APPROVAL_TTL_MS = { read: 30 * 24 * 3600 * 1000,
  write: 12 * 3600 * 1000, export: 15 * 60 * 1000, sync: 3600 * 1000 };
const TEXT_WRITE_EXTS = new Set(['fountain', 'fdx', 'txt', 'json', 'csv',
  'html', 'htm', 'md', 'rtf', 'highland', 'celtx', 'fadein']);
const BINARY_WRITE_EXTS = new Set(['scenarist', 'png', 'jpg', 'jpeg',
  'docx', 'zip', 'pdf']);
function pruneApprovedPaths(now = Date.now()) {
  for (const [resolved, meta] of approvedPathMeta)
    if (!meta || meta.expiresAt <= now) {
      approvedPathMeta.delete(resolved);
      approvedPaths.delete(resolved);
    }
}
function approvePath(p, mode = 'write') {
  if (typeof p !== 'string' || !p) return p;
  pruneApprovedPaths();
  const resolved = path.resolve(p);
  approvedPaths.add(p); approvedPaths.add(resolved);
  approvedPathMeta.delete(resolved); // refresh insertion order for the cap
  approvedPathMeta.set(resolved, { mode,
    ext: path.extname(resolved).slice(1).toLowerCase(),
    expiresAt: Date.now() + (APPROVAL_TTL_MS[mode] || APPROVAL_TTL_MS.write) });
  while (approvedPathMeta.size > 256) { // bounded: evict oldest grant
    const oldest = approvedPathMeta.keys().next().value;
    approvedPathMeta.delete(oldest); approvedPaths.delete(oldest);
  }
  return p;
}
function approvalFor(p) {
  if (typeof p !== 'string' || !p) return null;
  pruneApprovedPaths();
  return approvedPathMeta.get(path.resolve(p)) || null;
}
function hasApprovedPath(p, modes) {
  const meta = approvalFor(p);
  return !!meta && (!modes || modes.includes(meta.mode));
}
function revokeApprovedPath(p) {
  if (typeof p !== 'string' || !p) return;
  approvedPaths.delete(p);
  try { const r = path.resolve(p);
    approvedPaths.delete(r); approvedPathMeta.delete(r); } catch { /* raw done */ }
}
const storeFile = name => path.join(app.getPath('userData'), name);
// Drop __proto__/constructor/prototype keys at parse time: these files are
// userData-local, but a tampered settings/recent/sync/window.json must never
// feed a polluting key into a later spread/merge.
function readJSON(name, fallback) { try { return JSON.parse(fs.readFileSync(storeFile(name), 'utf8'),
  (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype') ? undefined : v);
} catch { return fallback; } }
// ---- IPC input validation (QA security tranche) ---------------------------
// Every ipcMain channel asserts the sender is the main window's webContents
// (the hidden PDF window and any future frame get nothing) and caps argument
// types/sizes before touching fs/dialogs/network. Caps are generous for real
// screenplays/projects (storyboard images are 8 MB each) but stop a runaway
// or compromised renderer from exhausting memory/disk in the main process.
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const MAX_BASE64_CHARS = Math.ceil(MAX_TEXT_BYTES / 3) * 4 + 4;
const MAX_READ_BYTES = 64 * 1024 * 1024; // == MAX_TEXT_BYTES save cap
const MAX_PATH_CHARS = 4096;
const MAX_NAME_CHARS = 512;
const MAX_URL_CHARS = 4096;
const MAX_COLLAB_SEND_BYTES = 5 * 1024 * 1024; // == WS_MAX_PAYLOAD frame cap
function assertSender(e) {
  if (!win || win.isDestroyed() || !e || e.sender !== win.webContents)
    throw new Error('Untrusted IPC sender.');
  // Same webContents is not enough: a subframe (none should exist under
  // frame-src 'none') must not inherit the main frame's IPC rights.
  const mainFrame = win.webContents.mainFrame;
  if (e.senderFrame && mainFrame && e.senderFrame !== mainFrame)
    throw new Error('Untrusted IPC sender.');
}
function checkText(value, label = 'Content', maxBytes = MAX_TEXT_BYTES) {
  if (typeof value !== 'string') throw new Error(label + ' must be a string.');
  if (Buffer.byteLength(value, 'utf8') > maxBytes)
    throw new Error(label + ' is too large (max ' + Math.round(maxBytes / 1048576) + ' MB).');
  return value;
}
function checkBase64(value) {
  if (typeof value !== 'string') throw new Error('Binary content must be a base64 string.');
  if (value.length > MAX_BASE64_CHARS) throw new Error('Binary content is too large (max 64 MB).');
  if (value && !/^[A-Za-z0-9+/]+={0,2}$/.test(value.replace(/\s/g, '')))
    throw new Error('Binary content is not valid base64.');
  return value;
}
function checkPathArg(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_PATH_CHARS || value.includes('\0'))
    throw new Error('Invalid path.');
  return value;
}
// Dialog default names are plain filenames from the renderer; strip any
// directory part so a crafted name cannot preset the save dialog into a
// sensitive folder (the user still confirms, but the preset is ours to set).
function checkDefaultName(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error('Invalid file name.');
  let base = value.replace(/\0/g, '').split(/[\\/]/).pop()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '').slice(0, MAX_NAME_CHARS).replace(/[. ]+$/, '');
  // Windows reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
  // cannot be created even with an extension; prefix rather than fail.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(base)) base = '_' + base;
  return base || undefined;
}
function checkFilters(filters) {
  if (filters === undefined || filters === null) return FILTERS;
  if (!Array.isArray(filters) || filters.length > 20) throw new Error('Invalid file filters.');
  return filters.map(f => {
    if (!f || typeof f !== 'object' || typeof f.name !== 'string' || f.name.length > 100
        || !Array.isArray(f.extensions) || f.extensions.length > 50
        || f.extensions.some(x => typeof x !== 'string' || x.length > 20 || !/^[A-Za-z0-9*]+$/.test(x)))
      throw new Error('Invalid file filters.');
    return { name: f.name, extensions: [...f.extensions] };
  });
}
const stripControls = (v, max) => String(v == null ? '' : v)
  .replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
/* Read at most maxBytes+1 bytes: stat-then-readFileSync races a file
   growing (or being swapped) between the size check and the read, which
   would load an unbounded file into main-process memory. Returns null
   when the file exceeds the cap; throws on other I/O errors. */
function readFileCappedSync(p, maxBytes) {
  const fd = fs.openSync(p, 'r');
  try {
    const chunks = []; let total = 0;
    for (;;) {
      const buf = Buffer.alloc(Math.min(1024 * 1024, maxBytes + 1 - total));
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      total += n;
      if (total > maxBytes) return null;
      chunks.push(buf.subarray(0, n));
    }
    return Buffer.concat(chunks, total);
  } finally { fs.closeSync(fd); }
}
/* Atomic file write: temp file in the SAME directory (same filesystem),
   fsync, then rename over the destination. A crash/power loss mid-save
   leaves either the old file or the new one, never a truncated project.
   An existing destination that is a symlink the user picked is followed
   to its target (temp lands beside the target) so the link survives;
   callers that must not follow links (sync folder, update download)
   unlink / O_EXCL before this is ever reached. */
function atomicWriteFileSync(dest, data, opts = {}) {
  let target = dest, followedSymlink = false;
  try {
    if (fs.lstatSync(dest).isSymbolicLink()) {
      if (opts.followSymlink === false) fs.unlinkSync(dest); // replace link itself
      else {
        // Follow the link chain by hand (readlink + resolve), not
        // realpathSync: a BROKEN symlink's target does not exist yet,
        // realpath throws, and the old fallback renamed the temp over
        // the link itself — destroying the link and never creating
        // the target the user pointed at. Resolving lexically lands
        // the temp beside the (possibly missing) target, rename
        // creates it, and every link in the chain survives.
        followedSymlink = true;
        let cur = path.resolve(dest);
        for (let hops = 0; hops < 40; hops++) {
          let st;
          try { st = fs.lstatSync(cur); } catch { break; } // missing target: create it
          if (!st.isSymbolicLink()) break;
          cur = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
          if (hops === 39)
            throw new Error('Too many levels of symbolic links: ' + dest);
        }
        target = cur;
      }
    }
  } catch (e) {
    if (followedSymlink) throw e; // link loop etc.: never clobber the link
    /* dest does not exist yet */
  }
  const dir = path.dirname(path.resolve(target));
  // A followed link may point into a folder that does not exist yet;
  // creating it is part of creating the target. A plain destination
  // in a missing folder still errors, as before.
  if (followedSymlink) fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(target);
  let mode = null;
  try { mode = fs.statSync(target).mode; } catch { /* new file */ }
  let tmp = null, fd = null, lastErr = null;
  for (let attempt = 0; attempt < 20 && fd === null; attempt++) {
    tmp = path.join(dir, '.scenarist-tmp-' + process.pid + '-' +
      crypto.randomBytes(6).toString('hex') + '-' + base.slice(0, 40));
    try { fd = fs.openSync(tmp, 'wx', 0o600); }
    catch (e) { lastErr = e; if (e.code !== 'EEXIST') throw e; }
  }
  if (fd === null) throw lastErr || new Error('Could not create temp file.');
  try {
    fs.writeFileSync(fd, data);
    try { fs.fsyncSync(fd); } catch { /* fsync unsupported: rename still atomic */ }
    fs.closeSync(fd); fd = null;
    if (mode !== null) { try { fs.chmodSync(tmp, mode); } catch { /* keep 0600 */ } }
    else { try { fs.chmodSync(tmp, 0o666 & ~process.umask()); } catch { /* keep 0600 */ } }
    fs.renameSync(tmp, target);
    tmp = null;
    // POSIX: fsync the containing directory too, or a power loss can
    // still drop the rename itself (file data fsynced, dir entry not).
    // Windows has no directory fsync; rename durability is the FS's job.
    if (process.platform !== 'win32') {
      let dirFd = null;
      try { dirFd = fs.openSync(dir, 'r'); fs.fsyncSync(dirFd); }
      catch { /* dir fsync unsupported on this FS: rename already done */ }
      finally { if (dirFd !== null) { try { fs.closeSync(dirFd); } catch { /* closed */ } } }
    }
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* already closed */ } }
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* already gone */ } }
  }
  return dest;
}
function writeJSON(name, value) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    atomicWriteFileSync(storeFile(name), JSON.stringify(value));
    return true;
  } catch (e) {
    // Surface, do not swallow: a failing recent/settings/sync store is
    // exactly the kind of silent state loss that resurrects old paths.
    console.error('Scenarist: could not write ' + name + ':', e && e.message);
    return false;
  }
}
// Recent is for projects the user can reopen, not every export: a burst
// of PDF/PNG/DOCX/CSV exports used to fill the 10-slot cap and evict the
// actual projects. Export destinations still get a write approval (the
// user picked them in a dialog); they just never enter Recent.
const PROJECT_RECENT_EXTS = new Set(['scenarist', 'fountain', 'fdx', 'txt',
  'json', 'highland', 'celtx', 'fadein']);
function isProjectRecentPath(p) {
  return typeof p === 'string'
    && PROJECT_RECENT_EXTS.has(path.extname(p).slice(1).toLowerCase());
}
let recent = readJSON('recent.json', []); if (!Array.isArray(recent)) recent = [];
// A tampered/corrupt store must not seed approvals (or the native menu)
// with NUL-bearing or unbounded paths.
recent = recent.filter(p => typeof p === 'string' && p && p.length <= MAX_PATH_CHARS
  && !p.includes('\0') && isProjectRecentPath(p)).slice(0, 10);
recent.forEach(p => approvePath(p, 'read')); // read-only until opened
// P4 sync folder: approved via pickFolder, persisted in userData/sync.json
// so the approval (and only that folder) survives a restart.
const approvedFolders = new Set();
// Files approved only because sync:write put them in the sync folder.
// Tracked separately so switching folders can revoke exactly those
// approvals (an individually dialog-picked file keeps its own).
const syncApprovedPaths = new Set();
let savedSyncFolder = null;
{ const s = readJSON('sync.json', null);
  if (s && typeof s.folder === 'string' && s.folder
      && s.folder.length <= MAX_PATH_CHARS && !s.folder.includes('\0')) {
    savedSyncFolder = path.resolve(s.folder); approvedFolders.add(savedSyncFolder); } }
function approveSyncFolder(folder, persist) {
  const resolved = path.resolve(String(folder));
  if (persist) {
    // Picking a new sync folder revokes the old folder's grant: the
    // renderer must not keep reading/writing a folder the user has
    // switched away from for the rest of the session. (Files the user
    // individually picked keep their own approval via recent/dialogs.)
    for (const old of approvedFolders)
      if (old !== resolved && !recent.includes(old)) {
        approvedPaths.delete(old);
        if (typeof approvedPathMeta !== 'undefined')
          try { approvedPathMeta.delete(path.resolve(old)); } catch { /* raw done */ }
      }
    // Revoke file approvals granted through the old folder too: without
    // this, every file sync:write ever touched stayed renderer-writable
    // via file:write after the user switched sync folders. Files inside
    // the new folder, and projects in Recent (individually picked),
    // keep their approval.
    for (const f of [...syncApprovedPaths]) {
      if (isInsideFolder(f, resolved) || recent.includes(f)) continue;
      approvedPaths.delete(f);
      try { approvedPaths.delete(path.resolve(f));
        if (typeof approvedPathMeta !== 'undefined')
          approvedPathMeta.delete(path.resolve(f)); } catch { /* raw delete done */ }
      syncApprovedPaths.delete(f);
    }
    approvedFolders.clear();
  }
  approvedFolders.add(resolved); approvedPaths.add(resolved); // folder grant, not a file approval
  if (persist) { savedSyncFolder = resolved; writeJSON('sync.json', { folder: resolved }); }
  return resolved;
}
function isInsideFolder(file, folder) {
  const rel = path.relative(folder, file);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
function realpathSafe(p) { try { return fs.realpathSync(p); } catch { return null; } }
// Symlink containment: a path lexically inside an approved (sync) folder
// must also resolve inside it — a symlink planted in the folder (e.g. by
// another sync client) must not let sync read/write escape the folder.
// A not-yet-existing path is contained iff its nearest existing ancestor
// resolves inside the folder. Returns true when contained / not applicable.
function containedInApprovedFolder(resolved) {
  for (const folder of approvedFolders) {
    if (!isInsideFolder(resolved, folder)) continue;
    const realFolder = realpathSafe(folder) || folder;
    let probe = resolved;
    for (;;) {
      const real = realpathSafe(probe);
      if (real) {
        const candidate = probe === resolved ? real
          : path.join(real, path.relative(probe, resolved));
        return isInsideFolder(candidate, realFolder);
      }
      const parent = path.dirname(probe);
      if (parent === probe) return false;
      probe = parent;
    }
  }
  return true; // not inside any approved folder: containment does not apply
}
function isApprovedFile(p) {
  if (typeof p !== 'string' || !p) return false;
  const resolved = path.resolve(p);
  const inFolder = [...approvedFolders].some(f => isInsideFolder(resolved, f));
  // Inside an approved folder, containment decides (even for paths that
  // were individually approved earlier — the file may since have been
  // swapped for a symlink pointing outside).
  if (inFolder) return containedInApprovedFolder(resolved);
  return hasApprovedPath(p, ['read', 'write', 'sync']);
}
// For file:write/writeBinary: individually approved paths keep working
// (including a symlink the user picked themselves), but a path inside an
// approved folder may not escape it through a symlink.
function isWritableApprovedPath(p, kind = 'text') {
  if (typeof p !== 'string' || !p) return false;
  const meta = approvalFor(p);
  if (!meta || !['write', 'sync'].includes(meta.mode)) return false;
  const ext = path.extname(p).slice(1).toLowerCase();
  if (meta.ext !== ext) return false; // grant is bound to its extension
  if (!(kind === 'binary' ? BINARY_WRITE_EXTS : TEXT_WRITE_EXTS).has(ext))
    return false;
  return containedInApprovedFolder(path.resolve(p));
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function addRecent(p) { const mode = arguments[1]; if (!p) return;
  // Default: projects are writable, export destinations are not.
  const grant = mode || (isProjectRecentPath(p) ? 'write' : 'export');
  if (typeof approvePath === 'function') approvePath(p, grant);
  else approvedPaths.add(p);
  // Individually picked/saved: no longer merely a sync-folder grant.
  syncApprovedPaths.delete(p);
  if (!isProjectRecentPath(p)) return; // export: approved, not Recent
  recent = [p, ...recent.filter(x => x !== p)].slice(0, 10); writeJSON('recent.json', recent); buildMenu(); }
/* Clearing Recent also revokes the write/read approval those paths held:
   a cleared path must not stay writable by the renderer for the rest of
   the session. (Approved sync folders keep their separate folder grant.) */
function clearRecent() {
  for (const p of recent) {
    syncApprovedPaths.delete(p);
    approvedPaths.delete(p);
    try { approvedPaths.delete(path.resolve(p));
      approvedPathMeta.delete(path.resolve(p)); } catch { /* keep raw delete */ }
  }
  recent = []; writeJSON('recent.json', recent); buildMenu();
}
function send(action) { if (win && !win.isDestroyed()) win.webContents.send('menu', action); }
// Queue, not a single slot: opening several files at once (multi-select
// in Explorer/Finder, several argv paths) used to keep only the last.
const pendingOpenQueue = [];
const OPENABLE_EXTS = new Set(['scenarist','fountain','fdx','txt','json','highland','celtx','fadein','html']);
function flushPendingOpenFiles() {
  if (!win || win.isDestroyed() || win.webContents.isLoading()) return;
  while (pendingOpenQueue.length) send('openPath:' + pendingOpenQueue.shift());
}
function queueOpenFile(p, cwd) {
  try {
    if (!p || typeof p !== 'string' || p.length > MAX_PATH_CHARS || p.includes('\0')) return;
    // Relative argv paths resolve against the LAUNCHING process's cwd
    // (second-instance workingDirectory), not this process's cwd.
    const base = (typeof cwd === 'string' && cwd) ? cwd : process.cwd();
    const resolved = path.resolve(base, p);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    if (!OPENABLE_EXTS.has(ext) || !fs.existsSync(resolved)) return;
    addRecent(resolved, 'read');
    if (!pendingOpenQueue.includes(resolved) && pendingOpenQueue.length < 32)
      pendingOpenQueue.push(resolved);
    flushPendingOpenFiles();
  } catch { /* ignore bad argv paths */ }
}
function openFileFromArgv(argv, cwd) {
  for (const a of (argv || []).slice(1))
    if (typeof a === 'string' && !a.startsWith('-')) queueOpenFile(a, cwd);
}
// Native-menu i18n. Language comes from (in order): the renderer's
// 'app:setLanguage' IPC (preload: window.api.setLanguage('ro'|'en')), the
// View > Language menu item, or persisted userData/settings.json from a
// previous run. English is the default until one of those says otherwise.
let appLanguage = 'en';
{ const s = readJSON('settings.json', null);
  if (s && (s.language === 'ro' || s.language === 'en')) appLanguage = s.language; }
function setAppLanguage(lang, persist = true) {
  const next = lang === 'ro' ? 'ro' : 'en';
  const changed = next !== appLanguage;
  appLanguage = next;
  if (persist) writeJSON('settings.json', { language: appLanguage });
  if (changed) buildMenu();
  return appLanguage;
}
const MENU_STRINGS = {
  en: { file: 'File', newScreenplay: 'New Screenplay', newFromTemplate: 'New from Template',
    feature: 'Feature Film', short: 'Short Film', tvHour: 'TV One-Hour Drama',
    tvHalf: 'TV Half-Hour', sitcom: 'Sitcom Multi-Cam', stage: 'Stage Play', comic: 'Comic Book',
    open: 'Open…', openRecent: 'Open Recent', clearRecent: 'Clear Recent', noRecent: 'No Recent Files',
    save: 'Save', saveAs: 'Save As…', exportPdf: 'Export PDF (.pdf)',
    exportFountain: 'Export Fountain (.fountain)', exportFdx: 'Export Final Draft (.fdx)',
    exportTxt: 'Export Text (.txt)', exportDocx: 'Export Word (.docx)', exportRtf: 'Export RTF (.rtf)',
    syncExport: 'Export Sync Package', syncImport: 'Import Sync Package',
    printCards: 'Print Index Cards', printStoryboard: 'Print Storyboard',
    printSchedule: 'Print Schedule', print: 'Print / Export PDF…', exit: 'Exit',
    edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste',
    selectAll: 'Select All', find: 'Find & Replace…',
    view: 'View', editor: 'Editor', corkboard: 'Corkboard', production: 'Shot List + Breakdown',
    analytics: 'Analytics', bible: 'Character / Location Bible', scratchpad: 'Scratchpad',
    beats: 'Beat Board', schedule: 'Schedule', budget: 'Budget', callsheets: 'Call Sheets',
    palette: 'Command Palette', inspector: 'Inspector', navigator: 'Scene Navigator',
    settings: 'Settings', zen: 'Zen Mode', focus: 'Paragraph Focus', fullscreen: 'Full Screen',
    language: 'Language', productionMenu: 'Production', lockPages: 'Lock Pages',
    lockScenes: 'Lock Scene Numbers', syncFolder: 'Sync Folder…',
    collabHost: 'Host Collaboration Session', collabJoin: 'Join Collaboration Session',
    help: 'Help', shortcuts: 'Keyboard Shortcuts', checkUpdates: 'Check for Updates',
    about: 'About Scenarist', writingStarter: 'Writing Starter…', exampleProject: 'Open Example Project' },
  ro: { file: 'Fișier', newScreenplay: 'Scenariu nou', newFromTemplate: 'Nou din șablon',
    feature: 'Lungmetraj', short: 'Scurtmetraj', tvHour: 'Serial TV — dramă 1 oră',
    tvHalf: 'Serial TV — 30 de minute', sitcom: 'Sitcom multi-cameră', stage: 'Piesă de teatru',
    comic: 'Bandă desenată', open: 'Deschide…', openRecent: 'Deschide recent',
    clearRecent: 'Șterge lista recentelor', noRecent: 'Niciun fișier recent',
    save: 'Salvează', saveAs: 'Salvează ca…', exportPdf: 'Exportă PDF (.pdf)',
    exportFountain: 'Exportă Fountain (.fountain)', exportFdx: 'Exportă Final Draft (.fdx)',
    exportTxt: 'Exportă text (.txt)', exportDocx: 'Exportă Word (.docx)', exportRtf: 'Exportă RTF (.rtf)',
    syncExport: 'Exportă pachet de sincronizare', syncImport: 'Importă pachet de sincronizare',
    printCards: 'Tipărește fișele de scenă', printStoryboard: 'Tipărește storyboardul',
    printSchedule: 'Tipărește programul de filmare', print: 'Tipărește / Exportă PDF…', exit: 'Ieșire',
    edit: 'Editare', undo: 'Anulează', redo: 'Refă', cut: 'Decupează', copy: 'Copiază',
    paste: 'Lipește', selectAll: 'Selectează tot', find: 'Caută și înlocuiește…',
    view: 'Vizualizare', editor: 'Editor', corkboard: 'Panou de fișe', production: 'Listă de cadre + defalcare',
    analytics: 'Analiză', bible: 'Biblia personajelor / locațiilor', scratchpad: 'Ciornă',
    beats: 'Panou de momente', schedule: 'Program de filmare', budget: 'Buget', callsheets: 'Fișe de chemare',
    palette: 'Paleta de comenzi', inspector: 'Inspector', navigator: 'Navigator de scene',
    settings: 'Setări', zen: 'Mod Zen', focus: 'Focus pe paragraf', fullscreen: 'Ecran complet',
    language: 'Limbă', productionMenu: 'Producție', lockPages: 'Blochează paginile',
    lockScenes: 'Blochează numerotarea scenelor', syncFolder: 'Dosar de sincronizare…',
    collabHost: 'Găzduiește sesiune de colaborare', collabJoin: 'Alătură-te sesiunii de colaborare',
    help: 'Ajutor', shortcuts: 'Scurtături de tastatură', checkUpdates: 'Verifică actualizări',
    about: 'Despre Scenarist', writingStarter: 'Ajutor de scriere…', exampleProject: 'Deschide proiectul exemplu' },
};
function buildMenu() {
  const t = MENU_STRINGS[appLanguage] || MENU_STRINGS.en;
  const recentSub = recent.length
    ? [...recent.map(p => ({ label: path.basename(p), sublabel: p,
        click: () => { approvePath(p, 'read'); send('openPath:' + p); } })),
       { type: 'separator' },
       { label: t.clearRecent, click: () => clearRecent() }]
    : [{ label: t.noRecent, enabled: false }];
  const tpl = [
    { label: t.file, submenu: [
      { label: t.newScreenplay, accelerator: 'CmdOrCtrl+N', click: () => send('new') },
      { label: t.newFromTemplate, submenu: [
        { label: t.feature, click: () => send('template:feature') },
        { label: t.short, click: () => send('template:short') },
        { label: t.tvHour, click: () => send('template:tv-hour') },
        { label: t.tvHalf, click: () => send('template:tv-half') },
        { label: t.sitcom, click: () => send('template:sitcom') },
        { label: t.stage, click: () => send('template:stage') },
        { label: t.comic, click: () => send('template:comic') } ] },
      { label: t.open, accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { label: t.exampleProject, click: () => send('exampleProject') },
      { label: t.openRecent, submenu: recentSub },
      { type: 'separator' },
      { label: t.save, accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: t.saveAs, accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
      { type: 'separator' },
      { label: t.exportPdf, accelerator: 'CmdOrCtrl+E', click: () => send('exportPdf') },
      { label: t.exportFountain, click: () => send('exportFountain') },
      { label: t.exportFdx, click: () => send('exportFdx') },
      { label: t.exportTxt, click: () => send('exportTxt') },
      { label: t.exportDocx, click: () => send('exportDocx') },
      { label: t.exportRtf, click: () => send('exportRtf') },
      { type: 'separator' },
      { label: t.syncExport, click: () => send('syncExport') },
      { label: t.syncImport, click: () => send('syncImport') },
      { type: 'separator' },
      { label: t.printCards, click: () => send('printCards') },
      { label: t.printStoryboard, click: () => send('printStoryboard') },
      { label: t.printSchedule, click: () => send('printSchedule') },
      { label: t.print, accelerator: 'CmdOrCtrl+P', click: () => send('print') },
      { type: 'separator' }, { role: 'quit', label: t.exit } ] },
    { label: t.edit, submenu: [
      { label: t.undo, accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
      { label: t.redo, accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('redo') },
      { type: 'separator' },
      { role: 'cut', label: t.cut }, { role: 'copy', label: t.copy },
      { role: 'paste', label: t.paste }, { role: 'selectAll', label: t.selectAll },
      { type: 'separator' },
      { label: t.find, accelerator: 'CmdOrCtrl+F', click: () => send('find') },
      { label: t.writingStarter, accelerator: 'CmdOrCtrl+Shift+Space',
        click: () => send('writingStarter') } ] },
    { label: t.view, submenu: [
      { label: t.editor, accelerator: 'CmdOrCtrl+Alt+1', click: () => send('view:editor') },
      { label: t.corkboard, accelerator: 'CmdOrCtrl+Alt+2', click: () => send('view:corkboard') },
      { label: t.production, accelerator: 'CmdOrCtrl+Alt+3', click: () => send('view:production') },
      { label: t.analytics, accelerator: 'CmdOrCtrl+Alt+4', click: () => send('view:analytics') },
      { label: t.bible, accelerator: 'CmdOrCtrl+Alt+5', click: () => send('view:bible') },
      { label: t.scratchpad, accelerator: 'CmdOrCtrl+Alt+6', click: () => send('view:scratchpad') },
      { label: t.beats, accelerator: 'CmdOrCtrl+Alt+7', click: () => send('view:beats') },
      { label: t.schedule, accelerator: 'CmdOrCtrl+Alt+8', click: () => send('view:schedule') },
      { label: t.budget, accelerator: 'CmdOrCtrl+Alt+9', click: () => send('view:budget') },
      { label: t.callsheets, accelerator: 'CmdOrCtrl+Alt+0', click: () => send('view:callsheets') },
      { type: 'separator' },
      { label: t.palette, accelerator: 'CmdOrCtrl+K', click: () => send('palette') },
      { label: t.inspector, accelerator: 'CmdOrCtrl+I', click: () => send('inspector') },
      { label: t.navigator, accelerator: 'CmdOrCtrl+B', click: () => send('navigator') },
      { label: t.settings, click: () => send('settings') },
      { type: 'separator' },
      { label: t.zen, accelerator: 'CmdOrCtrl+Shift+F', click: () => send('zen') },
      { label: t.focus, accelerator: 'CmdOrCtrl+Shift+G', click: () => send('focusMode') },
      { role: 'togglefullscreen', label: t.fullscreen },
      { type: 'separator' },
      { label: t.language, submenu: [
        { label: 'English', type: 'radio', checked: appLanguage === 'en',
          click: () => { setAppLanguage('en'); send('lang:en'); } },
        { label: 'Română', type: 'radio', checked: appLanguage === 'ro',
          click: () => { setAppLanguage('ro'); send('lang:ro'); } } ] } ] },
    { label: t.productionMenu, submenu: [
      { label: t.beats, click: () => send('view:beats') },
      { label: t.schedule, click: () => send('view:schedule') },
      { type: 'separator' },
      { label: t.lockPages, click: () => send('lockPages') },
      { label: t.lockScenes, click: () => send('lockScenes') },
      { type: 'separator' },
      { label: t.syncFolder, click: () => send('syncFolder') },
      { label: t.collabHost, click: () => send('collabHost') },
      { label: t.collabJoin, click: () => send('collabJoin') } ] },
    { label: t.help, submenu: [
      { label: t.shortcuts, accelerator: 'F1', click: () => send('help') },
      { label: t.checkUpdates, click: () => send('checkUpdates') },
      { type: 'separator' },
      { label: t.about, click: () => dialog.showMessageBox(win, { type: 'info', title: t.about,
        message: 'Scenarist ' + app.getVersion(),
        detail: 'Screenwriting & pre-production.\nv2.1.0: storyboard frame strip at the bottom of the Write tab (scene/all toggle, add frame, click jumps to scene, double-click opens board, collapsible Ctrl+Shift+J, live sync).\nv2.0.1: visual defect fixes — Produce stats no longer clip at 1280px, neutral example frame placeholders, clearer unsaved-to-file state.\nv2.0.0: redesigned UI — Linear-minimal light + director-cinematic dark hybrid (warm-white page, act-grouped navigator, shot thumbnails + storyboard strip).\nv1.9.1: modern themed scrollbars, every view decluttered (progressive disclosure), first-open tutorial with replay.\nv1.9.0: project launcher (library grid/list, poster cards, search/sort, duplicate/rename/delete, example pinned, dirty-safe home) + branded installer.\nv1.8.0: writing starter (54 snippets, custom snippets, slugline builder, cue extensions), shot templates, example project, advanced shot list (status/takes/totals), compact storyboard cards S/M/L with elegant arrows, first Scenarist logo used as-is.\nv1.7.0: storyboard whiteboard (C1/C2 frame cards, arrows, reference images) + Scenarist logo.\nv1.6.0: maximum-quality tranche — fuzzing, security/a11y hardening, visual regression, coverage stemming.\nv1.5.0: director workflow (Coverage, Script Doctor, Table Read, Continuity, Production Package).\nv1.4.0: minimalist workflow (Write>Plan>Produce>Analyze stage flow, start screen, icons) + intensive QA hardening.\nv1.3.3: QA hardening — undo/paste/i18n/collab-auth/XSS fixes.\nv1.3.2: decluttered UI — four modes (Write/Plan/Produce/Analyze),\nCtrl+K command palette, inspector hidden by default.\nv1.3.2: Final Draft fidelity geometry + polish.\nv1.3.0: templates (feature, TV, stage, comic), budget & call sheets,\nsync folder and sync packages, LAN collaboration sessions,\nEnglish/Romanian interface, and update checks.\nEnter/Tab moves between elements, Ctrl+1-7 picks an element,\nCtrl+K = command palette, Ctrl+Shift+Space = writing starter, Ctrl+Shift+F = Zen, Ctrl+F = Find & Replace, F1 = shortcuts.' }) } ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}
function createWindow() {
  // Per-window close state: on macOS the app outlives its window, so a
  // previous window's allowClose/docDirty must not leak into the next
  // one (dirty doc closing without a prompt, or a spurious prompt).
  allowClose = false; docDirty = false;
  const savedRaw = readJSON('window.json', {});
  const saved = (savedRaw && typeof savedRaw === 'object' && !Array.isArray(savedRaw)) ? savedRaw : {};
  const dim = (v, fallback, min, max) =>
    (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
  const pos = v => (Number.isFinite(v) ? Math.round(v) : undefined);
  const winW = dim(saved.width, 1440, 900, 10000), winH = dim(saved.height, 900, 600, 10000);
  let winX = pos(saved.x), winY = pos(saved.y);
  try { // clamp restored position onto a visible display (unplugged monitor)
    const areas = screen.getAllDisplays().map(d => d.workArea);
    const visible = winX !== undefined && winY !== undefined && areas.some(a =>
      winX < a.x + a.width - 80 && winX + winW > a.x + 80 &&
      winY >= a.y - 10 && winY < a.y + a.height - 40);
    if (!visible) { winX = undefined; winY = undefined; }
  } catch (e) { winX = undefined; winY = undefined; }
  win = new BrowserWindow({ width: winW, height: winH,
    x: winX, y: winY, minWidth: 900, minHeight: 600, title: 'Scenarist',
    backgroundColor: '#111113', show: false, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true,
      webSecurity: true, allowRunningInsecureContent: false,
      experimentalFeatures: false, navigateOnDragDrop: false } });
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  // A failed load must not leave an invisible, unclosable-feeling window.
  win.webContents.once('did-fail-load', () => { if (win && !win.isDestroyed()) win.show(); });
  win.webContents.on('did-finish-load', () => flushPendingOpenFiles());
  win.loadFile('index.html');
  buildMenu();
  // The app is a single local page: no navigation away from it (hash-only
  // same-document jumps, e.g. the skip link, do not fire will-navigate),
  // no popups, no <webview>. External links, if ever added, must go through
  // shell.openExternal with an https: allowlist — not window.open.
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-redirect', e => e.preventDefault());
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Deny every web permission (camera/mic/geolocation/notifications/…)
  // except sanitized clipboard write from the main window itself; native
  // Cut/Copy/Paste menu roles do not need a web permission.
  const ses = win.webContents.session;
  const permissionAllowed = (wc, permission) =>
    permission === 'clipboard-sanitized-write' && !!win && wc === win.webContents;
  ses.setPermissionRequestHandler((wc, permission, callback) =>
    callback(permissionAllowed(wc, permission)));
  ses.setPermissionCheckHandler((wc, permission) => permissionAllowed(wc, permission));
  if (ses.setDevicePermissionHandler) ses.setDevicePermissionHandler(() => false);
  let t = null;
  const thisWin = win;
  const flushBounds = () => { clearTimeout(t); t = null;
    if (!thisWin.isDestroyed()) {
      // Normal (unmaximized) bounds: getBounds() while maximized would
      // persist the full-screen size as the restore size.
      const b = thisWin.isMaximized() && thisWin.getNormalBounds
        ? thisWin.getNormalBounds() : thisWin.getBounds();
      writeJSON('window.json', { ...b, maximized: thisWin.isMaximized() });
    } };
  const saveBounds = () => { clearTimeout(t); t = setTimeout(flushBounds, 400); };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.on('maximize', flushBounds); win.on('unmaximize', flushBounds);
  // Flush synchronously on close/quit: closing within the 400 ms
  // debounce used to lose the final position/size entirely.
  win.on('close', flushBounds);
  app.once('before-quit', flushBounds);
  win.on('close', e => {
    if (allowClose || !docDirty) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, { type: 'warning', title: 'Unsaved Changes',
      message: 'You have unsaved changes.', detail: 'Save before closing?',
      buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2 });
    if (choice === 1) { allowClose = true; win.close(); }
    else if (choice === 0) send('saveAndClose');
  });
  win.on('closed', () => { win = null; allowClose = false; docDirty = false;
    clearTimeout(t); t = null;
    // No host renderer = no collaboration session: do not leave the LAN
    // server (and its approval prompts) running behind a closed window
    // (macOS keeps the app alive after the last window closes).
    stopCollab(); });
}
const FILTERS = [{ name: 'Screenplays', extensions: ['scenarist', 'fountain', 'fdx', 'txt', 'json', 'highland', 'celtx', 'fadein', 'html'] },
                 { name: 'All Files', extensions: ['*'] }];
// One Buffer read, capped at 64 MB, returning only the representation the
// renderer needs for that format (content for text, base64 for binary
// imports/packages) instead of both copies of a potentially huge file.
// Shape stays { path, content, base64 } with '' for the omitted side.
const BINARY_OPEN_EXTS = new Set(['highland', 'celtx', 'fadein', 'html', 'htm', 'zip', 'docx', 'scenarist']);
function readFilePayload(p) {
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error('Not a file.');
  if (st.size > MAX_READ_BYTES) throw new Error('File is too large to open (max 64 MB).');
  const buf = readFileCappedSync(p, MAX_READ_BYTES);
  if (!buf) throw new Error('File is too large to open (max 64 MB).');
  const ext = path.extname(p).slice(1).toLowerCase();
  // Unknown extension (All Files): sniff for NUL bytes like a text check.
  const binary = BINARY_OPEN_EXTS.has(ext) ||
    (!['fountain', 'fdx', 'txt', 'json', 'md'].includes(ext) &&
     buf.subarray(0, 8192).includes(0));
  return binary
    ? { path: p, content: '', base64: buf.toString('base64') }
    : { path: p, content: buf.toString('utf8'), base64: '' };
}

/* Save-As extension validation: the chosen filename must carry an
   extension the dialog actually offered (and that this app writes in
   that kind) — typing "evil.exe"/"script.bat" into an export dialog,
   or a .scenarist name for fountain text, must not produce that file.
   A missing extension gets the first offered one appended (macOS
   dialogs do not always append it); a wrong one re-prompts. */
function allowedSaveExts(filters, kind) {
  const global = kind === 'binary' ? BINARY_WRITE_EXTS : TEXT_WRITE_EXTS;
  const offered = new Set();
  for (const f of filters || [])
    for (const ext of f.extensions || [])
      if (ext !== '*' && global.has(ext.toLowerCase())) offered.add(ext.toLowerCase());
  return offered.size ? offered : new Set(global);
}
async function showValidatedSaveDialog({ title, defaultName, filters, kind,
  showOverwriteConfirmation = true }) {
  const allowed = allowedSaveExts(filters, kind);
  let name = defaultName;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await dialog.showSaveDialog(win, { title, defaultPath: name,
      filters, showOverwriteConfirmation });
    if (r.canceled || !r.filePath) return null;
    const ext = path.extname(r.filePath).slice(1).toLowerCase();
    if (allowed.has(ext)) return { filePath: r.filePath };
    if (!ext) return { filePath: r.filePath.replace(/[. ]+$/, '') + '.' + [...allowed][0] };
    const ro = appLanguage === 'ro';
    await dialog.showMessageBox(win, { type: 'warning',
      title: ro ? 'Extensie nepermisă' : 'Extension not allowed',
      message: ro
        ? 'Fișierul trebuie să aibă una dintre extensiile: ' + [...allowed].join(', ') + '.'
        : 'The file must use one of these extensions: ' + [...allowed].join(', ') + '.',
      buttons: ['OK'], defaultId: 0, noLink: true });
    name = checkDefaultName(path.basename(r.filePath)) || name;
  }
  return null;
}
ipcMain.handle('dialog:open', async e => { assertSender(e);
  const r = await dialog.showOpenDialog(win, { title: 'Open Screenplay', properties: ['openFile'], filters: FILTERS });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  const ext = path.extname(p).slice(1).toLowerCase();
  if (!OPENABLE_EXTS.has(ext) && ext !== 'docx')
    throw new Error('Unsupported file type: .' + (ext || '(none)'));
  const payload = readFilePayload(p); addRecent(p, 'write');
  return payload;
});
ipcMain.handle('file:openPath', async (e, p) => { assertSender(e); checkPathArg(p);
  // Unexpired read/write grant required (Recent restored at startup is
  // read-granted; an .html import queued from argv likewise). A bare
  // Recent listing whose grant expired is not enough.
  if (!approvedPaths.has(p) || !hasApprovedPath(p, ['read', 'write', 'sync']))
    throw new Error('File is not in Recent.');
  const resolved = path.resolve(p);
  const ext = path.extname(resolved).slice(1).toLowerCase();
  if (!OPENABLE_EXTS.has(ext) && ext !== 'docx')
    throw new Error('Unsupported file type: .' + (ext || '(none)'));
  // Symlink containment: a Recent/approved path swapped for a symlink
  // must not silently read outside its folder (or into a file type
  // this app never opens). Same-folder targets and individually
  // approved targets pass; anything else needs a native confirm
  // naming the real target. Inside an approved sync folder the
  // containment check is absolute (no confirm override).
  if (!containedInApprovedFolder(resolved))
    throw new Error('File resolves outside its approved folder.');
  let real = null;
  try { real = fs.realpathSync(resolved); } catch { /* read below errors */ }
  if (real && real !== resolved) {
    const realExt = path.extname(real).slice(1).toLowerCase();
    if (!OPENABLE_EXTS.has(realExt) && realExt !== 'docx')
      throw new Error('Unsupported file type: .' + (realExt || '(none)'));
    if (!isInsideFolder(real, path.dirname(resolved))
        && !hasApprovedPath(real, ['read', 'write', 'sync'])) {
      const ro = appLanguage === 'ro';
      const r = await dialog.showMessageBox(win, { type: 'warning',
        title: ro ? 'Deschide fișierul legat?' : 'Open linked file?',
        message: ro ? 'Acest fișier este o legătură către alt folder.'
                    : 'This file is a link to another folder.',
        detail: resolved + '\n-> ' + real,
        buttons: ro ? ['Deschide', 'Anulează'] : ['Open', 'Cancel'],
        defaultId: 1, cancelId: 1, noLink: true });
      if (r.response !== 0) throw new Error('Open cancelled.');
    }
  }
  const payload = readFilePayload(p);
  approvePath(p, 'write'); // opened by the user: writable, sliding TTL
  return payload;
});
ipcMain.handle('dialog:save', async (e, opts = {}) => { assertSender(e);
  const { defaultName, content, contentByExt, filters } = opts || {};
  checkText(content); const name = checkDefaultName(defaultName); const flt = checkFilters(filters);
  if (contentByExt && typeof contentByExt === 'object') {
    const entries = Object.entries(contentByExt);
    if (entries.length > 32) throw new Error('Too many content variants.');
    for (const [, v] of entries) checkText(v);
  }
  const r = await showValidatedSaveDialog(
    { title: 'Save', defaultName: name, filters: flt, kind: 'text',
      showOverwriteConfirmation: true });
  if (!r || !r.filePath) return null;
  const ext = path.extname(r.filePath).slice(1).toLowerCase();
  const body = contentByExt && typeof contentByExt[ext] === 'string' ? contentByExt[ext] : content;
  atomicWriteFileSync(r.filePath, body); addRecent(r.filePath);
  return r.filePath;
});
ipcMain.handle('file:write', async (e, opts = {}) => { assertSender(e);
  const { filePath, content } = opts || {};
  checkPathArg(filePath); checkText(content);
  if (isWritableApprovedPath(filePath, 'text')) {
    atomicWriteFileSync(filePath, content); addRecent(filePath, 'write');
    return filePath;
  }
  // Unapproved/expired path (grant lapsed, file moved, currentPath
  // restored from a previous session): fall back to a native Save-As
  // instead of failing the save outright. The returned path is the
  // one actually written; cancelling returns null.
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const filters = TEXT_WRITE_EXTS.has(ext)
    ? [{ name: ext.toUpperCase() + ' file', extensions: [ext] }]
    : [{ name: 'Fountain screenplay', extensions: ['fountain'] }];
  const r = await showValidatedSaveDialog({ title: 'Save As',
    defaultName: checkDefaultName(path.basename(filePath)), filters, kind: 'text' });
  if (!r || !r.filePath) return null;
  const dest = r.filePath;
  atomicWriteFileSync(dest, content); addRecent(dest, 'write');
  return dest;
});
ipcMain.handle('dialog:saveBinary', async (e, opts = {}) => { assertSender(e);
  const { defaultName, base64, filters } = opts || {};
  checkBase64(base64); const name = checkDefaultName(defaultName); const flt = checkFilters(filters);
  const r = await showValidatedSaveDialog(
    { title: 'Save', defaultName: name, filters: flt, kind: 'binary' });
  if (!r || !r.filePath) return null;
  atomicWriteFileSync(r.filePath, Buffer.from(base64, 'base64')); addRecent(r.filePath);
  return r.filePath;
});
ipcMain.handle('file:writeBinary', async (e, opts = {}) => { assertSender(e);
  const { filePath, base64 } = opts || {};
  checkPathArg(filePath); checkBase64(base64);
  if (isWritableApprovedPath(filePath, 'binary')) {
    atomicWriteFileSync(filePath, Buffer.from(base64, 'base64'));
    addRecent(filePath, 'write');
    return filePath;
  }
  // Same Save-As fallback as file:write (see above).
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const filters = BINARY_WRITE_EXTS.has(ext)
    ? [{ name: ext.toUpperCase() + ' file', extensions: [ext] }]
    : [{ name: 'Scenarist project', extensions: ['scenarist'] }];
  const r = await showValidatedSaveDialog({ title: 'Save As',
    defaultName: checkDefaultName(path.basename(filePath)), filters, kind: 'binary' });
  if (!r || !r.filePath) return null;
  const dest = r.filePath;
  atomicWriteFileSync(dest, Buffer.from(base64, 'base64')); addRecent(dest, 'write');
  return dest;
});
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
// Returns { dataUrl, size, name }, null if cancelled, or { error } if > 8 MB (renderer toasts it).
ipcMain.handle('dialog:image', async e => { assertSender(e);
  const r = await dialog.showOpenDialog(win, { title: 'Choose Image', properties: ['openFile'],
    filters: [{ name: 'Images', extensions: Object.keys(IMAGE_MIME) }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  // Stat before reading: never load an oversized file just to reject it.
  const size = fs.statSync(p).size;
  if (size > IMAGE_MAX_BYTES)
    return { error: 'Image is too large (' + (size / 1048576).toFixed(1) + ' MB); maximum is 8 MB.' };
  const buf = readFileCappedSync(p, IMAGE_MAX_BYTES);
  if (!buf) return { error: 'Image is too large; maximum is 8 MB.' };
  const ext = path.extname(p).slice(1).toLowerCase();
  return { dataUrl: 'data:' + (IMAGE_MIME[ext] || 'application/octet-stream') + ';base64,' + buf.toString('base64'),
           size: buf.length, name: path.basename(p) };
});
ipcMain.on('doc:state', (e, s) => { try { assertSender(e); } catch { return; }
  docDirty = !!(s && typeof s === 'object' && s.dirty);
  const name = stripControls(s && typeof s.name === 'string' ? s.name : '', 200).trim() || 'Untitled';
  if (win && !win.isDestroyed()) win.setTitle((docDirty ? '\u25CF ' : '') + name + ' \u2014 Scenarist'); });
ipcMain.on('dict:add', (e, word) => { try { assertSender(e); } catch { return; }
  // One dictionary word: no whitespace/controls, bounded length.
  if (typeof word !== 'string') return;
  const w = word.trim();
  if (!w || w.length > 64 || /[\s\u0000-\u001f\u007f]/.test(w)) return;
  try { if (win) win.webContents.session.addWordToSpellCheckerDictionary(w); } catch { /* non-fatal */ }
});
ipcMain.on('app:closeNow', e => { try { assertSender(e); } catch { return; }
  allowClose = true; if (win) win.close(); });
// Renderer -> native menu language (preload: window.api.setLanguage).
ipcMain.on('app:setLanguage', (e, lang) => { try { assertSender(e); } catch { return; }
  if (lang === 'ro' || lang === 'en') setAppLanguage(lang); });
ipcMain.handle('app:getLanguage', async e => { assertSender(e); return appLanguage; });

// ---- P4: sync folder -------------------------------------------------------
// pickFolder() -> approved folder path | null (persisted in sync.json).
// syncFolder() -> saved folder path | null.
// syncStat(p) -> { exists:true, mtimeMs, size, hash } | { exists:false }
//   (approved folder / approved path only, like file:write).
// syncRead(p) -> { content, hash, mtimeMs } | null (approved only).
// syncWrite(folder, filename, content) -> { path, hash, mtimeMs };
//   folder must be approved, filename is reduced to its basename.
ipcMain.handle('sync:pickFolder', async e => { assertSender(e);
  const r = await dialog.showOpenDialog(win, { title: 'Choose Sync Folder',
    properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return approveSyncFolder(r.filePaths[0], true);
});
ipcMain.handle('sync:folder', async e => { assertSender(e); return savedSyncFolder; });
ipcMain.handle('sync:stat', async (e, filePath) => { assertSender(e); checkPathArg(filePath);
  if (!isApprovedFile(filePath)) throw new Error('Path was not chosen by the user.');
  const p = path.resolve(filePath);
  let st; try { st = fs.statSync(p); } catch { return { exists: false }; }
  if (!st.isFile()) return { exists: false };
  // A planted oversized file in the sync folder must not be loaded/hashed.
  if (st.size > MAX_TEXT_BYTES)
    return { exists: true, mtimeMs: st.mtimeMs, size: st.size, hash: null, tooLarge: true };
  const buf = readFileCappedSync(p, MAX_TEXT_BYTES);
  if (!buf) return { exists: true, mtimeMs: st.mtimeMs, size: st.size, hash: null, tooLarge: true };
  return { exists: true, mtimeMs: st.mtimeMs, size: st.size, hash: sha256(buf) };
});
ipcMain.handle('sync:read', async (e, filePath) => { assertSender(e);
  if (typeof filePath !== 'string' || filePath.length > MAX_PATH_CHARS) return null;
  if (!isApprovedFile(filePath)) return null;
  const p = path.resolve(filePath);
  try {
    const st = fs.statSync(p); if (!st.isFile() || st.size > MAX_TEXT_BYTES) return null;
    const buf = readFileCappedSync(p, MAX_TEXT_BYTES);
    if (!buf) return null;
    return { content: buf.toString('utf8'), hash: sha256(buf), mtimeMs: st.mtimeMs };
  } catch { return null; }
});
ipcMain.handle('sync:write', async (e, opts = {}) => { assertSender(e);
  const { folder, filename, content } = opts || {};
  checkText(content, 'Sync content');
  if (typeof filename !== 'string' || filename.length > MAX_NAME_CHARS)
    throw new Error('Invalid filename.');
  if (typeof folder !== 'string' || !folder) throw new Error('Sync folder was not chosen by the user.');
  const dir = path.resolve(folder);
  // Only a folder grant counts here: an individually approved FILE path
  // must not double as a writable sync directory.
  const approved = approvedFolders.has(dir)
    || [...approvedFolders].some(f => isInsideFolder(dir, f));
  if (!approved) throw new Error('Sync folder was not chosen by the user.');
  // A subfolder of the approved folder that is a symlink to elsewhere is
  // not approved: the directory itself must resolve inside the folder
  // (the approved folder itself may be a symlink the user picked).
  if (!approvedFolders.has(dir) && !containedInApprovedFolder(dir))
    throw new Error('Sync folder was not chosen by the user.');
  const base = path.basename(String(filename || '').replace(/\0/g, ''));
  if (!base || base === '.' || base === '..') throw new Error('Invalid filename.');
  const dest = path.join(dir, base);
  if (dest === dir || !isInsideFolder(dest, dir)) throw new Error('Invalid filename.');
  fs.mkdirSync(dir, { recursive: true });
  // Never write through a symlink in the sync folder: replace the link
  // with a regular file so the bytes always land inside the folder.
  try { if (fs.lstatSync(dest).isSymbolicLink()) fs.unlinkSync(dest); }
  catch { /* dest does not exist yet */ }
  // Never clobber an existing oversized file we could not have written
  // ourselves (sync:read returns null for it, so the renderer cannot have
  // seen its contents before deciding to overwrite).
  try { const st = fs.statSync(dest);
    if (st.isFile() && st.size > MAX_TEXT_BYTES)
      throw new Error('Existing sync file is too large; refusing to overwrite it.');
  } catch (err) { if (err && /too large/.test(err.message)) throw err; }
  const buf = Buffer.from(content, 'utf8');
  atomicWriteFileSync(dest, buf, { followSymlink: false }); approvePath(dest, 'sync');
  syncApprovedPaths.add(dest);
  return { path: dest, hash: sha256(buf), mtimeMs: fs.statSync(dest).mtimeMs };
});

// ---- P4: auto-update -------------------------------------------------------
// HTTPS only — feed, download and every redirect. (A plain-http feed would
// let anyone on the network substitute the installer the user then runs.)
// Feed JSON: { version, url, notes, sha256 }. A sha256 is REQUIRED to
// download (check may report a version without one, download may not
// run unverified); it is verified before the file is kept;
// the renderer only passes the URL, so the expected hash from the last
// successful check is remembered here and matched by URL (a future
// renderer may also pass it explicitly: downloadUpdate(url, sha256)).
// Downloads are capped at 300 MB and aborted (partial file deleted) past it.
const UPDATE_MAX_BYTES = 300 * 1024 * 1024;
let lastUpdateFeed = null; // { url, sha256, version, feedUrl, expiresAt }
let lastDownloadedUpdate = null; // sha256-verified installer path
let lastDownloadedUpdateSha256 = null; // its verified digest, for re-hash
let activeUpdateDownload = null; // download token {cancelled, req, res, out, partPath}
let updateDownloadInFlight = false; // parallel-download guard (set pre-await)
let updateCheckInFlight = false; // parallel checks race lastUpdateFeed
let updateInstallInFlight = false; // launch/install-silent double-click guard
const UPDATE_FEED_TTL_MS = 30 * 60 * 1000; // download must follow its check
// The verified installer sits in Downloads, mutable by anything with
// filesystem access (and formerly renderer-writable via approvedPaths).
// Re-hash immediately before launch/spawn; a mismatch revokes it.
function hashFileCappedSync(file, maxBytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const hash = crypto.createHash('sha256'); let total = 0;
    for (;;) {
      const buf = Buffer.alloc(1024 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      total += n; if (total > maxBytes) return null;
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}
function verifyDownloadedUpdate(p) {
  if (!lastDownloadedUpdate || !lastDownloadedUpdateSha256
      || p !== lastDownloadedUpdate) return 'not-verified';
  let digest = null;
  try { digest = hashFileCappedSync(lastDownloadedUpdate, UPDATE_MAX_BYTES); }
  catch { digest = null; }
  if (digest !== lastDownloadedUpdateSha256) {
    appendUpdateLog('installer re-hash FAILED (changed since download); refusing to launch');
    lastDownloadedUpdate = null; lastDownloadedUpdateSha256 = null;
    return 'sha256-mismatch';
  }
  return 'ok';
}
function fetchFollowing(urlString, { timeoutMs = 10000, maxRedirects = 5, onRequest = null } = {}) {
  return new Promise((resolve, reject) => {
    const attempt = (u, left) => {
      let parsed; try { parsed = new URL(u); } catch { reject(new Error('bad-url')); return; }
      if (parsed.protocol !== 'https:') { reject(new Error('https-required')); return; }
      if (parsed.username || parsed.password) { reject(new Error('bad-url')); return; }
      const req = https.get(parsed, { headers: {
        'User-Agent': 'Scenarist/' + app.getVersion(), Accept: 'application/json, */*' } }, res => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (left <= 0) { reject(new Error('too-many-redirects')); return; }
          let next; try { next = new URL(res.headers.location, parsed); }
          catch { reject(new Error('bad-redirect')); return; }
          if (next.protocol !== 'https:') { reject(new Error('https-required')); return; }
          if (next.username || next.password) { reject(new Error('bad-url')); return; }
          attempt(next.toString(), left - 1); return;
        }
        resolve(res);
      });
      if (onRequest) onRequest(req);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    };
    attempt(String(urlString), maxRedirects);
  });
}
const isSha256Hex = v => typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v.trim());
ipcMain.handle('update:check', async (e, feedUrl) => { assertSender(e);
  const current = app.getVersion();
  if (updateCheckInFlight) return { ok: false, error: 'check-in-progress', current };
  updateCheckInFlight = true;
  try { return await checkUpdateFeed(feedUrl, current); }
  finally { updateCheckInFlight = false; }
});
async function checkUpdateFeed(feedUrl, current) {
  // A new check invalidates the previous feed binding immediately:
  // if this check fails (bad/hostile/changed feed URL), the old feed
  // must not stay downloadable for the rest of its TTL.
  lastUpdateFeed = null;
  if (typeof feedUrl !== 'string' || feedUrl.length > MAX_URL_CHARS || !feedUrl.trim())
    return { ok: false, error: feedUrl ? 'bad-feed' : 'no-feed', current };
  let feedParsed; try { feedParsed = new URL(String(feedUrl).trim()); }
  catch { return { ok: false, error: 'bad-feed', current }; }
  if (feedParsed.protocol !== 'https:')
    return { ok: false, error: 'https-required', current };
  let res;
  try { res = await fetchFollowing(feedParsed.toString(), { timeoutMs: 10000 }); }
  catch (e) {
    return { ok: false, error: (e && e.message) === 'https-required' ? 'https-required' : 'fetch-failed', current };
  }
  if (res.statusCode !== 200) { res.resume(); return { ok: false, error: 'fetch-failed', current }; }
  const chunks = []; let size = 0;
  try {
    for await (const chunk of res) {
      size += chunk.length; if (size > 1024 * 1024) throw new Error('too-large');
      chunks.push(chunk);
    }
  } catch { return { ok: false, error: 'fetch-failed', current }; }
  const body = Buffer.concat(chunks, size).toString('utf8');
  let feed; try { feed = JSON.parse(body); } catch { return { ok: false, error: 'bad-feed', current }; }
  // Version must be a plain release number: it is compared, shown,
  // remembered as the attempted/dismissed key and interpolated into
  // the manual-download release URL, so free-form feed text (a stale
  // or hostile feed saying "9999" / "2.5.0-beta/../x") is a bad feed,
  // not an update. Credential-bearing URLs are rejected here too, not
  // only at download time, so check never reports an unusable update.
  if (!feed || typeof feed.version !== 'string'
      || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(feed.version)
      || typeof feed.url !== 'string' || !feed.url || feed.url.length > MAX_URL_CHARS)
    return { ok: false, error: 'bad-feed', current };
  let dlParsed; try { dlParsed = new URL(feed.url); }
  catch { return { ok: false, error: 'bad-feed', current }; }
  if (dlParsed.protocol !== 'https:')
    return { ok: false, error: 'https-required', current };
  if (dlParsed.username || dlParsed.password || feedParsed.username || feedParsed.password)
    return { ok: false, error: 'bad-feed', current };
  if (feed.sha256 !== undefined && !isSha256Hex(feed.sha256))
    return { ok: false, error: 'bad-feed', current };
  const sha = isSha256Hex(feed.sha256) ? feed.sha256.trim().toLowerCase() : null;
  const notes = typeof feed.notes === 'string' ? feed.notes.slice(0, 10000) : '';
  // Platform gate (main side): never offer an installer this OS cannot
  // run. The version is still reported (manual-download link in the
  // renderer), but with no download URL/hash to act on, and the feed
  // is NOT remembered as downloadable.
  let dlExt = '';
  try { dlExt = path.posix.extname(new URL(feed.url).pathname).toLowerCase(); }
  catch { dlExt = ''; }
  if (!installerExtForPlatform(dlExt)) {
    lastUpdateFeed = null;
    return { ok: true, current, latest: feed.version, url: '', sha256: null,
             notes, unsupportedPlatform: true };
  }
  lastUpdateFeed = { url: feed.url, sha256: sha, version: feed.version,
    feedUrl: feedParsed.toString(), expiresAt: Date.now() + UPDATE_FEED_TTL_MS };
  return { ok: true, current, latest: feed.version, url: feed.url, sha256: sha, notes };
}
ipcMain.handle('update:download', async (e, url, expectedSha256) => { assertSender(e);
  // One download at a time: parallel calls used to race dest selection,
  // activeUpdateDownload/cancel, and lastDownloadedUpdate. The flag and
  // the cancel token are set synchronously, before any await, so
  // update:cancel works from the first moment (even before the fetch
  // or the native confirm below has produced a response to destroy).
  if (updateDownloadInFlight) return { error: 'download-in-progress' };
  updateDownloadInFlight = true;
  const token = { cancelled: false, req: null, res: null, out: null,
    partPath: null, dest: null };
  activeUpdateDownload = token;
  try { return await downloadUpdate(e, url, expectedSha256, token); }
  finally { updateDownloadInFlight = false;
    if (activeUpdateDownload === token) activeUpdateDownload = null;
    cleanupUpdatePart(token);
  }
});
// Installer types this platform can actually use. A Windows .exe feed
// must never be offered (let alone downloaded) on macOS/Linux, and a
// .dmg/.deb must never be offered on Windows.
const INSTALLER_EXTS = ['.exe', '.msi', '.dmg', '.pkg', '.appimage', '.deb', '.rpm'];
const PLATFORM_INSTALLER_EXTS = { win32: INSTALLER_EXTS.slice(0, 2),
  darwin: INSTALLER_EXTS.slice(2, 4), linux: INSTALLER_EXTS.slice(4) };
function installerExtForPlatform(ext) {
  return (PLATFORM_INSTALLER_EXTS[process.platform] || []).includes(ext);
}
/* Delete a partial (.part) download; never the verified final file. */
function cleanupUpdatePart(token) {
  if (!token || !token.partPath) return;
  const part = token.partPath; token.partPath = null;
  try { fs.unlinkSync(part); } catch { /* already renamed/gone */ }
}
async function downloadUpdate(e, url, expectedSha256, token) {
  if (url && typeof url === 'object') {
    expectedSha256 = expectedSha256 || url.sha256; url = url.url;
  }
  if (typeof url !== 'string' || !url || url.length > MAX_URL_CHARS) return { error: 'bad-url' };
  let parsed; try { parsed = new URL(url); } catch { return { error: 'bad-url' }; }
  if (parsed.protocol !== 'https:') return { error: 'https-required' };
  if (parsed.username || parsed.password) return { error: 'bad-url' };
  /* Feed-bound hash ONLY: a renderer-supplied sha256 is rejected
     outright (preload no longer forwards one). The expected digest
     must come from main's own last update:check of a feed, for this
     exact URL, and that check must still be fresh. A compromised
     renderer therefore cannot point the downloader at an arbitrary
     HTTPS file with a hash it computed itself. */
  if (expectedSha256 !== undefined && expectedSha256 !== null && expectedSha256 !== '')
    return { error: 'renderer-sha256-rejected' };
  const feed = lastUpdateFeed;
  if (!feed || feed.url !== url) return { error: 'feed-check-required' };
  if (Date.now() > feed.expiresAt) { lastUpdateFeed = null;
    return { error: 'feed-check-expired' }; }
  const expected = feed.sha256;
  if (!expected) return { error: 'sha256-required' };
  let base = '';
  try {
    base = decodeURIComponent(path.posix.basename(parsed.pathname))
      .replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  } catch { base = ''; }
  const ext = path.extname(base).toLowerCase();
  if (!base || !installerExtForPlatform(ext))
    return { error: 'bad-installer-type' };
  const stem = base.slice(0, -ext.length);
  if (!stem) return { error: 'bad-installer-type' };
  if (token.cancelled) return { error: 'cancelled' };
  /* Native confirm, bound to the feed main actually fetched: the feed
     URL itself comes from renderer settings, so feed-binding alone
     does not prove the user wanted THIS host/version. Default is
     Cancel; the dialog names version, host and digest prefix. */
  const ro = appLanguage === 'ro';
  const confirm = await dialog.showMessageBox(win, { type: 'question',
    title: ro ? 'Descarcă actualizarea?' : 'Download update?',
    message: (ro ? 'Scenarist ' : 'Scenarist ') + feed.version
      + (ro ? ' de la ' : ' from ') + parsed.host,
    detail: (ro ? 'Fișier: ' : 'File: ') + base
      + '\nsha256: ' + expected.slice(0, 16) + '…'
      + (ro ? '\nDescărcarea este verificată cu această amprentă înainte de instalare.'
            : '\nThe download is verified against this fingerprint before installing.'),
    buttons: ro ? ['Descarcă', 'Anulează'] : ['Download', 'Cancel'],
    defaultId: 1, cancelId: 1, noLink: true });
  if (confirm.response !== 0 || token.cancelled) return { error: 'cancelled' };
  // The feed may have been replaced/expired while the dialog was up.
  if (lastUpdateFeed !== feed || Date.now() > feed.expiresAt)
    return { error: 'feed-check-expired' };
  const dir = app.getPath('downloads');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* write below will surface it */ }
  // Clean stale partials of this installer from a crashed download.
  try {
    for (const name of fs.readdirSync(dir))
      if (name.startsWith(stem) && name.endsWith(ext + '.part'))
        try { fs.unlinkSync(path.join(dir, name)); } catch { /* in use */ }
  } catch { /* Downloads unreadable: O_EXCL below surfaces it */ }
  let res;
  try {
    res = await fetchFollowing(url, { timeoutMs: 120000,
      onRequest: req => { token.req = req;
        if (token.cancelled) req.destroy(new Error('cancelled')); } });
  } catch (err) {
    return { error: token.cancelled ? 'cancelled'
      : String((err && err.message) || err) };
  }
  token.res = res;
  if (token.cancelled) { res.destroy(); return { error: 'cancelled' }; }
  if (res.statusCode !== 200) { res.resume(); return { error: 'http-' + res.statusCode }; }
  const declared = Number(res.headers['content-length']);
  if (Number.isFinite(declared) && declared > UPDATE_MAX_BYTES) {
    res.destroy(); return { error: 'too-large' };
  }
  /* Download to <final>.part (O_EXCL fresh name, symlink-safe), verify
     the hash, then rename to the final installer name. A partial or
     unverified payload never sits in Downloads under an executable
     name, and cleanup only ever unlinks the .part. */
  let outFd = null;
  for (let i = 0; i < 1000 && outFd === null; i++) {
    const candidate = path.join(dir, (i ? stem + '-' + i : stem) + ext + '.part');
    try { outFd = fs.openSync(candidate, 'wx', 0o600); token.partPath = candidate; }
    catch (err) { if (err.code !== 'EEXIST') { res.destroy();
      return { error: String(err.message || err) }; } }
  }
  if (outFd === null) { res.destroy(); return { error: 'no-fresh-filename' }; }
  let received = 0;
  const hash = crypto.createHash('sha256');
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(token.partPath, { fd: outFd, autoClose: true });
      token.out = out;
      let settled = false;
      const fail = err => { if (settled) return; settled = true;
        try { res.destroy(); } catch { /* already gone */ }
        if (out.closed) reject(err);
        else { out.once('close', () => reject(err)); try { out.destroy(); } catch { reject(err); } } };
      let lastProgressAt = 0;
      res.on('data', chunk => {
        if (token.cancelled) { fail(new Error('cancelled')); return; }
        received += chunk.length;
        if (received > UPDATE_MAX_BYTES) { fail(new Error('too-large')); return; }
        hash.update(chunk);
        const now = Date.now();
        if (now - lastProgressAt > 100 || received === declared) {
          lastProgressAt = now;
          try { e.sender.send('update:progress', { phase: 'downloading',
            received, total: Number.isFinite(declared) ? declared : 0,
            percent: Number.isFinite(declared) && declared > 0
              ? Math.min(100, Math.round(received / declared * 100)) : null }); }
          catch { /* window gone */ }
        }
      });
      res.on('error', fail); out.on('error', fail);
      out.on('finish', () => { if (!settled) { settled = true; resolve(); } });
      res.pipe(out);
    });
  } catch (err) {
    cleanupUpdatePart(token);
    return { error: token.cancelled ? 'cancelled'
      : String((err && err.message) || err) };
  }
  if (token.cancelled) { cleanupUpdatePart(token); return { error: 'cancelled' }; }
  try { e.sender.send('update:progress', { phase: 'verifying',
    received, total: received, percent: 100 }); } catch { /* gone */ }
  const digest = hash.digest('hex');
  if (digest !== expected) {
    cleanupUpdatePart(token);
    return { error: 'sha256-mismatch' };
  }
  // Claim a fresh final name with linkSync (fails if it exists, unlike
  // rename which would replace): an existing file or planted symlink
  // in Downloads is never overwritten/followed.
  let dest = null;
  for (let i = 0; i < 1000 && !dest; i++) {
    const candidate = path.join(dir, (i ? stem + '-' + i : stem) + ext);
    try { fs.linkSync(token.partPath, candidate); dest = candidate; }
    catch (err) { if (err.code !== 'EEXIST') { cleanupUpdatePart(token);
      return { error: String((err && err.message) || err) }; } }
  }
  if (!dest) { cleanupUpdatePart(token); return { error: 'no-fresh-filename' }; }
  token.dest = dest;
  cleanupUpdatePart(token); // removes the .part name; dest keeps the inode
  // Superseded verified installer from an earlier download: remove it
  // so Downloads does not accumulate stale installers.
  if (lastDownloadedUpdate && lastDownloadedUpdate !== dest)
    try { fs.unlinkSync(lastDownloadedUpdate); } catch { /* already gone */ }
  // Do NOT approvedPaths.add(dest): that made the verified installer
  // renderer-writable via file:write between download and launch.
  lastDownloadedUpdate = dest;
  lastDownloadedUpdateSha256 = digest;
  return { path: dest, sha256: digest, size: received };
}

ipcMain.handle('update:launch', async (e, p) => { assertSender(e);
  if (updateInstallInFlight) return { error: 'install-in-progress' };
  updateInstallInFlight = true;
  try {
    // Only the sha256-verified installer from update:download may launch,
    // re-hashed now in case the file changed since verification.
    const verdict = verifyDownloadedUpdate(p);
    if (verdict !== 'ok') return { error: verdict };
    const err = await shell.openPath(lastDownloadedUpdate);
    return err ? { error: err } : { ok: true };
  } finally { updateInstallInFlight = false; }
});

ipcMain.handle('app:openExternal', async (e, url) => { assertSender(e);
  if (!/^https:\/\/github\.com\/FredyIBBI\/scenarist(\/|$)/.test(String(url || '')))
    return { error: 'not-allowed' };
  await shell.openExternal(url); return { ok: true };
});
ipcMain.handle('update:cancel', async (e) => { assertSender(e);
  // Works from the moment the download IPC started (token exists
  // before confirm/fetch), not only once bytes are flowing.
  if (!activeUpdateDownload && !updateDownloadInFlight) return { ok: false };
  const token = activeUpdateDownload;
  if (token) {
    token.cancelled = true;
    try { if (token.req) token.req.destroy(new Error('cancelled')); } catch { /* gone */ }
    try { if (token.res) token.res.destroy(new Error('cancelled')); } catch { /* gone */ }
  }
  return { ok: true };
});

/* Silent in-app update v2.4.8 (Fredy: STILL broken after v2.4.6).
   Root causes of the old design: (1) a hidden PowerShell helper spawned
   by an unsigned app is exactly what Windows ASR/antivirus blocks, and
   stdio:'ignore' meant its failure was invisible; (2) it relaunched
   process.execPath — if Fredy ran the portable exe, the installer
   updated %LOCALAPPDATA%\Programs\Scenarist and the helper restarted
   the OLD portable copy, prompting again (the loop); (3) update.log
   was only written after the installer ran, so a blocked helper left
   no diagnostics at all.
   New design: NO PowerShell, NO helper script. We spawn the verified
   NSIS installer directly with /S and an explicit /D=<target dir>
   (the folder of the running exe when it is an installed copy, else
   the standard per-user install dir), then quit. The installer itself
   (.onInit, silent only) waits for Scenarist.exe to exit, installs,
   logs every step to %APPDATA%\Scenarist\update.log and relaunches
   $INSTDIR\Scenarist.exe — always the NEW binary. Preflight is logged
   synchronously here before spawning; a spawn failure does NOT quit
   the app and returns the log path so the dialog can show it and
   offer the visible wizard instead. Never loops. */
function updateLogPath() { return path.join(app.getPath('userData'), 'update.log'); }
function appendUpdateLog(line) {
  try { fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.appendFileSync(updateLogPath(),
      new Date().toISOString() + ' ' + line + '\n'); } catch { /* best effort */ }
}
ipcMain.handle('update:diagnostics', async (e) => { assertSender(e);
  let tail = '';
  try { const raw = fs.readFileSync(updateLogPath(), 'utf8');
    tail = raw.slice(-4000); } catch { /* no log yet */ }
  return { logPath: updateLogPath(), tail, exe: process.execPath,
    version: app.getVersion(), platform: process.platform };
});
ipcMain.handle('update:install-silent', async (e, p) => { assertSender(e);
  if (updateInstallInFlight)
    return { error: 'install-in-progress', logPath: updateLogPath() };
  updateInstallInFlight = true;
  try { return await installUpdateSilent(p); }
  finally { updateInstallInFlight = false; }
});
async function installUpdateSilent(p) {
  const verdict = verifyDownloadedUpdate(p);
  if (verdict !== 'ok') return { error: verdict, logPath: updateLogPath() };
  if (process.platform !== 'win32') {
    const err = await shell.openPath(lastDownloadedUpdate);
    return err ? { error: err, logPath: updateLogPath() }
               : { ok: true, silent: false, logPath: updateLogPath() };
  }
  // The /S /D= spawn below is NSIS-only. downloadUpdate accepts other
  // installer types (.msi/.dmg/.deb…) for the wizard/manual path, but
  // spawning one of those with NSIS switches would fail obscurely (or
  // open the wrong handler) after the app quits — refuse up front.
  if (!/\.exe$/i.test(lastDownloadedUpdate)) {
    appendUpdateLog('silent install refused: not an .exe installer: ' +
      lastDownloadedUpdate);
    return { error: 'bad-installer-type', logPath: updateLogPath(),
      installer: lastDownloadedUpdate };
  }
  const exeDir = path.dirname(process.execPath);
  const installedHere = fs.existsSync(path.join(exeDir, 'Uninstall.exe'));
  const targetDir = installedHere ? exeDir
    : path.join(process.env.LOCALAPPDATA || exeDir, 'Programs', 'Scenarist');
  appendUpdateLog('preflight version=' + app.getVersion() +
    ' exe=' + process.execPath + ' installer=' + lastDownloadedUpdate +
    ' targetDir=' + targetDir + ' installedHere=' + installedHere);
  let child;
  try {
    /* /D must be the LAST argument and unquoted even with spaces
       (NSIS rule), hence windowsVerbatimArguments. */
    child = spawn(lastDownloadedUpdate, ['/S', '/D=' + targetDir],
      { detached: true, stdio: 'ignore', windowsHide: true,
        windowsVerbatimArguments: true });
  } catch (err) {
    appendUpdateLog('spawn failed: ' + String((err && err.message) || err));
    return { error: 'spawn-failed: ' + String((err && err.message) || err),
      logPath: updateLogPath(), installer: lastDownloadedUpdate };
  }
  const spawnError = await new Promise(resolve => {
    let done = false;
    child.once('error', err => { if (!done) { done = true; resolve(err); } });
    child.once('spawn', () => { if (!done) { done = true; resolve(null); } });
    setTimeout(() => { if (!done) { done = true; resolve(null); } }, 1500);
  });
  if (spawnError) {
    appendUpdateLog('spawn error: ' + String(spawnError.message || spawnError));
    return { error: 'spawn-failed: ' + String(spawnError.message || spawnError),
      logPath: updateLogPath(), installer: lastDownloadedUpdate };
  }
  appendUpdateLog('installer spawned pid=' + child.pid + ', quitting app');
  child.unref();
  allowClose = true;
  setTimeout(() => app.quit(), 300);
  return { ok: true, silent: true, logPath: updateLogPath(),
    targetDir, installer: lastDownloadedUpdate };
}

// ---- P4: LAN collaboration (RFC 6455 server, no deps) ----------------------
// Pure frame helpers (exported at the bottom for the standalone test).
// decodeFrames(buffer) -> { frames: [{ fin, opcode, masked, payload }], rest }
// Throws 'frame-too-large' when a header declares > 5 MB, before the payload
// has to arrive. Server frames are unmasked; client frames must be masked.
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const WS_MAX_PAYLOAD = 5 * 1024 * 1024;
function acceptKey(key) {
  return crypto.createHash('sha1').update(String(key) + WS_GUID).digest('base64');
}
function encodeFrame(payload, opcode = 1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length; let header;
  if (len < 126) { header = Buffer.alloc(2); header[1] = len; }
  else if (len <= 0xffff) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  header[0] = 0x80 | (opcode & 0x0f);
  return Buffer.concat([header, data]);
}
function decodeFrames(buffer) {
  const frames = []; let offset = 0;
  for (;;) {
    const remaining = buffer.length - offset;
    if (remaining < 2) break;
    const b0 = buffer[offset], b1 = buffer[offset + 1];
    const fin = !!(b0 & 0x80), rsv = b0 & 0x70, opcode = b0 & 0x0f, masked = !!(b1 & 0x80);
    let len = b1 & 0x7f, headerLen = 2;
    if (len === 126) {
      if (remaining < 4) break;
      len = buffer.readUInt16BE(offset + 2); headerLen = 4;
    } else if (len === 127) {
      if (remaining < 10) break;
      const big = buffer.readBigUInt64BE(offset + 2);
      if (big > BigInt(WS_MAX_PAYLOAD)) throw new Error('frame-too-large');
      len = Number(big); headerLen = 10;
    }
    if (len > WS_MAX_PAYLOAD) throw new Error('frame-too-large');
    const maskLen = masked ? 4 : 0;
    if (remaining < headerLen + maskLen + len) break;
    const payload = Buffer.from(
      buffer.subarray(offset + headerLen + maskLen, offset + headerLen + maskLen + len));
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    frames.push({ fin, rsv, opcode, masked, payload });
    offset += headerLen + maskLen + len;
  }
  return { frames, rest: Buffer.from(buffer.subarray(offset)) };
}
// Protocol: clients send JSON text only. A client message is broadcast to the
// other clients wrapped as { from: peerId, data } and forwarded to the host
// renderer as { type:'message', peerId, data }. Host messages (collabSend)
// go to clients verbatim as JSON; { to: peerId, data } targets one peer and
// delivers data verbatim. Join/leave/error go to the host renderer only.
//
// Admission (QA security fix): the LAN socket used to accept anyone who
// could reach the port and the host renderer immediately replied to their
// hello with the full document state. Now a peer is PENDING until admitted:
//   * token — host generates a random session token (returned to the host
//     renderer as collabInfo.token / joinCode 'ip:port#token'; the plain
//     code stays 'ip:port' for compatibility). A joiner presenting it —
//     as ?token= on the WebSocket URL, a { kind:'auth', token } message,
//     or a token field on hello — is admitted without a prompt. A wrong
//     token is rejected outright (no prompt to fatigue the host with).
//   * approval — the current renderer cannot carry a token (its join code
//     is validated as bare ip:port and its hello has no token field), so
//     tokenless peers trigger a native Allow/Deny dialog on the host
//     naming the peer. Nothing is disclosed before admission: pending
//     peers receive no broadcasts/targeted sends, their messages are
//     held in a small bounded queue and only delivered if admitted, and
//     peer-join is only reported to the host renderer on admission.
// Caps: 8 peers total, 90 s to be admitted, per-peer rate limit
// (300 messages / 8 MB per 10 s) — excess closes the peer (1008).
const COLLAB_MAX_CLIENTS = 8;
const COLLAB_PENDING_TIMEOUT_MS = 90 * 1000;
const COLLAB_QUEUE_MAX_MSGS = 100;
const COLLAB_QUEUE_MAX_BYTES = 2 * 1024 * 1024;
const COLLAB_RATE_WINDOW_MS = 10 * 1000;
const COLLAB_RATE_MAX_MSGS = 300;
const COLLAB_RATE_MAX_BYTES = 8 * 1024 * 1024;
const COLLAB_PING_MAX_PER_WINDOW = 30; // pings / COLLAB_RATE_WINDOW_MS / peer
const COLLAB_JOIN_MAX_PER_IP = 12; // upgrade attempts / minute / source IP
const COLLAB_JOIN_WINDOW_MS = 60 * 1000;
const COLLAB_PENDING_MAX_PER_IP = 3; // unadmitted peers / source IP
const COLLAB_MAX_FRAGMENTS = 128; // fragments per message (bytes capped too)
const COLLAB_SOCKET_BUFFER_MAX = WS_MAX_PAYLOAD + 16 * 1024; // inbound
const COLLAB_OUT_BUFFER_MAX = 1024 * 1024; // slow-consumer outbound cap
const COLLAB_HEARTBEAT_MS = 30 * 1000; // server ping; no pong -> drop
const collabJoinAttempts = new Map(); // ip -> [timestamps]
let collabHeartbeat = null;
function collabJoinAllowed(ip) {
  const now = Date.now(), cutoff = now - COLLAB_JOIN_WINDOW_MS;
  let list = (collabJoinAttempts.get(ip) || []).filter(t => t > cutoff);
  list.push(now);
  collabJoinAttempts.set(ip, list);
  if (collabJoinAttempts.size > 512) // bound the map itself
    for (const [k, v] of collabJoinAttempts)
      if (!v.some(t => t > cutoff)) collabJoinAttempts.delete(k);
  return list.length <= COLLAB_JOIN_MAX_PER_IP;
}
let collabServer = null, collabInfo = null, collabSeq = 0, collabToken = null;
let collabStarting = null; // in-flight host start (double-click race)
// peerId -> { socket, approved, helloSeen, name, remote, queue, queueBytes,
//             msgTimes, byteEvents, byteSum, pendingTimer }
const collabClients = new Map();
let collabPromptChain = Promise.resolve();
function sendCollab(event) {
  if (win && !win.isDestroyed()) win.webContents.send('collab', event);
}
function localIPv4() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const addr of list || [])
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
  return '127.0.0.1';
}
function collabTokenMatches(candidate) {
  if (!collabToken || typeof candidate !== 'string' || !candidate) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(collabToken).digest();
  return crypto.timingSafeEqual(a, b);
}
function collabWrite(socket, payload, opcode = 1) {
  if (socket.destroyed || !socket.writable) return false;
  // Slow-consumer cap: a peer that stops reading must not buffer
  // unbounded broadcast data in main-process memory.
  if (socket.writableLength > COLLAB_OUT_BUFFER_MAX) {
    try { socket.destroy(); } catch { /* already gone */ }
    return false;
  }
  try { socket.write(encodeFrame(payload, opcode)); return true; } catch { return false; }
}
function collabBroadcast(text, exceptPeerId) {
  let sent = 0;
  for (const [id, client] of collabClients) {
    if (id === exceptPeerId || !client.approved) continue;
    if (collabWrite(client.socket, text)) sent++;
  }
  return sent;
}
function closeCollabClient(peerId, code = 1000) {
  const client = collabClients.get(peerId); if (!client) return;
  const payload = Buffer.alloc(2); payload.writeUInt16BE(code, 0);
  collabWrite(client.socket, payload, 8);
  try { client.socket.end(); } catch { /* already gone */ }
}
function deliverCollabMessage(peerId, data) {
  collabBroadcast(JSON.stringify({ from: peerId, data }), peerId);
  sendCollab({ type: 'message', peerId, data });
}
function approveCollabClient(peerId) {
  const client = collabClients.get(peerId);
  if (!client || client.approved) return;
  client.approved = true;
  if (client.pendingTimer) { clearTimeout(client.pendingTimer); client.pendingTimer = null; }
  sendCollab({ type: 'peer-join', peerId });
  const queued = client.queue; client.queue = []; client.queueBytes = 0;
  for (const data of queued) deliverCollabMessage(peerId, data);
}
function promptCollabApproval(peerId) {
  // Serialize dialogs so simultaneous joiners queue instead of stacking.
  collabPromptChain = collabPromptChain.then(async () => {
    const client = collabClients.get(peerId);
    if (!client || client.approved) return;
    const ro = appLanguage === 'ro';
    const who = (client.name || (ro ? 'Colaborator fără nume' : 'Unnamed collaborator'))
      + (client.remote ? ' (' + client.remote + ')' : '');
    const opts = { type: 'question',
      title: ro ? 'Cerere de colaborare' : 'Collaboration request',
      message: ro ? who + ' vrea să se alăture sesiunii de colaborare.'
                  : who + ' wants to join your collaboration session.',
      detail: ro ? 'Dacă permiți, primește documentul curent și poate edita împreună cu tine.'
                 : 'If you allow this, they receive the current document and can edit with you.',
      buttons: ro ? ['Permite', 'Refuză'] : ['Allow', 'Deny'],
      defaultId: 1, cancelId: 1, noLink: true };
    let choice = 1;
    try {
      const r = (win && !win.isDestroyed())
        ? await dialog.showMessageBox(win, opts)
        : await dialog.showMessageBox(opts);
      choice = r.response;
    } catch { choice = 1; }
    const still = collabClients.get(peerId);
    if (!still || still.approved) return;
    if (choice === 0) approveCollabClient(peerId);
    else {
      collabWrite(still.socket, JSON.stringify({ kind: 'error', error: 'join-denied' }));
      sendCollab({ type: 'peer-denied', peerId });
      closeCollabClient(peerId, 1008);
    }
  }).catch(() => { /* a failed prompt must not break the chain */ });
  return collabPromptChain;
}
function collabRateOk(client, bytes) {
  const now = Date.now(), cutoff = now - COLLAB_RATE_WINDOW_MS;
  while (client.msgTimes.length && client.msgTimes[0] <= cutoff) client.msgTimes.shift();
  while (client.byteEvents.length && client.byteEvents[0][0] <= cutoff)
    client.byteSum -= client.byteEvents.shift()[1];
  client.msgTimes.push(now);
  client.byteEvents.push([now, bytes]); client.byteSum += bytes;
  return client.msgTimes.length <= COLLAB_RATE_MAX_MSGS
    && client.byteSum <= COLLAB_RATE_MAX_BYTES;
}
function onCollabUpgrade(req, socket, head) {
  const remoteIp = socket.remoteAddress || 'unknown';
  if (!collabJoinAllowed(remoteIp)) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
    socket.destroy(); return;
  }
  const pendingFromIp = [...collabClients.values()]
    .filter(c => !c.approved && c.remoteIp === remoteIp).length;
  if (pendingFromIp >= COLLAB_PENDING_MAX_PER_IP) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
    socket.destroy(); return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  if (collabClients.size >= COLLAB_MAX_CLIENTS) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy(); return;
  }
  // Optional token on the upgrade URL (?token=… or /<token>) for joiners
  // that can carry one; the current renderer sends neither and goes
  // through the host approval prompt instead.
  let urlToken = null;
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    urlToken = u.searchParams.get('token') || u.searchParams.get('auth')
      || (u.pathname.length > 1 ? decodeURIComponent(u.pathname.slice(1)) : null);
  } catch { urlToken = null; }
  if (urlToken && !collabTokenMatches(urlToken)) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy(); return;
  }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n'
    + 'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + acceptKey(key) + '\r\n\r\n');
  socket.setNoDelay(true); socket.setKeepAlive(true);
  const peerId = 'peer-' + (++collabSeq);
  const client = { socket, approved: false, helloSeen: false, name: '',
    remoteIp, alive: true,
    remote: (socket.remoteAddress || '') + (socket.remotePort ? ':' + socket.remotePort : ''),
    queue: [], queueBytes: 0, msgTimes: [], byteEvents: [], byteSum: 0,
    pingTimes: [], pendingTimer: null };
  collabClients.set(peerId, client);
  // Chunk-list buffering: TCP chunks are queued, not re-concatenated on
  // every arrival (a 5 MB frame dribbled in small chunks was O(n^2)
  // copying). One concat happens only once a whole frame is present.
  let inChunks = [], inBytes = 0;
  let fragOpcode = null, fragChunks = [], fragBytes = 0, fragCount = 0, left = false;
  const peekByte = i => {
    for (const c of inChunks) { if (i < c.length) return c[i]; i -= c.length; }
    return -1;
  };
  // Total bytes of the first frame in the chunk list, -1 if its header
  // has not fully arrived; throws 'frame-too-large' like decodeFrames.
  const firstFrameLength = () => {
    if (inBytes < 2) return -1;
    const b1 = peekByte(1), masked = !!(b1 & 0x80);
    let len = b1 & 0x7f, headerLen = 2;
    if (len === 126) {
      if (inBytes < 4) return -1;
      len = (peekByte(2) << 8) | peekByte(3); headerLen = 4;
    } else if (len === 127) {
      if (inBytes < 10) return -1;
      let big = 0n;
      for (let i = 0; i < 8; i++) big = (big << 8n) | BigInt(peekByte(2 + i));
      if (big > BigInt(WS_MAX_PAYLOAD)) throw new Error('frame-too-large');
      len = Number(big); headerLen = 10;
    }
    if (len > WS_MAX_PAYLOAD) throw new Error('frame-too-large');
    return headerLen + (masked ? 4 : 0) + len;
  };
  const leave = () => {
    if (left) return; left = true;
    if (client.pendingTimer) clearTimeout(client.pendingTimer);
    const wasApproved = client.approved;
    collabClients.delete(peerId);
    if (wasApproved) sendCollab({ type: 'peer-leave', peerId });
  };
  if (urlToken) approveCollabClient(peerId);
  else {
    client.pendingTimer = setTimeout(() => {
      sendCollab({ type: 'error', peerId, data: 'join-timeout' });
      closeCollabClient(peerId, 1008);
    }, COLLAB_PENDING_TIMEOUT_MS);
    if (client.pendingTimer.unref) client.pendingTimer.unref();
    sendCollab({ type: 'peer-pending', peerId });
  }
  const handleMessage = (data, bytes) => {
    if (!data || typeof data !== 'object') {
      if (client.approved) deliverCollabMessage(peerId, data);
      return;
    }
    // Token presentation: { kind:'auth', token } or a token field on hello.
    const presented = typeof data.token === 'string' ? data.token
      : (typeof data.auth === 'string' ? data.auth : null);
    if (data.kind === 'auth' || presented !== null) {
      delete data.token; delete data.auth;
      if (!client.approved) {
        if (!collabTokenMatches(presented)) { closeCollabClient(peerId, 1008); return; }
        if (data.kind === 'hello') { /* fall through: approve, then deliver */ }
        else { approveCollabClient(peerId); return; }
      } else if (data.kind === 'auth') return;
    }
    if (data.kind === 'hello' && !client.helloSeen) {
      client.helloSeen = true;
      client.name = String(data.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim().slice(0, 60);
      if (!client.approved && presented !== null) approveCollabClient(peerId);
    }
    if (client.approved) { deliverCollabMessage(peerId, data); return; }
    // Pending: hold (bounded) until the host decides; anything before the
    // hello is dropped, and the first hello raises the approval prompt.
    if (!client.helloSeen) return;
    if (client.queue.length >= COLLAB_QUEUE_MAX_MSGS
        || client.queueBytes + bytes > COLLAB_QUEUE_MAX_BYTES) {
      closeCollabClient(peerId, 1008); return;
    }
    const firstQueued = client.queue.length === 0;
    client.queue.push(data); client.queueBytes += bytes;
    if (firstQueued && data.kind === 'hello') promptCollabApproval(peerId);
  };
  const onData = chunk => {
    inChunks.push(chunk); inBytes += chunk.length;
    // Hard inbound buffer cap, independent of frame-header parsing:
    // pipelined/incomplete data can never accumulate past one max
    // frame plus header slack.
    if (inBytes > COLLAB_SOCKET_BUFFER_MAX) { closeCollabClient(peerId, 1009); return; }
    let frameLen;
    try { frameLen = firstFrameLength(); }
    catch { closeCollabClient(peerId, 1009); return; }
    if (frameLen < 0 || inBytes < frameLen) return; // wait for the rest
    const buffer = inChunks.length === 1 ? inChunks[0] : Buffer.concat(inChunks, inBytes);
    let decoded;
    try { decoded = decodeFrames(buffer); }
    catch { closeCollabClient(peerId, 1009); return; }
    inChunks = decoded.rest.length ? [decoded.rest] : [];
    inBytes = decoded.rest.length;
    for (const frame of decoded.frames) {
      if (!frame.masked || frame.rsv) { closeCollabClient(peerId, 1002); return; }
      if (frame.opcode === 8 && frame.payload.length === 1) {
        closeCollabClient(peerId, 1002); return; }
      // Control frames: never fragmented, payload <= 125 (RFC 6455 §5.5);
      // an oversized ping must not become a pong amplification.
      if (frame.opcode >= 8 && (!frame.fin || frame.payload.length > 125)) {
        closeCollabClient(peerId, 1002); return;
      }
      if (frame.opcode === 8) { closeCollabClient(peerId, 1000); leave(); return; }
      if (frame.opcode === 9) {
        const now = Date.now(), cutoff = now - COLLAB_RATE_WINDOW_MS;
        while (client.pingTimes.length && client.pingTimes[0] <= cutoff)
          client.pingTimes.shift();
        client.pingTimes.push(now);
        if (client.pingTimes.length > COLLAB_PING_MAX_PER_WINDOW) {
          sendCollab({ type: 'error', peerId, data: 'rate-limited' });
          closeCollabClient(peerId, 1008); return;
        }
        collabWrite(socket, frame.payload, 10); continue;
      }
      if (frame.opcode === 10) { client.alive = true; continue; }
      if (frame.opcode === 2) { closeCollabClient(peerId, 1003); return; }
      if (frame.opcode === 1 || frame.opcode === 0) {
        if (frame.opcode === 1) {
          if (fragOpcode !== null) { closeCollabClient(peerId, 1002); return; }
          fragOpcode = 1; fragChunks = []; fragBytes = 0; fragCount = 0;
        } else if (fragOpcode === null) { closeCollabClient(peerId, 1002); return; }
        // Fragment-count cap: many tiny fragments must not churn the
        // decoder/Buffer.concat even under the byte cap.
        if (++fragCount > COLLAB_MAX_FRAGMENTS) { closeCollabClient(peerId, 1009); return; }
        fragChunks.push(frame.payload); fragBytes += frame.payload.length;
        if (fragBytes > WS_MAX_PAYLOAD) { closeCollabClient(peerId, 1009); return; }
        if (frame.fin) {
          let text;
          try { text = new TextDecoder('utf-8', { fatal: true })
            .decode(Buffer.concat(fragChunks)); }
          catch { closeCollabClient(peerId, 1007); return; }
          const bytes = fragBytes;
          fragOpcode = null; fragChunks = []; fragBytes = 0; fragCount = 0;
          if (!collabRateOk(client, bytes)) {
            sendCollab({ type: 'error', peerId, data: 'rate-limited' });
            closeCollabClient(peerId, 1008); return;
          }
          let data;
          try { data = JSON.parse(text); }
          catch { sendCollab({ type: 'error', peerId, data: 'invalid-json' }); continue; }
          handleMessage(data, bytes);
          if (!collabClients.has(peerId)) return;
        }
        continue;
      }
      closeCollabClient(peerId, 1002); return;
    }
  };
  socket.on('data', onData);
  socket.on('close', leave);
  socket.on('error', leave);
  if (head && head.length) onData(head);
}
function startCollabServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain' }); res.end('Upgrade Required');
    });
    // Slow-loris guard: the upgrade request headers must arrive promptly
    // (Node's 60 s default holds LAN sockets far longer than a join needs).
    // No socket inactivity timeout: an admitted session may idle.
    server.headersTimeout = 10000;
    server.requestTimeout = 15000;
    server.maxHeadersCount = 64;
    server.on('upgrade', onCollabUpgrade);
    const tryPort = port => {
      const onError = err => {
        if (port !== 0 && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) tryPort(0);
        else reject(err);
      };
      server.once('error', onError);
      server.listen(port, '0.0.0.0', () => {
        server.removeListener('error', onError);
        server.on('error', err => sendCollab({ type: 'error', data: String((err && err.message) || err) }));
        resolve(server);
      });
    };
    tryPort(47821);
  });
}
async function stopCollab() {
  if (collabHeartbeat) { clearInterval(collabHeartbeat); collabHeartbeat = null; }
  collabJoinAttempts.clear();
  if (collabStarting) { try { await collabStarting; } catch { /* start failed */ } }
  for (const peerId of [...collabClients.keys()]) closeCollabClient(peerId, 1001);
  for (const client of collabClients.values())
    if (client.pendingTimer) clearTimeout(client.pendingTimer);
  collabClients.clear();
  const server = collabServer; collabServer = null; collabInfo = null; collabToken = null;
  if (server) await new Promise(resolve => {
    const timer = setTimeout(resolve, 500); if (timer.unref) timer.unref();
    try { server.close(() => { clearTimeout(timer); resolve(); }); }
    catch { clearTimeout(timer); resolve(); }
  });
  return { ok: true };
}
ipcMain.handle('collab:host', async (e, opts = {}) => { assertSender(e);
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) opts = {};
  if (collabServer && collabInfo) return collabInfo;
  // Concurrent host calls (double-click) must share one start: two
  // servers would leak the first listener and overwrite its token.
  if (collabStarting) return collabStarting;
  collabStarting = (async () => {
  collabToken = crypto.randomBytes(16).toString('base64url'); // 128-bit; join code stays copy-paste short (22 chars)
  collabServer = await startCollabServer();
  // Server heartbeat: ping every peer; one that misses a whole cycle
  // (dead laptop, dropped Wi-Fi, half-open socket) is dropped instead
  // of holding one of the 8 peer slots forever.
  if (collabHeartbeat) clearInterval(collabHeartbeat);
  collabHeartbeat = setInterval(() => {
    for (const [peerId, client] of collabClients) {
      if (!client.alive) { closeCollabClient(peerId, 1001);
        try { client.socket.destroy(); } catch { /* gone */ } continue; }
      client.alive = false;
      collabWrite(client.socket, Buffer.alloc(0), 9);
    }
  }, COLLAB_HEARTBEAT_MS);
  if (collabHeartbeat.unref) collabHeartbeat.unref();
  const address = collabServer.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const ip = localIPv4();
  // code stays 'ip:port' (what the current renderer displays/validates);
  // token/joinCode are additive for a joiner that can carry the token.
  // Tokenless joiners are admitted via the native approval prompt.
  collabInfo = { ip, port, code: ip + ':' + port, token: collabToken,
                 joinCode: ip + ':' + port + '#' + collabToken,
                 name: typeof opts.name === 'string' ? stripControls(opts.name, 100) : undefined };
  return collabInfo;
  })();
  try { return await collabStarting; }
  catch (err) { collabServer = null; collabInfo = null; collabToken = null; throw err; }
  finally { collabStarting = null; }
});
ipcMain.handle('collab:stop', async e => { assertSender(e); return stopCollab(); });
ipcMain.handle('collab:send', async (e, obj) => { assertSender(e);
  if (!collabServer) return { ok: false, error: 'not-hosting', sent: 0 };
  const targeted = obj && typeof obj === 'object' && typeof obj.to === 'string' && 'data' in obj;
  if (targeted && obj.to.length > 64) return { ok: false, error: 'no-such-peer', sent: 0 };
  // Serialize once and cap at the WS frame limit: an oversized host payload
  // would otherwise be framed to every peer (and rejected by joiners).
  let text;
  try { text = JSON.stringify((targeted ? obj.data : obj) === undefined ? null
    : (targeted ? obj.data : obj)); }
  catch { return { ok: false, error: 'not-serializable', sent: 0 }; }
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_COLLAB_SEND_BYTES)
    return { ok: false, error: 'too-large', sent: 0 };
  if (targeted) {
    const client = collabClients.get(obj.to);
    if (!client) return { ok: false, error: 'no-such-peer', sent: 0 };
    if (!client.approved) return { ok: false, error: 'peer-not-approved', sent: 0 };
    const ok = collabWrite(client.socket, text);
    return { ok, sent: ok ? 1 : 0 };
  }
  return { ok: true, sent: collabBroadcast(text, null) };
});
app.on('before-quit', () => { stopCollab();
  if (activeUpdateDownload) { activeUpdateDownload.cancelled = true;
    try { if (activeUpdateDownload.res) activeUpdateDownload.res.destroy(); } catch { /* gone */ }
    try { if (activeUpdateDownload.out) activeUpdateDownload.out.destroy(); } catch { /* gone */ }
    cleanupUpdatePart(activeUpdateDownload); } });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv, workingDirectory) => {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
    else if (app.isReady()) createWindow();
    openFileFromArgv(argv, workingDirectory); });
  app.on('open-file', (e, p) => { e.preventDefault(); queueOpenFile(p); });
  openFileFromArgv(process.argv, process.cwd());
  app.whenReady().then(() => { createWindow();
    // Only the MAIN window counts: the hidden PDF-export window is a
    // BrowserWindow too, and counting it left macOS with no window to
    // show when the user clicked the Dock icon during/after an export.
    app.on('activate', () => { if (!win || win.isDestroyed()) createWindow();
      else { if (win.isMinimized()) win.restore(); win.focus(); } }); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

// Real PDF export: render print HTML in a hidden window, printToPDF (US Letter).
async function renderPdfBytes(opts = {}) {
  const { pageSize, printBackground } = opts || {};
  // v2.3.0 storyboard export: landscape + narrow margin, both strictly
  // validated (boolean / finite inches in [0, 1]); anything else keeps
  // the screenplay defaults, so existing PDF exports are unchanged.
  const landscape = !!(opts && opts.landscape === true);
  const marginIn = (opts && Number.isFinite(Number(opts.marginIn))
    && Number(opts.marginIn) >= 0 && Number(opts.marginIn) <= 1)
    ? Number(opts.marginIn) : null;
  if (!opts || typeof opts.html !== 'string')
    throw new Error('PDF HTML must be a string.');
  const html = checkText(opts.html, 'PDF HTML');
  const headerText = stripControls(opts && opts.headerText, 200);
  const pageNumStyle = ['none', 'number', 'number-dot'].includes(opts && opts.pageNumStyle)
    ? opts.pageNumStyle : undefined;
  // The HTML body is renderer/project content: treat it as untrusted.
  // CSP allows only inline styles and data: images/fonts (storyboard
  // frames are data URLs); no script, no network, no frames/forms.
  const csp = "default-src 'none'; img-src data:; font-src data:; "
    + "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const doc = '<!DOCTYPE html><html><head><meta charset="UTF-8">'
    + '<meta http-equiv="Content-Security-Policy" content="' + csp + '"><style>'
    + '@page{size:' + (pageSize === 'A4' ? 'A4' : 'Letter')
    + (landscape ? ' landscape' : '') + ';margin:'
    + (marginIn != null ? marginIn + 'in' : '1in 1in 1in 1.5in') + '}'
    + 'body{font-family:"Courier New",Courier,monospace;font-size:12pt;line-height:1;color:#000;margin:0}'
    + '.p{margin:0 0 12pt;white-space:pre-wrap}'
    + '.sceneHeading,.shot{font-weight:bold;text-transform:uppercase;break-after:avoid}'
    + '.section{font-weight:bold;letter-spacing:2px;text-transform:uppercase}'
    + '.character{margin-left:2.2in;margin-bottom:0;text-transform:uppercase;break-after:avoid}'
    + '.parenthetical{margin-left:1.6in;margin-bottom:0;break-after:avoid}'
    + '.dialogue{margin-left:1in;width:3.5in}'
    + '.transition{text-align:right;text-transform:uppercase}'
    + '.centered{text-align:center}'
    + '.printHeader{position:fixed;top:0;right:0;font-size:11pt}'
    + '.dualWrap{display:flex;gap:5%}.dualCol{flex:1}'
    + '.dualCol .character{margin-left:1.1in}.dualCol .dialogue{margin-left:0;width:auto}'
    + '.sceneNumL{float:left;margin-left:-1in}.sceneNumR{float:right}'
    + '.revMark{float:right;margin-right:-.6in;font-weight:bold}'
    + '.watermark{position:fixed;top:42%;left:0;right:0;text-align:center;transform:rotate(-32deg);font-size:54pt;font-weight:bold;opacity:.12;color:#000}'
    + '.printHeaderLeft{position:fixed;top:0;left:0;font-size:11pt}'
    // P3: locked pages / revisions / cards / storyboard / stripboard.
    // Tints and strip colours need printBackground:true from the caller.
    + '.pageSheet{position:relative;min-height:9in;page-break-after:always;break-after:page}'
    + '.pageSheet:last-child{page-break-after:auto;break-after:auto}'
    + '.revTint{background:#fdf6d8}'
    + '.revTint-white{background:#fff}.revTint-blue{background:#dbeafe}.revTint-pink{background:#fce7f3}'
    + '.revTint-yellow{background:#fef9c3}.revTint-green{background:#dcfce7}.revTint-goldenrod{background:#fde68a}'
    + '.revTint-buff{background:#f5e6c8}.revTint-salmon{background:#fecaca}.revTint-cherry{background:#fbcfe8}'
    + '.revTint-tan{background:#e7d8b7}.revTint-grey,.revTint-gray{background:#e5e7eb}'
    + '.marginComment{float:right;clear:right;width:1.5in;margin:0 -.7in 6pt 12pt;font-size:9pt;line-height:1.25;color:#333;border-left:2px solid #999;padding-left:6pt;white-space:pre-wrap}'
    + 'ins{text-decoration:underline}del{text-decoration:line-through;opacity:.65}'
    + '.indexCardGrid,.indexCards{display:grid;grid-template-columns:repeat(3,1fr);gap:12pt}'
    + '.indexCard{border:1px solid #000;padding:8pt;min-height:1.6in;break-inside:avoid;font-size:10pt;line-height:1.3;white-space:pre-wrap}'
    + '.storyboardGrid,.storyboard{display:grid;grid-template-columns:repeat(3,1fr);gap:12pt}'
    + '.storyboardCard,.storyboardFrame,.boardFrame{border:1px solid #000;padding:6pt;break-inside:avoid;font-size:10pt;line-height:1.3}'
    + '.storyboardCard img,.storyboardFrame img,.boardFrame img,.indexCard img{max-width:100%;height:auto;display:block}'
    + '.stripboard{font-size:10pt}.strip,.stripboardStrip{border:1px solid #000;padding:4pt 6pt;margin:0 0 4pt;break-inside:avoid;white-space:pre-wrap}'
    + '.int-day{background:#fff}.ext-day{background:#ffe699}.int-night{background:#b4c6e7}.ext-night{background:#8497b0}'
    + '.int-ext-day,.ext-int-day{background:#fff2cc}.int-ext-night,.ext-int-night{background:#a6b8d4}'
    + '.day{background:#ffe699}.night{background:#b4c6e7}.banner{background:#000;color:#fff;font-weight:bold;text-transform:uppercase}'
    + '.omitted,.omittedScene{text-align:center;text-transform:uppercase;font-weight:bold;margin:12pt 0}'
    + '.omittedSheet{position:relative;min-height:9in;text-align:center;text-transform:uppercase;font-weight:bold;padding-top:3in;page-break-after:always;break-after:page}'
    + '</style></head><body>' + String(html || '') + '</body></html>';
  // Dedicated partition so the network block below cannot touch the main
  // window's session (its LAN-collab WebSocket runs there). printToPDF
  // needs no JavaScript — layout/paint only — so JS stays off entirely.
  const pdfSession = session.fromPartition('scenarist-pdf-export', { cache: false });
  pdfSession.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url || '';
    callback({ cancel: !(u.startsWith('data:') || u === 'about:blank') });
  });
  pdfSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  pdfSession.setPermissionCheckHandler(() => false);
  const pdfWin = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    javascript: false, webSecurity: true, allowRunningInsecureContent: false,
    session: pdfSession } });
  pdfWin.webContents.on('will-navigate', e => e.preventDefault());
  pdfWin.webContents.on('will-attach-webview', e => e.preventDefault());
  pdfWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doc));
    const escH = String(headerText || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const numHtml = pageNumStyle === 'none' ? ''
      : '<span class="pageNumber"></span>' + (pageNumStyle === 'number' ? '' : '.');
    const data = await pdfWin.webContents.printToPDF({
      pageSize: pageSize === 'A4' ? 'A4' : 'Letter', landscape,
      printBackground: !!printBackground, preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div style="font-family:Courier New,monospace;font-size:11pt;width:100%;display:flex;justify-content:space-between;padding:0 .9in 0 1.4in"><span>' + escH + '</span><span>' + numHtml + '</span></div>',
      footerTemplate: '<div></div>',
      margins: { top: 0, bottom: 0, left: 0, right: 0 } });
    return data;
  } finally { pdfWin.destroy(); }
}
ipcMain.handle('pdf:export', async (e, opts = {}) => { assertSender(e);
  if (!opts || typeof opts.html !== 'string')
    throw new Error('PDF HTML must be a string.');
  checkText(opts.html, 'PDF HTML'); // fail before the dialog
  const r = await showValidatedSaveDialog({ title: 'Export PDF',
    defaultName: checkDefaultName(opts && opts.defaultName),
    filters: [{ name: 'PDF', extensions: ['pdf'] }], kind: 'binary' });
  if (!r || !r.filePath) return null;
  const data = await renderPdfBytes(opts || {});
  atomicWriteFileSync(r.filePath, data); addRecent(r.filePath, 'export');
  return r.filePath;
});
// Render PDF to bytes (base64) without a save dialog — production-package zip.
ipcMain.handle('pdf:render', async (e, opts = {}) => { assertSender(e);
  const data = await renderPdfBytes(opts || {});
  return data.toString('base64');
});

// Pure helpers exported for the standalone Node test; harmless under Electron.
if (typeof module !== 'undefined' && module.exports)
  module.exports = { encodeFrame, decodeFrames, acceptKey, atomicWriteFileSync,
    checkDefaultName, readFileCappedSync, isProjectRecentPath };
