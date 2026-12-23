// P3 workstream C: DOCX + RTF export. Run: node --test tests/p3-docx.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildZip, crc32, parseEmphasis, renderDocx, unzipEntries, validateDocx,
} from '../src/docx.ts';
import { escapeRtf, renderRtf, validateRtf } from '../src/rtf.ts';
import type { ScriptDocument } from '../src/types.ts';

const DOC: ScriptDocument = {
  id: 'test-doc',
  pageSize: 'us-letter',
  titlePage: {
    title: 'Bacău, 2026', credit: 'Written by', author: 'Fredy Ștefan',
    draftDate: '21 Dec 2026', contact: 'fredy@example.com',
    copyright: '© 2026 Fredy',
  },
  nodes: [
    { id: 'n1', kind: 'sceneHeading', text: 'INT. LICEU - CORIDOR - ZI', sceneNumber: '1' },
    { id: 'n2', kind: 'action',
      text: 'O lumină **rece** taie coridorul. [[de rescris]] ANDREI ține un ceas & o cheie <veche>.' },
    { id: 'n3', kind: 'character', text: 'ANDREI', extension: '(V.O.)' },
    { id: 'n4', kind: 'parenthetical', text: '(șoptind)' },
    { id: 'n5', kind: 'dialogue', text: 'Nu trebuia să fii aici, Ștefan. *Niciodată.* _Ascultă-mă._' },
    { id: 'n6', kind: 'dualDialogue', text: '',
      left: { character: 'ANA', dialogue: 'Nu plec din școală.' },
      right: { character: 'BOGDAN', parenthetical: '(râzând)', dialogue: 'Ba pleci, ține minte.' } },
    { id: 'n7', kind: 'note', text: 'verifică ritmul aici' },
    { id: 'n8', kind: 'lyric', text: 'Un cântec vechi, cântat încet' },
    { id: 'n9', kind: 'transition', text: 'CUT TO:' },
    { id: 'n10', kind: 'centered', text: 'THE END' },
  ],
};
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

test('crc32: known vectors', () => {
  assert.equal(crc32('123456789'), 0xcbf43926);
  assert.equal(crc32(''), 0);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('zip: round-trip via unzipEntries, stored + deflated, UTF-8 names', () => {
  const big = 'școală '.repeat(500); // compressible -> deflate path
  const zip = buildZip([
    { name: 'a.txt', data: 'hello' },
    { name: 'dir/școală.txt', data: big },
    { name: 'empty.bin', data: new Uint8Array(0) },
  ]);
  const entries = unzipEntries(zip);
  assert.equal(dec(entries.get('a.txt')!), 'hello');
  assert.equal(dec(entries.get('dir/școală.txt')!), big);
  assert.equal(entries.get('empty.bin')!.length, 0);
  // Deterministic: same input, identical bytes.
  assert.deepEqual(buildZip([{ name: 'a.txt', data: big }]),
                   buildZip([{ name: 'a.txt', data: big }]));
  assert.throws(() => unzipEntries(new Uint8Array([1, 2, 3])), /too small|EOCD/);
});

test('emphasis: bold/italic/underline/nested, literal markers stay literal', () => {
  assert.deepEqual(parseEmphasis('a **b** c'), [
    { text: 'a ', bold: false, italic: false, underline: false },
    { text: 'b', bold: true, italic: false, underline: false },
    { text: ' c', bold: false, italic: false, underline: false },
  ]);
  assert.deepEqual(parseEmphasis('***both***'), [
    { text: 'both', bold: true, italic: true, underline: false }]);
  assert.deepEqual(parseEmphasis('**b *i* b** _u_').map(r => [r.text, r.bold, r.italic, r.underline]), [
    ['b ', true, false, false], ['i', true, true, false],
    [' b', true, false, false], [' ', false, false, false],
    ['u', false, false, true]]);
  // Unclosed, intraword underscore, spaced asterisks, escape: all literal.
  assert.equal(parseEmphasis('a **b').length, 1);
  assert.equal(parseEmphasis('snake_case_name')[0].underline, false);
  assert.equal(parseEmphasis('2 * 3 * 4').length, 1);
  assert.equal(parseEmphasis('\\*not italic\\*')[0].text, '*not italic*');
});

test('docx: validates, required parts, header PAGE field, core props', () => {
  const bytes = renderDocx(DOC, { sceneNumbers: true });
  const v = validateDocx(bytes);
  assert.deepEqual(v.errors, []);
  assert.equal(v.ok, true);
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml',
                      'word/styles.xml', 'word/header1.xml',
                      'word/_rels/document.xml.rels', 'docProps/core.xml'])
    assert.ok(v.entries.includes(part), `missing ${part}`);
  const parts = unzipEntries(bytes);
  assert.match(dec(parts.get('word/header1.xml')!), /PAGE/);
  assert.match(dec(parts.get('docProps/core.xml')!), /<dc:creator>Fredy Ștefan<\/dc:creator>/);
  assert.match(dec(parts.get('docProps/core.xml')!), /<dc:title>Bacău, 2026<\/dc:title>/);
  // Corruption is caught: flip a byte inside document.xml's compressed data.
  const bad = new Uint8Array(bytes); bad[200] ^= 0xff;
  assert.equal(validateDocx(bad).ok, false);
  assert.equal(validateDocx(new Uint8Array([0, 1, 2])).ok, false);
});

test('docx: document.xml content — slugline, scene numbers, dual table, title page', () => {
  const xml = dec(unzipEntries(renderDocx(DOC, { sceneNumbers: true })).get('word/document.xml')!);
  assert.match(xml, /INT\. LICEU - CORIDOR - ZI/);
  assert.match(xml, /1\. {2}/);                    // left scene number
  assert.match(xml, /<w:tab w:val="right" w:pos="8640"\/>/); // right tab stop, 6in text
  assert.match(xml, /BACĂU, 2026/);                // title page, caps
  assert.match(xml, /Fredy Ștefan/);
  assert.match(xml, /fredy@example\.com/);
  assert.match(xml, /<w:br w:type="page"\/>/);     // title page break
  assert.match(xml, /<w:tbl>/);                    // dual dialogue table
  assert.match(xml, /ANA/); assert.match(xml, /BOGDAN/);
  assert.match(xml, /Nu plec din școală\./);
  assert.match(xml, /ANDREI \(V\.O\.\)/);          // extension appended
  assert.match(xml, /<w:titlePg\/>/);
  assert.match(xml, /w:w="12240" w:h="15840"/);    // US Letter
  assert.match(xml, /w:left="2160"/);              // 1.5in section margin
});

test('docx: styles — Courier New 12pt and twip indents from MARGINS', () => {
  const styles = dec(unzipEntries(renderDocx(DOC)).get('word/styles.xml')!);
  assert.match(styles, /Courier New/);
  assert.match(styles, /<w:sz w:val="24"\/>/);     // 12pt in half-points
  const styleBlock = (id: string) =>
    styles.match(new RegExp(`w:styleId="${id}"[\\s\\S]*?</w:style>`))![0];
  assert.match(styleBlock('SpCharacter'), /w:left="2880"/);       // 3.5-1.5=2.0in (FD, P5)
  assert.match(styleBlock('SpParenthetical'), /w:left="2160" w:right="2880"/); // FD 3.0/3.0
  assert.match(styleBlock('SpDialogue'), /w:left="1440" w:right="2160"/);
  assert.match(styleBlock('SpAction'), /w:left="0" w:right="0"/);
  assert.match(styleBlock('SpSceneHeading'), /w:before="480"/);   // 2 blank lines
  assert.match(styleBlock('SpSceneHeading'), /<w:b\/>/);
  assert.match(styleBlock('SpDialogue'), /w:before="0"/);
  assert.match(styleBlock('SpTransition'), /<w:jc w:val="right"\/>/);
  assert.match(styleBlock('SpCentered'), /<w:jc w:val="center"\/>/);
  assert.match(styleBlock('SpLyric'), /<w:i\/>/);
});

test('docx: emphasis runs, XML escaping, diacritics, notes excluded by default', () => {
  const xml = dec(unzipEntries(renderDocx(DOC)).get('word/document.xml')!);
  assert.match(xml, /<w:b\/><w:bCs\/><w:sz|<w:b\/>[\s\S]{0,120}rece/); // bold run
  assert.match(xml, /rece/);
  assert.ok(!xml.includes('**rece**'), 'markup must not leak');
  assert.match(xml, /&amp; o cheie &lt;veche&gt;/);  // & < > escaped
  assert.ok(!xml.includes('<veche>'));
  assert.match(xml, /Ștefan/);                        // diacritics as UTF-8
  assert.match(xml, /șoptind/);
  assert.ok(!xml.includes('de rescris'), 'inline [[note]] excluded');
  assert.ok(!xml.includes('verifică ritmul'), 'note node excluded');
  const withNotes = dec(unzipEntries(
    renderDocx(DOC, { includeNotes: true })).get('word/document.xml')!);
  assert.match(withNotes, /\[Note: de rescris\]/);
  assert.match(withNotes, /verifică ritmul/);
});

test('docx: deterministic bytes, A4 page size, no title page option', () => {
  assert.deepEqual(renderDocx(DOC), renderDocx(DOC));
  const a4 = dec(unzipEntries(renderDocx({ ...DOC, pageSize: 'a4' }))
    .get('word/document.xml')!);
  assert.match(a4, /w:w="11909" w:h="16834"/);       // 8.27 x 11.69in
  const noTitle = dec(unzipEntries(renderDocx(DOC, { includeTitlePage: false }))
    .get('word/document.xml')!);
  assert.ok(!noTitle.includes('BACĂU'));
  assert.match(noTitle, /INT\. LICEU/);
});

test('rtf: escapeRtf exact strings — Romanian, braces, backslash, astral', () => {
  assert.equal(escapeRtf('ș'), '\\u537?');
  assert.equal(escapeRtf('ț'), '\\u539?');
  assert.equal(escapeRtf('î'), '\\u238?');
  assert.equal(escapeRtf('ă'), '\\u259?');
  assert.equal(escapeRtf('â'), '\\u226?');
  assert.equal(escapeRtf('ȘȚ'), '\\u536?\\u538?');
  assert.equal(escapeRtf('a{b}c\\d'), 'a\\{b\\}c\\\\d');
  assert.equal(escapeRtf('plain ASCII 123'), 'plain ASCII 123');
  // Astral: U+1F600 = surrogates D83D DE00 -> signed 16-bit each.
  assert.equal(escapeRtf('\u{1F600}'), '\\u-10179?\\u-8704?');
  assert.ok(/^[\x00-\x7f]*$/.test(escapeRtf('Școală ține înauntru ăâîșț')));
});

test('rtf: structure — header, font, margins, indents, title page, page number', () => {
  const rtf = renderRtf(DOC, { sceneNumbers: true });
  assert.deepEqual(validateRtf(rtf), { ok: true, errors: [] });
  assert.ok(rtf.startsWith('{\\rtf1\\ansi\\ansicpg1252'));
  assert.match(rtf, /Courier New/);
  assert.match(rtf, /\\paperw12240\\paperh15840/);
  assert.match(rtf, /\\margl2160\\margr1440\\margt1440\\margb1440/);
  assert.match(rtf, /\\li2880/);          // character (FD 3.5in)
  assert.match(rtf, /\\li2160\\ri2880/);  // parenthetical (FD 3.0/3.0)
  assert.match(rtf, /\\li1440\\ri2160/);  // dialogue
  assert.match(rtf, /\\sb480/);           // scene heading space before
  assert.match(rtf, /\\chpgn/);           // header page number
  assert.match(rtf, /\\titlepg/);
  assert.match(rtf, /\\page/);            // title page break
  assert.match(rtf, /BAC\\u258\?U, 2026/); // title, Ă escaped
  assert.match(rtf, /\\tqr\\tx8640/);     // scene number right tab
  assert.ok(/^[\x00-\x7f]*$/.test(rtf), 'RTF must be pure ASCII');
});

test('rtf: emphasis, dual table, notes excluded, diacritics escaped', () => {
  const rtf = renderRtf(DOC);
  assert.match(rtf, /\{\\b rece\}/);
  assert.match(rtf, /\{\\i Niciodat\\u259\?\.\}/);
  assert.match(rtf, /\{\\ul Ascult\\u259\?-m\\u259\?\.\}/);
  assert.ok(!rtf.includes('**rece**'));
  assert.match(rtf, /\\trowd/);           // dual dialogue table
  assert.match(rtf, /ANA/); assert.match(rtf, /BOGDAN/);
  assert.match(rtf, /\\cell/); assert.match(rtf, /\\row/);
  assert.ok(!rtf.includes('de rescris'), 'inline [[note]] excluded');
  assert.match(rtf, /\\u537\?optind/);    // (șoptind)
  const withNotes = renderRtf(DOC, { includeNotes: true });
  assert.match(withNotes, /\[Note: de rescris\]/);
  assert.equal(validateRtf(withNotes).ok, true);
  assert.equal(validateRtf('{\\rtf1 unbalanced').ok, false);
  assert.equal(validateRtf('{\\rtf1 ș}').ok, false); // non-ASCII rejected
});
