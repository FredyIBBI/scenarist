// P5 fidelity regressions. Ground truth: fidelity/COMPARISON.md +
// SPEC-SOURCES.md and the genuine/converter FDX samples in
// fidelity/samples/ (licenses in fidelity/samples/README.md).
// Before P5: sample-02 -> 0 nodes, sample-03 -> 48 empty action,
// dual-dialogue -> 1 action, title page misread from body.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseFdx, serializeFdx, REVISION_CYCLE, revisionColorName } from '../src/fdx.ts';
import { paginate, charsPerLine, firstLineChars, wrapText } from '../src/pagination.ts';
import { buildPdfLayout, FD_GEOMETRY } from '../src/pdf.ts';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';

const sample = (name: string) =>
  readFileSync(new URL(`../fidelity/samples/${name}`, import.meta.url), 'utf8');
const kinds = (doc: ScriptDocument) => {
  const out: Record<string, number> = {};
  for (const n of doc.nodes) out[n.kind] = (out[n.kind] ?? 0) + 1;
  return out;
};

test('fidelity: every FDX sample parses to sane non-empty nodes', () => {
  const expected: Record<string, { nodes: number; scenes: number }> = {
    'Brick-and-Steel.fdx': { nodes: 84, scenes: 8 },
    'dialogue.fdx': { nodes: 4, scenes: 0 },
    'dual-dialogue.fdx': { nodes: 1, scenes: 0 },
    'extended-characters.fdx': { nodes: 1, scenes: 0 },
    'parenthetical.fdx': { nodes: 3, scenes: 0 },
    'rsdoiel-sample-01.fdx': { nodes: 8, scenes: 1 },
    'rsdoiel-sample-02.fdx': { nodes: 17, scenes: 3 },
    'rsdoiel-sample-03.fdx': { nodes: 8, scenes: 1 },
    'simple.fdx': { nodes: 11, scenes: 1 },
  };
  const files = readdirSync(new URL('../fidelity/samples/', import.meta.url))
    .filter(f => f.endsWith('.fdx')).sort();
  assert.deepEqual(files, Object.keys(expected).sort());
  for (const f of files) {
    const doc = parseFdx(sample(f));
    assert.equal(doc.nodes.length, expected[f].nodes, f);
    assert.equal(kinds(doc).sceneHeading ?? 0, expected[f].scenes, f);
    assert.ok(doc.nodes.some(n => n.text.trim()
      || (n.kind === 'dualDialogue' && n.left.dialogue)), `${f}: has real text`);
    // No title-page/settings paragraphs leak into the body as empty action.
    assert.ok(doc.nodes.filter(n => !n.text.trim() && n.kind !== 'dualDialogue')
      .length <= 1, `${f}: empties`);
    // Round-trip: re-export and re-import keeps kinds + texts.
    const back = parseFdx(serializeFdx(doc));
    assert.deepEqual(back.nodes.map(n => n.kind), doc.nodes.map(n => n.kind), `${f} rt kinds`);
    assert.deepEqual(back.nodes.map(n => n.text), doc.nodes.map(n => n.text), `${f} rt texts`);
  }
});

test('fidelity: genuine FD samples — body first, title page by scope', () => {
  const s2 = parseFdx(sample('rsdoiel-sample-02.fdx'));
  assert.equal(s2.nodes[0].text, 'FADE IN:');
  assert.deepEqual(s2.titlePage, {}); // empty TitlePage, not body misread
  assert.equal(kinds(s2).character, 2);
  const s3 = parseFdx(sample('rsdoiel-sample-03.fdx'));
  assert.equal(s3.titlePage.title, 'SAMPLE 03');
  assert.equal(s3.titlePage.credit, 'Written by');
  assert.equal(s3.titlePage.author, 'Jane Doe');
  assert.equal(s3.titlePage.copyright, 'Copyright (c) 2018');
  assert.equal(s3.titlePage.draftDate, '2018-01-01');
  assert.match(s3.titlePage.contact ?? '', /ACME Examples Productions/);
  assert.equal(s3.nodes[0].text, 'FADE IN:');
  const s1 = parseFdx(sample('rsdoiel-sample-01.fdx'));
  assert.deepEqual(s1.titlePage, {});
});

test('fidelity: per-file ElementSettings honoured (rsdoiel template)', () => {
  const doc = parseFdx(sample('rsdoiel-sample-02.fdx'));
  assert.equal(doc.elementSettings?.character?.leftIndentIn, 3.75);
  assert.equal(doc.elementSettings?.parenthetical?.leftIndentIn, 3.25);
  assert.equal(doc.elementSettings?.parenthetical?.firstIndentIn, -0.1);
  assert.equal(doc.elementSettings?.shot?.spaceBeforePt, 12); // not FD-default 24
  assert.equal(doc.elementSettings?.character?.fontName, 'Courier Final Draft');
  assert.equal(doc.elementSettings?.character?.allCaps, true);
  // Dialogue box 2.56–6.25 = 36ch in this template, vs 35ch FD default.
  assert.equal(charsPerLine('dialogue', 'us-letter', doc.elementSettings), 36);
  assert.equal(charsPerLine('dialogue'), 35);
  // Revision sets from the file: Blue…Tan, named, not hex-as-colour.
  assert.deepEqual(doc.revisions?.map(r => r.color),
    ['blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry', 'tan']);
});

test('fidelity: SceneProperties eighths regression (only quantitative FD evidence)', () => {
  // rsdoiel SceneProperties say Length=2/8 Page=1 for every scene in
  // samples 01–03; our pagination (per-file settings) must agree.
  for (const f of ['rsdoiel-sample-01.fdx', 'rsdoiel-sample-02.fdx', 'rsdoiel-sample-03.fdx']) {
    const doc = parseFdx(sample(f));
    const r = paginate(doc.nodes, { elementSettings: doc.elementSettings });
    assert.equal(r.pages.length, 1, f);
    assert.ok(r.sceneEighths.every(s => s.label === '2/8'), `${f}: ${r.sceneEighths.map(s => s.label)}`);
  }
});

test('fidelity: dual dialogue v1 untyped wrapper + variants', () => {
  const doc = parseFdx(sample('dual-dialogue.fdx'));
  const dual = doc.nodes[0];
  assert.equal(dual.kind, 'dualDialogue');
  if (dual.kind === 'dualDialogue') {
    assert.equal(dual.left.character, 'GIRL'); assert.equal(dual.left.dialogue, 'Hey!');
    assert.equal(dual.right.character, 'GUY'); assert.equal(dual.right.dialogue, 'Hello!');
  }
  const brick = parseFdx(sample('Brick-and-Steel.fdx'));
  assert.equal(kinds(brick).dualDialogue, 1);
  // DualDialogue directly under Content, namespaces, CDATA, single quotes.
  const variant = `<FinalDraft><Content><DualDialogue>` +
    `<Paragraph Type='Character'><Text><![CDATA[ANA & BOGDAN]]></Text></Paragraph>` +
    `<Paragraph Type='Dialogue'><Text>Da.</Text></Paragraph>` +
    `<Paragraph Type='Character'><Text>BOGDAN</Text></Paragraph>` +
    `<Paragraph Type='Dialogue'><Text>Nu.</Text></Paragraph>` +
    `</DualDialogue></Content></FinalDraft>`;
  const v = parseFdx(variant);
  assert.equal(v.nodes[0].kind, 'dualDialogue');
  const ns = parseFdx(`<fd:FinalDraft xmlns:fd="urn:x"><fd:Content>` +
    `<fd:Paragraph Type="Action"><fd:Text>Salut &#x219;.</fd:Text></fd:Paragraph>` +
    `</fd:Content></fd:FinalDraft>`);
  assert.equal(ns.nodes[0].text, 'Salut ș.');
});

test('fidelity: FD default geometry (cue 3.50/37ch, parenthetical 25/26ch)', () => {
  assert.equal(charsPerLine('action'), 60);
  assert.equal(charsPerLine('dialogue'), 35);
  assert.equal(charsPerLine('character'), 37);
  assert.equal(charsPerLine('parenthetical'), 25);
  assert.equal(firstLineChars('parenthetical'), 26); // FirstIndent −0.10"
  assert.deepEqual(wrapText('(o replică foarte lungă aici)', 25, 26),
    ['(o replică foarte lungă', 'aici)']);
  // A4: fixed text width, 58 lines.
  assert.equal(charsPerLine('action', 'a4'), 60);
  assert.equal(charsPerLine('character', 'a4'), 37);
  assert.equal(paginate([], { pageSize: 'a4' }).linesPerPage, 58);
  assert.equal(paginate([]).linesPerPage, 54); // assumption, see pagination.ts
});

test('fidelity: PDF x positions match FD (transition/page/scene/asterisk)', () => {
  const filler: ScriptNode[] = Array.from({ length: 30 }, (_, i) =>
    ({ id: `f${i}`, kind: 'action', text: `Rând ${i}.` }));
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {}, nodes: [
    { id: 'h', kind: 'sceneHeading', text: 'INT. X - ZI', sceneNumber: '12A' },
    { id: 'c', kind: 'character', text: 'ANA' },
    { id: 'p', kind: 'parenthetical', text: '(o replică foarte lungă aici)' },
    { id: 'd', kind: 'dialogue', text: 'Da.' },
    { id: 't', kind: 'transition', text: 'CUT TO:' },
    ...filler,
  ] };
  const layout = buildPdfLayout(doc,
    { includeSceneNumbers: true, revisedNodeIds: new Set(['h']) });
  const draw = layout.pages[0].draw;
  const at = (text: string) => draw.find(d => d.text === text);
  assert.equal(at('ANA')?.xPt, FD_GEOMETRY.characterIn * 72);
  assert.equal(at('(o replică foarte lungă')?.xPt, 2.9 * 72); // first line
  assert.equal(at('aici)')?.xPt, 3.0 * 72);
  assert.equal(at('CUT TO:')?.xPt, 7.10 * 72);
  assert.equal(at('CUT TO:')?.align, 'right');
  const nums = draw.filter(d => d.text === '12A');
  assert.deepEqual(nums.map(d => [d.xPt, d.align]),
    [[0.75 * 72, 'left'], [7.38 * 72, 'right']]);
  assert.equal(at('*')?.xPt, 7.75 * 72);
  const pageNum = layout.pages[1].draw.find(d => d.text === '2.');
  assert.equal(pageNum?.xPt, 7.25 * 72);
  assert.equal(pageNum?.align, 'right');
});

test('fidelity: export shape matches genuine FD element-by-element', () => {
  const doc = parseFdx(sample('rsdoiel-sample-02.fdx'));
  doc.titlePage = { title: 'Sample 02', author: 'Jane Doe' };
  const xml = serializeFdx(doc);
  const topLevel = (x: string) =>
    [...x.matchAll(/<([A-Z][A-Za-z]+)\b/g)].map(m => m[1]);
  // ElementSettings types in the same order as the genuine file.
  const settingTypes = (x: string) =>
    [...x.matchAll(/<ElementSettings Type="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(settingTypes(xml), settingTypes(sample('rsdoiel-sample-02.fdx')));
  assert.ok(!xml.includes('<Element Type='), 'no custom wrapper');
  for (const tag of ['Content', 'PageLayout', 'TitlePage', 'SmartType',
    'MoresAndContinueds', 'LockedPages', 'Revisions', 'SceneNumberOptions'])
    assert.ok(topLevel(xml).includes(tag), `export has <${tag}>`);
  // Content precedes TitlePage, as in genuine FD files.
  assert.ok(xml.indexOf('<Content>') < xml.indexOf('<TitlePage>')
    || !xml.includes('<TitlePage>'));
  assert.match(xml, /<PageLayout [^>]*BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal"/);
  assert.match(xml, /<DialogueBreaks [^>]*DialogueBottom="\(MORE\)" DialogueTop="\(CONT'D\)"/);
  assert.match(xml, /<SceneNumberOptions LeftLocation="0\.75" NumberScheme="1A" RightLocation="7\.38"/);
  assert.match(xml, /<Revisions ActiveSet="\d+" Location="7\.75"/);
  assert.match(xml, /<Behavior PaginateAs="Scene Heading" ReturnKey="Action" Shortcut="1"\/>/);
  assert.match(xml, /Version="3"/);
  // Structural round-trip stability on a genuine file.
  assert.equal(serializeFdx(parseFdx(xml)), xml);
});

test('fidelity: revision cycle incl. Tan + second cycle', () => {
  assert.deepEqual(REVISION_CYCLE.slice(0, 10),
    ['white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry', 'tan']);
  assert.equal(revisionColorName('tan'), 'Tan');
  assert.equal(revisionColorName('white2'), '2nd White');
  const doc: ScriptDocument = { id: 'd', pageSize: 'us-letter', titlePage: {},
    revisions: [{ id: 'r-tan2', color: 'tan2', label: '2nd Tan', createdAt: '' }],
    nodes: [{ id: 'a', kind: 'action', text: 'Text.', revisionId: 'r-tan2' }] };
  const back = parseFdx(serializeFdx(doc));
  assert.equal(back.revisions?.[0].color, 'tan2');
  assert.equal(back.nodes[0].revisionId, 'r-tan2');
});
