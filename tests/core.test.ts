// Run: node --test tests/   (Node >=22 type-stripping; zero dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { parseFdx, serializeFdx } from '../src/fdx.ts';
import { paginate, charsPerLine, wrapText } from '../src/pagination.ts';
import { nextOnEnter, nextOnTab, nextOnShiftTab, shortcutKind, isSceneHeadingText,
         parseSlugline, shouldAutoContd, characterSuggestions } from '../src/keymap.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import type { ScriptNode } from '../src/types.ts';

const SAMPLE = `Title: Bacău, 2026
Author: Fredy
Draft date: 21 Dec 2026

# ACT I

= Protagonistul descoperă secretul în școală.

INT. LICEU - CORIDOR - ZI #1#

O lumină **rece** taie coridorul. [[de rescris: mai mult contrast]] ANDREI (17) ține un ceas de buzunar.

ANDREI
(șoptind)
Nu trebuia să fii aici, Ștefan.

ȘTEFAN
Ba da. Și tu știi de ce.

ANDREI
Atunci spune-o cu voce tare.

> THE END <

EXT. CURTEA ȘCOLII - NOAPTE

~Un cântec vechi, cântat încet

CUT TO:
`;

test('fountain: parse kinds, title page, scene number, diacritics', () => {
  const doc = parseFountain(SAMPLE);
  assert.equal(doc.titlePage.title, 'Bacău, 2026');
  assert.equal(doc.titlePage.author, 'Fredy');
  const kinds = doc.nodes.map(n => n.kind);
  assert.deepEqual(kinds, ['section', 'synopsis', 'sceneHeading', 'action',
    'character', 'parenthetical', 'dialogue', 'character', 'dialogue',
    'character', 'dialogue', 'centered', 'sceneHeading', 'lyric', 'transition']);
  const sh = doc.nodes[2];
  assert.equal(sh.kind === 'sceneHeading' && sh.sceneNumber, '1');
  assert.match(doc.nodes[3].text, /școală|ceas de buzunar/);
  assert.match(doc.nodes[3].text, /\*\*rece\*\*/);          // emphasis preserved
  assert.match(doc.nodes[3].text, /\[\[de rescris/);        // inline note preserved
});

test('fountain: round-trip is stable (parse∘serialize∘parse)', () => {
  const once = serializeFountain(parseFountain(SAMPLE));
  const twice = serializeFountain(parseFountain(once));
  assert.equal(twice, once);
  assert.match(once, /# ACT I/); assert.match(once, /= Protagonistul/);
  assert.match(once, /> THE END </); assert.match(once, /~Un cântec/);
});

test('fountain: dual dialogue ^, boneyard, forced elements', () => {
  const doc = parseFountain(`INT. CAMERĂ - ZI\n\nANA\nNu plec.\n\nBOGDAN ^\nBa pleci.\n\n/* tăiat la montaj */\n\n.MAGAZIN - ZI\n\n!Acțiune forțată.\n`);
  const dual = doc.nodes.find(n => n.kind === 'dualDialogue');
  assert.ok(dual && dual.kind === 'dualDialogue');
  assert.equal(dual.left.character, 'ANA'); assert.equal(dual.right.dialogue, 'Ba pleci.');
  assert.ok(doc.nodes.some(n => n.kind === 'boneyard' && /montaj/.test(n.text)));
  assert.ok(doc.nodes.some(n => n.kind === 'sceneHeading' && /MAGAZIN/.test(n.text)));
  const rt = parseFountain(serializeFountain(doc));
  assert.ok(rt.nodes.some(n => n.kind === 'dualDialogue'));
});

test('fdx: round-trip incl. dual dialogue, scene number, diacritics, escaping', () => {
  const doc = parseFountain(SAMPLE + `\nINT. CAMERĂ - ZI\n\nANA\nNu <plec> & gata.\n\nBOGDAN ^\nBa pleci.\n`);
  const xml = serializeFdx(doc);
  assert.match(xml, /Type="Scene Heading" Number="1"/);
  assert.match(xml, /Nu &lt;plec&gt; &amp; gata\./);
  assert.match(xml, /Bacău/);                                // diacritics unescaped UTF-8
  const back = parseFdx(xml);
  assert.deepEqual(back.nodes.map(n => n.kind), doc.nodes.map(n => n.kind));
  assert.equal(back.titlePage.title, 'Bacău, 2026');
  const dual = back.nodes.find(n => n.kind === 'dualDialogue');
  assert.ok(dual && dual.kind === 'dualDialogue' && dual.right.character === 'BOGDAN');
  assert.ok(dual && dual.kind === 'dualDialogue' && dual.left.dialogue === 'Nu <plec> & gata.');
  assert.ok(back.nodes.some(n => n.text.includes('**rece**'))); // bold run restored
});

test('keymap: full Enter/Tab/Shift-Tab table', () => {
  assert.equal(nextOnEnter('sceneHeading'), 'action');
  assert.equal(nextOnEnter('action'), 'action');
  assert.equal(nextOnEnter('character'), 'dialogue');
  assert.equal(nextOnEnter('parenthetical'), 'dialogue');
  assert.equal(nextOnEnter('dialogue'), 'action');
  assert.equal(nextOnEnter('dialogue', { dialogueEnterGoesTo: 'character' }), 'character');
  assert.equal(nextOnEnter('transition'), 'sceneHeading');
  assert.equal(nextOnEnter('shot'), 'action');
  assert.equal(nextOnTab('sceneHeading'), 'transition');
  assert.equal(nextOnTab('action'), 'character');
  assert.equal(nextOnTab('character'), 'parenthetical');
  assert.equal(nextOnTab('dialogue'), 'parenthetical');
  assert.equal(nextOnTab('transition'), 'sceneHeading');
  assert.equal(nextOnTab('shot'), 'character');
  assert.equal(nextOnShiftTab('sceneHeading'), 'shot');
  assert.equal(nextOnShiftTab('action'), 'sceneHeading');
  assert.equal(nextOnShiftTab('character'), 'transition');
  assert.equal(nextOnShiftTab('dialogue'), 'character');
  assert.equal(nextOnShiftTab('transition'), 'action');
  assert.equal(shortcutKind('1'), 'sceneHeading');
  assert.equal(shortcutKind('7'), 'shot');
  assert.equal(shortcutKind('d'), 'dualDialogue');
  assert.equal(shortcutKind('x'), null);
});

test('keymap: slugline detect/parse RO+EN, auto-CONTD, suggestions', () => {
  assert.ok(isSceneHeadingText('INT.')); assert.ok(isSceneHeadingText('EXT. STRADĂ - NOAPTE'));
  assert.ok(!isSceneHeadingText('Interiorul era gol.'));
  assert.deepEqual(parseSlugline('INT./EXT. MAȘINĂ - ZI'),
    { intExt: 'INT/EXT', location: 'MAȘINĂ', timeOfDay: 'ZI' });
  const doc = parseFountain(SAMPLE);
  const secondAndrei = doc.nodes.findIndex((n, i) => i > 5 && n.kind === 'character' && n.text === 'ANDREI');
  assert.equal(shouldAutoContd(doc.nodes, secondAndrei), false); // ȘTEFAN spoke between
  const nodes: ScriptNode[] = [
    { id: 'a', kind: 'sceneHeading', text: 'INT. X - ZI' },
    { id: 'b', kind: 'character', text: 'ANA' },
    { id: 'c', kind: 'dialogue', text: 'Stai.' },
    { id: 'd', kind: 'action', text: 'Ana se întoarce spre ușă.' },
    { id: 'e', kind: 'character', text: 'ANA' },
  ];
  assert.equal(shouldAutoContd(nodes, 4), true);
  assert.equal(characterSuggestions(nodes, 5)[0], 'ANA');
});

const filler = (n: number, kind: ScriptNode['kind'] = 'action'): ScriptNode[] =>
  Array.from({ length: n }, (_, i) => ({ id: `f${i}`, kind, text: 'x'.repeat(60) } as ScriptNode));

test('pagination: geometry (60-char action, 35-char dialogue, 54 lines)', () => {
  assert.equal(charsPerLine('action'), 60);
  assert.equal(charsPerLine('dialogue'), 35);
  assert.equal(charsPerLine('parenthetical'), 25); // FD box 3.00–5.50 (P5)
  assert.deepEqual(wrapText('unu doi trei patru', 7), ['unu doi', 'trei', 'patru']);
  const r = paginate(filler(30)); // 1 + 26*(blank+line) = 53; next block needs 2
  assert.equal(r.linesPerPage, 54);
  assert.equal(r.pages[0].lines.length, 53);
});

test('pagination: scene heading never orphaned at page bottom', () => {
  // Fill page 1 to leave exactly room for heading+space but not +2 action lines.
  const nodes: ScriptNode[] = [...filler(25), // 25*2-1 = 49 lines (no leading blank)
    { id: 'sh', kind: 'sceneHeading', text: 'INT. NOUĂ - ZI' },
    { id: 'ac', kind: 'action', text: 'Acțiune. '.repeat(20) }];
  const r = paginate(nodes);
  const p1 = r.pages[0].lines;
  assert.ok(!p1.some(l => l.nodeId === 'sh'), 'heading must move to page 2');
  assert.equal(r.pages[1].lines[0].nodeId, 'sh');
});

test('pagination: character cue never stranded without dialogue', () => {
  const nodes: ScriptNode[] = [...filler(26), // 51 lines
    { id: 'ch', kind: 'character', text: 'ANA' },
    { id: 'di', kind: 'dialogue', text: 'O replică scurtă.' }];
  const r = paginate(nodes);
  const pageOf = (id: string) => r.pages.findIndex(p => p.lines.some(l => l.nodeId === id));
  assert.equal(pageOf('ch'), pageOf('di'));
});

test('pagination: long dialogue splits at sentence with (MORE)/(CONT\'D)', () => {
  const sentence = 'Aceasta este o propoziție destul de lungă pentru test. ';
  const nodes: ScriptNode[] = [...filler(20),
    { id: 'ch', kind: 'character', text: 'ANA' },
    { id: 'di', kind: 'dialogue', text: sentence.repeat(30) }];
  const r = paginate(nodes);
  const flat = r.pages.flatMap(p => p.lines);
  assert.ok(flat.some(l => l.kind === 'more' && l.text === '(MORE)'));
  assert.ok(flat.some(l => l.kind === 'contdHeader' && l.text === "ANA (CONT'D)"));
  const moreIdx = flat.findIndex(l => l.kind === 'more');
  assert.match(flat[moreIdx - 1].text, /\.$/); // split at sentence boundary
});

test('pagination: scene eighths', () => {
  const doc = parseFountain(SAMPLE);
  const r = paginate(doc.nodes);
  assert.equal(r.sceneEighths.length, 2);
  assert.match(r.sceneEighths[0].label, /^\d+(\s\d\/8|\/8)?$/);
  assert.ok(r.sceneEighths[0].eighths >= 1);
});

test('pdf layout: exact inches, page numbers, title page, watermark, revision', () => {
  const doc = parseFountain(SAMPLE);
  const layout = buildPdfLayout(doc, { includeSceneNumbers: true, revisionColor: 'blue',
    watermark: { text: 'CONFIDENTIAL - DRAFT', opacity: 0.12, angleDeg: -35 } });
  assert.equal(layout.pages[0].label, 'title');
  const p1 = layout.pages[1];
  assert.equal(p1.background, 'blue');
  const slug = p1.draw.find(d => d.text.startsWith('INT. LICEU'));
  assert.equal(slug?.xPt, 1.5 * 72); assert.equal(slug?.font, 'CourierPrime-Bold');
  const cue = p1.draw.find(d => d.text === 'ANDREI');
  assert.equal(cue?.xPt, 3.5 * 72); // FD cue indent (P5)
  const dlg = p1.draw.find(d => d.text.startsWith('Nu trebuia'));
  assert.equal(dlg?.xPt, 2.5 * 72);
  assert.ok(p1.draw.some(d => d.text === '1'));            // scene number margin
  assert.equal(layout.watermark?.opacity, 0.12);
  assert.equal(p1.widthPt, 8.5 * 72); assert.equal(p1.heightPt, 11 * 72);
});
