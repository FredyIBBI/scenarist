'use strict';
/* UI bug hunt harness v2.3.1 — expanded sizes/zoom/long-text/empty/dialog probes.
 * xvfb-run -a .cache/qa-electron/electron --no-sandbox qa/ui-bughunt.cjs [out.json]
 * Prints JSON findings: overflow, off-viewport elements, clipped controls,
 * overlapping interactives, tiny targets, contrast failures (sampled text),
 * focus visibility, dialog collisions. Screenshots to qa-screenshots/ui-hunt/. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..', 'qa-screenshots', 'ui-hunt');
const VIEWS = ['editor','corkboard','beats','outline','bible','scratchpad',
  'production','storyboard','coverage','continuity','schedule','budget','callsheets','package',
  'analytics','doctor','tableread'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-uihunt-')));
app.disableHardwareAcceleration();

// In-page probe: returns array of issue strings for current state.
const PROBE = `(() => {
  const issues = [];
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0; };
  const name = el => (el.id ? '#'+el.id : el.className && typeof el.className==='string' ? '.'+el.className.split(' ')[0] : el.tagName)
    + (el.textContent && el.textContent.trim() ? ' "'+el.textContent.trim().slice(0,28)+'"' : '');
  if (document.documentElement.scrollWidth > vw + 1)
    issues.push('page-overflowX ' + document.documentElement.scrollWidth + '>' + vw);
  if (document.body.scrollWidth > vw + 1)
    issues.push('body-overflowX ' + document.body.scrollWidth + '>' + vw);
  // Interactive + labelled elements: off-viewport / clipped / tiny
  const els = [...document.querySelectorAll('button, a, input, select, textarea, [role=button], label, h1,h2,h3, .pill, .badge, td, th')].filter(vis);
  for (const el of els) {
    const r = el.getBoundingClientRect();
    // skip elements inside intentionally scrollable containers (board canvas, strip, tables)
    let scrollable = false, p = el.parentElement;
    while (p) { const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX + s.overflowY) && (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1)) { scrollable = true; break; }
      p = p.parentElement; }
    if (!scrollable) {
      if (r.right > vw + 2) issues.push('off-right ' + name(el) + ' right=' + Math.round(r.right) + ' vw=' + vw);
      if (r.left < -2) issues.push('off-left ' + name(el) + ' left=' + Math.round(r.left));
      if (r.bottom > vh + 2 && getComputedStyle(el).position === 'fixed')
        issues.push('fixed-off-bottom ' + name(el) + ' bottom=' + Math.round(r.bottom) + ' vh=' + vh);
    }
    // clipped single-line controls: scrollWidth exceeds client, no ellipsis
    if (/^(BUTTON|SELECT)$/.test(el.tagName) && el.scrollWidth > el.clientWidth + 2) {
      const s = getComputedStyle(el);
      if (s.textOverflow !== 'ellipsis' && s.overflow !== 'hidden')
        issues.push('clipped-control ' + name(el) + ' sw=' + el.scrollWidth + ' cw=' + el.clientWidth);
    }
    if (/^(BUTTON|A)$/.test(el.tagName) && (r.height < 18 || r.width < 14) && el.textContent.trim())
      issues.push('tiny-target ' + name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  // Overlapping visible buttons (not ancestor/descendant, >40% overlap of smaller)
  const btns = els.filter(e => /^(BUTTON|A)$/.test(e.tagName));
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i], b = btns[j];
    if (a.contains(b) || b.contains(a)) continue;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
    const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ox > 4 && oy > 4) {
      const smaller = Math.min(ra.width * ra.height, rb.width * rb.height);
      if (ox * oy > smaller * 0.4) issues.push('overlap ' + name(a) + ' <> ' + name(b));
    }
  }
  // Contrast: sample visible text elements, compute ratio vs effective bg
  const lum = c => { const m = c.match(/[\\d.]+/g); if (!m) return null;
    const scale = c.startsWith('color(') ? 1 : 255;
    const [r,g,b] = m.slice(0,3).map(v => { v = +v/scale; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4); });
    return .2126*r + .7152*g + .0722*b; };
  const bgOf = el => { let p = el; while (p) { const bg = getComputedStyle(p).backgroundColor;
      const m = bg.match(/[\\d.]+/g); if (m && (m.length < 4 || +m[3] > 0.05)) return bg; p = p.parentElement; }
    return 'rgb(255,255,255)'; };
  const seen = new Set();
  for (const el of document.querySelectorAll('.view.active *, #topbar *, #stageBar *, #statusbar *, .launcher *')) {
    if (!el.children.length && el.textContent && el.textContent.trim() && vis(el)) {
      const s = getComputedStyle(el); const fg = lum(s.color), bg = lum(bgOf(el));
      if (fg === null || bg === null) continue;
      const ratio = (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      const size = parseFloat(s.fontSize); const bold = +s.fontWeight >= 700;
      const need = (size >= 18 || (size >= 14 && bold)) ? 3 : 4.5;
      if (ratio < need) { const k = name(el)+'|'+s.color+'|'+bgOf(el);
        if (!seen.has(k)) { seen.add(k);
          issues.push('contrast ' + ratio.toFixed(2) + '<' + need + ' ' + name(el) + ' fg=' + s.color + ' bg=' + bgOf(el) + ' ' + size + 'px'); } }
    }
  }
  return [...new Set(issues)];
})()`;

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const findings = [];
  const shot = async (label) => {
    await win.webContents.capturePage(); await sleep(90);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, label + '.png'), img.toPNG());
  };
  const probe = async (label, doShot) => {
    await sleep(260);
    const issues = await win.webContents.executeJavaScript(PROBE);
    if (issues.length) findings.push({ label, issues });
    console.log(label, issues.length ? issues.length + ' issues' : 'ok');
    if (doShot) await shot(label.replace(/[^a-z0-9]+/gi, '-'));
    return issues;
  };
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await sleep(400);
  await win.webContents.executeJavaScript(
    `new Promise(r => { const t=setInterval(()=>{ if(!document.querySelector('#splash')){clearInterval(t);r(1);} },50); })`);
  await sleep(400);
  await win.webContents.executeJavaScript(`(() => {
    localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-welcome-dismissed','1');
    if (typeof endTutorial === 'function') endTutorial();
    const ss = document.querySelector('#startScreen'); if (ss) ss.hidden = true;
    window.confirm = () => false; return true; })()`);
  await win.webContents.executeJavaScript(`openExampleProject().then(()=>true)`);
  await sleep(500);

  const sizes = [[1024,640],[1280,800],[1920,1080]];
  // 1) All views x sizes, dark EN; then RO at small; light/sepia at 1280
  for (const [w,h] of sizes) {
    win.setSize(w,h); await sleep(200);
    await win.webContents.executeJavaScript(`setTheme('dark'); setLanguage('en'); true`);
    for (const v of VIEWS) {
      await win.webContents.executeJavaScript(`switchView(${JSON.stringify(v)}); window.scrollTo(0,0); true`);
      await probe(`${v} ${w}x${h} dark-en`, w===1024);
    }
  }
  win.setSize(1024,640); await sleep(200);
  await win.webContents.executeJavaScript(`setLanguage('ro'); true`);
  for (const v of VIEWS) {
    await win.webContents.executeJavaScript(`switchView(${JSON.stringify(v)}); true`);
    await probe(`${v} 1024x640 dark-ro`, true);
  }
  win.setSize(1280,800); await sleep(200);
  for (const theme of ['light','sepia']) {
    await win.webContents.executeJavaScript(`setTheme('${theme}'); setLanguage('en'); true`);
    for (const v of VIEWS) {
      await win.webContents.executeJavaScript(`switchView(${JSON.stringify(v)}); true`);
      await probe(`${v} 1280x800 ${theme}-en`, false);
    }
    await win.webContents.executeJavaScript(`setLanguage('ro'); true`);
    for (const v of VIEWS) {
      await win.webContents.executeJavaScript(`switchView(${JSON.stringify(v)}); true`);
      await probe(`${v} 1280x800 ${theme}-ro`, false);
    }
  }
  // 2) 200% zoom at 1280x800 dark EN + RO
  win.webContents.setZoomFactor(2); await sleep(300);
  await win.webContents.executeJavaScript(`setTheme('dark'); setLanguage('en'); true`);
  for (const v of VIEWS) {
    await win.webContents.executeJavaScript(`switchView(${JSON.stringify(v)}); true`);
    await probe(`${v} zoom200 dark-en`, true);
  }
  win.webContents.setZoomFactor(1); await sleep(200);

  // 3) Long title / CJK / emoji / diacritics seed
  win.setSize(1024,640); await sleep(200);
  await win.webContents.executeJavaScript(`(() => {
    setTheme('dark'); setLanguage('ro');
    const ti = document.querySelector('#titleInput');
    if (ti) { ti.value = 'O poveste foarte lungă despre Ștefan și Țăranu — 東京の長いタイトル 🎬🎬🎬 ediția definitivă a regizorului'; ti.dispatchEvent(new Event('input',{bubbles:true})); ti.dispatchEvent(new Event('change',{bubbles:true})); }
    return true; })()`);
  for (const v of ['editor','production','storyboard','package','analytics']) {
    await win.webContents.executeJavaScript(`switchView('${v}'); true`);
    await probe(`longtitle ${v} 1024 dark-ro`, true);
  }
  await win.webContents.executeJavaScript(`openStartScreen(); true`);
  await probe('longtitle launcher 1024 dark-ro', true);
  await win.webContents.executeJavaScript(`closeStartScreen(false); true`);

  // 4) Dialogs/menus at small size: palette, overflow, settings, snippet, find, export
  const dialogs = [
    ['palette', `document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true})); true`],
    ['overflow', `document.querySelector('#menuBtn')?.click(); true`],
    ['findbar', `document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,bubbles:true})); true`],
    ['snippet', `switchView('editor'); document.dispatchEvent(new KeyboardEvent('keydown',{key:' ',ctrlKey:true,shiftKey:true,bubbles:true})); true`],
  ];
  for (const [label, js] of dialogs) {
    await win.webContents.executeJavaScript(`setLanguage('en'); ${js}`);
    await probe(`dialog-${label} 1024 dark-en`, true);
    await win.webContents.executeJavaScript(
      `document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); document.body.click(); true`);
    await sleep(200);
  }
  // storyboard export dialog
  await win.webContents.executeJavaScript(`switchView('storyboard'); document.querySelector('#sbExportBtn')?.click() || [...document.querySelectorAll('button')].find(b=>/export/i.test(b.textContent))?.click(); true`);
  await probe('dialog-sbexport 1024 dark-en', true);
  await win.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);

  // 5) Tutorial spotlight at small size, each step
  await win.webContents.executeJavaScript(`localStorage.removeItem('scenarist-tutorial-seen'); typeof startTutorial==='function' && startTutorial(); true`);
  for (let i = 0; i < 7; i++) {
    const align = await win.webContents.executeJavaScript(`(() => {
      const card = document.querySelector('#tutCard'); const ring = document.querySelector('#tutRing, .tutRing, #tutorialRing');
      if (!card) return 'no-card';
      const r = card.getBoundingClientRect();
      const out = [];
      if (r.right > innerWidth+2 || r.left < -2 || r.bottom > innerHeight+2 || r.top < -2) out.push('tutcard-offscreen '+JSON.stringify({l:r.left,t:r.top,r:r.right,b:r.bottom,vw:innerWidth,vh:innerHeight}));
      if (ring) { const rr = ring.getBoundingClientRect();
        if (rr.width===0||rr.height===0) out.push('tutring-zero');
        if (rr.right>innerWidth+40||rr.left<-40) out.push('tutring-offscreen'); }
      return out.join(';') || 'ok'; })()`);
    if (align !== 'ok') findings.push({ label: 'tutorial-step'+(i+1)+' 1024', issues: [align] });
    console.log('tutorial-step'+(i+1), align);
    await shot('tutorial-step'+(i+1)+'-1024');
    await win.webContents.executeJavaScript(
      `[...document.querySelectorAll('#tutorial button')].find(b=>/next|următor|continu/i.test(b.textContent))?.click(); true`);
    await sleep(350);
  }
  await win.webContents.executeJavaScript(`typeof endTutorial==='function' && endTutorial(); true`);

  // 6) Empty project views
  await win.webContents.executeJavaScript(`(async () => {
    if (typeof newProject === 'function') newProject();
    else if (typeof createProject === 'function') createProject();
    return true; })()`);
  await sleep(400);
  for (const v of VIEWS) {
    await win.webContents.executeJavaScript(`switchView('${v}'); true`);
    await probe(`empty ${v} 1024 dark-en`, true);
  }

  // 7) Focus visibility: tab through topbar, check outline/box-shadow on focused
  win.setSize(1280,800); await sleep(200);
  await win.webContents.executeJavaScript(`switchView('editor'); document.body.focus(); true`);
  const focusIssues = [];
  for (let i = 0; i < 25; i++) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await sleep(60);
    const f = await win.webContents.executeJavaScript(`(() => {
      const el = document.activeElement; if (!el || el === document.body) return null;
      const s = getComputedStyle(el); const r = el.getBoundingClientRect();
      return { tag: el.tagName, id: el.id, cls: typeof el.className==='string'?el.className.split(' ')[0]:'',
        outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow,
        visible: r.width>0 && r.height>0, inView: r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth }; })()`);
    if (f && f.visible) {
      const noRing = (f.outline.startsWith('none') || f.outline.endsWith('0px')) && f.shadow === 'none';
      if (noRing) focusIssues.push('no-focus-ring ' + f.tag + '#' + f.id + '.' + f.cls);
      if (!f.inView) focusIssues.push('focus-offscreen ' + f.tag + '#' + f.id + '.' + f.cls);
    }
  }
  if (focusIssues.length) findings.push({ label: 'focus-tab editor', issues: [...new Set(focusIssues)] });
  console.log('focus-tab', focusIssues.length);

  const out = { generated: new Date().toISOString(), consoleErrors: errors, findings };
  fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(out, null, 1));
  const total = findings.reduce((a,f)=>a+f.issues.length,0);
  console.log(`DONE labels=${findings.length} issues=${total} consoleErrors=${errors.length}`);
  app.exit(0);
}).catch(e => { console.error(e); app.exit(2); });
