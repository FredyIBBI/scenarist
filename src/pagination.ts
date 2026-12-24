// Real-time pagination. Courier 12pt = 10 chars/inch, 6 lines/inch.
// Geometry = Final Draft's actual FDX ElementSettings defaults (P5 fidelity
// pass, fidelity/SPEC-SOURCES.md §2a: FD13-style fixture), NOT the marketing
// guide figures (cue 3.7 / parenthetical 3.1) used before. pdf.ts consumes
// the same constants, so screen pages and PDF pages can never drift apart.
// Per-file ElementSettings imported from a foreign FDX override these
// defaults (real FD files carry customized templates — rsdoiel samples).
import type { ElementKind, ElementSetting, ScriptNode } from './types.ts';
import { cueWithExtension, splitCharacterName } from './keymap.ts';

export interface PageSpec {
  widthIn: number; heightIn: number;
  topIn: number; bottomIn: number; linesPerPage: number;
}
export const PAGE_SPECS: Record<'us-letter' | 'a4', PageSpec> = {
  // ASSUMPTION (evidence status: plausible, unproven — fidelity/COMPARISON.md
  // finding 3): 54 lines Letter / 58 A4 is the guide consensus, and the one
  // quantitative check available (rsdoiel-sample-01 SceneProperties
  // Length=2/8, Page=1) matches our model exactly. But FD PageLayout margins
  // (Top 108pt/Bottom 54pt in the FD13-style fixture) do not arithmetically
  // yield 54 at 12pt leading, and FD "Normal" leading is a named setting.
  // Only a matched FD12/13 FDX+PDF pair proves lines-per-page and breaks.
  'us-letter': { widthIn: 8.5, heightIn: 11, topIn: 1, bottomIn: 1, linesPerPage: 54 },
  'a4': { widthIn: 8.27, heightIn: 11.69, topIn: 1, bottomIn: 1, linesPerPage: 58 },
};

/** left margin / right margin in inches, per element. Absolute FD boxes:
 *  action/scene/shot 1.50–7.50 (60ch), character 3.50–7.25 (37ch),
 *  parenthetical 3.00–5.50 (25ch; first line starts 2.90 via FirstIndent
 *  −0.10, so 26ch — see FIRST_LINE_EXTRA), dialogue 2.50–6.00 (35ch),
 *  transition right-aligned ending at 7.10. Source: SPEC-SOURCES §2a. */
export const MARGINS: Partial<Record<ElementKind, { left: number; right: number }>> = {
  sceneHeading: { left: 1.5, right: 1.0 },
  action: { left: 1.5, right: 1.0 },
  shot: { left: 1.5, right: 1.0 },
  character: { left: 3.5, right: 1.25 },
  parenthetical: { left: 3.0, right: 3.0 },
  dialogue: { left: 2.5, right: 2.5 },
  lyric: { left: 2.5, right: 2.5 },
  transition: { left: 1.5, right: 1.4 },   // right-aligned, ends at 7.10"
  centered: { left: 1.5, right: 1.0 },
};
/** Extra first-line width in chars (FD FirstIndent −0.10" on parenthetical). */
export const FIRST_LINE_EXTRA: Partial<Record<ElementKind, number>> = {
  parenthetical: 1,
};
export function charsPerLine(
  kind: ElementKind,
  page: 'us-letter' | 'a4' = 'us-letter',
  settings?: Partial<Record<ElementKind, ElementSetting>>,
): number {
  if (kind === 'dualDialogue') return 29; // per column (FD geometry unverified)
  const s = settings && Object.prototype.hasOwnProperty.call(settings, kind)
    ? settings[kind] : undefined;
  if (s) {
    const w = Math.floor((s.rightIndentIn - s.leftIndentIn) * 10 + 1e-6);
    // Hostile/foreign settings (NaN, Infinity, inverted indents) must not
    // produce a NaN/Infinity measure: fall back to a sane 1..200 chars.
    return Number.isFinite(w) ? Math.min(200, Math.max(1, w)) : 60;
  }
  const m = (Object.prototype.hasOwnProperty.call(MARGINS, kind)
    ? MARGINS[kind] : undefined) ?? { left: 1.5, right: 1.0 };
  // A4 keeps the Letter text width (60ch action); the narrower page is
  // absorbed by the right margin, per FD guides (SPEC-SOURCES §3/§4.8).
  // `page` therefore does not change the measure, only lines-per-page.
  void page;
  return Math.floor((8.5 - m.left - m.right) * 10 + 1e-6);
}
/** First-line measure (parenthetical first line is 1ch wider in FD). */
export function firstLineChars(
  kind: ElementKind,
  page: 'us-letter' | 'a4' = 'us-letter',
  settings?: Partial<Record<ElementKind, ElementSetting>>,
): number {
  const base = charsPerLine(kind, page, settings);
  const s = settings && Object.prototype.hasOwnProperty.call(settings, kind)
    ? settings[kind] : undefined;
  if (s) {
    const w = Math.floor(
      (s.rightIndentIn - s.leftIndentIn - (s.firstIndentIn ?? 0)) * 10 + 1e-6);
    return Number.isFinite(w) ? Math.min(200, Math.max(1, w)) : base;
  }
  return base + ((Object.prototype.hasOwnProperty.call(FIRST_LINE_EXTRA, kind)
    ? FIRST_LINE_EXTRA[kind] : undefined) ?? 0);
}
/** Blank lines before a block (dropped at top of page). */
export const SPACE_BEFORE: Partial<Record<ElementKind, number>> = {
  sceneHeading: 2, action: 1, character: 1, transition: 1, shot: 2, // FD fixture SpaceBefore=24pt (rsdoiel template: 12 — per-file settings win)
  centered: 1, lyric: 1, dualDialogue: 1, parenthetical: 0, dialogue: 0,
};
const NON_PRINTING: ElementKind[] = ['section', 'synopsis', 'note', 'boneyard'];

/** Greedy word wrap; explicit \n preserved; over-long words hard-broken.
 *  `firstWidth` (default = width) is the measure of the very first line —
 *  FD parentheticals get one extra char there (FirstIndent −0.10"). */
const graphemeSeg = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
/** Split into grapheme clusters so hard-breaking never emits lone
 *  surrogates or splits combining sequences / ZWJ emoji. */
export function graphemes(text: string): string[] {
  if (!/[\uD800-\uDFFF\u0300-\u036F\u200D\uFE0F]/.test(text))
    return text.split('');
  if (graphemeSeg) return [...graphemeSeg.segment(text)].map(x => x.segment);
  return Array.from(text);
}
const graphemeLen = (text: string): number =>
  /[\uD800-\uDFFF\u0300-\u036F\u200D\uFE0F]/.test(text)
    ? graphemes(text).length : text.length;

const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u;
/** Display width in Courier cells: CJK/wide/emoji graphemes = 2,
 *  combining marks/ZWJ/variation selectors = 0, else 1. */
export function graphemeWidth(g: string): number {
  if (!g) return 0;
  if (/^[\p{M}\u200D\uFE0E\uFE0F]+$/u.test(g)) return 0;
  if (g.includes('\u200D') || g.includes('\uFE0F')) return 2;
  let w = 0;
  for (const ch of g) {
    if (/[\p{M}\u200D\uFE0E\uFE0F]/u.test(ch)) continue;
    w += WIDE_RE.test(ch) ? 2 : 1;
  }
  return Math.max(1, w);
}
const emphasisZeroIdx = (para: string): Set<number> => {
  const zero = new Set<number>();
  const re = /\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*?\*|(?<![\p{L}\p{N}])_[^_\s][^_]*?_(?![\p{L}\p{N}])/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(para))) {
    const delim = m[0].startsWith('***') ? 3 : m[0].startsWith('**') ? 2 : 1;
    for (let k = 0; k < delim; k++) {
      zero.add(m.index + k);
      zero.add(m.index + m[0].length - delim + k);
    }
  }
  for (let i = 0; i + 1 < para.length; i++)
    if (para[i] === '\\' && (para[i + 1] === '*' || para[i + 1] === '_'))
      zero.add(i);
  return zero;
};

export function wrapText(text: string, width: number, firstWidth = width): string[] {
  const clampW = (n: number) =>
    Number.isFinite(n) ? Math.min(10000, Math.max(1, Math.floor(n))) : 60;
  width = clampW(width); firstWidth = clampW(firstWidth);
  const out: string[] = [];
  const w = () => (out.length === 0 ? firstWidth : width);
  for (const para of text.split('\n')) {
    if (para === '') { out.push(''); continue; }
    const simple = /^[\x00-\x7F]*$/.test(para) && !/[*_\\]/.test(para);
    const zero = simple ? null : emphasisZeroIdx(para);
    const wordWidth = (word: string, at: number): number => {
      if (simple) return word.length;
      let sum = 0, pos = at;
      for (const g of graphemes(word)) {
        sum += zero!.has(pos) ? 0 : graphemeWidth(g);
        pos += g.length;
      }
      return sum;
    };
    let line = '', lineLen = 0;
    for (const m of para.matchAll(/\S+/g)) {
      let word = m[0];
      const startsFirstLine = out.length === 0 && !line;
      const cap0 = startsFirstLine ? firstWidth : width;
      if (wordWidth(word, m.index) > cap0) {
        if (line) { out.push(line); line = ''; lineLen = 0; }
        // Hard-split by grapheme display width (never lone surrogates,
        // CJK chars take two cells, emphasis markers none).
        let chunk = '', chunkW = 0, cap = cap0, pos = m.index;
        for (const g of graphemes(word)) {
          const gw = simple ? 1 : zero!.has(pos) ? 0 : graphemeWidth(g);
          if (chunk && chunkW + gw > cap && chunkW > 0) {
            out.push(chunk); chunk = ''; chunkW = 0; cap = width;
          }
          chunk += g; chunkW += gw; pos += g.length;
        }
        word = chunk;
        line = word; lineLen = chunkW;
        continue;
      }
      const wl = wordWidth(word, m.index);
      if (!line) { line = word; lineLen = wl; }
      else if (lineLen + 1 + wl <= w()) { line += ' ' + word; lineLen += 1 + wl; }
      else { out.push(line); line = word; lineLen = wl; }
    }
    if (line || para === '') out.push(line);
  }
  return out.length ? out : [''];
}

export type DualSubKind = 'character' | 'parenthetical' | 'dialogue';
export interface PlacedLine {
  nodeId: string; kind: ElementKind | 'more' | 'contdHeader' | 'blank';
  text: string; rightText?: string; // dual-dialogue right column
  subKind?: DualSubKind; rightSubKind?: DualSubKind; // dual column row roles
  firstLine?: boolean; // first printed line of its block (parenthetical indent)
}
export interface Page { number: number; label: string; lines: PlacedLine[]; }
export interface PaginationResult {
  pages: Page[]; linesPerPage: number;
  sceneEighths: { sceneId: string; slugline: string; lines: number; eighths: number; label: string }[];
}

interface Block {
  node: ScriptNode; lines: string[]; rightLines?: string[];
  subKinds?: DualSubKind[]; rightSubKinds?: DualSubKind[];
  spaceBefore: number; speaker?: string; // for dialogue MORE/CONT'D
  leftSpeaker?: string; rightSpeaker?: string; // dual MORE/CONT'D
}

function toBlocks(nodes: ScriptNode[], page: 'us-letter' | 'a4', includeNonPrinting: boolean,
  settings?: Partial<Record<ElementKind, ElementSetting>>): Block[] {
  const blocks: Block[] = []; let speaker: string | undefined;
  for (const node of nodes) {
    if (NON_PRINTING.includes(node.kind) && !includeNonPrinting) continue;
    if (node.kind === 'character') {
      const cueText = node.extension &&
          !node.text.toUpperCase().endsWith(node.extension.toUpperCase())
        ? `${node.text} ${node.extension}` : node.text;
      const { name, extension } = splitCharacterName(cueText);
      // Keep a voice extension: split speech continues as
      // "ANA (V.O.) (CONT'D)", not plain ANA.
      const voiceExt = extension &&
        ['(V.O.)', '(O.S.)', '(O.C.)', '(PRE-LAP)', '(ON SCREEN)']
          .includes(extension) ? extension : '';
      speaker = voiceExt ? `${name} ${voiceExt}` : name;
    }
    // Any other block ends the speech: a later orphan dialogue must not
    // inherit a stale speaker for its (CONT'D) header.
    else if (node.kind !== 'parenthetical' && node.kind !== 'dialogue')
      speaker = undefined;
    if (node.kind === 'dualDialogue') {
      // Height of the pair = max(column heights); shorter column pads blank.
      const side = (b: typeof node.left) => {
        const cue = wrapText(cueWithExtension(b.character, b.extension), 29);
        const par = b.parenthetical ? wrapText(b.parenthetical, 29) : [];
        const dlg = wrapText(b.dialogue, 29);
        return { lines: [...cue, ...par, ...dlg],
          kinds: [...cue.map(() => 'character' as const),
                  ...par.map(() => 'parenthetical' as const),
                  ...dlg.map(() => 'dialogue' as const)] };
      };
      const emptySide = { character: '', dialogue: '' };
      const L = side(node.left ?? emptySide), R = side(node.right ?? emptySide);
      const sideSpeaker = (b: typeof node.left) => {
        const { name, extension } = splitCharacterName(
          cueWithExtension(b?.character ?? '', b?.extension));
        const voiceExt = extension &&
          ['(V.O.)', '(O.S.)', '(O.C.)', '(PRE-LAP)', '(ON SCREEN)']
            .includes(extension) ? extension : '';
        return voiceExt ? `${name} ${voiceExt}` : name;
      };
      blocks.push({ node, lines: L.lines, rightLines: R.lines,
        subKinds: L.kinds, rightSubKinds: R.kinds, spaceBefore: 1,
        leftSpeaker: sideSpeaker(node.left),
        rightSpeaker: sideSpeaker(node.right) });
      continue;
    }
    const s = settings && Object.prototype.hasOwnProperty.call(settings, node.kind)
      ? settings[node.kind] : undefined;
    // Clamp foreign/hostile SpaceBefore (NaN from SpaceBefore="abc", or
    // 10^9pt): more blank lines than a page is meaningless and NaN would
    // poison every fit comparison in paginate().
    const rawSpace = s ? Math.round(s.spaceBeforePt / 12)
      : (Object.prototype.hasOwnProperty.call(SPACE_BEFORE, node.kind)
          ? SPACE_BEFORE[node.kind] : undefined) ?? 1;
    const spaceBefore = Number.isFinite(rawSpace)
      ? Math.min(PAGE_SPECS[page].linesPerPage, Math.max(0, rawSpace)) : 1;
    blocks.push({
      node, lines: wrapText(node.text, charsPerLine(node.kind, page, settings),
        firstLineChars(node.kind, page, settings)),
      spaceBefore,
      speaker: node.kind === 'dialogue' ? speaker : undefined,
    });
  }
  return blocks;
}

const blockHeight = (b: Block) => Math.max(b.lines.length, b.rightLines?.length ?? 0);

/** Index (exclusive) to split dialogue lines at a sentence end <= limit, else limit. */
const SENTENCE_ABBREV = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof',
  'sr', 'jr', 'vs', 'eg', 'ie', 'vo', 'os', 'oc', 'approx', 'dept', 'fig',
  'no', 'vol', 'pp', 'etc']);
export function isSentenceEndLine(text: string): boolean {
  const t = String(text ?? '').trim().replace(/["'”’)]+$/, '');
  if (/[!?…]$/.test(t)) return true;
  if (!/\.$/.test(t)) return false;
  if (/\.{3}$/.test(t)) return true;
  const last = (t.match(/([\p{L}]+(?:\.[\p{L}]+)*)\.$/u) ?? [])[1] ?? '';
  const folded = last.normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/\./g, '');
  if (folded.length <= 1) return false; // initial
  return !SENTENCE_ABBREV.has(folded);
}
export function sentenceSplit(lines: string[], limit: number): number {
  if (!Number.isFinite(limit)) limit = lines.length;
  limit = Math.floor(limit);
  for (let i = Math.min(limit, lines.length); i >= 1; i--) {
    if (isSentenceEndLine(lines[i - 1])) return i;
  }
  return Math.max(1, Math.min(limit, lines.length));
}

export function paginate(
  nodes: ScriptNode[],
  opts: { pageSize?: 'us-letter' | 'a4'; includeNonPrinting?: boolean;
          lockedPageLabels?: Record<number, string>;
          /** Per-file FD ElementSettings (foreign FDX): widths/spacing win. */
          elementSettings?: Partial<Record<ElementKind, ElementSetting>> } = {},
): PaginationResult {
  const pageSize = opts.pageSize ?? 'us-letter';
  if (!Object.prototype.hasOwnProperty.call(PAGE_SPECS, pageSize))
    throw new RangeError(`paginate: unknown pageSize ${JSON.stringify(pageSize)}`);
  const LPP = PAGE_SPECS[pageSize].linesPerPage;
  const blocks = toBlocks(nodes, pageSize, opts.includeNonPrinting ?? false,
    opts.elementSettings);
  const pages: Page[] = [];
  let cur: PlacedLine[] = [];
  const used = () => cur.length;
  const newPage = () => { pages.push({ number: pages.length + 1, label: '', lines: cur }); cur = []; };
  const blanks = (n: number, id: string) => {
    for (let i = 0; i < n; i++) cur.push({ nodeId: id, kind: 'blank', text: '' });
  };

  let pendingBreak = false;
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.node.kind === 'pageBreak') {
      // Preserve every break: consecutive breaks make a blank page and a
      // trailing break makes a final blank page. A blank page carries one
      // blank line so no page is ever line-less.
      if (cur.length === 0) blanks(1, b.node.id);
      newPage(); pendingBreak = true; continue;
    }
    pendingBreak = false;
    let space = cur.length === 0 ? 0 : b.spaceBefore;
    const h = blockHeight(b);

    // --- Orphan control: keep-with-next requirements ---
    let keepWithNext = 0;
    if (b.node.kind === 'sceneHeading') keepWithNext = 2;       // +2 lines of action
    else if (b.node.kind === 'character') {
      const next = blocks[bi + 1];
      keepWithNext = next ? Math.min(2, blockHeight(next)) : 0; // +1-2 dialogue lines
    } else if (b.node.kind === 'parenthetical') keepWithNext = 1;
    else if (b.node.kind === 'transition') keepWithNext = 1;
    if (keepWithNext > 0 && blocks[bi + 1]) keepWithNext += blocks[bi + 1].spaceBefore;

    if (cur.length > 0 && used() + space + h + keepWithNext > LPP && h + keepWithNext <= LPP
        && b.node.kind !== 'dialogue' && b.node.kind !== 'action') {
      newPage(); space = 0;
    }

    if (used() + space + h <= LPP) {
      blanks(space, b.node.id);
      for (let i = 0; i < h; i++)
        cur.push({ nodeId: b.node.id, kind: b.node.kind, text: b.lines[i] ?? '',
          rightText: b.rightLines?.[i], subKind: b.subKinds?.[i], rightSubKind: b.rightSubKinds?.[i],
          ...(i === 0 ? { firstLine: true } : {}) });
      continue;
    }

    // --- Block must split across pages ---
    if (b.node.kind === 'dialogue' || b.node.kind === 'action' || b.node.kind === 'lyric') {
      let rest = [...b.lines]; let first = true;
      while (rest.length) {
        const sp = first ? space : 0;
        const avail = LPP - used() - sp;
        if (avail >= rest.length) {
          blanks(sp, b.node.id);
          rest.forEach((t, i) => cur.push({ nodeId: b.node.id, kind: b.node.kind, text: t,
            ...(first && i === 0 ? { firstLine: true } : {}) }));
          rest = []; break;
        }
        if (avail < 2) { newPage(); first = false; continue; } // never strand 1 line
        // Dialogue reserves 1 line for (MORE); split at a sentence boundary.
        const isDlg = b.node.kind === 'dialogue';
        let take = isDlg ? sentenceSplit(rest, avail - 1) : avail;
        if (rest.length - take === 1 && take > 2) take--;        // widow control
        blanks(sp, b.node.id);
        rest.slice(0, take).forEach((t, i) => cur.push({ nodeId: b.node.id, kind: b.node.kind, text: t,
          ...(first && i === 0 ? { firstLine: true } : {}) }));
        rest = rest.slice(take);
        if (isDlg && rest.length) cur.push({ nodeId: b.node.id, kind: 'more', text: '(MORE)' });
        newPage(); first = false;
        if (isDlg && rest.length && b.speaker)
          cur.push({ nodeId: b.node.id, kind: 'contdHeader', text: `${b.speaker} (CONT'D)` });
      }
      continue;
    }
    // Unsplittable (dual dialogue, heading, cue...): move whole block —
    // unless it is taller than a full page, then split row-wise (dual
    // columns stay in sync) rather than overflowing the page.
    if (cur.length) newPage();
    for (let i = 0; i < h; i++) {
      if (cur.length >= LPP) newPage();
      // Dual dialogue split: a column whose dialogue continues gets
      // (MORE) at the page bottom and NAME (CONT'D) at the next top,
      // like ordinary dialogue. Reserve the MORE row by breaking one
      // row early when the next row is continuing dialogue.
      if (b.node.kind === 'dualDialogue' && i > 0 &&
          cur.length >= LPP - 1 && i < h) {
        const leftCont = b.subKinds?.[i] === 'dialogue' &&
          b.subKinds?.[i - 1] === 'dialogue';
        const rightCont = b.rightSubKinds?.[i] === 'dialogue' &&
          b.rightSubKinds?.[i - 1] === 'dialogue';
        if (leftCont || rightCont) {
          if (cur.length < LPP)
            cur.push({ nodeId: b.node.id, kind: 'more',
              text: leftCont ? '(MORE)' : '',
              rightText: rightCont ? '(MORE)' : '',
              subKind: 'dialogue', rightSubKind: 'dialogue' });
          newPage();
          cur.push({ nodeId: b.node.id, kind: 'contdHeader',
            text: leftCont && b.leftSpeaker ? `${b.leftSpeaker} (CONT'D)` : '',
            rightText: rightCont && b.rightSpeaker
              ? `${b.rightSpeaker} (CONT'D)` : '',
            subKind: 'character', rightSubKind: 'character' });
        }
      }
      if (cur.length >= LPP) newPage();
      cur.push({ nodeId: b.node.id, kind: b.node.kind, text: b.lines[i] ?? '',
        rightText: b.rightLines?.[i], subKind: b.subKinds?.[i], rightSubKind: b.rightSubKinds?.[i],
        ...(i === 0 ? { firstLine: true } : {}) });
    }
  }
  // Blank-page semantics, one rule everywhere: every page carries at
  // least one placed line — a blank page (leading/consecutive/trailing
  // break) and the sole page of an empty/non-printing-only document
  // alike carry exactly one synthetic blank line.
  if (cur.length === 0 && (pendingBreak || pages.length === 0))
    blanks(1, blocks[blocks.length - 1]?.node.id ?? '');
  if (cur.length || pages.length === 0 || pendingBreak) newPage();
  pages.forEach((p, i) => { p.label = opts.lockedPageLabels?.[i] ?? String(i + 1); });

  // --- Scene eighths (lines actually occupied incl. spacing, ceil to 1/8) ---
  const sceneEighths: PaginationResult['sceneEighths'] = [];
  let curScene: { sceneId: string; slugline: string; lines: number } | null = null;
  const nodeKind = new Map(nodes.map(n => [n.id, n]));
  for (const p of pages) for (const l of p.lines) {
    const n = nodeKind.get(l.nodeId);
    if (n?.kind === 'sceneHeading' && l.kind === 'sceneHeading' && l.firstLine) {
      if (curScene) sceneEighths.push(finishEighths(curScene, LPP));
      curScene = { sceneId: n.id, slugline: n.text, lines: 0 };
    }
    // The synthetic blank-page placeholder is not scene content: an
    // inserted blank page must not inflate the scene's eighths.
    if (l.kind === 'blank' && n?.kind === 'pageBreak') continue;
    if (curScene) curScene.lines++;
  }
  if (curScene) sceneEighths.push(finishEighths(curScene, LPP));
  return { pages, linesPerPage: LPP, sceneEighths };
}
function finishEighths(s: { sceneId: string; slugline: string; lines: number }, lpp: number) {
  const eighths = Math.max(1, Math.ceil((s.lines / lpp) * 8));
  const whole = Math.floor(eighths / 8), rem = eighths % 8;
  const label = whole && rem ? `${whole} ${rem}/8` : whole ? `${whole}` : `${rem}/8`;
  return { ...s, eighths, label };
}
export const formatEighths = (e: number) => {
  const n = Number.isFinite(e) ? Math.max(0, Math.round(e)) : 0;
  return Math.floor(n / 8) && n % 8 ? `${Math.floor(n / 8)} ${n % 8}/8`
    : n % 8 ? `${n % 8}/8` : `${n / 8}`;
};
