'use strict';
/* Windows simulation front B (no Wine on the build VM): structural
   simulation of installer.nsi / update flow / packaging, with JS
   mirrors of the NSIS state machines for the cases that broke.
   Mirrors assert the intended semantics; structural asserts pin the
   NSIS/main/workflow text that implements them, so the two cannot
   drift silently. Real Windows execution remains Fredy's PC gate. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const root = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const nsi = read('desktop/installer.nsi'), main = read('desktop/app/main.js');
const winSh = read('desktop/package-windows.sh');
const workflow = read('.github/workflows/release-windows.yml');
const slice = (src, a, b) => {
  const i = src.indexOf(a); assert.ok(i >= 0, 'missing: ' + a);
  const j = b ? src.indexOf(b, i) : src.length; assert.ok(j > i, 'missing end: ' + b);
  return src.slice(i, j);
};

/* Mirror of .onInit /D parsing + trailing trim (installer.nsi). */
function parseExplicitDir(cmdline) {
  let explicit = '';
  if (/^\/D=/i.test(cmdline.slice(0, 3))) explicit = cmdline.slice(3);
  else {
    let i = cmdline.indexOf(' /D=');
    if (i < 0) i = cmdline.indexOf(' /d=');
    if (i >= 0) explicit = cmdline.slice(i + 4);
  }
  if (explicit.startsWith('"')) {
    explicit = explicit.slice(1);
    if (explicit.endsWith('"')) explicit = explicit.slice(0, -1);
  }
  return explicit;
}
const trimDir = d => { while (d.length > 3 && /[\\ ]$/.test(d)) d = d.slice(0, -1); return d; };
function resolveInstdir(cmdline, registryDir) {
  const explicit = parseExplicitDir(cmdline);
  return trimDir(explicit || registryDir || 'C:\\Users\\u\\AppData\\Local\\Programs\\Scenarist');
}

test('sim /D: silent update, wizard fallback, quoted, lowercase, registry', () => {
  const reg = 'C:\\Users\\u\\AppData\\Local\\Programs\\Scenarist';
  // In-app silent update: /S first, /D last, spaces unquoted.
  assert.equal(resolveInstdir('/S /D=C:\\Users\\Fredy Smith\\AppData\\Local\\Programs\\Scenarist', reg),
    'C:\\Users\\Fredy Smith\\AppData\\Local\\Programs\\Scenarist');
  // Wizard fallback: /D is the ONLY argument (no leading space) and
  // must still win over the registry — the bug this front fixed.
  assert.equal(resolveInstdir('/D=D:\\Apps\\Scenarist', reg), 'D:\\Apps\\Scenarist');
  assert.equal(resolveInstdir('/D="D:\\My Apps\\Scenarist"', reg), 'D:\\My Apps\\Scenarist');
  assert.equal(resolveInstdir('/S /d=D:\\Apps\\Scenarist', reg), 'D:\\Apps\\Scenarist');
  assert.equal(resolveInstdir('/d=D:\\Apps\\Scenarist', reg), 'D:\\Apps\\Scenarist');
  // No /D: registry fills the default; no registry: per-user default.
  assert.equal(resolveInstdir('', reg), reg);
  assert.equal(resolveInstdir('', ''), reg);
  // Trailing backslash/space from /D or registry normalizes equal.
  assert.equal(resolveInstdir('/S /D=D:\\Apps\\Scenarist\\', ''), 'D:\\Apps\\Scenarist');
  assert.equal(trimDir('D:\\Apps\\Scenarist\\'), trimDir('D:\\Apps\\Scenarist'));
  assert.equal(trimDir('D:\\'), 'D:\\', 'drive root keeps its backslash');
  // Structural pin: first-argument + lowercase handling exists in NSIS.
  const init = slice(nsi, 'Function .onInit', '; Upgrading:');
  assert.ok(init.includes('StrCpy $3 $CMDLINE 3'), '/D at cmdline start checked');
  assert.ok(init.includes('${StrStr} $1 $CMDLINE " /d="'), 'lowercase /d= searched');
  assert.ok(init.includes('trim_existingdir:'), 'registry dir trimmed too');
  assert.ok(init.indexOf('$ExplicitDir != ""') < init.indexOf('$ExistingDir != ""'),
    '/D still wins over registry');
});

test('sim downgrade guard + directory page only for a live install', () => {
  const init = slice(nsi, 'Function .onInit', '; Upgrading:');
  assert.ok(nsi.includes('!include "WordFunc.nsh"'));
  assert.ok(init.includes('${VersionCompare} $ExistingVersion ${VERSION} $1'));
  assert.ok(init.includes('silent downgrade refused'), 'silent never downgrades');
  assert.ok(init.includes('MB_DEFBUTTON2'), 'GUI downgrade defaults to No');
  const dirPre = slice(nsi, 'Function DirectoryPre', '!insertmacro MUI_PAGE_WELCOME');
  assert.ok(dirPre.includes('${FileExists} "$ExistingDir\\Scenarist.exe"'),
    'stale registry entry shows the directory page');
  assert.ok(dirPre.includes('$ExistingDir != ""'));
});

/* Mirror of the .scenarist association install/uninstall rules. */
function assocInstall(state, instdir) {
  if (state.assoc !== 'Scenarist.Project') {
    state.backup = state.assoc; state.backupExists = true;
  }
  state.assoc = 'Scenarist.Project';
  state.command = `"${instdir}\\Scenarist.exe" "%1"`;
  state.openWith = true;
  return state;
}
function assocUninstall(state, instdir) {
  if (state.assoc === 'Scenarist.Project') {
    state.assoc = state.backupExists && state.backup ? state.backup : null;
  }
  state.backup = null; state.backupExists = false;
  if (state.command === `"${instdir}\\Scenarist.exe" "%1"`) {
    state.command = null; state.openWith = false;
  }
  return state;
}
test('sim association: backup, refresh on user change, restore, foreign claim', () => {
  const dir = 'C:\\Users\\u\\AppData\\Local\\Programs\\Scenarist';
  let s = assocInstall({ assoc: 'OtherApp.Project', backup: null, backupExists: false }, dir);
  assert.equal(s.backup, 'OtherApp.Project');
  s = assocInstall(s, dir); // upgrade: own ProgId never backed up
  assert.equal(s.backup, 'OtherApp.Project');
  s.assoc = 'NewChoice.Project'; // user re-points .scenarist, then upgrades
  s = assocInstall(s, dir);
  assert.equal(s.backup, 'NewChoice.Project', 'backup refreshes to latest choice');
  s = assocUninstall(s, dir);
  assert.equal(s.assoc, 'NewChoice.Project', 'uninstall restores latest handler');
  assert.equal(s.openWith, false);
  // No previous handler: uninstall removes the value, leaves nothing.
  s = assocUninstall(assocInstall({ assoc: null, backup: null, backupExists: false }, dir), dir);
  assert.equal(s.assoc, null);
  // Another app claimed it after install: uninstall leaves it alone.
  s = assocInstall({ assoc: null, backup: null, backupExists: false }, dir);
  s.assoc = 'OtherApp.Project';
  s = assocUninstall(s, dir);
  assert.equal(s.assoc, 'OtherApp.Project');
  // Structural pin: OpenWithProgids (UserChoice override) both ways.
  assert.ok(nsi.includes('"Software\\Classes\\.scenarist\\OpenWithProgids" "Scenarist.Project" ""'));
  const un = slice(nsi, 'Section "Uninstall"', '');
  assert.ok(un.includes('DeleteRegValue HKCU "Software\\Classes\\.scenarist\\OpenWithProgids"'));
  assert.ok(un.includes('trim_registereddir:'), 'uninstall registry guard normalized');
});

test('owned-file list exactly covers the app payload tree', () => {
  const owned = new Set([...nsi.matchAll(/Delete "\$\{DIR\}\\([^"]+)"/g)]
    .map(m => m[1].replace(/\\/g, '/')));
  const appDir = path.join(root, 'desktop', 'app');
  const walk = (d, base = '') => fs.readdirSync(d, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name), base + e.name + '/')
      : [base + e.name]);
  const appFiles = walk(appDir).sort();
  const ownedApp = [...owned].filter(o => o.startsWith('resources/app/'))
    .map(o => o.slice('resources/app/'.length)).sort();
  assert.deepEqual(ownedApp, appFiles,
    'every packaged app file is owned (uninstall/upgrade cleanup) and vice versa');
  for (const f of ['Scenarist.exe', 'Uninstall.exe', 'scenarist.ico', 'README.txt',
    'CITESTE-MA.txt', 'LICENSE', 'version', 'resources.pak'])
    assert.ok(owned.has(f), 'owned: ' + f);
  assert.ok(!/^\s*RMDir \/r/m.test(nsi), 'never recursive-delete the install folder');
});

test('update feed: version/credential validation, exe-only silent spawn', () => {
  const check = slice(main, "ipcMain.handle('update:check'", "ipcMain.handle('update:download'");
  assert.ok(check.includes('/^\\d+\\.\\d+\\.\\d+'), 'feed version must be a release number');
  assert.ok(check.includes('dlParsed.username'), 'credential download URL rejected at check');
  assert.ok(check.includes('feedParsed.username'), 'credential feed URL rejected at check');
  const silent = slice(main, "ipcMain.handle('update:install-silent'", '// ---- P4: LAN collaboration');
  assert.ok(silent.includes('/\\.exe$/i.test(lastDownloadedUpdate)'),
    '/S /D= spawn is NSIS exe only, not .msi/.dmg/.deb');
  assert.ok(silent.indexOf('bad-installer-type') < silent.indexOf('spawn(lastDownloadedUpdate'),
    'refused before spawn/quit');
});

test('packaging: update.json generated from this run; CI rebuilds installer after rcedit', () => {
  const genAt = winSh.indexOf('dist/update.json');
  const makensisAt = winSh.indexOf('"$MAKENSIS_BIN" -V2');
  assert.ok(makensisAt > 0 && genAt > makensisAt, 'feed written after installer build');
  assert.ok(winSh.includes('hashlib.sha256()'), 'feed sha from the built installer');
  assert.ok(winSh.includes('releases/download/'), 'feed URL is the release asset');
  assert.ok(winSh.includes('MUST be regenerated from the signed file'),
    'signing invalidates the feed hash, said plainly');
  const rceditAt = workflow.indexOf("require('rcedit')");
  const rebuildAt = workflow.indexOf('makensis.exe" -V2');
  const uploadAt = workflow.indexOf('Upload unsigned installer');
  assert.ok(rceditAt > 0 && rebuildAt > rceditAt && uploadAt > rebuildAt,
    'CI: patch exe metadata, rebuild installer with patched payload, then upload');
});

test('dist update.json, when present, matches the dist installer', (t) => {
  const feedPath = path.join(root, 'dist', 'update.json');
  const setupPath = path.join(root, 'dist', 'Scenarist-Setup-x64.exe');
  if (!fs.existsSync(feedPath) || !fs.existsSync(setupPath)) {
    t.skip('dist artifacts absent (gitignored build output)'); return;
  }
  const feed = JSON.parse(fs.readFileSync(feedPath, 'utf8'));
  const version = JSON.parse(read('desktop/app/package.json')).version;
  assert.equal(feed.version, version);
  assert.ok(feed.url.endsWith(`/v${version}/Scenarist-Setup-x64.exe`));
  const digest = crypto.createHash('sha256')
    .update(fs.readFileSync(setupPath)).digest('hex');
  assert.equal(feed.sha256, digest, 'feed sha256 == installer sha256');
});

test('README SmartScreen + portable vs installer notes', () => {
  const readme = read('README.md'), readmeRo = read('README.ro.md');
  for (const doc of [readme, readmeRo]) {
    assert.ok(doc.includes('More info'), 'SmartScreen click path named');
    assert.ok(doc.includes('%LOCALAPPDATA%\\Programs\\Scenarist'), 'per-user install dir named');
    assert.ok(doc.includes('.scenarist'), 'association scope named');
  }
  assert.ok(readme.includes('first\n> launch of each downloaded build'),
    'warning can recur per build, not once per PC');
  assert.ok(!read('desktop/README-WINDOWS.md').includes('once per Windows PC'));
});
