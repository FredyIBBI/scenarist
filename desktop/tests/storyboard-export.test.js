'use strict';
/* v2.3.0 Export Storyboard: pure builders (ordering, pagination,
   HTML/CSV/JSON/contact-sheet), renderer entry points, main PDF
   landscape/margin validation, version 2.3.0 everywhere. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const renderer = read('app/renderer.js');
const indexHtml = read('app/index.html');
const main = read('app/main.js');
const preload = read('app/preload.js');
const styles = read('app/styles.css');

function stateWith(boards, extra) {
  return L.normalizeState({
    title: 'Test Film',
    blocks: [
      { id: 'sc1', kind: 'sceneHeading', text: 'INT. ROOM - DAY' },
      { id: 'a1', kind: 'action', text: 'Ana enters.' },
      { id: 'sc2', kind: 'sceneHeading', text: 'EXT. STREET - NIGHT' },
      { id: 'a2', kind: 'action', text: 'Rain.' },
    ],
    shots: [
      { id: 'sh1', sceneId: 'sc1', desc: 'Shot desc', size: 'MS',
        movement: 'Dolly', lens: '35mm', image: PNG },
    ],
    boards: { activeId: boards[0].id, boards },
    ...(extra || {}),
  });
}
const card = (id, code, x, y, extra) => ({ id, code, x, y,
  description: 'Frame ' + code, size: 'CU', movement: 'Static',
  lens: '50mm', ...(extra || {}) });

test('sb export: options normalize to safe defaults', () => {
  const o = L.normalizeStoryboardExportOptions(
    { format: 'exe', scope: 'x', pageSize: 'Tabloid',
      orientation: 'diagonal', perRow: 9, includeCode: false });
  assert.equal(o.format, 'pdf');
  assert.equal(o.scope, 'current');
  assert.equal(o.pageSize, 'A4');
  assert.equal(o.orientation, 'landscape');
  assert.equal(o.perRow, 3);
  assert.equal(o.includeCode, false);
  assert.equal(o.includeDescription, true);
  assert.equal(L.normalizeStoryboardExportOptions(null).perRow, 3);
  assert.deepEqual(L.SB_EXPORT_FORMATS, ['pdf', 'png', 'html', 'csv', 'json']);
});

test('sb export: arrow chain beats position, position breaks ties', () => {
  // Chain C1->C2->C3 sits right-to-left; lone C9 top-left; branch C4.
  const board = { id: 'b1', name: 'Main', cards: [
    card('c3', 'C3', 40, 400), card('c2', 'C2', 300, 400),
    card('c1', 'C1', 560, 400, { sceneId: 'sc1' }),
    card('c9', 'C9', 40, 40),
    card('c4', 'C4', 560, 700),
  ], arrows: [
    { id: 'a1', from: 'c1', to: 'c2', label: 'Cut' },
    { id: 'a2', from: 'c2', to: 'c3', label: 'Match cut' },
    { id: 'a3', from: 'c1', to: 'c4', label: '' },
  ] };
  const data = L.storyboardExportData(stateWith([board]), {});
  const codes = data.frames.map(f => f.code);
  assert.equal(codes[0], 'C9', 'unconnected top card first: ' + codes);
  assert.ok(codes.indexOf('C1') < codes.indexOf('C2'));
  assert.ok(codes.indexOf('C2') < codes.indexOf('C3'));
  assert.ok(codes.indexOf('C1') < codes.indexOf('C4'));
  assert.deepEqual(data.frames.map(f => f.order), [1, 2, 3, 4, 5]);
  const c1 = data.frames.find(f => f.code === 'C1');
  assert.equal(c1.arrowTo, 'C2, C4');
  assert.equal(c1.arrowLabel, 'Cut');
  assert.equal(c1.scene, '1. INT. ROOM - DAY');
});

test('sb export: cycle and dangling arrows still export every card once', () => {
  const board = { id: 'b1', name: 'Loop', cards: [
    card('c1', 'C1', 40, 40), card('c2', 'C2', 300, 40),
  ], arrows: [
    { id: 'a1', from: 'c1', to: 'c2', label: '' },
    { id: 'a2', from: 'c2', to: 'c1', label: '' },
    { id: 'a3', from: 'c1', to: 'ghost', label: '' },
  ] };
  const data = L.storyboardExportData(stateWith([board]), {});
  assert.deepEqual(data.frames.map(f => f.code).sort(), ['C1', 'C2']);
});

test('sb export: scopes current / all / scenes, shot fallback fields', () => {
  const b1 = { id: 'b1', name: 'One', cards: [
    card('c1', 'C1', 40, 40, { sceneId: 'sc1', shotId: 'sh1',
      description: '', size: '', lens: '' }),
    card('c2', 'C2', 300, 40, { sceneId: 'sc2' }),
  ], arrows: [] };
  const b2 = { id: 'b2', name: 'Two', cards: [
    card('c3', 'C1', 40, 40, { sceneId: 'sc2' }),
  ], arrows: [] };
  const st = stateWith([b1, b2]);
  assert.equal(L.storyboardExportData(st, {}).frameCount, 2);
  assert.equal(L.storyboardExportData(st, { scope: 'all' }).frameCount, 3);
  assert.equal(L.storyboardExportData(st,
    { scope: 'current', boardId: 'b2' }).frames[0].board, 'Two');
  const scenes = L.storyboardExportData(st,
    { scope: 'scenes', sceneIds: ['sc2'] });
  assert.equal(scenes.frameCount, 2);
  assert.equal(scenes.boards.length, 2);
  const none = L.storyboardExportData(st,
    { scope: 'scenes', sceneIds: ['nope'] });
  assert.equal(none.frameCount, 0);
  assert.equal(none.boards.length, 0);
  const c1 = L.storyboardExportData(st, {}).frames[0];
  assert.equal(c1.description, 'Shot desc', 'shot fallback description');
  assert.equal(c1.size, 'CU', 'normalize fills default size');
  assert.equal(c1.lens, '35mm');
  assert.equal(c1.image, PNG, 'shot image fallback');
});

test('sb export: empty board exports one titled empty page', () => {
  const st = stateWith([{ id: 'b1', name: 'Empty', cards: [], arrows: [] }]);
  const data = L.storyboardExportData(st, {});
  assert.equal(data.frameCount, 0);
  const { pages } = L.storyboardExportPages(data);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].board, 'Empty');
  assert.ok(L.storyboardExportHTML(data).includes('No storyboard frames'));
  assert.ok(L.storyboardContactSheetSVG(data).includes('No storyboard frames'));
  assert.equal(L.storyboardExportCSV(data).trim().split('\r\n').length, 1);
  assert.equal(JSON.parse(L.storyboardExportJSON(data)).frameCount, 0);
});

test('sb export: grid pagination per page size/orientation/perRow', () => {
  const lay = L.storyboardExportLayout({});
  assert.equal(lay.framesPerPage, 6, 'A4 landscape 3/row = 2 rows');
  assert.equal(lay.rowsPerPage, 2);
  assert.equal(L.storyboardExportLayout({ pageSize: 'Letter' }).framesPerPage, 6);
  assert.equal(L.storyboardExportLayout({ perRow: 4 }).framesPerPage, 8);
  assert.equal(L.storyboardExportLayout(
    { orientation: 'portrait', perRow: 2 }).perRow, 2);
  assert.ok(L.storyboardExportLayout({ orientation: 'portrait' }).pageH >
    L.storyboardExportLayout({ orientation: 'portrait' }).pageW);
  // Fewer caption toggles -> more rows fit.
  const bare = L.storyboardExportLayout({ includeDescription: false,
    includeScene: false, includeSize: false, includeLens: false });
  assert.ok(bare.framesPerPage >= lay.framesPerPage);
  // 13 frames on one board + 1 on another: board starts a fresh page.
  const mk = (id, n, off) => ({ id, name: id, arrows: [],
    cards: Array.from({ length: n }, (_, i) =>
      card(id + i, 'C' + (i + 1), 40 + (i % 4) * 260,
        40 + Math.floor(i / 4) * 220)) });
  const data = L.storyboardExportData(
    stateWith([mk('b1', 13), mk('b2', 1)]), { scope: 'all' });
  const { pages } = L.storyboardExportPages(data);
  assert.deepEqual(pages.map(p => p.frames.length), [6, 6, 1, 1]);
  assert.deepEqual(pages.map(p => p.pageNumber), [1, 2, 3, 4]);
  assert.equal(pages[3].totalPages, 4);
  assert.equal(pages[3].board, 'b2');
});

test('sb export: PDF fragment has grid, images, captions, page numbers', () => {
  const board = { id: 'b1', name: 'Main', cards: [
    card('c1', 'C1', 40, 40, { sceneId: 'sc1', image: PNG }),
    card('c2', 'C2', 300, 40, { sceneId: 'sc2' }),
  ], arrows: [{ id: 'a1', from: 'c1', to: 'c2', label: 'Cut' }] };
  const data = L.storyboardExportData(stateWith([board]), {});
  const html = L.storyboardExportPdfHTML(data);
  assert.ok(html.includes('Test Film — Storyboard'));
  assert.ok(html.includes('src="' + PNG + '"'), 'reference image embedded');
  assert.ok(html.includes('#1  C1  → C2 · Cut'), 'code + arrow order');
  assert.ok(html.includes('Frame C1'));
  assert.ok(html.includes('CU · Static · 50mm'), 'size/movement/lens');
  assert.ok(html.includes('Scene 1. INT. ROOM - DAY'));
  assert.ok(html.includes('Page 1 / 1'));
  assert.ok(html.includes('No image'), 'missing image placeholder');
  assert.ok(html.includes('grid-template-columns:repeat(3,1fr)'));
  assert.ok(!/<script/i.test(html));
  // Toggles remove their lines.
  const bare = L.storyboardExportPdfHTML(L.storyboardExportData(
    stateWith([board]), { includeCode: false, includeDescription: false,
      includeSize: false, includeLens: false, includeScene: false,
      includeArrowOrder: false }));
  assert.ok(!bare.includes('Frame C1'));
  assert.ok(!bare.includes('50mm'));
  assert.ok(!bare.includes('INT. ROOM'));
});

test('sb export: standalone HTML is XSS-safe with locked CSP', () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const board = { id: 'b1', name: evil, cards: [
    card('c1', 'C1"><svg', 40, 40, { description: evil,
      image: 'data:image/png;base64,AAA" onerror="x' }),
  ], arrows: [] };
  const st = stateWith([board], { title: evil });
  const html = L.storyboardExportHTML(L.storyboardExportData(st, {}));
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes('img-src data:'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('onerror=alert(2)>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('onerror="x'), 'invalid image never embedded');
  assert.ok(html.includes('@page{size:A4 landscape'));
  const svg = L.storyboardContactSheetSVG(L.storyboardExportData(st, {}));
  assert.ok(!svg.includes('<script>alert'));
  assert.ok(svg.includes('&lt;script&gt;'));
});

test('sb export: CSV formula-injection safe, JSON carries all fields', () => {
  const board = { id: 'b1', name: '=HYPERLINK("x")', cards: [
    card('c1', 'C1', 40, 40, { sceneId: 'sc1', image: PNG,
      description: '=2+5+cmd|\' /C calc\'!A0' }),
    card('c2', 'C2', 300, 40, { description: '@SUM(1+1)\n"quoted"' }),
  ], arrows: [{ id: 'a1', from: 'c1', to: 'c2', label: '+Cut' }] };
  const data = L.storyboardExportData(stateWith([board]), {});
  const csvText = L.storyboardExportCSV(data);
  assert.ok(csvText.startsWith('\ufeff"Order","Board","Code"'));
  assert.ok(csvText.includes('"\'=2+5'), 'formula cell neutralised');
  assert.ok(csvText.includes('"\'@SUM'), '@ formula neutralised');
  assert.ok(csvText.includes('""quoted""'), 'quotes doubled');
  assert.ok(csvText.includes(PNG), 'image field included');
  const json = JSON.parse(L.storyboardExportJSON(data,
    { exportedAt: '2026-12-23T00:00:00Z', appVersion: '2.3.0' }));
  assert.equal(json.format, 'scenarist-storyboard');
  assert.equal(json.appVersion, '2.3.0');
  assert.equal(json.frameCount, 2);
  const f = json.boards[0].frames[0];
  assert.equal(f.code, 'C1');
  assert.equal(f.arrowTo, 'C2');
  assert.equal(f.arrowLabel, '+Cut');
  assert.equal(f.scene, '1. INT. ROOM - DAY');
  assert.equal(f.image, PNG);
  assert.equal(json.boards[0].frames[1].image, null);
});

test('sb export: contact sheet dims sensible and capped', () => {
  const data = L.storyboardExportData(L.exampleProjectState(),
    { scope: 'all' });
  const lay = L.storyboardContactSheetLayout(data);
  assert.equal(lay.width, 1548);
  assert.ok(lay.height > 1000 && lay.height <= 8192);
  const svg = L.storyboardContactSheetSVG(data);
  assert.ok(svg.includes('width="' + lay.width + '"'));
  assert.ok(svg.includes('height="' + lay.height + '"'));
  assert.ok(svg.includes('C1'));
  // 400 frames: scale-down keeps both sides and pixels capped.
  const big = { id: 'b1', name: 'Big', arrows: [],
    cards: Array.from({ length: 400 }, (_, i) =>
      card('c' + i, 'C' + (i + 1), 40 + (i % 4) * 260,
        40 + Math.floor(i / 4) * 220)) };
  const bigLay = L.storyboardContactSheetLayout(
    L.storyboardExportData(stateWith([big]), {}));
  assert.ok(bigLay.width <= 8192 && bigLay.height <= 8192,
    bigLay.width + 'x' + bigLay.height);
  assert.ok(bigLay.width * bigLay.height <= 48000000 + 8192);
  assert.ok(bigLay.scale < 1);
  assert.equal(bigLay.items.filter(i => i.type === 'frame').length, 400);
});

test('sb export: filename per format and scope', () => {
  const st = stateWith([{ id: 'b1', name: 'Main Board',
    cards: [card('c1', 'C1', 40, 40)], arrows: [] }]);
  assert.equal(L.storyboardExportFilename(
    L.storyboardExportData(st, {})), 'Test Film-storyboard-Main Board.pdf');
  assert.ok(L.storyboardExportFilename(L.storyboardExportData(st,
    { format: 'png', scope: 'all' })).endsWith('-all-boards.png'));
  assert.ok(L.storyboardExportFilename(L.storyboardExportData(st,
    { format: 'json', scope: 'scenes', sceneIds: ['sc1'] }))
    .endsWith('-scenes.json'));
});

test('sb export: RO labels in visual exports', () => {
  const st = stateWith([{ id: 'b1', name: 'Main',
    cards: [card('c1', 'C1', 40, 40, { sceneId: 'sc1' })], arrows: [] }]);
  const html = L.storyboardExportHTML(
    L.storyboardExportData(st, { lang: 'ro' }));
  assert.ok(html.includes('Scena 1. INT. ROOM - DAY'));
  assert.ok(html.includes('Pagina 1 / 1'));
  assert.ok(html.includes('Fără imagine'));
  assert.equal(L.t('ro', 'exportStoryboard'), 'Exportă storyboard…');
  assert.equal(L.t('en', 'exportStoryboard'), 'Export storyboard…');
});

test('sb export: renderer entry points (board menu, Produce, palette)', () => {
  assert.ok(renderer.includes('id="boardExport"'), 'board ⋮ menu entry');
  assert.ok(renderer.includes("on('#boardExport', 'click', openStoryboardExport)"));
  assert.ok(indexHtml.includes('id="sbExportBtn"'), 'Produce entry');
  assert.ok(indexHtml.includes('data-i18n="exportStoryboard"'));
  assert.ok(renderer.includes(
    "$('#sbExportBtn').addEventListener('click', openStoryboardExport)"));
  assert.ok(renderer.includes('exportStoryboard: () => openStoryboardExport()'),
    'palette handler');
  const def = L.COMMAND_DEFS.find(d => d.id === 'exportStoryboard');
  assert.ok(def && def.labelKey === 'exportStoryboard');
  assert.ok(renderer.includes("exportStoryboard:'download'"), 'palette icon');
  // Dialog controls: formats, scopes, layout, toggles, summary.
  for (const id of ['sbScope', 'sbScenePick', 'sbPageSize', 'sbOrientation',
    'sbPerRow', 'sbIncCode', 'sbIncDesc', 'sbIncSize', 'sbIncLens',
    'sbIncScene', 'sbIncArrow', 'sbSummary', 'sbExportGo'])
    assert.ok(renderer.includes(id), 'dialog control ' + id);
  for (const fmt of ['pdf', 'png', 'html', 'csv', 'json'])
    assert.ok(renderer.includes("fmtBtn('" + fmt + "'"), 'format ' + fmt);
  assert.ok(styles.includes('.sbFmtRow') && styles.includes('.sbCheckGrid'));
  // EN+RO dialog strings.
  for (const key of ['sbExportTitle', 'sbScopeAll', 'sbIncArrow',
    'sbExportEmpty'])
    assert.ok((renderer.match(new RegExp(key + ':', 'g')) || []).length >= 2,
      'EN+RO ' + key);
});

test('sb export: save routes reuse sender-checked IPC, no new channels', () => {
  assert.ok(renderer.includes('window.api.exportPdf({ defaultName: name'));
  assert.ok(renderer.includes("landscape: opts.orientation === 'landscape'"));
  assert.ok(renderer.includes('marginIn: 24 / 72'));
  assert.ok(renderer.includes("pageNumStyle: 'none'"),
    'in-page page numbers, no double numbering');
  assert.ok(renderer.includes('L.storyboardContactSheetSVG(data)'));
  assert.ok(renderer.includes('svgToPngBytes('), 'canvas rasterisation');
  assert.ok(renderer.includes('saveBytesFile(name, bytes'));
  assert.ok(main.includes("opts.landscape === true"));
  assert.ok(main.includes('Number(opts.marginIn) <= 1'));
  assert.ok(main.includes("landscape ? ' landscape' : ''"));
  assert.ok(main.includes("ipcMain.handle('pdf:export'"));
  assert.ok(preload.includes('landscape, marginIn'));
  assert.ok(!/ipcMain\.handle\('storyboard/.test(main),
    'no new IPC channel needed');
});

test('v2.4.1 version everywhere', () => {
  assert.ok(indexHtml.includes('Scenarist v2.4.10'));
  assert.ok(read('app/package.json').includes('"version": "2.4.10"'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.10'"));
  const nsi = read('installer.nsi');
  assert.ok(nsi.includes('VIProductVersion "${VERSION}.0"'));
  assert.ok(nsi.includes('DisplayVersion" "${VERSION}"'));
  assert.ok(read('package-all.sh').includes("app/package.json"), 'package version derived from app/package.json');
  assert.ok(read('README-WINDOWS.md').includes('Scenarist 2.4.10'));
});
