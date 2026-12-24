// Final Draft .fdx (XML) serialize/parse. No XML dependency: a small,
// strict-enough tokenizer for the FDX subset. UTF-8 throughout, so Romanian
// diacritics (ă â î ș ț) pass through unescaped; only & < > " are escaped.
//
// P5 fidelity pass (evidence: fidelity/COMPARISON.md + SPEC-SOURCES.md,
// samples in fidelity/samples/):
//  - IMPORTER robust across FDX v1–v6 shapes. Genuine FD files put the body
//    <Content> FIRST and <TitlePage> (with its own <Content>) later; the old
//    parser took the last <Content> and returned 0 nodes / title-page blanks
//    on real files. Now TitlePage and HeaderAndFooter are extracted by
//    scope, the first remaining <Content> is the body, untyped
//    <Paragraph><DualDialogue> wrappers (FD v1 form) parse as dual dialogue,
//    namespaces/CDATA/single-quoted attrs/self-closing tags are tolerated,
//    and per-file <ElementSettings Type="…"> blocks are honoured.
//  - EXPORTER writes the genuine FD shape, in FD's element order:
//    Content, HeaderAndFooter, PageLayout (full attrs), one
//    <ElementSettings Type="…"> per element (FontSpec/ParagraphSpec/
//    Behavior), TitlePage, SmartType (text-content lists),
//    MoresAndContinueds, LockedPages, Revisions (Location=7.75),
//    SceneNumberOptions (0.75/7.38). The pre-P5 custom
//    <ElementSettings><Element> wrapper risked FD rendering blank pages
//    (Scrivener's history, COMPARISON finding 4). Version="3" matches the
//    genuine samples we validate against; defaults inside are the FD13-style
//    ElementSettings values (cue 3.50, parenthetical 3.00–5.50, …).
//  - Backward compatible: our pre-P5 exports (wrapper ElementSettings,
//    TitleField title page, Name-attr SmartType, old Revision attrs) still
//    parse losslessly. Unknown attributes we add (CustomKind, TitleField,
//    Label/CreatedAt on Revision, Labels on LockedPages) are ignored by FD.
import type { ElementKind, ElementSetting, HeaderFooter, InlineNote, Revision, RevisionColor, ScriptDocument, ScriptNode } from './types.ts';
import { resetIds } from './fountain.ts';
import { parseEmphasis } from './docx.ts';
import { ELEMENT_KINDS } from './types.ts';
import { cueWithExtension, splitCharacterName } from './keymap.ts';

export const escapeXml = (s: string) => s
  // Strip XML-1.0-invalid control chars (a pasted \x00 otherwise produces
  // a file Final Draft refuses to open); tab/newline/CR are valid.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NAMED_ENTITIES: Record<string, string> = {
  lt: '<', gt: '>', quot: '"', apos: "'", amp: '&',
};
/** Code point for a numeric character reference, or U+FFFD when the
 *  reference is out of range / a surrogate / NUL (never throws RangeError
 *  on hostile input like &#999999999; or &#x110000;). */
const entityChar = (cp: number): string =>
  Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
    ? String.fromCodePoint(cp) : '�';
/** Single-pass entity decode: &#38;#60; decodes to the literal "&#60;",
 *  not to "<" (no double-decoding), unknown entities pass through. */
export const unescapeXml = (s: string) => String(s ?? '').replace(
  /&(#x[0-9a-fA-F]+|#\d+|lt|gt|quot|apos|amp);/g,
  (whole, body: string) => {
    if (body[0] !== '#') return NAMED_ENTITIES[body] ?? whole;
    return body[1] === 'x'
      ? entityChar(parseInt(body.slice(2), 16))
      : entityChar(parseInt(body.slice(1), 10));
  });

/* Non-printing kinds map to FD outline types, never printing
   'General': section -> Outline 1/2/3 by depth, synopsis -> Summary,
   note/boneyard -> Note. Centered prints, so General+Center. */
const KIND_TO_FDX: Record<string, string> = {
  sceneHeading: 'Scene Heading', action: 'Action', character: 'Character',
  parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
  shot: 'Shot', centered: 'General', lyric: 'Lyric', section: 'Outline 1',
  synopsis: 'Summary', note: 'Note', boneyard: 'Note',
};
const FDX_TO_KIND: Record<string, ScriptNode['kind']> = {
  'Scene Heading': 'sceneHeading', Action: 'action', Character: 'character',
  Parenthetical: 'parenthetical', Dialogue: 'dialogue', Transition: 'transition',
  Shot: 'shot', General: 'action', 'Cast List': 'action',
  'New Act': 'centered', 'End of Act': 'centered', Sequence: 'section',
  'Outline 1': 'section', 'Outline 2': 'section', 'Outline 3': 'section',
  Summary: 'synopsis', Note: 'boneyard',
  Lyric: 'lyric', Lyrics: 'lyric',
};
/** FD/WGA cycle incl. Tan + second cycle (FD KB, SPEC-SOURCES §1). */
export const REVISION_CYCLE: RevisionColor[] = [
  'white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon',
  'cherry', 'tan',
  'white2', 'blue2', 'pink2', 'yellow2', 'green2', 'goldenrod2', 'buff2',
  'salmon2', 'cherry2', 'tan2',
];
export const revisionColorName = (c: RevisionColor): string => {
  const base = String(c ?? '').replace(/2$/, '') || 'white';
  const name = base[0].toUpperCase() + base.slice(1);
  return c.endsWith('2') ? `2nd ${name}` : name;
};
const colorFromName = (name: string): RevisionColor | undefined => {
  const m = name.trim().toLowerCase().match(/^(2nd\s+)?(white|blue|pink|yellow|green|goldenrod|buff|salmon|cherry|tan)\b/);
  return m ? ((m[2] + (m[1] ? '2' : '')) as RevisionColor) : undefined;
};
export const REVISION_HEX: Record<string, string> = {
  white: '#FFFFFF', blue: '#7FB2E5', pink: '#F2A7C3', yellow: '#F5E98A',
  green: '#8FD694', goldenrod: '#E3C878', buff: '#D9C29A',
  salmon: '#F2A18F', cherry: '#E88CA0', tan: '#D8B98A',
  white2: '#FFFFFF', blue2: '#7FB2E5', pink2: '#F2A7C3', yellow2: '#F5E98A',
  green2: '#8FD694', goldenrod2: '#E3C878', buff2: '#D9C29A',
  salmon2: '#F2A18F', cherry2: '#E88CA0', tan2: '#D8B98A',
};
/** FD writes colours as 16-bit-per-channel hex (#RRRRGGGGBBBB). */
const hex16 = (hex: string) => {
  const m = hex.match(/^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/);
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase() : hex;
};
/** Revision page tints as written by genuine FD (rsdoiel samples). */
const REVISION_PAGE_HEX16: Record<string, string> = {
  white: '#FFFFFFFFFFFF', blue: '#C6C6EDEDFEFE', pink: '#FDFDCCCCD4D4',
  yellow: '#FDFDFFFFABAB', green: '#D1D1FEFED0D0', goldenrod: '#FAFACDCD3939',
  buff: '#FCFCEDED9D9D', salmon: '#F8F8AEAE8E8E', cherry: '#FBFBA4A4B4B4',
  tan: '#FDFDF1F1C7C7',
};
const pageHex16 = (c: string) =>
  REVISION_PAGE_HEX16[c] ?? REVISION_PAGE_HEX16[c.replace(/2$/, '')] ?? '#FFFFFFFFFFFF';
const TITLE_FIELDS = ['title', 'credit', 'author', 'source', 'draftDate', 'contact', 'copyright', 'notes'] as const;

const SETTING_KINDS: ElementKind[] = ['sceneHeading', 'action', 'character',
  'parenthetical', 'dialogue', 'transition', 'shot'];
/** FD default ElementSettings (SPEC-SOURCES §2a). RightIndent = absolute
 *  right edge in inches. A4 keeps the same absolute edges (fixed 60ch text
 *  width; the right margin absorbs the narrower page), so pageSize does not
 *  change the values — it is kept in the signature for callers. */
export function defaultElementSettings(
  pageSize: 'us-letter' | 'a4' = 'us-letter',
): Partial<Record<ElementKind, ElementSetting>> {
  void pageSize;
  const base = { fontName: 'Courier Final Draft', fontSizePt: 12, firstIndentIn: 0 };
  const mk = (left: number, rightEdge: number, before: number,
    extra: Partial<ElementSetting> = {}): ElementSetting => ({
    ...base, leftIndentIn: left, rightIndentIn: rightEdge,
    spaceBeforePt: before, spaceAfterPt: 0, alignment: 'left', ...extra });
  return {
    sceneHeading: mk(1.5, 7.5, 24, { allCaps: true }),
    action: mk(1.5, 7.5, 12),
    character: mk(3.5, 7.25, 12, { allCaps: true }),
    parenthetical: mk(3.0, 5.5, 0, { firstIndentIn: -0.1 }),
    dialogue: mk(2.5, 6.0, 0),
    transition: mk(5.5, 7.1, 12, { alignment: 'right', allCaps: true }),
    shot: mk(1.5, 7.5, 24, { allCaps: true }),
  };
}
const f2 = (n: number) => (Number.isFinite(n) ? n : 0).toFixed(2);
const alignCap = (a: string) => a ? a[0].toUpperCase() + a.slice(1) : 'Left';
/** FD Behavior per element (rsdoiel samples): paginate-as / return-key / shortcut. */
const BEHAVIOR: Record<string, [string, string, number]> = {
  General: ['General', 'General', 0],
  'Scene Heading': ['Scene Heading', 'Action', 1],
  Action: ['Action', 'Action', 2],
  Character: ['Character', 'Dialogue', 3],
  Parenthetical: ['Parenthetical', 'Dialogue', 4],
  Dialogue: ['Dialogue', 'Action', 5],
  Transition: ['Transition', 'Scene Heading', 6],
  Shot: ['Scene Heading', 'Action', 7],
  'Cast List': ['Action', 'Action', 8],
};

interface ParaOpts { revisionId?: string; revisionColor?: string; notes?: InlineNote[]; }
function para(type: string | null, text: string, attrs = '', opts: ParaOpts = {}): string {
  const revId = opts.revisionId ?? '0';
  const color = opts.revisionId && opts.revisionColor
    ? hex16(REVISION_HEX[opts.revisionColor] ?? opts.revisionColor)
    : '#000000000000';
  const textAttrs = (style: string) =>
    ` AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="${color}" ` +
    `Font="Courier Final Draft" RevisionID="${escapeXml(revId)}" Size="12" Style="${style}"`;
  // Fountain emphasis -> FDX styled Text runs (best-effort, lossless for ours).
  const runs = parseEmphasis(text).map(run => {
    const style = [run.bold && 'Bold', run.italic && 'Italic',
      run.underline && 'Underline'].filter(Boolean).join('+');
    return `<Text${textAttrs(style)}>${escapeXml(run.text)}</Text>`;
  }).join('');
  const notes = (opts.notes ?? []).map(n =>
    `<ScriptNote${n.category ? ` Category="${escapeXml(n.category)}"` : ''}>` +
    `<Paragraph Type="General"><Text${textAttrs('')}>${escapeXml(n.text)}</Text></Paragraph></ScriptNote>`).join('');
  const revPara = opts.revisionId ? ` RevisionID="${escapeXml(opts.revisionId)}"` : '';
  const typeAttr = type ? ` Type="${type}"` : '';
  return `<Paragraph${typeAttr}${attrs}${revPara}>${runs || `<Text${textAttrs('')}></Text>`}${notes}</Paragraph>`;
}

export interface FdxOptions {
  revisions?: Revision[];
  /** false -> SceneNumberOptions ShowNumbersOnLeft/Right = No. */
  sceneNumbers?: boolean;
  sceneNumbersInExport?: boolean;
}
export function serializeFdx(doc: ScriptDocument, opts: FdxOptions = {}): string {
  const revisions = opts.revisions ?? doc.revisions ?? [];
  const revColor = new Map(revisions.map(r => [r.id, r.color]));
  const body: string[] = [];
  for (const n of doc.nodes) {
    const po: ParaOpts = { revisionId: n.revisionId,
      revisionColor: n.revisionId ? revColor.get(n.revisionId) : undefined, notes: n.notes };
    if (n.kind === 'pageBreak') { body.push('<Paragraph Type="Action"><Text></Text><PageBreak/></Paragraph>'); continue; }
    if (n.kind === 'dualDialogue') {
      const side = (b: typeof n.left) => [
        para('Character', cueWithExtension(b.character, b.extension), '', po),
        ...(b.parenthetical ? [para('Parenthetical', b.parenthetical, '', po)] : []),
        para('Dialogue', b.dialogue, '', po)].join('');
      const rev = n.revisionId ? ` RevisionID="${escapeXml(n.revisionId)}"` : '';
      // FD form: untyped outer Paragraph wrapping <DualDialogue> (v1 sample).
      body.push(`<Paragraph${rev}><DualDialogue>${side(n.left)}${side(n.right)}</DualDialogue></Paragraph>`);
      continue;
    }
    // Kinds FDX has no native type for keep a CustomKind attribute so our own
    // round-trip is lossless; Final Draft ignores unknown attributes.
    const custom = ['centered', 'lyric', 'section', 'synopsis', 'note', 'boneyard'].includes(n.kind)
      ? ` CustomKind="${n.kind}"${n.kind === 'centered' ? ' Alignment="Center"' : ''}` : '';
    const num = n.kind === 'sceneHeading' && n.sceneNumber ? ` Number="${escapeXml(n.sceneNumber)}"` : '';
    const charId = n.kind === 'character' && n.characterId
      ? ` CustomCharacterId="${escapeXml(n.characterId)}"` : '';
    const depth = n.kind === 'section'
      ? ` CustomDepth="${Number.isFinite(n.depth) ? Math.min(99, Math.max(1, Math.floor(n.depth))) : 1}"` : '';
    const displayText = n.kind === 'character' && n.extension
        && !n.text.toUpperCase().endsWith(n.extension.toUpperCase())
      ? `${n.text} ${n.extension}` : n.text;
    const fdxType = n.kind === 'section'
      ? `Outline ${Math.min(3, Math.max(1,
          Number.isFinite(n.depth) ? Math.floor(n.depth) : 1))}`
      : Object.prototype.hasOwnProperty.call(KIND_TO_FDX, n.kind)
        ? KIND_TO_FDX[n.kind] : 'Action';
    body.push(para(fdxType, displayText, num + custom + charId + depth, po));
  }

  // --- HeaderAndFooter (FD shape: Header/Footer > Paragraph, page label) ---
  const hf = doc.headerFooter;
  const hfSide = (tag: string, text?: string, align?: string) => {
    const a = alignCap(align ?? 'right');
    const inner = text
      ? `<Text AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style="">${escapeXml(text)}</Text>`
      : tag === 'Header'
        ? `<DynamicLabel Type="Page #"/><Text AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style="">.</Text>`
        : `<Text AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style=""></Text>`;
    return `<${tag}><Paragraph Alignment="${a}" FirstIndent="0.00" Leading="Regular" ` +
      `LeftIndent="1.25" RightIndent="-1.00" SpaceBefore="0" Spacing="1" StartsNewPage="No">` +
      `${inner}<Tabstops><Tabstop Position="4.50" Type="Center"/>` +
      `<Tabstop Position="7.25" Type="Right"/></Tabstops></Paragraph></${tag}>`;
  };
  const hfXml = hf && (hf.header || hf.footer)
    ? `<HeaderAndFooter FooterFirstPage="Yes" FooterVisible="${hf.footer ? 'Yes' : 'No'}" ` +
      `HeaderFirstPage="${hf.headerStartsOnSecondPage ? 'No' : 'Yes'}" HeaderVisible="Yes" StartingPage="1">` +
      `${hfSide('Header', hf.header, hf.headerAlignment)}` +
      `${hfSide('Footer', hf.footer, hf.footerAlignment)}</HeaderAndFooter>` : '';

  // --- PageLayout (full FD attribute set) ---
  const pageXml =
    `<PageLayout BackgroundColor="#FFFFFFFFFFFF" BottomMargin="72" ` +
    `BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal" FooterMargin="36" ` +
    `ForegroundColor="#000000000000" HeaderMargin="36" InvisiblesColor="#808080808080" ` +
    `TopMargin="72" UsesSmartQuotes="No">` +
    (doc.pageSize === 'a4'
      ? '<PageSize Height="11.69" Width="8.27"/>'
      : '<PageSize Height="11.00" Width="8.50"/>') +
    `<AutoCastList AddParentheses="Yes" AutomaticallyGenerate="Yes" CastListElement="Cast List"/>` +
    `</PageLayout>`;

  // --- ElementSettings: one FD block per element type ---
  const settings = { ...defaultElementSettings(doc.pageSize), ...doc.elementSettings };
  const settingBlock = (type: string, e: ElementSetting) => {
    const style = [e.bold && 'Bold', e.italic && 'Italic', e.underline && 'Underline',
      e.allCaps && 'AllCaps'].filter(Boolean).join('+');
    const [paginateAs, returnKey, shortcut] = (Object.prototype.hasOwnProperty.call(BEHAVIOR, type)
      ? BEHAVIOR[type] : undefined) ?? [type, 'Action', 0];
    return `<ElementSettings Type="${type}">` +
      `<FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" ` +
      `Font="${escapeXml(e.fontName)}" RevisionID="0" Size="${Number.isFinite(e.fontSizePt) ? e.fontSizePt : 12}" Style="${style}"/>` +
      `<ParagraphSpec Alignment="${alignCap(e.alignment)}" FirstIndent="${f2(e.firstIndentIn ?? 0)}" ` +
      `Leading="Regular" LeftIndent="${f2(e.leftIndentIn)}" RightIndent="${f2(e.rightIndentIn)}" ` +
      `SpaceBefore="${Number.isFinite(e.spaceBeforePt) ? Math.round(e.spaceBeforePt) : 0}" Spacing="1" StartsNewPage="No"` +
      (e.spaceAfterPt ? ` SpaceAfter="${f2(e.spaceAfterPt)}"` : '') + '/>' +
      `<Behavior PaginateAs="${paginateAs}" ReturnKey="${returnKey}" Shortcut="${shortcut}"/>` +
      `</ElementSettings>`;
  };
  const general: ElementSetting = { ...settings.action!, spaceBeforePt: 0 };
  const castList: ElementSetting = { ...settings.action!, spaceBeforePt: 0, allCaps: true };
  const settingsXml = settingBlock('General', general) +
    SETTING_KINDS.map(k => settingBlock(KIND_TO_FDX[k] ?? 'Action', settings[k]!)).join('') +
    settingBlock('Cast List', castList);

  // --- TitlePage (FD shape: Content of untyped paragraphs) ---
  const tp = doc.titlePage;
  const customTitleFields = Object.keys(tp).filter(k =>
    !(TITLE_FIELDS as readonly string[]).includes(k) && tp[k]
    && /^[A-Za-z][\w-]*$/.test(k)
    && !['__proto__', 'constructor', 'prototype'].includes(k));
  const titleParas = [...TITLE_FIELDS.filter(f => tp[f]), ...customTitleFields].map(f =>
    para(null, tp[f]!, ` Alignment="${f === 'contact' ? 'Left' : 'Center'}" TitleField="${escapeXml(f)}"`)).join('');
  const title = titleParas ? `<TitlePage><Content>${titleParas}</Content></TitlePage>` : '';

  // --- SmartType (FD text-content lists) ---
  const characters = [...new Set(doc.nodes.filter(n => n.kind === 'character')
    .map(n => n.text.replace(/\s*\(.*\)\s*$/, '').trim()).filter(Boolean))];
  const locations = [...new Set(doc.nodes.filter(n => n.kind === 'sceneHeading')
    .map(n => n.text.replace(/^(INT\.?\/EXT\.?|INT\.|EXT\.|I\/E\.)\s*/i, '')
      .split(/\s+-\s+/)[0].trim()).filter(Boolean))];
  const list = (tag: string, item: string, values: string[]) =>
    `<${tag}>${values.map(v => `<${item}>${escapeXml(v)}</${item}>`).join('')}</${tag}>`;
  const smart = `<SmartType>${list('Characters', 'Character', characters)}` +
    `${list('Extensions', 'Extension', ['(V.O.)', '(O.S.)', '(O.C.)'])}` +
    `<SceneIntros Separator="">${['INT.', 'EXT.', 'INT./EXT.']
      .map(v => `<SceneIntro>${v}</SceneIntro>`).join('')}</SceneIntros>` +
    `${list('Locations', 'Location', locations)}` +
    `${list('TimesOfDay', 'TimeOfDay', ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER'])}` +
    `${list('Transitions', 'Transition', ['CUT TO:', 'FADE IN:', 'FADE OUT', 'DISSOLVE TO:', 'MATCH CUT TO:'])}` +
    `</SmartType>`;

  const mores = `<MoresAndContinueds>` +
    `<FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" ` +
    `Font="Courier Final Draft" RevisionID="0" Size="12" Style=""/>` +
    `<DialogueBreaks AutomaticCharacterContinueds="Yes" BottomOfPage="Yes" ` +
    `DialogueBottom="(MORE)" DialogueTop="(CONT'D)" TopOfNext="Yes"/>` +
    `<SceneBreaks ContinuedNumber="No" SceneBottom="(CONTINUED)" SceneBottomOfPage="No" ` +
    `SceneTop="CONTINUED:" SceneTopOfNext="No"/></MoresAndContinueds>`;

  // JSON [index,label] pairs: a comma-joined list lost sparse indices
  // ({2:'3A'} re-parsed as {0:'3A'}) and split labels containing commas.
  const lockedLabels = doc.lockedPageLabels
    && Object.keys(doc.lockedPageLabels).length
    ? JSON.stringify(Object.entries(doc.lockedPageLabels)
        .filter(([k]) => Number.isInteger(+k) && +k >= 0)
        .sort((a, b) => +a[0] - +b[0]).map(([k, v]) => [+k, String(v)])) : '';
  const locked = lockedLabels
    ? `<LockedPages Labels="${escapeXml(lockedLabels)}"/>` : '<LockedPages/>';

  // --- Revisions (FD sets; defaults Blue…Tan when the doc has none) ---
  const sets: Revision[] = revisions.length ? revisions
    : REVISION_CYCLE.slice(1, 10).map((color, i) => ({
        id: String(i + 1), color, label: revisionColorName(color), createdAt: '' }));
  const foundIdx = sets.findIndex(r => r.id === doc.currentRevisionId);
  const activeIdx = Math.max(0, foundIdx);
  const revXml = `<Revisions ActiveSet="${activeIdx + 1}" Location="7.75" ` +
    `RevisionMode="${foundIdx >= 0 ? 'Yes' : 'No'}" RevisionsShown="All" ` +
    `ShowAllMarks="No" ShowAllSets="No" ShowPageColor="No">` +
    sets.map(r => `<Revision Color="${hex16(REVISION_HEX[r.color] ?? '#000000')}" ` +
      `FullRevision="No" ID="${escapeXml(r.id)}" Mark="*" Name="${revisionColorName(r.color)}" ` +
      `PageColor="${pageHex16(r.color)}" Style=""` +
      (r.label && r.label !== revisionColorName(r.color) ? ` Label="${escapeXml(r.label)}"` : '') +
      (r.createdAt ? ` CreatedAt="${escapeXml(r.createdAt)}"` : '') + '/>').join('') +
    `</Revisions>`;

  const sceneNumsOn = opts.sceneNumbers !== false &&
    opts.sceneNumbersInExport !== false;
  const sceneNums = `<SceneNumberOptions LeftLocation="0.75" NumberScheme="1A" ` +
    `RightLocation="7.38" ShowNumbersOnLeft="${sceneNumsOn ? 'Yes' : 'No'}" ` +
    `ShowNumbersOnRight="${sceneNumsOn ? 'Yes' : 'No'}"/>`;

  // FD element order (genuine samples): Content first, TitlePage later.
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n` +
    `<FinalDraft DocumentType="Script" Template="No" Version="3">` +
    `<Content>${body.join('')}</Content>${hfXml}${pageXml}${settingsXml}` +
    `${title}${smart}${mores}${locked}${revXml}${sceneNums}</FinalDraft>\n`;
}

// --- Parser: tokenize Paragraph elements, honouring DualDialogue nesting ---
interface RawPara {
  type: string; attrs: Record<string, string>; text: string;
  children?: RawPara[]; pageBreak?: boolean; notes: InlineNote[];
  revisionId?: string; sceneProps?: Record<string, string>;
}

const attrMap = (s: string) => Object.fromEntries(
  [...s.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(x => [x[1], unescapeXml(x[2] ?? x[3] ?? '')]));

// --- Linear-time block scanners -------------------------------------------
// The lazy-regex forms (/<TitlePage\b[^>]*>([\s\S]*?)<\/TitlePage>/ etc.)
// are quadratic on hostile input: 10k unclosed '<TitlePage>' opens each
// rescan to EOF. These indexOf scanners preserve the regex semantics
// (first open, first close of the same name ends the block) in O(n).
interface XmlBlock { attrs: string; inner: string; start: number; end: number }
/** First '<tag' with a word boundary at/after `from`; gt = its '>' index. */
/** Index of the '>' ending a tag, ignoring '>' inside quoted attr values
 *  (Number="a>b" used to truncate the tag and lose following attrs). */
function findTagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const c = xml[i];
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  return -1;
}
function findTagOpen(xml: string, tag: string, from = 0):
    { start: number; gt: number } | null {
  const needle = `<${tag}`;
  for (let at = xml.indexOf(needle, from); at >= 0;
       at = xml.indexOf(needle, at + 1)) {
    const after = xml[at + needle.length];
    if (after !== undefined && /[A-Za-z0-9_]/.test(after)) continue;
    const gt = findTagEnd(xml, at + needle.length);
    if (gt < 0) return null;
    return { start: at, gt };
  }
  return null;
}
/** Remove XML comments (ghost paragraphs inside <!-- --> must not parse),
 *  preserving CDATA content verbatim. */
function stripXmlComments(xml: string): string {
  let out = '', i = 0;
  while (i < xml.length) {
    const comment = xml.indexOf('<!--', i);
    const cdata = xml.indexOf('<![CDATA[', i);
    if (comment < 0) return out + xml.slice(i);
    if (cdata >= 0 && cdata < comment) {
      const end = xml.indexOf(']]>', cdata + 9);
      if (end < 0) return out + xml.slice(i);
      out += xml.slice(i, end + 3); i = end + 3; continue;
    }
    const end = xml.indexOf('-->', comment + 4);
    out += xml.slice(i, comment);
    if (end < 0) return out; // unclosed comment swallows the rest
    i = end + 3;
  }
  return out;
}
/** First <tag ...>inner</tag> block at/after `from` (regex-lazy semantics). */
function extractBlock(xml: string, tag: string, from = 0): XmlBlock | null {
  const open = findTagOpen(xml, tag, from);
  if (!open) return null;
  const closeNeedle = `</${tag}>`;
  const closeAt = xml.indexOf(closeNeedle, open.gt + 1);
  if (closeAt < 0) return null;
  return {
    attrs: xml.slice(open.start + tag.length + 1, open.gt),
    inner: xml.slice(open.gt + 1, closeAt),
    start: open.start, end: closeAt + closeNeedle.length,
  };
}
const removeBlock = (xml: string, b: XmlBlock) =>
  xml.slice(0, b.start) + xml.slice(b.end);
/** Attr string of the first self-closing <tag .../> (regex /<tag\b([^>]*?)\/>/). */
function selfClosingAttrs(xml: string, tag: string, from = 0):
    { attrs: string; end: number } | null {
  let at = from;
  for (;;) {
    const open = findTagOpen(xml, tag, at);
    if (!open) return null;
    if (xml[open.gt - 1] === '/')
      return { attrs: xml.slice(open.start + tag.length + 1, open.gt), end: open.gt + 1 };
    at = open.gt + 1;
  }
}

function parseParagraphs(xml: string): RawPara[] {
  const out: RawPara[] = []; const stack: RawPara[] = [];
  const noteStack: { category?: string; texts: string[] }[] = [];
  let inText = false; let style = '';
  const appendText = (t: string) => {
    if (!stack.length) return;
    if (!t) return;
    let wrapped = style.includes('Bold') && style.includes('Italic') ? `***${t}***`
      : style.includes('Bold') ? `**${t}**`
      : style.includes('Italic') ? `*${t}*` : t;
    if (style.includes('Underline')) wrapped = `_${wrapped}_`;
    stack[stack.length - 1].text += wrapped;
  };
  // Linear tokenizer (the equivalent regex is quadratic on '<Paragraph '
  // repeated with no '>': [^>]* rescans to EOF per attempt). Token
  // semantics match that regex: CDATA sections, the six known tags with a
  // word boundary, and text runs between '<'s; a '<' that starts no known
  // tag is skipped and the following text is a text run.
  const TAGS = ['Paragraph', 'DualDialogue', 'Text', 'PageBreak',
    'ScriptNote', 'SceneProperties'];
  let pos = 0;
  while (pos < xml.length) {
    let close = false, tag = '', attrStr = '';
    if (xml.startsWith('<![CDATA[', pos)) {
      const end = xml.indexOf(']]>', pos + 9);
      if (end >= 0) {
        if (inText) appendText(xml.slice(pos + 9, end));
        pos = end + 3; continue;
      }
      pos++; continue; // unclosed CDATA: '<' skipped, rest is text
    }
    if (xml[pos] !== '<') {
      const next = xml.indexOf('<', pos);
      const chunk = next < 0 ? xml.slice(pos) : xml.slice(pos, next);
      if (inText) appendText(unescapeXml(chunk));
      pos = next < 0 ? xml.length : next;
      continue;
    }
    let j = pos + 1;
    if (xml[j] === '/') { close = true; j++; }
    const name = TAGS.find(t => xml.startsWith(t, j) &&
      !/[A-Za-z0-9_]/.test(xml[j + t.length] ?? ''));
    if (!name) { pos++; continue; }
    const gt = findTagEnd(xml, j + name.length);
    if (gt < 0) {
      // No '>' left in the input: no tag can match again; the remainder
      // is text runs separated by skipped '<'s.
      if (inText) appendText(unescapeXml(xml.slice(pos + 1).replace(/</g, '')));
      break;
    }
    tag = name;
    attrStr = xml.slice(j + name.length, gt);
    pos = gt + 1;
    const selfClosing = !close && /\/\s*$/.test(attrStr);
    if (tag === 'Text') {
      if (selfClosing) continue;
      inText = !close;
      if (!close) {
        const a = attrMap(attrStr); style = a.Style ?? '';
        if (a.RevisionID && a.RevisionID !== '0' && stack.length
            && !stack[stack.length - 1].revisionId)
          stack[stack.length - 1].revisionId = a.RevisionID;
      } else style = '';
      continue;
    }
    if (tag === 'PageBreak' && stack.length) { stack[stack.length - 1].pageBreak = true; continue; }
    if (tag === 'SceneProperties') {
      if (!close && stack.length) stack[stack.length - 1].sceneProps = attrMap(attrStr);
      continue;
    }
    if (tag === 'ScriptNote') {
      if (!close && !selfClosing) noteStack.push({ category: attrMap(attrStr).Category, texts: [] });
      else if (close) {
        const note = noteStack.pop();
        if (note && stack.length) stack[stack.length - 1].notes.push({
          id: `note-${stack[stack.length - 1].notes.length + 1}`,
          text: note.texts.join('\n'),
          category: note.category as InlineNote['category'],
        });
      }
      continue;
    }
    if (tag === 'DualDialogue') {
      if (!close && !selfClosing) {
        if (stack.length) stack[stack.length - 1].type = 'Dual Dialogue';
        else stack.push({ type: 'Dual Dialogue', attrs: { __synthetic: '1' },
          text: '', children: [], notes: [] });
      } else if (close && stack.length
          && stack[stack.length - 1].attrs.__synthetic) {
        // DualDialogue directly under Content (no outer Paragraph).
        out.push(stack.pop()!);
      }
      continue;
    }
    if (!close) {
      const a = attrMap(attrStr);
      const para: RawPara = { type: a.Type ?? '', attrs: a, text: '', children: [],
        notes: [], revisionId: a.RevisionID !== '0' ? a.RevisionID : undefined };
      if (selfClosing) {
        if (noteStack.length) noteStack[noteStack.length - 1].texts.push('');
        else if (stack.length) stack[stack.length - 1].children!.push(para);
        else out.push(para);
      } else stack.push(para);
    } else {
      const done = stack.pop(); if (!done) continue;
      if (noteStack.length && stack.length) {
        noteStack[noteStack.length - 1].texts.push(done.text);
      } else if (stack.length) stack[stack.length - 1].children!.push(done);
      else out.push(done);
    }
  }
  // Unclosed paragraphs (truncated file): surface what we have, never lose text.
  while (stack.length) {
    const done = stack.shift()!;
    if (done.text || done.children?.length) out.push(done);
  }
  return out;
}

export function parseFdx(input: string): ScriptDocument {
  resetIds(); let c = 0; const id = () => `n${++c}`;
  // Garbage in, sane empty document out (with a warning) — never throw on
  // a mislabelled/binary/empty file; the caller decides how to surface it.
  if (typeof input !== 'string' || !input.trim())
    return { id: 'doc', titlePage: {}, nodes: [], pageSize: 'us-letter',
      warnings: ['empty input; no script blocks found'] };
  // Tolerate namespace prefixes (<fd:Paragraph>) from some converters.
  let xml = stripXmlComments(input.replace(/^\uFEFF/, ''))
    .replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1');

  // --- TitlePage: extract by scope (its <Content> is NOT the body) ---
  const titlePage: ScriptDocument['titlePage'] = {};
  const tpBlock = extractBlock(xml, 'TitlePage');
  if (tpBlock) {
    xml = removeBlock(xml, tpBlock);
    const hfInTitle = extractBlock(tpBlock.inner, 'HeaderAndFooter');
    const tpInner = hfInTitle ? removeBlock(tpBlock.inner, hfInTitle)
      : tpBlock.inner;
    const content = extractBlock(tpInner, 'Content')?.inner ?? tpInner;
    const paras = parseParagraphs(content);
    let tagged = false;
    for (const p of paras) {
      const f = p.attrs.TitleField;
      if (f && /^[A-Za-z][\w-]*$/.test(f)
          && !['__proto__', 'constructor', 'prototype'].includes(f)) {
        titlePage[f] = titlePage[f] ? `${titlePage[f]}\n${p.text}` : p.text;
        tagged = true;
      }
    }
    if (!tagged) {
      const lines = paras.map(p => p.text.replace(/[*_]/g, '').trim()).filter(Boolean);
      if (lines.length) {
        titlePage.title = lines[0];
        let i = 1;
        if (lines[i] && /^(written by|scris de|by)$/i.test(lines[i])) {
          titlePage.credit = lines[i++]; titlePage.author = lines[i++];
        } else if (lines[i]) titlePage.author = lines[i++];
        for (; i < lines.length; i++) {
          const line = lines[i];
          if (/copyright|©/i.test(line) && !titlePage.copyright) titlePage.copyright = line;
          else if (/^\d{4}(-\d{2}-\d{2})?$/.test(line) && !titlePage.draftDate) titlePage.draftDate = line;
          else titlePage.contact = titlePage.contact ? `${titlePage.contact}\n${line}` : line;
        }
      }
    }
  }

  // --- HeaderAndFooter (FD shape + our pre-P5 shape) ---
  let headerFooter: HeaderFooter | undefined;
  const hfBlock = extractBlock(xml, 'HeaderAndFooter');
  if (hfBlock) {
    xml = removeBlock(xml, hfBlock);
    const side = (tag: string) => {
      const sec = extractBlock(hfBlock.inner, tag)?.inner;
      if (!sec) return undefined;
      const paraOpen = findTagOpen(sec, 'Paragraph');
      const align = attrMap(paraOpen
        ? sec.slice(paraOpen.start + 'Paragraph'.length + 1, paraOpen.gt)
        : '').Alignment;
      const textParts: string[] = [];
      for (let tb = extractBlock(sec, 'Text'); tb;
           tb = extractBlock(sec, 'Text', tb.end))
        textParts.push(unescapeXml(tb.inner));
      const text = textParts.join('').trim();
      if (!text || text === '.') return undefined;
      return { text, alignment: (align ?? 'Right').toLowerCase() };
    };
    const h = side('Header'), f = side('Footer');
    if (h || f) headerFooter = {
      ...(h ? { header: h.text, headerAlignment: h.alignment as HeaderFooter['headerAlignment'] } : {}),
      ...(f ? { footer: f.text, footerAlignment: f.alignment as HeaderFooter['footerAlignment'] } : {}),
      ...(attrMap(hfBlock.attrs).HeaderFirstPage === 'No'
        || attrMap(hfBlock.attrs).HeaderStartsOnSecondPage === 'Yes'
        ? { headerStartsOnSecondPage: true } : {}),
    };
  }

  // --- ElementSettings: FD per-type blocks + pre-P5 wrapper shape ---
  let elementSettings: ScriptDocument['elementSettings'];
  const parseSetting = (type: string, inner: string) => {
    if (type === 'General' || type === 'Cast List') return;
    const kind = Object.prototype.hasOwnProperty.call(FDX_TO_KIND, type)
      ? FDX_TO_KIND[type] : undefined;
    if (!kind || !SETTING_KINDS.includes(kind)) return;
    const ps = attrMap(selfClosingAttrs(inner, 'ParagraphSpec')?.attrs ?? '');
    const fs = attrMap(selfClosingAttrs(inner, 'FontSpec')?.attrs ?? '');
    const style = fs.Style ?? '';
    const num = (v: string | undefined, fallback: number) => {
      const n = parseFloat(v ?? '');
      return Number.isFinite(n) ? n : fallback;
    };
    (elementSettings ??= {})[kind] = {
      leftIndentIn: num(ps.LeftIndent, 1.5),
      rightIndentIn: num(ps.RightIndent, 7.5),
      firstIndentIn: num(ps.FirstIndent, 0),
      spaceBeforePt: num(ps.SpaceBefore, 0),
      spaceAfterPt: num(ps.SpaceAfter, 0),
      alignment: (ps.Alignment ?? 'Left').toLowerCase() as ElementSetting['alignment'],
      fontName: fs.Font ?? fs.Name ?? 'Courier Final Draft',
      fontSizePt: num(fs.Size, 12),
      ...(style.includes('Bold') ? { bold: true } : {}),
      ...(style.includes('Italic') ? { italic: true } : {}),
      ...(style.includes('Underline') ? { underline: true } : {}),
      ...(style.includes('AllCaps') || ps.AllCaps === 'Yes' ? { allCaps: true } : {}),
    };
  };
  for (let b = extractBlock(xml, 'ElementSettings'); b;
       b = extractBlock(xml, 'ElementSettings', b.end)) {
    const type = attrMap(b.attrs).Type;
    if (type) parseSetting(type, b.inner);
  }
  const esWrapperAt = xml.indexOf('<ElementSettings>');
  if (esWrapperAt >= 0) {
    const wrapper = extractBlock(xml, 'ElementSettings', esWrapperAt);
    if (wrapper)
      for (let b = extractBlock(wrapper.inner, 'Element'); b;
           b = extractBlock(wrapper.inner, 'Element', b.end)) {
        const type = attrMap(b.attrs).Type;
        if (type) parseSetting(type, b.inner);
      }
  }
  if (elementSettings && !Object.keys(elementSettings).length) elementSettings = undefined;

  const pageSizeTag = selfClosingAttrs(xml, 'PageSize');
  const pageW = parseFloat(attrMap(pageSizeTag?.attrs ?? '').Width ?? '8.5');
  const pageSize = pageW < 8.4 ? 'a4' as const : 'us-letter' as const;

  // --- Revisions (FD sets + pre-P5 shape) ---
  const revisionTags: string[] = [];
  for (let r = selfClosingAttrs(xml, 'Revision'); r;
       r = selfClosingAttrs(xml, 'Revision', r.end))
    revisionTags.push(r.attrs);
  const revisions: Revision[] = revisionTags.map(attrs => {
    const a = attrMap(attrs);
    const color = colorFromName(a.Name ?? '')
      ?? (REVISION_CYCLE.includes(a.Color as RevisionColor)
        ? a.Color as RevisionColor : 'white');
    return { id: a.ID ?? '', color,
      label: a.Label ?? a.Name ?? revisionColorName(color),
      createdAt: a.CreatedAt ?? '' };
  }).filter(r => r.id);
  const revOpen = findTagOpen(xml, 'Revisions');
  const revBlock = attrMap(revOpen
    ? xml.slice(revOpen.start + 'Revisions'.length + 1, revOpen.gt) : '');
  const currentRevisionId = revBlock.RevisionMode === 'Yes'
    ? revisions[parseInt(revBlock.ActiveSet ?? '1', 10) - 1]?.id : undefined;

  const lockedLabels = attrMap(selfClosingAttrs(xml, 'LockedPages')?.attrs ?? '').Labels;
  let lockedPageLabels: Record<number, string> | undefined;
  if (lockedLabels) {
    try {
      const parsed = JSON.parse(lockedLabels) as unknown;
      if (Array.isArray(parsed))
        lockedPageLabels = Object.fromEntries(parsed
          .filter((p): p is [number, string] => Array.isArray(p)
            && Number.isInteger(p[0]) && p[0] >= 0 && typeof p[1] === 'string'));
    } catch { /* legacy comma-joined labels */ }
    lockedPageLabels ??= Object.fromEntries(
      lockedLabels.split(',').map((v, i) => [i, v]));
    if (!Object.keys(lockedPageLabels).length) lockedPageLabels = undefined;
  }

  // --- Body: first <Content> left after TitlePage/HF extraction ---
  const bodyXml = extractBlock(xml, 'Content')?.inner ?? xml;
  const bodyParas = parseParagraphs(bodyXml);
  const nodes: ScriptNode[] = [];
  const flatten = (list: RawPara[]): RawPara[] => {
    const out: RawPara[] = [];
    const stack = [...list].reverse();
    while (stack.length) {
      const p = stack.pop()!;
      out.push(p);
      const children = p.children ?? [];
      for (let k = children.length - 1; k >= 0; k--) stack.push(children[k]);
    }
    return out;
  };
  const queue = [...bodyParas].reverse();
  while (queue.length) {
    const p = queue.pop()!;
    const extra = {
      ...(p.notes.length ? { notes: p.notes } : {}),
      ...(p.revisionId ? { revisionId: p.revisionId } : {}),
    };
    if (p.type === 'Dual Dialogue' && p.children?.length) {
      const sides: { character: string; parenthetical?: string; dialogue: string }[] = [];
      for (const ch of flatten(p.children)) {
        if (ch.type === 'Character') sides.push({ character: ch.text, dialogue: '' });
        else if (ch.type === 'Parenthetical' && sides.length)
          sides[sides.length - 1].parenthetical =
            [sides[sides.length - 1].parenthetical, ch.text].filter(Boolean).join('\n');
        else if (ch.type === 'Dialogue' && sides.length)
          sides[sides.length - 1].dialogue =
            [sides[sides.length - 1].dialogue, ch.text].filter(Boolean).join('\n');
        else if (ch.text.trim()) sides.push({ character: '', dialogue: ch.text });
      }
      if (sides.length >= 2) {
        const splitSide = (s: typeof sides[0]) => {
          const { name, extension } = splitCharacterName(s.character);
          return { character: name, ...(extension ? { extension } : {}),
            ...(s.parenthetical ? { parenthetical: s.parenthetical } : {}),
            dialogue: s.dialogue };
        };
        nodes.push({ id: id(), kind: 'dualDialogue', text: '',
          left: splitSide(sides[0]), right: splitSide(sides[1]), ...extra });
        // 3rd+ sides have no dual slot: keep them as ordinary cue blocks
        // instead of dropping their dialogue.
        for (const side of sides.slice(2)) {
          if (side.character)
            nodes.push({ id: id(), kind: 'character', text: side.character, ...extra });
          if (side.parenthetical)
            nodes.push({ id: id(), kind: 'parenthetical', text: side.parenthetical, ...extra });
          if (side.dialogue)
            nodes.push({ id: id(), kind: 'dialogue', text: side.dialogue, ...extra });
        }
        if (p.pageBreak) nodes.push({ id: id(), kind: 'pageBreak', text: '' });
        continue;
      }
      if (sides.length === 1) {
        if (sides[0].character)
          nodes.push({ id: id(), kind: 'character', text: sides[0].character, ...extra });
        if (sides[0].parenthetical)
          nodes.push({ id: id(), kind: 'parenthetical', text: sides[0].parenthetical, ...extra });
        if (sides[0].dialogue) nodes.push({ id: id(), kind: 'dialogue', text: sides[0].dialogue, ...extra });
        if (p.pageBreak) nodes.push({ id: id(), kind: 'pageBreak', text: '' });
        continue;
      }
    }
    if (!p.type && !p.text.trim() && !p.children?.length && !p.pageBreak) continue;
    const customRaw = p.attrs.CustomKind;
    const custom = customRaw
        && (ELEMENT_KINDS as readonly string[]).includes(customRaw)
        && customRaw !== 'dualDialogue' && customRaw !== 'pageBreak'
      ? customRaw as ScriptNode['kind'] : undefined;
    let kind = custom
      ?? (Object.prototype.hasOwnProperty.call(FDX_TO_KIND, p.type)
        ? FDX_TO_KIND[p.type] : undefined) ?? 'action';
    if (!custom && p.type === 'General' && p.attrs.Alignment === 'Center') kind = 'centered';
    const sceneNumber = [p.attrs.Number, p.sceneProps?.Number]
      .find(v => v && !/^(yes|no)$/i.test(v));
    // A paragraph carrying <PageBreak/> keeps its text, then breaks.
    if (p.text.trim() || !p.pageBreak) {
      if (kind === 'section') {
        const depth = parseInt(p.attrs.CustomDepth ?? '', 10);
        nodes.push({ id: id(), kind,
          depth: Number.isFinite(depth) && depth > 0
            ? Math.min(99, depth)
            : p.type === 'Sequence' || p.type === 'Outline 2' ? 2
            : p.type === 'Outline 3' ? 3 : 1,
          text: p.text, ...extra });
      } else if (kind === 'sceneHeading')
        nodes.push({ id: id(), kind, text: p.text, sceneNumber, ...extra });
      else if (kind === 'character')
        nodes.push({ id: id(), kind, text: p.text,
          ...(p.attrs.CustomCharacterId
            ? { characterId: p.attrs.CustomCharacterId } : {}), ...extra });
      else nodes.push({ id: id(), kind, text: p.text, ...extra } as ScriptNode);
    }
    if (p.pageBreak) nodes.push({ id: id(), kind: 'pageBreak', text: '' });
    // Nested paragraphs (non-dual): keep them, in order, after the parent.
    if (p.children?.length) queue.push(...[...p.children].reverse());
  }
  return { id: 'doc', titlePage, nodes, pageSize,
    ...(revisions.length ? { revisions } : {}),
    ...(currentRevisionId ? { currentRevisionId } : {}),
    ...(lockedPageLabels ? { lockedPageLabels } : {}),
    ...(headerFooter ? { headerFooter } : {}),
    ...(elementSettings ? { elementSettings } : {}),
    ...(!nodes.length && !/<(FinalDraft|Content|Paragraph)\b/.test(input)
      ? { warnings: ['not a Final Draft (.fdx) document; no script blocks found'] }
      : {}) };
}
