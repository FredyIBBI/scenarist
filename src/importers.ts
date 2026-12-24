// Import parsers for foreign screenplay formats. Every importer returns
// { document?, nodes, warnings } and NEVER throws: malformed input degrades
// to warnings + whatever could be recovered, so the UI can show the user
// exactly what was lost instead of crashing on a corrupt file.
//
// Formats:
//  - .highland  ZIP containing a .fountain (Highland 2 bundle)
//  - .celtx     ZIP containing script.html / script.xml (Celtx project)
//  - .fadein    ZIP containing document.xml (Fade In; XML paragraph types
//               modelled on FDX, parsed best-effort)
//  - .txt       plain-text screenplay heuristic (indentation + caps cues),
//               falling back to the Fountain parser when it looks like Fountain
//  - .html      exported HTML screenplays (class-based or plain <p> flow)
import { inflateRawSync } from 'node:zlib';
import type { ScriptDocument, ScriptNode } from './types.ts';
import { parseFountain } from './fountain.ts';
import { parseFdx, unescapeXml } from './fdx.ts';
import { isSceneHeadingText } from './keymap.ts';

export interface ImportResult {
  format: 'highland' | 'celtx' | 'fadein' | 'txt' | 'html' | 'unknown';
  document?: ScriptDocument;
  nodes: ScriptNode[];
  warnings: string[];
}

// --- Minimal ZIP reader (stored + deflate), central-directory based ---
export interface ZipEntry { name: string; data: Uint8Array; }
/** Zip-bomb guard: entries inflating past this are skipped with a warning
 *  (a 50KB bundle of deflated zeros otherwise expands without bound). */
export const MAX_IMPORT_ENTRY_BYTES = 64 * 1024 * 1024;
export const MAX_IMPORT_TOTAL_BYTES = 128 * 1024 * 1024;
const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
  let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c;
});
const crc32Of = (data: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function readZip(bytes: Uint8Array): { entries: ZipEntry[]; warnings: string[] } {
  const warnings: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Find End Of Central Directory record (scan last 64KB for signature).
  let eocd = -1;
  // A zip comment may contain the EOCD signature: accept a candidate
  // only when its comment length lands exactly at EOF and its
  // central directory ends where the record starts.
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) !== 0x06054b50) continue;
    if (i + 22 + dv.getUint16(i + 20, true) !== bytes.length) continue;
    if (dv.getUint32(i + 16, true) + dv.getUint32(i + 12, true) > i) continue;
    eocd = i; break;
  }
  if (eocd < 0) return { entries: [], warnings: ['not a ZIP file (no end-of-central-directory)'] };
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const dec = new TextDecoder();
  let totalInflated = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) {
      warnings.push(`central directory truncated at entry ${n}`); break;
    }
    const method = dv.getUint16(off + 10, true);
    const compSize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commentLen = dv.getUint16(off + 32, true);
    const localOff = dv.getUint32(off + 42, true);
    const name = dec.decode(bytes.slice(off + 46, off + 46 + nameLen));
    const expectedCrc = dv.getUint32(off + 16, true);
    off += 46 + nameLen + extraLen + commentLen;
    // macOS resource-fork sidecars are never the script.
    if (name.startsWith('__MACOSX/') || /(^|\/)\._/.test(name)) continue;
    try {
      if (dv.getUint32(localOff, true) !== 0x04034b50) {
        warnings.push(`entry ${name}: bad local header, skipped`); continue;
      }
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const comp = bytes.slice(dataStart, dataStart + compSize);
      if (comp.length < compSize) {
        warnings.push(`entry ${name}: truncated (expected ${compSize} compressed bytes, found ${comp.length}), skipped`);
        continue;
      }
      if (totalInflated >= MAX_IMPORT_TOTAL_BYTES) {
        warnings.push(`entry ${name}: archive uncompressed-size limit reached, skipped`);
        continue;
      }
      const declaredSize = dv.getUint32(off - 46 - nameLen - extraLen - commentLen + 24, true);
      if (declaredSize > MAX_IMPORT_ENTRY_BYTES
          || totalInflated + declaredSize > MAX_IMPORT_TOTAL_BYTES) {
        warnings.push(`entry ${name}: uncompressed size ${declaredSize} exceeds archive limits, skipped`);
        continue;
      }
      let data: Uint8Array;
      if (method === 0) {
        if (comp.length > MAX_IMPORT_ENTRY_BYTES) {
          warnings.push(`entry ${name}: exceeds ${MAX_IMPORT_ENTRY_BYTES}-byte limit (possible zip bomb), skipped`);
          continue;
        }
        data = comp;
      } else if (method === 8) {
        data = inflateRawSync(comp, { maxOutputLength: MAX_IMPORT_ENTRY_BYTES });
      } else {
        warnings.push(`entry ${name}: unsupported compression method ${method}, skipped`);
        continue;
      }
      if (crc32Of(data) !== expectedCrc) {
        warnings.push(`entry ${name}: CRC mismatch (corrupt), skipped`);
        continue;
      }
      if (totalInflated + data.length > MAX_IMPORT_TOTAL_BYTES) {
        warnings.push(`entry ${name}: archive uncompressed-size limit reached, skipped`);
        continue;
      }
      totalInflated += data.length;
      entries.push({ name, data });
    } catch (e) {
      warnings.push(`entry ${name}: inflate failed (${(e as Error).message}), skipped`);
    }
  }
  return { entries, warnings };
}

/** Build a stored-method ZIP (fixtures, .highland export, tests). */
export function writeZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const crcTable = Array.from({ length: 256 }, (_, i) => {
    let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c;
  });
  const crc32 = (data: Uint8Array) => {
    let c = 0xffffffff;
    for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  if (entries.length > 0xffff) throw new Error('too many zip entries');
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crc32(e.data);
    if (name.length > 0xffff) throw new Error(`zip entry name too long: ${e.name.slice(0, 64)}…`);
    if (e.data.length >= 0xffffffff) throw new Error(`zip entry too large: ${e.name}`);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, e.data.length, true); local.setUint32(22, e.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, e.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, e.data.length, true); cen.setUint32(24, e.data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + e.data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true); eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, centralSize, true); eocd.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let pos = 0; for (const c of all) { out.set(c, pos); pos += c.length; }
  return out;
}

const dec = new TextDecoder();
const fail = (format: ImportResult['format'], warnings: string[]): ImportResult =>
  ({ format, nodes: [], warnings });

export function importHighland(bytes: Uint8Array): ImportResult {
  try {
    const { entries, warnings } = readZip(bytes);
    const fountain = entries.find(e => /\.fountain$/i.test(e.name))
      ?? entries.find(e => /\.(txt|md)$/i.test(e.name) && !e.name.startsWith('__MACOSX'));
    if (!fountain) return fail('highland',
      [...warnings, 'no .fountain inside .highland bundle; entries: ' +
        (entries.map(e => e.name).join(', ') || '(none)')]);
    const document = parseFountain(dec.decode(fountain.data));
    return { format: 'highland', document, nodes: document.nodes, warnings };
  } catch (e) { return fail('highland', [`import failed: ${(e as Error).message}`]); }
}

export function importFadein(bytes: Uint8Array): ImportResult {
  try {
    const { entries, warnings } = readZip(bytes);
    const docEntry = entries.find(e => /document\.xml$/i.test(e.name))
      ?? entries.find(e => /\.xml$/i.test(e.name));
    if (!docEntry) return fail('fadein', [...warnings, 'no document.xml inside .fadein bundle']);
    const xml = dec.decode(docEntry.data);
    // Fade In XML uses FDX-like paragraph typing; reuse the FDX parser,
    // normalising its element/attribute spellings first (best-effort).
    const normalised = xml
      .replace(/<paragraph\b/g, '<Paragraph').replace(/<\/paragraph>/g, '</Paragraph>')
      .replace(/<text\b/g, '<Text').replace(/<\/text>/g, '</Text>')
      .replace(/\btype="/g, 'Type="').replace(/\bstyle="/g, 'Style="');
    const wrapped = /<Content>/.test(normalised) ? normalised
      : `<FinalDraft><Content>${normalised.replace(/^<\?xml[^>]*\?>/, '')
          .replace(/<\/?(fadein|document|script)[^>]*>/gi, '')}</Content></FinalDraft>`;
    const document = parseFdx(wrapped);
    if (document.warnings?.length) warnings.push(...document.warnings);
    else if (!document.nodes.length) warnings.push('document.xml parsed but produced no script blocks');
    return { format: 'fadein', document, nodes: document.nodes, warnings };
  } catch (e) { return fail('fadein', [`import failed: ${(e as Error).message}`]); }
}

/** Linear tag stripper. The regex form (/<[^>]+>/g) is quadratic on
 *  hostile input like '<<<<…' with no '>' (each '<' rescans to EOF).
 *  Semantics match: <br> becomes a newline, other <...> spans vanish,
 *  a '<' with no closing '>' (or '<>') stays literal. */
const stripTags = (html: string): string => {
  let out = '', i = 0;
  for (;;) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out += html.slice(i); break; }
    const gt = html.indexOf('>', lt + 1);
    if (gt < 0) { out += html.slice(i); break; }
    if (gt === lt + 1) { out += html.slice(i, gt + 1); i = gt + 1; continue; }
    out += html.slice(i, lt);
    if (/^br\s*\/?$/i.test(html.slice(lt + 1, gt))) out += '\n';
    i = gt + 1;
  }
  return decodeHtmlEntities(out).replace(/[ \t]+\n/g, '\n').trim();
};
const HTML_ENTITIES: Record<string, string> = Object.assign(Object.create(null), {
  nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®',
  trade: '™', deg: '°', middot: '·', bull: '•', eacute: 'é', egrave: 'è',
  agrave: 'à', ccedil: 'ç', icirc: 'î', acirc: 'â', atilde: 'ã', otilde: 'õ',
  szlig: 'ß', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü',
  shy: '', zwsp: '', Tab: '\t', NewLine: '\n',
});
/** HTML entity decode: named (common set), decimal and hex numeric. */
export function decodeHtmlEntities(text: string): string {
  return unescapeXml(text).replace(
    /&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);/g, (whole, body: string) => {
      if (body[0] === '#') {
        const cp = body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff
          && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '�';
      }
      return HTML_ENTITIES[body] ?? whole;
    });
}

/** Find <p|div|h1-h6 ...>inner</same> blocks in linear time. The regex
 *  form (/<(p|div|h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/gi) is quadratic on
 *  many unclosed block tags (each open rescans to EOF for its close).
 *  Close-tag positions are precomputed per tag name; each open then
 *  binary-searches its first close. Semantics match the regex: first
 *  close of the same name ends the block, matches don't overlap. */
function htmlBlocks(html: string): { attrs: string; inner: string }[] {
  const closes = new Map<string, number[]>();
  for (const m of html.matchAll(/<\/(p|div|h[1-6])>/gi)) {
    const name = m[1].toLowerCase();
    const positions = closes.get(name) ?? [];
    positions.push(m.index);
    closes.set(name, positions);
  }
  const blocks: { attrs: string; inner: string }[] = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    const nameMatch = /^(p|div|h[1-6])(?![a-z0-9_])/i.exec(html.slice(lt + 1, lt + 5));
    if (!nameMatch) { i = lt + 1; continue; }
    const name = nameMatch[1].toLowerCase();
    const gt = html.indexOf('>', lt + 1);
    if (gt < 0) break;
    const positions = closes.get(name) ?? [];
    // First close at or after gt+1 (binary search).
    let lo = 0, hi = positions.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (positions[mid] < gt + 1) lo = mid + 1; else hi = mid;
    }
    if (lo >= positions.length) { i = gt + 1; continue; } // unclosed: skip open
    const closeAt = positions[lo];
    blocks.push({
      attrs: html.slice(lt + 1 + name.length, gt),
      inner: html.slice(gt + 1, closeAt),
    });
    i = closeAt + name.length + 3; // past </name>
  }
  return blocks;
}

export function importHtml(htmlIn: string): ImportResult {
  try {
    const html = htmlIn.replace(/^\uFEFF/, '');
    const warnings: string[] = [];
    let c = 0; const id = () => `n${++c}`;
    const nodes: ScriptNode[] = [];
    // Class-based exports (Celtx/Final Draft HTML): class names carry the kind.
    const CLASS_KIND: [RegExp, ScriptNode['kind']][] = [
      [/scene|slug/i, 'sceneHeading'], [/character|cue/i, 'character'],
      [/parenthetical|wryly/i, 'parenthetical'], [/dialog/i, 'dialogue'],
      [/transition/i, 'transition'], [/shot/i, 'shot'], [/center/i, 'centered'],
      [/action|description/i, 'action'],
    ];
    const blocks = htmlBlocks(html);
    let classed = 0;
    for (const { attrs, inner } of blocks) {
      const text = stripTags(inner);
      if (!text) continue;
      const cls = attrs.match(/class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
        ?.slice(1).find(v => v !== undefined) ?? '';
      const hit = CLASS_KIND.find(([re]) => re.test(cls));
      if (hit) { classed++; nodes.push({ id: id(), kind: hit[1], text } as ScriptNode); }
      else if (isSceneHeadingText(text))
        nodes.push({ id: id(), kind: 'sceneHeading', text: text.toUpperCase() });
      else nodes.push({ id: id(), kind: 'action', text });
    }
    if (!blocks.length) {
      const text = stripTags(html);
      if (text) return { ...importTxt(text), format: 'html',
        warnings: ['no block elements found; fell back to plain-text heuristic'] };
      return fail('html', ['empty HTML document']);
    }
    if (!classed) warnings.push('no screenplay classes found; kinds inferred from text only');
    return { format: 'html', nodes, warnings };
  } catch (e) { return fail('html', [`import failed: ${(e as Error).message}`]); }
}

export function importCeltx(bytes: Uint8Array): ImportResult {
  try {
    const { entries, warnings } = readZip(bytes);
    const script = entries.find(e => /script\.(html|xml)$/i.test(e.name))
      ?? entries.find(e => /\.(html|xml)$/i.test(e.name) && !/project|rdf/i.test(e.name));
    if (!script) return fail('celtx', [...warnings,
      'no script.html/script.xml inside .celtx bundle; entries: ' +
      (entries.map(e => e.name).join(', ') || '(none)')]);
    const text = dec.decode(script.data);
    const inner = /\.html$/i.test(script.name) || /<html|<body|<p[\s>]/i.test(text)
      ? importHtml(text) : importTxt(stripTags(text));
    return { format: 'celtx', document: inner.document, nodes: inner.nodes,
      warnings: [...warnings, ...inner.warnings] };
  } catch (e) { return fail('celtx', [`import failed: ${(e as Error).message}`]); }
}

export function importTxt(srcIn: string): ImportResult {
  try {
    const src = srcIn.replace(/^\uFEFF/, '');
    const warnings: string[] = [];
    if (!src.trim()) return fail('txt', ['empty text file']);
    // Fountain-looking text parses far better through the Fountain parser.
    if (/^(INT\.|EXT\.|#\s|Title:)/m.test(src) && !/^ {10,}\S/m.test(src)) {
      const document = parseFountain(src);
      return { format: 'txt', document, nodes: document.nodes,
        warnings: ['detected Fountain syntax; parsed as Fountain'] };
    }
    // Fixed-layout screenplay text: kind from indentation + caps.
    let c = 0; const id = () => `n${++c}`;
    const nodes: ScriptNode[] = [];
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    const indent = (s: string) => {
      let w = 0;
      for (const ch of s) {
        if (ch === ' ') w++;
        else if (ch === '\t') w += 8 - (w % 8);
        else break;
      }
      return w;
    };
    const isUpper = (s: string) => /[A-ZĂÂÎȘȚ]/.test(s) && s === s.toUpperCase();
    while (i < lines.length) {
      const raw = lines[i], text = raw.trim(), ind = indent(raw);
      if (!text) { i++; continue; }
      if (isSceneHeadingText(text)) {
        nodes.push({ id: id(), kind: 'sceneHeading', text: text.toUpperCase() }); i++; continue;
      }
      if (isUpper(text) && (text.endsWith('TO:') || text === 'FADE OUT.' || text === 'FADE IN:')) {
        nodes.push({ id: id(), kind: 'transition', text }); i++; continue;
      }
      // Character cue: deeply indented caps, dialogue indented less after it.
      if (ind >= 20 && isUpper(text) && text.length <= 40) {
        nodes.push({ id: id(), kind: 'character', text }); i++;
        while (i < lines.length && lines[i].trim()) {
          const l = lines[i].trim(), li = indent(lines[i]);
          if (l.startsWith('(') && l.endsWith(')'))
            nodes.push({ id: id(), kind: 'parenthetical', text: l });
          else if (li >= 10) nodes.push({ id: id(), kind: 'dialogue', text: l });
          else break;
          i++;
        }
        continue;
      }
      // Action paragraph: gather consecutive low-indent lines.
      const buf = [text]; i++;
      while (i < lines.length && lines[i].trim() && indent(lines[i]) < 20
          && !isSceneHeadingText(lines[i].trim())) buf.push(lines[i++].trim());
      nodes.push({ id: id(), kind: 'action', text: buf.join(' ') });
    }
    if (!nodes.some(n => n.kind === 'sceneHeading'))
      warnings.push('no scene headings recognised; check the source formatting');
    return { format: 'txt', nodes, warnings };
  } catch (e) { return fail('txt', [`import failed: ${(e as Error).message}`]); }
}

/** Dispatch by filename extension; unknown extensions try ZIP then text. */
export function importFile(name: string, bytes: Uint8Array): ImportResult {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  try {
    switch (ext) {
      case 'highland': return importHighland(bytes);
      case 'celtx': return importCeltx(bytes);
      case 'fadein': return importFadein(bytes);
      case 'html': case 'htm': return importHtml(dec.decode(bytes));
      case 'txt': case 'text': return importTxt(dec.decode(bytes));
      case 'fountain': {
        const document = parseFountain(dec.decode(bytes));
        return { format: 'txt', document, nodes: document.nodes, warnings: [] };
      }
      case 'fdx': {
        const document = parseFdx(dec.decode(bytes));
        return { format: 'txt', document, nodes: document.nodes, warnings: document.warnings ?? [] };
      }
      default: {
        if (bytes[0] === 0x50 && bytes[1] === 0x4b) // PK zip magic
          return { ...importHighland(bytes),
            warnings: [`unknown extension .${ext}; tried ZIP bundle import`] };
        const r = importTxt(dec.decode(bytes));
        return { ...r, warnings: [`unknown extension .${ext}; tried plain text`, ...r.warnings] };
      }
    }
  } catch (e) {
    return fail('unknown', [`import failed: ${(e as Error).message}`]);
  }
}
