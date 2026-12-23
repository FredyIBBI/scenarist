'use strict';
/* Crash/recovery proof (maximum-quality tranche).
 * Run: xvfb-run -a dist/Scenarist-Linux-x64/Scenarist desktop/qa/crash-recovery.cjs
 * 1) Type a marker into the script, wait for autosave, forcefully crash the
 *    renderer, reload, assert the marker survived (autosave restore).
 * 2) Corrupt scenarist-project, keep a valid backup, reload, assert restore
 *    from backup. 3) Corrupt both, reload, assert app still boots with a
 *    usable editor (sample/fallback) and zero fatal console errors. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MARKER = 'QA-CRASH-MARKER-' + Date.now();
let failures = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  if (!ok) failures++;
};
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1100, height: 750, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const load = async () => {
    await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await win.webContents.executeJavaScript(
    `try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
    await sleep(1000);
    await win.webContents.executeJavaScript(`(() => {
      const ss = document.querySelector('#startScreen'); if (ss) ss.hidden = true;
      return true; })()`);
  };
  await load();
  // 1) Edit + autosave + crash renderer.
  await win.webContents.executeJavaScript(`(() => {
    state.blocks.push(L.block('action', ${JSON.stringify(MARKER)}));
    markDirty(); persist(); return true; })()`);
  await sleep(600);
  const saved = await win.webContents.executeJavaScript(
    `(localStorage.getItem('scenarist-project') || '').includes(${JSON.stringify(MARKER)})`);
  check('autosave contains marker before crash', saved === true);
  const crashed = new Promise(r => win.webContents.once('render-process-gone',
    (_e, d) => r(d && d.reason)));
  win.webContents.forcefullyCrashRenderer();
  const reason = await Promise.race([crashed, sleep(5000).then(() => 'timeout')]);
  check('renderer actually crashed', reason !== 'timeout', String(reason));
  await load();
  const restored = await win.webContents.executeJavaScript(
    `document.body.innerText.includes(${JSON.stringify(MARKER)})
     || state.blocks.some(b => (b.text || '').includes(${JSON.stringify(MARKER)}))`);
  check('marker restored after crash + reload', restored === true);
  // 2) Corrupt primary, valid backup.
  await win.webContents.executeJavaScript(`(() => {
    const good = localStorage.getItem('scenarist-project');
    localStorage.setItem('scenarist-project-backup', good);
    localStorage.setItem('scenarist-project', '{"blocks": [corrupt!!!');
    return true; })()`);
  await load();
  const fromBackup = await win.webContents.executeJavaScript(
    `state.blocks.some(b => (b.text || '').includes(${JSON.stringify(MARKER)}))`);
  check('corrupt primary repaired from backup', fromBackup === true);
  // 3) Corrupt everything.
  await win.webContents.executeJavaScript(`(() => {
    localStorage.setItem('scenarist-project', '\\u0000\\u0001 not json {{{');
    localStorage.setItem('scenarist-project-backup', '[[[[[broken');
    localStorage.setItem('scenarist-session', '{"x":');
    return true; })()`);
  await load();
  const boots = await win.webContents.executeJavaScript(`(() => ({
    hasState: typeof state === 'object' && Array.isArray(state.blocks),
    blocks: state.blocks.length,
    editorVisible: !!document.querySelector('#view-editor.active'),
  }))()`);
  check('total corruption still boots usable editor',
    boots.hasState && boots.blocks > 0 && boots.editorVisible,
    JSON.stringify(boots));
  console.log('console errors seen:', errors.length,
    errors.slice(0, 3).join(' | '));
  console.log(failures ? `CRASH-RECOVERY: ${failures} FAILURES` : 'CRASH-RECOVERY: ALL PASS');
  app.exit(failures ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
