'use strict';
/* v1.9.0 writing-starter + launcher QA smoke.
 * Run: xvfb-run -a <raw-electron> --no-sandbox desktop/qa/writing-starter-smoke.cjs
 * Snippet picker insert + placeholder + one undo, slash guard, cue
 * extension toggle, slugline builder (RO time), custom snippet CRUD +
 * XSS, example open/reset, shot template apply, advanced shot edits,
 * board arrow anchoring at 50/100/150% + drag, EN/RO dark/light,
 * zero console errors. Screenshots into qa-screenshots/. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
app.setPath('userData', fs.mkdtempSync(
  path.join(require('os').tmpdir(), 'scenarist-qa18-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const js = async code => { try { return await win.webContents.executeJavaScript(code); }
    catch (e) { console.log('JS-FAIL ' + code.slice(0, 160) + ' :: ' + e.message);
      throw e; } };
  const mouse = (type, x, y) => win.webContents.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const shot = async name => {
    await sleep(550);
    await win.webContents.capturePage(); // discard stale hidden-window frame
    await sleep(120);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots', name), img.toPNG());
    return img.toPNG().length;
  };

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await win.webContents.executeJavaScript(
    `try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1200);
  await js(`window.confirm = () => false; setTheme('dark'); setLanguage('en'); true`);

  /* ---- launcher: final logo + pinned example card ---- */
  await js(`openStartScreen(); true`); await sleep(300);
  check('launcher: logo + example card', await js(
    `!!document.querySelector('.startMark img[src="assets/logo.svg"]') &&
     !!document.querySelector('[data-proj="example-project"] [data-act="open"]')`));
  check('launcher screenshot dark', await shot('launcher-dark-en.png') > 8000);
  await js(`document.querySelector('[data-proj="example-project"] [data-act="open"]').click(); true`);
  await sleep(500);
  const ex = await js(`({ title: state.title, example: state.exampleProject,
    scenes: scenes().length, shots: state.shots.length,
    cards: curBoard().cards.length, arrows: curBoard().arrows.length,
    codes: curBoard().cards.map(c => c.code).join(',') })`);
  check('example opens complete', ex.title === 'The Last Reel' && ex.example &&
    ex.scenes === 7 && ex.shots >= 24 && ex.cards === 8 && ex.arrows === 7,
    JSON.stringify(ex));

  /* ---- example board screenshots 100% dark/light ---- */
  await js(`switchView('storyboard'); boardZoom = 1; boardPan.x = 10; boardPan.y = 10;
    applyBoardTransform(); renderStoryboard();
    boardZoom = 1; boardPan.x = 10; boardPan.y = 10; applyBoardTransform(); true`);
  await sleep(350);
  check('example board screenshot dark 100%',
    await shot('example-board-dark-en.png') > 8000);
  await js(`setTheme('light'); true`); await sleep(250);
  check('example board screenshot light 100%',
    await shot('example-board-light-en.png') > 8000);
  await js(`setTheme('dark'); true`); await sleep(200);

  /* ---- board anchoring geometry at zooms ---- */
  for (const zoom of [0.5, 1, 1.5]) {
    const g = await js(`(() => {
      boardZoom = ${zoom}; boardPan.x = 20; boardPan.y = 20; applyBoardTransform();
      const card = document.querySelectorAll('.boardCard')[0].getBoundingClientRect();
      const handle = document.querySelectorAll('[data-board-handle]')[0]
        .getBoundingClientRect();
      const dims = boardDims();
      const geom = L.boardArrowGeom(curBoard().cards[0], curBoard().cards[1], dims);
      const handleC = L.boardHandleCenter(curBoard().cards[0], dims);
      return { dx: Math.abs((handle.left + handle.width / 2) - card.right),
        dy: Math.abs((handle.top + handle.height / 2) -
          (card.top + card.height / 2)),
        logicDx: Math.abs(geom.x1 - handleC.x),
        logicDy: Math.abs(geom.y1 - handleC.y),
        cardW: card.width, size: curBoard().cardSize,
        handleOpacity: getComputedStyle(
          document.querySelector('[data-board-handle]')).opacity };
    })()`);
    check('arrow anchor zoom ' + zoom * 100 + '%',
      g.dx <= 1 && g.dy <= 1 && g.logicDx === 0 && g.logicDy === 0,
      JSON.stringify(g));
    if (zoom === 1) check('compact S card + hidden handle',
      Math.abs(g.cardW - 180) <= 1 && g.size === 'S' && g.handleOpacity === '0',
      JSON.stringify(g));
  }
  // zoomed crop evidence around C1->C2 connector
  await js(`boardZoom = 1.5; boardPan.x = 10; boardPan.y = 10; applyBoardTransform(); true`);
  await sleep(250);
  const full = await win.webContents.capturePage();
  const crop = full.crop({ x: 180, y: 120, width: 760, height: 420 });
  fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots',
    'board-zoom-dark-en.png'), crop.toPNG());
  check('board zoom crop screenshot', crop.toPNG().length > 4000);
  await js(`boardZoom = 1; boardPan.x = 10; boardPan.y = 10; applyBoardTransform(); true`);

  /* ---- drag arrow + move card, arrow follows ---- */
  const dragPts = await js(`(() => {
    const h = document.querySelectorAll('[data-board-handle]')[1]
      .getBoundingClientRect();
    const c = document.querySelectorAll('.boardCard')[3].getBoundingClientRect();
    return { hx: h.left + h.width / 2, hy: h.top + h.height / 2,
      cx: c.left + c.width / 2, cy: c.top + c.height / 2,
      arrows: curBoard().arrows.length }; })()`);
  // hover card first so handle is visible/active
  mouse('mouseMove', dragPts.hx - 40, dragPts.hy); await sleep(150);
  mouse('mouseDown', dragPts.hx, dragPts.hy); await sleep(120);
  mouse('mouseMove', (dragPts.hx + dragPts.cx) / 2, (dragPts.hy + dragPts.cy) / 2);
  await sleep(120);
  mouse('mouseMove', dragPts.cx, dragPts.cy); await sleep(120);
  mouse('mouseUp', dragPts.cx, dragPts.cy); await sleep(350);
  check('drag arrow creates arrow', await js(
    `curBoard().arrows.length === ${dragPts.arrows + 1}`));
  const beforeMove = await js(
    `document.querySelector('.boardArrow').getAttribute('d')`);
  const cardPt = await js(`(() => {
    const c = document.querySelectorAll('.boardCard')[0].getBoundingClientRect();
    return { x: c.left + 88, y: c.top + 11 }; })()`);
  mouse('mouseDown', cardPt.x, cardPt.y); await sleep(120);
  mouse('mouseMove', cardPt.x + 50, cardPt.y + 36); await sleep(150);
  mouse('mouseUp', cardPt.x + 50, cardPt.y + 36); await sleep(350);
  const afterMove = await js(`(() => ({
    d: document.querySelector('.boardArrow').getAttribute('d'),
    geom: L.boardArrowGeom(curBoard().cards[0], curBoard().cards[1], boardDims()),
    card: { x: curBoard().cards[0].x, y: curBoard().cards[0].y } }))()`);
  check('move card: arrow follows exact edge',
    afterMove.d !== beforeMove &&
    afterMove.d.startsWith('M ' + afterMove.geom.x1 + ' ' + afterMove.geom.y1),
    JSON.stringify(afterMove));

  /* ---- snippet picker: slash in empty block, insert, placeholder, undo ---- */
  await js(`switchView('editor');
    state.blocks.push({ id: 'qa-empty', kind: 'action', text: '' });
    markDirty(); renderEditor('qa-empty', 0); true`);
  await sleep(300);
  await js(`(() => { const ta = document.querySelector(
      'textarea.blk[data-id="qa-empty"]'); ta.focus();
    ta.dispatchEvent(new KeyboardEvent('keydown',
      { key: '/', bubbles: true, cancelable: true })); return true; })()`);
  await sleep(300);
  check('slash opens snippet picker', await js(
    `!document.querySelector('#snippetPicker').hidden &&
     document.querySelectorAll('.snipItem').length >= 20`));
  check('snippet picker screenshot dark',
    await shot('snippet-picker-dark-en.png') > 8000);
  const inserted = await js(`(() => {
    const input = document.querySelector('#snippetInput');
    input.value = 'close up';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const first = document.querySelector('.snipItem b').textContent;
    input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true, cancelable: true }));
    const ta = document.activeElement;
    return { first, kind: state.blocks[state.blocks.length - 2].kind,
      sel: ta.value.slice(ta.selectionStart, ta.selectionEnd),
      pickerHidden: document.querySelector('#snippetPicker').hidden,
      blocks: state.blocks.length };
  })()`);
  await sleep(300);
  check('snippet insert + placeholder selected',
    /Close/i.test(inserted.first) && inserted.sel.length > 0 &&
    inserted.pickerHidden, JSON.stringify(inserted));
  await js(`doUndo(); true`); await sleep(300);
  check('one undo removes whole snippet', await js(
    `state.blocks.some(b => b.id === 'qa-empty' && b.kind === 'action' &&
      b.text === '')`));
  // slash in non-empty block must NOT open
  await js(`(() => { const ta = document.querySelector('textarea.blk');
    ta.focus(); ta.setSelectionRange(1, 1);
    ta.dispatchEvent(new KeyboardEvent('keydown',
      { key: '/', bubbles: true, cancelable: true })); return true; })()`);
  await sleep(200);
  check('slash guard in non-empty block', await js(
    `document.querySelector('#snippetPicker').hidden`));
  // Ctrl+Shift+Space opens
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',
    { code: 'Space', ctrlKey: true, shiftKey: true, bubbles: true,
      cancelable: true })); true`);
  await sleep(250);
  check('Ctrl+Shift+Space opens picker', await js(
    `!document.querySelector('#snippetPicker').hidden`));
  await js(`closeSnippetPicker(true); true`);

  /* ---- cue extension toggle via element picker ---- */
  const cue = await js(`(() => {
    const b = state.blocks.find(x => x.kind === 'character' && !x.text.includes('('));
    focusId = b.id; renderEditor(b.id, b.text.length);
    const ta = document.querySelector('textarea.blk[data-id="' + b.id + '"]');
    ta.focus(); ta.setSelectionRange(0, ta.value.length);
    showElementPicker(true);
    const btn = document.querySelector('[data-cue-ext="(V.O.)"]');
    const had = !!btn;
    if (btn) btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    return { had, text: b.text };
  })()`);
  await sleep(300);
  check('cue extension picker toggles V.O.',
    cue.had && /\(V\.O\.\)$/.test(cue.text), JSON.stringify(cue));
  await js(`toggleCueExt('(V.O.)'); true`); await sleep(200);
  check('cue extension toggles off', await js(
    `!/\\(V\\.O\\.\\)$/.test(state.blocks.find(x => x.id === focusId).text)`));

  /* ---- slugline builder with RO time ---- */
  await js(`snippetTarget = captureSnippetTarget(); openSluglineBuilder();
    document.querySelector('#slLocation').value = 'Școala';
    document.querySelector('#slTime').value = 'NOAPTE';
    document.querySelector('#slTime').dispatchEvent(
      new Event('input', { bubbles: true })); true`);
  await sleep(250);
  const slugPreview = await js(
    `document.querySelector('#slPreview').textContent`);
  check('slugline builder RO time', slugPreview === 'INT. ȘCOALA - NIGHT',
    slugPreview);
  await js(`document.querySelector('#slInsert').click(); true`); await sleep(300);
  check('slugline inserted', await js(
    `state.blocks.some(b => b.kind === 'sceneHeading' &&
      b.text === 'INT. ȘCOALA - NIGHT')`));
  await js(`doUndo(); true`); await sleep(250);

  /* ---- custom snippet CRUD + XSS ---- */
  await js(`openSnippetPicker(); document.querySelector('#snipNewCustom').click(); true`);
  await sleep(300);
  await js(`document.querySelector('#csName').value =
      '<img src=x onerror="window.__xss=1">My beat';
    document.querySelector('#csBlocks').value =
      'action: She waits. [A beat.]\\ndialogue: Not yet.';
    document.querySelector('#csSave').click(); true`);
  await sleep(400);
  const custom = await js(`({ saved: state.writer.customSnippets.length,
    ls: !!localStorage.getItem('scenarist-writer'),
    xss: !!window.__xss,
    imgInPicker: !!document.querySelector('#snippetList img'),
    pickerOpen: !document.querySelector('#snippetPicker').hidden })`);
  check('custom snippet saved + persisted + XSS inert',
    custom.saved === 1 && custom.ls && !custom.xss && !custom.imgInPicker,
    JSON.stringify(custom));
  await js(`(() => { const input = document.querySelector('#snippetInput');
    input.value = 'My beat';
    input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(250);
  await js(`document.querySelector('[data-snip-del]').click(); true`);
  await sleep(300);
  check('custom snippet deleted', await js(
    `state.writer.customSnippets.length === 0`));
  await js(`closeSnippetPicker(true); true`);

  /* ---- shot template apply + advanced shot edits ---- */
  await js(`switchView('production'); true`); await sleep(350);
  const tplBefore = await js(`({ shots: state.shots.length,
    cards: curBoard().cards.length, arrows: curBoard().arrows.length })`);
  await js(`document.querySelector('#shotTplSelect').value = 'dialogue-coverage';
    document.querySelector('#shotTplBoard').checked = true;
    document.querySelector('#shotTplApply').click(); true`);
  await sleep(400);
  const tplAfter = await js(`({ shots: state.shots.length,
    cards: curBoard().cards.length, arrows: curBoard().arrows.length,
    linked: state.shots.slice(-6).every((s, i, a) =>
      i === 5 || s.nextShotId === a[i + 1].id) })`);
  check('template apply: 6 shots + cards + chained arrows',
    tplAfter.shots === tplBefore.shots + 6 &&
    tplAfter.cards === tplBefore.cards + 6 &&
    tplAfter.arrows === tplBefore.arrows + 5 && tplAfter.linked,
    JSON.stringify({ tplBefore, tplAfter }));
  check('shot list screenshot dark', await shot('shot-list-dark-en.png') > 8000);
  const statusEdit = await js(`(() => {
    const sel = document.querySelector('[data-shot-field="status"]');
    sel.value = 'approved';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const takes = document.querySelector('[data-shot-field="takes"]');
    takes.value = '4';
    takes.dispatchEvent(new Event('change', { bubbles: true }));
    return { status: state.shots[0].status, takes: state.shots[0].takes,
      totals: document.querySelector('.shotTotals').textContent,
      csvHead: shotListCsvText().split('\\n')[0] };
  })()`);
  await sleep(300);
  check('shot status/takes edit + totals + CSV',
    statusEdit.status === 'approved' && statusEdit.takes === 4 &&
    /min/.test(statusEdit.totals) && /Status/.test(statusEdit.csvHead),
    JSON.stringify(statusEdit));
  await js(`(() => { const f = document.querySelector('#shotFilterStatus');
    f.value = 'approved';
    f.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300);
  check('shot status filter', await js(
    `[...document.querySelectorAll('.shotRow')].every(r =>
      r.classList.contains('shotStatus-approved')) &&
     document.querySelectorAll('.shotRow').length >= 1`));
  await js(`shotFilterStatus = 'all'; renderProduction(); true`);

  /* ---- schedule totals ---- */
  await js(`switchView('schedule'); true`); await sleep(350);
  check('schedule shows shot minutes', await js(
    `/shot|Shots/i.test(document.querySelector('#schedule').innerText) &&
     /min/.test(document.querySelector('#schedule').innerText)`),
    await js(`document.querySelector('#schedule').innerText.slice(0, 160)`));

  /* ---- RO + light ---- */
  await js(`setLanguage('ro'); setTheme('light'); switchView('editor');
    openSnippetPicker(); true`);
  await sleep(400);
  const ro = await js(`({ cats: document.querySelector('#snippetCats').innerText,
    first: document.querySelector('.snipItem b').textContent })`);
  check('RO snippet picker labels', /Cadre|Dialog|Tranzi|Structuri/.test(ro.cats),
    JSON.stringify(ro));
  check('snippet picker screenshot light RO',
    await shot('snippet-picker-light-ro.png') > 8000);
  await js(`closeSnippetPicker(true); switchView('production'); true`);
  await sleep(350);
  check('shot list screenshot light RO',
    await shot('shot-list-light-ro.png') > 8000);
  await js(`setLanguage('en'); setTheme('dark'); true`); await sleep(250);

  /* ---- example reset after edit ---- */
  await js(`window.confirm = () => true; state.title = 'Edited copy'; dirty = true; true`);
  await js(`resetExampleProject(); true`); await sleep(500);
  check('example reset restores template', await js(
    `state.title === 'The Last Reel' && state.exampleProject &&
     scenes().length === 7`));

  check('zero console errors', errors.length === 0,
    errors.join(' | ').slice(0, 300));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
