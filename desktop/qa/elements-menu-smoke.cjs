'use strict';
/* v2.4.0 Elements menu (double-Space) + Write strip scaling smoke.
 * Run: xvfb-run -a desktop/.cache/raw-electron/electron --no-sandbox \
 *   desktop/qa/elements-menu-smoke.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
const OUT = path.join(__dirname, '..', 'qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-em-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 860, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 3) errors.push(m); });
  const js = c => win.webContents.executeJavaScript(c);
  const key = async (keyCode, modifiers) => {
    win.webContents.sendInputEvent({ type:'keyDown', keyCode, modifiers: modifiers || [] });
    win.webContents.sendInputEvent({ type:'keyUp', keyCode, modifiers: modifiers || [] });
    await sleep(160);
  };
  const shot = async name => {
    await win.webContents.capturePage(); await sleep(150);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log(name, img.toPNG().length);
  };
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);
  await sleep(1400);
  await js(`(async () => { window.confirm = () => false;
    await openExampleProject(); switchView('editor'); return true; })()`);
  await sleep(600);

  // Empty block at end, focus it, double-Space opens Elements menu
  const bid = await js(`(() => {
    const last = state.blocks[state.blocks.length - 1];
    const nb = insertAfter(last, 'action', '', null, true);
    renderEditor(nb.id, 0);
    const ta = document.querySelector('textarea.blk[data-id="' + nb.id + '"]');
    ta.scrollIntoView({block:'center'}); ta.focus();
    ta.setSelectionRange(0, 0);
    return nb.id; })()`);
  await sleep(300);
  await key('Space'); await key('Space');
  const menu = await js(`(() => { const m = document.querySelector('#elementsMenu');
    return { hidden: m.hidden,
      items: [...m.querySelectorAll('[data-em]')].map(b => b.textContent.trim()),
      current: (m.querySelector('.current') || {}).dataset?.em }; })()`);
  check('double-Space opens Elements menu', !menu.hidden && menu.items.length === 20,
    menu.items.slice(0, 3).join(' / '));
  check('menu shows [G] General first, [S] Scene Heading',
    /\[G\]\s*General/.test(menu.items[0]) && /\[S\]\s*Scene Heading/.test(menu.items[1]));
  await shot('elements-menu-open.png');
  // Letter H -> Shot
  await key('H');
  const afterH = await js(`(() => { const b = state.blocks.find(x => x.id === ${JSON.stringify(bid)});
    return { kind: b.kind, menuHidden: document.querySelector('#elementsMenu').hidden }; })()`);
  check('letter H applies Shot and closes', afterH.kind === 'shot' && afterH.menuHidden,
    JSON.stringify(afterH));
  // Ctrl+Space reopens; arrows + Enter choose next (Cast List)
  await js(`(() => { const ta = document.querySelector('textarea.blk[data-id="${bid}"]');
    ta.focus(); return true; })()`);
  await key('Space', ['control']);
  const reopened = await js(`!document.querySelector('#elementsMenu').hidden`);
  check('Ctrl+Space reopens menu', reopened);
  await key('Down');
  console.log('menu index after ArrowDown',
    await js(`elementsMenuIndex + ' focus=' + document.activeElement.id`));
  await key('Return');
  const afterArrow = await js(`(() => { const b = state.blocks.find(x => x.id === ${JSON.stringify(bid)});
    return { kind: b.kind, sub: b.sub || null }; })()`);
  check('ArrowDown+Enter applies Cast List',
    afterArrow.kind === 'action' && afterArrow.sub === 'castList',
    JSON.stringify(afterArrow));
  // Mid-sentence double space does NOT open menu
  await js(`(() => { const b = state.blocks.find(x => x.id === ${JSON.stringify(bid)});
    b.kind = 'action'; delete b.sub; b.text = 'Hello world.';
    renderEditor(b.id, 12);
    const ta = document.querySelector('textarea.blk[data-id="${bid}"]');
    ta.focus(); ta.setSelectionRange(12, 12); return true; })()`);
  await sleep(250);
  for (let i = 0; i < 2; i++) {
    win.webContents.sendInputEvent({ type:'char', keyCode:' ' });
    await sleep(160);
  }
  const mid = await js(`({ hidden: document.querySelector('#elementsMenu').hidden,
    text: state.blocks.find(x => x.id === ${JSON.stringify(bid)}).text })`);
  check('mid-sentence double-space types normally', mid.hidden && /Hello world\. {2}/.test(mid.text),
    JSON.stringify(mid));
  // Esc closes
  await key('Space', ['control']); await key('Escape');
  check('Esc closes menu', await js(`document.querySelector('#elementsMenu').hidden`));

  // Strip scaling: thumb grows with strip height, Add frame matches
  const measure = async h => js(`(() => {
    writeStripHeight = ${h}; renderWriteStrip(true);
    const img = document.querySelector('#writeStrip .wsImg, #writeStrip .wsGen');
    const add = document.querySelector('#writeStrip .wsAddFrame');
    const r = img.getBoundingClientRect(), a = add.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height),
      addH: Math.round(a.height), addTop: Math.round(a.top),
      imgTop: Math.round(r.top) }; })()`);
  await js(`switchView('editor'); if (writeStripCollapsed) toggleWriteStrip(false); true`);
  await sleep(300);
  const small = await measure(144);
  await shot('write-strip-small.png');
  const large = await measure(380);
  await shot('write-strip-large.png');
  check('strip frames grow with height', large.h > small.h * 2 && large.w > small.w * 2,
    JSON.stringify({ small, large }));
  check('Add frame same height + aligned top',
    Math.abs(large.addH - large.h) <= 2 && Math.abs(large.addTop - large.imgTop) <= 2,
    JSON.stringify(large));
  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`elements-menu smoke: ${pass}/${pass + fail}`);
  app.exit(fail ? 1 : 0);
});
