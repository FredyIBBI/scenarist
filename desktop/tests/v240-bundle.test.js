/* v2.4.1: shot list redesign, custom export + title page, example
   delete/restore + tutorial guide, installer upgrade-in-place +
   dynamic version, GitHub Releases auto-update, neutral author. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../app/logic.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const renderer = read('app/renderer.js');
const css = read('app/styles.css');
const nsi = read('installer.nsi');

test('shot list: compact full-width aligned table, overlay attach', () => {
  assert.ok(css.includes('.shotTable{width:100%'));
  assert.ok(css.includes('table-layout:fixed'));
  assert.ok(css.includes('.prodGrid{grid-template-columns:minmax(0,1fr)}'));
  assert.ok(renderer.includes('shotThumbWrap'));
  assert.ok(renderer.includes('shotDescLine'));
  assert.ok(!renderer.includes("PT('attachImage')) + '</button>'"),
    'no repeated Attach image text button');
});

test('export: custom dialog, title page, formats, Ctrl+E opens it', () => {
  for (const id of ['exTitle','exAuthor','exContact','exCopy','exTitlePage',
    'exSceneNums','exWatermark','exRevision','exPageSize','exSummary',
    'exportGo'])
    assert.ok(renderer.includes(id), id);
  for (const f of ['pdf','fountain','fdx','docx','rtf','txt','html','json'])
    assert.ok(renderer.includes("'" + f + "'"), f);
  assert.ok(renderer.includes("$('#pdfBtn').addEventListener('click', () => openExportModal())"));
  assert.ok(renderer.includes("else if (a === 'exportPdf') openExportModal();"));
  assert.ok(renderer.includes('exportStateClone'));
  // title-page toggle actually changes print output
  const st = L.exampleProjectState({ author: 'Someone' });
  const withTp = L.printHTML(st, {});
  const without = L.printHTML(st, { titlePage: false });
  assert.ok(withTp.includes('Someone'));
  assert.ok(!without.includes('Someone'));
});

test('author: neutral default everywhere, placeholder only', () => {
  const ex = L.exampleProjectState({});
  assert.equal(ex.author, '');
  assert.ok(!renderer.includes('keepAuthor'));
  assert.ok(renderer.includes('yourNamePlaceholder'));
  const all = renderer + read('app/logic.js') + read('app/index.html');
  assert.ok(!/Frederik|Alexandru/.test(all), 'no personal name in app');
});

test('example: deletable, restorable, tutorial guide, neutral', () => {
  assert.ok(renderer.includes('scenarist-example-hidden'));
  assert.ok(renderer.includes("entry.example && act === 'delete'"));
  assert.ok(renderer.includes('setExampleRestore'));
  const ex = L.exampleProjectState({});
  assert.equal(ex.author, '');
  const guide = ex.scratchpad.map(x => x.text).join(' ');
  for (const w of ['START HERE','WRITE','PLAN','PRODUCE','ANALYZE','EXPORT','Ctrl+E'])
    assert.ok(guide.includes(w), w);
});

test('installer: dynamic version + upgrade in place preserves data', () => {
  assert.ok(nsi.includes('!ifndef VERSION'));
  assert.ok(nsi.includes('VIProductVersion "${VERSION}.0"'));
  assert.ok(nsi.includes('DisplayVersion" "${VERSION}"'));
  assert.ok(!/2\.3\.2|1\.9\.0/.test(nsi), 'no stale version');
  assert.ok(nsi.includes('ExistingVersion'));
  assert.ok(nsi.includes('DirectoryPre'));
  assert.ok(nsi.includes('Updating Scenarist'));
  assert.ok(read('package-windows.sh').includes('-DVERSION="$APP_VERSION"'));
  assert.ok(read('package-windows.sh').includes('make-installer-assets.py'));
  const assets = read('tools/make-installer-assets.py');
  assert.ok(assets.includes("package.json"), 'bitmap version from package');
  assert.ok(!assets.includes('Version 1.9.0'));
});

test('auto-update: GitHub Releases feed, launch verified installer', () => {
  assert.ok(renderer.includes(
    'https://github.com/FredyIBBI/scenarist/releases/latest/download/update.json'));
  assert.ok(renderer.includes("localStorage.getItem('scenarist-update-check-on-start') !== '0'"),
    'launch check default on, toggleable');
  assert.ok(renderer.includes('setUpdateCheck'));
  assert.ok(renderer.includes('setCheckUpdates'));
  const main = read('app/main.js');
  assert.ok(main.includes("ipcMain.handle('update:launch'"));
  assert.ok(main.includes('lastDownloadedUpdate'));
  assert.ok(main.includes('not-verified'));
  assert.ok(read('app/preload.js').includes('launchUpdate'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.10'"));
});
