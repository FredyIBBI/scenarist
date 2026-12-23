'use strict';
/* v2.4.1 navigator: drag widths 40-360 step 10, empty+populated,
   zoom 100/150/200, themes, EN/RO. Fredy bug: empty-state text
   clipped letter-by-letter in rail. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x) => { console.log((ok?'PASS ':'FAIL ')+n+(x?' — '+x:'')); ok?pass++:fail++; };
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-v241-')));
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
    fs.writeFileSync(path.join(OUT,name), img.toPNG()); console.log(name); };
  await win.loadFile(path.join(__dirname,'..','app','index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){} true`);
  await sleep(1400);
  await js(`closeStartScreen(false); switchView('editor');
    document.body.classList.remove('nav-collapsed'); true`);
  const probe = () => js(`(() => {
    const nav = document.querySelector('#navigator');
    const nr = nav.getBoundingClientRect();
    const vis = sel => { const el = document.querySelector(sel);
      if (!el) return null; const r = el.getBoundingClientRect();
      return { display: getComputedStyle(el).display, w: r.width,
        left: r.left, right: r.right, text: el.textContent.trim().slice(0,30) }; };
    const strip = document.querySelector('#writeStrip');
    const center = document.querySelector('#center');
    return { navW: nr.width, navLeft: nr.left, navRight: nr.right,
      rail: document.body.classList.contains('nav-rail'),
      empty: vis('#sceneList .emptyState'), main: vis('.sceneItem .sceneMain'),
      head: vis('#navigator h3'), add: vis('#addScene'),
      stripLeft: strip ? strip.getBoundingClientRect().left : 0,
      centerLeft: center ? center.getBoundingClientRect().left : 0,
      innerW: innerWidth, docOverflow: document.documentElement.scrollWidth - innerWidth };
  })()`);
  const sweep = async label => {
    let bad = [];
    for (let w = 40; w <= 360; w += 10) {
      await js(`applyNavWidth(${w}, false); true`); await sleep(30);
      const p = await probe();
      const expectRail = w < 150 || p.innerW <= 900;
      if (expectRail && !(p.navW <= 60 && (p.rail || p.innerW <= 900))) bad.push(w+':not-rail '+p.navW);
      if (!expectRail && !(p.navW >= 196 && p.navW <= 360)) bad.push(w+':width '+p.navW);
      // No visible text may extend beyond navigator bounds
      for (const k of ['empty','main','head']) {
        const v = p[k];
        if (v && v.display !== 'none' && v.w > 0 &&
            (v.left < p.navLeft - 1 || v.right > p.navRight + 1))
          bad.push(w+':'+k+' clipped '+JSON.stringify(v)+' nav '+p.navLeft+'-'+p.navRight);
      }
      if (expectRail && p.empty && p.empty.display !== 'none')
        bad.push(w+':empty visible in rail');
      if (p.stripLeft < p.navRight - 1) bad.push(w+':strip under nav');
    }
    check('width sweep 40-360 step10 ' + label, bad.length === 0, bad.slice(0,4).join(' | '));
  };
  // EMPTY state (Fredy screenshot)
  await js(`state.blocks = [{id:'b1',kind:'action',text:'Opening.'}];
    selSceneId = null; renderNavigator(); renderEditor(); true`);
  await sleep(300);
  await sweep('empty EN');
  await js(`applyNavWidth(244,false); true`); await sleep(250);
  await shot('navigator-empty-v241.png');
  await js(`applyNavWidth(60,false); true`); await sleep(250);
  await shot('navigator-rail-empty-v241.png');
  // POPULATED
  await js(`state.blocks = [
    {id:'s1',kind:'sceneHeading',text:'INT. CENTRUL VECHI - NOAPTE'},
    {id:'b2',kind:'action',text:'x'},
    {id:'s2',kind:'sceneHeading',text:'EXT. STRADA DE MARMURA - ZI'},
    {id:'b3',kind:'action',text:'y'}];
    selSceneId='s1'; renderNavigator(); renderEditor(); true`);
  await sleep(300);
  await sweep('populated EN');
  await js(`applyNavWidth(46,false); true`); await sleep(250);
  await shot('navigator-rail-populated-v241.png');
  // Zoom + themes + RO, empty again
  await js(`state.blocks=[{id:'b1',kind:'action',text:''}]; selSceneId=null;
    renderNavigator(); true`);
  for (const z of [1, 1.5, 2]) {
    win.webContents.setZoomFactor(z); await sleep(250);
    await sweep('empty zoom ' + Math.round(z*100) + '%');
  }
  win.webContents.setZoomFactor(1);
  for (const th of ['dark','light','sepia']) {
    await js(`document.body.dataset.theme='${th}'; true`); await sleep(150);
    await sweep('empty theme ' + th);
  }
  await js(`document.body.dataset.theme='light';
    try{localStorage.setItem('scenarist-lang','ro')}catch(e){}
    if (typeof applyLanguage==='function') applyLanguage(); true`);
  await sleep(400);
  await sweep('empty RO light');
  await js(`applyNavWidth(244,false); true`); await sleep(250);
  await shot('navigator-empty-ro-v241.png');
  // Export dialog: no clipping any window/zoom (Fredy screenshot)
  await js(`document.body.dataset.theme='light'; applyNavWidth(244,false);
    state.title='IOANAS'; openExportModal(); true`);
  for (const [w,z] of [[1440,1],[1024,1],[800,1],[1440,1.5],[1440,2],[640,1]]) {
    win.setSize(w,900); win.webContents.setZoomFactor(z); await sleep(350);
    const ex = await js(`(() => { const card=document.querySelector('#docCard');
      const cr=card.getBoundingClientRect();
      const bad=[...card.querySelectorAll('h2,h3,label,input,select,button')]
        .filter(el=>{const r=el.getBoundingClientRect();
          return r.width>0 && (r.left<cr.left-1||r.right>cr.right+1);})
        .map(el=>el.id||el.className||el.tagName);
      const cb=document.querySelector('#exSceneNums').getBoundingClientRect();
      const lab=document.querySelector('#exSceneNums').closest('label').getBoundingClientRect();
      return {cardL:cr.left,cardR:cr.right,innerW:innerWidth,bad:bad.slice(0,5),
        cbW:cb.width,cbLeft:cb.left-lab.left,
        scrollX:card.scrollWidth-card.clientWidth}; })()`);
    check('export dialog fits '+w+'px zoom '+Math.round(z*100)+'%',
      ex.cardL>=-1 && ex.cardR<=ex.innerW+1 && ex.bad.length===0 &&
      ex.cbW<=20 && ex.cbLeft<4 && ex.scrollX<=1, JSON.stringify(ex));
    if (w===1440&&z===1) await shot('export-dialog-v241.png');
    if (w===800) await shot('export-dialog-narrow-v241.png');
  }
  win.setSize(1440,900); win.webContents.setZoomFactor(1);
  await js(`closeDocModal(); true`); await sleep(200);
  // Drag handle real pointer events
  const drag = await js(`(() => { applyNavWidth(244,false);
    const rz = document.querySelector('#navResize');
    const r = rz.getBoundingClientRect();
    const opts = x => ({bubbles:true, clientX:x, clientY:r.top+100, pointerId:1});
    rz.dispatchEvent(new PointerEvent('pointerdown', opts(r.left)));
    document.dispatchEvent(new PointerEvent('pointermove', opts(r.left-160)));
    document.dispatchEvent(new PointerEvent('pointerup', opts(r.left-160)));
    return { w: document.querySelector('#navigator').getBoundingClientRect().width,
      rail: document.body.classList.contains('nav-rail'),
      saved: localStorage.getItem('scenarist-nav-width') }; })()`);
  check('real drag to rail + persisted', drag.w <= 60 && drag.rail && drag.saved === '46',
    JSON.stringify(drag));
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`v241 navigator smoke: ${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
