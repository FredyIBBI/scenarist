// Real PDF generator, pure TypeScript, zero dependencies.
// Consumes the deterministic layout from pdf.ts and emits valid PDF 1.7 bytes:
// Catalog/Pages/Page/Content, correct xref offsets, Info metadata.
//
// Romanian diacritics strategy (the honest version):
//  - Default path: standard Type1 Courier/Courier-Bold/Courier-Oblique with a
//    custom Encoding (Differences -> Adobe glyph names, e.g. scommaaccent)
//    plus a ToUnicode CMap. Text extraction/copy-paste is therefore always
//    correct (ș = U+0219 etc.), and rendering works in viewers whose Courier
//    substitute contains comma-accent glyphs (most do: Liberation Mono,
//    Courier New). LIMITATION: base-14 fonts are not embedded, so glyph
//    rendering ultimately depends on the viewer's substitute font. WinAnsi
//    alone cannot represent ă/ș/ț at all — hence the custom encoding.
//  - Guaranteed path: pass TTF bytes in opts.fonts (e.g. Courier Prime or
//    Liberation Mono). The font is subset to the glyphs actually used
//    (src/font-subset.ts, composite-safe) and embedded as a
//    Type0/CIDFontType2 Identity-H font with ToUnicode, so glyphs render
//    identically everywhere at a few KB per style. Streams are FlateDecode-
//    compressed (node:zlib) unless opts.compress === false.
import { deflateSync } from 'node:zlib';
import type { DrawText, PdfLayout } from './pdf.ts';
import { subsetTtf } from './font-subset.ts';
import { parseEmphasis as parseEmphasisShared } from './docx.ts';
import type { RevisionColor } from './types.ts';

export interface PdfWriterOptions {
  title?: string; author?: string;
  /** Optional embedded TTF bytes per style; missing styles use base-14 Courier. */
  fonts?: Partial<Record<'regular' | 'bold' | 'italic', Uint8Array>>;
  /** FlateDecode-compress streams (default true). */
  compress?: boolean;
  /** Subset embedded TTFs to used glyphs (default true). */
  subsetFonts?: boolean;
}
export interface PdfReport {
  bytes: Uint8Array; warnings: string[]; embeddedFonts: string[];
  /** Embedded font bytes per style after subsetting (pre-compression). */
  embeddedFontBytes: Partial<Record<'regular' | 'bold' | 'italic', number>>;
}

// Page tints per FD revision colour (incl. Tan, then the 2nd cycle repeats
// the same hues — FD KB cycle, fidelity/SPEC-SOURCES.md §1).
const REVISION_BG: Record<RevisionColor, [number, number, number]> = {
  white: [1, 1, 1], blue: [0.78, 0.87, 0.96], pink: [0.98, 0.82, 0.88],
  yellow: [0.99, 0.96, 0.72], green: [0.80, 0.93, 0.80],
  goldenrod: [0.96, 0.88, 0.62], buff: [0.93, 0.87, 0.74],
  salmon: [0.98, 0.80, 0.72], cherry: [0.96, 0.72, 0.78],
  tan: [0.99, 0.95, 0.78],
  white2: [1, 1, 1], blue2: [0.78, 0.87, 0.96], pink2: [0.98, 0.82, 0.88],
  yellow2: [0.99, 0.96, 0.72], green2: [0.80, 0.93, 0.80],
  goldenrod2: [0.96, 0.88, 0.62], buff2: [0.93, 0.87, 0.74],
  salmon2: [0.98, 0.80, 0.72], cherry2: [0.96, 0.72, 0.78],
  tan2: [0.99, 0.95, 0.78],
};

// Adobe Glyph List names for characters WinAnsi cannot represent.
const GLYPH_NAMES: Record<string, string> = {
  'ă': 'abreve', 'Ă': 'Abreve', 'ș': 'scommaaccent', 'Ș': 'Scommaaccent',
  'ț': 'tcommaaccent', 'Ț': 'Tcommaaccent', 'ş': 'scedilla', 'Ş': 'Scedilla',
  'ţ': 'tcedilla', 'Ţ': 'Tcedilla', '–': 'endash', '—': 'emdash',
  '‘': 'quoteleft', '’': 'quoteright', '“': 'quotedblleft', '”': 'quotedblright',
  '…': 'ellipsis', '•': 'bullet', '€': 'Euro', '«': 'guillemotleft', '»': 'guillemotright',
  // Polish
  'ą': 'aogonek', 'Ą': 'Aogonek', 'ć': 'cacute', 'Ć': 'Cacute', 'ę': 'eogonek',
  'Ę': 'Eogonek', 'ł': 'lslash', 'Ł': 'Lslash', 'ń': 'nacute', 'Ń': 'Nacute',
  'ś': 'sacute', 'Ś': 'Sacute', 'ź': 'zacute', 'Ź': 'Zacute', 'ż': 'zdotaccent',
  'Ż': 'Zdotaccent',
  // Czech / Slovak
  'č': 'ccaron', 'Č': 'Ccaron', 'ď': 'dcaron', 'Ď': 'Dcaron', 'ě': 'ecaron',
  'Ě': 'Ecaron', 'ň': 'ncaron', 'Ň': 'Ncaron', 'ř': 'rcaron', 'Ř': 'Rcaron',
  'š': 'scaron', 'Š': 'Scaron', 'ť': 'tcaron', 'Ť': 'Tcaron', 'ů': 'uring',
  'Ů': 'Uring', 'ž': 'zcaron', 'Ž': 'Zcaron', 'ľ': 'lcaron', 'Ľ': 'Lcaron',
  'ŕ': 'racute', 'Ŕ': 'Racute', 'ĺ': 'lacute', 'Ĺ': 'Lacute', 'ô': 'ocircumflex',
  // Hungarian / German / common Latin-1 beyond WinAnsi core
  'ő': 'ohungarumlaut', 'Ő': 'Ohungarumlaut', 'ű': 'uhungarumlaut',
  'Ű': 'Uhungarumlaut', 'ß': 'germandbls', 'œ': 'oe', 'Œ': 'OE',
  'æ': 'ae', 'Æ': 'AE', 'ø': 'oslash', 'Ø': 'Oslash', 'å': 'aring', 'Å': 'Aring',
  'ð': 'eth', 'Ð': 'Eth', 'þ': 'thorn', 'Þ': 'Thorn', 'ı': 'dotlessi',
  'ğ': 'gbreve', 'Ğ': 'Gbreve', 'ş': 'scedilla', 'Ş': 'Scedilla',
};
const glyphName = (ch: string) =>
  GLYPH_NAMES[ch] ?? `uni${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;

// --- TTF parsing (cmap fmt 4/12, head/hhea/maxp/hmtx) for embedded fonts ---
interface TtfFont { bytes: Uint8Array; unitsPerEm: number; numGlyphs: number;
  advance(gid: number): number; gid(cp: number): number; }
function parseTtf(bytes: Uint8Array): TtfFont {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => dv.getUint16(o), u32 = (o: number) => dv.getUint32(o);
  const tables = new Map<string, number>();
  for (let i = 0, n = u16(4); i < n; i++) {
    const o = 12 + i * 16;
    tables.set(String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]), u32(o + 8));
  }
  const head = tables.get('head'), hhea = tables.get('hhea'), maxp = tables.get('maxp');
  const hmtx = tables.get('hmtx'), cmap = tables.get('cmap');
  if (head === undefined || hhea === undefined || maxp === undefined
      || hmtx === undefined || cmap === undefined || bytes.length < 12)
    throw new Error('not a TTF font (missing required tables)');
  const unitsPerEm = u16(head + 18), numGlyphs = u16(maxp + 4);
  const longMetrics = u16(hhea + 34);
  if (!unitsPerEm) throw new Error('not a TTF font (unitsPerEm = 0)');
  const advance = (gid: number) => {
    const at = hmtx + Math.max(0, Math.min(gid, longMetrics - 1)) * 4;
    return at + 2 <= bytes.length ? u16(at) * 1000 / unitsPerEm : 600;
  };
  // Pick best cmap subtable: (3,10) fmt12 > (0,*) > (3,1) fmt4.
  let sub = -1, bestScore = -1;
  for (let i = 0, n = u16(cmap + 2); i < n; i++) {
    const plat = u16(cmap + 4 + i * 8), enc = u16(cmap + 6 + i * 8);
    const off = cmap + u32(cmap + 8 + i * 8), fmt = u16(off);
    const score = (plat === 3 && enc === 10 && fmt === 12) ? 4
      : plat === 0 ? 3 : (plat === 3 && enc === 1) ? 2 : fmt === 4 || fmt === 12 ? 1 : 0;
    if (score > bestScore) { bestScore = score; sub = off; }
  }
  const fmt = u16(sub);
  const gidRaw = (cp: number): number => {
    if (fmt === 12) {
      let lo = 0, hi = u32(sub + 12) - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, o = sub + 16 + mid * 12;
        const start = u32(o), end = u32(o + 4);
        if (cp < start) hi = mid - 1; else if (cp > end) lo = mid + 1;
        else return u32(o + 8) + (cp - start);
      }
      return 0;
    }
    if (fmt === 4 && cp <= 0xffff) {
      const segCount = u16(sub + 6) / 2;
      const endOff = sub + 14, startOff = endOff + 2 * segCount + 2;
      const deltaOff = startOff + 2 * segCount, rangeOff = deltaOff + 2 * segCount;
      for (let s = 0; s < segCount; s++) {
        if (cp > u16(endOff + s * 2)) continue;
        const start = u16(startOff + s * 2); if (cp < start) return 0;
        const delta = dv.getInt16(deltaOff + s * 2), ro = u16(rangeOff + s * 2);
        if (!ro) return (cp + delta) & 0xffff;
        const gi = rangeOff + s * 2 + ro + (cp - start) * 2;
        const g = u16(gi); return g ? (g + delta) & 0xffff : 0;
      }
    }
    return 0;
  };
  // Hostile/truncated cmap tables must not throw out of render: a glyph
  // lookup past EOF is simply .notdef.
  const gid = (cp: number): number => {
    try { return gidRaw(cp); } catch { return 0; }
  };
  return { bytes, unitsPerEm, numGlyphs, advance, gid };
}

// --- PDF assembly ---
const enc = new TextEncoder();
const fmt = (n: number) => {
  if (!Number.isFinite(n)) return '0';
  const s = n.toFixed(2).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};
const finiteOr = (n: number, d: number) => Number.isFinite(n) ? n : d;
const utf16beHex = (s: string) => {
  let h = 'FEFF';
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${h}>`;
};
/** Codepoint as ToUnicode target: UTF-16BE hex (surrogate pair above BMP). */
const cpHex = (cp: number) => cp <= 0xffff
  ? cp.toString(16).padStart(4, '0').toUpperCase()
  : [...String.fromCodePoint(cp)].map(c => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('');
/** bfchar blocks are capped at 100 entries by the CMap spec. */
const bfcharBlocks = (pairs: string[]) => {
  const out: string[] = [];
  for (let i = 0; i < pairs.length; i += 100) {
    const chunk = pairs.slice(i, i + 100);
    out.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`);
  }
  return out.join('\n');
};

type Style = 'regular' | 'bold' | 'italic';
export interface EmphasisRun { text: string; bold: boolean; italic: boolean; underline: boolean; }
/** Parse Fountain emphasis (**bold**, *italic*, ***both***, _underline_,
 *  nesting, \* \_ \\ escapes) into styled runs. Unclosed markers stay
 *  literal only when they cannot pair (a lone * in "2 * 3" prints as-is
 *  because the closing marker search requires non-space content). */
export function parseEmphasis(t: string): EmphasisRun[] {
  // Single shared implementation (docx.ts): snake_case and "2 * 3 * 4"
  // stay literal, ***bold-italic*** and nesting work everywhere.
  const runs = parseEmphasisShared(t);
  return runs.length ? runs
    : [{ text: '', bold: false, italic: false, underline: false }];
}
export const stripEmphasis = (t: string) => parseEmphasis(t).map(r => r.text).join('');
const styleOf = (d: DrawText): Style =>
  d.font.endsWith('Bold') ? 'bold' : d.font.endsWith('Italic') ? 'italic' : 'regular';
const BASE14: Record<Style, string> =
  { regular: 'Courier', bold: 'Courier-Bold', italic: 'Courier-Oblique' };

export function renderPdfWithReport(layout: PdfLayout, opts: PdfWriterOptions = {}): PdfReport {
  const warnings: string[] = [];
  // Collect charset for the custom simple-font encoding.
  const codeOf = new Map<string, number>();
  let nextCode = 128;
  const allText: string[] = [];
  for (const p of layout.pages) for (const d of p.draw) allText.push(stripEmphasis(d.text));
  if (layout.watermark) allText.push(layout.watermark.text);
  for (const t of allText) for (const ch of t) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 32 && cp <= 126) { if (!codeOf.has(ch)) codeOf.set(ch, cp); continue; }
    if (codeOf.has(ch)) continue;
    if (nextCode > 255) {
      warnings.push(`character ${JSON.stringify(ch)} (U+${cp.toString(16)}) dropped: simple-font encoding full; embed a TTF font`);
      codeOf.set(ch, 63); // '?'
    } else codeOf.set(ch, nextCode++);
  }
  const differences = [...codeOf.entries()].filter(([, c]) => c >= 128)
    .sort((a, b) => a[1] - b[1]);
  const diffStr = differences.length
    ? ` /Differences [${differences.map(([ch, c]) => `${c} /${glyphName(ch)}`).join(' ')}]` : '';
  const bfcharByCode = new Map<number, string>();
  for (const [ch, c] of [...codeOf.entries()].sort((a, b) => a[1] - b[1]))
    if (!bfcharByCode.has(c) || ch === '?') bfcharByCode.set(c, ch);
  const bfchar = [...bfcharByCode.entries()].sort((a, b) => a[0] - b[0])
    .map(([c, ch]) => `<${c.toString(16).padStart(2, '0').toUpperCase()}> <${cpHex(ch.codePointAt(0)!)}>`);
  const toUnicodeSimple =
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<00> <FF>\nendcodespacerange\n' +
    `${bfcharBlocks(bfchar)}\n` +
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';

  // Object pool: reserve ids, fill bodies (string = latin1-ish text, or bytes).
  const objects: (Uint8Array | string)[] = [];
  const addObj = (body: Uint8Array | string) => { objects.push(body); return objects.length; };
  const streamObj = (dict: string, data: Uint8Array | string) => {
    let bytes = typeof data === 'string' ? enc.encode(data) : data;
    let filter = '';
    if (opts.compress !== false && bytes.length > 64) {
      const deflated = deflateSync(bytes, { level: 9 });
      if (deflated.length < bytes.length) { bytes = deflated; filter = ' /Filter /FlateDecode'; }
    }
    const head = enc.encode(`<< ${dict}${filter} /Length ${bytes.length} >>\nstream\n`);
    const tail = enc.encode('\nendstream');
    const out = new Uint8Array(head.length + bytes.length + tail.length);
    out.set(head); out.set(bytes, head.length); out.set(tail, head.length + bytes.length);
    return addObj(out);
  };

  const toUniId = streamObj('', toUnicodeSimple);
  const encodingId = addObj(`<< /Type /Encoding /BaseEncoding /WinAnsiEncoding${diffStr} >>`);

  // Fonts per style: embedded TTF (Type0) or base-14 simple font.
  const fontRef: Record<Style, number> = {} as Record<Style, number>;
  const ttf: Partial<Record<Style, TtfFont>> = {};
  const cidOf: Partial<Record<Style, Map<string, number>>> = {};
  const embeddedFonts: string[] = [];
  const embeddedFontBytes: PdfReport['embeddedFontBytes'] = {};
  const usedChars: Record<Style, Set<string>> = { regular: new Set(), bold: new Set(), italic: new Set() };
  // Emphasis runs may switch style mid-line; collect glyphs per drawn style.
  // (No bold-italic face in the 3-style model: bold wins over italic.)
  const runStyle = (base: Style, run: EmphasisRun): Style =>
    run.bold || base === 'bold' ? 'bold' : run.italic || base === 'italic' ? 'italic' : 'regular';
  for (const p of layout.pages) for (const d of p.draw)
    for (const run of parseEmphasis(d.text))
      for (const ch of run.text) usedChars[runStyle(styleOf(d), run)].add(ch);
  if (layout.watermark) for (const ch of layout.watermark.text) usedChars.bold.add(ch);

  for (const style of ['regular', 'bold', 'italic'] as Style[]) {
    const fontBytes = usedChars[style].size ? opts.fonts?.[style] : undefined;
    let parsedFont: TtfFont | null = null;
    if (fontBytes) {
      try { parsedFont = parseTtf(fontBytes); }
      catch (e) {
        warnings.push(`embedded ${style} font unusable (${(e as Error).message}); falling back to base-14 Courier`);
      }
    }
    if (fontBytes && parsedFont) {
      const f = parsedFont; ttf[style] = f; embeddedFonts.push(style);
      let name = `Scenarist-${style}`;
      // Subset to used glyphs; CID in content = new (subset) GID.
      let embedBytes = fontBytes;
      const cidMap = new Map<string, number>();
      if (opts.subsetFonts !== false) {
        try {
          const sub = subsetTtf(fontBytes,
            [...usedChars[style]].map(ch => ch.codePointAt(0)!));
          embedBytes = sub.bytes;
          name = `${{ regular: 'SCNREG', bold: 'SCNBOL', italic: 'SCNITA' }[style]}+${name}`;
          for (const ch of usedChars[style])
            cidMap.set(ch, sub.codepointToGid.get(ch.codePointAt(0)!) ?? 0);
        } catch (e) {
          warnings.push(`font subsetting failed for ${style} (${(e as Error).message}); embedding whole font`);
        }
      }
      if (!cidMap.size)
        for (const ch of usedChars[style]) cidMap.set(ch, f.gid(ch.codePointAt(0)!));
      cidOf[style] = cidMap;
      embeddedFontBytes[style] = embedBytes.length;
      const fontFileId = streamObj(`/Length1 ${embedBytes.length}`, embedBytes);
      const descriptorId = addObj(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 ` +
        `/FontBBox [-100 -300 1100 900] /Ascent 800 /Descent -200 /CapHeight 700 ` +
        `/StemV 80 /ItalicAngle 0 /FontFile2 ${fontFileId} 0 R >>`);
      // ToUnicode for used glyphs: GID -> codepoint (extraction correctness).
      const pairByGid = new Map<number, string>();
      for (const ch of usedChars[style]) {
        const gid = cidMap.get(ch) ?? 0;
        if (!gid && ch !== ' ') warnings.push(`glyph missing in embedded ${style} font: ${JSON.stringify(ch)}`);
        if (!pairByGid.has(gid) || ch === ' ')
          pairByGid.set(gid,
            `<${gid.toString(16).padStart(4, '0').toUpperCase()}> <${cpHex(ch.codePointAt(0)!)}>`);
      }
      const pairs = [...pairByGid.values()];
      const tuId = streamObj('',
        '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
        '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
        '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
        `${bfcharBlocks(pairs)}\n` +
        'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n');
      const widths = [...usedChars[style]]
        .map(ch => [cidMap.get(ch) ?? 0, f.advance(f.gid(ch.codePointAt(0)!))] as const)
        .filter(([g], i, a) => a.findIndex(([x]) => x === g) === i).sort((a, b) => a[0] - b[0])
        .map(([g, w]) => `${g} [${fmt(w)}]`).join(' ');
      const descendantId = addObj(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${descriptorId} 0 R /DW 600 /W [${widths}] /CIDToGIDMap /Identity >>`);
      fontRef[style] = addObj(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H ` +
        `/DescendantFonts [${descendantId} 0 R] /ToUnicode ${tuId} 0 R >>`);
    } else {
      fontRef[style] = addObj(
        `<< /Type /Font /Subtype /Type1 /BaseFont /${BASE14[style]} ` +
        `/Encoding ${encodingId} 0 R /ToUnicode ${toUniId} 0 R >>`);
    }
  }
  const gsId = layout.watermark
    ? addObj(`<< /Type /ExtGState /ca ${fmt(Math.min(1, Math.max(0, finiteOr(layout.watermark.opacity, 0.15))))} /CA ${fmt(Math.min(1, Math.max(0, finiteOr(layout.watermark.opacity, 0.15))))} >>`)
    : 0;

  const textWidth = (text: string, style: Style, size: number) => {
    const f = ttf[style];
    if (!f) return text.length * size * 0.6; // Courier advance
    let w = 0; for (const ch of text) w += f.advance(f.gid(ch.codePointAt(0)!));
    return w / 1000 * size;
  };
  const showText = (text: string, style: Style): string => {
    const f = ttf[style];
    if (f) {
      let hex = '';
      for (const ch of text)
        hex += (cidOf[style]?.get(ch) ?? f.gid(ch.codePointAt(0)!))
          .toString(16).padStart(4, '0').toUpperCase();
      return `<${hex}> Tj`;
    }
    let lit = '';
    for (const ch of text) {
      const c = codeOf.get(ch) ?? 63;
      lit += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c)
        : c >= 128 ? '\\' + c.toString(8).padStart(3, '0')
        : String.fromCharCode(c);
    }
    return `(${lit}) Tj`;
  };
  const FONT_KEY: Record<Style, string> = { regular: 'F1', bold: 'F2', italic: 'F3' };

  const pageIds: number[] = [];
  const pagesIdPlaceholder = 0; // patched below via forward reference trick
  void pagesIdPlaceholder;
  // Reserve Pages object id first so Page objects can reference it.
  const pagesId = addObj(''); // filled after page ids known

  const pagesToRender = layout.pages.length ? layout.pages
    : [{ number: 1, label: '1', widthPt: 612, heightPt: 792,
         background: 'white' as const, draw: [] }];
  for (const rawPage of pagesToRender) {
    const page = { ...rawPage,
      widthPt: Number.isFinite(rawPage.widthPt) && rawPage.widthPt > 0
        ? rawPage.widthPt : 612,
      heightPt: Number.isFinite(rawPage.heightPt) && rawPage.heightPt > 0
        ? rawPage.heightPt : 792 };
    const ops: string[] = [];
    const bg = (Object.prototype.hasOwnProperty.call(REVISION_BG, page.background)
      ? REVISION_BG[page.background] : undefined) ?? REVISION_BG.white;
    if (page.background !== 'white')
      ops.push(`${fmt(bg[0])} ${fmt(bg[1])} ${fmt(bg[2])} rg 0 0 ${fmt(page.widthPt)} ${fmt(page.heightPt)} re f`);
    if (layout.watermark) {
      const wm = layout.watermark, size = 44;
      const w = textWidth(wm.text, 'bold', size);
      const rad = finiteOr(wm.angleDeg, 0) * Math.PI / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const cx = page.widthPt / 2, cy = page.heightPt / 2;
      // Rotate about centre, offset by half text width along rotated axis.
      const tx = cx - cos * w / 2, ty = cy - sin * w / 2;
      ops.push(`q /GS1 gs 0.55 g BT /F2 ${size} Tf ` +
        `${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(tx)} ${fmt(ty)} Tm ` +
        `${showText(wm.text, 'bold')} ET Q`);
    }
    ops.push('0 g');
    for (const d of page.draw) {
      if (!d.text) continue;
      const base = styleOf(d);
      const runs = parseEmphasis(d.text).filter(r => r.text);
      const sizePt = Number.isFinite(d.sizePt) && d.sizePt > 0 ? d.sizePt : 12;
      const widths = runs.map(r => textWidth(r.text, runStyle(base, r), sizePt));
      const w = widths.reduce((a, b) => a + b, 0);
      const xPt = finiteOr(d.xPt, 0);
      let x = d.align === 'center' ? xPt - w / 2
        : d.align === 'right' ? xPt - w : xPt;
      const y = page.heightPt - finiteOr(d.yPt, 0);
      runs.forEach((run, ri) => {
        const style = runStyle(base, run);
        ops.push(`BT /${FONT_KEY[style]} ${fmt(sizePt)} Tf ${fmt(x)} ${fmt(y)} Td ${showText(run.text, style)} ET`);
        if (run.underline) {
          const uy = y - sizePt * 0.14;
          ops.push(`q ${fmt(Math.max(0.5, sizePt / 16))} w ` +
            `${fmt(x)} ${fmt(uy)} m ${fmt(x + widths[ri])} ${fmt(uy)} l S Q`);
        }
        x += widths[ri];
      });
    }
    const contentId = streamObj('', ops.join('\n') + '\n');
    const resources =
      `<< /Font << /F1 ${fontRef.regular} 0 R /F2 ${fontRef.bold} 0 R /F3 ${fontRef.italic} 0 R >>` +
      (gsId ? ` /ExtGState << /GS1 ${gsId} 0 R >>` : '') + ' >>';
    pageIds.push(addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R ` +
      `/MediaBox [0 0 ${fmt(page.widthPt)} ${fmt(page.heightPt)}] ` +
      `/Resources ${resources} /Contents ${contentId} 0 R >>`));
  }
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const infoId = addObj(
    `<< /Title ${utf16beHex(opts.title ?? 'Screenplay')} ` +
    `/Author ${utf16beHex(opts.author ?? '')} /Producer (Scenarist) /Creator (Scenarist) >>`);

  // Serialize with exact xref offsets.
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(bytes); length += bytes.length;
  };
  push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets[i] = length;
    push(`${i + 1} 0 obj\n`); push(body); push('\nendobj\n');
  });
  const xrefAt = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\n` +
    `startxref\n${xrefAt}\n%%EOF\n`;
  push(xref);
  const bytes = new Uint8Array(length);
  let pos = 0;
  for (const c of chunks) { bytes.set(c, pos); pos += c.length; }
  return { bytes, warnings, embeddedFonts, embeddedFontBytes };
}

export function renderPdf(layout: PdfLayout, opts: PdfWriterOptions = {}): Uint8Array {
  return renderPdfWithReport(layout, opts).bytes;
}

/** Structural validator: header, xref offsets point at objects, trailer, EOF. */
export function validatePdf(bytes: Uint8Array): { ok: boolean; errors: string[]; objects: number } {
  const errors: string[] = [];
  const text = new TextDecoder('latin1').decode(bytes);
  if (!text.startsWith('%PDF-')) errors.push('missing %PDF- header');
  if (!text.trimEnd().endsWith('%%EOF')) errors.push('missing %%EOF');
  const sx = text.match(/startxref\s+(\d+)\s+%%EOF/);
  if (!sx) { errors.push('missing startxref'); return { ok: false, errors, objects: 0 }; }
  const xrefAt = +sx[1];
  if (!text.startsWith('xref', xrefAt)) errors.push(`startxref ${xrefAt} does not point at xref`);
  const head = text.slice(xrefAt).match(/^xref\s+0\s+(\d+)\s+/);
  if (!head) { errors.push('malformed xref header'); return { ok: false, errors, objects: 0 }; }
  const count = +head[1];
  const entries = text.slice(xrefAt + head[0].length).split('\n').slice(0, count);
  let objects = 0;
  entries.forEach((line, i) => {
    const m = line.match(/^(\d{10}) 00000 n/);
    if (i === 0 || !m) return;
    objects++;
    if (!text.startsWith(`${i} 0 obj`, +m[1]))
      errors.push(`xref offset for object ${i} points at ${JSON.stringify(text.slice(+m[1], +m[1] + 16))}`);
  });
  // Dictionary-level checks run outside stream bodies: compressed/binary
  // stream bytes can legitimately contain the byte sequences NaN/Infinity
  // or /Count-like patterns.
  const dictText = text.replace(/stream\r?\n[\s\S]*?\r?\nendstream/g, 'stream endstream');
  if (!/\/Type\s*\/Catalog/.test(dictText)) errors.push('no Catalog');
  if (!/\/Type\s*\/Pages/.test(dictText)) errors.push('no Pages');
  const countMatch = dictText.match(/\/Count\s+(\d+)/);
  if (!countMatch || +countMatch[1] === 0 || !/\/Type\s*\/Page(?!s)/.test(dictText))
    errors.push('zero pages');
  if (/\bNaN\b|\bInfinity\b/.test(dictText))
    errors.push('contains NaN/Infinity numeric values');
  return { ok: errors.length === 0, errors, objects };
}
