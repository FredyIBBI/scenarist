'use strict';
/* Board Grid · 2 rows: 8 square-ish cards, elegant arrows, screenshot. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' — ' + x : '')); ok ? pass++ : fail++; };
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1400);
  await js(`closeStartScreen(false); true`); await sleep(300);
  const seeded = await js(`(async () => {
    const places = ['INT. LAB - DAY','EXT. STREET - NIGHT','INT. HOME - NIGHT','EXT. ROOFTOP - DAWN',
      'INT. TRAIN - DAY','EXT. HARBOR - DUSK','INT. STUDIO - NIGHT','EXT. FIELD - DAY'];
    const blocks = [];
    places.forEach((p, i) => {
      if (i) blocks.push({id:'t'+i, kind:'transition', text: i % 2 ? 'CUT TO:' : 'SMASH CUT TO:'});
      blocks.push({id:'s'+(i+1), kind:'sceneHeading', text:p});
      blocks.push({id:'a'+(i+1), kind:'action', text:'Beat '+(i+1)+'.'});
    });
    state = L.normalizeState({ title:'Two rows', blocks });
    ensureP3(state); selSceneId='s1'; syncSceneCardsNow();
    setTheme('dark'); setLanguage('en'); switchView('storyboard'); renderStoryboard();
    await new Promise(r=>setTimeout(r,400));
    // Use the real menu option Fredy will click.
    document.querySelector('#boardMore').click();
    await new Promise(r=>setTimeout(r,200));
    const btn = document.querySelector('#boardGrid2Rows');
    const label = btn && btn.textContent.trim();
    btn.click();
    await new Promise(r=>setTimeout(r,600));
    const cards = curBoard().cards;
    const rects = [...document.querySelectorAll('.boardCard')].map(e => {
      const r = e.getBoundingClientRect(); return {x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height)}; });
    return { label, cards: cards.length,
      rows: [...new Set(cards.map(c=>c.y))].length,
      cols: [...new Set(cards.map(c=>c.x))].length,
      arrows: curBoard().arrows.length,
      labels: [...document.querySelectorAll('.boardArrowLabel')].map(t=>t.textContent),
      rects };
  })()`);
  check('menu option Grid · 2 rows', seeded.label === 'Grid · 2 rows', JSON.stringify(seeded.label));
  check('8 cards in exactly 2 rows x 4 cols', seeded.cards === 8 && seeded.rows === 2 && seeded.cols === 4, JSON.stringify(seeded));
  check('elegant transition arrows between cards', seeded.arrows === 7 && seeded.labels.length === 7, JSON.stringify(seeded.labels));
  await win.webContents.capturePage(); await sleep(200);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'board-2-rows.png'), img.toPNG());
  check('screenshot board 2 rows', img.toPNG().length > 8000, String(img.toPNG().length));
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
