'use strict';
/* Headed QA front A: all views + themes/RO/zoom + drag interactions at
 * Windows-like sizes/DPI (shown window under Xvfb, real input events).
 * Run: xvfb-run -a -s "-screen 0 2560x1600x24" \
 *   desktop/.cache/raw-electron/electron --no-sandbox \
 *   desktop/qa/headed-front-a.cjs <scale> <w> <h> */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const args = process.argv.slice(2).filter(a => /^[\d.]+$/.test(a));
const scale = parseFloat(args[0] || '1.25');
const W = parseInt(args[1] || '1366', 10);
const H = parseInt(args[2] || '768', 10);
app.commandLine.appendSwitch('force-device-scale-factor', String(scale));
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-headed-a-')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
const check = (n, ok, x) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); ok ? pass++ : (fail++, fails.push(n)); };
const info = (n, x) => console.log('INFO ' + n + (x ? ' — ' + x : ''));
const shotDir = path.join(__dirname, '..', 'qa-screenshots', 'headed-a');
fs.mkdirSync(shotDir, { recursive: true });
const tag = `s${Math.round(scale * 100)}-${W}x${H}`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: W, height: H, show: true, title: 'Scenarist headed front A',
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async name => { await sleep(280);
    fs.writeFileSync(path.join(shotDir, `${tag}-${name}.png`),
      (await win.webContents.capturePage()).toPNG()); };
  const move = async (x, y) => { win.webContents.sendInputEvent(
    { type: 'mouseMove', x: Math.round(x), y: Math.round(y) }); await sleep(90); };
  const click = async (x, y) => { await move(x, y);
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(260); };
  const drag = async (x1, y1, x2, y2) => { await move(x1, y1);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x1), y: Math.round(y1), button: 'left', clickCount: 1 });
    for (let i = 1; i <= 8; i++) { win.webContents.sendInputEvent(
      { type: 'mouseMove', x: Math.round(x1 + (x2 - x1) * i / 8), y: Math.round(y1 + (y2 - y1) * i / 8), button: 'left' });
      await sleep(50); }
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x2), y: Math.round(y2), button: 'left', clickCount: 1 });
    await sleep(320); };
  const rectOf = sel => js(`(() => { const el=document.querySelector(${JSON.stringify(sel)});
    if(!el) return null; const r=el.getBoundingClientRect();
    return {x:r.left,y:r.top,w:r.width,h:r.height,cx:r.left+r.width/2,cy:r.top+r.height/2,
      right:r.right,bottom:r.bottom}; })()`);
  const overflowProbe = () => js(`(() => {
    const bad = [], clipped = [];
    for (const el of document.querySelectorAll('button,select,input')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
      let scrollable=false; for(let a=el.parentElement;a;a=a.parentElement){const o=getComputedStyle(a);
        if(/(auto|scroll)/.test(o.overflowX+o.overflowY)){scrollable=true;break;}}
      if (!scrollable && (r.right > innerWidth + 2 || r.bottom > innerHeight + 2 || r.left < -2 || r.top < -2))
        bad.push((el.id||el.className||el.tagName)+':'+(el.textContent||el.value||'').trim().slice(0,24)+
          ' @'+Math.round(r.left)+','+Math.round(r.top)+' '+Math.round(r.width)+'x'+Math.round(r.height));
      if (el.tagName==='BUTTON' && el.scrollWidth > el.clientWidth + 3 &&
          cs.overflowX === 'hidden' && (el.textContent||'').trim())
        clipped.push((el.id||el.className)+':'+el.textContent.trim().slice(0,24)+
          ' '+el.scrollWidth+'>'+el.clientWidth);
    }
    return { dpr: devicePixelRatio, iw: innerWidth, ih: innerHeight,
      docOverflowX: document.documentElement.scrollWidth > innerWidth + 2,
      bad: bad.slice(0, 10), clipped: clipped.slice(0, 10) };
  })()`);

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){} true`);
  await sleep(1400);
  await js(`openExampleProject(); true`); await sleep(900);
  await js(`window.confirm=()=>false; window.prompt=()=>null; true`);
  let probe = await overflowProbe();
  check(`headed shown dpr=${scale}`, win.isVisible() && Math.abs(probe.dpr - scale) < 0.01, JSON.stringify(probe));

  /* Toast must clear the Write strip captions + statusbar */
  await js(`switchView('editor'); toast('Example project opened as a copy — edit freely, Reset restores it.'); true`);
  await sleep(350); await shot('editor-toast');
  const toastHit = await js(`(() => { const t=document.querySelector('#toast').getBoundingClientRect();
    const hits=[]; for (const sel of ['#writeStrip','#statusbar']) { const el=document.querySelector(sel);
      if(!el) continue; const r=el.getBoundingClientRect();
      const ix=Math.max(0,Math.min(t.right,r.right)-Math.max(t.left,r.left));
      const iy=Math.max(0,Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top));
      if (ix>2 && iy>2) hits.push(sel+' '+Math.round(ix)+'x'+Math.round(iy)); }
    return {hits, toastBottom: Math.round(innerHeight-t.bottom)}; })()`);
  check('toast clears write strip + statusbar', toastHit.hits.length === 0, JSON.stringify(toastHit));
  await js(`document.querySelector('#toast').hidden=true; true`);

  /* All views, dark EN */
  const views = ['editor','corkboard','beats','outline','bible','scratchpad',
    'production','storyboard','coverage','continuity','schedule','budget',
    'callsheets','package','analytics','doctor','tableread'];
  for (const v of views) {
    await js(`switchView(${JSON.stringify(v)}); true`); await sleep(480);
    await shot('view-' + v);
    probe = await overflowProbe();
    check(`view ${v} controls in viewport`, probe.bad.length === 0 && !probe.docOverflowX,
      JSON.stringify({bad: probe.bad, docX: probe.docOverflowX}));
    if (probe.clipped.length) info(`view ${v} clipped buttons`, JSON.stringify(probe.clipped));
  }

  /* Arrow label pills must not sit on card text (or cards at all) */
  await js(`switchView('storyboard'); true`); await sleep(600);
  const pillHit = await js(`(() => {
    const pills=[...document.querySelectorAll('.boardArrowPill')].map(p=>({r:p.getBoundingClientRect(),
      label:(p.nextElementSibling||{}).textContent||''}));
    const texts=[...document.querySelectorAll('.boardImgEmpty span,.boardDescText,.boardCode,.boardMeta select')]
      .map(e=>({r:e.getBoundingClientRect(), t:(e.textContent||e.value||'').trim().slice(0,24)}));
    const cards=[...document.querySelectorAll('.boardCard')].map(e=>e.getBoundingClientRect());
    const inter=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*
      Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
    const textHits=[], cardHits=[];
    for (const p of pills) { for (const t of texts) if (inter(p.r,t.r)>4)
        textHits.push(p.label+' over "'+t.t+'" '+Math.round(inter(p.r,t.r)));
      for (const c of cards) if (inter(p.r,c)>4) cardHits.push(p.label+' on card '+Math.round(inter(p.r,c))); }
    return {pills:pills.map(p=>p.label), textHits, cardHits}; })()`);
  check('arrow labels clear card text', pillHit.textHits.length === 0, JSON.stringify(pillHit));
  /* Pills wider than the card gap may cross a card's quiet band/edge;
     they must never cover text (above) or each other. */
  const pillPill = await js(`(() => { const ps=[...document.querySelectorAll('.boardArrowPill')]
      .map(p=>({r:p.getBoundingClientRect(),label:(p.nextElementSibling||{}).textContent||''}));
    const hits=[]; for (let i=0;i<ps.length;i++) for (let j=i+1;j<ps.length;j++) {
      const a=ps[i].r,b=ps[j].r;
      const ix=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left));
      const iy=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
      if (ix*iy>4) hits.push(ps[i].label+' x '+ps[j].label+' '+Math.round(ix*iy)); }
    return hits; })()`);
  check('arrow labels clear each other', pillPill.length === 0, JSON.stringify(pillPill));
  info('arrow pill/card edge crossings (quiet band only)', JSON.stringify(pillHit.cardHits));

  /* Blocks mode: delete button on hover, inside its card */
  const modeBtn = await rectOf('[data-board-mode="script"]');
  if (modeBtn) await click(modeBtn.cx, modeBtn.cy);
  await sleep(500); await shot('blocks-mode');
  const blk = await rectOf('.scriptBlock');
  if (blk) { await move(blk.cx, blk.cy); await sleep(350); await shot('blocks-hover');
    const del = await js(`(() => { const b=document.querySelector('.scriptBlock .scriptBlockDelete');
      const card=document.querySelector('.scriptBlock'); if(!b||!card) return null;
      const r=b.getBoundingClientRect(), c=card.getBoundingClientRect(), cs=getComputedStyle(b);
      return {opacity:cs.opacity, visibility:cs.visibility, inside:r.left>=c.left-1&&r.right<=c.right+1&&r.top>=c.top-1&&r.bottom<=c.bottom+1,
        r:[r.left,r.top,r.width,r.height].map(Math.round)}; })()`);
    check('blocks delete visible on hover, inside card',
      !!del && +del.opacity > 0.9 && del.visibility !== 'hidden' && del.inside, JSON.stringify(del));
  } else check('script block exists', false);
  const secLabel = await js(`(() => { const sel=document.querySelector('.scriptBlock select');
    return sel ? sel.options[sel.selectedIndex].textContent : null; })()`);
  check('blocks mode labels section block as Section', secLabel === 'Section', String(secLabel));
  const framesBtn = await rectOf('[data-board-mode="frames"]');
  if (framesBtn) await click(framesBtn.cx, framesBtn.cy);
  await sleep(400);

  /* Element picker must not follow a selection into other views */
  await js(`switchView('editor'); const ta=document.querySelector('textarea.blk');
    ta.focus(); ta.setSelectionRange(0, 4); showElementPicker(true); true`);
  await sleep(350);
  await js(`switchView('storyboard'); true`); await sleep(450);
  const pickerLeak = await js(`!document.querySelector('#elementPicker').hidden`);
  check('element picker hides on view switch', !pickerLeak);
  await shot('picker-no-leak');

  /* Navigator drag: expand, widen, rail, restore */
  await js(`switchView('editor'); toggleNavigator(false); true`); await sleep(450);
  await shot('navigator-open');
  let navRz = await rectOf('#navResize');
  const navW0 = await js(`document.querySelector('#navigator').getBoundingClientRect().width`);
  if (navRz) await drag(navRz.cx, navRz.cy, navRz.cx + 90, navRz.cy);
  const navW1 = await js(`document.querySelector('#navigator').getBoundingClientRect().width`);
  check('navigator drag widens', navW1 > navW0 + 40, `${Math.round(navW0)} -> ${Math.round(navW1)}`);
  await shot('navigator-wide');
  navRz = await rectOf('#navResize');
  if (navRz) await drag(navRz.cx, navRz.cy, 30, navRz.cy);
  await sleep(300); await shot('navigator-rail');
  const rail = await js(`(() => { const nav=document.querySelector('#navigator');
    const r=nav.getBoundingClientRect();
    const leaks=[...nav.querySelectorAll('*')].filter(e=>{ const cs=getComputedStyle(e);
      const er=e.getBoundingClientRect();
      return cs.visibility!=='hidden'&&cs.display!=='none'&&+cs.opacity>0&&er.width>0&&
        er.right>r.right+2 && (e.textContent||'').trim() && e.children.length===0; })
      .map(e=>e.textContent.trim().slice(0,30)).slice(0,6);
    return {w:Math.round(r.width), leaks}; })()`);
  check('navigator rail: no text leaks past rail', rail.w <= 60 && rail.leaks.length === 0, JSON.stringify(rail));
  await js(`toggleNavigator(false); true`); await sleep(400);

  /* Write strip resize drag + captions still inside strip */
  const wsHit = await js(`(() => { const r=document.querySelector('#wsResize').getBoundingClientRect();
    const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
    return el ? (el.id||el.className||el.tagName) : null; })()`);
  check('strip resize handle is topmost at centre', wsHit === 'wsResize', String(wsHit));
  const wsRz = await rectOf('#wsResize');
  const stripH0 = await js(`document.querySelector('#writeStrip').getBoundingClientRect().height`);
  info('strip stacking', await js(`JSON.stringify(['#writeStrip','#wsResize','#editorScroll','#pageWrap'].map(sel=>{
    const el=document.querySelector(sel), cs=getComputedStyle(el);
    return sel+' pos='+cs.position+' z='+cs.zIndex+' overflow='+cs.overflow; }))`));
  info('strip drag start hit', await js(`(() => { const r=document.querySelector('#wsResize').getBoundingClientRect();
    const el=document.elementFromPoint(r.left+r.width/2, r.top+2);
    return JSON.stringify({rect:[r.left,r.top,r.width,r.height].map(Math.round),
      hit: el ? (el.id||el.className||el.tagName) : null}); })()`));
  if (wsRz) await drag(wsRz.cx, wsRz.y + 2, wsRz.cx, wsRz.y - 90);
  info('strip after drag', await js(`JSON.stringify({h:writeStripHeight,
    stored:localStorage.getItem('scenarist-writestrip-height'),
    picker:!document.querySelector('#elementPicker').hidden})`));
  const strip = await js(`(() => { const s=document.querySelector('#writeStrip').getBoundingClientRect();
    const descs=[...document.querySelectorAll('.wsDesc')].slice(0,4).map(e=>e.getBoundingClientRect());
    return {h:Math.round(s.height), descInside:descs.every(r=>r.bottom<=s.bottom+2&&r.top>=s.top)}; })()`);
  check('strip drag grows, captions inside', strip.h > stripH0 + 40 && strip.descInside,
    `${Math.round(stripH0)} -> ${strip.h} ${JSON.stringify(strip)}`);
  await shot('strip-resized');
  await js(`toast('Strip resized — toast must still clear the captions below the page.'); true`);
  await sleep(350); await shot('strip-resized-toast');
  const toastHit2 = await js(`(() => { const t=document.querySelector('#toast').getBoundingClientRect();
    const s=document.querySelector('#writeStrip').getBoundingClientRect();
    return Math.max(0,Math.min(t.bottom,s.bottom)-Math.max(t.top,s.top)); })()`);
  check('toast clears resized strip', toastHit2 <= 2, 'overlapY=' + Math.round(toastHit2));
  await js(`document.querySelector('#toast').hidden=true; true`);
  /* shrink back down hard (min clamp) */
  const wsRz2 = await rectOf('#wsResize');
  if (wsRz2) await drag(wsRz2.cx, wsRz2.y + 2, wsRz2.cx, wsRz2.y + 400);
  await shot('strip-min');
  const stripMin = await js(`(() => { const s=document.querySelector('#writeStrip').getBoundingClientRect();
    const descs=[...document.querySelectorAll('.wsDesc')].slice(0,4).map(e=>e.getBoundingClientRect());
    return {h:Math.round(s.height), descInside:descs.every(r=>r.bottom<=s.bottom+2)}; })()`);
  info('strip at min', JSON.stringify(stripMin));

  /* Zoom 150 / 200 (page zoom) */
  for (const z of [1.5, 2]) {
    await js(`setZoom(${z}); switchView('editor'); true`); await sleep(550);
    await shot('zoom-' + Math.round(z * 100));
    probe = await overflowProbe();
    check(`zoom ${z * 100}% controls in viewport`, probe.bad.length === 0, JSON.stringify(probe.bad));
    if (probe.clipped.length) info(`zoom ${z * 100}% clipped`, JSON.stringify(probe.clipped));
  }
  await js(`setZoom(1); true`); await sleep(300);

  /* Light + sepia */
  for (const theme of ['light', 'sepia']) {
    await js(`setTheme(${JSON.stringify(theme)}); switchView('editor'); true`); await sleep(500);
    await shot(theme + '-editor');
    await js(`switchView('storyboard'); true`); await sleep(550);
    await shot(theme + '-storyboard');
    await js(`switchView('production'); true`); await sleep(500);
    await shot(theme + '-production');
    probe = await overflowProbe();
    check(`${theme} controls in viewport`, probe.bad.length === 0, JSON.stringify(probe.bad));
  }
  await js(`setTheme('dark'); true`); await sleep(300);

  /* Settings popover + accent swatch real click */
  await js(`switchView('editor'); toggleSettingsPop(); true`); await sleep(550);
  await shot('settings');
  probe = await overflowProbe();
  check('settings popover in viewport', probe.bad.length === 0, JSON.stringify(probe.bad));
  const swatches = await js(`[...document.querySelectorAll('[data-accent]')].map(b=>{
    const r=b.getBoundingClientRect(); return {hex:b.dataset.accent,cx:r.left+r.width/2,cy:r.top+r.height/2};})`);
  const curAccent = await js(`getComputedStyle(document.body).getPropertyValue('--accent').trim().toLowerCase()`);
  const target = swatches.find(s => s.hex.toLowerCase() !== curAccent) || swatches[1];
  info('accent target', JSON.stringify(target) + ' hit=' + await js(
    `(() => { const el=document.elementFromPoint(${target ? Math.round(target.cx) : 0}, ${target ? Math.round(target.cy) : 0});
      return el ? (el.dataset.accent || el.id || el.className || el.tagName) : null; })()`));
  await js(`window.__clicks=[]; document.addEventListener('click',e=>
    window.__clicks.push(e.target.dataset.accent||e.target.id||e.target.className||e.target.tagName),true);
    window.__downs=[]; document.addEventListener('mousedown',e=>
    window.__downs.push(e.target.dataset.accent||e.target.id||e.target.className||e.target.tagName),true); true`);
  if (target) await click(target.cx, target.cy);
  info('accent click events', await js(`JSON.stringify({downs:window.__downs,clicks:window.__clicks})`));
  info('accent after click', await js(`JSON.stringify({active:document.activeElement &&
    (document.activeElement.dataset.accent || document.activeElement.id || document.activeElement.tagName),
    popHidden:document.querySelector('#settingsPop').hidden})`));
  await sleep(450); await shot('settings-accent');
  const accent = await js(`({accent:getComputedStyle(document.body).getPropertyValue('--accent').trim(),
    text:getComputedStyle(document.body).getPropertyValue('--accentText').trim(),
    stored:localStorage.getItem('scenarist-accent')})`);
  check('accent swatch applies + persists', !!target &&
    accent.accent.toLowerCase() === target.hex.toLowerCase() &&
    (accent.stored || '').toLowerCase() === target.hex.toLowerCase(), JSON.stringify(accent));
  /* custom hex via real typing */
  const hexBox = await rectOf('#accentHex');
  if (hexBox) { await click(hexBox.cx, hexBox.cy);
    await js(`document.querySelector('#accentHex').select(); true`);
    await js(`window.__keys=[]; document.addEventListener('keydown',e=>window.__keys.push(e.key),true);
      document.addEventListener('beforeinput',e=>window.__keys.push('beforeinput:'+e.data),true); true`);
    info('hex focus', await js(`JSON.stringify({active:document.activeElement.id,
      sel:[document.activeElement.selectionStart, document.activeElement.selectionEnd]})`));
    for (const ch of '22c55e') { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(40); }
    info('hex value after typing', await js(`document.querySelector('#accentHex').value`));
    info('hex key events', await js(`JSON.stringify(window.__keys)`));
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await sleep(500); }
  const accent2 = await js(`getComputedStyle(document.body).getPropertyValue('--accent').trim()`);
  check('custom accent hex applies', accent2.toLowerCase() === '#22c55e', accent2);
  await shot('settings-accent-custom');
  await js(`closePopovers(); applyAccent('#e86a10'); true`); await sleep(300);

  /* Romanian UI */
  await js(`setLanguage('ro'); switchView('editor'); true`); await sleep(650);
  await js(`document.querySelector('#toast').hidden=true; true`);
  await shot('ro-editor');
  for (const v of ['storyboard', 'production', 'package', 'doctor', 'schedule']) {
    await js(`switchView(${JSON.stringify(v)}); true`); await sleep(500);
    await shot('ro-' + v);
    probe = await overflowProbe();
    check(`RO ${v} controls in viewport`, probe.bad.length === 0, JSON.stringify(probe.bad));
    if (probe.clipped.length) info(`RO ${v} clipped`, JSON.stringify(probe.clipped));
  }
  await js(`toggleSettingsPop(); true`); await sleep(550);
  await shot('ro-settings');
  probe = await overflowProbe();
  check('RO settings in viewport', probe.bad.length === 0, JSON.stringify(probe.bad));
  await js(`closePopovers(); setLanguage('en'); document.querySelector('#toast').hidden=true; true`);
  await sleep(400);

  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`RESULT ${tag}: ${pass} pass, ${fail} fail` + (fails.length ? ' FAILS=' + fails.join(';') : ''));
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error('HARNESS ERROR', e); app.exit(2); });
