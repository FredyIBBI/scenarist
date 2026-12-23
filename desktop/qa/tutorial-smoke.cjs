'use strict';
/* v1.9.1 tutorial smoke: fresh profile auto-tour, next/back/dots/esc,
 * replay via command, second launch no tour. Captures step screenshots.
 * Run: xvfb-run -a electron --no-sandbox desktop/qa/tutorial-smoke.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..', 'qa-screenshots');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  if (ok) pass++; else fail++;
};
app.setPath('userData', fs.mkdtempSync(
  path.join(require('os').tmpdir(), 'scenarist-tut-')));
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
    await win.webContents.capturePage(); // discard stale frame (v2.0.1)
    await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log(name, img.toPNG().length);
  };
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await sleep(1600); // splash 650 + fade 260 + margin
  check('fresh profile auto-opens tutorial',
    await js(`!!document.querySelector('#tutorial:not([hidden]) #tutCard')`));
  check('step 1 of 7 + dots',
    await js(`document.querySelector('.tutStepNote').textContent.includes('1') &&
      document.querySelectorAll('.tutDots i').length === 7 &&
      document.querySelectorAll('.tutDots i.on').length === 1`));
  check('spotlight ring visible',
    await js(`(() => { const r = document.querySelector('#tutRing');
      return r && r.offsetWidth > 50; })()`));
  await shot('tutorial-step1-dark-en.png');
  // Next through steps 2..5, capture storyboard step.
  for (let i = 0; i < 4; i++) {
    await js(`document.querySelector('#tutNext').click(); true`);
    await sleep(450);
  }
  check('step 5 storyboard view',
    await js(`document.querySelector('.tutStepNote').textContent.includes('5') &&
      document.querySelector('#view-storyboard').classList.contains('active')`));
  await shot('tutorial-step5-dark-en.png');
  // Back, then ArrowRight keyboard.
  await js(`document.querySelector('#tutBack').click(); true`); await sleep(400);
  check('back to step 4',
    await js(`document.querySelector('.tutStepNote').textContent.includes('4')`));
  await js(`document.querySelector('#tutorial').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); true`);
  await sleep(400);
  check('ArrowRight advances',
    await js(`document.querySelector('.tutStepNote').textContent.includes('5')`));
  // Finish remaining steps.
  await js(`document.querySelector('#tutNext').click(); true`); await sleep(450);
  await js(`document.querySelector('#tutNext').click(); true`); await sleep(450);
  check('last step Done label',
    await js(`document.querySelector('#tutNext').textContent.trim().length > 0 &&
      document.querySelector('.tutStepNote').textContent.includes('7')`));
  await shot('tutorial-step7-dark-en.png');
  await js(`document.querySelector('#tutNext').click(); true`); await sleep(400);
  check('tour closes + seen flag persisted',
    await js(`document.querySelector('#tutorial').hidden &&
      localStorage.getItem('scenarist-tutorial-seen') === '1'`));
  check('returns to launcher after first-run tour',
    await js(`!document.querySelector('#startScreen').hidden`));
  // Replay via command, RO + light screenshot, Esc skips.
  await js(`setLanguage('ro'); setTheme('light'); runCommand('tutorial'); true`);
  await sleep(600);
  check('replay opens (RO)',
    await js(`!!document.querySelector('#tutorial:not([hidden]) #tutCard') &&
      document.querySelector('#tutCard h2').textContent.length > 3`));
  await shot('tutorial-step1-light-ro.png');
  await js(`document.querySelector('#tutorial').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  await sleep(400);
  check('Esc skips replay',
    await js(`document.querySelector('#tutorial').hidden`));
  // Second launch: reload, no tour.
  await js(`setLanguage('en'); setTheme('dark'); true`);
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await sleep(1600);
  check('second launch: no auto tour',
    await js(`!document.querySelector('#tutorial:not([hidden])')`));
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`tutorial-smoke: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
