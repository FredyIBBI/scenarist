'use strict';
/* v1.9.0 launcher QA smoke: project library before entering a project.
 * Run: xvfb-run -a <raw-electron> --no-sandbox desktop/qa/launcher-smoke.cjs
 * Zero console errors required; screenshots launcher dark/light + splash. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
const OUT = path.join(__dirname, '..', 'qa-screenshots');

app.setPath('userData', fs.mkdtempSync(
  path.join(require('os').tmpdir(), 'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const js = code => win.webContents.executeJavaScript(code);
  const shot = async name => {
    // Hidden-window capturePage can return a stale frame (v2.0.1:
    // launcher-light-en.png shipped as the dark editor). Discard one.
    await win.webContents.capturePage();
    await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    return img.toPNG().length;
  };

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await win.webContents.executeJavaScript(
    `try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(250);
  check('splash with exact logo on start', await js(
    `!!document.querySelector('#splash img[src="assets/logo.svg"]')`));
  const splashBytes = await shot('splash-dark-en.png');
  check('splash screenshot non-blank', splashBytes > 4000, String(splashBytes));
  await sleep(1000);
  await js(`new Promise(r => { const t = setInterval(() => {
    if (!document.querySelector('#splash')) { clearInterval(t); r(true); } }, 50); })`);
  await sleep(450); // let the fade finish compositing before screenshots
  check('app opens at launcher', await js(
    `!document.querySelector('#startScreen').hidden &&
     !!document.querySelector('.launcher')`));
  check('splash removed after brief show', await js(
    `!document.querySelector('#splash')`));
  check('launcher brand logo + wordmark', await js(
    `!!document.querySelector('.launcherBrand .startMark img') &&
     document.querySelector('.launcherBrand h2').textContent === 'Scenarist'`));
  check('example card pinned first', await js(
    `document.querySelector('.projCard')?.dataset.proj === 'example-project'`));
  check('continue fast path present', await js(
    `!!document.querySelector('#startContinue')`));
  check('no horizontal overflow (dark)', await js(
    `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  const darkBytes = await shot('launcher-dark-en.png');
  check('launcher dark screenshot', darkBytes > 8000, String(darkBytes));

  // New Project -> template picker -> create short
  await js(`document.querySelector('#launcherNew').click(); true`);
  await sleep(250);
  check('template picker opens (blank+7+example)', await js(
    `document.querySelectorAll('[data-newtpl]').length === 9`),
    await js(`String(document.querySelectorAll('[data-newtpl]').length)`));
  await js(`document.querySelector('[data-newtpl="short"]').click(); true`);
  await sleep(500);
  check('template project enters editor', await js(
    `document.querySelector('#startScreen').hidden &&
     document.querySelector('.view.active').id === 'view-editor' &&
     state.templateId === 'short'`));
  check('new project registered in library', await js(
    `loadLibrary().some(e => e.id === currentLibraryId && e.templateId === 'short')`));

  // Dirty-safe return home: edit, go home, work preserved in library card
  await js(`state.title = 'Launcher Test Film';
    document.querySelector('#titleInput').value = state.title;
    markDirty(); openStartScreen(); true`);
  await sleep(400);
  check('dirty project preserved on home', await js(
    `loadLibrary().some(e => e.name === 'Launcher Test Film' && e.dirty)`));
  check('library card shows stats + badge', await js(
    `[...document.querySelectorAll('.projCard')].some(c =>
       c.textContent.includes('Launcher Test Film') &&
       /scenes/.test(c.textContent) && /Short/.test(c.textContent))`));

  // Duplicate / rename / info / delete via card actions
  await js(`(() => { const card = [...document.querySelectorAll('.projCard')]
      .find(c => c.textContent.includes('Launcher Test Film'));
    card.querySelector('[data-act="duplicate"]').click(); return true; })()`);
  await sleep(300);
  check('duplicate creates copy card', await js(
    `loadLibrary().some(e => e.name === 'Launcher Test Film copy')`));
  await js(`(() => { const card = [...document.querySelectorAll('.projCard')]
      .find(c => c.textContent.includes('Launcher Test Film copy'));
    card.querySelector('[data-act="rename"]').click(); return true; })()`);
  await sleep(250);
  await js(`(() => { const i = document.querySelector('#launcherRenameInput');
    i.value = 'Renamed Copy';
    document.querySelector('#launcherRenameSave').click(); return true; })()`);
  await sleep(300);
  check('rename updates library', await js(
    `loadLibrary().some(e => e.name === 'Renamed Copy')`));
  await js(`(() => { const card = [...document.querySelectorAll('.projCard')]
      .find(c => c.textContent.includes('Renamed Copy'));
    card.querySelector('[data-act="info"]').click(); return true; })()`);
  await sleep(250);
  check('info reveals details', await js(
    `!!document.querySelector('.projInfo')`));
  await js(`window.confirm = () => true;
    (() => { const card = [...document.querySelectorAll('.projCard')]
      .find(c => c.textContent.includes('Renamed Copy'));
      card.querySelector('[data-act="delete"]').click(); return true; })()`);
  await sleep(300);
  check('delete removes from library', await js(
    `!loadLibrary().some(e => e.name === 'Renamed Copy')`));

  // Search + sort + list/grid
  await js(`(() => { const i = document.querySelector('#launcherSearchInput');
    i.value = 'launcher test'; i.dispatchEvent(new Event('input', { bubbles: true }));
    return true; })()`);
  await sleep(300);
  check('search filters cards', await js(
    `[...document.querySelectorAll('.projCard')]
       .filter(c => c.dataset.proj !== 'example-project').length === 1`));
  await js(`(() => { const i = document.querySelector('#launcherSearchInput');
    i.value = 'zzz-no-match'; i.dispatchEvent(new Event('input', { bubbles: true }));
    return true; })()`);
  await sleep(300);
  check('search empty state elegant', await js(
    `!!document.querySelector('.launcherEmpty') &&
     document.querySelectorAll('.projCard').length === 0`));
  await js(`(() => { const i = document.querySelector('#launcherSearchInput');
    i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
    const s = document.querySelector('#launcherSort');
    s.value = 'name'; s.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#launcherViewBtn').click(); return true; })()`);
  await sleep(300);
  check('sort name + list view', await js(
    `launcherSort === 'name' && launcherView === 'list' &&
     !!document.querySelector('.projGrid.projList')`));
  await js(`document.querySelector('#launcherViewBtn').click(); true`);
  await sleep(250);
  check('grid view restored', await js(
    `launcherView === 'grid' && !document.querySelector('.projGrid.projList')`));

  // Open example from pinned card (dirty current preserved first)
  await js(`document.querySelector('[data-proj="example-project"] [data-act="open"]').click(); true`);
  await sleep(600);
  check('example opens into editor', await js(
    `state.exampleProject === true &&
     document.querySelector('#startScreen').hidden`));
  check('dirty work still in library after example switch', await js(
    `loadLibrary().some(e => e.name === 'Launcher Test Film')`));

  // Reopen library project by double-click path (openLibraryProject)
  await js(`openStartScreen(); true`);
  await sleep(350);
  const reopened = await js(`(async () => {
    const entry = loadLibrary().find(e => e.name === 'Launcher Test Film');
    await openLibraryProject(entry.id);
    return state.title; })()`);
  await sleep(400);
  check('library project reopens with state', reopened === 'Launcher Test Film',
    String(reopened));

  // Light theme + RO launcher
  await js(`setTheme('light'); openStartScreen(); true`);
  await sleep(350);
  check('launcher light actually visible + light theme', await js(
    `!document.querySelector('#startScreen').hidden &&
     !!document.querySelector('.launcher') &&
     document.body.dataset.theme === 'light'`));
  check('launcher light no overflow', await js(
    `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`));
  const lightBytes = await shot('launcher-light-en.png');
  check('launcher light screenshot', lightBytes > 8000, String(lightBytes));
  await js(`setTheme('dark'); setLanguage('ro'); renderStartScreen(); true`);
  await sleep(350);
  check('launcher RO strings', await js(
    `document.querySelector('.launcher').textContent.includes('Biblioteca de proiecte') &&
     document.querySelector('.launcher').textContent.includes('Proiect nou')`));
  const roBytes = await shot('launcher-dark-ro.png');
  check('launcher RO screenshot', roBytes > 8000, String(roBytes));
  await js(`setLanguage('en'); setTheme('dark'); closeStartScreen(false); true`);
  await sleep(250);
  check('in-app chrome unchanged (modes in top bar)', await js(
    `!!document.querySelector('#topbar #modes') &&
     !document.querySelector('#pagesBar')`));

  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
