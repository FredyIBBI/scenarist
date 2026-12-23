'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-bundle-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: false,
    webPreferences: { preload: path.join(__dirname,'..','app','preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e,l,m) => { if (l>=3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  await win.loadFile(path.join(__dirname,'..','app','index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1200);
  await js(`(async () => { window.confirm = () => false; await openExampleProject(); return true; })()`);
  await sleep(500);
  const rt = await js(`(async () => {
    const b = L.createScenaristBundle(state, { appVersion: APP_VERSION });
    const back = await L.parseScenaristBundleAsync(b.bytes);
    return { assets: b.manifest.assets.length, bytes: b.bytes.length,
      same: JSON.stringify(back.state) === JSON.stringify(state),
      title: back.state.title }; })()`);
  console.log('roundtrip', JSON.stringify(rt));
  await js(`openExportModal(); document.querySelector('[data-export-format="scenarist"]').click(); true`);
  await sleep(400);
  const summary = await js(`document.querySelector('#exSummary').textContent`);
  console.log('summary', summary, 'errors', errors.length);
  await win.webContents.capturePage(); await sleep(200);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'export-scenarist-v243.png'), img.toPNG());
  console.log('screenshot bytes', img.toPNG().length);
  app.exit(rt.same && summary.includes('.scenarist') && !errors.length ? 0 : 1);
});
