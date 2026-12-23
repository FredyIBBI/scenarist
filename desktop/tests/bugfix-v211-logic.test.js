const test = require('node:test'); const assert = require('node:assert');
const zlib = require('node:zlib');
const L = require('../app/logic.js');

/* Regression tests for the v2.1.1 logic bugfix batch (zip bombs, library
   eviction, collab spoofing, ID-sanitization collisions, 'constructor'
   crashes, board sync scaling, quadratic scans, export injection, and
   assorted correctness fixes). */

function craftZip(entries) { // {name, method, crc, comp, uncomp, localOffset?}
  const u16 = v => Buffer.from([v & 255, (v >> 8) & 255]);
  const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
  const chunks = []; let off = 0; const cen = [];
  for (const e of entries) {
    const nb = Buffer.from(e.name);
    if (e.localOffset == null) {
      e.localOffset = off;
      const parts = [u32(0x04034b50), u16(20), u16(0x800), u16(e.method), u16(0),
        u16(0), u32(e.crc), u32(e.comp.length), u32(e.uncomp), u16(nb.length),
        u16(0), nb, e.comp];
      parts.forEach(p => { chunks.push(p); off += p.length; });
    }
    cen.push({ nb, e });
  }
  const cs = off;
  for (const { nb, e } of cen) {
    const parts = [u32(0x02014b50), u16(20), u16(20), u16(0x800), u16(e.method),
      u16(0), u16(0), u32(e.crc), u32(e.comp.length), u32(e.uncomp),
      u16(nb.length), u16(0), u16(0), u16(0), u16(0), u32(0),
      u32(e.localOffset), nb];
    parts.forEach(p => { chunks.push(p); off += p.length; });
  }
  chunks.push(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(cen.length),
    u16(cen.length), u32(off - cs), u32(cs), u16(0)]));
  return Buffer.concat(chunks);
}

test('zip: per-entry uncompressed cap enforced from central dir, before inflate', () => {
  const comp = zlib.deflateRawSync(Buffer.alloc(1024, 65));
  const zip = craftZip([{ name: 'project.json', method: 8, crc: 0, comp,
    uncomp: 100 * 1024 * 1024 }]); // declares 100MB uncompressed
  let inflateCalled = false;
  const r = L.readZipEntries(zip, d => { inflateCalled = true;
    return zlib.inflateRawSync(d); });
  assert.equal(r.entries.length, 0);
  assert.equal(inflateCalled, false, 'rejected before inflate');
  assert.ok(r.warnings.some(w => /exceeds/.test(w)));
});

test('zip: entry-count and cumulative-total caps with warnings', () => {
  const many = L.zipStore(Array.from({ length: 600 }, (_, i) =>
    ({ name: 'f' + i + '.txt', data: 'x' })));
  const r1 = L.readZipEntries(many);
  assert.equal(r1.entries.length, 512);
  assert.ok(r1.warnings.some(w => /600 entries/.test(w)));
  const payload = Buffer.from('hello');
  const mk = name => ({ name, method: 0, crc: L.crc32(payload), comp: payload,
    uncomp: 50 * 1024 * 1024 });
  const r2 = L.readZipEntries(craftZip([mk('a'), mk('b'), mk('c')]));
  assert.equal(r2.entries.length, 2, 'third entry busts the 128MB total');
  assert.ok(r2.warnings.some(w => /cumulative/.test(w)));
});

test('zip: overlapping payload ranges rejected, lying inflate output capped', () => {
  const payload = Buffer.alloc(1024, 66);
  const entries = [{ name: 'f0.txt', method: 0, crc: L.crc32(payload),
    comp: payload, uncomp: payload.length }];
  for (let i = 1; i < 10; i++)
    entries.push({ name: 'f' + i + '.txt', method: 0, crc: L.crc32(payload),
      comp: payload, uncomp: payload.length, localOffset: 0 });
  const r = L.readZipEntries(craftZip(entries));
  assert.equal(r.entries.length, 1);
  assert.ok(r.warnings.some(w => /overlaps/.test(w)));
  const comp = zlib.deflateRawSync(Buffer.alloc(1024, 67));
  const zip = craftZip([{ name: 'x', method: 8, crc: 0, comp, uncomp: 1024 }]);
  const r2 = L.readZipEntries(zip, () => Buffer.alloc(65 * 1024 * 1024));
  assert.equal(r2.entries.length, 0, 'inflated output over cap dropped');
});

test('zip async: deflate round-trip + declared-size cap', async () => {
  const data = Buffer.from('screenplay '.repeat(500));
  const comp = zlib.deflateRawSync(data);
  const zip = craftZip([{ name: 'a.txt', method: 8, crc: L.crc32(data),
    comp, uncomp: data.length }]);
  const r = await L.readZipEntriesAsync(zip);
  assert.equal(r.entries.length, 1);
  assert.equal(Buffer.from(r.entries[0].data).toString(), data.toString());
  const bomb = craftZip([{ name: 'b.txt', method: 8, crc: 0, comp,
    uncomp: 200 * 1024 * 1024 }]);
  const r2 = await L.readZipEntriesAsync(bomb);
  assert.equal(r2.entries.length, 0);
  assert.ok(r2.warnings.length > 0);
});

test('library: eviction spares pinned/dirty, drops oldest plain first', () => {
  const mk = (i, extra) => Object.assign(
    L.makeLibraryEntry({ title: 'P' + i, blocks: [{ id: 'b', kind: 'action', text: 'x' }] },
      { id: 'id' + i, now: 1000 + i }), extra || {});
  const lib = Array.from({ length: 60 }, (_, i) => mk(i));
  lib[59].pinned = true; lib[59].dirty = true;
  lib[0].dirty = true; // oldest, but dirty: must survive
  const out = L.libraryUpsert(lib,
    L.makeLibraryEntry({ title: 'NEW', blocks: [] }, { id: 'new', now: 9999 }));
  assert.equal(out.length, 60);
  assert.ok(out.some(e => e.id === 'new'));
  assert.ok(out.some(e => e.id === 'id59'), 'pinned+dirty kept');
  assert.ok(out.some(e => e.id === 'id0'), 'dirty kept');
  assert.ok(!out.some(e => e.id === 'id1'), 'oldest plain evicted');
  const dup = L.libraryDuplicate(lib, 'id59', { newId: 'copy1', now: 9999 });
  assert.equal(dup.length, 60);
  assert.ok(dup.some(e => e.id === 'copy1'));
  assert.ok(dup.some(e => e.id === 'id59') && dup.some(e => e.id === 'id0'));
  assert.ok(!dup.some(e => e.id === 'id1'));
});

test('collab: far-future lamport rejected, legit op still wins', () => {
  const st = L.normalizeState({ blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  L.applyCollabOps(st, [L.makeCollabOp('evil', 1e15, 'update',
    { blockId: 'b1', text: 'pwned' })]);
  L.applyCollabOps(st, [L.makeCollabOp('me', 10, 'update',
    { blockId: 'b1', text: 'legit later' })]);
  assert.equal(st.blocks[0].text, 'legit later');
  const st2 = L.normalizeState({ blocks: [{ id: 'b1', kind: 'action', text: 'orig' }] });
  L.applyCollabOps(st2, [L.makeCollabOp('evil', 500000, 'update',
    { blockId: 'b1', text: 'pwned' })]);
  assert.equal(st2.blocks[0].text, 'orig', '> local+100000 rejected');
});

test('collab: patch carries rev/contd, explicit dual:null deletes', () => {
  const st = L.normalizeState({ blocks: [{ id: 'b1', kind: 'character',
    text: 'ANA', dual: 'left', rev: 'Blue', autoContd: true }] });
  L.applyCollabOps(st, [L.makeCollabOp('c2', 5, 'update', { blockId: 'b1',
    block: { id: 'b1', kind: 'character', text: "ANA (CONT'D)", rev: 'Pink',
      contdOptOut: true } })]);
  assert.equal(st.blocks[0].rev, 'Pink');
  assert.equal(st.blocks[0].contdOptOut, true);
  assert.equal(st.blocks[0].dual, 'left', 'absent dual = unchanged');
  L.applyCollabOps(st, [L.makeCollabOp('c2', 6, 'update', { blockId: 'b1',
    block: { id: 'b1', kind: 'character', text: 'ANA', dual: null,
      autoContd: false } })]);
  assert.equal(st.blocks[0].dual, undefined, 'dual:null removes');
  assert.equal(st.blocks[0].autoContd, undefined);
  const st2 = L.normalizeState({ blocks: [{ id: 'x', kind: 'action', text: 'a' }] });
  L.applyCollabOps(st2, [L.makeCollabOp('c2', 5, 'insert', { blockId: 'b2',
    block: { id: 'b2', kind: 'character', text: 'MARIA', rev: 'Green',
      autoContd: true, contdOptOut: true } })]);
  const ins = st2.blocks.find(b => b.id === 'b2');
  assert.deepEqual([ins.rev, ins.autoContd, ins.contdOptOut],
    ['Green', true, true], 'freshBlock keeps rev/contd fields');
});

test('normalize: sanitized-id collisions remap every reference', () => {
  const s = L.normalizeState({
    blocks: [{ id: 'a b', kind: 'sceneHeading', text: 'INT. A - DAY' },
             { id: 'a-b', kind: 'sceneHeading', text: 'INT. B - DAY' }],
    shots: [{ id: 's 1', sceneId: 'a-b', desc: 'for B' },
            { id: 's-1', sceneId: 'a b', desc: 'for A', prevShotId: 's 1' }],
    sceneMeta: { 'a-b': { synopsis: 'meta B', threads: ['t 1'] } },
    threads: [{ id: 't 1', name: 'One' }, { id: 't-1', name: 'Two' }],
    beats: [{ id: 'bt 1', links: ['bt-1'] }, { id: 'bt-1', links: [] }],
    tags: [{ id: 'tg', sceneId: 'a-b', category: 'Props', label: 'gun' }],
    comments: [{ id: 'cm', blockId: 'a-b', text: 'hi' }],
    schedule: { days: [{ id: 'd 1', sceneIds: ['a-b'] },
                       { id: 'd-1', sceneIds: ['a b'] }] },
    boards: { activeId: 'bd 1', boards: [
      { id: 'bd 1', cards: [{ id: 'c 1', shotId: 's 1', sceneId: 'a-b' },
                            { id: 'c-1', shotId: 's-1', sceneId: 'a b' }],
        arrows: [{ id: 'ar', from: 'c 1', to: 'c-1' }] },
      { id: 'bd-1', cards: [], arrows: [] }] },
  });
  assert.deepEqual(s.blocks.map(b => b.id), ['a-b', 'a-b-2']);
  assert.equal(s.shots[0].sceneId, 'a-b-2');
  assert.equal(s.shots[1].sceneId, 'a-b');
  assert.notEqual(s.shots[0].id, s.shots[1].id);
  assert.equal(s.shots[1].prevShotId, s.shots[0].id);
  assert.deepEqual(Object.keys(s.sceneMeta), ['a-b-2']);
  assert.equal(s.sceneMeta['a-b-2'].synopsis, 'meta B');
  assert.deepEqual(s.sceneMeta['a-b-2'].threads, [s.threads[0].id]);
  assert.notEqual(s.threads[0].id, s.threads[1].id);
  assert.deepEqual(s.beats[0].links, [s.beats[1].id]);
  assert.equal(s.tags[0].sceneId, 'a-b-2');
  assert.equal(s.comments[0].blockId, 'a-b-2');
  assert.deepEqual(s.schedule.days.map(d => d.sceneIds), [['a-b-2'], ['a-b']]);
  assert.notEqual(s.schedule.days[0].id, s.schedule.days[1].id);
  const board = s.boards.boards[0];
  assert.equal(s.boards.activeId, board.id);
  assert.notEqual(s.boards.boards[0].id, s.boards.boards[1].id);
  assert.equal(board.cards[0].shotId, s.shots[0].id);
  assert.equal(board.cards[0].sceneId, 'a-b-2');
  assert.equal(board.cards[1].shotId, s.shots[1].id);
  assert.deepEqual([board.arrows[0].from, board.arrows[0].to],
    [board.cards[0].id, board.cards[1].id]);
  const lib = L.normalizeLibrary([
    { id: 'a b', name: 'one', state: { title: 'one', blocks: [] } },
    { id: 'a-b', name: 'two', state: { title: 'two', blocks: [] } }]);
  assert.deepEqual(lib.map(e => e.id), ['a-b', 'a-b-2']);
});

test("'constructor' ids/keys never crash or resolve to inherited members", () => {
  assert.equal(L.thesaurusLookup('constructor').found, false);
  assert.equal(L.thesaurusLookup('toString').found, false);
  const st = L.normalizeState({
    blocks: [{ id: 'constructor', kind: 'sceneHeading', text: 'INT. A - DAY' },
             { id: 'x', kind: 'action', text: 'hi' }],
    schedule: { days: [{ id: 'd1', label: 'Day1', sceneIds: ['constructor', 'ghost'] }] },
    shots: [{ id: 'sh1', sceneId: 'constructor', desc: 'x' }] });
  const cs = L.callSheetData(st, 'd1');
  assert.equal(cs.scenes.length, 1);
  assert.equal(cs.scenes[0].id, 'constructor');
  const totals = L.shotTotals(st);
  assert.equal(totals.byScene.constructor.shots, 1);
  const lp = L.lockedPagination(st.blocks,
    { locked: true, total: 2, blockPage: {}, anchors: [] });
  assert.ok(lp.labels.every(l => typeof l === 'string'));
  const doctor = L.analyzeScript(L.normalizeState({ blocks:
    Array.from({ length: 13 }, (_, i) =>
      ({ id: 'b' + i, kind: 'sceneHeading', text: 'INT. X' + i + ' - DAY' })) }),
    { templateId: 'constructor' });
  assert.ok(Array.isArray(doctor.findings));
  assert.throws(() => L.buildProductionPackage({ title: 'x' }, 'constructor'),
    RangeError);
  const budget = L.budgetTotals({ currency: 'RON', items: [
    { id: '1', category: 'constructor', name: 'a', qty: 1, rate: 100 },
    { id: '2', category: '__proto__', name: 'b', qty: 1, rate: 50 },
    { id: '3', category: 'crew', name: 'c', qty: 1, rate: 10 }] });
  assert.equal(budget.byCategory.constructor, 100);
  assert.equal(budget.byCategory['__proto__'], 50);
  assert.equal(budget.total, 160);
  assert.equal({}.polluted, undefined);
});

test('syncSceneCards: auto-card cap, fast at 5000 scenes, duplicate strips auto', () => {
  const many = L.normalizeState({ blocks: Array.from({ length: 5000 },
    (_, i) => ({ id: 'sc' + i, kind: 'sceneHeading',
      text: 'INT. L' + i + ' - DAY' })) });
  const t0 = Date.now();
  const r = L.syncSceneCards(many);
  assert.equal(r.added, 500);
  assert.equal(r.capped, 4500);
  assert.equal(many.boards.boards[0].cards.length, 500);
  assert.equal(L.syncSceneCards(many).added, 0);
  assert.ok(Date.now() - t0 < 5000, 'not quadratic');
  const st = L.normalizeState({ blocks:
    [{ id: 'sc1', kind: 'sceneHeading', text: 'INT. A - DAY' }] });
  L.syncSceneCards(st);
  const bd = st.boards.boards[0];
  const dup = L.boardDuplicateCard(bd, bd.cards[0].id);
  assert.equal(dup.autoScene, undefined);
  assert.equal(dup.sceneId, undefined);
  assert.equal(dup.autoTitle, undefined);
  assert.equal(L.syncSceneCards(st).changed, false,
    'duplicate is not deduped away by sync');
  const big = { cardSize: 'S', arrows: [],
    cards: Array.from({ length: 200000 }, (_, i) => ({ id: 'c' + i, x: i, y: i })) };
  assert.ok(L.boardBounds(big).w > 200000);
});

test('linear scans: dirStripMarkup, deep FDX flatten, wrapLines clamp', () => {
  const s = L.normalizeState({ blocks: [
    { id: 'sc', kind: 'sceneHeading', text: 'INT. A - DAY' },
    { id: 'a', kind: 'action', text: '[['.repeat(80000) }] });
  const t0 = Date.now();
  assert.ok(Number.isFinite(L.analyzeCoverage(s).filmScore));
  assert.ok(Date.now() - t0 < 3000, 'no quadratic note stripping');
  const depth = 60000;
  const xml = '<FinalDraft><Content><Paragraph><DualDialogue>' +
    '<Paragraph Type="Character"><Text>ANA</Text></Paragraph>' +
    '<Paragraph>'.repeat(depth) + '</Paragraph>'.repeat(depth) +
    '</DualDialogue></Paragraph></Content></FinalDraft>';
  assert.ok(L.parseFDX(xml).blocks.length >= 1, 'deep nesting does not throw');
  for (const w of [0, -5, NaN, 0.5])
    assert.ok(L.wrapLines('hello world again', w).length >= 1);
});

test('fountain: multi-line blocks and title keys cannot inject blocks', () => {
  const s = L.normalizeState({ title: 'T\n\nINT. TITLE INJECT - DAY',
    blocks: [{ id: '1', kind: 'action', text: 'line one\n\nINT. EVIL - DAY' }],
    titlePage: { extra: { 'Foo\nINT. INJECTED - DAY': 'x' } } });
  const back = L.parseFountain(L.toFountain(s));
  assert.deepEqual(back.blocks.map(b => b.kind), ['action']);
  assert.match(back.blocks[0].text, /line one INT\. EVIL - DAY/);
  assert.ok(!back.blocks.some(b => /INJECT/.test(b.text) &&
    b.kind === 'sceneHeading'));
});

test('fdx: orphan dual-right wraps, XML-invalid chars stripped', () => {
  const s = L.normalizeState({ blocks: [
    { id: '1', kind: 'action', text: 'bad\uFFFE\uFFFF\uD800 end' },
    { id: '2', kind: 'character', text: 'ANA', dual: 'right' },
    { id: '3', kind: 'dialogue', text: 'hi', dual: 'right' }] });
  const x = L.toFDX(s);
  assert.ok(!x.includes('\uFFFE') && !x.includes('\uFFFF'));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(x), 'no lone surrogate');
  assert.ok(x.includes('<DualDialogue>'));
  assert.deepEqual(L.parseFDX(x).blocks.map(b => b.dual || '-'),
    ['-', 'right', 'right']);
});

test('recordChange: modify after delete does not corrupt the delete', () => {
  const st = L.normalizeState({ blocks:
    [{ id: 'b1', kind: 'action', text: 'orig' }] });
  L.recordChange(st, { type: 'delete', blockId: 'b1', kind: 'action',
    oldText: 'orig', afterBlockId: '' });
  st.blocks = [];
  L.recordChange(st, { type: 'modify', blockId: 'b1', kind: 'sceneHeading',
    oldText: 'orig', newText: 'changed' });
  assert.equal(st.changes[0].type, 'delete');
  assert.equal(st.changes[0].kind, 'action');
  const restored = L.rejectChange(st, st.changes[0].id).blocks;
  assert.deepEqual(restored.map(b => [b.kind, b.text]), [['action', 'orig']]);
});

test('planSnippetInsert: selection is replaced, not kept', () => {
  const blocks = [{ id: 'b1', kind: 'action', text: 'hello world' }];
  const snip = { blocks: [['action', 'NEW']] };
  assert.deepEqual(
    L.planSnippetInsert(blocks, 0, 0, 11, snip).blocks.map(b => b.text),
    ['NEW'], 'select-all');
  assert.deepEqual(
    L.planSnippetInsert(blocks, 0, 0, 5, snip).blocks.map(b => b.text),
    ['NEW', ' world'], 'selection at start');
  assert.deepEqual(
    L.planSnippetInsert(blocks, 0, 6, 11, snip).blocks.map(b => b.text),
    ['hello ', 'NEW'], 'selection at end');
});

test('applyShotTemplate: $& in speaker names stays literal', () => {
  const st = L.normalizeState({ blocks:
    [{ id: 'sc', kind: 'sceneHeading', text: 'INT. A - DAY' }], shots: [] });
  const tpl = { shots: [{ desc: 'OTS {A} to {B}', size: 'OTS',
    movement: 'Static' }] };
  const out = L.applyShotTemplate(st, tpl, 'sc',
    { speakers: ['$&', '$`'] }).shots[0].desc;
  assert.equal(out, 'OTS $& to $`');
});

test('misc: markdown escape, bechdel pronouns, coverage weights', () => {
  const pkg = L.buildProductionPackage(
    { title: '<script>alert(1)</script>', cast: ['<img src=x onerror=alert(1)>'],
      scriptFormats: ['pdf'] }, 'festival');
  const md = L.renderPackageIndexMarkdown(pkg,
    { title: '<script>alert(1)</script>' });
  assert.ok(!md.includes('<script>'), 'no raw HTML in markdown index');
  assert.ok(md.includes('&lt;script&gt;'));
  const bs = L.normalizeState({ blocks: [
    { id: 's', kind: 'sceneHeading', text: 'INT. A - DAY' },
    { id: 'c1', kind: 'character', text: 'ANA' },
    { id: 'd1', kind: 'dialogue', text: 'Hello Maria' },
    { id: 'c2', kind: 'character', text: 'MARIA' },
    { id: 'd2', kind: 'dialogue', text: 'Hello Ana' }],
    bible: { characters: { ANA: { gender: 'her' },
      MARIA: { gender: 'she/her' } } } });
  assert.deepEqual(L.bechdelReport(bs).scenes[0].suggested,
    { twoWomen: true, talk: true, notAboutMan: true });
  const cs = L.normalizeState({ blocks: [
    { id: 's', kind: 'sceneHeading', text: 'INT. A - DAY' },
    { id: 'a', kind: 'action', text: 'x' }] });
  for (const weights of [{ master: NaN },
      { master: -100, singles: 0, reaction: 0, inserts: 0, establishing: 0 }]) {
    const score = L.analyzeCoverage(cs, { weights }).filmScore;
    assert.ok(Number.isFinite(score) && score >= 0 && score <= 100);
  }
});

test('misc: filename bytes, strict versions, csv zero-width, svg color, diff', () => {
  assert.ok(Buffer.byteLength(L.sanitizeFilename('🎬'.repeat(120))) <= 200);
  assert.ok(Buffer.byteLength(L.sanitizeFilename('漢'.repeat(120))) <= 200);
  assert.equal(L.compareVersions('1.0.0-alpha-1', '1.0.0-alpha-2'), -1);
  assert.equal(L.compareVersions('1abc.0.0', '1.0.0'), -1);
  assert.equal(L.compareVersions('1.0.0+build5', '1.0.0'), 0);
  const out = L.csv([['\u200b=2+2'], ['\u00a0=2+2'], ['\ufeff=2+2']]);
  assert.ok(out.includes('"\'\u200b=2+2"'), 'zero-width formula guarded');
  assert.ok(out.includes('"\'\u00a0=2+2"'));
  const board = { name: 'B', cardSize: 'S',
    cards: [{ id: 'a', code: 'C1', x: 0, y: 0, description: 'x', size: 'CU', movement: 'S', lens: '' },
            { id: 'b', code: 'C2', x: 300, y: 0, description: 'y', size: 'CU', movement: 'S', lens: '' }],
    arrows: [{ id: 'ar', from: 'a', to: 'b', label: 'l',
      color: 'red"/><script>alert(1)</script>', style: 'solid' }] };
  assert.ok(!L.boardSVG(board).includes('<script>alert(1)'));
  const A = [{ id: 'a1', kind: 'action', text: 'same' },
             { id: 'a2', kind: 'action', text: 'old' }];
  const B = [{ id: 'b1', kind: 'action', text: 'same' },
             { id: 'b2', kind: 'action', text: 'new' }];
  assert.deepEqual(L.diffBlocks(A, B).map(d => d.type), ['same', 'modified']);
});
