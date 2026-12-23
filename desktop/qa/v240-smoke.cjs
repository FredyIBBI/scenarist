'use strict';
/* v2.4.0 smoke: shot list redesign, custom export, example delete/restore,
   neutral author. xvfb-run -a desktop/.cache/raw-electron/electron
   --no-sandbox desktop/qa/v240-smoke.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => { console.log((ok?'PASS ':'FAIL ')+n+(x?' — '+x:'')); ok?pass++:fail++; };
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-v240-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: false,
    webPreferences: { preload: path.join(__dirname,'..','app','preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e,l,m) => { if (l>=3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async name => { await win.webContents.capturePage(); await sleep(200);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT,name), img.toPNG()); console.log(name, img.toPNG().length); };
  await win.loadFile(path.join(__dirname,'..','app','index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){} true`);
  await sleep(1400);
  const author0 = await js(`state.author`);
  check('fresh profile author blank (no Fredy/Frederik)', author0 === '', JSON.stringify(author0));
  await js(`(async () => { window.confirm = () => false;
    await openExampleProject(); return true; })()`);
  await sleep(500);
  check('example author blank', await js(`state.author`) === '');
  // Shot list
  await js(`switchView('production'); true`); await sleep(600);
  const m = await js(`(() => { const t = document.querySelector('.shotTable');
    const row = document.querySelector('.shotRow');
    const panel = t.closest('.panel');
    return { tableW: t.getBoundingClientRect().width,
      panelW: panel.getBoundingClientRect().width,
      rowH: row.getBoundingClientRect().height,
      rows: document.querySelectorAll('.shotRow').length,
      attachText: [...document.querySelectorAll('.shotImgBtn')]
        .filter(b => b.textContent.trim().length > 1).length }; })()`);
  check('shot table full panel width', m.tableW > m.panelW - 60, JSON.stringify(m));
  check('shot rows compact (<84px)', m.rowH < 84, 'rowH=' + m.rowH);
  check('no repeated Attach image text', m.attachText === 0);
  await shot('shot-list-after-v240.png');
  // Export dialog
  await js(`openExportModal(); true`); await sleep(400);
  const ex = await js(`(() => ({ title: document.querySelector('#exTitle').value,
    author: document.querySelector('#exAuthor').value,
    authorPh: document.querySelector('#exAuthor').placeholder,
    formats: document.querySelectorAll('[data-export-format]').length,
    summary: document.querySelector('#exSummary').textContent }))()`);
  check('export dialog title page + 8 formats', ex.formats === 8 && ex.title === 'The Last Reel', JSON.stringify(ex));
  check('export Written by blank + Your Name placeholder',
    ex.author === '' && ex.authorPh === 'Your Name');
  await js(`document.querySelector('[data-export-format="fdx"]').click();
    document.querySelector('#exAuthor').value = 'Test Writer'; true`);
  await sleep(200);
  await shot('export-dialog-v240.png');
  await js(`closeDocModal(); true`);
  // Example delete + restore
  await js(`openStartScreen(); true`); await sleep(600);
  const before = await js(`!!document.querySelector('[data-proj="example-project"]')`);
  await js(`document.querySelector('[data-proj="example-project"] [data-act="delete"]').click(); true`);
  await sleep(400);
  const after = await js(`!!document.querySelector('[data-proj="example-project"]')`);
  const persisted = await js(`localStorage.getItem('scenarist-example-hidden')`);
  check('example card deletable + persisted', before && !after && persisted === '1');
  await shot('launcher-example-deleted-v240.png');
  await js(`closeStartScreen(false); toggleSettingsPop(); true`); await sleep(400);
  const restoreBtn = await js(`!!document.querySelector('#setExampleRestore')`);
  check('restore example in Settings', restoreBtn);
  await js(`document.querySelector('#setExampleRestore').click(); true`); await sleep(300);
  check('example restored', await js(`localStorage.getItem('scenarist-example-hidden')`) === null);
  // Navigator resize sweep: full width or clean rail, never clipped letters
  await js(`switchView('editor'); document.body.classList.remove('nav-collapsed'); true`);
  for (const w of [1440, 1100, 900, 760, 560, 420]) {
    win.setSize(w, 800); await sleep(350);
    const nav = await js(`(() => { const n = document.querySelector('#navigator');
      const main = document.querySelector('.sceneItem .sceneMain');
      return { w: n.getBoundingClientRect().width,
        mainDisplay: main ? getComputedStyle(main).display : 'none',
        mainW: main ? main.getBoundingClientRect().width : 0 }; })()`);
    check('navigator clean at ' + w + 'px',
      nav.w >= 190 || (nav.w <= 60 && nav.mainDisplay === 'none'),
      JSON.stringify(nav));
  }
  win.setSize(1440, 900); await sleep(300);
  await shot('navigator-resize-v240.png');
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`v240 smoke: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
