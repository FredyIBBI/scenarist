// Tranche 2 tests: PDF writer, FDX extensions, importers, collab, and
// pagination golden baselines. Golden scripts are synthetic and their page
// counts/breaks are derived from the standard geometry (54 lines/page,
// dialogue 35 chars/line, action 60 chars/line) — they are OUR baseline
// until real Final Draft exports are available for line-by-line comparison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseFountain } from '../src/fountain.ts';
import { paginate } from '../src/pagination.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import { renderPdf, renderPdfWithReport, validatePdf } from '../src/pdf-writer.ts';
import { parseFdx, serializeFdx } from '../src/fdx.ts';
import { importCeltx, importFadein, importFile, importHighland,
  importHtml, importTxt, readZip, writeZip } from '../src/importers.ts';
import { applyOps, assignNodeIds, compactOps, mergeComments,
  prunePresence, type Op } from '../src/collab.ts';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';

const sample = parseFountain(readFileSync(new URL('../examples/sample.fountain', import.meta.url), 'utf8'));
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

// --- PDF writer ---
test('pdf: valid structure, xref offsets, title page, watermark, scene numbers', () => {
  const layout = buildPdfLayout(sample, {
    includeSceneNumbers: true, revisionColor: 'blue',
    watermark: { text: 'CONFIDENTIAL ȘTEFAN', opacity: 0.15, angleDeg: 35 },
    revisedNodeIds: new Set([sample.nodes[3].id]),
  });
  const { bytes, warnings } = renderPdfWithReport(layout, { title: 'Bacău, 2026', author: 'Fredy', compress: false });
  const v = validatePdf(bytes);
  assert.deepEqual(v.errors, []);
  assert.equal(v.ok, true);
  assert.ok(v.objects > 8);
  const text = latin1(bytes);
  assert.match(text, /\/BaseFont \/Courier-Bold/);
  assert.match(text, /\/ExtGState/);                 // watermark transparency
  assert.match(text, /0\.78 0\.87 0\.96 rg/);        // blue revision page bg
  assert.equal(warnings.length, 0);
});

test('pdf: Romanian diacritics via custom encoding + ToUnicode extraction map', () => {
  const bytes = renderPdf(buildPdfLayout(sample), { compress: false });
  const text = latin1(bytes);
  assert.match(text, /\/scommaaccent/);              // ș glyph name in Differences
  assert.match(text, /\/tcommaaccent/);              // ț
  assert.match(text, /<0218>/);                      // Ș in ToUnicode
  assert.match(text, /<021B>/);                      // ț in ToUnicode
  assert.match(text, /<0103>/);                      // ă in ToUnicode
  assert.equal(validatePdf(bytes).ok, true);
});

test('pdf: embedded TTF path (Type0 Identity-H) when font bytes supplied', (t) => {
  const path = '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf';
  if (!existsSync(path)) { t.skip('Liberation Mono not present'); return; }
  const font = readFileSync(path);
  const { bytes, embeddedFonts, warnings, embeddedFontBytes } = renderPdfWithReport(
    buildPdfLayout(sample), { fonts: { regular: font, bold: font }, compress: false });
  assert.deepEqual(embeddedFonts.sort(), ['bold', 'regular']);
  assert.equal(warnings.filter(w => w.includes('glyph missing')).length, 0);
  const text = latin1(bytes);
  assert.match(text, /\/Subtype \/Type0/);
  assert.match(text, /\/FontFile2/);
  assert.match(text, /<0219>/);                      // ș extraction via ToUnicode
  assert.equal(validatePdf(bytes).ok, true);
  // P2: subsetting — embedded font is a small fraction of the whole TTF.
  assert.ok(embeddedFontBytes.regular! < font.length / 10);
  assert.ok(bytes.length < font.length);
});

// --- FDX extensions ---
test('fdx: notes, revisions, full title page, SmartType round-trip', () => {
  const doc: ScriptDocument = {
    id: 'doc', pageSize: 'us-letter',
    titlePage: { title: 'Bacău, 2026', credit: 'scris de', author: 'Fredy',
      source: 'după o idee', draftDate: '21 Dec 2026', contact: 'fredy@example.com',
      copyright: '© 2026' },
    revisions: [{ id: 'rev-blue', color: 'blue', label: 'Blue draft', createdAt: '2026-12-21' }],
    nodes: [
      { id: 'a', kind: 'sceneHeading', text: 'INT. LICEU - ZI', sceneNumber: '1',
        notes: [{ id: 'n1', text: 'verifică lumina', category: 'camera' }] },
      { id: 'b', kind: 'character', text: 'ȘTEFAN', characterId: 'char-stefan' },
      { id: 'c', kind: 'dialogue', text: 'Nu trebuia să fii aici.', revisionId: 'rev-blue' },
    ],
  };
  const xml = serializeFdx(doc);
  assert.match(xml, /<ScriptNote Category="camera">/);
  assert.match(xml, /RevisionID="rev-blue"/);
  assert.match(xml, /Color="#7F7FB2B2E5E5"/);        // FD 16-bit colour (P5)
  assert.match(xml, /<Revision Color="#[0-9A-F]{12}" FullRevision="No" ID="rev-blue" Mark="\*" Name="Blue"/);
  assert.match(xml, /<Character>ȘTEFAN<\/Character>/); // SmartType FD shape (P5)
  assert.match(xml, /<Location>LICEU<\/Location>/);
  const back = parseFdx(xml);
  assert.equal(back.titlePage.credit, 'scris de');
  assert.equal(back.titlePage.contact, 'fredy@example.com');
  assert.equal(back.titlePage.copyright, '© 2026');
  assert.equal(back.revisions?.[0].color, 'blue');
  assert.equal(back.nodes[0].notes?.[0].text, 'verifică lumina');
  assert.equal(back.nodes[0].notes?.[0].category, 'camera');
  assert.equal(back.nodes[1].kind === 'character' && back.nodes[1].characterId, 'char-stefan');
  assert.equal(back.nodes[2].revisionId, 'rev-blue');
  // Second round-trip is stable.
  assert.equal(serializeFdx(back), xml);
});

// --- Importers ---
const zipOf = (name: string, text: string) =>
  writeZip([{ name, data: new TextEncoder().encode(text) }]);

test('importers: zip round-trip + highland bundle', () => {
  const fountain = 'Title: Test\n\nINT. CASĂ - ZI\n\nANDREI\nSalut, Ștefan.\n';
  const bundle = zipOf('script.fountain', fountain);
  const { entries, warnings } = readZip(bundle);
  assert.equal(entries.length, 1); assert.deepEqual(warnings, []);
  const r = importHighland(bundle);
  assert.equal(r.format, 'highland');
  assert.equal(r.document?.titlePage.title, 'Test');
  assert.ok(r.nodes.some(n => n.kind === 'dialogue' && n.text.includes('Ștefan')));
});

test('importers: celtx + fadein bundles (synthetic)', () => {
  const celtx = zipOf('script.html',
    '<html><body><p class="sceneheading">INT. CASĂ - ZI</p>' +
    '<p class="character">ANDREI</p><p class="dialogue">Salut.</p></body></html>');
  const rc = importCeltx(celtx);
  assert.deepEqual(rc.nodes.map(n => n.kind), ['sceneHeading', 'character', 'dialogue']);
  const fadein = zipOf('document.xml',
    '<?xml version="1.0"?><fadein><paragraph type="Scene Heading"><text>EXT. STRADĂ - NOAPTE</text></paragraph>' +
    '<paragraph type="Action"><text>Plouă.</text></paragraph></fadein>');
  const rf = importFadein(fadein);
  assert.deepEqual(rf.nodes.map(n => n.kind), ['sceneHeading', 'action']);
  assert.equal(rf.nodes[1].text, 'Plouă.');
});

test('importers: txt fixed-layout heuristic + html classes', () => {
  const txt = [
    'INT. LICEU - CORIDOR - ZI', '',
    'O lumină rece taie coridorul.', '',
    ' '.repeat(22) + 'ANDREI',
    ' '.repeat(10) + 'Nu trebuia să fii aici.', '',
    ' '.repeat(60) + 'CUT TO:', '',
    'EXT. CURTE - NOAPTE', '',
    'Ștefan așteaptă.',
  ].join('\n');
  const r = importTxt(txt);
  assert.deepEqual(r.nodes.map(n => n.kind),
    ['sceneHeading', 'action', 'character', 'dialogue', 'transition', 'sceneHeading', 'action']);
  const h = importHtml('<p class="slugline">INT. CASĂ - ZI</p><p>Text liber.</p>');
  assert.equal(h.nodes[0].kind, 'sceneHeading');
  assert.equal(h.nodes[1].kind, 'action');
});

test('importers: malformed input warns, never throws', () => {
  for (const r of [
    importHighland(new Uint8Array([1, 2, 3])),
    importCeltx(zipOf('project.rdf', '<rdf/>')),
    importFadein(new Uint8Array(0)),
    importTxt('   \n  '),
    importHtml(''),
    importFile('script.xyz', new Uint8Array([0, 159, 146, 150])),
    importFile('script.highland', new TextEncoder().encode('not a zip at all')),
  ]) {
    assert.ok(Array.isArray(r.nodes));
    assert.ok(r.warnings.length > 0, `${r.format} should warn`);
  }
});

// --- Collab ---
test('collab: stable id assignment preserves existing, replaces parser ids', () => {
  const nodes: ScriptNode[] = [
    { id: 'n1', kind: 'action', text: 'a' },
    { id: 'fredy-7', kind: 'action', text: 'b' },
    { id: 'n1', kind: 'action', text: 'dup' },
  ];
  const { nodes: out, nextCounter } = assignNodeIds(nodes, 'clientA', 1);
  assert.deepEqual(out.map(n => n.id), ['clientA-1', 'fredy-7', 'clientA-2']);
  assert.equal(nextCounter, 3);
});

test('collab: op log apply + compaction preserves effect', () => {
  const base: ScriptNode[] = [{ id: 'a', kind: 'action', text: 'unu' }];
  const ops: Op[] = [
    { type: 'insert', nodeId: 'b', index: 1, lamport: 1, clientId: 'x',
      node: { id: 'b', kind: 'action', text: 'doi' } },
    { type: 'updateText', nodeId: 'b', text: 'doi v2', lamport: 2, clientId: 'x' },
    { type: 'updateText', nodeId: 'b', text: 'doi v3', lamport: 3, clientId: 'y' },
    { type: 'insert', nodeId: 'tmp', index: 2, lamport: 4, clientId: 'x',
      node: { id: 'tmp', kind: 'action', text: 'temp' } },
    { type: 'delete', nodeId: 'tmp', lamport: 5, clientId: 'x' },
    { type: 'move', nodeId: 'b', toIndex: 0, lamport: 6, clientId: 'x' },
  ];
  const full = applyOps(base, ops);
  const compacted = compactOps(ops);
  assert.ok(compacted.length < ops.length);
  assert.deepEqual(applyOps(base, compacted), full);
  assert.deepEqual(full.map(n => [n.id, n.text]), [['b', 'doi v3'], ['a', 'unu']]);
});

test('collab: comment merge + presence pruning', () => {
  const mk = (id: string, resolved: boolean, replies: string[] = []) => ({
    id, nodeId: 'a', author: 'Fredy', body: 'x', createdAt: '2026-12-21',
    resolved, replies: replies.map(r => ({ id: r, nodeId: 'a', author: 'Ana',
      body: r, createdAt: '2026-12-21', resolved: false })),
  });
  const merged = mergeComments([mk('c1', false, ['r1'])], [mk('c1', true, ['r2']), mk('c2', false)]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].resolved, true);
  assert.deepEqual(merged[0].replies?.map(r => r.id), ['r1', 'r2']);
  const now = 100_000;
  assert.equal(prunePresence([
    { clientId: 'a', user: 'A', color: '#f00', updatedAt: now - 1_000 },
    { clientId: 'b', user: 'B', color: '#0f0', updatedAt: now - 60_000 },
  ], now).length, 1);
});

// --- Pagination golden baselines ---
test('golden: short script (sample) = 1 page, eighths 3/8 + 1/8', () => {
  const r = paginate(sample.nodes);
  assert.equal(r.pages.length, 1);
  assert.equal(r.pages[0].lines.length, 22);
  assert.deepEqual(r.sceneEighths.map(e => e.label), ['3/8', '1/8']);
});

test('golden: dialogue-heavy = 3 pages, cue never stranded at break', () => {
  // Exchange = blank + cue + 3 dialogue lines (35 cpl) = 5 lines.
  // Page 1: slugline (1) + 10 exchanges (50) = 51; exchange 11's cue would
  // orphan, so it starts page 2. 30 exchanges -> 51 / 54 / 44 lines.
  const nodes: ScriptNode[] = [{ id: 's1', kind: 'sceneHeading', text: 'INT. CAMERĂ - ZI' }];
  for (let i = 0; i < 30; i++) {
    nodes.push({ id: `c${i}`, kind: 'character', text: i % 2 ? 'MARIA' : 'ANDREI' });
    nodes.push({ id: `d${i}`, kind: 'dialogue',
      text: `Replica numărul ${i + 1} are exact destule cuvinte ca să ocupe două rânduri întregi aici.` });
  }
  const r = paginate(nodes);
  assert.equal(r.pages.length, 3);
  assert.deepEqual(r.pages.map(p => p.lines.length), [51, 54, 44]);
  assert.equal(r.pages[1].lines[0].kind, 'character');   // break before cue c10
  assert.equal(r.pages[1].lines[0].nodeId, 'c10');
  assert.equal(r.pages[0].lines.at(-1)?.kind, 'dialogue');
});

test('golden: action-heavy = 4 pages, action splits across break', () => {
  // Action para: 50 words "cuvânt" at 60 cpl = 8 words/line = 7 lines.
  // 6 scenes x (slugline + 4 paras) with spacing -> 4 pages, scene eighths
  // 6/8,6/8,5/8,6/8,6/8,5/8 (page-break position shifts occupied lines).
  const nodes: ScriptNode[] = [];
  for (let s = 0; s < 6; s++) {
    nodes.push({ id: `sh${s}`, kind: 'sceneHeading', text: `EXT. STRADA ${s + 1} - NOAPTE` });
    for (let a = 0; a < 4; a++)
      nodes.push({ id: `a${s}-${a}`, kind: 'action', text: Array(50).fill('cuvânt').join(' ') });
  }
  const r = paginate(nodes);
  assert.equal(r.pages.length, 4);
  assert.deepEqual(r.pages.map(p => p.lines.length), [52, 50, 52, 50]);
  assert.equal(r.pages[1].lines[0].nodeId, 'a1-2');      // mid-paragraph split
  assert.deepEqual(r.sceneEighths.map(e => e.label),
    ['6/8', '6/8', '5/8', '6/8', '6/8', '5/8']);
});
