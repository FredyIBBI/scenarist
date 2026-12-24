const test = require('node:test');
const assert = require('node:assert');
const L = require('../app/logic.js');

const B = (id, kind, text, extra) => ({ id, kind, text, ...(extra || {}) });

test('coverage: omitted shots cover nothing; cue-only is not a speaker', () => {
  const st = {
    blocks: [B('h1', 'sceneHeading', 'INT. A - DAY'),
      B('c1', 'character', 'ANA'), B('d1', 'dialogue', 'Hello there.'),
      B('c2', 'character', 'BOB'), B('a1', 'action', 'Bob waits.')],
    sceneMeta: {}, tags: [],
    shots: [{ id: 's1', sceneId: 'h1', desc: 'MASTER WIDE ANA', size: 'WS', status: 'omit' }],
  };
  const scene = L.analyzeCoverage(st).scenes[0];
  assert.deepEqual(scene.speakingCharacters, ['ANA']);
  assert.equal(scene.checks.master, false);
  assert.ok(scene.gaps.some(g => g.kind === 'missing-master'));
  assert.ok(scene.gaps.some(g => g.kind === 'missing-single' && g.subject === 'ANA'));
  assert.ok(!scene.gaps.some(g => g.subject === 'BOB'));
  assert.deepEqual(L.speakingCharacters(st), ['ANA']);
});

test('omitted scenes excluded from doctor and bechdel', () => {
  const st = {
    blocks: [B('h1', 'sceneHeading', 'INT. A - DAY'),
      B('c1', 'character', 'ANA'), B('d1', 'dialogue', 'Hello.'),
      B('h2', 'sceneHeading', 'INT. B - DAY'),
      B('c2', 'character', 'EVE'),
      B('d2', 'dialogue', 'As you know, the plan we discussed explains everything about our secret mission and the hidden key.'),
      B('c3', 'character', 'ANA'), B('d3', 'dialogue', 'Yes.')],
    sceneMeta: { h2: { omitted: true } }, tags: [], shots: [],
    bible: { characters: { ANA: { gender: 'female' }, EVE: { gender: 'female' } } },
    bechdel: {},
  };
  assert.ok(!L.analyzeScript(st).findings.some(f => f.sceneNumber === '2'));
  const bech = L.bechdelReport(st);
  assert.equal(bech.passedScenes, 0);
  assert.equal(bech.scenes[1].pass, null);
  assert.equal(bech.scenes[1].omitted, true);
});

test('bible orphan rename migration is unambiguous-only', () => {
  const blocks = [B('h', 'sceneHeading', 'INT. A - DAY'),
    B('c', 'character', 'ANA MARIA'), B('d', 'dialogue', 'Hi.')];
  const migrated = L.extractBible(blocks,
    { characters: { ANA: { bio: 'bio' } }, locations: {} });
  assert.equal(migrated.characters['ANA MARIA'].bio, 'bio');
  const unrelated = L.extractBible(
    [B('h', 'sceneHeading', 'INT. A - DAY'),
     B('c', 'character', 'BOB'), B('d', 'dialogue', 'Hi.')],
    { characters: { ANA: { bio: 'bio' } }, locations: {} });
  assert.equal(unrelated.characters.BOB.bio || '', '');
  assert.equal(unrelated.characters.ANA.bio, 'bio');
});

test('wrapLines: CJK/combining/emoji/emphasis display width', () => {
  assert.deepEqual(L.wrapLines('你好世界你好', 4).map(x => x.text),
    ['你好', '世界', '你好']);
  const combining = 'e\u0301'.repeat(4);
  assert.deepEqual(L.wrapLines(combining, 2).map(x => x.text),
    ['e\u0301e\u0301', 'e\u0301e\u0301']);
  assert.deepEqual(L.wrapLines('😀😀😀', 4).map(x => x.text), ['😀😀', '😀']);
  assert.deepEqual(L.wrapLines('**bold** text here', 9).map(x => x.text),
    ['**bold** text', 'here']);
  for (const line of L.wrapLines('😀'.repeat(10), 5))
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(line.text));
});

test('dual MORE + CONT\'D, V.O. extension, sentence split abbreviations', () => {
  const dual = [B('h', 'sceneHeading', 'INT. X - DAY'),
    B('c1', 'character', 'ANA', { dual: 'left' }),
    B('d1', 'dialogue', Array.from({ length: 80 }, (_, i) =>
      'Left line ' + i + ' words here now.').join(' '), { dual: 'left' }),
    B('c2', 'character', 'BOB', { dual: 'right' }),
    B('d2', 'dialogue', Array.from({ length: 80 }, (_, i) =>
      'Right line ' + i + ' words here now.').join(' '), { dual: 'right' })];
  const groups = L.paginate(dual).pages.flat()
    .filter(x => x.kind === 'dualGroup');
  assert.ok(groups.some(g => g.left.some(x => x.kind === 'more')));
  assert.ok(groups.some(g => g.left.some(x =>
    x.kind === 'character' && /CONT'D/.test(x.text))));

  const blocks = [B('h', 'sceneHeading', 'INT. X - DAY')];
  for (let i = 0; i < 50; i++) blocks.push(B('a' + i, 'action', 'Filler ' + i + '.'));
  blocks.push(B('c', 'character', 'ANA (V.O.)'));
  blocks.push(B('d', 'dialogue',
    Array.from({ length: 30 }, (_, i) => 'Sentence ' + i + ' here.').join(' ')));
  const segs = L.paginate(blocks).pages.flat();
  assert.ok(segs.some(x => x.kind === 'contdCue' &&
    x.text === "ANA (V.O.) (CONT'D)"));
});

test('scenesOf: act section introduces following scene', () => {
  const blocks = [B('h1', 'sceneHeading', 'INT. A - DAY'),
    B('a1', 'action', 'One.'),
    B('s', 'section', 'ACT TWO'),
    B('h2', 'sceneHeading', 'INT. B - DAY'),
    B('a2', 'action', 'Two.')];
  const scenes = L.scenesOf(blocks);
  assert.deepEqual(scenes[0].blocks.map(b => b.id), ['h1', 'a1']);
  assert.deepEqual(scenes[1].prefix.map(b => b.id), ['s']);
  assert.deepEqual(scenes[1].blocks.map(b => b.id), ['s', 'h2', 'a2']);
});

test('diacritics: NFC/cedilla folding in names, baseSpeaker, find/replace', () => {
  assert.equal(L.baseSpeaker('ŞTEFAN (V.O.)'), 'ȘTEFAN');
  const names = L.characterNames([
    B('c1', 'character', 'ŞTEFAN'), B('c2', 'character', 'Ștefan')]);
  assert.deepEqual(names, ['ȘTEFAN']);
  const blocks = [B('a', 'action', 'Ștefan şi Stefan')];
  const found = L.findMatches(blocks, 'stefan');
  assert.equal(found.length, 2);
  const replaced = L.replaceInBlocks(
    [B('a', 'action', 'Ștefan pleacă')], 'stefan', 'ION');
  assert.match(JSON.stringify(replaced), /ION pleacă/);
});

test('fountain: scene numbers, pagebreak, boneyard, tab, synopsis/summary', () => {
  const s = L.parseFountain(
    'Title: X\n\tcontinued\nAuthor: Y\n\nINT. HOUSE - DAY #12A#\n\n' +
    'Action.\n\n===\n\n/* cut */ INT. B - DAY\n\n= hello\n');
  assert.equal(s.title, 'X\ncontinued');
  assert.equal(s.blocks[0].sceneNumber, '12A');
  assert.ok(s.blocks.some(b => b.sub === 'pageBreak'));
  assert.ok(s.blocks.some(b => b.sub === 'boneyard' && b.text === 'cut'));
  assert.ok(s.blocks.some(b => b.kind === 'sceneHeading' &&
    b.text === 'INT. B - DAY'));
  assert.ok(s.blocks.some(b => b.sub === 'synopsis' && b.text === 'hello'));
  const round = L.parseFountain(L.toFountain({ blocks: [
    B('1', 'section', 'hi', { sub: 'summary' }),
    B('2', 'section', 'yo', { sub: 'synopsis' }),
    B('3', 'sceneHeading', 'INT. A - DAY', { sceneNumber: '7' }),
  ] }));
  assert.deepEqual(round.blocks.map(b => b.sub || b.sceneNumber),
    ['summary', 'synopsis', '7']);
});

test('fountain: marker escape and forced cue ending <', () => {
  const round = L.parseFountain(L.toFountain({ blocks: [
    B('1', 'action', 'Hello [[scenarist:general]]'),
    B('2', 'character', 'JOHN <'),
    B('3', 'dialogue', 'Hi'),
  ] }));
  assert.equal(round.blocks[0].text, 'Hello [[scenarist:general]]');
  assert.equal(round.blocks[0].sub, undefined);
  assert.equal(round.blocks[1].text, 'JOHN <');
  assert.equal(round.blocks[1].dual, undefined);
});

test('fdx: non-printing types, scene numbers off, Number round-trip', () => {
  const st = { settings: { sceneNumbers: false }, blocks: [
    B('1', 'section', 'ACT ONE'),
    B('2', 'section', 'syn', { sub: 'synopsis' }),
    B('3', 'sceneHeading', 'INT. X - DAY', { sceneNumber: '12A' }),
    B('4', 'action', '', { sub: 'pageBreak' }),
    B('5', 'action', 'cut', { sub: 'boneyard' }),
  ] };
  const xml = L.toFDX(st);
  assert.match(xml, /Type="Outline 1"/);
  assert.match(xml, /Type="Summary"/);
  assert.match(xml, /Type="Note"/);
  assert.match(xml, /ShowNumbersOnLeft="No"/);
  const back = L.parseFDX(xml).blocks;
  assert.equal(back[2].sceneNumber, '12A');
  assert.equal(back[3].sub, 'pageBreak');
  assert.equal(back[4].sub, 'boneyard');
});

test('storyboard: duplicate arrows, transition style/label, export scope', () => {
  const board = { cards: [{ id: 'a', code: 'C1' }, { id: 'b', code: 'C2' }],
    arrows: [
      { id: '1', from: 'a', to: 'b', label: ' x ' },
      { id: '2', from: 'a', to: 'b', label: 'x' },
      { id: '3', from: 'a', to: 'b', label: 'y', transitionId: 't' },
      { id: '4', from: 'a', to: 'b', label: 'z', transitionId: 't' }] };
  const norm = L.normalizeBoards({ activeId: 'bd',
    boards: [{ id: 'bd', cards: board.cards, arrows: board.arrows }] });
  assert.equal(norm.boards[0].arrows.length, 2);
  const b2 = { cards: board.cards, arrows: [] };
  assert.ok(L.boardAddArrow(b2, 'a', 'b', { label: ' x ' }));
  assert.equal(L.boardAddArrow(b2, 'a', 'b', { label: 'x' }), null);

  // Transition sync: manual style sticks, label capped, manual arrow
  // is not adopted/deleted.
  const st = L.normalizeState({ blocks: [
    B('h1', 'sceneHeading', 'INT. A - DAY'), B('a1', 'action', 'One.'),
    B('t1', 'transition', 'DISSOLVE TO: ' + 'X'.repeat(100)),
    B('h2', 'sceneHeading', 'INT. B - DAY'), B('a2', 'action', 'Two.')],
    settings: { autoSceneCards: true } });
  L.syncSceneCards(st);
  const bd = L.boardActive(st.boards);
  const tArrow = bd.arrows.find(a => a.transitionId === 't1');
  assert.ok(tArrow);
  assert.ok(tArrow.label.length <= 80);
  assert.equal(tArrow.style, 'dashed');
  tArrow.style = 'solid'; // manual change
  L.syncSceneCards(st);
  assert.equal(bd.arrows.find(a => a.transitionId === 't1').style, 'solid');

  // Export in scene scope never names frames outside the export.
  const expState = { title: 'T', blocks: [
      B('h1', 'sceneHeading', 'INT. A - DAY'),
      B('h2', 'sceneHeading', 'INT. B - DAY')],
    shots: [], boards: { activeId: 'bd', boards: [{ id: 'bd', name: 'B',
      cards: [{ id: 'a', code: 'C1', sceneId: 'h1', description: 'one' },
              { id: 'b', code: 'C2', sceneId: 'h2', description: 'two' }],
      arrows: [{ id: 'x', from: 'a', to: 'b', label: 'go' },
               { id: 'y', from: 'a', to: 'b', label: 'go' }] }] } };
  const data = L.storyboardExportData(expState,
    { scope: 'scenes', sceneIds: ['h1'] });
  assert.equal(data.frames.length, 1);
  assert.equal(data.frames[0].arrowTo, '');
});

test('collab: long anchor chain, duplicate insert stale fields, sub diff', () => {
  const ops = [];
  for (let i = 0; i < 5000; i++) ops.push({ type: 'insert',
    blockId: 'b' + i, afterId: i ? 'b' + (i - 1) : '', lamport: i + 1,
    site: 'a', block: { id: 'b' + i, kind: 'action', text: 'x' + i } });
  const out = L.applyCollabOps([], ops);
  assert.equal(out.length, 5000);
  assert.equal(out[4999].text, 'x4999');
  const dup = L.applyCollabOps(
    [B('x', 'action', 'old', { sub: 'general', dual: 'left', rev: 'Blue' })],
    [{ type: 'insert', blockId: 'x', afterId: '', lamport: 5, site: 'a',
       block: { id: 'x', kind: 'action', text: 'new' } }]);
  assert.deepEqual({ ...dup[0] }, { id: 'x', kind: 'action', text: 'new' });
  assert.deepEqual(L.diffBlocks(
    [B('1', 'section', 'hi', { sub: 'summary' })],
    [B('1', 'section', 'hi', { sub: 'synopsis' })]).map(d => d.type),
    ['modified']);
});

test('import: hostile FadeIn/HTML completes linearly', () => {
  const t0 = Date.now();
  assert.equal(L.fadeInToFDX('<paragraph>'.repeat(50000)), null);
  assert.equal(L.parseHTMLScript('<div>'.repeat(50000) + 'x').blocks.length, 0);
  assert.equal(L.parseHTMLScript('<!--'.repeat(50000)).blocks.length, 0);
  assert.ok(Date.now() - t0 < 5000);
  const html = L.parseHTMLScript(
    '<title>T</title><p class="action">Hello <b>world</b></p>');
  assert.equal(html.blocks[0].text, 'Hello world');
});

test('bundle: mime dedupe, invalid base64 kept, deep nesting iterative', () => {
  const img = 'data:image/png;base64,iVBORw0KGgo=';
  const st = { title: 'T', blocks: [B('1', 'action', 'x')], shots: [
    { id: 's1', image: img },
    { id: 's2', image: img.replace('png', 'jpeg') },
    { id: 's3', image: 'data:image/png;base64,A' }] };
  const bundle = L.createScenaristBundle(st);
  assert.equal(bundle.manifest.assets.length, 2);
  const back = L.parseScenaristBundle(bundle.bytes);
  assert.equal(back.state.shots[1].image, img.replace('png', 'jpeg'));
  assert.equal(back.state.shots[2].image, 'data:image/png;base64,A');

  const deep = { title: 'D', blocks: [B('1', 'action', 'x')] };
  let cur = deep;
  for (let i = 0; i < 20000; i++) { cur.a = {}; cur = cur.a; }
  cur.image = img;
  const back2 = L.parseScenaristBundle(L.createScenaristBundle(deep).bytes);
  let d = back2.state;
  for (let i = 0; i < 20000; i++) d = d.a;
  assert.equal(d.image, img);
});

test('sync warnings are derived, not stored; slugline locations folded', () => {
  const st = L.normalizeState({ blocks: [], budget: {
    currency: 'RON', rates: { RON: 1 }, items: [],
    warnings: ['stale derived warning'] } });
  assert.equal(st.budget.warnings, undefined);
  const locs = L.sluglineLocations([
    B('h1', 'sceneHeading', 'INT. ȘCOALĂ - ZI'),
    B('h2', 'sceneHeading', 'INT. SCOALA - NOAPTE'),
    B('h3', 'sceneHeading', 'EXT. CURTE - ZI')]);
  assert.equal(locs.length, 2);
});

test('compareVersions cap and numeric precision', () => {
  assert.ok(L.compareVersions('1.0.0-99999999999999999999',
    '1.0.0-99999999999999999998') > 0);
  assert.ok(L.compareVersions('1.0.0-1', '1.0.0-alpha') < 0);
  assert.equal(typeof L.compareVersions('1'.repeat(5000), '1.0.0'), 'number');
});

test('zip EOCD signature inside comment does not hijack the record', () => {
  const zip = L.zipStore([{ name: 'a.txt', data: 'hello' }]);
  const fake = new Uint8Array(22);
  const dv = new DataView(fake.buffer);
  dv.setUint32(0, 0x06054b50, true);
  const comment = new Uint8Array(fake.length + 4);
  comment.set(fake); comment.set([1, 2, 3, 4], fake.length);
  const out = new Uint8Array(zip.length + comment.length);
  out.set(zip); out.set(comment, zip.length);
  const odv = new DataView(out.buffer);
  odv.setUint16(zip.length - 2, comment.length, true); // EOCD comment len
  const { entries } = L.readZipEntries(out);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'a.txt');
});

test('analyzeCoverage/analyzeScript scale without per-scene rescans', () => {
  const blocks = [], shots = [], tags = [];
  for (let i = 0; i < 400; i++) {
    blocks.push(B('h' + i, 'sceneHeading', 'INT. LOC' + i + ' - DAY'));
    blocks.push(B('c' + i, 'character', 'ANA'));
    blocks.push(B('d' + i, 'dialogue', 'Line ' + i + ' here.'));
    shots.push({ id: 's' + i, sceneId: 'h' + i, desc: 'MASTER ANA', size: 'WS' });
    tags.push({ id: 't' + i, sceneId: 'h' + i, category: 'Props', label: 'key' });
  }
  const st = { blocks, shots, tags, sceneMeta: {} };
  const t0 = Date.now();
  assert.equal(L.analyzeCoverage(st).scenes.length, 400);
  L.analyzeScript(st);
  assert.ok(Date.now() - t0 < 5000);
});
