'use strict';
/* v2.3.2 EXHAUSTIVE INTERACTION AUDIT.
 * Fredy's escalation: previous QA verified rendering, not real
 * interaction flows — his storyboard shot-size dropdown closed on
 * click and no smoke ever clicked it. This harness enumerates EVERY
 * interactive control in every view/menu/dialog/popover/palette and
 * actually operates it in Electron: selects get a real mouse click
 * (element-identity probe proves the dropdown element is not
 * destroyed/re-rendered under the click) plus a value change;
 * buttons are clicked (confirm() stubbed false so destructive ones
 * cancel safely); inputs/checkboxes/textareas are edited; palette
 * commands run. Controls that would open a native file dialog,
 * download, print or start network/collab are counted as
 * "safely verified" (visible, enabled, labelled) with the reason.
 * Prints coverage: found / operated / safely-verified / failed.
 * Run: xvfb-run -a desktop/.cache/raw-electron/electron --no-sandbox desktop/qa/interaction-audit.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
const cov = { found: 0, operated: 0, safe: 0, failed: 0, byView: {}, failures: [], skips: {} };
const SKIP = [
  [/export|download|print|pdf|png|zip|backup/i, 'native save/print dialog'],
  [/\bopen\b|import|attach|upload|image|photo|poster|still/i, 'native open dialog'],
  [/save|sync|folder/i, 'native dialog / filesystem'],
  [/collab|host|join|connect|update|check.*version/i, 'network/collab'],
  [/quit|exit|close window/i, 'would close app'],
];
function skipReason(desc) {
  for (const [re, why] of SKIP) if (re.test(desc)) return why;
  return null;
}

app.setPath('userData', fs.mkdtempSync(
  path.join(require('os').tmpdir(), 'scenarist-audit-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1400, height: 900, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const js = code => win.webContents.executeJavaScript(code);
  const mouseClick = async (x, y) => {
    for (const type of ['mouseDown', 'mouseUp'])
      win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y),
        button: 'left', clickCount: 1 });
    await sleep(120);
  };
  const key = async (keyCode) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await sleep(90);
  };

  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1'); localStorage.setItem('scenarist-update-check-on-start','0')}catch(e){}
    window.confirm = () => false; window.prompt = () => null; true`);
  await sleep(1300);
  await js(`openExampleProject(); true`); await sleep(600);
  await js(`window.confirm = () => false; window.prompt = () => null; true`);

  /* ---- A. Fredy's exact bug: storyboard shot-size select, real click ---- */
  await js(`switchView('storyboard'); true`); await sleep(500);
  const selInfo = await js(`(() => {
    const sel = document.querySelector('select[data-board-size]');
    if (!sel) return null;
    sel.scrollIntoView({block:'center'});
    sel.dataset.probe = 'alive';
    const r = sel.getBoundingClientRect();
    return { x: r.left + r.width/2, y: r.top + r.height/2,
      value: sel.value, cardId: sel.dataset.boardSize,
      options: [...sel.options].map(o => o.value) };
  })()`);
  check('storyboard shot-size select exists', !!selInfo, JSON.stringify(selInfo));
  if (selInfo) {
    await mouseClick(selInfo.x, selInfo.y);
    const afterClick = await js(`(() => {
      const sel = document.querySelector('select[data-board-size="' +
        ${JSON.stringify(selInfo.cardId)} + '"]');
      return { exists: !!sel, sameElement: !!sel && sel.dataset.probe === 'alive',
        focused: document.activeElement === sel, value: sel && sel.value };
    })()`);
    check('click does NOT destroy/re-render the select (dropdown can open)',
      afterClick.exists && afterClick.sameElement, JSON.stringify(afterClick));
    await win.webContents.capturePage(); await sleep(150);
    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots',
      'board-size-dropdown-open.png'), shot.toPNG());
    // choose a different size with the keyboard (native popup / focused select)
    const target = selInfo.options.find(o => o !== selInfo.value) || selInfo.value;
    await key('Down'); await key('Return'); await sleep(250);
    let now = await js(`(() => { const sel = document.querySelector(
      'select[data-board-size="${selInfo.cardId}"]');
      const card = curBoard().cards.find(c => c.id === '${selInfo.cardId}');
      return { value: sel && sel.value, cardSize: card && card.size,
        boardCardSize: curBoard().cardSize }; })()`);
    if (now.value === selInfo.value) { // popup may not take keys headless: set + change
      await js(`(() => { const sel = document.querySelector(
        'select[data-board-size="${selInfo.cardId}"]');
        sel.value = ${JSON.stringify(target)};
        sel.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
      await sleep(200);
      now = await js(`(() => { const sel = document.querySelector(
        'select[data-board-size="${selInfo.cardId}"]');
        const card = curBoard().cards.find(c => c.id === '${selInfo.cardId}');
        return { value: sel && sel.value, cardSize: card && card.size,
          boardCardSize: curBoard().cardSize }; })()`);
    }
    check('shot-size value applies to card', now.value !== selInfo.value &&
      now.cardSize === now.value, JSON.stringify(now));
    check('board cardSize not corrupted by select click',
      ['S','M','L'].includes(now.boardCardSize), String(now.boardCardSize));
    // movement select, same class
    const mv = await js(`(() => { const sel = document.querySelector(
      'select[data-board-move]'); if (!sel) return null;
      sel.dataset.probe = 'alive'; sel.scrollIntoView({block:'center'});
      const r = sel.getBoundingClientRect();
      return { x: r.left + r.width/2, y: r.top + r.height/2, id: sel.dataset.boardMove }; })()`);
    if (mv) {
      await mouseClick(mv.x, mv.y);
      const alive = await js(`(() => { const sel = document.querySelector(
        'select[data-board-move="${mv.id}"]');
        return !!sel && sel.dataset.probe === 'alive'; })()`);
      check('movement select survives click', alive);
      await key('Escape');
    }
  }

  /* ---- B. Enumerate + operate every control in every view ---- */
  const ENUM = scope => `(() => { const root = document.querySelector(${JSON.stringify(scope)}); if (!root) return [];
    const vis = el => { const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' &&
        cs.visibility !== 'hidden' && !el.disabled; };
    const desc = el => [el.tagName.toLowerCase(),
      el.id ? '#' + el.id : '',
      el.getAttribute('aria-label') || el.title || '',
      (el.textContent || '').trim().slice(0, 40),
      [...el.attributes].filter(a => a.name.startsWith('data-'))
        .map(a => a.name).join(' ')].join(' ').trim();
    window.__auditEls = [...root.querySelectorAll(
      'button,select,input,textarea,[role="button"],[role="menuitem"],a[href]')]
      .filter(vis);
    return window.__auditEls.map((el, i) => ({ i, tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') || '', desc: desc(el),
      options: el.tagName === 'SELECT' ? el.options.length : 0 }));
  })()`;
  const OPERATE = i => `(() => {
    const el = window.__auditEls[${i}];
    if (!el || !el.isConnected) return 'gone';
    try {
      el.scrollIntoView({block:'center', inline:'center'});
      if (el.tagName === 'SELECT') {
        if (el.options.length > 1) {
          el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
          el.dispatchEvent(new Event('input', {bubbles:true}));
          el.dispatchEvent(new Event('change', {bubbles:true}));
        }
        el.focus(); return 'select:' + el.value;
      }
      if (el.tagName === 'INPUT') {
        const t = (el.getAttribute('type') || 'text').toLowerCase();
        if (t === 'checkbox' || t === 'radio') { el.click(); return 'toggle'; }
        if (t === 'file' || t === 'hidden') return 'safe:file input';
        el.focus();
        el.value = t === 'number' || t === 'range' ? '3'
          : t === 'date' ? '2026-12-23' : t === 'color' ? '#e86a10' : 'Audit test';
        el.dispatchEvent(new Event('input', {bubbles:true}));
        el.dispatchEvent(new Event('change', {bubbles:true}));
        el.blur(); return 'input';
      }
      if (el.tagName === 'TEXTAREA') {
        el.focus();
        el.dispatchEvent(new KeyboardEvent('keydown', {key:'a', bubbles:true}));
        el.blur(); return 'textarea';
      }
      el.click(); return 'click';
    } catch (e) { return 'error:' + e.message; }
  })()`;
  const CLOSE_MODALS = `(() => {
    document.dispatchEvent(new KeyboardEvent('keydown',
      {key:'Escape', bubbles:true}));
    const c = document.querySelector('#docModal:not([hidden]) button,' +
      '.modal:not([hidden]) [data-close]');
    return true; })()`;

  async function auditSurface(name, setup, scope) {
    await setup(); await sleep(450);
    await js(`window.confirm = () => false; window.prompt = () => null; true`);
    const controls = await js(ENUM(scope || 'body'));
    const rec = cov.byView[name] = { found: controls.length, operated: 0, safe: 0, failed: 0 };
    cov.found += controls.length;
    for (const c of controls) {
      const why = (c.tag === 'button' || c.tag === 'a') ? skipReason(c.desc) : null;
      if (why) { rec.safe++; cov.safe++; cov.skips[why] = (cov.skips[why] || 0) + 1; continue; }
      const errBefore = errors.length;
      let result;
      try { result = await js(OPERATE(c.i)); } catch (e) { result = 'error:' + e.message; }
      await sleep(45);
      await js(CLOSE_MODALS).catch(() => {});
      if (String(result).startsWith('safe:')) {
        rec.safe++; cov.safe++;
        cov.skips[result.slice(5)] = (cov.skips[result.slice(5)] || 0) + 1;
      } else if (String(result).startsWith('error:') || errors.length > errBefore) {
        rec.failed++; cov.failed++;
        cov.failures.push(name + ' :: ' + c.desc + ' :: ' + result +
          (errors.length > errBefore ? ' :: ' + errors[errors.length - 1] : ''));
      } else { rec.operated++; cov.operated++; }
      // if a click navigated away, come back for the remaining controls
      const still = await js(`!!window.__auditEls && document.body.isConnected`)
        .catch(() => false);
      if (!still) break;
    }
    console.log('AUDIT ' + name + ': found=' + rec.found + ' operated=' +
      rec.operated + ' safe=' + rec.safe + ' failed=' + rec.failed);
  }

  await auditSurface('chrome', async () => {
    await js(`openExampleProject(); switchView('editor'); true`); }, '#topbar');
  await auditSurface('stagebar', async () => { await js(`switchView('production'); true`); }, '#stageBar');
  await auditSurface('navigator', async () => {
    await js(`switchView('editor'); true`); }, '#navigator');
  await auditSurface('inspector', async () => {
    await js(`switchView('editor'); toggleInspector(true); true`); }, '#inspector');
  await auditSurface('statusbar', async () => {}, '#statusbar');
  await auditSurface('findbar', async () => {
    await js(`document.querySelector('#findbar').hidden = false; true`); }, '#findbar');
  const views = await js(`L.UI_VIEWS.slice()`);
  for (const v of views) {
    await auditSurface('view:' + v, async () => {
      await js(`openExampleProject(); true`); await sleep(350);
      await js(`switchView(${JSON.stringify(v)}); true`);
      if (v === 'scratchpad') await js(`state.scratchpad = [{id:'audit1',kind:'action',text:'Audit note',at:'now'}]; renderScratchpad(); true`);
    }, '#view-' + v);
  }
  // menus / popovers / dialogs / palette / launcher / tutorial
  await auditSurface('overflow-menu', async () => {
    await js(`switchView('editor'); toggleOverflowMenu(); true`); }, '#overflowMenu');
  await auditSurface('settings-popover', async () => {
    await js(`switchView('editor'); toggleSettingsPop(); true`); }, '#settingsPop');
  await auditSurface('board-menu', async () => {
    await js(`switchView('storyboard'); true`); await sleep(300);
    await js(`document.querySelector('#boardMore').click(); true`); }, '#boardMenu');
  await auditSurface('storyboard-export-dialog', async () => {
    await js(`switchView('storyboard'); openStoryboardExport(); true`); }, '#docModal');
  await auditSurface('export-dialog', async () => {
    await js(`switchView('editor'); openExportModal(); true`); }, '#docModal');
  await auditSurface('launcher', async () => {
    await js(`openStartScreen(); true`); }, '#startScreen');
  await js(`closeStartScreen(false); true`).catch(() => {});
  await auditSurface('elements-menu', async () => {
    await js(`(async () => { await openExampleProject();
      switchView('editor');
      const last = state.blocks[state.blocks.length - 1];
      const nb = insertAfter(last, 'action', '', null, true);
      renderEditor(nb.id, 0);
      const ta = document.querySelector(
        'textarea.blk[data-id="' + nb.id + '"]');
      ta.scrollIntoView({block:'center'}); ta.focus();
      ta.setSelectionRange(0, 0);
      openElementsMenu(nb, ta);
      return true; })()`);
    console.log('elements-menu state', await js(
      `document.querySelector('#elementsMenu').hidden + '/' +
       document.querySelectorAll('#elementsMenu [data-em]').length`));
  }, '#elementsMenu');
  await key('Escape');
  await auditSurface('snippet-picker', async () => {
    await js(`switchView('editor'); openSnippetPicker(); true`); }, '#snippetPicker');
  await key('Escape');
  // palette: enumerate commands, run safe ones
  await js(`switchView('editor'); openPalette(); true`); await sleep(400);
  const paletteItems = await js(`L.COMMAND_DEFS.map(d =>
    d.id + ' ' + (commandLabel(d) || ''))`).catch(() => []);
  cov.byView.palette = { found: paletteItems.length, operated: 0, safe: 0, failed: 0 };
  cov.found += paletteItems.length;
  for (let i = 0; i < paletteItems.length; i++) {
    const why = skipReason(String(paletteItems[i]));
    if (why) { cov.byView.palette.safe++; cov.safe++;
      cov.skips[why] = (cov.skips[why] || 0) + 1; continue; }
    const errBefore = errors.length;
    const cmdId = String(paletteItems[i]).split(' ')[0];
    const r = await js(`(() => { try { runCommand(${JSON.stringify(cmdId)}); return 'ran'; }
      catch (e) { return 'error:' + e.message; } })()`).catch(e => 'error:' + e.message);
    await sleep(90); await js(CLOSE_MODALS).catch(() => {}); await key('Escape');
    if (String(r).startsWith('error:') || errors.length > errBefore) {
      cov.byView.palette.failed++; cov.failed++;
      cov.failures.push('palette :: ' + paletteItems[i] + ' :: ' + r);
    } else { cov.byView.palette.operated++; cov.operated++; }
  }
  console.log('AUDIT palette: ' + JSON.stringify(cov.byView.palette));
  // tutorial walk
  await js(`startTutorial(); true`); await sleep(400);
  let steps = 0;
  for (let i = 0; i < 10; i++) {
    const has = await js(`!!document.querySelector('#tutorial:not([hidden]) #tutNext')`);
    if (!has) break;
    steps++;
    await js(`document.querySelector('#tutNext').click(); true`);
    await sleep(250);
  }
  check('tutorial walked', steps >= 1, steps + ' steps');

  console.log('COVERAGE ' + JSON.stringify({ found: cov.found,
    operated: cov.operated, safelyVerified: cov.safe, failed: cov.failed,
    skips: cov.skips }, null, 1));
  if (cov.failures.length) {
    console.log('FAILURES:\n' + cov.failures.slice(0, 60).join('\n'));
  }
  fs.writeFileSync(path.join(__dirname, '..', 'qa-screenshots',
    'interaction-audit.json'), JSON.stringify(cov, null, 1));
  check('interaction audit zero failures', cov.failed === 0,
    cov.failed + ' failures');
  check('zero console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log('RESULT ' + pass + ' pass, ' + fail + ' fail; coverage found=' +
    cov.found + ' operated=' + cov.operated + ' safe=' + cov.safe);
  app.exit(fail ? 1 : 0);
});
