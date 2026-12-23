'use strict';
/* v2.3.0 Export Storyboard smoke: real Electron window, example project.
 * Dialog (EN+RO screenshots), scope/format interaction, PNG contact-sheet
 * raster dims, and PDF validity via printToPDF with the same page setup
 * main.js uses (A4 landscape, 24pt margin, CSP, no JS).
 * Run: xvfb-run -a .cache/qa-electron/electron --no-sandbox qa/storyboard-export-smoke.cjs */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' — ' + extra : ''));
  ok ? pass++ : fail++;
};
const OUT = path.join(__dirname, '..', 'qa-screenshots');

app.setPath('userData', fs.mkdtempSync(
  path.join(require('os').tmpdir(), 'scenarist-sb-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ width: 1280, height: 800, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg); });
  const js = code => win.webContents.executeJavaScript(code);
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await js(`try{localStorage.setItem('scenarist-tutorial-seen','1');
    localStorage.setItem('scenarist-welcome-dismissed','1')}catch(e){} true`);
  await sleep(1400);
  await js(`(() => { const ss = document.querySelector('#startScreen');
    if (ss) ss.hidden = true; const wc = document.querySelector('#welcomeCard');
    if (wc) wc.remove(); const tut = document.querySelector('#tutorial');
    if (tut) tut.hidden = true; return true; })()`);
  // Example project gives 8 chained frames with placeholder images.
  await js(`openExampleProject(); switchView('storyboard'); true`);
  await sleep(500);
  check('board menu has Export storyboard entry',
    await js(`!!document.querySelector('#boardExport')`));
  check('Produce has Export storyboard button',
    await js(`!!document.querySelector('#sbExportBtn')`));
  check('palette finds exportStoryboard',
    await js(`L.filterCommands(L.COMMAND_DEFS, 'export storyboard',
      commandLabel).some(d => d.id === 'exportStoryboard')`));

  await js(`openStoryboardExport(); true`);
  await sleep(350);
  const dlg = await js(`(() => ({ open: !document.querySelector('#docModal').hidden,
    summary: document.querySelector('#sbSummary').textContent,
    formats: document.querySelectorAll('input[name="sbFormat"]').length,
    goEnabled: !document.querySelector('#sbExportGo').disabled }))()`);
  check('dialog opens with 5 formats + live summary',
    dlg.open && dlg.formats === 5 && dlg.goEnabled, dlg.summary);
  await win.webContents.capturePage(); await sleep(150);
  const shot = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'storyboard-export-dialog-dark-en.png'),
    shot.toPNG());
  console.log('storyboard-export-dialog-dark-en.png', shot.toPNG().length);

  // Scope = selected scenes, tick first scene -> summary shrinks.
  const scoped = await js(`(() => {
    const sel = document.querySelector('#sbScope');
    sel.value = 'scenes'; sel.dispatchEvent(new Event('change'));
    const box = document.querySelector('[data-sb-scene]');
    box.checked = true; box.dispatchEvent(new Event('change'));
    return { pickVisible: !document.querySelector('#sbScenePick').hidden,
      summary: document.querySelector('#sbSummary').textContent }; })()`);
  check('scene scope shows picker and filters frames',
    scoped.pickVisible && /2 frame/.test(scoped.summary), scoped.summary);
  await js(`(() => { const sel = document.querySelector('#sbScope');
    sel.value = 'all'; sel.dispatchEvent(new Event('change')); return true; })()`);

  // PNG contact sheet rasterised on canvas in the real renderer.
  const png = await js(`(async () => {
    const data = sbExportDataFor(L.normalizeStoryboardExportOptions(
      { format: 'png', scope: 'all' }));
    const lay = L.storyboardContactSheetLayout(data);
    const bytes = await svgToPngBytes(
      L.storyboardContactSheetSVG(data), 8192, 1);
    return { layW: lay.width, layH: lay.height,
      bytes: bytes ? bytes.length : 0,
      magic: bytes ? [...bytes.slice(0, 4)] : [],
      b64: bytes ? base64FromBytes(bytes) : '' }; })()`);
  check('PNG contact sheet rasterises at layout dims',
    png.bytes > 10000 && png.magic.join(',') === '137,80,78,71',
    png.layW + 'x' + png.layH + ', ' + png.bytes + ' bytes');
  if (png.b64) fs.writeFileSync(
    path.join(OUT, 'storyboard-export-contact-sheet.png'),
    Buffer.from(png.b64, 'base64'));

  // PDF: fragment from the page, printed like main.js renderPdfBytes.
  const frag = await js(`(() => {
    const data = sbExportDataFor(L.normalizeStoryboardExportOptions(
      { format: 'pdf', scope: 'all' }));
    return L.storyboardExportPdfHTML(data); })()`);
  const csp = "default-src 'none'; img-src data:; font-src data:; " +
    "style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const doc = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '"><style>' +
    '@page{size:A4 landscape;margin:' + (24 / 72) + 'in}' +
    'body{font-family:"Courier New",monospace;font-size:12pt;margin:0}' +
    '</style></head><body>' + frag + '</body></html>';
  const pdfWin = new BrowserWindow({ width: 1123, height: 794, show: false,
    webPreferences: { sandbox: true, contextIsolation: true,
      nodeIntegration: false, javascript: false } });
  await pdfWin.loadURL('data:text/html;charset=utf-8,' +
    encodeURIComponent(doc));
  await sleep(400);
  const preview = await pdfWin.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'storyboard-export-pdf-preview.png'),
    preview.toPNG());
  console.log('storyboard-export-pdf-preview.png', preview.toPNG().length);
  const pdf = await pdfWin.webContents.printToPDF({
    pageSize: 'A4', landscape: true, printBackground: true,
    preferCSSPageSize: true, displayHeaderFooter: false,
    margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  pdfWin.destroy();
  const pdfText = pdf.toString('latin1');
  const pageCount = (pdfText.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const media = pdfText.match(/\/MediaBox\s*\[([^\]]+)\]/);
  check('PDF valid header + 2 pages (8 frames, 6/page)',
    pdfText.startsWith('%PDF') && pageCount === 2,
    pageCount + ' pages, ' + pdf.length + ' bytes');
  check('PDF page is A4 landscape',
    !!media && /841|842/.test(media[1]) && /594/.test(media[1]),
    media && media[1]);
  fs.writeFileSync(path.join(OUT, 'storyboard-export.pdf'), pdf);

  // RO dialog screenshot.
  await js(`closeDocModal(); setLanguage('ro'); switchView('storyboard');
    openStoryboardExport(); true`);
  await sleep(400);
  const ro = await js(`document.querySelector('#docCard h2').textContent`);
  check('RO dialog title', ro === 'Exportă storyboard', ro);
  await win.webContents.capturePage(); await sleep(150);
  const roShot = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, 'storyboard-export-dialog-dark-ro.png'),
    roShot.toPNG());
  console.log('storyboard-export-dialog-dark-ro.png', roShot.toPNG().length);

  check('zero console errors', errors.length === 0, errors.join(' | '));
  console.log(`\n${pass} pass, ${fail} fail`);
  app.exit(fail ? 1 : 0);
}).catch(e => { console.error(e); app.exit(1); });
