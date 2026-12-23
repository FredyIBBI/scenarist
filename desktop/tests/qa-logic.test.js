// Regression tests for the adversarial QA fix list (logic.js only).
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../app/logic.js');
const B = (kind, text, extra) => Object.assign(L.block(kind, text), extra || {});
const kindsTexts = blocks => blocks.map(b => [b.kind, b.text, b.dual || '']);

test('QA1 orphan dual-right renders in paginate + paginated print', () => {
  const blocks = [B('sceneHeading', 'INT. A - DAY'),
    B('character', 'ION', { dual: 'right' }),
    B('dialogue', 'Alone on the right.', { dual: 'right' })];
  const p = L.paginate(blocks, {});
  const group = p.pages.flat().find(x => x.kind === 'dualGroup');
  assert.ok(group); assert.equal(group.left.length, 0);
  assert.match(group.right.map(x => x.text).join(' '), /Alone on the right/);
  const html = L.printHTML(L.normalizeState({ blocks }), { paginated: true });
  assert.match(html, /Alone on the right/);
  assert.match(L.printHTML(L.normalizeState({ blocks }), {}), /Alone on the right/);
});

test('QA2 note stripping is linear on unclosed notes', () => {
  const t0 = Date.now();
  assert.equal(L.stripNotes('[[note '.repeat(50000)), '');
  assert.ok(Date.now() - t0 < 200, 'stripNotes too slow');
  const t1 = Date.now();
  L.parseFountain('INT. A - DAY\n\n' + '[[note '.repeat(20000) + '\n');
  assert.ok(Date.now() - t1 < 200, 'parseFountain too slow');
  assert.equal(L.stripNotes('a [[x [[y]] z]] b'), 'a b'); // nested
  assert.equal(L.stripNotes('keep [[unclosed'), 'keep'); // unclosed
});

test('QA3 normalize caps, dedupes, clamps lock totals, snapshot validation', () => {
  const many = n => Array.from({ length: n }, (_, i) => ({ id: 'x' + i }));
  const s = L.normalizeState({
    blocks: [{ id: 'b1', kind: 'action', text: { evil: 1 } }],
    comments: many(6000), changes: [{ id: 'c', type: 'modify' }, { id: 'c', type: 'modify' }],
    shots: many(6000), tags: many(11000),
    threads: [{ id: 't' }, { id: 't' }],
    schedule: { days: [{ id: 'd' }, { id: 'd' }] },
    budget: { items: [{ id: 'i' }, { id: 'i' }] },
    lock: { pages: { locked: true, total: 1e9 }, scenes: { locked: true, total: 1e9 } },
    snapshots: [{ id: 'bad', data: 'junk' }, { id: 'bad2', data: 42 },
      { id: 'ok', data: { blocks: [{ kind: 'action', text: 'hi' }] } }],
  });
  assert.equal(s.blocks[0].text, ''); // not [object Object]
  assert.ok(s.comments.length <= 5000 && s.shots.length <= 5000 && s.tags.length <= 10000);
  assert.equal(s.changes.length, 1);
  assert.equal(new Set(s.threads.map(t => t.id)).size, 2);
  assert.equal(new Set(s.schedule.days.map(d => d.id)).size, 2);
  assert.equal(new Set(s.budget.items.map(i => i.id)).size, 2);
  assert.equal(s.lock.pages.total, 10000); assert.equal(s.lock.scenes.total, 10000);
  assert.equal(s.snapshots.length, 1);
  assert.equal(s.snapshots[0].data.blocks[0].text, 'hi');
  // lock total raised to at least the actual scene count
  const s2 = L.normalizeState({ blocks: [B('sceneHeading', 'INT. A - DAY'),
    B('sceneHeading', 'INT. B - DAY')],
    lock: { scenes: { locked: true, total: 1, numbers: {} } } });
  assert.ok(s2.lock.scenes.total >= 2);
  // huge lock totals cannot hang label generation
  const t0 = Date.now();
  L.sceneLabels([B('sceneHeading', 'INT. A - DAY')],
    { locked: true, total: 1e9, numbers: {} });
  L.lockedPagination([B('action', 'x')], { locked: true, total: 1e9 }, {});
  assert.ok(Date.now() - t0 < 1000);
});

test('QA4 collab convergence across batches', () => {
  const base = [{ id: 'a', kind: 'action', text: 'A' }];
  const ins = L.makeCollabOp('ana', 1, 'insert',
    { block: { id: 'b', kind: 'action', text: 'B' }, afterId: 'a' });
  const upd = L.makeCollabOp('ana', 2, 'update', { blockId: 'b', text: 'B2' });
  const del = L.makeCollabOp('bob', 3, 'delete', { blockId: 'b' });
  // update before insert, across batches: buffered then applied
  let r = L.applyCollabOps(base, [upd]);
  assert.deepEqual(r.map(x => x.id), ['a']);
  r = L.applyCollabOps(r, [ins]);
  assert.deepEqual(r.map(x => [x.id, x.text]), [['a', 'A'], ['b', 'B2']]);
  // dedupe across batches + replay insert after delete does not resurrect
  r = L.applyCollabOps(r, [del]);
  assert.deepEqual(r.map(x => x.id), ['a']);
  r = L.applyCollabOps(r, [ins, upd]);
  assert.deepEqual(r.map(x => x.id), ['a']);
  // delete-vs-update by stamp: later update resurrects from shadow
  const upd2 = L.makeCollabOp('ana', 4, 'update', { blockId: 'b', text: 'B3' });
  r = L.applyCollabOps(r, [upd2]);
  assert.deepEqual(r.map(x => [x.id, x.text]), [['a', 'A'], ['b', 'B3']]);
  // earlier delete loses to newer update
  const delOld = L.makeCollabOp('bob', 3, 'delete', { blockId: 'b' });
  r = L.applyCollabOps(r, [delOld]);
  assert.ok(r.some(x => x.id === 'b'));
  // meta persists through normalizeState (state form)
  let st = L.normalizeState({ blocks: base });
  st = L.applyCollabOps(st, [ins, del]);
  const st2 = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.ok(st2.collab.tombstones && st2.collab.seenOps.length >= 2);
  const r2 = L.applyCollabOps(st2.blocks, [ins], st2);
  assert.deepEqual(r2.map(x => x.id), ['a']);
  // same-anchor inserts converge regardless of arrival order
  const i1 = L.makeCollabOp('ana', 5, 'insert',
    { block: { id: 'x1', kind: 'action', text: '1' }, afterId: 'a' });
  const i2 = L.makeCollabOp('bob', 6, 'insert',
    { block: { id: 'x2', kind: 'action', text: '2' }, afterId: 'a' });
  const order1 = L.applyCollabOps(L.applyCollabOps(base, [i1]), [i2]).map(x => x.id);
  const order2 = L.applyCollabOps(L.applyCollabOps(base, [i2]), [i1]).map(x => x.id);
  assert.deepEqual(order1, order2);
});

test('QA5 slugline orphan reserves heading + cue + dialogue line', () => {
  const filler = n => B('action',
    Array.from({ length: n }, (_, i) => 'Line ' + i + ' ' + 'x'.repeat(50)).join(' '));
  for (const n of [46, 47, 48, 49, 50, 51]) {
    const blocks = [filler(n), B('sceneHeading', 'INT. LATE - NIGHT'),
      B('character', 'MARIA'), B('dialogue', 'Hello.')];
    const p = L.paginate(blocks, {});
    const pageOf = kind => p.pages.findIndex(pg => pg.some(x => x.kind === kind));
    assert.equal(pageOf('sceneHeading'), pageOf('character'), 'n=' + n);
    assert.equal(pageOf('character'), pageOf('dialogue'), 'n=' + n);
  }
});

test('QA6 Fountain title page: Credit + unknown keys', () => {
  const s = L.parseFountain(
    'Title: My Film\nCredit: written by\nAuthor: Fredy\nDraft date: 2026-01-01\n' +
    'Contact: a@example.com\n   Street 1\nCopyright: 2026 Fredy\nCustom Key: xyz\n\n' +
    'INT. ROOM - DAY\n\nAction.\n');
  assert.equal(s.title, 'My Film'); assert.equal(s.author, 'Fredy');
  assert.equal(s.titlePage.draftDate, '2026-01-01');
  assert.match(s.titlePage.contact, /a@example\.com\nStreet 1/);
  assert.equal(s.titlePage.copyright, '2026 Fredy');
  assert.equal(s.titlePage.credit, 'written by');
  assert.equal(s.blocks[0].kind, 'sceneHeading');
  assert.ok(!s.blocks.some(b => /Custom/.test(b.text)));
  const back = L.parseFountain(L.toFountain(s));
  assert.equal(back.title, 'My Film'); assert.equal(back.author, 'Fredy');
  assert.equal(back.titlePage.credit, 'written by');
});

test('QA7 Fountain round-trip kind/text safety', () => {
  const cases = [
    [B('action', '= equals'), B('action', '> greater'), B('action', '.dot'),
     B('action', '@at'), B('action', '!bang'), B('action', '!! shot-like'),
     B('action', '! spaced'), B('action', '# hash')],
    [B('section', '## Act Two'), B('section', 'Act One')],
    [B('shot', 'AERIAL VIEW OF THE CITY'), B('shot', 'close on her hands')],
    [B('character', 'Maria'), B('dialogue', '(beat)'),
     B('character', 'A VERY LONG CHARACTER NAME THAT KEEPS GOING ON'),
     B('dialogue', 'Hello.')],
    [B('sceneHeading', 'INT. KITCHEN [[check]] - DAY'),
     B('character', 'MARIA [[cue note]]'), B('dialogue', 'Hi [[note]] there.')],
    [B('action', 'He reads /* not boneyard */ aloud.')],
    [B('action', 'INT. KITCHEN - DAY'), B('action', 'MARIA'),
     B('action', 'Next action here.')],
    [B('transition', 'CUT TO:'), B('centered', 'THE END'),
     B('parenthetical', '(whispering)'), B('dialogue', 'Orphan line.')],
    [B('character', 'MARIA'), B('action', 'She leaves.')],
  ];
  for (const blocks of cases) {
    const back = L.parseFountain(L.toFountain(L.normalizeState({ blocks })));
    assert.deepEqual(kindsTexts(back.blocks), kindsTexts(blocks),
      JSON.stringify(blocks.map(b => b.text)));
  }
});

test('QA8 isSlugline EST / INT without dot / mid-sentence', () => {
  assert.ok(L.isSlugline('EST. HOUSE - DAY'));
  assert.ok(L.isSlugline('INT KITCHEN - DAY'));
  assert.ok(L.isSlugline('EXT STREET - NIGHT'));
  assert.ok(!L.isSlugline('He said INT. KITCHEN was nice.'));
  assert.ok(!L.isSlugline('Interiorul era gol.'));
});

test('QA9 dual @Hans ^, FDX 3 speeches, tall dual split cue', () => {
  const s = L.parseFountain('INT. A - DAY\n\nMARIA\nHi.\n\n@Hans ^\nHallo.\n');
  const hans = s.blocks.find(b => b.text === 'Hans');
  assert.equal(hans.dual, 'right');
  assert.equal(s.blocks.find(b => b.text === 'MARIA').dual, 'left');
  const fdx = '<FinalDraft><Content><Paragraph><DualDialogue>' +
    '<Paragraph Type="Character"><Text>MARIA</Text></Paragraph>' +
    '<Paragraph Type="Dialogue"><Text>One.</Text></Paragraph>' +
    '<Paragraph Type="Character"><Text>ION</Text></Paragraph>' +
    '<Paragraph Type="Dialogue"><Text>Two.</Text></Paragraph>' +
    '<Paragraph Type="Character"><Text>ELENA</Text></Paragraph>' +
    '<Paragraph Type="Dialogue"><Text>Three.</Text></Paragraph>' +
    '</DualDialogue></Paragraph></Content></FinalDraft>';
  const parsed = L.parseFDX(fdx);
  assert.equal(parsed.blocks.find(b => b.text === 'ELENA').dual, undefined);
  assert.equal(parsed.blocks.find(b => b.text === 'ION').dual, 'right');
  const long = Array.from({ length: 220 }, (_, i) => 'word' + i).join(' ');
  const blocks = [B('character', 'MARIA', { dual: 'left' }),
    B('dialogue', long, { dual: 'left' }),
    B('character', 'ION', { dual: 'right' }),
    B('dialogue', long, { dual: 'right' })];
  const p = L.paginate(blocks, {});
  const groups = p.pages.flat().filter(x => x.kind === 'dualGroup');
  assert.ok(groups.length >= 2);
  const cues = groups.flatMap(g => [...g.left, ...g.right])
    .filter(x => /CONT'D/.test(x.text)).map(x => x.text);
  assert.deepEqual(cues.sort(), ["ION (CONT'D)", "MARIA (CONT'D)"]);
  assert.ok(!JSON.stringify(p.pages).includes('SPEAKER'));
});

test('QA10 emphasis in print/DOCX/RTF/FDX + FDX import Style', () => {
  const s = L.normalizeState({ blocks: [
    { id: 'a', kind: 'action', text: 'A **bold** *it* _u_ <script>' }] });
  const html = L.printHTML(s, {});
  assert.match(html, /<strong>bold<\/strong> <em>it<\/em> <u>u<\/u> &lt;script&gt;/);
  assert.ok(!html.includes('<script>'));
  const fdx = L.toFDX(s);
  assert.match(fdx, /Style="Bold">bold</);
  assert.match(fdx, /Style="Italic">it</);
  assert.match(fdx, /Style="Underline">u</);
  const back = L.parseFDX(fdx);
  assert.match(back.blocks[0].text, /\*\*bold\*\*/);
  assert.match(back.blocks[0].text, /\*it\*/);
  assert.match(back.blocks[0].text, /_u_/);
  assert.match(L.toRTF(s), /\{\\b bold\} \{\\i it\} \{\\ul u\}/);
  const docxXml = new TextDecoder().decode(
    L.readZipEntries(L.toDOCX(s)).entries[2].data);
  assert.match(docxXml, /<w:b\/>/); assert.match(docxXml, /<w:i\/>/);
  assert.match(docxXml, /<w:u w:val="single"\/>/);
});

test('QA11 revision asterisks on dual dialogue print', () => {
  const s = L.normalizeState({ revision: { enabled: true, color: 'Blue' },
    blocks: [B('character', 'MARIA', { dual: 'left', rev: 'Blue' }),
      B('dialogue', 'Hi.', { dual: 'left', rev: 'Blue' }),
      B('character', 'ION', { dual: 'right', rev: 'Blue' }),
      B('dialogue', 'Yo.', { dual: 'right', rev: 'Blue' })] });
  assert.ok((L.printHTML(s, {}).match(/revMark/g) || []).length >= 4);
  assert.ok((L.printHTML(s, { paginated: true }).match(/revMark/g) || []).length >= 4);
});

test('QA12 track changes kind-only + reject restores dual/rev', () => {
  let s = L.normalizeState({ blocks: [{ id: 'a', kind: 'character', text: 'MARIA' }] });
  const c = L.recordChange(s, { blockId: 'a', type: 'modify',
    oldKind: 'action', kind: 'character', oldText: 'MARIA', newText: 'MARIA' });
  assert.ok(c); assert.equal(L.rejectChange(s, c.id).blocks[0].kind, 'action');
  s = L.normalizeState({ blocks: [{ id: 'a', kind: 'action', text: 'x' }] });
  const d = L.recordChange(s, { blockId: 'gone', type: 'delete', kind: 'dialogue',
    oldText: 'Hi', dual: 'right', rev: 'Blue', afterBlockId: 'a' });
  const restored = L.rejectChange(s, d.id).blocks[1];
  assert.equal(restored.dual, 'right'); assert.equal(restored.rev, 'Blue');
  const dup = L.normalizeState({ changes: [
    { id: 'x', type: 'modify', blockId: 'a' }, { id: 'x', type: 'modify', blockId: 'a' }] });
  assert.equal(dup.changes.length, 1);
});

test('QA13 budget credits, currency, missing rate, unknown category, clamp', () => {
  const totals = L.budgetTotals({ currency: 'GBP', items: [
    { category: 'mystery', qty: -2, rate: 50 },
    { category: 'cast', qty: 1, rate: 200 }] });
  assert.equal(totals.currency, 'GBP'); // not silently RON
  assert.equal(totals.byCategory.mystery, -100); // credit kept signed
  assert.equal(totals.total, 100);
  assert.equal(totals.converted.RON, null);
  assert.ok(totals.warnings.some(w => /GBP/.test(w)));
  assert.ok(totals.missingRates.includes('GBP'));
  const html = L.budgetHTML({ title: 'T', budget: { currency: 'GBP',
    items: [{ category: 'mystery', qty: 1, rate: 10 }] } });
  assert.match(html, /mystery/); // topsheet foots with unknown category row
  const huge = L.budgetTotals({ items: [{ category: 'cast', qty: 1e18, rate: 1e18 }] });
  assert.ok(Number.isFinite(huge.total));
  const negRate = L.budgetTotals({ items: [{ category: 'cast', qty: 2, rate: -30 }] });
  assert.equal(negRate.total, -60);
});

test('QA14 import warnings, zip CRC, entry guard, entity range', async () => {
  let r = await L.importForeign('film.txt', new TextEncoder().encode(''));
  assert.ok(r.warnings.some(w => /empty/i.test(w)));
  r = await L.importForeign('film.fountain',
    new Uint8Array([0, 1, 2, 3, 255, 254, 0, 1, 2, 3, 255, 0]));
  assert.ok(r.warnings.length > 0);
  const z = L.zipStore([{ name: 'a.txt', data: 'hello' }]);
  const corrupt = Uint8Array.from(z); corrupt[35] ^= 0xff;
  assert.ok(L.readZipEntries(corrupt).warnings.some(w => /CRC/.test(w)));
  assert.throws(() => L.zipStore(
    Array.from({ length: 65536 }, () => ({ name: 'x', data: '' }))), /65535/);
  assert.doesNotThrow(() => L.parseFDX(
    '<FinalDraft><Content><Paragraph Type="Action"><Text>&#999999999;</Text></Paragraph></Content></FinalDraft>'));
  assert.doesNotThrow(() => L.parseHTMLScript(
    '<p class="action">&#xFFFFFF;</p>'));
});

test('QA15 syncDecision deletion semantics', () => {
  assert.equal(L.syncDecision('a', '', 'a'), 'deleted-remote');
  assert.equal(L.syncDecision('', 'b', 'b'), 'deleted-local');
  assert.equal(L.syncDecision('a', '', ''), 'no-remote');
  assert.equal(L.syncDecision('', 'b', ''), 'no-local');
  assert.equal(L.syncDecision('b', 'a', 'a'), 'push');
  assert.equal(L.syncDecision('a', 'b', 'a'), 'pull');
});

test('QA16 DOOD codes + call sheet explicit empty cast call', () => {
  const s = L.parseFountain('INT. A - DAY\n\nMARIA\nHi.\n\nEXT. B - NIGHT\n\nION\nYo.\n\nINT. C - DAY\n\nMARIA\nAgain.\n');
  const sc = L.scenesOf(s.blocks);
  s.schedule = { days: [{ id: 'd1', sceneIds: [sc[0].id] },
    { id: 'd2', sceneIds: [sc[1].id] }, { id: 'd3', sceneIds: [sc[2].id] },
    { id: 'd4', sceneIds: [] }] };
  const dood = L.doodData(s);
  assert.deepEqual(dood.codesByName.MARIA, ['W', 'H', 'W', 'T']);
  assert.deepEqual(dood.codesByName.ION, ['T', 'W', 'T', 'O']);
  s.callSheets = { d1: { callTime: '06:00', castCalls: { MARIA: '' } } };
  assert.equal(L.callSheetData(s, 'd1').cast[0].call, ''); // explicit empty respected
});

test('QA17 normalize id/color/image security', () => {
  const s = L.normalizeState({
    blocks: [{ id: 'a" onmouseover="x', kind: 'sceneHeading', text: 'INT. A - DAY' }],
    sceneMeta: { 'a" onmouseover="x': { color: 'red; background:url(evil)' } },
    threads: [{ id: 't"><script>', name: 'T', color: 'not-a-color' }],
    shots: [{ id: 's1', sceneId: 'a" onmouseover="x',
        image: 'data:image/svg+xml;base64,PHN2Zz4=' },
      { id: 's2', image: 'data:image/png;base64,AAA" onerror="x' },
      { id: 's3', image: 'data:image/webp;base64,AAA=' }],
  });
  assert.ok(!/["<> ]/.test(s.blocks[0].id));
  assert.ok(s.sceneMeta[s.blocks[0].id]); // reference remapped
  assert.equal(s.sceneMeta[s.blocks[0].id].color, '#f07818');
  assert.ok(!/["<>]/.test(s.threads[0].id));
  assert.equal(s.shots[0].image, ''); assert.equal(s.shots[1].image, '');
  assert.match(s.shots[2].image, /^data:image\/webp/);
  assert.equal(s.shots[0].sceneId, s.blocks[0].id);
});

test('QA18 sanitizeFilename reserved/trailing/fallback', () => {
  assert.equal(L.sanitizeFilename('CON.txt'), '_CON.txt');
  assert.equal(L.sanitizeFilename('con'), '_con');
  assert.equal(L.sanitizeFilename('COM1'), '_COM1');
  assert.equal(L.sanitizeFilename('LPT9.md'), '_LPT9.md');
  assert.equal(L.sanitizeFilename('name...   '), 'name');
  assert.equal(L.sanitizeFilename('///', 'PRN'), '_PRN');
  assert.equal(L.sanitizeFilename('///', '///'), 'screenplay');
});

test('QA19 CSV formula guard vs legit negatives', () => {
  const out = L.csv([[' =2+2', '\t@cmd', '|pipe', '\ufeff=1', ' +3', ' -5',
    '-5', -5, '-2+2', 'normal']]);
  assert.match(out, /"' =2\+2"/); assert.match(out, /"'\t@cmd"/);
  assert.match(out, /"'\|pipe"/); assert.match(out, /"' \+3"/);
  assert.match(out, /"-5","-5"/); // legit negatives uncorrupted
  assert.match(out, /"'-2\+2"/);
});

test('QA20 wrapLines overlap, CONT\'D stacking, baseSpeaker', () => {
  const joined = L.wrapLines('x'.repeat(60), 25, 26).map(l => l.text).join('');
  assert.equal(joined, 'x'.repeat(60));
  assert.equal(L.baseSpeaker("MARIA (V.O.) (CONT'D)"), 'MARIA');
  const blocks = [B('character', 'MARIA (V.O.)'), B('dialogue', 'Hi.'),
    B('action', 'Beat.'), B('character', 'MARIA (O.S.)'), B('dialogue', 'Yo.')];
  L.applyAutoContd(blocks, true);
  assert.equal(blocks[3].text, 'MARIA (O.S.)'); // no (CONT'D) stacking
});

test('QA21 empty script + locking duplicate labels', () => {
  const empty = L.normalizeState(null);
  assert.deepEqual(empty.blocks.map(b => [b.kind, b.text]), [['action', '']]);
  assert.equal(L.totalPages([]), L.paginate([], {}).pageCount);
  assert.ok(!/INT\./.test(L.toFountain(empty)));
  const s = L.parseFountain('INT. A - DAY\n\nMARIA\nHi.\n\nEXT. B - NIGHT\n\nION\nYo.\n');
  const lock = L.lockScenes(s.blocks);
  const fresh = [B('sceneHeading', 'INT. NEW - DAY'), B('action', 'x')];
  const labels = L.sceneLabels(fresh, lock);
  const all = [...Object.values(labels.labels), ...labels.omitted.map(o => o.label)];
  assert.equal(new Set(all).size, all.length); // no duplicate labels
});

test('QA22 print title page contact newlines', () => {
  const s = L.normalizeState({ title: 'T', author: 'A',
    titlePage: { contact: 'Line 1\nLine 2', copyright: 'C1\nC2' },
    blocks: [{ id: 'a', kind: 'action', text: 'x' }] });
  const html = L.printHTML(s, {});
  assert.match(html, /Line 1<br>Line 2/);
  assert.match(html, /C1<br>C2/);
});

test('QA23 parseHTMLScript nested div + script dropped', () => {
  const s = L.parseHTMLScript('<script>alert(1)</script>' +
    '<div class="action">Outer <div>inner</div> tail</div>' +
    '<div class="sceneHeading">INT. A - DAY<div class="dialogue">Nested line.</div></div>');
  assert.ok(!JSON.stringify(s.blocks).includes('alert'));
  assert.equal(s.blocks[0].text, 'Outer inner tail');
  assert.ok(s.blocks.some(b => b.kind === 'dialogue' && b.text === 'Nested line.'));
});

test('QA24 i18n modeProduce label', () => {
  assert.equal(L.t('ro', 'modeProduce'), 'Producție');
});

test('QA25 filterCommands searches group/id/keywords', () => {
  const label = d => L.t('en', d.labelKey);
  const views = L.filterCommands(L.COMMAND_DEFS, 'view', label);
  assert.ok(views.length >= 5 && views[0].group === 'view');
  const exp = L.filterCommands(L.COMMAND_DEFS, 'export', label);
  assert.equal(exp[0].id, 'export');
  assert.ok(L.filterCommands(L.COMMAND_DEFS, 'produce', label)
    .some(d => d.group === 'produce'));
});
