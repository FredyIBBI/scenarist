const test = require('node:test'); const assert = require('node:assert');
const L = require('../app/logic.js');

/* Regression tests for the v2.4.12 logic bug hunt: private-note leak
   in paginated print, Fountain speech/section/title round-trips,
   .scenarist bundle asset refs + CRC, FDX empty blocks / credit /
   revision marks, block sub through collab + track changes, shot
   template id churn, page/eighth counts, snippet split tail. */

let n = 0;
const B = (kind, text, extra) =>
  Object.assign({ id: 'b' + (++n), kind, text }, extra || {});
const S = blocks => L.normalizeState({ title: 'T', author: 'A', blocks });
const kinds = blocks => blocks.map(b => [b.kind, b.text, b.sub || null]);
const rtFountain = blocks =>
  L.parseFountain(L.toFountain(S(blocks))).blocks;

test('1: private [[notes]] never leak into paginated print/PDF, nor inflate it', () => {
  const filler = Array.from({ length: 26 }, (_, i) =>
    B('action', 'Filler line ' + i + '.'));
  const secret = 'SECRETNOTE '.repeat(120);
  const withNote = S([...filler,
    B('action', 'Visible start. [[' + secret + ']] Visible end.'),
    B('character', 'ANA'), B('dialogue', 'Hi. [[' + secret + ']]')]);
  const without = S([...filler.map(b => B('action', b.text)),
    B('action', 'Visible start. Visible end.'),
    B('character', 'ANA'), B('dialogue', 'Hi.')]);
  const html = L.printHTML(withNote, { paginated: true });
  assert.ok(!html.includes('SECRETNOTE'), 'note text leaked into print');
  assert.ok(html.includes('Visible start.') && html.includes('Visible end.'));
  assert.equal((html.match(/pageSheet/g) || []).length >= 1, true);
  assert.equal(L.totalPages(withNote.blocks), L.totalPages(without.blocks));
  assert.equal(
    L.paginate(withNote.blocks, { stripNotes: true }).pageCount,
    L.totalPages(without.blocks));
  // Editor pagination (no stripNotes) still shows the full text.
  const editorSegs = L.paginate(withNote.blocks, {}).pages.flat()
    .map(s => s.text).join('\n');
  assert.ok(editorSegs.includes('SECRETNOTE'));
  // Note-only blocks take no printed space.
  const noteOnly = S(Array.from({ length: 40 }, () =>
    B('action', '[[' + secret + ']]')));
  assert.equal(L.totalPages(noteOnly.blocks), 1);
  assert.ok(!L.printHTML(noteOnly, { paginated: true }).includes('SECRETNOTE'));
  // A comment on a note-only block still anchors in paginated print.
  noteOnly.comments = [{ id: 'c1', blockId: noteOnly.blocks[0].id,
    author: 'A', text: 'Margin remark', at: '', resolved: false, replies: [] }];
  assert.ok(L.printHTML(noteOnly,
    { paginated: true, includeComments: true }).includes('Margin remark'));
});

test('2: Fountain mid-speech parenthetical is tight and round-trips', () => {
  const blocks = [B('character', 'ANA'), B('dialogue', 'Hello.'),
    B('parenthetical', '(beat)'), B('parenthetical', '(quieter)'),
    B('dialogue', 'Again.')];
  const f = L.toFountain(S(blocks));
  assert.ok(f.includes('Hello.\n(beat)\n(quieter)\nAgain.'), f);
  assert.deepEqual(kinds(rtFountain(blocks)), kinds(blocks));
  // Empty dialogue mid-speech, then a parenthetical.
  const blocks2 = [B('character', 'ANA'), B('dialogue', ''),
    B('parenthetical', '(beat)'), B('dialogue', 'Again.')];
  assert.deepEqual(kinds(rtFountain(blocks2)), kinds(blocks2));
});

test('2: Fountain lyric under a cue round-trips; literal ~ dialogue stays dialogue', () => {
  const blocks = [B('character', 'ANA'),
    B('dialogue', 'Sing it', { sub: 'lyric' }),
    B('parenthetical', '(softly)'),
    B('dialogue', 'More song', { sub: 'lyric' })];
  assert.deepEqual(kinds(rtFountain(blocks)), kinds(blocks));
  const afterDialogue = [B('character', 'ANA'), B('dialogue', 'Spoken.'),
    B('dialogue', 'Sung', { sub: 'lyric' })];
  assert.deepEqual(kinds(rtFountain(afterDialogue)), kinds(afterDialogue));
  const literal = [B('character', 'ANA'), B('dialogue', '~ not a lyric')];
  assert.deepEqual(kinds(rtFountain(literal)), kinds(literal));
  const emptyLyric = [B('character', 'ANA'),
    B('dialogue', '', { sub: 'lyric' })];
  assert.deepEqual(kinds(rtFountain(emptyLyric)), kinds(emptyLyric));
});

test('3: literal asset: text does not break a .scenarist bundle', () => {
  const st = S([B('action', 'asset:assets/nope.png'),
    B('dialogue', 'asset:hello'),
    B('action', 'data:image/png;base64,iVBORw0KGgo=')]);
  st.shots = [{ id: 's1', sceneId: '', desc: 'x',
    image: 'data:image/png;base64,iVBORw0KGgo=' }];
  const { bytes, manifest } = L.createScenaristBundle(st);
  assert.equal(manifest.assets.length, 1, 'only the shot image is an asset');
  const back = L.parseScenaristBundle(bytes).state;
  assert.deepEqual(back.blocks.map(b => b.text), st.blocks.map(b => b.text));
  assert.equal(back.shots[0].image, st.shots[0].image);
  // An image field referencing an undeclared asset still rejects.
  const bad = S([B('action', 'x')]);
  bad.shots = [{ id: 's1', sceneId: '', desc: 'x',
    image: 'asset:assets/missing.png' }];
  assert.throws(() => L.parseScenaristBundle(
    L.createScenaristBundle(bad).bytes), /missing image/);
});

test('4: Fountain section ## markers are stripped, sub kept', () => {
  const parsed = L.parseFountain('## Act Two\n\n### Beat\n\n# Plain\n');
  assert.deepEqual(kinds(parsed.blocks), [
    ['section', 'Act Two', 'sequence'],
    ['section', 'Beat', 'outline1'],
    ['section', 'Plain', null]]);
  const blocks = [B('section', 'Act Two', { sub: 'sequence' }),
    B('section', '## Literal hashes')];
  assert.deepEqual(kinds(rtFountain(blocks)), kinds(blocks));
});

test('5: FDX export preserves empty blocks, incl. dual columns', () => {
  const blocks = [B('action', 'One'), B('action', ''), B('dialogue', ''),
    B('character', 'ANA'), B('dialogue', 'Hi'), B('section', '')];
  const back = L.parseFDX(L.toFDX(S(blocks)));
  assert.deepEqual(back.blocks.map(b => [b.kind, b.text]),
    blocks.map(b => [b.kind, b.text]));
  const dual = [B('character', '', { dual: 'left' }),
    B('dialogue', '', { dual: 'left' }),
    B('character', 'BOB', { dual: 'right' }),
    B('dialogue', 'Yo', { dual: 'right' })];
  const backDual = L.parseFDX(L.toFDX(S(dual)));
  assert.deepEqual(backDual.blocks.map(b => [b.kind, b.text, b.dual]),
    dual.map(b => [b.kind, b.text, b.dual]));
  // Orphan right column: pad must not become a real empty left cue.
  const orphan = [B('character', 'BOB', { dual: 'right' }),
    B('dialogue', '', { dual: 'right' })];
  const backOrphan = L.parseFDX(L.toFDX(S(orphan)));
  assert.deepEqual(backOrphan.blocks.map(b => [b.kind, b.text, b.dual]),
    orphan.map(b => [b.kind, b.text, b.dual]));
});

test('6: FDX title credit preserved both ways', () => {
  const st = S([B('action', 'x')]);
  st.titlePage.credit = 'a film by';
  const back = L.parseFDX(L.toFDX(st));
  assert.equal(back.titlePage.credit, 'a film by');
  assert.equal(back.author, 'A');
  const noAuthor = L.normalizeState({ title: 'T', author: '',
    blocks: [B('action', 'x')] });
  noAuthor.titlePage.credit = 'directed by';
  assert.equal(L.parseFDX(L.toFDX(noAuthor)).titlePage.credit, 'directed by');
  const plain = L.parseFDX(L.toFDX(S([B('action', 'x')])));
  assert.equal(plain.titlePage.credit, 'written by');
});

test('6: FDX revision marks preserved at their own colour', () => {
  const st = S([B('action', 'Pink line', { rev: 'Pink' }),
    B('action', 'White line', { rev: 'White' }),
    B('action', 'Plain line')]);
  // Revision mode off entirely: marks still round-trip.
  let back = L.parseFDX(L.toFDX(st));
  assert.deepEqual(back.blocks.map(b => b.rev || null),
    ['Pink', 'White', null]);
  // Active set Blue, block marked Pink: stays Pink.
  st.revision = { enabled: true, color: 'Blue' };
  back = L.parseFDX(L.toFDX(st));
  assert.deepEqual(back.blocks.map(b => b.rev || null),
    ['Pink', 'White', null]);
  assert.deepEqual(back.revision, { enabled: true, color: 'Blue' });
});

test('7: block sub survives collab insert/update/delete-resurrect', () => {
  const ins = L.makeCollabOp('c1', 1, 'insert',
    { block: { id: 'x1', kind: 'dialogue', text: 'la', sub: 'lyric' } });
  let list = L.applyCollabOps([], [ins]);
  assert.equal(list[0].sub, 'lyric');
  const upd = L.makeCollabOp('c1', 2, 'update',
    { blockId: 'x1', block: { id: 'x1', kind: 'dialogue',
      text: 'la la', sub: 'lyric' } });
  list = L.applyCollabOps(list, [upd]);
  assert.equal(list[0].sub, 'lyric');
  const clear = L.makeCollabOp('c1', 3, 'update',
    { blockId: 'x1', block: { id: 'x1', sub: null } });
  list = L.applyCollabOps(list, [clear]);
  assert.equal(list[0].sub, undefined);
  // Kind change without a sub drops a now-invalid sub.
  const set = L.makeCollabOp('c1', 4, 'update',
    { blockId: 'x1', block: { id: 'x1', kind: 'section',
      text: 'Act', sub: 'sequence' } });
  list = L.applyCollabOps(list, [set]);
  assert.equal(list[0].sub, 'sequence');
  const rekind = L.makeCollabOp('c1', 5, 'update',
    { blockId: 'x1', block: { id: 'x1', kind: 'action', text: 'Act' } });
  list = L.applyCollabOps(list, [rekind]);
  assert.equal(list[0].sub, undefined);
  // Normalize keeps sub in collab shadow + pending whitelist.
  const st = S([B('action', 'x')]);
  st.collab.shadow = { x1: { id: 'x1', kind: 'dialogue', text: 'la',
    sub: 'lyric' } };
  st.collab.pending = [{ id: 'op1', clientId: 'c1', lamport: 1,
    type: 'update', blockId: 'x1',
    block: { id: 'x1', kind: 'dialogue', text: 'la', sub: 'lyric' } }];
  const norm = L.normalizeState(st);
  assert.equal(norm.collab.shadow.x1.sub, 'lyric');
  assert.equal(norm.collab.pending[0].block.sub, 'lyric');
});

test('7: block sub survives track-changes record + reject', () => {
  // Delete: block removed first (renderer flow), reject restores sub.
  const st = S([B('action', 'Keep'), B('section', 'Act One',
    { id: 'sec1', sub: 'sequence' })]);
  st.blocks = st.blocks.filter(b => b.id !== 'sec1');
  const del = L.recordChange(st, { type: 'delete', blockId: 'sec1',
    kind: 'section', sub: 'sequence', oldText: 'Act One',
    afterBlockId: st.blocks[0].id });
  assert.equal(del.sub, 'sequence');
  assert.equal(L.normalizeState(st).changes[0].sub, 'sequence');
  const restored = L.rejectChange(st, del.id);
  assert.deepEqual(restored.blocks.map(b => [b.kind, b.text, b.sub || null]),
    [['action', 'Keep', null], ['section', 'Act One', 'sequence']]);
  // Modify changing sub: reject restores the old sub.
  const st2 = S([B('section', 'Act', { id: 'sec2', sub: 'outline1' })]);
  const mod = L.recordChange(st2, { type: 'modify', blockId: 'sec2',
    kind: 'section', oldKind: 'section', sub: 'sequence',
    oldSub: 'outline1', oldText: 'Act', newText: 'Act' });
  assert.ok(mod, 'sub-only modify is recorded');
  assert.equal(L.rejectChange(st2, mod.id).blocks[0].sub, 'outline1');
  // Modify adding a sub where there was none: reject removes it.
  const st3 = S([B('dialogue', 'la', { id: 'd1', sub: 'lyric' })]);
  const mod3 = L.recordChange(st3, { type: 'modify', blockId: 'd1',
    kind: 'dialogue', sub: 'lyric', oldSub: null,
    oldText: 'la', newText: 'la la' });
  assert.equal(L.normalizeState(st3).changes[0].oldSub, null);
  assert.equal(L.rejectChange(st3, mod3.id).blocks[0].sub, undefined);
});

test('8: normalizeState preserves shot template shot ids (no churn)', () => {
  const st = S([B('action', 'x')]);
  st.writer = { shotTemplates: [{ id: 't1', name: 'T', shots: [
    { id: 'shot-a', desc: 'a' }, { id: 'shot-b', desc: 'b' },
    { id: 'shot-a', desc: 'dupe' }] }] };
  const once = L.normalizeState(st);
  const ids = once.writer.shotTemplates[0].shots.map(s => s.id);
  assert.deepEqual(ids.slice(0, 2), ['shot-a', 'shot-b']);
  assert.equal(new Set(ids).size, 3, 'duplicate ids deduped');
  const twice = L.normalizeState(once);
  assert.deepEqual(twice.writer, once.writer);
});

test('9: totalPages/sceneEighths use word-wrap pagination + A4 capacity', () => {
  // 56ch dialogue: char-count model says 2 lines, word wrap at 35ch
  // says 3 (18 + 18 + 18 cannot pair up).
  const line = 'x'.repeat(18) + ' ' + 'y'.repeat(18) + ' ' + 'z'.repeat(18);
  const blocks = Array.from({ length: 38 }, () => B('dialogue', line));
  assert.equal(L.lineCount(blocks[0]), 3);
  assert.equal(L.totalPages(blocks),
    L.paginate(blocks, { stripNotes: true }).pageCount);
  assert.equal(L.totalPages(blocks), 3); // 18 + 18 + 2 at 54 lines
  assert.equal(L.totalPages(blocks, { pageSize: 'A4' }), 2); // 19 + 19 at 58
  assert.equal(L.totalPages(blocks, 'A4'), 2);
  const scene = [B('sceneHeading', 'INT. A - DAY'), ...blocks];
  assert.ok(L.sceneEighths(scene, { pageSize: 'A4' }) <
    L.sceneEighths(scene), 'A4 eighths use the taller page');
  assert.equal(L.scenesOf(scene, { pageSize: 'A4' })[0].eighths,
    L.sceneEighths(scene, { pageSize: 'A4' }));
  // Private notes do not inflate either count.
  const noted = blocks.map(b => B('dialogue',
    b.text + ' [[' + 'note '.repeat(60) + ']]'));
  assert.equal(L.totalPages(noted), L.totalPages(blocks));
  assert.equal(L.sceneEighths(noted), L.sceneEighths(blocks));
});

test('10: Fountain extra reserved keys cannot override title fields', () => {
  const st = S([B('action', 'Body')]);
  st.titlePage.credit = 'a film by';
  st.titlePage.extra = { Title: 'EVIL', Author: 'EVIL', Credit: 'EVIL',
    'Draft Date': 'EVIL', Contact: 'EVIL', Copyright: 'EVIL',
    'draft-date': 'EVIL', Source: 'A Novel' };
  const f = L.toFountain(st);
  assert.ok(!f.includes('EVIL'), f);
  const back = L.parseFountain(f);
  assert.equal(back.title, 'T');
  assert.equal(back.author, 'A');
  assert.equal(back.titlePage.credit, 'a film by');
  assert.equal(back.titlePage.extra.Source, 'A Novel');
});

test('11: snippet split tail keeps dual/sub/rev', () => {
  const cur = B('dialogue', 'Hello world again',
    { id: 'd1', dual: 'left', sub: 'lyric', rev: 'Blue' });
  const plan = L.planSnippetInsert([cur], 0, 5, 5,
    { blocks: [['action', 'Inserted.']] });
  const tail = plan.blocks[plan.blocks.length - 1];
  assert.equal(tail.text, ' world again');
  assert.deepEqual([tail.dual, tail.sub, tail.rev], ['left', 'lyric', 'Blue']);
  assert.notEqual(tail.id, 'd1');
  // Selection-replace path keeps them too.
  const plan2 = L.planSnippetInsert([cur], 0, 5, 11,
    { blocks: [['action', 'Inserted.']] });
  const tail2 = plan2.blocks[plan2.blocks.length - 1];
  assert.deepEqual([tail2.dual, tail2.sub, tail2.rev],
    ['left', 'lyric', 'Blue']);
});

test('12: CRC-corrupt project.json / manifest in a bundle is rejected', async () => {
  const st = S([B('action', 'Hello world')]);
  const { bytes } = L.createScenaristBundle(st);
  const corruptAt = needle => {
    const copy = Uint8Array.from(bytes);
    const idx = Buffer.from(copy).indexOf(needle);
    assert.ok(idx >= 0, needle + ' present');
    copy[idx] = copy[idx] === 88 ? 89 : 88; // JSON stays parseable
    return copy;
  };
  assert.throws(() => L.parseScenaristBundle(corruptAt('Hello world')),
    /CRC mismatch/);
  await assert.rejects(
    L.parseScenaristBundleAsync(corruptAt('Hello world')), /CRC mismatch/);
  assert.throws(() => L.parseScenaristBundle(corruptAt('scenarist-project')),
    /CRC|Not a Scenarist/);
  // The intact bundle still opens.
  assert.equal(L.parseScenaristBundle(bytes).state.blocks[0].text,
    'Hello world');
});
