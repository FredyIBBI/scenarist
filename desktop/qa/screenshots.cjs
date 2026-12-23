'use strict';
/* Visual-regression harness (maximum-quality tranche).
 * Run with a RAW Electron binary (the packaged Scenarist binary ignores the script arg): xvfb-run -a electron --no-sandbox desktop/qa/screenshots.cjs
 *   or any Electron binary with this file as the app entry.
 * Captures every view x theme (dark/light/sepia) x language (en/ro) at a
 * fixed 1280x800 viewport into desktop/qa-screenshots/, plus index.md with
 * structural checks per shot: non-blank (PNG byte size + unique-color
 * sampling via canvas in-page), horizontal overflow, console errors.
 * NOTE: structural/pixel-variance checks only — nobody eyeballed Windows. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');

const OUT = path.join(__dirname, '..', 'qa-screenshots');
const VIEWS = ['editor','corkboard','beats','outline','bible','scratchpad',
  'production','storyboard','coverage','continuity','schedule','budget','callsheets','package',
  'analytics','doctor','tableread'];
const THEMES = ['dark','light','sepia'];
const LANGS = ['en','ro'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

app.setPath('userData', require('fs').mkdtempSync(
  require('path').join(require('os').tmpdir(), 'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await sleep(300);
  const splashImg = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'splash-dark-en.png'), splashImg.toPNG());
  console.log('splash-dark-en.png', splashImg.toPNG().length);
  await win.webContents.executeJavaScript(
    `new Promise(r => { const t = setInterval(() => {
       if (!document.querySelector('#splash')) { clearInterval(t); r(true); } }, 50); })`);
  await sleep(450);
  // v1.9.1: fresh profile auto-opens the tutorial — capture step 1, dismiss.
  const tutOpen = await win.webContents.executeJavaScript(
    `!!document.querySelector('#tutorial:not([hidden]) #tutCard')`);
  if (tutOpen) {
    const timg = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'tutorial-step1-dark-en.png'), timg.toPNG());
    console.log('tutorial-step1-dark-en.png', timg.toPNG().length);
    await win.webContents.executeJavaScript(
      `localStorage.setItem('scenarist-tutorial-seen','1'); endTutorial(); true`);
    await sleep(300);
  }
  // Project launcher with logo, dark + light (app opens here, v1.9.0).
  // v2.0.1: verify DOM state + discard stale hidden-window frame before
  // capture — launcher-light-en.png once shipped as the dark editor
  // because a later smoke overwrote it with a stale frame unchecked.
  for (const theme of ['dark', 'light']) {
    await win.webContents.executeJavaScript(
      `setTheme(${JSON.stringify(theme)}); openStartScreen(); true`);
    await sleep(350);
    const probe = await win.webContents.executeJavaScript(`(() => ({
      launcherVisible: !document.querySelector('#startScreen').hidden &&
        !!document.querySelector('.launcher'),
      theme: document.body.dataset.theme }))()`);
    if (!probe.launcherVisible || probe.theme !== theme)
      throw new Error('launcher probe failed for ' + theme +
        ': ' + JSON.stringify(probe));
    await win.webContents.capturePage(); // discard stale frame
    await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, `launcher-${theme}-en.png`), img.toPNG());
    fs.writeFileSync(path.join(OUT, `start-${theme}-en.png`), img.toPNG());
    console.log(`launcher-${theme}-en.png`, img.toPNG().length);
  }
  await win.webContents.executeJavaScript(
    `setTheme('dark'); closeStartScreen(false); true`);
  // Dismiss start screen / welcome, seed a deterministic state.
  await win.webContents.executeJavaScript(`(() => {
    try { localStorage.setItem('scenarist-welcome-dismissed','1'); } catch(e){}
    const ss = document.querySelector('#startScreen'); if (ss) ss.hidden = true;
    const wc = document.querySelector('#welcomeCard'); if (wc) wc.remove();
    return true; })()`);
  // Seed the bundled example project: full script, shot list, board
  // C1..C8 chained, breakdown, schedule, budget (v1.9.0).
  // v2.0.1: do NOT attach the logo as C1's reference image — it read as
  // a broken branding placeholder in shot list / strip / board. The
  // example keeps its honest empty frames (code + shot size, "Add
  // reference image"); attach itself is covered by board-smoke.cjs.
  await win.webContents.executeJavaScript(`(async () => {
    window.confirm = () => false;
    await openExampleProject();
    switchView('storyboard');
    return curBoard().cards.length + '/' + curBoard().arrows.length;
  })()`);
  await sleep(400);
  const rows = [];
  for (const lang of LANGS) {
    await win.webContents.executeJavaScript(
      `setLanguage(${JSON.stringify(lang)}); true`);
    await sleep(300);
    for (const theme of THEMES) {
      await win.webContents.executeJavaScript(
        `setTheme(${JSON.stringify(theme)}); true`);
      await sleep(150);
      for (const view of VIEWS) {
        const before = errors.length;
        await win.webContents.executeJavaScript(
          `switchView(${JSON.stringify(view)}); window.scrollTo(0,0); true`);
        await sleep(420);
        const probe = await win.webContents.executeJavaScript(`(() => {
          const de = document.documentElement;
          const active = document.querySelector('.view.active');
          return {
            overflowX: de.scrollWidth > de.clientWidth + 1,
            scrollW: de.scrollWidth, clientW: de.clientWidth,
            activeId: active ? active.id : null,
            textLen: active ? active.innerText.trim().length : 0,
            theme: document.body.dataset.theme,
            lang: document.documentElement.lang || '',
            statsClipped: (() => { const el =
              document.querySelector('#stageProgress');
              if (!el || !el.textContent) return false;
              const r = el.getBoundingClientRect();
              return r.right > document.documentElement.clientWidth + 1 ||
                el.scrollWidth > el.clientWidth + 1; })(),
            subnavClipped: (() => { const el =
              document.querySelector('#subnav');
              return !!el && !el.hidden &&
                el.scrollWidth > el.clientWidth + 1; })(),
            logoPlaceholder: !!document.querySelector(
              '.shotThumb[src*="logo"], .stripImg[src*="logo"], ' +
              '.boardImg[src*="logo"]'),
          }; })()`);
        await win.webContents.capturePage(); // discard stale frame (hidden window lag)
        await sleep(120);
        const img = await win.webContents.capturePage();
        const png = img.toPNG();
        const name = `${view}-${theme}-${lang}.png`;
        fs.writeFileSync(path.join(OUT, name), png);
        // Pixel variance: sample the bitmap for distinct colors.
        const bmp = img.toBitmap(); const colors = new Set();
        for (let i = 0; i + 4 <= bmp.length; i += 4 * 997)
          colors.add(bmp.readUInt32LE(i));
        rows.push({ name, view, theme, lang, bytes: png.length,
          colors: colors.size, ...probe,
          newErrors: errors.slice(before) });
        console.log(name, png.length, 'colors~' + colors.size,
          probe.overflowX ? 'OVERFLOW' : 'ok',
          errors.length > before ? 'CONSOLE-ERR' : '');
      }
    }
  }
  const bad = rows.filter(r => r.overflowX || r.bytes < 4000 || r.colors < 8
    || r.activeId !== 'view-' + r.view || r.newErrors.length
    || r.statsClipped || r.subnavClipped || r.logoPlaceholder);
  const md = ['# QA screenshots — visual regression matrix', '',
    `Generated ${new Date().toISOString()} · Electron ${process.versions.electron}`
    + ` · viewport 1280x800 · ${rows.length} shots `
    + `(${VIEWS.length} views x ${THEMES.length} themes x ${LANGS.length} languages)`, '',
    'Checks per shot: PNG non-blank (size + sampled distinct colors),',
    'no horizontal overflow (scrollWidth <= clientWidth), correct active view,',
    'zero new console errors. Structural checks only — not eyeballed on Windows.', '',
    `**Result: ${rows.length - bad.length}/${rows.length} pass**`
    + (bad.length ? ` — failures: ${bad.map(r => r.name).join(', ')}` : ''), '',
    '| file | bytes | colors~ | overflow | active | text chars | errors |',
    '|---|---:|---:|---|---|---:|---:|',
    ...rows.map(r => `| ${r.name} | ${r.bytes} | ${r.colors} | `
      + `${r.overflowX ? 'YES ' + r.scrollW + '>' + r.clientW : 'no'} | `
      + `${r.activeId} | ${r.textLen} | ${r.newErrors.length} |`), ''];
  fs.writeFileSync(path.join(OUT, 'index.md'), md.join('\n'));
  fs.writeFileSync(path.join(OUT, 'results.json'),
    JSON.stringify({ generated: new Date().toISOString(), rows }, null, 1));
  console.log(`DONE ${rows.length - bad.length}/${rows.length} pass`);
  app.exit(bad.length ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
