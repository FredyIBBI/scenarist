// DOCX (OOXML) export — pure, zero dependencies (node:zlib only).
//
// A .docx is a ZIP of XML parts, so this module contains, bottom-up:
//   crc32()        table-driven CRC-32 (IEEE, as ZIP requires)
//   buildZip()     deterministic ZIP writer (store / raw-deflate)
//   unzipEntries() minimal central-directory ZIP reader (for tests/tools)
//   validateDocx() structural validation (EOCD, directory, CRCs, parts)
//   renderDocx()   ScriptDocument -> .docx bytes
// It also exports the shared export geometry (SCREENPLAY_LAYOUT) and the
// Fountain-emphasis parser, which src/rtf.ts reuses so DOCX and RTF can
// never drift apart in indents or emphasis handling.
//
// PAGE GEOMETRY / STYLE MAPPING (single source of truth: pagination.ts)
//   Section margins: top/bottom 1in, left 1.5in, right 1in (industry).
//   Element indents are RELATIVE to those section margins:
//     leftIndent  = (MARGINS[kind].left  - 1.5in) in twips (1in = 1440)
//     rightIndent = (MARGINS[kind].right - 1.0in) in twips
//   Hence, on US Letter (text width 6in = 8640 twips):
//     sceneHeading/action/shot  li 0     ri 0     (abs 1.5in / 1.0in)
//     character                 li 2880  ri 360   (abs 3.5in; 2.0in rel, FD default)
//     parenthetical             li 2160  ri 2880  (abs 3.0in / 3.0in, FD default)
//     dialogue/lyric            li 1440  ri 2160  (abs 2.5in / 2.5in)
//     transition                li 0     ri 0, right-aligned
//     centered                  li 0     ri 0, centred
//   Font Courier New 12pt everywhere; single spacing (line 240, auto);
//   spaceBefore = SPACE_BEFORE[kind] blank lines x 240 twips (12pt each),
//   so sceneHeading 480 (2 lines), most blocks 240, dialogue/
//   parenthetical 0. Scene headings and shots bold + caps display
//   (text itself kept as written), character/transition caps display,
//   lyric italic. A4 uses the same margins/indents, wider/narrower page
//   only via PAGE_SPECS.
//
// SCENE NUMBERS (opts.sceneNumbers, default off): production scripts put
// the number at BOTH margins. The left one is a bold "1.  " prefix; the
// right one is a right-aligned tab stop at the text width + tab + number.
// Caveat: a slugline long enough to wrap pushes the right number onto the
// wrapped line (still right-aligned) — inherent to flowing text.
//
// DUAL DIALOGUE: borderless fixed-layout 2-column table, one cell per
// speaker (character / parenthetical / dialogue paragraphs inside).
//
// NOTES: inline [[...]] and note/section/synopsis nodes are excluded by
// default; opts.includeNotes renders them ([Note: ...] inline, italic
// paragraphs for nodes). Boneyard (/* ... */ and boneyard nodes) is
// deleted material and is never exported.
//
// Header: right-aligned PAGE field + "."; section has titlePg set, so
// page 1 (title page, or first script page) carries no number, per
// convention. Watermark is intentionally not supported (needs VML
// header shapes; skipped rather than half-done).
//
// Determinism: fixed DOS timestamp (1980-01-01), no wall-clock anywhere,
// so rendering the same document twice yields identical bytes.
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { MARGINS, PAGE_SPECS, SPACE_BEFORE } from './pagination.ts';
import { removeDelimitedSpans } from './analytics.ts';
import { cueWithExtension } from './keymap.ts';
import type { ElementKind, ScriptDocument, ScriptNode } from './types.ts';

// ---------------------------------------------------------------- CRC-32
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE 802.3, reflected) as used by ZIP. crc32("123456789") = 0xCBF43926. */
export function crc32(data: Uint8Array | string): number {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- ZIP write
export interface ZipEntry { name: string; data: Uint8Array | string; }

// Fixed timestamp for determinism: 1980-01-01 00:00:00 (DOS epoch).
const DOS_TIME = 0;
const DOS_DATE = ((1980 - 1980) << 9) | (1 << 5) | 1; // 0x0021
const UTF8_FLAG = 0x0800;

/**
 * Deterministic ZIP writer. Each entry is raw-deflated when that is
 * strictly smaller, stored otherwise. UTF-8 filename flag set, no extra
 * fields, no comment, no ZIP64 (entries/archives must stay < 4 GiB —
 * always true for a screenplay).
 */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  if (entries.length > 0xffff)
    throw new Error(`too many zip entries: ${entries.length} (max 65535 without ZIP64)`);
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const push = (b: Uint8Array) => { chunks.push(b); offset += b.length; };

  for (const entry of entries) {
    const name = enc.encode(entry.name);
    if (name.length > 0xffff)
      throw new Error(`zip entry name too long (${name.length} bytes, max 65535): ${entry.name.slice(0, 64)}…`);
    const raw = typeof entry.data === 'string' ? enc.encode(entry.data) : entry.data;
    if (raw.length >= 0xffffffff) throw new Error(`zip entry too large: ${entry.name}`);
    if (offset >= 0xffffffff) throw new Error('zip archive too large (no ZIP64)');
    const crc = crc32(raw);
    let method = 0;
    let stored: Uint8Array = raw;
    if (raw.length > 0) {
      const deflated = deflateRawSync(raw, { level: 9 });
      if (deflated.length < raw.length) { method = 8; stored = deflated; }
    }
    const versionNeeded = method === 8 ? 20 : 10;
    const localOffset = offset;

    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);       // local file header signature
    lh.setUint16(4, versionNeeded, true);
    lh.setUint16(6, UTF8_FLAG, true);
    lh.setUint16(8, method, true);
    lh.setUint16(10, DOS_TIME, true);
    lh.setUint16(12, DOS_DATE, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, stored.length, true);   // compressed size
    lh.setUint32(22, raw.length, true);      // uncompressed size
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, 0, true);               // extra field length
    push(new Uint8Array(lh.buffer));
    push(name);
    push(stored);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);       // central directory signature
    ch.setUint16(4, 20, true);               // version made by
    ch.setUint16(6, versionNeeded, true);
    ch.setUint16(8, UTF8_FLAG, true);
    ch.setUint16(10, method, true);
    ch.setUint16(12, DOS_TIME, true);
    ch.setUint16(14, DOS_DATE, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, stored.length, true);
    ch.setUint32(24, raw.length, true);
    ch.setUint16(28, name.length, true);
    // extra/comment/disk/internal-attrs lengths+values all zero (30..41)
    ch.setUint32(42, localOffset, true);
    central.push(new Uint8Array(ch.buffer), name);
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const c of central) { push(c); cdSize += c.length; }

  const eo = new DataView(new ArrayBuffer(22));
  eo.setUint32(0, 0x06054b50, true);         // end of central directory
  eo.setUint16(8, entries.length, true);     // entries on this disk
  eo.setUint16(10, entries.length, true);    // entries total
  eo.setUint32(12, cdSize, true);
  eo.setUint32(16, cdOffset, true);
  eo.setUint16(20, 0, true);                 // comment length
  push(new Uint8Array(eo.buffer));

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) { out.set(c, pos); pos += c.length; }
  return out;
}

// ---------------------------------------------------------------- ZIP read
interface CentralEntry {
  name: string; method: number; crc: number;
  compressedSize: number; size: number; localOffset: number;
}

function readCentralDirectory(bytes: Uint8Array): CentralEntry[] {
  if (bytes.length < 22) throw new Error('too small to be a ZIP archive');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // EOCD is the last record; scan backwards over a possible comment.
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50 &&
        i + 22 + view.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('end of central directory (EOCD) not found');
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries: CentralEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50)
      throw new Error(`central directory entry ${i} corrupt at offset ${pos}`);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    entries.push({
      name: dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)),
      method: view.getUint16(pos + 10, true),
      crc: view.getUint32(pos + 16, true),
      compressedSize: view.getUint32(pos + 20, true),
      size: view.getUint32(pos + 24, true),
      localOffset: view.getUint32(pos + 42, true),
    });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Zip-bomb guard: no screenplay part inflates past this. A 50KB archive
 *  of deflated zeros otherwise expands to gigabytes in memory. */
export const MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 128 * 1024 * 1024;

function extractEntry(bytes: Uint8Array, e: CentralEntry): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const p = e.localOffset;
  if (p + 30 > bytes.length || view.getUint32(p, true) !== 0x04034b50)
    throw new Error(`local header for ${e.name} corrupt at offset ${p}`);
  const nameLen = view.getUint16(p + 26, true);
  const extraLen = view.getUint16(p + 28, true);
  const start = p + 30 + nameLen + extraLen;
  const comp = bytes.subarray(start, start + e.compressedSize);
  if (comp.length !== e.compressedSize) throw new Error(`entry ${e.name} truncated`);
  if (e.size > MAX_ZIP_ENTRY_BYTES)
    throw new Error(`entry ${e.name}: uncompressed size ${e.size} exceeds ${MAX_ZIP_ENTRY_BYTES}-byte limit (possible zip bomb)`);
  let data: Uint8Array;
  if (e.method === 0) data = new Uint8Array(comp);
  else if (e.method === 8)
    data = inflateRawSync(comp, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
  else throw new Error(`entry ${e.name}: unsupported compression method ${e.method}`);
  if (data.length !== e.size)
    throw new Error(`entry ${e.name}: size ${data.length} != directory size ${e.size}`);
  if (crc32(data) !== e.crc)
    throw new Error(`entry ${e.name}: CRC mismatch (corrupt)`);
  return data;
}

/** Minimal ZIP reader (central-directory based; store + deflate). */
export function unzipEntries(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (const e of readCentralDirectory(bytes)) {
    total += e.size;
    if (total > MAX_ZIP_TOTAL_BYTES)
      throw new Error(`archive uncompressed size exceeds ${MAX_ZIP_TOTAL_BYTES}-byte limit (possible zip bomb)`);
    out.set(e.name, extractEntry(bytes, e));
  }
  return out;
}

// ------------------------------------------------------- shared export model
export interface ElementLayout {
  leftTwips: number; rightTwips: number; spaceBeforeTwips: number;
  alignment: 'left' | 'center' | 'right';
  bold: boolean; italic: boolean; caps: boolean; underline: boolean;
}
const twips = (inches: number) => Math.round(inches * 1440);
export const SECTION_MARGIN_TWIPS = { top: 1440, bottom: 1440, left: 2160, right: 1440, header: 720, footer: 720 };

function layoutFor(kind: ElementKind): ElementLayout {
  const m = (Object.prototype.hasOwnProperty.call(MARGINS, kind)
    ? MARGINS[kind] : undefined) ?? { left: 1.5, right: 1.0 };
  return {
    leftTwips: twips(m.left - 1.5),
    rightTwips: twips(m.right - 1.0),
    spaceBeforeTwips: ((Object.prototype.hasOwnProperty.call(SPACE_BEFORE, kind)
      ? SPACE_BEFORE[kind] : undefined) ?? 1) * 240,
    alignment: kind === 'centered' ? 'center' : kind === 'transition' ? 'right' : 'left',
    bold: kind === 'sceneHeading' || kind === 'shot' || kind === 'section',
    italic: kind === 'lyric' || kind === 'synopsis' || kind === 'note',
    caps: kind === 'sceneHeading' || kind === 'shot' ||
          kind === 'character' || kind === 'transition',
    underline: kind === 'section',
  };
}
/** Per-element layout for DOCX/RTF, derived from pagination MARGINS. */
export const SCREENPLAY_LAYOUT: Record<ElementKind, ElementLayout> = Object.fromEntries(
  (['sceneHeading', 'action', 'character', 'parenthetical', 'dialogue',
    'dualDialogue', 'transition', 'shot', 'centered', 'lyric',
    'section', 'synopsis', 'pageBreak', 'note', 'boneyard'] as ElementKind[])
    .map(k => [k, layoutFor(k)]),
) as Record<ElementKind, ElementLayout>;

export interface EmphasisRun { text: string; bold: boolean; italic: boolean; underline: boolean; }

/**
 * Fountain emphasis -> runs: **bold**, *italic*, _underline_, ***both***,
 * nestable (**bold *italic* bold**). A marker with no closing partner, an
 * intraword underscore (snake_case), or a marker hugging whitespace
 * ("2 * 3 * 4") stays literal. \* \_ \\ are literal escapes.
 */
export function parseEmphasis(text: string): EmphasisRun[] {
  const runs: EmphasisRun[] = [];
  let bold = false, italic = false, underline = false;
  let buf = '';
  const flush = () => {
    if (!buf) return;
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic && last.underline === underline)
      last.text += buf;
    else runs.push({ text: buf, bold, italic, underline });
    buf = '';
  };
  const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length && '*_\\'.includes(text[i + 1])) {
      buf += text[i + 1]; i += 2; continue;
    }
    // Longest marker first: *** (bold+italic), ** (bold), * (italic), _.
    let marker = '';
    if (text.startsWith('***', i)) marker = '***';
    else if (text.startsWith('**', i)) marker = '**';
    else if (c === '*' || c === '_') marker = c;
    if (marker) {
      const active = marker === '***' ? bold && italic
        : marker === '**' ? bold : marker === '*' ? italic : underline;
      const before = text[i - 1], after = text[i + marker.length];
      // Opening must hug following text; closing must hug preceding text.
      // Underscore additionally needs a word boundary on the outer side.
      const boundaryOk = marker !== '_' ||
        (active ? isSpace(after) || /[^\p{L}\p{N}]/u.test(after ?? ' ')
                : isSpace(before) || /[^\p{L}\p{N}]/u.test(before ?? ' '));
      // Underscore runs may legitimately hug spaces inside the run
      // ("_the _" + "_*x*_" from adjacent FDX runs); word-boundary
      // checks above already keep snake_case literal.
      const hugOk = marker === '_' ? true
        : active ? !isSpace(before) : !isSpace(after);
      // An opener without a closer later is literal text, not formatting.
      const hasCloser = active || text.indexOf(marker, i + marker.length) >= 0;
      if (boundaryOk && hugOk && hasCloser) {
        flush();
        if (marker === '***') { bold = !bold; italic = !italic; }
        else if (marker === '**') bold = !bold;
        else if (marker === '*') italic = !italic;
        else underline = !underline;
        i += marker.length;
        continue;
      }
    }
    buf += c; i++;
  }
  flush();
  return runs;
}

/** Strip/keep inline [[notes]] and boneyard spans per export options. */
export function cleanInlineText(text: string, includeNotes: boolean): string {
  // Linear span removal (regex form is quadratic on '[[[[…' with no closer).
  let out = removeDelimitedSpans(text, '/*', '*/', () => ''); // boneyard: never exported
  out = includeNotes
    ? removeDelimitedSpans(out, '[[', ']]', inner => `[Note: ${inner.trim()}]`)
    : removeDelimitedSpans(out, '[[', ']]', () => '');
  // Removing a note can leave double spaces / space-before-punctuation.
  // Collapse spacing left by removed spans, but never rewrite the
  // author's punctuation spacing ("what ?" stays "what ?").
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/** Display text for a node: cleaned, character extension appended. */
export function nodeDisplayText(node: ScriptNode, includeNotes: boolean): string {
  let text = cleanInlineText(node.text, includeNotes);
  if (node.kind === 'character' && node.extension &&
      !text.toUpperCase().endsWith(node.extension.toUpperCase()))
    text = `${text} ${node.extension}`;
  if (node.kind === 'note' && includeNotes) text = `[Note: ${text}]`;
  return text;
}

/** Non-printing nodes (section/synopsis/note) print only with includeNotes. */
export function nodePrints(node: ScriptNode, includeNotes: boolean): boolean {
  if (node.kind === 'boneyard') return false;
  if (node.kind === 'section' || node.kind === 'synopsis' || node.kind === 'note')
    return includeNotes;
  return true;
}

export interface TitlePageLine { text: string; role: 'title' | 'credit' | 'author' | 'source' | 'meta'; }
/** Ordered title-page lines shared by DOCX and RTF (empty if no title page). */
export function titlePageLines(doc: ScriptDocument): TitlePageLine[] {
  const tp = doc.titlePage;
  const lines: TitlePageLine[] = [];
  const add = (text: string | undefined, role: TitlePageLine['role']) => {
    if (text && text.trim()) lines.push({ text: text.trim(), role });
  };
  add(tp.title, 'title');
  add(tp.credit, 'credit');
  add(tp.author, 'author');
  add(tp.source, 'source');
  add(tp.draftDate, 'meta');
  add(tp.contact, 'meta');
  add(tp.copyright, 'meta');
  return lines;
}

// ---------------------------------------------------------------- DOCX write
export interface DocxOptions {
  /** Default true (only if the document has title-page fields). */
  includeTitlePage?: boolean;
  /** Default false. Left prefix + right tab-stop number on sluglines. */
  sceneNumbers?: boolean;
  /** Default false. Inline [[notes]] + note/section/synopsis nodes. */
  includeNotes?: boolean;
}

export function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

const STYLE_ID: Partial<Record<ElementKind, string>> = {
  sceneHeading: 'SpSceneHeading', action: 'SpAction', character: 'SpCharacter',
  parenthetical: 'SpParenthetical', dialogue: 'SpDialogue', transition: 'SpTransition',
  shot: 'SpShot', centered: 'SpCentered', lyric: 'SpLyric',
  section: 'SpSection', synopsis: 'SpSynopsis', note: 'SpNote',
};
const STYLE_NAME: Record<string, string> = {
  SpSceneHeading: 'Scene Heading', SpAction: 'Action', SpCharacter: 'Character',
  SpParenthetical: 'Parenthetical', SpDialogue: 'Dialogue', SpTransition: 'Transition',
  SpShot: 'Shot', SpCentered: 'Centered', SpLyric: 'Lyric',
  SpSection: 'Section', SpSynopsis: 'Synopsis', SpNote: 'Note',
  SpTitlePage: 'Title Page', SpDualCharacter: 'Dual Character',
  SpDualParenthetical: 'Dual Parenthetical', SpDualDialogue: 'Dual Dialogue',
};

function runProps(r: { bold?: boolean; italic?: boolean; underline?: boolean; caps?: boolean }): string {
  let s = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="24"/><w:szCs w:val="24"/>';
  if (r.bold) s += '<w:b/><w:bCs/>';
  if (r.italic) s += '<w:i/><w:iCs/>';
  if (r.caps) s += '<w:caps/>';
  if (r.underline) s += '<w:u w:val="single"/>';
  return `<w:rPr>${s}</w:rPr>`;
}

/** Emphasis runs -> w:r elements; \n becomes w:br, \t becomes w:tab. */
function runsXml(text: string, base: { bold?: boolean; italic?: boolean; underline?: boolean } = {}): string {
  let out = '';
  for (const run of parseEmphasis(text)) {
    const props = runProps({
      bold: base.bold || run.bold, italic: base.italic || run.italic,
      underline: base.underline || run.underline,
    });
    const parts = run.text.split(/(\n|\t)/);
    let inner = '';
    for (const part of parts) {
      if (part === '\n') inner += '<w:br/>';
      else if (part === '\t') inner += '<w:tab/>';
      else if (part) inner += `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`;
    }
    if (inner) out += `<w:r>${props}${inner}</w:r>`;
  }
  return out;
}

function paraXml(styleId: string, innerRuns: string, extraPPr = ''): string {
  return `<w:p><w:pPr><w:pStyle w:val="${styleId}"/>${extraPPr}</w:pPr>${innerRuns}</w:p>`;
}

function stylesXml(): string {
  const jc = (a: string) => a === 'left' ? '' : `<w:jc w:val="${a === 'center' ? 'center' : 'right'}"/>`;
  const style = (id: string, l: ElementLayout, extra = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${STYLE_NAME[id]}"/>` +
    `<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>` +
    `<w:spacing w:before="${l.spaceBeforeTwips}" w:after="0" w:line="240" w:lineRule="auto"/>` +
    `<w:ind w:left="${l.leftTwips}" w:right="${l.rightTwips}"/>${jc(l.alignment)}${extra}</w:pPr>` +
    runProps(l) + `</w:style>`;
  const dualBase: ElementLayout = {
    leftTwips: 0, rightTwips: 360, spaceBeforeTwips: 0, alignment: 'left',
    bold: false, italic: false, caps: false, underline: false,
  };
  let body = '';
  for (const [kind, id] of Object.entries(STYLE_ID) as [ElementKind, string][])
    body += style(id, SCREENPLAY_LAYOUT[kind]);
  body += style('SpTitlePage', { ...dualBase, rightTwips: 0, alignment: 'center' });
  // Dual-dialogue cell styles: indents are relative to the cell, not page.
  body += style('SpDualCharacter', { ...dualBase, leftTwips: 1440, spaceBeforeTwips: 240, caps: true });
  body += style('SpDualParenthetical', { ...dualBase, leftTwips: 720 });
  body += style('SpDualDialogue', dualBase);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>` +
    `<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="ro-RO"/>` +
    `</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>` +
    `<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>` +
    `</w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal">` +
    `<w:name w:val="Normal"/><w:qFormat/><w:pPr>` +
    `<w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>` +
    runProps({}) + `</w:style>` + body + `</w:styles>`;
}

function headerXml(): string {
  // Right-aligned "PAGE." field; titlePg suppresses it on page 1.
  const field =
    `<w:r>${runProps({})}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${runProps({})}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
    `<w:r>${runProps({})}<w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r>${runProps({})}<w:t>1</w:t></w:r>` +
    `<w:r>${runProps({})}<w:fldChar w:fldCharType="end"/></w:r>` +
    `<w:r>${runProps({})}<w:t>.</w:t></w:r>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>` +
    `<w:jc w:val="right"/></w:pPr>${field}</w:p></w:hdr>`;
}

function dualTableXml(node: Extract<ScriptNode, { kind: 'dualDialogue' }>,
                      textWidthTwips: number, includeNotes: boolean): string {
  const col = Math.floor(textWidthTwips / 2);
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(b => `<w:${b} w:val="nil" w:sz="0" w:space="0" w:color="auto"/>`).join('');
  const cell = (block: typeof node.left) => {
    let paras = paraXml('SpDualCharacter',
      runsXml(cleanInlineText(
        cueWithExtension(block.character, block.extension), includeNotes)));
    if (block.parenthetical)
      paras += paraXml('SpDualParenthetical',
        runsXml(cleanInlineText(block.parenthetical, includeNotes)));
    paras += paraXml('SpDualDialogue',
      runsXml(cleanInlineText(block.dialogue, includeNotes)));
    return `<w:tc><w:tcPr><w:tcW w:w="${col}" w:type="dxa"/>` +
      `<w:tcMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar>` +
      `</w:tcPr>${paras}</w:tc>`;
  };
  return `<w:tbl><w:tblPr><w:tblW w:w="${col * 2}" w:type="dxa"/>` +
    `<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>` +
    `</w:tblPr><w:tblGrid><w:gridCol w:w="${col}"/><w:gridCol w:w="${col}"/></w:tblGrid>` +
    `<w:tr>${cell(node.left)}${cell(node.right)}</w:tr></w:tbl>` +
    // OOXML requires a paragraph after a table; keep it near-invisible.
    `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>` +
    `<w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r></w:p>`;
}

export function renderDocx(doc: ScriptDocument, opts: DocxOptions = {}): Uint8Array {
  const includeNotes = opts.includeNotes ?? false;
  if (!Object.prototype.hasOwnProperty.call(PAGE_SPECS, doc.pageSize))
    throw new RangeError(`renderDocx: unknown pageSize ${JSON.stringify(doc.pageSize)}`);
  const spec = PAGE_SPECS[doc.pageSize];
  const pageWTwips = twips(spec.widthIn), pageHTwips = twips(spec.heightIn);
  const textWidthTwips = pageWTwips - SECTION_MARGIN_TWIPS.left - SECTION_MARGIN_TWIPS.right;
  let body = '';

  // --- Title page: centred block pushed ~2in down, then a page break. ---
  const titleLines = (opts.includeTitlePage ?? true) ? titlePageLines(doc) : [];
  if (titleLines.length) {
    for (let i = 0; i < 12; i++) body += paraXml('SpTitlePage', '');
    let prevRole = '';
    for (const line of titleLines) {
      const gap = line.role === 'meta' && prevRole !== 'meta' ? 6
        : prevRole && line.role !== prevRole ? 2 : 0;
      for (let i = 0; i < gap; i++) body += paraXml('SpTitlePage', '');
      const base = line.role === 'title' ? { bold: false, underline: true } : {};
      const text = line.role === 'title' ? line.text.toUpperCase() : line.text;
      body += paraXml('SpTitlePage', runsXml(text, base));
      prevRole = line.role;
    }
    body += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  }

  // --- Body ---
  for (const node of doc.nodes) {
    if (!nodePrints(node, includeNotes)) continue;
    if (node.kind === 'pageBreak') {
      body += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
      continue;
    }
    if (node.kind === 'dualDialogue') {
      body += dualTableXml(node, textWidthTwips, includeNotes);
      continue;
    }
    const styleId = STYLE_ID[node.kind] ?? 'SpAction';
    const layout = SCREENPLAY_LAYOUT[node.kind];
    let text = nodeDisplayText(node, includeNotes);
    let extraPPr = '';
    if (node.kind === 'sceneHeading' && opts.sceneNumbers && node.sceneNumber) {
      // Left prefix + right-aligned tab stop at the text width.
      extraPPr = `<w:tabs><w:tab w:val="right" w:pos="${textWidthTwips}"/></w:tabs>`;
      body += paraXml(styleId,
        runsXml(`${node.sceneNumber}.  `, { bold: true }) +
        runsXml(text, { bold: true }) +
        `<w:r>${runProps({ bold: true })}<w:tab/></w:r>` +
        runsXml(node.sceneNumber, { bold: true }),
        extraPPr);
      continue;
    }
    if (node.kind === 'section') text = text.replace(/^#+\s*/, '');
    body += paraXml(styleId,
      runsXml(text, { bold: layout.bold, italic: layout.italic, underline: layout.underline }));
  }

  const sectPr =
    `<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:titlePg/>` +
    `<w:pgSz w:w="${pageWTwips}" w:h="${pageHTwips}"/>` +
    `<w:pgMar w:top="${SECTION_MARGIN_TWIPS.top}" w:right="${SECTION_MARGIN_TWIPS.right}" ` +
    `w:bottom="${SECTION_MARGIN_TWIPS.bottom}" w:left="${SECTION_MARGIN_TWIPS.left}" ` +
    `w:header="${SECTION_MARGIN_TWIPS.header}" w:footer="${SECTION_MARGIN_TWIPS.footer}" w:gutter="0"/>` +
    `<w:cols w:space="720"/><w:docGrid w:linePitch="240"/></w:sectPr>`;

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${body}${sectPr}</w:body></w:document>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `</Relationships>`;

  const documentRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>` +
    `</Relationships>`;

  const coreXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    (doc.titlePage.title ? `<dc:title>${escapeXml(doc.titlePage.title)}</dc:title>` : '') +
    (doc.titlePage.author
      ? `<dc:creator>${escapeXml(doc.titlePage.author)}</dc:creator>` +
        `<cp:lastModifiedBy>${escapeXml(doc.titlePage.author)}</cp:lastModifiedBy>` : '') +
    `</cp:coreProperties>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/header1.xml', data: headerXml() },
    { name: 'word/_rels/document.xml.rels', data: documentRels },
    { name: 'docProps/core.xml', data: coreXml },
  ]);
}

// ---------------------------------------------------------------- validate
export interface DocxValidation { ok: boolean; entries: string[]; errors: string[]; }

const REQUIRED_PARTS = [
  '[Content_Types].xml', '_rels/.rels', 'word/document.xml',
  'word/styles.xml', 'word/header1.xml', 'word/_rels/document.xml.rels',
  'docProps/core.xml',
];

/**
 * Structural validation (not full XSD): EOCD + central directory parse,
 * every entry inflates to its directory size with a matching CRC, all
 * required OOXML parts present, document.xml is a w:document.
 */
export function validateDocx(bytes: Uint8Array): DocxValidation {
  const errors: string[] = [];
  let central: CentralEntry[];
  try {
    central = readCentralDirectory(bytes);
  } catch (e) {
    return { ok: false, entries: [], errors: [e instanceof Error ? e.message : String(e)] };
  }
  const entries = central.map(e => e.name);
  const byName = new Map<string, Uint8Array>();
  let totalSize = 0;
  for (const e of central) {
    totalSize += e.size;
    if (totalSize > MAX_ZIP_TOTAL_BYTES) {
      errors.push(`archive uncompressed size exceeds ${MAX_ZIP_TOTAL_BYTES}-byte limit (possible zip bomb)`);
      break;
    }
    try {
      const data = extractEntry(bytes, e);
      if (crc32(data) !== e.crc) errors.push(`CRC mismatch for ${e.name}`);
      byName.set(e.name, data);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  for (const part of REQUIRED_PARTS)
    if (!byName.has(part)) errors.push(`missing required part ${part}`);
  const docXml = byName.get('word/document.xml');
  if (docXml && !new TextDecoder().decode(docXml).includes('<w:document'))
    errors.push('word/document.xml does not contain <w:document');
  // Every internal relationship target and content-type override must
  // resolve to a part actually in the package (a missing header1.xml
  // referenced from document.xml.rels used to validate clean).
  const dec = new TextDecoder();
  for (const [part, data] of byName) {
    if (!part.endsWith('.rels')) continue;
    const baseDir = part.includes('/_rels/')
      ? part.slice(0, part.indexOf('/_rels/') + 1) : '';
    for (const m of dec.decode(data).matchAll(/<Relationship\b[^>]*>/g)) {
      if (/TargetMode="External"/.test(m[0])) continue;
      const target = m[0].match(/Target="([^"]*)"/)?.[1];
      if (!target || /^[a-z]+:/i.test(target)) continue;
      const resolved = target.startsWith('/')
        ? target.slice(1) : baseDir + target.replace(/^\.\//, '');
      const normalized = resolved.split('/').reduce<string[]>((acc, seg) => {
        if (seg === '..') acc.pop(); else if (seg && seg !== '.') acc.push(seg);
        return acc;
      }, []).join('/');
      if (!byName.has(normalized))
        errors.push(`${part} references missing part ${normalized}`);
    }
  }
  const contentTypes = byName.get('[Content_Types].xml');
  if (contentTypes)
    for (const m of dec.decode(contentTypes).matchAll(/PartName="\/([^"]*)"/g))
      if (!byName.has(m[1]))
        errors.push(`[Content_Types].xml overrides missing part ${m[1]}`);
  return { ok: errors.length === 0, entries, errors };
}
