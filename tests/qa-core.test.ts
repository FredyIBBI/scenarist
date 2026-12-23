// QA regression tests (agent C): FDX entity robustness + slugline prefixes.
// Run: node --test tests/qa-core.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFdx, unescapeXml } from '../src/fdx.ts';
import { isSceneHeadingText, parseSlugline } from '../src/keymap.ts';
import { importFile, importHtml } from '../src/importers.ts';

const FFD = '�';

test('qa: unescapeXml out-of-range numeric entities -> U+FFFD, never RangeError', () => {
  assert.equal(unescapeXml('&#999999999;'), FFD);
  assert.equal(unescapeXml('&#1114112;'), FFD); // 0x110000, one past max
  assert.equal(unescapeXml('&#x110000;'), FFD);
  assert.equal(unescapeXml('&#xFFFFFFFFFFFFFFFF;'), FFD);
  assert.equal(unescapeXml('&#99999999999999999999999999;'), FFD);
  assert.equal(unescapeXml('&#0;'), FFD);
  assert.equal(unescapeXml('&#xD800;'), FFD); // lone surrogate
  assert.equal(unescapeXml('&#xDFFF;'), FFD);
  assert.equal(unescapeXml('a&#999999999;b'), `a${FFD}b`);
});

test('qa: unescapeXml valid entities still decode, no double-decoding', () => {
  assert.equal(unescapeXml('&lt;tag&gt; &amp; &quot;q&quot; &apos;a&apos;'), `<tag> & "q" 'a'`);
  assert.equal(unescapeXml('&#259;'), 'ă');
  assert.equal(unescapeXml('&#x219;'), 'ș');
  assert.equal(unescapeXml('&#x1F600;'), '\u{1F600}');
  assert.equal(unescapeXml('&#38;#60;'), '&#60;'); // literal, not '<'
  assert.equal(unescapeXml('&amp;#60;'), '&#60;');
  assert.equal(unescapeXml('&unknown;'), '&unknown;'); // passes through
  assert.equal(unescapeXml('plain & simple'), 'plain & simple');
});

test('qa: parseFdx with hostile entities in text and attributes', () => {
  const xml = `<FinalDraft><Content>` +
    `<Paragraph Type="Action"><Text>boom &#999999999; &#x110000; ok</Text></Paragraph>` +
    `<Paragraph Type="Scene Heading" Number="&#999999999;"><Text>INT. CASĂ - ZI</Text></Paragraph>` +
    `</Content></FinalDraft>`;
  const doc = parseFdx(xml);
  assert.equal(doc.nodes.length, 2);
  assert.equal(doc.nodes[0].text, `boom ${FFD} ${FFD} ok`);
  assert.equal(doc.nodes[1].kind, 'sceneHeading');
});

test('qa: parseFdx garbage/empty input -> empty sane doc + warning, no throw', () => {
  for (const junk of ['', '   \n ', 'not xml at all {{{', '\x00\x01\x02binary',
                      '<html><body>hi</body></html>', '&#999999999;']) {
    const doc = parseFdx(junk);
    assert.deepEqual(doc.nodes, [], JSON.stringify(junk));
    assert.deepEqual(doc.titlePage, {});
    assert.equal(doc.pageSize, 'us-letter');
    assert.ok(doc.warnings?.length, `warning for ${JSON.stringify(junk)}`);
  }
  // Non-string input (mislabelled file read) must not throw either.
  const doc = parseFdx(undefined as unknown as string);
  assert.deepEqual(doc.nodes, []);
  assert.ok(doc.warnings?.length);
});

test('qa: parseFdx valid empty FDX has no warning', () => {
  const doc = parseFdx('<FinalDraft><Content></Content></FinalDraft>');
  assert.deepEqual(doc.nodes, []);
  assert.equal(doc.warnings, undefined);
});

test('qa: importers surface FDX garbage as warnings', () => {
  const r = importFile('script.fdx', new TextEncoder().encode('total garbage'));
  assert.deepEqual(r.nodes, []);
  assert.ok(r.warnings.length > 0);
  // HTML import shares unescapeXml: hostile entity must not crash it.
  const h = importHtml('<p class="action">x &#999999999; y</p>');
  assert.equal(h.nodes[0].text, `x ${FFD} y`);
});

test('qa: slugline EST. and dotless INT/EXT are scene headings', () => {
  for (const s of ['EST. ORAȘ - ZI', 'EST ORAȘ - ZI', 'est. oraș - zi',
                   'INT CASĂ - NOAPTE', 'EXT STRADĂ - ZI', 'INT. CASĂ - ZI',
                   'INT/EXT MAȘINĂ - ZI', 'EXT/INT MAȘINĂ - ZI', 'I/E MAȘINĂ - ZI',
                   'EST.', 'INT.']) {
    assert.ok(isSceneHeadingText(s), s);
  }
  for (const s of ['INTERNAL AFFAIRS', 'ESTABLISHED IN 1990', 'EXTRA TIME',
                   'INT', 'O casă liniștită.', '']) {
    assert.ok(!isSceneHeadingText(s), s);
  }
});

test('qa: parseSlugline EST./dotless prefixes', () => {
  assert.deepEqual(parseSlugline('EST. ORAȘ - ZI'),
    { intExt: 'EXT', location: 'ORAȘ', timeOfDay: 'ZI' });
  assert.deepEqual(parseSlugline('INT CASĂ - NOAPTE'),
    { intExt: 'INT', location: 'CASĂ', timeOfDay: 'NOAPTE' });
  assert.deepEqual(parseSlugline('EXT STRADĂ - DAY'),
    { intExt: 'EXT', location: 'STRADĂ', timeOfDay: 'DAY' });
  assert.deepEqual(parseSlugline('INT/EXT MAȘINĂ - ZI'),
    { intExt: 'INT/EXT', location: 'MAȘINĂ', timeOfDay: 'ZI' });
  assert.equal(parseSlugline('EST.'), null); // still typing, no location yet
  assert.equal(parseSlugline('INTERNAL AFFAIRS'), null);
});
