'use strict';
/* v2.1.0 Write-tab storyboard strip + auto scene cards smoke.
 * Run: xvfb-run -a <raw-electron> --no-sandbox desktop/qa/write-strip-smoke.cjs
 * Covers: strip at bottom of Write (dark/light, EN/RO), add frame,
 * click jump, double-click board, collapse persist, scene/all scope,
 * type slugline -> card+strip, rename -> title, delete -> orphan,
 * toggle off, reload no duplicates, Zen hides strip.
 * Screenshots: editor-strip-dark-en.png, editor-strip-light-en.png. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
const OUT = path.join(__dirname, '..', 'qa-screenshots');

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
  const shot = async name => {
    await js(`(() => { const t = document.querySelector('#toast');
      if (t) t.hidden = true; return true; })()`);
    await win.webContents.capturePage(); // discard stale frame
    await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log(name, img.toPNG().length);
    return img.toPNG().length;
  };

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-welcome-dismissed','1')}catch(e){} true`);
  await sleep(1400);
  await js(`closeStartScreen(false); switchView('editor'); true`);
  await sleep(400);

  // Example project: strip shows C1..C8 at bottom of Write, no auto dupes
  const seeded = await js(`(async () => {
    window.confirm = () => false;
    await openExampleProject();
    switchView('editor');
    return { cards: curBoard().cards.length,
      frames: document.querySelectorAll('#writeStrip [data-ws-frame]').length,
      stripBottom: (() => { const s = document.querySelector('#writeStrip')
          .getBoundingClientRect();
        const v = document.querySelector('#view-editor').getBoundingClientRect();
        return Math.abs(s.bottom - v.bottom) < 2 && s.height > 90; })(),
      firstCode: (document.querySelector('#writeStrip .wsFrame .wsMeta b') || {})
        .textContent };
  })()`);
  await sleep(400);
  check('example: strip frames at bottom of Write',
    seeded.frames >= 8 && seeded.stripBottom, JSON.stringify(seeded));
  check('example: no auto duplicates (8 cards)', seeded.cards === 8);
  await js(`setTheme('dark'); setLanguage('en'); switchView('editor'); true`);
  await sleep(350);
  check('screenshot editor+strip dark', await shot('editor-strip-dark-en.png') > 8000);
  await js(`setTheme('light'); true`); await sleep(350);
  check('screenshot editor+strip light', await shot('editor-strip-light-en.png') > 8000);
  await js(`setTheme('dark'); true`); await sleep(200);

  // Scope toggle: scene-only filters to current scene frames
  const scope = await js(`(async () => {
    document.querySelector('[data-ws-scope="scene"]').click();
    await new Promise(r => setTimeout(r, 200));
    const sceneCount = document.querySelectorAll('#writeStrip [data-ws-frame]').length;
    document.querySelector('[data-ws-scope="all"]').click();
    await new Promise(r => setTimeout(r, 200));
    const allCount = document.querySelectorAll('#writeStrip [data-ws-frame]').length;
    return { sceneCount, allCount,
      persisted: localStorage.getItem('scenarist-writestrip-scope') };
  })()`);
  check('scope scene/all toggle', scope.sceneCount >= 1 &&
    scope.allCount > scope.sceneCount && scope.persisted === 'all',
    JSON.stringify(scope));

  // Click frame jumps to its scene; double-click opens board focused
  const jump = await js(`(async () => {
    const frames = [...document.querySelectorAll('#writeStrip [data-ws-frame]')];
    const target = frames[frames.length - 1];
    target.click();
    await new Promise(r => setTimeout(r, 300));
    return { selScene: selSceneId,
      heading: (scenes().find(s => s.id === selSceneId) || {}).heading };
  })()`);
  check('click frame jumps to scene', !!jump.selScene, JSON.stringify(jump));
  const dbl = await js(`(async () => {
    const f = document.querySelector('#writeStrip [data-ws-frame]');
    f.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await new Promise(r => setTimeout(r, 400));
    return { view: currentView, sel: [...boardSel].length };
  })()`);
  check('double-click opens board focused',
    dbl.view === 'storyboard' && dbl.sel === 1, JSON.stringify(dbl));
  await js(`switchView('editor'); true`); await sleep(300);

  // Add frame linked to current scene
  const added = await js(`(async () => {
    const before = curBoard().cards.length;
    document.querySelector('#wsAddFrame').click();
    await new Promise(r => setTimeout(r, 300));
    const card = curBoard().cards[curBoard().cards.length - 1];
    return { before, after: curBoard().cards.length,
      linked: card.sceneId === selSceneId, code: card.code };
  })()`);
  check('add frame linked to current scene',
    added.after === added.before + 1 && added.linked, JSON.stringify(added));

  // Collapse persists (localStorage), expand restores
  const collapse = await js(`(async () => {
    document.querySelector('#wsToggle').click();
    await new Promise(r => setTimeout(r, 200));
    const collapsed = document.querySelector('#writeStrip').classList
      .contains('collapsed');
    const stored = localStorage.getItem('scenarist-writestrip-collapsed');
    document.querySelector('#wsToggle').click();
    await new Promise(r => setTimeout(r, 200));
    return { collapsed, stored,
      expanded: !document.querySelector('#writeStrip').classList
        .contains('collapsed') };
  })()`);
  check('collapse persist + expand',
    collapse.collapsed && collapse.stored === '1' && collapse.expanded,
    JSON.stringify(collapse));

  // Zen hides strip
  const zen = await js(`(() => {
    document.body.classList.add('zen');
    const hidden = getComputedStyle(document.querySelector('#writeStrip'))
      .display === 'none';
    document.body.classList.remove('zen');
    return hidden; })()`);
  check('zen hides strip', zen);

  // Fresh script: type slugline -> auto card + strip; rename; delete orphan
  const auto = await js(`(async () => {
    const sleep2 = ms => new Promise(r => setTimeout(r, ms));
    state = L.normalizeState({ title: 'Auto test', blocks: [
      { id: 'x1', kind: 'action', text: '' }] });
    ensureP3(state); selSceneId = null;
    switchView('editor'); renderEditor();
    await sleep2(200);
    const ta = document.querySelector('textarea.blk');
    ta.focus();
    document.execCommand('insertText', false, 'INT. LAB - DAY ');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep2(700);
    const cards1 = curBoard().cards.map(c => c.description);
    const strip1 = document.querySelectorAll('#writeStrip [data-ws-frame]').length;
    // rename slugline
    const head = state.blocks.find(b => b.kind === 'sceneHeading');
    head.text = 'INT. LAB - NIGHT';
    scheduleChrome();
    await sleep2(600);
    const renamed = curBoard().cards.map(c => c.description);
    // delete scene -> orphan kept
    state.blocks = state.blocks.filter(b => b.id !== head.id);
    syncSceneCardsNow(); renderWriteStrip(true);
    await sleep2(200);
    const orphan = curBoard().cards.map(c => !!c.orphan);
    const orphanStrip = document.querySelector('#writeStrip').innerText;
    return { cards1, strip1, renamed, orphan,
      orphanLabel: /Scene deleted/.test(orphanStrip) };
  })()`);
  check('type slugline -> auto card + strip',
    auto.cards1.length === 1 && /INT\. LAB/.test(auto.cards1[0]) &&
    auto.strip1 === 1, JSON.stringify(auto));
  check('rename slugline -> card title updates',
    /NIGHT/.test(auto.renamed[0] || ''), JSON.stringify(auto.renamed));
  check('delete scene -> orphan kept + labelled',
    auto.orphan[0] === true && auto.orphanLabel, JSON.stringify(auto.orphan));

  // Toggle off stops auto-add; reload (normalize) no duplicates
  const toggle = await js(`(async () => {
    settings().autoSceneCards = false;
    state.blocks.push({ id: 'x9', kind: 'sceneHeading',
      text: 'EXT. ROOF - DAWN' });
    const off = L.syncSceneCards(state).added;
    settings().autoSceneCards = true;
    const on = L.syncSceneCards(state).added;
    const re = L.normalizeState(JSON.parse(JSON.stringify(state)));
    const again = L.syncSceneCards(re).added;
    return { off, on, again, cards: curBoard().cards.length };
  })()`);
  check('toggle off stops, on resumes, reload no duplicates',
    toggle.off === 0 && toggle.on === 1 && toggle.again === 0,
    JSON.stringify(toggle));

  // RO strip labels
  const ro = await js(`(async () => {
    setLanguage('ro'); switchView('editor'); renderWriteStrip(true);
    await new Promise(r => setTimeout(r, 300));
    const txt = document.querySelector('#writeStrip').innerText;
    setLanguage('en');
    return txt; })()`);
  check('RO strip labels', /Toate cadrele|Adaugă cadru/.test(ro),
    ro.slice(0, 80));

  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`DONE ${pass}/${pass + fail} pass`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(2); });
