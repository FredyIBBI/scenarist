// Pixel-perfect PDF layout model. This module is the deterministic contract:
// paginate() decides WHAT is on each page, this decides WHERE (points, 72/in).
// A renderer (pdf-lib / Typst / Tauri print) only draws the list — it makes
// no layout decisions, so exports are reproducible and unit-testable.
import type { ElementKind, ElementSetting, RevisionColor, ScriptDocument } from './types.ts';
import { paginate, PAGE_SPECS, MARGINS, type PlacedLine } from './pagination.ts';
import { cueWithExtension } from './keymap.ts';
import { cleanInlineText, nodeDisplayText } from './docx.ts';
import type { ScriptNode } from './types.ts';

export interface DrawText {
  text: string; xPt: number; yPt: number; // baseline, from top-left
  font: 'CourierPrime' | 'CourierPrime-Bold' | 'CourierPrime-Italic';
  sizePt: number; align: 'left' | 'center' | 'right'; widthPt?: number;
  revisionAsterisk?: boolean;
}
export interface LayoutPage {
  number: number; label: string; widthPt: number; heightPt: number;
  background: RevisionColor; draw: DrawText[];
}
export interface PdfLayout {
  pageSize: 'us-letter' | 'a4'; pages: LayoutPage[];
  watermark?: { text: string; opacity: number; angleDeg: number };
  sceneEighths: ReturnType<typeof paginate>['sceneEighths'];
}
/** Implemented by the pdf-lib/Typst adapter in the app shell (Phase 1). */
export interface PdfRenderer { render(layout: PdfLayout): Promise<Uint8Array>; }

export interface PdfOptions {
  includeSceneNumbers?: boolean; includeTitlePage?: boolean;
  watermark?: PdfLayout['watermark'];
  revisionColor?: RevisionColor;
  pageColors?: Record<number, RevisionColor>;
  revisedNodeIds?: Set<string>;   // lines from these nodes get a right-margin *
}

const IN = 72, CHAR_W = 7.2; // Courier 12pt advance = 0.1in
// FD default geometry (SPEC-SOURCES §2a): cue 3.50", parenthetical 3.00"
// (first line 2.90" via FirstIndent −0.10), dialogue 2.50", transition
// right-aligned ending 7.10", page number ending 7.25", scene numbers at
// 0.75 / 7.38, revision asterisk at 7.75. Per-file ElementSettings from a
// foreign FDX override the left indents / transition edge.
export const FD_GEOMETRY = {
  characterIn: 3.5, parentheticalIn: 3.0, parentheticalFirstIn: 2.9,
  dialogueIn: 2.5, transitionRightIn: 7.10, pageNumberRightIn: 7.25,
  sceneNumberLeftIn: 0.75, sceneNumberRightIn: 7.38, revisionAsteriskIn: 7.75,
} as const;
function xFor(line: PlacedLine, pageW: number,
  settings?: Partial<Record<ElementKind, ElementSetting>>,
): { x: number; align: DrawText['align']; width?: number } {
  const s = settings && Object.prototype.hasOwnProperty.call(settings, line.kind)
    ? settings[line.kind as ElementKind] : undefined;
  switch (line.kind) {
    case 'character': case 'more': case 'contdHeader':
      return { x: (s?.leftIndentIn ?? FD_GEOMETRY.characterIn) * IN, align: 'left' };
    case 'parenthetical': {
      const left = s ? s.leftIndentIn + (line.firstLine ? (s.firstIndentIn ?? 0) : 0)
        : line.firstLine ? FD_GEOMETRY.parentheticalFirstIn : FD_GEOMETRY.parentheticalIn;
      return { x: left * IN, align: 'left' };
    }
    case 'dialogue': case 'lyric':
      return { x: (s?.leftIndentIn ?? FD_GEOMETRY.dialogueIn) * IN, align: 'left' };
    case 'transition':
      return { x: (s?.rightIndentIn ?? FD_GEOMETRY.transitionRightIn) * IN, align: 'right' };
    case 'centered': return { x: pageW / 2, align: 'center' };
    default: return { x: (s?.leftIndentIn
      ?? MARGINS[line.kind as keyof typeof MARGINS]?.left ?? 1.5) * IN, align: 'left' };
  }
}

export function buildPdfLayout(doc: ScriptDocument, opts: PdfOptions = {}): PdfLayout {
  if (!Object.prototype.hasOwnProperty.call(PAGE_SPECS, doc.pageSize))
    throw new RangeError(`buildPdfLayout: unknown pageSize ${JSON.stringify(doc.pageSize)}`);
  const spec = PAGE_SPECS[doc.pageSize];
  // Strip inline [[notes]]/boneyard and append character extensions
  // BEFORE pagination, so printed text and page breaks agree and notes
  // never leak into the PDF. Blocks that were only a note vanish.
  const cleanSide = (b: { character: string; extension?: string;
      parenthetical?: string; dialogue: string }) => ({
    // Fold the extension into the cue exactly once (it may already be
    // part of the character string) and drop the separate field, so
    // pagination cannot append it a second time.
    character: cueWithExtension(cleanInlineText(b?.character ?? '', false),
      b?.extension ? cleanInlineText(b.extension, false) : undefined),
    extension: undefined,
    parenthetical: b?.parenthetical
      ? cleanInlineText(b.parenthetical, false) : undefined,
    dialogue: cleanInlineText(b?.dialogue ?? '', false),
  });
  const cleanNodes: ScriptNode[] = [];
  for (const node of doc.nodes) {
    if (node.kind === 'dualDialogue') {
      cleanNodes.push({ ...node, left: cleanSide(node.left),
        right: cleanSide(node.right) });
    } else if (node.kind === 'pageBreak' || node.kind === 'note'
        || node.kind === 'boneyard' || node.kind === 'section'
        || node.kind === 'synopsis') {
      cleanNodes.push(node);
    } else {
      const text = nodeDisplayText(node, false);
      if (text.trim()) cleanNodes.push({ ...node, text } as ScriptNode);
    }
  }
  const widthPt = spec.widthIn * IN, heightPt = spec.heightIn * IN;
  const { pages, sceneEighths } = paginate(cleanNodes, {
    pageSize: doc.pageSize, lockedPageLabels: doc.lockedPageLabels,
    elementSettings: doc.elementSettings });
  const nodeById = new Map(doc.nodes.map(n => [n.id, n]));
  const out: LayoutPage[] = [];

  if (opts.includeTitlePage !== false && doc.titlePage.title) {
    const c = (text: string, yIn: number, bold = false): DrawText =>
      ({ text, xPt: widthPt / 2, yPt: yIn * IN, align: 'center', sizePt: 12,
         font: bold ? 'CourierPrime-Bold' : 'CourierPrime' });
    const draw = [c(cleanInlineText(doc.titlePage.title, false).toUpperCase(), 3.5, true)];
    if (doc.titlePage.credit) draw.push(c(cleanInlineText(doc.titlePage.credit, false), 4.2));
    if (doc.titlePage.author) draw.push(c(cleanInlineText(doc.titlePage.author, false), 4.7));
    if (doc.titlePage.source) draw.push(c(cleanInlineText(doc.titlePage.source, false), 5.2));
    if (doc.titlePage.draftDate) draw.push(c(cleanInlineText(doc.titlePage.draftDate, false), 8.5));
    if (doc.titlePage.contact)
      cleanInlineText(doc.titlePage.contact, false).split('\n').forEach((line, li) =>
        draw.push({ ...c(line, 9.5 + li / 6), xPt: 1.5 * IN, align: 'left' }));
    if (doc.titlePage.copyright) draw.push(c(cleanInlineText(doc.titlePage.copyright, false), 10.2));
    out.push({ number: 0, label: 'title', widthPt, heightPt, background: 'white', draw });
  }

  pages.forEach((page, pi) => {
    const draw: DrawText[] = [];
    if (pi > 0) draw.push({ text: `${page.label}.`,
      xPt: FD_GEOMETRY.pageNumberRightIn * IN, yPt: 0.6 * IN,
      align: 'right', sizePt: 12, font: 'CourierPrime' }); // page number, top right
    page.lines.forEach((line, li) => {
      if (line.kind === 'blank' || line.text === '' && !line.rightText) return;
      const yPt = (spec.topIn + li / 6) * IN + 12; // baseline
      const { x, align } = xFor(line, widthPt, doc.elementSettings);
      const node = nodeById.get(line.nodeId);
      const asterisk = opts.revisedNodeIds?.has(line.nodeId) ?? false;
      // Dual-dialogue columns: left base 1.5in, right base 4.6in (29 chars
      // each); cue/parenthetical rows indent inside their column.
      const dualX = (baseIn: number, sub?: string) =>
        (baseIn + (sub === 'character' ? 0.7 : sub === 'parenthetical' ? 0.4 : 0)) * IN;
      if (line.text) draw.push({ text: line.text,
        xPt: line.kind === 'dualDialogue' ? dualX(1.5, line.subKind) : x,
        yPt, align: line.kind === 'dualDialogue' ? 'left' : align, sizePt: 12,
        font: line.kind === 'sceneHeading' ? 'CourierPrime-Bold' : 'CourierPrime',
        revisionAsterisk: asterisk });
      if (line.rightText)
        draw.push({ text: line.rightText, xPt: dualX(4.6, line.rightSubKind),
          yPt, align: 'left', sizePt: 12, font: 'CourierPrime' });
      // Revision asterisk column: FD Revisions Location=7.75" (samples).
      if (asterisk) draw.push({ text: '*', xPt: FD_GEOMETRY.revisionAsteriskIn * IN, yPt, align: 'left', sizePt: 12, font: 'CourierPrime' });
      if (opts.includeSceneNumbers && node?.kind === 'sceneHeading' && node.sceneNumber
          && line.kind === 'sceneHeading') {
        // FD SceneNumberOptions: LeftLocation=0.75, RightLocation=7.38.
        draw.push({ text: node.sceneNumber, xPt: FD_GEOMETRY.sceneNumberLeftIn * IN, yPt, align: 'left', sizePt: 12, font: 'CourierPrime' });
        draw.push({ text: node.sceneNumber, xPt: FD_GEOMETRY.sceneNumberRightIn * IN, yPt, align: 'right', sizePt: 12, font: 'CourierPrime' });
      }
    });
    out.push({ number: pi + 1, label: page.label, widthPt, heightPt,
      background: opts.pageColors?.[pi] ?? opts.revisionColor ?? 'white', draw });
  });

  return { pageSize: doc.pageSize, pages: out, watermark: opts.watermark, sceneEighths };
}
export { CHAR_W };
