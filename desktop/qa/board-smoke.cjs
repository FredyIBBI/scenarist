'use strict';
/* v1.7.0 intensive QA smoke: whole product + storyboard whiteboard + logo.
 * Run: xvfb-run -a <raw-electron> --no-sandbox desktop/qa/board-smoke.cjs
 * Real input events for card drag / arrow drag / pan; zero console errors
 * required. Prints PASS/FAIL per check, exits non-zero on any failure. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};

app.setPath('userData', require('fs').mkdtempSync(
  require('path').join(require('os').tmpdir(), 'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const js = code => win.webContents.executeJavaScript(code);
  const mouse = (type, x, y, extra = {}) =>
    win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y),
      button: 'left', clickCount: 1, ...extra });

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await win.webContents.executeJavaScript(
    `try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1200);

  // Logo: top bar + start screen
  check('logo in top bar', await js(
    `!!document.querySelector('#homeBtn img[src="assets/logo.svg"]')`));
  await js(`openStartScreen(); true`); await sleep(300);
  check('logo on start screen', await js(
    `!!document.querySelector('#startScreen .startMark img')`));
  await win.webContents.capturePage(); // discard stale frame (v2.0.1)
  await sleep(150);
  const startShot = await win.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots', 'start-dark-en.png'),
    startShot.toPNG());
  await js(`closeStartScreen(false); true`);

  // Every view renders, correct active, no overflow
  const views = await js(`L.UI_VIEWS.slice()`);
  for (const v of views) {
    const r = await js(`switchView(${JSON.stringify(v)}); (() => {
      const a = document.querySelector('.view.active');
      return { id: a && a.id,
        overflow: document.documentElement.scrollWidth >
          document.documentElement.clientWidth + 1 }; })()`);
    await sleep(120);
    check('view ' + v, r.id === 'view-' + v && !r.overflow, JSON.stringify(r));
  }
  // Palette + overflow + settings
  await js(`openPalette(); true`); await sleep(200);
  const pal = await js(`(() => { const i = document.querySelector('#paletteInput');
    i.value = 'storyboard'; i.dispatchEvent(new Event('input', { bubbles: true }));
    return document.querySelector('#paletteList').innerText; })()`);
  check('palette finds storyboard commands', /Storyboard/.test(pal), pal.slice(0, 80));
  await js(`closePalette(); toggleOverflowMenu(); true`); await sleep(200);
  check('overflow menu opens', await js(`!document.querySelector('#overflowMenu').hidden`));
  await js(`closePopovers(); toggleSettingsPop(); true`); await sleep(200);
  check('settings popover opens', await js(`!document.querySelector('#settingsPop').hidden`));
  await js(`closePopovers(); true`);

  // Board E2E: shots -> C1/C2 chained. v2.1.0 auto scene cards would
  // backfill this sample script first; isolate the board mechanics
  // here (auto cards are covered by write-strip-smoke.cjs).
  const seeded = await js(`(async () => {
    settings().autoSceneCards = false;
    state.boards = L.normalizeBoards(null);
    const sc = scenes()[0];
    state.shots = [
      { id: L.uid(), sceneId: sc.id, desc: 'Wide corridor', size: 'WS',
        movement: 'Static', lens: '24mm', notes: '' },
      { id: L.uid(), sceneId: sc.id, desc: 'CU watch', size: 'CU',
        movement: 'Dolly', lens: '50mm', notes: '' }];
    switchView('storyboard'); boardAddFromShots();
    const b = curBoard();
    return { codes: b.cards.map(c => c.code), arrows: b.arrows.length,
      labels: b.arrows.map(a => a.label) }; })()`);
  await sleep(300);
  check('board C1/C2 from shots', seeded.codes.join() === 'C1,C2', JSON.stringify(seeded));
  check('board chain arrow', seeded.arrows === 1);

  // Reference image attach (downscale path)
  const imgOk = await js(`(async () => {
    const blob = await new Promise((res, rej) => {
      const i = document.createElement('img');
      i.onload = () => { const cv = document.createElement('canvas');
        cv.width = i.naturalWidth; cv.height = i.naturalHeight;
        cv.getContext('2d').drawImage(i, 0, 0); cv.toBlob(res, 'image/png'); };
      i.onerror = rej; i.setAttribute('src', 'assets/logo.svg'); });
    await boardAttachImage(curBoard().cards[0].id,
      new File([blob], 'ref.png', { type: 'image/png' }));
    const c = curBoard().cards[0];
    return { has: L.isBoardImage(c.image), dom: !!document.querySelector('.boardImg'),
      synced: L.isBoardImage(state.shots[0].image) }; })()`);
  check('reference image + shot sync', imgOk.has && imgOk.dom && imgOk.synced,
    JSON.stringify(imgOk));

  // Rename code C2 -> C2A via input
  await js(`(() => { const n = document.querySelectorAll('[data-board-code]')[1];
    n.value = 'C2A'; n.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(200);
  check('rename code', await js(`curBoard().cards[1].code === 'C2A'`));

  // Real mouse: drag arrow handle of C2A onto C1 (reverse arrow)
  const pts = await js(`(() => {
    const handle = document.querySelectorAll('[data-board-handle]')[1]
      .getBoundingClientRect();
    const card = document.querySelectorAll('.boardCard')[0].getBoundingClientRect();
    return { hx: handle.left + handle.width / 2, hy: handle.top + handle.height / 2,
      cx: card.left + card.width / 2, cy: card.top + card.height / 2 }; })()`);
  mouse('mouseMove', pts.hx - 50, pts.hy); await sleep(150); // hover reveals handle
  mouse('mouseDown', pts.hx, pts.hy); await sleep(120);
  mouse('mouseMove', (pts.hx + pts.cx) / 2, (pts.hy + pts.cy) / 2); await sleep(120);
  mouse('mouseMove', pts.cx, pts.cy); await sleep(120);
  mouse('mouseUp', pts.cx, pts.cy); await sleep(300);
  check('arrow dragged C2A->C1', await js(`curBoard().arrows.length === 2`),
    await js(`JSON.stringify(curBoard().arrows.map(a => a.label))`));

  // Arrow label edit via inspector (new arrow is selected)
  await js(`(() => { const n = document.querySelector('#boardArrowLabel');
    if (n) { n.value = 'Match cut';
      n.dispatchEvent(new Event('change', { bubbles: true })); } return !!n; })()`);
  await sleep(200);
  check('arrow label Match cut', await js(
    `curBoard().arrows.some(a => a.label === 'Match cut')`));

  // Real mouse: drag card C1, arrow follows (path changes)
  const before = await js(`(() => { const b = curBoard();
    return { x: b.cards[0].x, path: L.boardArrowPath(b.cards[0], b.cards[1], boardDims()) }; })()`);
  const head = await js(`(() => { const r = document.querySelectorAll('.boardCard')[0]
    .getBoundingClientRect(); return { x: r.left + 88, y: r.top + 11 }; })()`);
  mouse('mouseDown', head.x, head.y); await sleep(100);
  mouse('mouseMove', head.x + 90, head.y + 60); await sleep(100);
  mouse('mouseUp', head.x + 90, head.y + 60); await sleep(300);
  const after = await js(`(() => { const b = curBoard();
    return { x: b.cards[0].x, path: L.boardArrowPath(b.cards[0], b.cards[1], boardDims()) }; })()`);
  check('card drag moves + arrow follows',
    after.x !== before.x && after.path !== before.path,
    before.x + '->' + after.x);

  // Pan background + wheel zoom + fit
  const panBefore = await js(`({ x: boardPan.x, z: boardZoom })`);
  const bg = await js(`(() => { const r = document.querySelector('#boardCanvas')
    .getBoundingClientRect(); return { x: r.left + 60, y: r.bottom - 60 }; })()`);
  mouse('mouseDown', bg.x, bg.y); await sleep(80);
  mouse('mouseMove', bg.x + 70, bg.y - 40); await sleep(80);
  mouse('mouseUp', bg.x + 70, bg.y - 40); await sleep(200);
  check('pan background', await js(`boardPan.x !== ${panBefore.x}`));
  await js(`document.querySelector('#boardCanvas').dispatchEvent(
    new WheelEvent('wheel', { deltaY: -240, bubbles: true, cancelable: true,
      clientX: 640, clientY: 400 })); true`);
  await sleep(150);
  check('wheel zoom', await js(`boardZoom > ${panBefore.z}`),
    await js(`String(boardZoom)`));
  await js(`boardFit(); true`); await sleep(150);

  // Double-click adds C3, Delete removes it
  const dbl = await js(`(() => { const r = document.querySelector('#boardCanvas')
    .getBoundingClientRect(); return { x: r.left + 180, y: r.bottom - 140 }; })()`);
  mouse('mouseDown', dbl.x, dbl.y, { clickCount: 1 }); mouse('mouseUp', dbl.x, dbl.y);
  await sleep(80);
  mouse('mouseDown', dbl.x, dbl.y, { clickCount: 2 }); mouse('mouseUp', dbl.x, dbl.y);
  await sleep(300);
  const codes = await js(`curBoard().cards.map(c => c.code)`);
  check('dblclick adds frame', codes.length === 3, codes.join());
  await js(`document.querySelector('#boardCanvas').focus();
    document.querySelector('#boardCanvas').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); true`);
  await sleep(250);
  check('delete removes selection', await js(`curBoard().cards.length === 2`));

  // Undo restores (global stack integration)
  await js(`doUndo(); switchView('storyboard'); true`); await sleep(250);
  check('undo restores deleted frame', await js(`curBoard().cards.length === 3`),
    await js(`curBoard().cards.map(c => c.code).join()`));
  await js(`doRedo(); switchView('storyboard'); true`); await sleep(250);

  // Export PNG bytes
  const png = await js(`(async () => { const b = await boardPngBytes();
    return b ? { len: b.length, magic: [b[0], b[1], b[2], b[3]] } : null; })()`);
  check('board PNG export', !!png && png.len > 5000 &&
    png.magic.join() === '137,80,78,71', JSON.stringify(png));

  // XSS payloads in card fields stay inert
  const xss = await js(`(() => {
    const b = curBoard();
    delete b.cards[0].shotId; // unlink so shot sync does not overwrite payload
    b.cards[0].code = 'C1"><svg onload=alert(1)>';
    b.cards[0].description = '<img src=x onerror=alert(2)>';
    b.arrows[0].label = '<script>alert(3)</' + 'script>';
    renderStoryboard();
    const el = document.querySelector('#storyboard');
    return { svg: !!el.querySelector('svg[onload]'),
      script: !!el.querySelector('script'),
      onerror: !!el.querySelector('img[onerror]'),
      text: el.querySelector('.boardDesc').value.includes('<img src=x') }; })()`);
  check('XSS payloads inert on board', !xss.svg && !xss.script && !xss.onerror && xss.text,
    JSON.stringify(xss));
  await js(`(() => { const b = curBoard(); b.cards[0].code = 'C1';
    b.cards[0].description = 'Wide corridor'; b.arrows[0].label = 'Cut';
    renderStoryboard(); return true; })()`);

  // Torture: 100 cards / ~200 arrows render
  const torture = await js(`(() => {
    const b = curBoard(); const t0 = performance.now();
    for (let i = b.cards.length; i < 100; i++)
      L.boardAddCard(b, { x: (i % 10) * 300, y: Math.floor(i / 10) * 270,
        description: 'Frame ' + i });
    for (let i = 0; i + 1 < b.cards.length; i++)
      L.boardAddArrow(b, b.cards[i].id, b.cards[i + 1].id);
    renderStoryboard();
    return { cards: b.cards.length, arrows: b.arrows.length,
      dom: document.querySelectorAll('.boardCard').length,
      ms: Math.round(performance.now() - t0) }; })()`);
  await sleep(300);
  check('torture 100 cards render', torture.dom === 100 && torture.ms < 5000,
    JSON.stringify(torture));
  await js(`(() => { const b = curBoard(); b.cards = b.cards.slice(0, 2);
    b.arrows = b.arrows.filter(a => b.cards.some(c => c.id === a.from) &&
      b.cards.some(c => c.id === a.to)); renderStoryboard(); boardFit(); return true; })()`);

  // Persistence round-trip through autosave storage
  const persist = await js(`(() => { persistNow();
    const raw = localStorage.getItem('scenarist-project');
    const parsed = JSON.parse(raw);
    const norm = L.normalizeState(parsed);
    return { boards: norm.boards.boards.length,
      cards: norm.boards.boards[0].cards.length,
      codes: norm.boards.boards[0].cards.map(c => c.code) }; })()`);
  check('persistence boards survive autosave', persist.cards === 2,
    JSON.stringify(persist));

  // Corrupt board state repair
  const corrupt = await js(`(() => {
    const st = L.normalizeState({ blocks: [{ kind: 'action', text: 'x' }],
      boards: { boards: [{ cards: 'junk', arrows: [null, { from: 'x', to: 'x' }] },
        null, { name: 42, cards: [{ code: null, image: 'javascript:alert(1)' }] }] } });
    return { boards: st.boards.boards.length,
      cards: st.boards.boards.map(b => b.cards.length),
      img: st.boards.boards[1].cards[0].image || null }; })()`);
  check('corrupt board repair', corrupt.boards === 2 && !corrupt.img,
    JSON.stringify(corrupt));

  // EN/RO + themes on board
  for (const lang of ['ro', 'en']) {
    await js(`setLanguage(${JSON.stringify(lang)}); switchView('storyboard'); true`);
    await sleep(250);
    const label = await js(`document.querySelector('#boardAdd').innerText`);
    check('board labels ' + lang, lang === 'ro' ? /Adaugă/.test(label) : /Add frame/.test(label),
      label);
  }
  for (const theme of ['light', 'sepia', 'dark']) {
    await js(`setTheme(${JSON.stringify(theme)}); switchView('storyboard'); true`);
    await sleep(200);
    await win.webContents.capturePage(); // discard stale frame (v2.0.1)
    await sleep(150);
    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots',
      `board-smoke-${theme}-en.png`), shot.toPNG());
    check('board theme ' + theme, shot.toPNG().length > 8000,
      shot.toPNG().length + ' bytes');
  }

  // declutter: 3 visible bar controls, menu opens, hint dismisses
  await js(`setTheme('dark'); setLanguage('en'); switchView('storyboard'); true`);
  await sleep(250);
  const chrome = await js(`(() => {
    const bar = document.querySelector('.boardTools');
    const visible = [...bar.querySelectorAll(':scope > button, :scope > select')]
      .filter(n => n.offsetParent !== null).map(n => n.id);
    document.querySelector('#boardMore').click();
    const menuOpen = !document.querySelector('#boardMenu').hidden;
    const menuItems = document.querySelectorAll('#boardMenu button').length;
    document.querySelector('#boardMore').click();
    const menuClosed = document.querySelector('#boardMenu').hidden;
    const zoomFloat = !!document.querySelector('.boardZoomFloat #boardFit');
    const hintBtn = document.querySelector('#boardHintOff');
    if (hintBtn) hintBtn.click();
    const hintGone = !document.querySelector('.boardHintBar');
    return { visible, menuOpen, menuItems, menuClosed, zoomFloat, hintGone };
  })()`);
  check('board chrome minimalist (3 visible)', chrome.visible.length === 3,
    chrome.visible.join(','));
  check('board overflow menu opens/closes with actions',
    chrome.menuOpen && chrome.menuClosed && chrome.menuItems >= 8,
    JSON.stringify(chrome));
  check('zoom floats + hint dismissible', chrome.zoomFloat && chrome.hintGone);

  check('zero console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
