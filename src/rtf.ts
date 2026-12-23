// RTF export — pure, ASCII-only output, zero dependencies.
//
// Geometry, emphasis parsing and note handling are shared with DOCX via
// src/docx.ts (SCREENPLAY_LAYOUT, parseEmphasis, nodeDisplayText), which
// derives everything from pagination.ts MARGINS. So the mapping is the
// same as DOCX: section margins \margl2160 \margr1440 \margt1440
// \margb1440 (1.5in/1in/1in/1in), element indents relative in twips
// (character \li2880, parenthetical \li2160\ri2880, dialogue/lyric
// \li1440\ri2160, action/scene/shot \li0\ri0), \sb = blank lines before
// x 240, Courier New 12pt (\f0\fs24), single spacing (\sl240\slmult1).
// Each paragraph carries BOTH a stylesheet reference (\sN, defined in
// {\stylesheet ...}) and full direct formatting, so readers that ignore
// RTF stylesheets still lay the script out correctly.
//
// Encoding: \ansi\ansicpg1252 with \uc1. Every non-ASCII character is
// written as \uN? where N is the SIGNED 16-bit value of each UTF-16 code
// unit (code units > 32767 become negative; astral characters emit their
// surrogate pair as two \u escapes). Romanian therefore survives any
// 7-bit transport: ă=\u259? â=\u226? î=\u238? ș=\u537? ț=\u539?
// (Ș=\u536? Ț=\u538?). Output is guaranteed pure ASCII.
//
// Header: {\header ... \chpgn.} right-aligned, with \titlepg so page 1
// (title page / first script page) is unnumbered, per convention.
// Scene numbers (opts.sceneNumbers): bold left prefix + right tab stop
// (\tqr\tx<textWidth>) + number at the right margin — same approach and
// same wrap caveat as DOCX.
// Dual dialogue: a real borderless RTF table (\trowd ... \cell ... \row),
// one cell per speaker. Readers with weak RTF-table support (some plain
// text converters) may linearise it to left block then right block; the
// text itself is never lost.
// Notes/boneyard handling matches DOCX: [[notes]] and note/section/
// synopsis nodes only with opts.includeNotes; boneyard never.
import { PAGE_SPECS } from './pagination.ts';
import {
  SCREENPLAY_LAYOUT, SECTION_MARGIN_TWIPS, cleanInlineText, nodeDisplayText,
  nodePrints, parseEmphasis, titlePageLines,
} from './docx.ts';
import type { ElementKind, ScriptDocument, ScriptNode } from './types.ts';
import { cueWithExtension } from './keymap.ts';

export interface RtfOptions {
  /** Default true (only if the document has title-page fields). */
  includeTitlePage?: boolean;
  /** Default false. Left prefix + right tab-stop number on sluglines. */
  sceneNumbers?: boolean;
  /** Default false. Inline [[notes]] + note/section/synopsis nodes. */
  includeNotes?: boolean;
}

/**
 * Escape text for RTF. \ { } are backslash-escaped, tab -> \tab,
 * newline -> \line, other control chars dropped, and every non-ASCII
 * UTF-16 code unit becomes \uN? with signed 16-bit N. Result is ASCII.
 */
export function escapeRtf(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const ch = text[i];
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\n') out += '\\line ';
    else if (code < 0x20 || code === 0x7f) { /* drop other controls */ }
    else if (code < 0x80) out += ch;
    else out += `\\u${code > 32767 ? code - 65536 : code}?`;
  }
  return out;
}

// Stylesheet indices (\sN). 0 = Normal (implicit); elements start at 1.
const STYLE_INDEX: Partial<Record<ElementKind, number>> = {
  sceneHeading: 1, action: 2, character: 3, parenthetical: 4, dialogue: 5,
  transition: 6, shot: 7, centered: 8, lyric: 9, section: 10,
  synopsis: 11, note: 12,
};
const STYLE_NAMES: Record<number, string> = {
  1: 'Scene Heading', 2: 'Action', 3: 'Character', 4: 'Parenthetical',
  5: 'Dialogue', 6: 'Transition', 7: 'Shot', 8: 'Centered', 9: 'Lyric',
  10: 'Section', 11: 'Synopsis', 12: 'Note', 13: 'Title Page',
};

function paraFormat(kind: ElementKind, extra = ''): string {
  const l = SCREENPLAY_LAYOUT[kind];
  const align = l.alignment === 'center' ? '\\qc' : l.alignment === 'right' ? '\\qr' : '\\ql';
  return `\\pard\\plain\\s${STYLE_INDEX[kind] ?? 2}\\f0\\fs24` +
    `\\li${l.leftTwips}\\ri${l.rightTwips}\\sb${l.spaceBeforeTwips}\\sa0` +
    `\\sl240\\slmult1${align}${extra}` +
    (l.bold ? '\\b' : '') + (l.italic ? '\\i' : '') +
    (l.caps ? '\\caps' : '') + (l.underline ? '\\ul' : '') + ' ';
}

/** Emphasis runs -> RTF; emphasised runs are brace groups so toggles
 *  never leak into following text. Base formatting is paragraph-level. */
function runsRtf(text: string): string {
  let out = '';
  for (const run of parseEmphasis(text)) {
    const escaped = escapeRtf(run.text);
    if (!escaped) continue;
    if (!run.bold && !run.italic && !run.underline) { out += escaped; continue; }
    out += '{' + (run.bold ? '\\b' : '') + (run.italic ? '\\i' : '') +
      (run.underline ? '\\ul' : '') + ' ' + escaped + '}';
  }
  return out;
}

function stylesheetRtf(): string {
  let out = '{\\stylesheet';
  for (const [kind, idx] of Object.entries(STYLE_INDEX) as [ElementKind, number][]) {
    const l = SCREENPLAY_LAYOUT[kind];
    const align = l.alignment === 'center' ? '\\qc' : l.alignment === 'right' ? '\\qr' : '\\ql';
    out += `{\\s${idx}\\f0\\fs24\\li${l.leftTwips}\\ri${l.rightTwips}` +
      `\\sb${l.spaceBeforeTwips}\\sa0\\sl240\\slmult1${align}` +
      (l.bold ? '\\b' : '') + (l.italic ? '\\i' : '') +
      (l.caps ? '\\caps' : '') + (l.underline ? '\\ul' : '') +
      `\\sbasedon0 ${STYLE_NAMES[idx]};}`;
  }
  out += '{\\s13\\f0\\fs24\\li0\\ri0\\sb0\\sa0\\sl240\\slmult1\\qc\\sbasedon0 Title Page;}';
  return out + '}';
}

function dualTableRtf(node: Extract<ScriptNode, { kind: 'dualDialogue' }>,
                      textWidthTwips: number, includeNotes: boolean): string {
  const col = Math.floor(textWidthTwips / 2);
  // Cell-relative indents: cue 1in in, parenthetical 0.5in, dialogue at
  // cell edge with a 0.25in gutter before the next column.
  const cellPara = (li: number, sb: number, caps: boolean, text: string) =>
    `\\pard\\intbl\\plain\\f0\\fs24\\li${li}\\ri360\\sb${sb}\\sa0\\sl240\\slmult1\\ql` +
    (caps ? '\\caps' : '') + ' ' + runsRtf(text) + '\\par\n';
  const cell = (block: typeof node.left) => {
    let s = cellPara(1440, 240, true, cleanInlineText(
      cueWithExtension(block.character, block.extension), includeNotes));
    if (block.parenthetical)
      s += cellPara(720, 0, false, cleanInlineText(block.parenthetical, includeNotes));
    s += cellPara(0, 0, false, cleanInlineText(block.dialogue, includeNotes));
    return s + '\\cell\n';
  };
  return `\\trowd\\trgaph0\\trleft0\\cellx${col}\\cellx${col * 2}\n` +
    cell(node.left) + cell(node.right) + '\\row\n';
}

export function renderRtf(doc: ScriptDocument, opts: RtfOptions = {}): string {
  const includeNotes = opts.includeNotes ?? false;
  if (!Object.prototype.hasOwnProperty.call(PAGE_SPECS, doc.pageSize))
    throw new RangeError(`renderRtf: unknown pageSize ${JSON.stringify(doc.pageSize)}`);
  const spec = PAGE_SPECS[doc.pageSize];
  const paperW = Math.round(spec.widthIn * 1440);
  const paperH = Math.round(spec.heightIn * 1440);
  const textWidthTwips = paperW - SECTION_MARGIN_TWIPS.left - SECTION_MARGIN_TWIPS.right;

  let out = '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\n' +
    '{\\fonttbl{\\f0\\fnil\\fcharset0 Courier New;}}\n' +
    stylesheetRtf() + '\n' +
    '{\\info' +
    (doc.titlePage.title ? `{\\title ${escapeRtf(doc.titlePage.title)}}` : '') +
    (doc.titlePage.author ? `{\\author ${escapeRtf(doc.titlePage.author)}}` : '') +
    '}\n' +
    `\\paperw${paperW}\\paperh${paperH}` +
    `\\margl${SECTION_MARGIN_TWIPS.left}\\margr${SECTION_MARGIN_TWIPS.right}` +
    `\\margt${SECTION_MARGIN_TWIPS.top}\\margb${SECTION_MARGIN_TWIPS.bottom}` +
    `\\headery${SECTION_MARGIN_TWIPS.header}\\footery${SECTION_MARGIN_TWIPS.footer}` +
    '\\titlepg\n' +
    '{\\header\\pard\\plain\\f0\\fs24\\qr \\chpgn.\\par}\n';

  // --- Title page ---
  const titleLines = (opts.includeTitlePage ?? true) ? titlePageLines(doc) : [];
  if (titleLines.length) {
    const blank = '\\pard\\plain\\s13\\f0\\fs24\\qc \\par\n';
    for (let i = 0; i < 12; i++) out += blank;
    let prevRole = '';
    for (const line of titleLines) {
      const gap = line.role === 'meta' && prevRole !== 'meta' ? 6
        : prevRole && line.role !== prevRole ? 2 : 0;
      for (let i = 0; i < gap; i++) out += blank;
      const text = line.role === 'title' ? line.text.toUpperCase() : line.text;
      out += '\\pard\\plain\\s13\\f0\\fs24\\li0\\ri0\\sb0\\sa0\\sl240\\slmult1\\qc' +
        (line.role === 'title' ? '\\ul' : '') + ' ' + runsRtf(text) + '\\par\n';
      prevRole = line.role;
    }
    out += '\\page\n';
  }

  // --- Body ---
  for (const node of doc.nodes) {
    if (!nodePrints(node, includeNotes)) continue;
    if (node.kind === 'pageBreak') { out += '\\page\n'; continue; }
    if (node.kind === 'dualDialogue') {
      out += dualTableRtf(node, textWidthTwips, includeNotes);
      continue;
    }
    let text = nodeDisplayText(node, includeNotes);
    if (node.kind === 'section') text = text.replace(/^#+\s*/, '');
    if (node.kind === 'sceneHeading' && opts.sceneNumbers && node.sceneNumber) {
      out += paraFormat(node.kind, `\\tqr\\tx${textWidthTwips}`) +
        runsRtf(`${node.sceneNumber}.  ${text}`) + '\\tab ' +
        escapeRtf(node.sceneNumber) + '\\par\n';
      continue;
    }
    out += paraFormat(node.kind) + runsRtf(text) + '\\par\n';
  }

  return out + '}\n';
}

// ---------------------------------------------------------------- validate
export interface RtfValidation { ok: boolean; errors: string[]; }

/** Structural check: {\rtf1 header, pure ASCII, balanced unescaped
 *  braces, document ends with the closing brace. */
export function validateRtf(s: string): RtfValidation {
  const errors: string[] = [];
  if (!s.startsWith('{\\rtf1')) errors.push('does not start with {\\rtf1');
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x7f) { errors.push(`non-ASCII character at index ${i}`); break; }
  }
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && '{}\\'.includes(s[i + 1])) { i++; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth < 0) { errors.push(`unbalanced closing brace at index ${i}`); break; }
    }
  }
  if (depth !== 0) errors.push(`unbalanced braces: final depth ${depth}`);
  if (!s.trimEnd().endsWith('}')) errors.push('does not end with }');
  return { ok: errors.length === 0, errors };
}
