// P2 tranche tests: font subsetting, stream compression, per-run emphasis,
// FDX header/footer + element settings, A4/dual/revision pagination goldens,
// Fountain title-page/forced-element/unicode edge cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { charsPerLine, paginate } from '../src/pagination.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import { parseEmphasis, renderPdf, renderPdfWithReport, stripEmphasis,
  validatePdf } from '../src/pdf-writer.ts';
import { subsetTtf } from '../src/font-subset.ts';
import { defaultElementSettings, parseFdx, serializeFdx } from '../src/fdx.ts';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';

const sample = parseFountain(readFileSync(new URL('../examples/sample.fountain', import.meta.url), 'utf8'));
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
const FONT = '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf';
const BOLD = '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf';
const ITALIC = '/usr/share/fonts/truetype/liberation/LiberationMono-Italic.ttf';
const node = (id: string, kind: ScriptNode['kind'], text: string, extra = {}) =>
  ({ id, kind, text, ...extra }) as ScriptNode;

// --- 1. Font subsetting ---
test('subset: used glyphs only, composite closure, valid sfnt checksums', (t) => {
  if (!existsSync(FONT)) { t.skip('Liberation Mono not present'); return; }
  const font = readFileSync(FONT);
  const text = 'BACĂU Fredy INT. LICEU ZI lumină rece Ștefan ține ăâîșț 0123.,()-';
  const cps = [...new Set([...text].map(c => c.codePointAt(0)!))];
  const sub = subsetTtf(font, cps);
  assert.ok(sub.bytes.length < font.length / 20, `${sub.bytes.length} vs ${font.length}`);
  assert.ok(sub.glyphCount < 120);
  assert.equal(sub.originalGlyphCount > 2000, true);
  // Every used codepoint maps to a kept glyph; ș/ț included.
  for (const cp of cps) assert.ok(sub.codepointToGid.get(cp)! > 0, `U+${cp.toString(16)}`);
  assert.equal(sub.gidMap.get(0), 0); // .notdef stays 0
  // Composite closure: kept glyphs >= used glyphs (components pulled in).
  assert.ok(sub.glyphCount >= cps.length);
  // Whole-font checksum magic 0xB1B0AFBA.
  let sum = 0;
  for (let i = 0; i < sub.bytes.length; i += 4) {
    let w = 0;
    for (let j = 0; j < 4; j++) w = (w << 8) | (sub.bytes[i + j] ?? 0);
    sum = (sum + w) >>> 0;
  }
  assert.equal(sum, 0xb1b0afba);
  // Subset cmap round-trips through our own reader (via a second subset).
  const again = subsetTtf(sub.bytes, cps);
  for (const cp of cps) assert.ok(again.codepointToGid.get(cp)! > 0);
});

test('pdf: subset + compression shrink sample to tens of KB', (t) => {
  if (!existsSync(FONT) || !existsSync(BOLD)) { t.skip('fonts not present'); return; }
  const fonts = { regular: readFileSync(FONT), bold: readFileSync(BOLD) };
  const layout = buildPdfLayout(sample, { includeSceneNumbers: true });
  const { bytes, embeddedFontBytes, warnings } =
    renderPdfWithReport(layout, { title: 'Bacău, 2026', author: 'Fredy', fonts });
  assert.deepEqual(warnings, []);
  assert.ok(bytes.length < 40_000, `sample pdf ${bytes.length} bytes`);
  assert.ok(embeddedFontBytes.regular! < 20_000);
  assert.ok(embeddedFontBytes.bold! < 20_000);
  assert.match(latin1(bytes), /\/FlateDecode/);
  assert.match(latin1(bytes), /SCNREG\+Scenarist-regular/); // subset tag
  assert.equal(validatePdf(bytes).ok, true);
  const raw = renderPdf(layout, { fonts, compress: false, subsetFonts: false });
  assert.ok(bytes.length < raw.length / 10);
});

// --- 2/3. Compression + per-run emphasis ---
test('emphasis: parse bold/italic/underline/both/nested/escapes/lone marker', () => {
  assert.deepEqual(parseEmphasis('a **rece** b').map(r => [r.text, r.bold]),
    [['a ', false], ['rece', true], [' b', false]]);
  assert.equal(parseEmphasis('*it*')[0].italic, true);
  assert.equal(parseEmphasis('_u_')[0].underline, true);
  const both = parseEmphasis('***both***')[0];
  assert.deepEqual([both.bold, both.italic], [true, true]);
  assert.deepEqual(parseEmphasis('**b _u_ e**').map(r => [r.text, r.bold, r.underline]),
    [['b ', true, false], ['u', true, true], [' e', true, false]]);
  assert.equal(stripEmphasis('2 * 3'), '2 * 3');       // lone marker literal
  assert.equal(stripEmphasis('\\*literal\\*'), '*literal*');
  assert.equal(stripEmphasis('**rece**'), 'rece');
});

test('pdf: emphasis runs draw in bold/italic faces, underline stroked, markers absent', () => {
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {},
    nodes: [node('a', 'action', 'Un **cuvânt** *înclinat* _subliniat_ aici.')] };
  const bytes = renderPdf(buildPdfLayout(doc), { compress: false });
  const text = latin1(bytes);
  assert.match(text, /\/F2 12 Tf/);          // bold run face
  assert.match(text, /\/F3 12 Tf/);          // italic run face
  assert.match(text, / m [\d.]+ [\d.]+ l S Q/); // underline stroke
  assert.ok(!text.includes('**'));           // markers never print
  assert.equal(validatePdf(bytes).ok, true);
});

test('pdf: italic emphasis pulls in the italic embedded font', (t) => {
  if (!existsSync(FONT) || !existsSync(ITALIC)) { t.skip('fonts not present'); return; }
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {},
    nodes: [node('a', 'action', 'Doar *înclinat* aici.')] };
  const { embeddedFonts } = renderPdfWithReport(buildPdfLayout(doc),
    { fonts: { regular: readFileSync(FONT), italic: readFileSync(ITALIC) } });
  assert.deepEqual(embeddedFonts.sort(), ['italic', 'regular']);
});

// --- 4. FDX header/footer + element settings ---
test('fdx: header/footer, element settings, A4 page layout round-trip', () => {
  const doc: ScriptDocument = {
    id: 'd', pageSize: 'a4', titlePage: { title: 'T' },
    headerFooter: { header: 'T — BLUE DRAFT', footer: 'Confidential',
      headerAlignment: 'right', footerAlignment: 'center',
      headerStartsOnSecondPage: true },
    elementSettings: { dialogue: { leftIndentIn: 2.6, rightIndentIn: 5.9,
      firstIndentIn: 0, spaceBeforePt: 0, spaceAfterPt: 6, alignment: 'left',
      fontName: 'Courier Prime', fontSizePt: 12, italic: true } },
    nodes: [node('a', 'sceneHeading', 'INT. X - ZI', { sceneNumber: '1' }),
            node('b', 'action', 'Plouă.')],
  };
  const xml = serializeFdx(doc);
  assert.match(xml, /<HeaderAndFooter [^>]*HeaderFirstPage="No"/); // FD shape (P5)
  assert.match(xml, /<ElementSettings Type="Dialogue">/); // FD shape, no wrapper (P5)
  assert.match(xml, /LeftIndent="2.60" RightIndent="5.90"/);
  assert.match(xml, /<PageSize Height="11.69" Width="8.27"\/>/);
  const back = parseFdx(xml);
  assert.equal(back.pageSize, 'a4');
  assert.deepEqual(back.headerFooter, doc.headerFooter);
  assert.deepEqual(back.elementSettings?.dialogue, doc.elementSettings!.dialogue);
  // Defaults filled; A4 keeps Letter text width, right edge stays 7.50 (P5).
  assert.equal(back.elementSettings?.sceneHeading?.rightIndentIn, 7.5);
  assert.equal(back.elementSettings?.sceneHeading?.allCaps, true); // FD Style=AllCaps
  assert.deepEqual(back.nodes.map(n => n.kind), ['sceneHeading', 'action']);
  assert.equal(serializeFdx(back), xml); // stable second round-trip
});

test('fdx: foreign element settings parse; defaults match pagination margins', () => {
  const foreign = `<?xml version="1.0"?><FinalDraft><Content>` +
    `<Paragraph Type="Action"><Text>Hi.</Text></Paragraph></Content>` +
    `<ElementSettings><Element Type="Action">` +
    `<ParagraphSpec Alignment="Left" LeftIndent="1.50" RightIndent="7.50" SpaceBefore="12.00" SpaceAfter="0.00"/>` +
    `<FontSpec Name="Courier Final Draft" Size="12" Style=""/></Element></ElementSettings></FinalDraft>`;
  const doc = parseFdx(foreign);
  assert.equal(doc.elementSettings?.action?.fontName, 'Courier Final Draft');
  assert.equal(doc.elementSettings?.action?.leftIndentIn, 1.5);
  const d = defaultElementSettings('us-letter');
  assert.equal(d.dialogue?.leftIndentIn, 2.5);
  assert.equal(d.dialogue?.rightIndentIn, 6.0);   // 8.5 - 2.5 right margin
  assert.equal(d.parenthetical?.rightIndentIn, 5.5); // FD box 3.00–5.50 (P5)
  assert.equal(d.character?.leftIndentIn, 3.5); // FD cue indent (P5)
});

// --- 5. Pagination: A4 golden, dual dialogue, revision asterisk ---
test('golden A4: 58 lines/page, fixed 60ch measure, fits what Letter splits', () => {
  assert.equal(charsPerLine('action', 'a4'), 60); // FD: width fixed, margin shrinks (P5)
  assert.equal(charsPerLine('dialogue', 'a4'), 35);
  assert.equal(charsPerLine('action', 'us-letter'), 60);
  const nodes = [node('h', 'sceneHeading', 'INT. SALĂ - ZI'),
    node('a', 'action', Array.from({ length: 55 }, (_, i) => `Rând ${i + 1}.`).join('\n'))];
  const a4 = paginate(nodes, { pageSize: 'a4' });
  assert.equal(a4.linesPerPage, 58);
  assert.equal(a4.pages.length, 1);                    // 1 + 1 blank + 55 = 57 ≤ 58
  assert.equal(a4.pages[0].lines.length, 57);
  const letter = paginate(nodes, { pageSize: 'us-letter' });
  assert.equal(letter.pages.length, 2);                // 57 > 54, action splits
  assert.equal(a4.sceneEighths[0].label, '8/8'.replace('8/8', '1')); // full page
});

test('dual dialogue: height = max column, moves whole, pads short column', () => {
  const dual = { id: 'dd', kind: 'dualDialogue', text: '',
    left: { character: 'ANDREI', dialogue: 'Da.' },
    right: { character: 'ȘTEFAN', parenthetical: '(rece)',
      dialogue: 'Nu trebuia să fii aici în seara asta, Andrei.' } } as ScriptNode;
  const filler = node('f', 'action',
    Array.from({ length: 50 }, (_, i) => `Umplutură ${i}.`).join('\n'));
  const nodes = [node('h', 'sceneHeading', 'INT. X - ZI'), filler, dual];
  const { pages } = paginate(nodes);
  assert.equal(pages.length, 2);
  const dualLines = pages[1].lines.filter(l => l.nodeId === 'dd');
  // Right column: cue + parenthetical + 2 dialogue lines = 4; left: 2.
  assert.equal(dualLines.length, 4);
  assert.equal(dualLines[0].text, 'ANDREI');
  assert.equal(dualLines[0].rightText, 'ȘTEFAN');
  assert.equal(dualLines[0].subKind, 'character');
  assert.equal(dualLines[1].rightSubKind, 'parenthetical');
  assert.equal(dualLines[3].text, '');                 // padded short column
  assert.ok(dualLines[3].rightText);
  // Layout indents: left cue 1.5+0.7in, right dialogue 4.6in.
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {}, nodes };
  const draw = buildPdfLayout(doc).pages[1].draw;
  assert.equal(draw.find(d => d.text === 'ANDREI')?.xPt, 2.2 * 72);
  assert.equal(draw.find(d => d.text === 'ȘTEFAN')?.xPt, 5.3 * 72);
});

test('dual dialogue taller than a page splits row-wise, never overflows', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Replica ${i}.`).join('\n');
  const dual = { id: 'dd', kind: 'dualDialogue', text: '',
    left: { character: 'A', dialogue: long },
    right: { character: 'B', dialogue: long } } as ScriptNode;
  const { pages } = paginate([dual]);
  assert.ok(pages.length >= 2);
  for (const p of pages) assert.ok(p.lines.length <= 54);
  // 61 content rows + (MORE) + (CONT'D) header rows for the split.
  const ddLines = pages.flatMap(p => p.lines).filter(l => l.nodeId === 'dd');
  assert.equal(ddLines.length, 63);
  assert.ok(ddLines.some(l => l.kind === 'more'));
  assert.ok(ddLines.some(l => l.kind === 'contdHeader'));
});

test('revision asterisk: right margin, clear of right scene number, same baseline', () => {
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {},
    nodes: [node('h', 'sceneHeading', 'INT. X - ZI', { sceneNumber: '12A' }),
            node('a', 'action', 'Text revizuit.')] };
  const layout = buildPdfLayout(doc,
    { includeSceneNumbers: true, revisedNodeIds: new Set(['h', 'a']) });
  const draw = layout.pages[0].draw;
  const asterisks = draw.filter(d => d.text === '*');
  assert.equal(asterisks.length, 2);
  for (const a of asterisks) assert.equal(a.xPt, 7.75 * 72); // FD Revisions Location (P5)
  const slug = draw.find(d => d.text === 'INT. X - ZI')!;
  const rightNum = draw.filter(d => d.text === '12A')[1];
  assert.equal(asterisks[0].yPt, slug.yPt);
  assert.equal(rightNum.align, 'right');
  assert.ok(rightNum.xPt < asterisks[0].xPt);          // no collision
  assert.equal(slug.revisionAsterisk, true);
});

// --- 6. Fountain edges + unicode beyond Romanian ---
test('fountain: title-page metadata completeness + multi-line contact round-trip', () => {
  const src = 'Title: Łódź, Říjen\nCredit: scris de\nAuthor: Żaneta Řeháková\n' +
    'Source: după o nuvelă\nDraft date: 22 Dec 2026\n' +
    'Contact: Str. Școlii 3\n   Bacău, România\nCopyright: © 2026\n\nINT. X - ZI\n';
  const doc = parseFountain(src);
  assert.equal(doc.titlePage.draftDate, '22 Dec 2026'); // canonical camelCase
  assert.equal(doc.titlePage.contact, 'Str. Școlii 3\nBacău, România');
  assert.equal(doc.titlePage.source, 'după o nuvelă');
  const back = parseFountain(serializeFountain(doc));
  assert.deepEqual(back.titlePage, doc.titlePage);
  // Title page layout draws draft date + both contact lines.
  const draw = buildPdfLayout(doc).pages[0].draw.map(d => d.text);
  assert.ok(draw.includes('22 Dec 2026'));
  assert.ok(draw.includes('Bacău, România'));
});

test('fountain: FADE IN: opening is a transition, not title metadata', () => {
  const doc = parseFountain('FADE IN:\n\nINT. CASĂ - ZI\n\nPlouă.\n');
  assert.deepEqual(doc.titlePage, {});
  assert.equal(doc.nodes[0].kind, 'transition');
});

test('fountain: forced transition/centered edge cases round-trip', () => {
  const doc = parseFountain('> smash cut to:\n\n> **THE END** <\n\n>Neobișnuit<\n');
  assert.deepEqual(doc.nodes.map(n => n.kind), ['transition', 'centered', 'centered']);
  const back = parseFountain(serializeFountain(doc));
  assert.deepEqual(back.nodes.map(n => n.kind), ['transition', 'centered', 'centered']);
  assert.equal(back.nodes[1].text, '**THE END**');
});

test('unicode PL/CZ: cues parse, base-14 glyph names, embedded extraction path', (t) => {
  const doc = parseFountain(
    'INT. KAVÁRNA - DEN\n\nŁUKASZ\nŘekni mi pravdu, Żaneto. Ę, ą, č, ř, ž!\n\nŘEHOŘ\nDobře.\n');
  assert.deepEqual(doc.nodes.map(n => n.kind),
    ['sceneHeading', 'character', 'dialogue', 'character', 'dialogue']);
  const bytes = renderPdf(buildPdfLayout(doc), { compress: false });
  const text = latin1(bytes);
  for (const g of ['/Lslash', '/Rcaron', '/Zdotaccent', '/Eogonek', '/ccaron'])
    assert.match(text, new RegExp(g.replace('/', '\\/')));
  assert.equal(validatePdf(bytes).ok, true);
  if (!existsSync(FONT)) { t.skip('font not present'); return; }
  const { warnings, embeddedFontBytes } = renderPdfWithReport(buildPdfLayout(doc),
    { fonts: { regular: readFileSync(FONT), bold: readFileSync(BOLD) } });
  assert.deepEqual(warnings, []);
  assert.ok(embeddedFontBytes.regular! < 20_000);
});
