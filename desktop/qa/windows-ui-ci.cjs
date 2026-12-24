'use strict';
/* Real-Windows UI test harness (GitHub Actions windows-latest).
 * Headed BrowserWindow (show:true) on the runner desktop, real input
 * events, screenshots of every view + interaction smoke + overflow
 * probes. NOT an installer test. Usage:
 *   electron desktop/qa/windows-ui-ci.cjs <scale> <w> <h> <outdir> */
const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs'); const path = require('path'); const os = require('os');
const rawArgs = process.argv.slice(2);
const args = rawArgs.filter(a => /^[\d.]+$/.test(a));
const scale = parseFloat(args[0] || '1');
const W = parseInt(args[1] || '1280', 10);
const H = parseInt(args[2] || '800', 10);
const OUT = [...rawArgs].reverse().find(a => (/[\\/]/.test(a) || a.includes('windows-ui')) && !a.endsWith('.cjs')) ||
  path.join(__dirname, '..', 'qa-screenshots', 'windows-ci');
fs.mkdirSync(OUT, { recursive: true });
const tag = `win-s${Math.round(scale * 100)}-${W}x${H}`;
app.commandLine.appendSwitch('force-device-scale-factor', String(scale));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'scenarist-winui-')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = []; const checks = [];
const check = (n, ok, x) => { checks.push({ name: n, ok: !!ok, detail: x || '' });
  console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); ok ? pass++ : (fail++, fails.push(n)); };
/* Watchdog: a hung harness must FAIL the job, not sit until the
   workflow timeout (which reads as infra flake, not a UI failure). */
const watchdog = setTimeout(() => {
  console.error('HARNESS TIMEOUT after 10 minutes');
  try { fs.writeFileSync(path.join(OUT, `${tag}-report.json`),
    JSON.stringify({ tag, platform: process.platform, pass, fail: fail + 1,
      fails: [...fails, 'harness-timeout'], checks, errors: ['timeout'] }, null, 2)); }
  catch { /* out dir gone */ }
  app.exit(2);
}, 10 * 60 * 1000);
const VIEWS = ['editor','corkboard','beats','outline','bible','scratchpad',
  'production','storyboard','coverage','continuity','schedule','budget',
  'callsheets','package','analytics','doctor','tableread'];

app.whenReady().then(async () => {
  const disp = screen.getPrimaryDisplay();
  console.log('PLATFORM', process.platform, os.release(), 'display',
    JSON.stringify(disp.size), 'scaleFactor', disp.scaleFactor, 'workArea', JSON.stringify(disp.workAreaSize));
  const win = new BrowserWindow({ width: W, height: H, show: true, title: 'Scenarist Windows UI test',
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async name => { await sleep(300);
    const img = await win.webContents.capturePage();
    const buf = img.toPNG();
    fs.writeFileSync(path.join(OUT, `${tag}-${name}.png`), buf);
    return buf.length; };
  const click = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    await sleep(60);
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(250); };
  const type = async text => { for (const ch of text) {
    win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(40); } await sleep(250); };
  const key = async (keyCode, modifiers) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: modifiers || [] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(200); };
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
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 2, bad: bad.slice(0, 10) };
  })()`);

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){} true`);
  await sleep(1800);
  let probe = await overflowProbe();
  check('headed window visible on Windows desktop', win.isVisible(), JSON.stringify(probe));
  check(`devicePixelRatio=${scale}`, Math.abs(probe.dpr - scale) < 0.02, 'dpr=' + probe.dpr);
  const launcherBytes = await shot('launcher');
  check('launcher screenshot non-blank', launcherBytes > 8000, launcherBytes + ' bytes');
  check('launcher no horizontal overflow', !probe.docOverflowX, JSON.stringify(probe.bad));

  await js(`openExampleProject(); window.confirm=()=>false; window.prompt=()=>null; true`);
  await sleep(900);

  /* Every view: screenshot + overflow */
  for (const v of VIEWS) {
    await js(`switchView(${JSON.stringify(v)}); true`); await sleep(650);
    const bytes = await shot('view-' + v);
    probe = await overflowProbe();
    check(`view ${v} screenshot`, bytes > 6000, bytes + ' bytes');
    check(`view ${v} controls in viewport`, probe.bad.length === 0 && !probe.docOverflowX,
      JSON.stringify(probe.bad));
  }

  /* Interaction: SmartType i -> INT., Elements double-space */
  await js(`switchView('editor'); true`); await sleep(600);
  const ed = await js(`(() => { const b=document.querySelector('textarea.blk'); if(!b) return null;
    b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect();
    return {x:r.left+80,y:r.top+10}; })()`);
  if (ed) {
    await click(ed.x, ed.y); await key('End'); await key('Return'); await sleep(350);
    await type('i'); await sleep(600);
    const smart = await js(`[...document.querySelectorAll('*')].filter(e=>/INT\\./.test(e.textContent||'') && e.children.length<3 && e.getBoundingClientRect().width>0).slice(0,3).map(e=>e.textContent.trim().slice(0,40))`);
    await shot('smarttype-i');
    check('SmartType i shows INT.', smart.length > 0, JSON.stringify(smart));
    await key('Escape'); await sleep(300);
    await key('a', ['control']); await key('Backspace'); await sleep(350);
    await key(' ', ['control']); await sleep(700);
    check('Elements menu (Ctrl+Space)', await js(`document.body.innerText.includes('Scene Heading')`));
    await shot('elements-menu');
    await key('Escape');
  } else check('editor block found', false);

  /* Storyboard dropdown real click + Ctrl+A cards only */
  await js(`switchView('storyboard'); true`); await sleep(800);
  const sel = await js(`(() => { const s=document.querySelector('select[data-board-size]'); if(!s) return null;
    s.scrollIntoView({block:'center'}); s.dataset.probe='alive'; const r=s.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
  if (sel) {
    await click(sel.x, sel.y); await sleep(500);
    check('shot-size dropdown survives click', await js(`!!document.querySelector('select[data-probe="alive"]')`));
    await shot('board-dropdown');
    await key('Escape');
  } else check('shot-size select exists', false);
  await click(W / 2, H / 2); await key('a', ['control']); await sleep(400);
  const selText = await js(`String(window.getSelection())`);
  check('Ctrl+A board selects no UI text', selText.trim() === '', JSON.stringify(selText.slice(0, 60)));
  await shot('board-ctrl-a');

  /* Export dialog */
  await js(`switchView('editor'); true`); await sleep(600);
  const expBtn = await js(`(() => { const b=[...document.querySelectorAll('button')].find(x=>/Export/.test(x.textContent)); if(!b) return null; const r=b.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
  if (expBtn) await click(expBtn.x, expBtn.y); await sleep(800);
  check('export dialog opens', await js(`document.body.innerText.toLowerCase().includes('title page')`));
  await shot('export-dialog');
  probe = await overflowProbe();
  check('export dialog in viewport', probe.bad.length === 0, JSON.stringify(probe.bad));
  await key('Escape');

  /* Themes + RO spot checks */
  for (const theme of ['light', 'sepia']) {
    await js(`setTheme(${JSON.stringify(theme)}); switchView('editor'); true`); await sleep(500);
    await shot('theme-' + theme);
  }
  await js(`setTheme('dark'); true`); await sleep(300);

  /* RO chrome at this width: Romanian labels are the long ones that
     overflowed the topbar/subnav at the 900px minimum window. */
  await js(`setLanguage('ro'); switchView('production'); true`); await sleep(700);
  await shot('ro-production');
  probe = await overflowProbe();
  check('RO production no horizontal overflow', !probe.docOverflowX,
    JSON.stringify(probe.bad));
  const topbar = await js(`(() => { const t = document.querySelector('#topbar');
    const s = document.querySelector('#stageBar');
    return { topbarScroll: t ? t.scrollWidth - t.clientWidth : 0,
      stageScroll: s ? s.scrollWidth - s.clientWidth : 0 }; })()`);
  check('RO topbar/stageBar do not clip', topbar.topbarScroll <= 2 && topbar.stageScroll <= 2,
    JSON.stringify(topbar));
  await js(`setLanguage('en'); true`); await sleep(300);

  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  /* A run that somehow executed almost no checks is a failure, not a
     pass: guard against early-return regressions in this harness. */
  check('harness ran the full check suite', pass + fail >= 40,
    (pass + fail) + ' checks');
  const report = { tag, platform: process.platform, osRelease: os.release(),
    display: disp.size, displayScaleFactor: disp.scaleFactor, pass, fail, fails, checks, errors };
  fs.writeFileSync(path.join(OUT, `${tag}-report.json`), JSON.stringify(report, null, 2));
  console.log(`RESULT ${tag}: ${pass} pass, ${fail} fail` + (fails.length ? ' FAILS=' + fails.join(';') : ''));
  clearTimeout(watchdog);
  app.exit(fail ? 1 : 0);
}).catch(e => { clearTimeout(watchdog);
  console.error('HARNESS ERROR', e);
  try { fs.writeFileSync(path.join(OUT, `${tag}-report.json`),
    JSON.stringify({ tag, platform: process.platform, pass, fail: fail + 1,
      fails: [...fails, 'harness-error'], checks,
      errors: [String((e && e.stack) || e)] }, null, 2)); }
  catch { /* out dir gone */ }
  app.exit(2); });
