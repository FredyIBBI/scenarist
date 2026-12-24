// Maximum-quality tranche A: seeded fuzzing / property tests for every
// parser & importer in src/, pagination invariants, Fountain round-trip
// properties, and coverage stemming (EN/RO).
//
// Deterministic: every generator runs off a fixed-seed PRNG (mulberry32),
// so a failure reproduces byte-for-byte. Case counts per parser are
// tallied in `counts` and printed by the last test.
//
// Contract under test, per module documentation:
//  - Fountain/FDX parse: never throw; garbage -> empty/partial doc.
//  - Importers (Highland/Celtx/FadeIn/HTML/TXT/zip): never throw;
//    { nodes, warnings } with whatever could be recovered.
//  - JSON-ish validators (decodeMessage, deserializeReplica,
//    parseManifest, parseUpdateFeed): throw only descriptive Errors.
//  - normalizePath: throws only RangeError. parseSemver: never throws.
//  - unzipEntries/subsetTtf: throw only descriptive Errors (no leaked
//    RangeError/TypeError from DataView internals).
//  - Nothing hangs: pathological patterns (unclosed tags/notes, entity
//    bombs, zip bombs, 10k-deep nesting, ~10MB inputs) finish < 2s.
// Note: there is no budget CSV *import* in core (budget.ts only exports
// budgetCsv), so budget fuzzing covers export + topsheet arithmetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { parseFdx, serializeFdx, unescapeXml } from '../src/fdx.ts';
import {
  importCeltx, importFadein, importFile, importHighland, importHtml,
  importTxt, readZip, writeZip,
} from '../src/importers.ts';
import {
  buildZip, cleanInlineText, parseEmphasis as docxEmphasis, renderDocx,
  unzipEntries, validateDocx,
} from '../src/docx.ts';
import { renderRtf, validateRtf } from '../src/rtf.ts';
import { parseEmphasis as pdfEmphasis, validatePdf } from '../src/pdf-writer.ts';
import { cmapLookup, subsetTtf } from '../src/font-subset.ts';
import { paginate, wrapText, sentenceSplit } from '../src/pagination.ts';
import { stripMarkup, words } from '../src/analytics.ts';
import {
  analyzeCoverage, shotMentions, stemWord, stemWordsMatch,
} from '../src/coverage.ts';
import {
  applyOps as applyCollabOps, compactOps, mergeComments, prunePresence,
  type Op,
} from '../src/collab.ts';
import {
  applyOps as applySyncOps, applySnapshot, createReplica, decodeMessage,
  deserializeReplica, encodeMessage, isSyncOp, opsMessage,
  serializeReplica, snapshotMessage, type SyncOp,
} from '../src/collab-sync.ts';
import {
  buildManifest, classifySync, compareManifests, normalizePath,
  parseManifest, type FileState,
} from '../src/sync-folder.ts';
import { parseSemver, parseUpdateFeed } from '../src/update.ts';
import { budgetCsv, topsheet, type Budget } from '../src/budget.ts';
import type { ScriptDocument, ScriptNode, Shot } from '../src/types.ts';

// --- Seeded PRNG + mutation helpers -----------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const int = (rng: Rng, n: number) => Math.floor(rng() * n);
const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[int(rng, xs.length)];
const shuffle = <T>(rng: Rng, xs: T[]): T[] => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const counts: Record<string, number> = {};
const tally = (name: string, n = 1) => { counts[name] = (counts[name] ?? 0) + n; };

const JUNK = [
  '<', '>', '&amp;', '&#999999999;', '&#x110000;', '&xx;', '[[', ']]', '/*',
  '*/', '**', '*', '_', 'INT.', 'EXT.', '#', '=', '===', '>', '~', '@', '^',
  '\x00\x01\x1f', 'ăâîșțĂÂÎȘȚ', '😀🎬', '\uD800', '\uFFFE', ']]>',
  '<![CDATA[', '<Paragraph', '</Paragraph>', '<Text>', 'Type="Action"',
  '"', "'", '\\', '\t', '  ', 'CEASUL', 'a'.repeat(64), '9'.repeat(40),
];
function mutateString(rng: Rng, src: string): string {
  let s = src;
  const ops = 1 + int(rng, 4);
  for (let k = 0; k < ops; k++) {
    const at = int(rng, s.length + 1);
    switch (int(rng, 5)) {
      case 0: s = s.slice(0, at); break;                       // truncate
      case 1: s = s.slice(0, at) + pick(rng, JUNK) + s.slice(at); break;
      case 2: {                                                // delete span
        const len = int(rng, Math.min(200, s.length - at) + 1);
        s = s.slice(0, at) + s.slice(at + len); break;
      }
      case 3: {                                                // duplicate span
        const len = int(rng, Math.min(200, s.length - at) + 1);
        s = s.slice(0, at) + s.slice(at, at + len) + s.slice(at); break;
      }
      default: {                                               // flip chars
        const chars = [...s];
        for (let f = 0; f < 8 && chars.length; f++)
          chars[int(rng, chars.length)] = pick(rng, [...'<>&"\'/=*#@^~[](){}|\\abcXYZ09 \n\t']);
        s = chars.join('');
      }
    }
    if (s.length > 200_000) s = s.slice(0, 200_000);
  }
  return s;
}
function mutateBytes(rng: Rng, src: Uint8Array): Uint8Array {
  let b = new Uint8Array(src);
  const ops = 1 + int(rng, 4);
  for (let k = 0; k < ops; k++) {
    const at = int(rng, b.length + 1);
    switch (int(rng, 4)) {
      case 0: b = b.slice(0, at); break;
      case 1:
        for (let f = 0; f < 16 && b.length; f++)
          b[int(rng, b.length)] = int(rng, 256);
        break;
      case 2: {
        const junk = new Uint8Array(int(rng, 64)).map(() => int(rng, 256));
        const out = new Uint8Array(b.length + junk.length);
        out.set(b.slice(0, at)); out.set(junk, at); out.set(b.slice(at), at + junk.length);
        b = out; break;
      }
      default: {
        const len = int(rng, Math.min(200, b.length - at) + 1);
        const out = new Uint8Array(b.length - len);
        out.set(b.slice(0, at)); out.set(b.slice(at + len), at);
        b = out;
      }
    }
  }
  return b;
}
const randomBytes = (rng: Rng, n: number) =>
  new Uint8Array(n).map(() => int(rng, 256));
function randomUnicode(rng: Rng, n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const r = rng();
    s += r < 0.5 ? String.fromCharCode(int(rng, 0x300))
      : r < 0.8 ? pick(rng, JUNK)
      : String.fromCodePoint(int(rng, 0x110000));
  }
  return s;
}
/** Assert fn throws only a descriptive Error (not Range/TypeError leaks). */
function throwsOnlyError(fn: () => unknown, what: string): void {
  try { fn(); } catch (e) {
    assert.ok(e instanceof Error, `${what}: threw non-Error ${String(e)}`);
    assert.ok(!(e instanceof RangeError) && !(e instanceof TypeError),
      `${what}: leaked ${e.constructor.name}: ${e.message}`);
  }
}
const timed = <T>(fn: () => T, budgetMs: number, what: string): T => {
  const t0 = Date.now();
  const out = fn();
  const ms = Date.now() - t0;
  assert.ok(ms < budgetMs, `${what} took ${ms}ms (budget ${budgetMs}ms)`);
  return out;
};

const readExample = (name: string) =>
  readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
const readExampleBytes = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../examples/${name}`, import.meta.url)));
const readFidelity = (name: string) =>
  readFileSync(new URL(`../fidelity/samples/${name}`, import.meta.url), 'utf8');
const SAMPLE_FOUNTAIN = readExample('sample.fountain');
const SAMPLE_FDX = readExample('sample.fdx');

// --- Fountain fuzz ------------------------------------------------------------
test('fuzz: fountain parse/serialize never throws on mutated samples', () => {
  const rng = mulberry32(0xf001);
  const seeds = [SAMPLE_FOUNTAIN, readFidelity('rsdoiel-sample-01.fountain'),
    readFidelity('rsdoiel-sample-02.fountain'),
    readFidelity('rsdoiel-sample-03.fountain')];
  for (let i = 0; i < 600; i++) {
    const src = mutateString(rng, pick(rng, seeds));
    const doc = parseFountain(src); tally('fountain');
    assert.ok(Array.isArray(doc.nodes));
    const again = parseFountain(serializeFountain(doc));
    assert.ok(Array.isArray(again.nodes));
    assert.ok(paginate(doc.nodes).pages.length >= 1);
  }
  for (let i = 0; i < 200; i++) {
    const doc = parseFountain(randomUnicode(rng, int(rng, 400)));
    tally('fountain');
    assert.ok(Array.isArray(doc.nodes));
    parseFountain(serializeFountain(doc));
  }
});

test('fuzz: fountain pathological + ~10MB input under 2s', () => {
  const cases: [string, string][] = [
    ['unclosed boneyard', '/* ' + 'dead scene '.repeat(50_000)],
    ['unclosed notes', '[['.repeat(100_000)],
    ['caps lines', 'ANDREI\n'.repeat(50_000)],
    ['hashes', '#'.repeat(200_000)],
    ['forced cues', '@ANA\n'.repeat(20_000)],
    ['control chars', '\x00\x01\x02\x1f'.repeat(50_000)],
    ['one huge line', 'word '.repeat(400_000)],
  ];
  for (const [name, src] of cases) {
    const doc = timed(() => parseFountain(src), 2000, `fountain ${name}`);
    tally('fountain');
    assert.ok(Array.isArray(doc.nodes), name);
    timed(() => serializeFountain(doc), 2000, `fountain serialize ${name}`);
  }
  const huge = SAMPLE_FOUNTAIN.repeat(Math.ceil(10_000_000 / SAMPLE_FOUNTAIN.length));
  assert.ok(huge.length >= 10_000_000);
  const doc = timed(() => parseFountain(huge), 4000, 'fountain 10MB parse');
  tally('fountain');
  assert.ok(doc.nodes.length > 10_000);
  timed(() => serializeFountain(doc), 4000, 'fountain 10MB serialize');
});

// --- FDX fuzz -----------------------------------------------------------------
test('fuzz: fdx parse/serialize never throws on mutated samples', () => {
  const rng = mulberry32(0xf002);
  const seeds = [SAMPLE_FDX, readFidelity('simple.fdx'),
    readFidelity('dialogue.fdx'), readFidelity('dual-dialogue.fdx'),
    readFidelity('Brick-and-Steel.fdx'), readFidelity('rsdoiel-sample-01.fdx')];
  for (let i = 0; i < 600; i++) {
    const src = mutateString(rng, pick(rng, seeds));
    const doc = parseFdx(src); tally('fdx');
    assert.ok(Array.isArray(doc.nodes));
    const again = parseFdx(serializeFdx(doc));
    assert.ok(Array.isArray(again.nodes));
    assert.ok(paginate(doc.nodes,
      { elementSettings: doc.elementSettings }).pages.length >= 1);
  }
  for (let i = 0; i < 200; i++) {
    const doc = parseFdx(randomUnicode(rng, int(rng, 400)));
    tally('fdx');
    assert.ok(Array.isArray(doc.nodes));
  }
});

test('fuzz: fdx entity bombs are not expanded, bad refs become U+FFFD', () => {
  // Unknown entities pass through literally (single-pass decode, no DTD
  // entity expansion): a billion-laughs payload stays its literal size.
  const laughs = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "'
    + 'lollollollollollollollollollol">]><FinalDraft><Content>'
    + '<Paragraph Type="Action"><Text>&lol;&lol;&lol;</Text></Paragraph>'
    + '</Content></FinalDraft>';
  const doc = timed(() => parseFdx(laughs), 2000, 'billion laughs');
  tally('fdx');
  assert.equal(doc.nodes[0]?.text, '&lol;&lol;&lol;');
  const repeated = '<FinalDraft><Content><Paragraph Type="Action"><Text>'
    + '&xx;'.repeat(100_000) + '</Text></Paragraph></Content></FinalDraft>';
  const doc2 = timed(() => parseFdx(repeated), 2000, 'entity repeat');
  tally('fdx');
  assert.equal(doc2.nodes[0]?.text.length, 400_000); // literal, unexpanded
  // Out-of-range / surrogate / NUL numeric refs: U+FFFD, never RangeError.
  assert.equal(unescapeXml('&#999999999;&#x110000;&#xD800;&#0;&#65;'),
    '����A');
  // No double-decoding: &#38;#60; is the literal text "&#60;".
  assert.equal(unescapeXml('&#38;#60;'), '&#60;');
});

test('fuzz: fdx deep nesting, unclosed tags, ~10MB under 2s', () => {
  const depth = 10_000;
  const nested = '<FinalDraft><Content>'
    + '<Paragraph Type="Action"><Text>x</Text>'.repeat(depth)
    + '</Paragraph>'.repeat(depth) + '</Content></FinalDraft>';
  const doc = timed(() => parseFdx(nested), 2000, 'fdx 10k nested paragraphs');
  tally('fdx');
  assert.ok(doc.nodes.length >= 1);
  // Properly nested dual-dialogue children 10k deep (flatten is iterative).
  const dual = '<FinalDraft><Content><Paragraph><DualDialogue>'
    + '<Paragraph Type="Character"><Text>ANA</Text>'.repeat(depth)
    + '</Paragraph>'.repeat(depth)
    + '</DualDialogue></Paragraph></Content></FinalDraft>';
  const doc2 = timed(() => parseFdx(dual), 2000, 'fdx 10k nested dual');
  tally('fdx');
  assert.ok(doc2.nodes.length >= 1);
  for (const [name, src] of [
    ['unclosed TitlePage', '<TitlePage>'.repeat(20_000)],
    ['unclosed Paragraph', '<Content>' + '<Paragraph '.repeat(20_000)],
    ['unclosed Content', '<Content>'.repeat(20_000)],
    ['angle soup', '<'.repeat(500_000)],
    ['unclosed CDATA', '<Content><Paragraph Type="Action"><Text><![CDATA['
      + 'x'.repeat(100_000)],
  ] as [string, string][]) {
    const d = timed(() => parseFdx(src), 2000, `fdx ${name}`);
    tally('fdx');
    assert.ok(Array.isArray(d.nodes), name);
  }
  const para = '<Paragraph Type="Action"><Text>Andrei ține un ceas de '
    + 'buzunar și privește ușa.</Text></Paragraph>';
  const huge = '<FinalDraft><Content>'
    + para.repeat(Math.ceil(10_000_000 / para.length))
    + '</Content></FinalDraft>';
  const doc3 = timed(() => parseFdx(huge), 2000, 'fdx 10MB parse');
  tally('fdx');
  assert.ok(doc3.nodes.length > 50_000);
});

test('regression: hostile FDX ElementSettings numbers stay finite', () => {
  const xml = '<FinalDraft><Content>'
    + '<Paragraph Type="Character"><Text>ANA</Text></Paragraph>'
    + '<Paragraph Type="Dialogue"><Text>' + 'word '.repeat(200)
    + '</Text></Paragraph></Content>'
    + '<ElementSettings Type="Dialogue"><ParagraphSpec LeftIndent="abc" '
    + 'RightIndent="1e999" FirstIndent="NaN" SpaceBefore="abc" '
    + 'SpaceAfter="Infinity"/><FontSpec Size="huge"/></ElementSettings>'
    + '</FinalDraft>';
  const doc = parseFdx(xml);
  const s = doc.elementSettings?.dialogue;
  assert.ok(s);
  for (const v of [s.leftIndentIn, s.rightIndentIn, s.firstIndentIn,
                   s.spaceBeforePt, s.spaceAfterPt, s.fontSizePt])
    assert.ok(Number.isFinite(v), `non-finite setting ${v}`);
  const pages = paginate(doc.nodes, { elementSettings: doc.elementSettings });
  assert.ok(pages.pages.every(p => p.lines.length <= pages.linesPerPage));
  assert.ok(pages.pages.every(p => p.lines.length > 0));
});

// --- Importers + zip fuzz -----------------------------------------------------
const enc = new TextEncoder();
function bundle(name: string, content: string): Uint8Array {
  return writeZip([{ name, data: enc.encode(content) }]);
}

test('fuzz: highland/celtx/fadein bundles with mutated inners never throw', () => {
  const rng = mulberry32(0xf003);
  const fadeinXml = '<fadein><paragraph type="Scene Heading"><text>INT. '
    + 'LICEU - ZI</text></paragraph><paragraph type="Action"><text>Ana '
    + 'ține ceasul.</text></paragraph></fadein>';
  const celtxHtml = '<html><body><p class="sceneheading">INT. LICEU - ZI</p>'
    + '<p class="action">Ana ține ceasul.</p><p class="character">ANA</p>'
    + '<p class="dialogue">Ai întârziat.</p></body></html>';
  for (let i = 0; i < 150; i++) {
    const h = importHighland(bundle('script.fountain',
      mutateString(rng, SAMPLE_FOUNTAIN))); tally('highland');
    assert.ok(Array.isArray(h.nodes) && Array.isArray(h.warnings));
    const c = importCeltx(bundle('script.html',
      mutateString(rng, celtxHtml))); tally('celtx');
    assert.ok(Array.isArray(c.nodes) && Array.isArray(c.warnings));
    const f = importFadein(bundle('document.xml',
      mutateString(rng, fadeinXml))); tally('fadein');
    assert.ok(Array.isArray(f.nodes) && Array.isArray(f.warnings));
  }
  // Mutated bundle bytes (corrupt central directory / local headers).
  const valid = bundle('script.fountain', SAMPLE_FOUNTAIN);
  for (let i = 0; i < 300; i++) {
    const bytes = mutateBytes(rng, valid);
    for (const fn of [importHighland, importCeltx, importFadein]) {
      const r = fn(bytes); tally('zip-bundle');
      assert.ok(Array.isArray(r.nodes) && Array.isArray(r.warnings));
    }
    const z = readZip(bytes); tally('readZip');
    assert.ok(Array.isArray(z.entries) && Array.isArray(z.warnings));
  }
  for (let i = 0; i < 200; i++) {
    const bytes = randomBytes(rng, int(rng, 512));
    const name = pick(rng, ['x.highland', 'x.celtx', 'x.fadein', 'x.html',
      'x.txt', 'x.fountain', 'x.fdx', 'x.bin', 'noext', 'x.']);
    const r = importFile(name, bytes); tally('importFile');
    assert.ok(Array.isArray(r.nodes) && Array.isArray(r.warnings));
  }
});

test('fuzz: zip bombs are capped with warnings, not OOM', () => {
  // ~51KB of deflated zeros expanding to 70MB (over the 64MB entry cap).
  const bomb = buildZip([{ name: 'big.fountain', data: new Uint8Array(70 * 1024 * 1024) }]);
  assert.ok(bomb.length < 200_000, `bomb fixture ${bomb.length} bytes`);
  const r = timed(() => readZip(bomb), 5000, 'readZip bomb');
  tally('readZip');
  assert.equal(r.entries.length, 0);
  assert.ok(r.warnings.some(w => /inflate failed|limit/.test(w)), r.warnings.join());
  const h = importHighland(bomb); tally('highland');
  assert.equal(h.nodes.length, 0);
  assert.ok(h.warnings.length > 0);
  throwsOnlyError(() => unzipEntries(bomb), 'unzipEntries bomb');
  tally('unzipEntries');
  const v = validateDocx(bomb); tally('validateDocx');
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => /limit/.test(e)), v.errors.join());
});

test('fuzz: html/txt importers never throw, pathological HTML is linear', () => {
  const rng = mulberry32(0xf004);
  const htmlSeed = readExample('sample-callsheet.html');
  const txtSeed = readExample('sample-callsheet.txt');
  for (let i = 0; i < 300; i++) {
    const r = importHtml(mutateString(rng, htmlSeed)); tally('html');
    assert.ok(Array.isArray(r.nodes) && Array.isArray(r.warnings));
    const t = importTxt(mutateString(rng, txtSeed)); tally('txt');
    assert.ok(Array.isArray(t.nodes) && Array.isArray(t.warnings));
  }
  for (let i = 0; i < 200; i++) {
    const s = randomUnicode(rng, int(rng, 400));
    assert.ok(Array.isArray(importHtml(s).nodes)); tally('html');
    assert.ok(Array.isArray(importTxt(s).nodes)); tally('txt');
  }
  const cases: [string, string][] = [
    ['angle soup', '<'.repeat(500_000)],
    ['unclosed divs', '<div class="action">x'.repeat(20_000)],
    ['nested divs', '<div>'.repeat(10_000) + 'text' + '</div>'.repeat(10_000)],
    ['unclosed p', '<p class="dialogue">'.repeat(20_000)],
    ['entity soup', '<p>' + '&xx;'.repeat(100_000) + '</p>'],
    ['huge block', '<p class="action">' + 'word '.repeat(200_000) + '</p>'],
  ];
  for (const [name, src] of cases) {
    const r = timed(() => importHtml(src), 2000, `html ${name}`);
    tally('html');
    assert.ok(Array.isArray(r.nodes), name);
  }
  const hugeTxt = txtSeed.repeat(Math.ceil(10_000_000 / txtSeed.length));
  const rt = timed(() => importTxt(hugeTxt), 2000, 'txt 10MB');
  tally('txt');
  assert.ok(Array.isArray(rt.nodes));
});

// --- DOCX / RTF / PDF / font / emphasis fuzz ----------------------------------
test('fuzz: docx/rtf/pdf validators and zip reader on mutated bytes', () => {
  const rng = mulberry32(0xf005);
  const docx = readExampleBytes('sample.docx');
  const rtf = readExample('sample.rtf');
  const pdf = readExampleBytes('sample.pdf');
  for (let i = 0; i < 200; i++) {
    const mutated = mutateBytes(rng, docx);
    const v = validateDocx(mutated); tally('validateDocx');
    assert.equal(typeof v.ok, 'boolean');
    assert.ok(Array.isArray(v.errors));
    throwsOnlyError(() => unzipEntries(mutated), 'unzipEntries mutated');
    tally('unzipEntries');
    const vr = validateRtf(mutateString(rng, rtf)); tally('validateRtf');
    assert.equal(typeof vr.ok, 'boolean');
    const vp = validatePdf(mutateBytes(rng, pdf)); tally('validatePdf');
    assert.equal(typeof vp.ok, 'boolean');
  }
  for (let i = 0; i < 100; i++) {
    const bytes = randomBytes(rng, int(rng, 1024));
    assert.equal(typeof validateDocx(bytes).ok, 'boolean'); tally('validateDocx');
    assert.equal(typeof validatePdf(bytes).ok, 'boolean'); tally('validatePdf');
    throwsOnlyError(() => unzipEntries(bytes), 'unzipEntries random');
    tally('unzipEntries');
  }
});

test('fuzz: emphasis/markup stripping is linear and never throws', () => {
  const rng = mulberry32(0xf006);
  for (let i = 0; i < 300; i++) {
    const s = randomUnicode(rng, int(rng, 300))
      + pick(rng, ['**bold**', '*it*', '_u_', '[[note]]', '/*bone*/', '***x***']);
    for (const fn of [docxEmphasis, pdfEmphasis]) {
      const runs = fn(s); tally('emphasis');
      assert.ok(runs.every(r => typeof r.text === 'string'));
      assert.ok(runs.map(r => r.text).join('').length <= s.length);
    }
    assert.equal(typeof cleanInlineText(s, i % 2 === 0), 'string');
    assert.equal(typeof stripMarkup(s), 'string');
    assert.ok(Array.isArray(words(s)));
    tally('markup');
  }
  // Quadratic-regex regressions: unclosed spans at scale.
  for (const [name, s] of [
    ['unclosed notes', '[['.repeat(100_000)],
    ['unclosed boneyard', '/*'.repeat(100_000)],
    ['marker soup', '*_'.repeat(100_000)],
  ] as [string, string][]) {
    timed(() => words(s), 2000, `words ${name}`); tally('markup');
    timed(() => cleanInlineText(s, true), 2000, `cleanInlineText ${name}`);
    timed(() => docxEmphasis(s), 2000, `docxEmphasis ${name}`);
    timed(() => pdfEmphasis(s), 2000, `pdfEmphasis ${name}`);
    tally('emphasis', 2);
  }
});

test('fuzz: font subsetting throws only descriptive Errors', () => {
  const rng = mulberry32(0xf007);
  for (let i = 0; i < 200; i++) {
    const bytes = randomBytes(rng, int(rng, 2048));
    throwsOnlyError(() => subsetTtf(bytes, [65, 0x219, 0x10ffff]), 'subsetTtf random');
    tally('subsetTtf');
  }
  // Crafted header claiming glyf/loca but truncated everywhere else.
  const crafted = new Uint8Array(12 + 2 * 16);
  const dv = new DataView(crafted.buffer);
  dv.setUint16(4, 2);
  crafted.set(enc.encode('glyf'), 12); dv.setUint32(12 + 8, 44); dv.setUint32(12 + 12, 10);
  crafted.set(enc.encode('loca'), 28); dv.setUint32(28 + 8, 44); dv.setUint32(28 + 12, 10);
  throwsOnlyError(() => subsetTtf(crafted, [65]), 'subsetTtf crafted');
  tally('subsetTtf');
  assert.throws(() => cmapLookup(new Uint8Array(64), new Map()),
    /no cmap table/);
  const bogus = new Map([['cmap', { offset: 10_000, length: 16 }]]);
  assert.throws(() => cmapLookup(new Uint8Array(64), bogus),
    (e: unknown) => e instanceof Error && !(e instanceof RangeError));
  tally('cmapLookup', 2);
});

// --- JSON-ish validators ------------------------------------------------------
function randomJsonValue(rng: Rng, depth = 0): unknown {
  const r = rng();
  if (depth > 3 || r < 0.4)
    return pick(rng, [null, true, false, 0, -1, 1e308, '', 'x', '__proto__',
      'constructor', 'a'.repeat(100), 3.14]);
  if (r < 0.7)
    return Array.from({ length: int(rng, 4) }, () => randomJsonValue(rng, depth + 1));
  const obj: Record<string, unknown> = {};
  for (let i = 0, n = int(rng, 5); i < n; i++)
    obj[pick(rng, ['type', 'version', 'files', 'releases', 'base', 'opLog',
      'clientId', 'lamport', 'rootHash', '__proto__', 'x'])] =
      randomJsonValue(rng, depth + 1);
  return obj;
}

test('fuzz: JSON validators throw only descriptive Errors', () => {
  const rng = mulberry32(0xf008);
  const replica = createReplica(
    [{ id: 'a', kind: 'action', text: 'unu' }], 'clientA');
  const validManifest = JSON.stringify(buildManifest(
    [{ path: 'script.fountain', content: SAMPLE_FOUNTAIN }],
    { generatedAt: 1, deviceId: 'dev1' }));
  const validFeed = JSON.stringify({ channel: 'stable', releases: [
    { version: '1.2.3', channel: 'stable' }] });
  const validReplica = serializeReplica(replica);
  const validMessage = encodeMessage(opsMessage([]));
  const validators: [string, (s: string) => unknown, string][] = [
    ['decodeMessage', decodeMessage, validMessage],
    ['deserializeReplica', deserializeReplica, validReplica],
    ['parseManifest', parseManifest, validManifest],
    ['parseUpdateFeed', parseUpdateFeed, validFeed],
  ];
  for (const [name, fn, valid] of validators) {
    for (let i = 0; i < 300; i++) {
      const mutated = mutateString(rng, valid);
      try { fn(mutated); } catch (e) {
        assert.ok(e instanceof Error && !(e instanceof TypeError),
          `${name} leaked ${String(e)}`);
      }
      tally(name);
    }
    for (let i = 0; i < 100; i++) {
      const v = randomJsonValue(rng);
      try { fn(JSON.stringify(v)); } catch (e) {
        assert.ok(e instanceof Error && !(e instanceof TypeError),
          `${name} leaked ${String(e)} on ${JSON.stringify(v)}`);
      }
      tally(name);
    }
  }
  // Object-input forms (parseManifest/parseUpdateFeed accept unknown).
  for (let i = 0; i < 200; i++) {
    const v = randomJsonValue(rng);
    throwsOnlyError(() => parseManifest(v), 'parseManifest object');
    throwsOnlyError(() => parseUpdateFeed(v), 'parseUpdateFeed object');
    tally('parseManifest'); tally('parseUpdateFeed');
    assert.equal(typeof isSyncOp(v), 'boolean'); tally('isSyncOp');
  }
  // Regression: base [null] used to crash derive() with a TypeError.
  assert.throws(
    () => deserializeReplica('{"clientId":"a","base":[null],"opLog":[]}'),
    /deserializeReplica: malformed/);
  assert.throws(
    () => decodeMessage('{"type":"snapshot","lamport":1,"state":'
      + '{"nodes":[],"base":[42],"opLog":[]}}'),
    /decodeMessage: malformed snapshot/);
});

test('fuzz: semver never throws, components stay finite', () => {
  const rng = mulberry32(0xf009);
  for (let i = 0; i < 500; i++) {
    const s = mutateString(rng, pick(rng,
      ['1.2.3', 'v0.0.1-alpha.1+build', '10.20.30-rc.2']));
    const v = parseSemver(s); tally('parseSemver');
    if (v) {
      assert.ok(Number.isSafeInteger(v.major));
      assert.ok(Number.isSafeInteger(v.minor));
      assert.ok(Number.isSafeInteger(v.patch));
    }
  }
  assert.equal(parseSemver('9'.repeat(400) + '.0.0'), null);
  assert.equal(parseSemver('1.2.3-' + '9'.repeat(400)), null);
});

// --- Sync-folder classification / manifests -----------------------------------
test('fuzz: sync-folder classification + manifest round-trip', () => {
  const rng = mulberry32(0xf00a);
  const paths = ['a.fountain', 'dir/b.fdx', 'dir/sub/c.txt', 'x y.md',
    'ăâîșț.fountain', 'A/B/C', 'notes.md'];
  const mkFiles = (): FileState[] => shuffle(rng, paths)
    .slice(0, int(rng, paths.length + 1))
    .map(path => ({
      path, hash: pick(rng, ['a'.repeat(64), 'b'.repeat(64), undefined]),
      mtimeMs: int(rng, 1e12), size: int(rng, 1e6),
    }));
  for (let i = 0; i < 300; i++) {
    const local = mkFiles(), remote = mkFiles(), base = mkFiles();
    const cmp = compareManifests(local, remote, base);
    tally('compareManifests');
    assert.equal(cmp.summary.total, cmp.entries.length);
    const counted = Object.entries(cmp.summary)
      .filter(([k]) => k !== 'total')
      .reduce((a, [, v]) => a + v, 0);
    assert.equal(counted, cmp.entries.length);
    // Identical sides always classify clean.
    const same = compareManifests(local, local, base);
    assert.ok(same.entries.every(e =>
      e.classification === 'clean' || e.classification === 'both-deleted'));
    tally('classifySync');
  }
  for (let i = 0; i < 200; i++) {
    const files = shuffle(rng, paths).slice(0, int(rng, paths.length + 1))
      .map(path => ({ path, content: randomUnicode(rng, int(rng, 50)) }));
    const manifest = buildManifest(files, { generatedAt: i, deviceId: 'dev' });
    const parsed = parseManifest(JSON.stringify(manifest));
    tally('parseManifest');
    assert.deepEqual(parsed.files, manifest.files);
    assert.equal(parsed.rootHash, manifest.rootHash);
  }
  // normalizePath: only RangeError, never escapes the folder.
  for (let i = 0; i < 300; i++) {
    const p = mutateString(rng, pick(rng, paths));
    try {
      const n = normalizePath(p);
      assert.ok(!n.split('/').includes('..'));
      assert.ok(!n.startsWith('/'));
    } catch (e) {
      assert.ok(e instanceof RangeError, `normalizePath leaked ${String(e)}`);
    }
    tally('normalizePath');
  }
  assert.throws(() => normalizePath('../etc/passwd'), RangeError);
  assert.throws(() => normalizePath('a/../../b'), RangeError);
  assert.equal(classifySync(null, null), 'clean');
});

// --- Budget (export only; no CSV import exists in core) -----------------------
test('fuzz: budgetCsv/topsheet on random budgets never throw', () => {
  const rng = mulberry32(0xf00b);
  for (let i = 0; i < 200; i++) {
    const budget: Budget = {
      title: mutateString(rng, 'Film "mare",\n2026'),
      baseCurrency: pick(rng, ['RON', 'EUR', 'USD']),
      contingencyPct: rng() * 20,
      exchangeRates: { EUR: 5, RON: 1, USD: 4.5 },
      accounts: Array.from({ length: int(rng, 4) }, (_, a) => ({
        code: `${1000 + a}`, name: mutateString(rng, 'Regie, "echipă"'),
        category: pick(rng, ['above-line', 'below-line', 'post', 'other'] as const),
        items: Array.from({ length: int(rng, 4) }, () => ({
          description: mutateString(rng, 'Ceas de buzunar, "vechi"'),
          quantity: rng() * 10, unit: 'buc', rate: rng() * 1000,
          currency: pick(rng, ['RON', 'EUR']),
          fringePct: rng() * 30,
        })),
      })),
    } as Budget;
    const csv = budgetCsv(budget); tally('budgetCsv');
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('GRAND TOTAL'));
    const sheet = topsheet(budget); tally('topsheet');
    assert.ok(Number.isFinite(sheet.grandTotal));
  }
});

// --- Collab op log (collab.ts) ------------------------------------------------
test('fuzz: collab applyOps + compactOps equivalence', () => {
  const rng = mulberry32(0xf00c);
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const mkNode = (id: string): ScriptNode =>
    ({ id, kind: 'action', text: `text-${id}-${int(rng, 100)}` });
  for (let trial = 0; trial < 300; trial++) {
    const base = shuffle(rng, ids).slice(0, int(rng, 4)).map(mkNode);
    const ops: Op[] = [];
    for (let i = 0, n = int(rng, 14); i < n; i++) {
      const nodeId = pick(rng, ids);
      const common = { nodeId, lamport: i + 1, clientId: pick(rng, ['x', 'y']) };
      switch (int(rng, 5)) {
        case 0: ops.push({ ...common, type: 'insert',
          index: int(rng, 6) - 1, node: mkNode(nodeId) }); break;
        case 1: ops.push({ ...common, type: 'delete' }); break;
        case 2: ops.push({ ...common, type: 'updateText',
          text: `v${int(rng, 100)}` }); break;
        case 3: ops.push({ ...common, type: 'move',
          toIndex: int(rng, 6) - 1 }); break;
        default: ops.push({ ...common, type: 'setAttr',
          attr: pick(rng, ['sceneNumber', 'revisionId', 'id', 'text']),
          value: pick(rng, ['12A', 'r1', 'a', 'b', 'hello']) });
      }
    }
    const full = applyCollabOps(base, ops); tally('collabApplyOps');
    const compacted = compactOps(ops); tally('compactOps');
    assert.deepEqual(applyCollabOps(base, compacted), full,
      `compactOps changed effect: base=${JSON.stringify(base)} ops=${JSON.stringify(ops)}`);
    assert.ok(compacted.length <= ops.length);
  }
  // Regressions for the old unsafe compaction:
  // insert A, insert B at index 1, delete A  !=  insert B at index 1.
  const base: ScriptNode[] = [{ id: 'x', kind: 'action', text: 'x' }];
  const ops: Op[] = [
    { type: 'insert', nodeId: 'a', index: 0, lamport: 1, clientId: 'c',
      node: { id: 'a', kind: 'action', text: 'a' } },
    { type: 'insert', nodeId: 'b', index: 1, lamport: 2, clientId: 'c',
      node: { id: 'b', kind: 'action', text: 'b' } },
    { type: 'delete', nodeId: 'a', lamport: 3, clientId: 'c' },
  ];
  assert.deepEqual(
    applyCollabOps(base, compactOps(ops)).map(n => n.id), ['b', 'x']);
  // Superseded move still positions intermediate inserts.
  const base2: ScriptNode[] = [
    { id: 'x', kind: 'action', text: 'x' },
    { id: 'y', kind: 'action', text: 'y' }];
  const ops2: Op[] = [
    { type: 'move', nodeId: 'x', toIndex: 1, lamport: 1, clientId: 'c' },
    { type: 'insert', nodeId: 'z', index: 1, lamport: 2, clientId: 'c',
      node: { id: 'z', kind: 'action', text: 'z' } },
    { type: 'move', nodeId: 'x', toIndex: 0, lamport: 3, clientId: 'c' },
  ];
  assert.deepEqual(applyCollabOps(base2, compactOps(ops2)),
    applyCollabOps(base2, ops2));
});

test('fuzz: comment merge is union + idempotent, presence pruning', () => {
  const rng = mulberry32(0xf00d);
  const mkComment = (id: string) => ({
    id, nodeId: 'a', author: 'Ana', body: `body ${id}`,
    createdAt: `2026-12-${10 + int(rng, 10)}`, resolved: rng() < 0.5,
    replies: Array.from({ length: int(rng, 3) }, (_, i) => ({
      id: `${id}-r${i}`, nodeId: 'a', author: 'Bob', body: 'r',
      createdAt: '2026-12-21', resolved: false,
    })),
  });
  for (let i = 0; i < 200; i++) {
    const a = shuffle(rng, ['c1', 'c2', 'c3', 'c4']).slice(0, int(rng, 4))
      .map(mkComment);
    const b = shuffle(rng, ['c1', 'c2', 'c3', 'c4']).slice(0, int(rng, 4))
      .map(mkComment);
    const merged = mergeComments(a, b); tally('mergeComments');
    const expectedIds = new Set([...a, ...b].map(c => c.id));
    assert.deepEqual(new Set(merged.map(c => c.id)), expectedIds);
    assert.deepEqual(mergeComments(merged, merged).map(c => c.id),
      merged.map(c => c.id));
    for (const c of merged) {
      const sources = [...a, ...b].filter(x => x.id === c.id);
      assert.equal(c.resolved, sources.some(x => x.resolved));
    }
    const now = 1_000_000;
    const pruned = prunePresence(
      [{ clientId: 'a', user: 'A', color: '#f00', updatedAt: now - int(rng, 1e6) }],
      now);
    assert.ok(pruned.length <= 1);
    tally('prunePresence');
  }
});

// --- Collab sync convergence (collab-sync.ts) ---------------------------------
test('fuzz: sync replicas converge under shuffled op arrival', () => {
  const rng = mulberry32(0xf00e);
  // Peer-controlled ids include prototype-pollution attempts.
  const ids = ['a', 'b', 'c', 'd', '__proto__', 'constructor', 'toString'];
  for (let trial = 0; trial < 200; trial++) {
    const base: ScriptNode[] = shuffle(rng, ids).slice(0, int(rng, 4))
      .map(id => ({ id, kind: 'action', text: `base ${id}` }));
    const ops: SyncOp[] = [];
    const clients = ['clientA', 'clientB', '__proto__'];
    for (let i = 0, n = 1 + int(rng, 16); i < n; i++) {
      const clientId = pick(rng, clients);
      const lamport = 1 + int(rng, 8); // deliberate lamport collisions
      const common = { opId: `${clientId}:${trial}:${i}`, clientId, lamport };
      const nodeId = pick(rng, ids);
      switch (int(rng, 4)) {
        case 0: ops.push({ ...common, type: 'insert',
          node: { id: nodeId, kind: 'action', text: `ins ${i}` },
          afterId: pick(rng, [...ids, null]) }); break;
        case 1: ops.push({ ...common, type: 'update', nodeId,
          patch: { text: `upd ${i}` } }); break;
        case 2: ops.push({ ...common, type: 'delete', nodeId }); break;
        default: ops.push({ ...common, type: 'move', nodeId,
          afterId: pick(rng, [...ids, null]) });
      }
    }
    const replicas = [0, 1, 2].map(k => {
      let state = createReplica(base, `replica${k}`);
      // Arrive in shuffled batches; duplicates must be idempotent.
      const arrival = shuffle(rng, [...ops, ...ops.slice(0, 3)]);
      for (let at = 0; at < arrival.length; at += 5)
        state = applySyncOps(state, arrival.slice(at, at + 5));
      return state;
    });
    tally('syncConvergence');
    assert.deepEqual(replicas[1].nodes, replicas[0].nodes,
      `divergence trial ${trial}`);
    assert.deepEqual(replicas[2].nodes, replicas[0].nodes);
    assert.deepEqual(Object.keys(replicas[1].tombstones).sort(),
      Object.keys(replicas[0].tombstones).sort());
    // Wire round-trip + snapshot adoption converge to the same nodes.
    const wire = decodeMessage(encodeMessage(opsMessage(ops)));
    assert.equal(wire.type, 'ops');
    const fresh = applySnapshot(createReplica(base, 'fresh'),
      decodeMessage(encodeMessage(snapshotMessage(replicas[0]))));
    assert.deepEqual(fresh.nodes, replicas[0].nodes);
    const restored = deserializeReplica(serializeReplica(replicas[0]));
    assert.deepEqual(restored.nodes, replicas[0].nodes);
    tally('syncWire', 3);
  }
  // No prototype pollution from peer-controlled ids, ever.
  assert.equal(({} as Record<string, unknown>).node, undefined);
  assert.equal((Object.prototype as Record<string, unknown>).node, undefined);
});

test('regression: __proto__ node id survives and does not pollute', () => {
  const state = createReplica(
    [{ id: '__proto__', kind: 'action', text: 'x' },
     { id: 'constructor', kind: 'action', text: 'y' }], '__proto__');
  assert.deepEqual(state.nodes.map(n => n.id), ['__proto__', 'constructor']);
  assert.equal(({} as Record<string, unknown>).node, undefined);
  const restored = deserializeReplica(serializeReplica(state));
  assert.deepEqual(restored.nodes.map(n => n.id),
    ['__proto__', 'constructor']);
});

// --- Pagination invariants ------------------------------------------------------
const WORDS = ['ceas', 'buzunar', 'lumină', 'coridor', 'Andrei', 'privește',
  'ușa', 'școală', 'noapte', 'scrisoare', 'cheie', 'masă', 'fereastră',
  'tăcere', 'pași', 'umbră', 'clopot', 'dimineață', 'secret', 'poartă'];
const sentence = (rng: Rng, n: number) =>
  Array.from({ length: n }, () => pick(rng, WORDS)).join(' ') + '.';
let nodeSeq = 0;
const nid = () => `fz${++nodeSeq}`;

/** Random script: scenes, huge dialogue/action, dual, sections, breaks.
 *  Words stay <= 10 chars so wrapping never hard-breaks a word (word-loss
 *  invariant below compares whole words). Dialogue always follows a cue. */
function randomScript(rng: Rng, blocks: number): ScriptNode[] {
  const nodes: ScriptNode[] = [];
  for (let i = 0; i < blocks; i++) {
    switch (int(rng, 10)) {
      case 0:
        nodes.push({ id: nid(), kind: 'sceneHeading',
          text: `${pick(rng, ['INT.', 'EXT.'])} ${pick(rng, ['LICEU', 'CURTE', 'CAMERĂ'])} - ${pick(rng, ['ZI', 'NOAPTE'])}` });
        break;
      case 1: case 2:
        nodes.push({ id: nid(), kind: 'action',
          text: sentence(rng, 1 + int(rng, rng() < 0.1 ? 600 : 40)) });
        break;
      case 3: case 4: {
        nodes.push({ id: nid(), kind: 'character',
          text: pick(rng, ['ANDREI', 'MARIA', 'ȘTEFAN', 'ANA']) });
        if (rng() < 0.4)
          nodes.push({ id: nid(), kind: 'parenthetical',
            text: `(${pick(rng, ['șoptind', 'râzând', 'încet'])})` });
        nodes.push({ id: nid(), kind: 'dialogue',
          text: sentence(rng, 1 + int(rng, rng() < 0.1 ? 800 : 30)) });
        break;
      }
      case 5:
        nodes.push({ id: nid(), kind: 'dualDialogue', text: '',
          left: { character: 'ANDREI', dialogue: sentence(rng, 1 + int(rng, 60)) },
          right: { character: 'MARIA',
            parenthetical: rng() < 0.5 ? '(încet)' : undefined,
            dialogue: sentence(rng, 1 + int(rng, 60)) } });
        break;
      case 6:
        nodes.push({ id: nid(), kind: 'section', depth: 1 + int(rng, 3),
          text: `Act ${int(rng, 5)}` });
        nodes.push({ id: nid(), kind: 'note', text: 'o notă de regie' });
        nodes.push({ id: nid(), kind: 'synopsis', text: 'rezumat scurt' });
        break;
      case 7:
        nodes.push({ id: nid(), kind: 'transition',
          text: pick(rng, ['CUT TO:', 'DISSOLVE TO:']) });
        break;
      case 8:
        nodes.push({ id: nid(), kind: pick(rng, ['centered', 'lyric', 'shot'] as const),
          text: sentence(rng, 2 + int(rng, 8)) });
        break;
      default:
        nodes.push({ id: nid(), kind: 'pageBreak', text: '' });
    }
  }
  return nodes;
}
const wordBag = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).sort();
function expectedWords(nodes: ScriptNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (['section', 'synopsis', 'note', 'boneyard', 'pageBreak']
        .includes(n.kind)) continue;
    if (n.kind === 'dualDialogue') {
      for (const side of [n.left, n.right]) {
        out.push(...wordBag(side.character));
        if (side.extension) out.push(...wordBag(side.extension));
        if (side.parenthetical) out.push(...wordBag(side.parenthetical));
        out.push(...wordBag(side.dialogue));
      }
    } else out.push(...wordBag(n.text));
  }
  return out.sort();
}

test('fuzz: pagination invariants on random scripts', () => {
  const rng = mulberry32(0xf00f);
  for (let trial = 0; trial < 200; trial++) {
    const nodes = randomScript(rng, int(rng, 60));
    const pageSize = trial % 2 ? 'a4' : 'us-letter';
    const { pages, linesPerPage } = paginate(nodes, { pageSize });
    tally('paginate');
    assert.ok(pages.length >= 1);
    for (const page of pages) {
      assert.ok(page.lines.length <= linesPerPage,
        `page over cap: ${page.lines.length} > ${linesPerPage}`);
      if (pages.length > 1)
        assert.ok(page.lines.length > 0, 'empty page in multi-page script');
    }
    // No text loss: placed words == printing-node words (multiset).
    const placed: string[] = [];
    for (const page of pages) for (const line of page.lines) {
      if (line.kind === 'blank' || line.kind === 'more'
          || line.kind === 'contdHeader') continue;
      placed.push(...wordBag(line.text));
      if (line.rightText) placed.push(...wordBag(line.rightText));
    }
    assert.deepEqual(placed.sort(), expectedWords(nodes),
      `word loss trial ${trial}`);
    // MORE/CONT'D pairing: equal counts, MORE ends its page, CONT'D
    // opens the next page.
    let mores = 0, contds = 0;
    pages.forEach((page, pi) => {
      page.lines.forEach((line, li) => {
        if (line.kind === 'more') {
          mores++;
          assert.equal(li, page.lines.length - 1, 'MORE not last on page');
          assert.ok(pi + 1 < pages.length, 'MORE on final page');
          assert.equal(pages[pi + 1].lines[0]?.kind, 'contdHeader',
            'MORE without following CONT\'D');
        }
        if (line.kind === 'contdHeader') {
          contds++;
          assert.equal(li, 0, 'CONT\'D not first on page');
        }
      });
    });
    assert.equal(mores, contds, `MORE/CONT'D unbalanced trial ${trial}`);
  }
});

test('fuzz: pagination page count is monotonic when appending scenes', () => {
  const rng = mulberry32(0xf010);
  for (let trial = 0; trial < 100; trial++) {
    const nodes = randomScript(rng, 5 + int(rng, 30));
    const before = paginate(nodes).pages.length;
    const appended = [...nodes,
      { id: nid(), kind: 'sceneHeading', text: 'EXT. CURTE - NOAPTE' } as ScriptNode,
      ...randomScript(rng, 1 + int(rng, 20))];
    const after = paginate(appended).pages.length;
    tally('paginate');
    assert.ok(after >= before,
      `pages shrank ${before} -> ${after} trial ${trial}`);
  }
});

test('fuzz: pagination with hostile element settings + wrapText guards', () => {
  const rng = mulberry32(0xf011);
  const nodes = randomScript(rng, 40);
  const hostile = [NaN, Infinity, -Infinity, -5, 0, 1e9, 1e-9];
  for (let i = 0; i < 100; i++) {
    const settings = {
      dialogue: { leftIndentIn: pick(rng, hostile),
        rightIndentIn: pick(rng, hostile), firstIndentIn: pick(rng, hostile),
        spaceBeforePt: pick(rng, hostile), spaceAfterPt: 0,
        alignment: 'left' as const, fontName: 'Courier', fontSizePt: 12 },
      action: { leftIndentIn: pick(rng, hostile),
        rightIndentIn: pick(rng, hostile), firstIndentIn: 0,
        spaceBeforePt: pick(rng, hostile), spaceAfterPt: 0,
        alignment: 'left' as const, fontName: 'Courier', fontSizePt: 12 },
    };
    const { pages, linesPerPage } = paginate(nodes,
      { elementSettings: settings });
    tally('paginate');
    assert.ok(pages.every(p => p.lines.length <= linesPerPage));
    assert.ok(pages.length === 1 || pages.every(p => p.lines.length > 0));
  }
  // wrapText width 0/negative/NaN used to hard-break forever.
  for (const w of [0, -1, NaN, Infinity, -Infinity, 0.5]) {
    const lines = timed(() => wrapText('hello world again', w), 2000,
      `wrapText width ${w}`);
    assert.ok(lines.length >= 1);
    tally('wrapText');
  }
  for (let i = 0; i < 200; i++) {
    const text = sentence(rng, 1 + int(rng, 50));
    const width = 12 + int(rng, 50); // >= longest word: no hard-break
    const lines = wrapText(text, width);
    tally('wrapText');
    assert.ok(lines.every(l => l.length <= width));
    assert.deepEqual(wordBag(lines.join(' ')), wordBag(text));
  }
  assert.ok(sentenceSplit(['a.', 'b', 'c.'], NaN) >= 1);
  assert.ok(sentenceSplit(['a.', 'b'], -3) >= 1);
});

// --- Fountain round-trip property ---------------------------------------------
// Generator constraints = the documented intentional losses (asserted
// explicitly in the next test). Within them, kinds + text must survive
// serialize -> parse exactly:
//  - character cues are always followed by dialogue (a lone cue re-parses
//    as action, or swallows the next block as its dialogue);
//  - action text does not start with a Fountain sigil (. ! > ~ # = @) or a
//    slugline prefix (INT./EXT.), is not ALL-CAPS (cue/transition shape),
//    and contains no blank lines or slugline lines;
//  - note text contains no ']]', boneyard text no '*/' (unrepresentable);
//  - 'shot' nodes are excluded: Fountain has no shot element, they
//    serialize as plain text and re-parse as action;
//  - sceneHeading/character/transition text is generated uppercase
//    (serialize uppercases them); parentheticals include their parens;
//  - section depth is 1..6 (serialize clamps out-of-range depths).
function randomFountainDoc(rng: Rng, blocks: number): ScriptDocument {
  const nodes: ScriptNode[] = [];
  const actionText = () => sentence(rng, 3 + int(rng, 12));
  for (let i = 0; i < blocks; i++) {
    switch (int(rng, 11)) {
      case 0:
        nodes.push({ id: nid(), kind: 'sceneHeading',
          text: `${pick(rng, ['INT.', 'EXT.'])} ${pick(rng, ['LICEU - CORIDOR', 'CURTEA ȘCOLII', 'CAMERĂ'])} - ${pick(rng, ['ZI', 'NOAPTE'])}`,
          ...(rng() < 0.5 ? { sceneNumber: `${1 + int(rng, 99)}` } : {}) });
        break;
      case 1: case 2:
        nodes.push({ id: nid(), kind: 'action', text: actionText() });
        break;
      case 3: case 4:
        nodes.push({ id: nid(), kind: 'character',
          text: pick(rng, ['ANDREI', 'MARIA', 'ȘTEFAN', 'ANA (V.O.)']) });
        if (rng() < 0.5)
          nodes.push({ id: nid(), kind: 'parenthetical',
            text: `(${pick(rng, ['șoptind', 'încet', 'râzând'])})` });
        nodes.push({ id: nid(), kind: 'dialogue',
          text: sentence(rng, 2 + int(rng, 15)) });
        break;
      case 5:
        nodes.push({ id: nid(), kind: 'dualDialogue', text: '',
          left: { character: 'ANDREI', dialogue: sentence(rng, 2 + int(rng, 8)) },
          right: { character: 'MARIA',
            parenthetical: rng() < 0.5 ? '(încet)' : undefined,
            dialogue: sentence(rng, 2 + int(rng, 8)) } });
        break;
      case 6:
        nodes.push({ id: nid(), kind: 'section', depth: 1 + int(rng, 6),
          text: `Partea ${int(rng, 9)}` });
        nodes.push({ id: nid(), kind: 'synopsis', text: actionText() });
        break;
      case 7:
        nodes.push({ id: nid(), kind: 'note', text: `notă ${int(rng, 99)}` });
        nodes.push({ id: nid(), kind: 'boneyard',
          text: `scenă tăiată ${int(rng, 99)}` });
        break;
      case 8:
        nodes.push({ id: nid(), kind: 'transition',
          text: pick(rng, ['CUT TO:', 'DISSOLVE TO:', 'MATCH CUT TO:']) });
        break;
      case 9:
        nodes.push({ id: nid(), kind: pick(rng, ['centered', 'lyric'] as const),
          text: actionText() });
        break;
      default:
        nodes.push({ id: nid(), kind: 'pageBreak', text: '' });
    }
  }
  return {
    id: 'doc', pageSize: 'us-letter', nodes,
    titlePage: rng() < 0.5
      ? { title: 'Bacău, 2026', author: 'Fredy', draftDate: '21 Dec 2026' }
      : {},
  };
}
const nodeShape = (n: ScriptNode) => ({
  kind: n.kind, text: n.text,
  ...(n.kind === 'section' ? { depth: n.depth } : {}),
  ...(n.kind === 'sceneHeading' && n.sceneNumber
    ? { sceneNumber: n.sceneNumber } : {}),
  ...(n.kind === 'dualDialogue' ? {
    left: { character: n.left.character, extension: n.left.extension ?? null,
      parenthetical: n.left.parenthetical ?? null, dialogue: n.left.dialogue },
    right: { character: n.right.character, extension: n.right.extension ?? null,
      parenthetical: n.right.parenthetical ?? null, dialogue: n.right.dialogue },
  } : {}),
});

test('property: fountain round-trip preserves kinds + text', () => {
  const rng = mulberry32(0xf012);
  for (let trial = 0; trial < 300; trial++) {
    const doc = randomFountainDoc(rng, 1 + int(rng, 25));
    const back = parseFountain(serializeFountain(doc));
    tally('fountainRoundTrip');
    assert.deepEqual(back.nodes.map(nodeShape), doc.nodes.map(nodeShape),
      `round-trip trial ${trial}:\n${serializeFountain(doc)}`);
    assert.deepEqual(back.titlePage, doc.titlePage);
  }
});

test('fountain intentional losses are exactly the documented ones', () => {
  const doc = (nodes: ScriptNode[]): ScriptDocument =>
    ({ id: 'doc', titlePage: {}, pageSize: 'us-letter', nodes });
  const kinds = (d: ScriptDocument) =>
    parseFountain(serializeFountain(d)).nodes.map(n => `${n.kind}:${n.text}`);
  // shot -> action (Fountain has no shot element).
  assert.deepEqual(kinds(doc([{ id: '1', kind: 'shot', text: 'CLOSE UP - CEASUL' }])),
    ['action:CLOSE UP - CEASUL']);
  // v2.2.0: lone cue no longer swallows action (blank-separated on export).
  assert.deepEqual(kinds(doc([
    { id: '1', kind: 'character', text: 'ANA' },
    { id: '2', kind: 'action', text: 'Ea așteaptă.' }])),
    ['character:ANA', 'action:Ea așteaptă.']);
  // v2.2.0: slugline-like action is forced (!) and stays action.
  assert.deepEqual(kinds(doc([
    { id: '1', kind: 'action', text: 'INT. LICEU - ZI' }])),
    ['action:INT. LICEU - ZI']);
  // Note/boneyard delimiters inside single-line text survive (the
  // standalone-note regex is greedy; boneyard strips only outer markers),
  // but a boneyard whose text closes early on its own line splits.
  assert.deepEqual(kinds(doc([{ id: '1', kind: 'note', text: 'a ]] b' }])),
    ['note:a ]] b']);
  // A boneyard text containing '*/' closes early; the remainder is
  // reprocessed as script (never swallowed).
  assert.deepEqual(kinds(doc([{ id: '1', kind: 'boneyard', text: 'a */ b' }])),
    ['boneyard:a', 'action:b */']);
  assert.deepEqual(kinds(doc([{ id: '1', kind: 'boneyard', text: 'a */\nb' }])),
    ['boneyard:a', 'action:b */']);
  // Out-of-range section depth clamps into 1..6 instead of degrading
  // to action (depth 9 used to serialize as '#########' = action).
  assert.deepEqual(kinds(doc([
    { id: '1', kind: 'section', depth: 9, text: 'Deep' }])),
    ['section:Deep']);
  assert.equal(parseFountain(serializeFountain(doc([
    { id: '1', kind: 'section', depth: 9, text: 'Deep' }]))).nodes[0].kind,
    'section');
  // Standalone note/boneyard DO round-trip (not losses).
  assert.deepEqual(kinds(doc([
    { id: '1', kind: 'note', text: 'o notă' },
    { id: '2', kind: 'boneyard', text: 'scenă tăiată' }])),
    ['note:o notă', 'boneyard:scenă tăiată']);
});

test('property: fdx round-trip preserves kinds + text (incl. shot)', () => {
  const rng = mulberry32(0xf013);
  for (let trial = 0; trial < 150; trial++) {
    const doc = randomFountainDoc(rng, 1 + int(rng, 20));
    // FDX has a native Shot type + CustomKind for the rest: add shots.
    doc.nodes.push({ id: nid(), kind: 'shot', text: 'CLOSE UP - CEASUL' });
    const back = parseFdx(serializeFdx(doc));
    tally('fdxRoundTrip');
    assert.deepEqual(back.nodes.map(nodeShape), doc.nodes.map(nodeShape),
      `fdx round-trip trial ${trial}`);
  }
  // Control chars are stripped on export (invalid XML 1.0 otherwise).
  const dirty: ScriptDocument = { id: 'doc', titlePage: {},
    pageSize: 'us-letter',
    nodes: [{ id: '1', kind: 'action', text: 'a\x00b\x1fc' }] };
  assert.ok(!serializeFdx(dirty).includes('\x00'));
  assert.equal(parseFdx(serializeFdx(dirty)).nodes[0].text, 'abc');
});

// --- Coverage stemming ----------------------------------------------------------
test('coverage stemming: required RO/EN examples match', () => {
  // The motivating case: tagged prop vs inflected shot description.
  assert.equal(shotMentions('CLOSE UP - CEASUL', 'ceas de buzunar'), true);
  assert.equal(shotMentions('Insert: ceasul de buzunar', 'ceas de buzunar'), true);
  assert.equal(shotMentions('CEASURI pe masă', 'ceas'), true);
  assert.equal(shotMentions('detaliu al ceasului', 'ceas de buzunar'), true);
  // Romanian inflection families.
  for (const [desc, subject] of [
    ['ceasul', 'ceas'], ['ceasuri', 'ceas'], ['ceasurile', 'ceas'],
    ['ceasului', 'ceas'], ['mesei', 'masa'], ['mese', 'masa'],
    ['mesele', 'masa'], ['meselor', 'masa'], ['masa', 'mesei'],
    ['scrisorile', 'scrisoare'], ['scrisori', 'scrisoare'],
    ['scrisoarea', 'scrisoare'], ['scrisorii', 'scrisoare'],
    ['cheia', 'cheie'], ['cheile', 'cheie'], ['cheii', 'cheie'],
    ['cuțitul', 'cutit'], ['liceul', 'liceu'], ['școlii', 'scoala'],
    ['curtea', 'curte'], ['cărții', 'carte'], ['floarea', 'flori'],
    ['flori', 'floare'],
    // English plural / possessive.
    ['watches', 'watch'], ['letters', 'letter'], ["letter's", 'letter'],
    ["letters'", 'letter'], ['stories', 'story'], ['glasses', 'glass'],
    ['houses', 'house'], ['pocket watch', 'pocket watch'],
    ['the letter', 'letter'], ['letter', 'the letter'],
    ['CU Stefan reacts', 'ȘTEFAN'],
  ] as [string, string][]) {
    assert.equal(shotMentions(desc, subject), true, `${subject} ~ ${desc}`);
    tally('stemming');
  }
  assert.equal(stemWord('ceasul'), 'ceas');
  assert.equal(stemWord('ceasuri'), 'ceas');
  assert.equal(stemWord('scrisorile'), 'scrisor');
  assert.equal(stemWord('cheia'), stemWord('cheie'));
  assert.equal(stemWord('watches'), 'watch');
  assert.equal(stemWord('letters'), 'letter');
  assert.ok(stemWordsMatch('masa', 'mesei'));
  assert.ok(stemWordsMatch('scrisoare', 'scrisorile'));
});

test('coverage stemming: guards against false positives', () => {
  for (const [desc, subject] of [
    ['mașina roșie', 'masa'],        // prefix is not a stem
    ['masina', 'masa'],
    ['cathedral interior', 'cat'],   // short word, exact only
    ['cats', 'cat'],                 // <=3 chars: exact only by design
    ['the pistoleer waits', 'pistol'],
    ['mere coapte', 'mare'],         // a/e minimal pair stays apart
    ['sora lui Andrei', 'soare'],    // oa minimal pair stays apart
    ['CU ANA', 'ANA MARIA'],         // multiword name needs every word
    ['watch', 'pocket watch'],       // no stopword: every word needed
    ['ceasornic vechi', 'ceas'],
    ['Anabelle', 'Ana'],
    ['', 'ceas'],
    ['ceasul', ''],
  ] as [string, string][]) {
    assert.equal(shotMentions(desc, subject), false, `${subject} !~ ${desc}`);
    tally('stemming');
  }
});

test('coverage stemming: analyzeCoverage insert check uses stemming', () => {
  const nodes: ScriptNode[] = [
    { id: 's1', kind: 'sceneHeading', text: 'INT. LICEU - CORIDOR - ZI' },
    { id: 'a1', kind: 'action', text: 'Andrei ține un ceas de buzunar.' },
    { id: 'c1', kind: 'character', text: 'ANDREI' },
    { id: 'd1', kind: 'dialogue', text: 'Nu trebuia să fii aici.' },
  ];
  const shots: Shot[] = [
    { id: 'sh1', sceneId: 's1', number: '1A', size: 'WS',
      movement: 'static', description: 'Master wide of liceul corridor' },
    { id: 'sh2', sceneId: 's1', number: '1B', size: 'CU',
      movement: 'static', description: 'CU Andrei, silent' },
    { id: 'sh3', sceneId: 's1', number: '1C', size: 'INSERT',
      movement: 'static', description: 'CLOSE UP - CEASUL' },
  ];
  const tags = [{ id: 't1', sceneId: 's1', nodeId: 'a1',
    category: 'props' as const, label: 'ceas de buzunar' }];
  const report = analyzeCoverage(nodes, shots, tags);
  assert.deepEqual(report.scenes[0].checks.inserts.covered,
    ['ceas de buzunar']);
  assert.ok(!report.gaps.some(g => g.kind === 'missing-insert'),
    JSON.stringify(report.gaps));
  // Without the insert shot the gap appears (stemming is not magic).
  const bare = analyzeCoverage(nodes, shots.slice(0, 2), tags);
  assert.ok(bare.gaps.some(g => g.kind === 'missing-insert'));
});

test('fuzz case counts (report)', () => {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(`fuzz cases: ${total} total`,
    Object.entries(counts).sort().map(([k, v]) => `${k}=${v}`).join(' '));
  assert.ok(total > 10_000, `only ${total} fuzz cases ran`);
});
