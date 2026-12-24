'use strict';
/* Headed Windows-simulation QA (Fredy: "simulezi Windows, cu head nu headless").
 * Real shown window under Xvfb, Windows-like sizes + DPI scale factors
 * (100/125/150% via --force-device-scale-factor), real mouse/keyboard
 * input events, screenshots saved for visual inspection, overflow probes.
 * Run per scale: xvfb-run -a -s "-screen 0 2560x1600x24" \
 *   desktop/.cache/raw-electron/electron --no-sandbox \
 *   desktop/qa/headed-windows-sim.cjs <scale> <w> <h> */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const args = process.argv.slice(2).filter(a => /^[\d.]+$/.test(a));
const scale = parseFloat(args[0] || '1');
const W = parseInt(args[1] || '1920', 10);
const H = parseInt(args[2] || '1080', 10);
app.commandLine.appendSwitch('force-device-scale-factor', String(scale));
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-headed-')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
const check = (n, ok, x) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); ok ? pass++ : (fail++, fails.push(n)); };
const shotDir = path.join(__dirname, '..', 'qa-screenshots', 'headed');
fs.mkdirSync(shotDir, { recursive: true });
const tag = `s${Math.round(scale * 100)}-${W}x${H}`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: W, height: H, show: true, title: 'Scenarist headed sim',
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async name => {
    await sleep(250);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(shotDir, `${tag}-${name}.png`), img.toPNG());
  };
  const click = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    await sleep(60);
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(220);
  };
  const type = async text => {
    for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(35); }
    await sleep(200);
  };
  const key = async (keyCode, modifiers) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(180);
  };
  const overflowProbe = () => js(`(() => {
    const bad = [];
    for (const el of document.querySelectorAll('button,select,input,.card,[class*=card]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      let scrollable=false; for(let a=el.parentElement;a;a=a.parentElement){const o=getComputedStyle(a); if(/(auto|scroll)/.test(o.overflowX+o.overflowY)){scrollable=true;break;}}
      if (!scrollable && (r.right > innerWidth + 2 || r.bottom > innerHeight + 2 || r.left < -2))
        bad.push((el.tagName + ':' + (el.textContent || el.value || '').trim().slice(0, 30)) +
          ' @' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    return { dpr: devicePixelRatio, iw: innerWidth, ih: innerHeight,
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 2, bad: bad.slice(0, 12) };
  })()`);

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){} true`);
  await sleep(1500);
  let probe = await overflowProbe();
  check(`headed window shown, dpr=${scale}`, win.isVisible() && Math.abs(probe.dpr - scale) < 0.01, JSON.stringify(probe));
  await shot('launcher');
  check('launcher no horizontal doc overflow', !probe.docOverflowX, JSON.stringify(probe.bad));

  await js(`openExampleProject(); true`); await sleep(800);
  await js(`window.confirm=()=>false; window.prompt=()=>null; true`);
  await shot('write-example');
  probe = await overflowProbe();
  check('write view controls in viewport', probe.bad.length === 0, JSON.stringify(probe.bad));

  /* Real typing: new block, SmartType i -> INT. suggestion */
  const ed = await js(`(() => { const b=document.querySelector('textarea.blk'); if(!b) return null;
    b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect();
    return {x:r.left+80,y:r.top+10}; })()`);
  if (ed) {
    await click(ed.x, ed.y);
    await key('End'); await key('Return'); await sleep(300);
    await type('i'); await sleep(500);
    const smart = await js(`(() => { const els=[...document.querySelectorAll('*')].filter(e=>/INT\\./.test(e.textContent||'') && e.children.length<3 && e.getBoundingClientRect().width>0);
      return els.slice(0,3).map(e=>e.textContent.trim().slice(0,40)); })()`);
    await shot('smarttype-i');
    check('SmartType i shows INT. suggestion', smart.length > 0, JSON.stringify(smart));
    await key('Escape');
    /* Elements menu double-space on empty block */
    await key('Backspace'); await sleep(200);
    await type('  '); await sleep(500);
    const elements = await js(`document.body.innerText.includes('Scene Heading')`);
    await shot('elements-menu');
    check('double-space Elements menu opens', elements);
    await key('Escape');
  } else check('editor block found', false);

  /* Storyboard headed: dropdown real click + blocks mode */
  await js(`switchView('storyboard'); true`); await sleep(700);
  await shot('storyboard');
  probe = await overflowProbe();
  check('storyboard controls in viewport', probe.bad.length === 0, JSON.stringify(probe.bad));
  const sel = await js(`(() => { const s=document.querySelector('select[data-board-size]'); if(!s) return null;
    s.scrollIntoView({block:'center'}); s.dataset.probe='alive'; const r=s.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
  if (sel) {
    await click(sel.x, sel.y); await sleep(400);
    const alive = await js(`!!document.querySelector('select[data-probe="alive"]')`);
    check('shot-size select survives real click (headed)', alive);
    await key('Escape');
  } else check('shot-size select exists', false);

  /* Export dialog + settings */
  await js(`switchView('editor'); true`); await sleep(500);
  const expBtn = await js(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/Export/.test(x.textContent)); if(!b) return null; const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
  if (expBtn) await click(expBtn.x, expBtn.y); await sleep(700);
  const exp = await js(`document.body.innerText.toLowerCase().includes('title page')`);
  await shot('export-dialog');
  probe = await overflowProbe();
  check('export dialog opens, in viewport', exp && probe.bad.length === 0, JSON.stringify(probe.bad));
  await key('Escape'); await sleep(300);

  /* Ctrl+A on storyboard selects cards only */
  await js(`switchView('storyboard'); true`); await sleep(600);
  await click(W / scale / 2, H / scale / 2);
  await key('a', ['control']); await sleep(400);
  const selText = await js(`String(window.getSelection())`);
  check('Ctrl+A board: no UI text selected', selText.trim() === '', JSON.stringify(selText.slice(0, 60)));
  await shot('board-ctrl-a');

  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`RESULT ${tag}: ${pass} pass, ${fail} fail` + (fails.length ? ' FAILS=' + fails.join(';') : ''));
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error('HARNESS ERROR', e); app.exit(2); });
