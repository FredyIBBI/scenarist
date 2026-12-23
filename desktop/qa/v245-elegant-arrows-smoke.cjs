'use strict';
/* v2.4.5: elegant transition arrows (muted gray, pill label).
 * xvfb-run -a <electron> --no-sandbox desktop/qa/v244-transitions-smoke.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' — ' + x : '')); ok ? pass++ : fail++; };
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async name => { await win.webContents.capturePage(); await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG()); return img.toPNG().length; };
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1400);
  await js(`closeStartScreen(false); true`); await sleep(300);
  const seeded = await js(`(async () => {
    state = L.normalizeState({ title:'Cut test', blocks:[
      {id:'s1',kind:'sceneHeading',text:'INT. LAB - DAY'},
      {id:'a1',kind:'action',text:'A pocket watch ticks.'},
      {id:'t1',kind:'transition',text:'CUT TO:'},
      {id:'s2',kind:'sceneHeading',text:'EXT. STREET - NIGHT'},
      {id:'a2',kind:'action',text:'Rain.'},
      {id:'t2',kind:'transition',text:'SMASH CUT TO:'},
      {id:'s3',kind:'sceneHeading',text:'INT. HOME - NIGHT'}]});
    ensureP3(state); selSceneId='s1'; syncSceneCardsNow();
    setTheme('dark'); setLanguage('en'); switchView('editor'); renderEditor(); renderWriteStrip(true);
    await new Promise(r=>setTimeout(r,350));
    return { cards: curBoard().cards.length,
      arrows: curBoard().arrows.map(a=>a.label),
      frames: document.querySelectorAll('#writeStrip [data-ws-frame]').length,
      overlay: !!document.querySelector('#writeStrip .wsOpen') };
  })()`);
  check('CUT TO + SMASH CUT arrows synced', seeded.arrows.join() === 'CUT TO:,SMASH CUT TO:' && seeded.frames === 3 && seeded.overlay, JSON.stringify(seeded));
  check('screenshot strip', await shot('strip-dblclick-v245.png') > 8000);
  // Real double click: two click() in quick succession (old bug path)
  const dbl = await js(`(async () => {
    const f = document.querySelectorAll('#writeStrip [data-ws-frame]')[1];
    const code = f.querySelector('.wsMeta b').textContent;
    f.click(); await new Promise(r=>setTimeout(r,120)); f.click();
    await new Promise(r=>setTimeout(r,500));
    const selCard = curBoard().cards.find(c=>boardSel.has(c.id));
    return { view: currentView, code, selCode: selCard && selCard.code,
      flash: !!document.querySelector('.boardCard.flash, .boardCard.sel'),
      labels: [...document.querySelectorAll('.boardArrowLabel')].map(t=>t.textContent) };
  })()`);
  check('double-click strip -> board focused on card', dbl.view === 'storyboard' && dbl.code === dbl.selCode && dbl.flash, JSON.stringify(dbl));
  check('transition labels written on board', dbl.labels.includes('CUT TO:') && dbl.labels.includes('SMASH CUT TO:'), JSON.stringify(dbl.labels));
  const elegant = await js(`(async () => {
    boardSel.clear(); boardSelArrow = null; renderStoryboard();
    await new Promise(r=>setTimeout(r,400));
    const arrows = [...document.querySelectorAll('.boardArrow.trans')];
    const cs = arrows.map(p => { const c = getComputedStyle(p);
      return { stroke: c.stroke, width: c.strokeWidth, opacity: c.opacity }; });
    const lab = document.querySelector('.boardArrowLabel');
    const lc = lab && getComputedStyle(lab);
    return { n: arrows.length, cs,
      pills: document.querySelectorAll('.boardArrowPill').length,
      label: lc && { fill: lc.fill, weight: lc.fontWeight, size: lc.fontSize } };
  })()`);
  check('elegant arrows muted 1.75px + pills', elegant.n === 2 && elegant.pills === 2 &&
    elegant.cs.every(c => c.width === '1.75px' && c.stroke !== 'rgb(240, 120, 24)') &&
    elegant.label.weight === '600', JSON.stringify(elegant));
  check('screenshot board elegant arrows', await shot('board-elegant-arrows-v245.png') > 8000);
  // Edit arrow label -> writes back to script
  const edit = await js(`(async () => {
    const a = curBoard().arrows.find(x=>x.transitionId==='t1');
    boardSelArrow = a.id; boardSel.clear(); renderStoryboard();
    await new Promise(r=>setTimeout(r,250));
    const inp = document.querySelector('#boardArrowLabel');
    inp.value = 'MATCH CUT TO:'; inp.dispatchEvent(new Event('change',{bubbles:true}));
    await new Promise(r=>setTimeout(r,300));
    return { block: state.blocks.find(b=>b.id==='t1').text,
      arrow: curBoard().arrows.find(x=>x.transitionId==='t1').label };
  })()`);
  check('arrow label edit writes back to script', edit.block === 'MATCH CUT TO:' && edit.arrow === 'MATCH CUT TO:', JSON.stringify(edit));
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
