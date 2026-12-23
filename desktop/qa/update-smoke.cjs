'use strict';
/* Auto-update smoke: launch check against mocked newer feed must show
   a VISIBLE modal above the launcher; periodic/focus re-check wiring. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => { console.log((ok?'PASS ':'FAIL ')+n+(x?' — '+x:'')); ok?pass++:fail++; };
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-upd-')));
app.disableHardwareAcceleration();
let checkCalls = 0;
ipcMain.handle('update:check', async () => { checkCalls++;
  return { ok: true, current: '2.4.0', latest: '99.0.0',
    url: 'https://example.com/Scenarist-Setup-x64.exe',
    sha256: 'a'.repeat(64), notes: 'test update' }; });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname,'..','app','preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e,l,m) => { if (l>=3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  await win.loadFile(path.join(__dirname,'..','app','index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(4500); // launch check fires at 2.5s
  const probe = await js(`(() => {
    const m = document.querySelector('#docModal');
    const start = document.querySelector('#startScreen');
    const r = m.getBoundingClientRect();
    const top = document.elementFromPoint(innerWidth/2, innerHeight/2);
    return { modalHidden: m.hidden, modalText: m.textContent.slice(0,80),
      startHidden: start.hidden,
      modalZ: getComputedStyle(m).zIndex, startZ: getComputedStyle(start).zIndex,
      centerTopId: top && (top.id || top.className || top.tagName),
      centerInsideModal: !!(top && m.contains(top)) };
  })()`);
  console.log(JSON.stringify(probe));
  check('launch check called feed', checkCalls >= 1, 'calls=' + checkCalls);
  check('update modal opened', !probe.modalHidden && /99\.0\.0/.test(probe.modalText));
  check('update modal visible above launcher', probe.centerInsideModal,
    'modalZ=' + probe.modalZ + ' startZ=' + probe.startZ + ' top=' + probe.centerTopId);
  // Dismiss, then focus re-check must not nag same version immediately,
  // but wiring must exist for later versions.
  const wiring = await js(`typeof window.__scenaristUpdateHooks === 'object' &&
    typeof window.__scenaristUpdateHooks.check === 'function'`);
  check('periodic/focus re-check hooks installed', !!wiring);
  const extra = await js(`(() => {
    const out = {};
    out.defaultToggle = localStorage.getItem('scenarist-update-check-on-start');
    out.bodySelect = getComputedStyle(document.body).userSelect;
    const ta = document.querySelector('textarea.blk');
    out.editorSelect = ta ? getComputedStyle(ta).userSelect : null;
    // Storyboard Ctrl+A: cards selected, no text selection
    closeDocModal(); closeStartScreen(false); switchView('storyboard');
    document.body.focus();
    document.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    out.boardSelSize = boardSel.size;
    out.boardCards = curBoard().cards.length;
    out.textSel = String(window.getSelection());
    return out;
  })()`);
  console.log(JSON.stringify(extra));
  check('check-on-start default persisted 1', extra.defaultToggle === '1');
  check('UI text not selectable', extra.bodySelect === 'none');
  check('editor text selectable', extra.editorSelect === 'text');
  check('Ctrl+A board selects all cards only',
    extra.boardCards > 0 && extra.boardSelSize === extra.boardCards &&
    extra.textSel === '', JSON.stringify(extra));
  check('no console errors', errors.length === 0, errors.slice(0,2).join(' | '));
  console.log(`\n${pass} passed, ${fail} failed`);
  app.exit(fail ? 1 : 0);
});
