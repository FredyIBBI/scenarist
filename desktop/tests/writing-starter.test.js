'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../app/logic.js');
const renderer = fs.readFileSync(path.join(__dirname, '../app/renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '../app/styles.css'), 'utf8');
const mainJs = fs.readFileSync(path.join(__dirname, '../app/main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../app/package.json'), 'utf8'));

const KINDS = ['sceneHeading','action','character','parenthetical','dialogue',
  'transition','shot','centered','section','lyric'];

test('v1.8: version + shell + menu wiring', () => {
  assert.equal(pkg.version, '2.4.10');
  assert.ok(indexHtml.includes('v2.4.10'));
  assert.ok(indexHtml.includes('id="snippetPicker"'));
  assert.ok(indexHtml.includes('id="shotTools"'));
  assert.ok(mainJs.includes("send('writingStarter')"));
  assert.ok(mainJs.includes("send('exampleProject')"));
  assert.ok(mainJs.includes('CmdOrCtrl+Shift+Space'));
});

test('snippets: catalog >=45, required items, categories, EN+RO labels', () => {
  assert.ok(L.SNIPPETS.length >= 45, String(L.SNIPPETS.length));
  const ids = new Set(L.SNIPPETS.map(s => s.id));
  for (const id of ['close-up','ecu','pov','ots','insert','tracking','dolly-in',
    'dolly-out','crane','aerial','handheld','steadicam','whip-pan','rack-focus',
    'match-cut-shot','smash-cut-shot','jump-cut','cue-contd','cue-vo','cue-os',
    'pre-lap','beat','pause','whispering','cut-to','dissolve-to','fade-in',
    'fade-out','match-cut-to','time-cut','montage','series-of-shots','intercut',
    'flashback','flash-forward','dream','title-sequence','opening-image',
    'act-break','coverage-skeleton','dialogue-skeleton','ending'])
    assert.ok(ids.has(id), id);
  const byCat = {};
  for (const sn of L.SNIPPETS) {
    byCat[sn.cat] = (byCat[sn.cat] || 0) + 1;
    assert.ok(L.SNIPPET_CATEGORIES.includes(sn.cat), sn.id);
    assert.ok(sn.en && sn.ro, sn.id + ' labels');
    assert.ok(sn.blocks.length >= 1, sn.id);
    for (const [kind, text, ph] of sn.blocks) {
      assert.ok(KINDS.includes(kind), sn.id + ' kind ' + kind);
      if (ph) assert.ok(text.includes(ph), sn.id + ' placeholder in text');
    }
  }
  for (const cat of ['shots','dialogue','transitions','structures'])
    assert.ok(byCat[cat] >= 5, cat);
});

test('snippets: search EN/RO/diacritics + category filter', () => {
  const all = L.allSnippets({ customSnippets: [] });
  assert.ok(L.filterSnippets(all, 'close up', 'en', '').some(s => s.id === 'close-up'));
  assert.ok(L.filterSnippets(all, 'prim-plan', 'ro', '').length >= 1);
  assert.ok(L.filterSnippets(all, 'montaj', 'ro', '').some(s => s.id === 'montage'));
  const trans = L.filterSnippets(all, '', 'en', 'transitions');
  assert.ok(trans.length >= 6 && trans.every(s => s.cat === 'transitions'));
  assert.equal(L.filterSnippets(all, 'zzzzqq', 'en', '').length, 0);
});

test('snippets: insert planner kinds, placeholder selection, caret cases', () => {
  const cu = L.SNIPPETS.find(s => s.id === 'close-up');
  // empty block replaced, id kept
  let plan = L.planSnippetInsert([{ id: 'a', kind: 'action', text: '' }], 0, 0, 0, cu);
  assert.equal(plan.blocks[0].id, 'a');
  assert.equal(plan.blocks[0].kind, 'shot');
  const focus = plan.blocks[plan.focusIndex];
  assert.ok(focus.text.slice(plan.selStart, plan.selEnd).length > 0);
  assert.equal(focus.text.slice(plan.selStart, plan.selEnd),
    cu.blocks[0][2]);
  // caret at start of non-empty: snippet before
  plan = L.planSnippetInsert([{ id: 'a', kind: 'action', text: 'Hello' }], 0, 0, 0, cu);
  assert.equal(plan.blocks[plan.blocks.length - 1].text, 'Hello');
  // caret at end: snippet after
  plan = L.planSnippetInsert([{ id: 'a', kind: 'action', text: 'Hello' }], 0, 5, 5, cu);
  assert.equal(plan.blocks[0].text, 'Hello');
  // mid-text split keeps head and tail
  plan = L.planSnippetInsert([{ id: 'a', kind: 'action', text: 'Hello world' }], 0, 5, 5, cu);
  assert.equal(plan.blocks[0].text, 'Hello');
  assert.ok(plan.blocks[plan.blocks.length - 1].text.includes('world'));
  // montage inserts multiple correct kinds
  const montage = L.SNIPPETS.find(s => s.id === 'montage');
  plan = L.planSnippetInsert([{ id: 'a', kind: 'action', text: '' }], 0, 0, 0, montage);
  assert.ok(plan.inserted >= 3);
  assert.ok(plan.blocks.every(b => KINDS.includes(b.kind)));
});

test('snippets: one-undo model (snapshot restore) + cue extension in place', () => {
  const before = [{ id: 'a', kind: 'character', text: 'ANA' },
    { id: 'b', kind: 'dialogue', text: 'Salut.' }];
  const snapshot = JSON.stringify(before);
  const vo = L.SNIPPETS.find(s => s.id === 'cue-vo');
  const plan = L.planSnippetInsert(before, 0, 3, 3, vo);
  assert.equal(plan.blocks[0].text, 'ANA (V.O.)');
  assert.equal(plan.blocks.length, 2); // retargeted, not duplicated
  assert.equal(plan.blocks[0].text.slice(plan.selStart, plan.selEnd), '(V.O.)');
  // toggling same extension removes it
  const plan2 = L.planSnippetInsert(plan.blocks, 0, 3, 3, vo);
  assert.equal(plan2.blocks[0].text, 'ANA');
  // undo = restore snapshot exactly
  assert.deepEqual(JSON.parse(snapshot), before);
});

test('custom snippets: normalize, corrupt repair, XSS kept as data', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const out = L.normalizeCustomSnippets([
    { id: 'c1', cat: 'shots', en: evil, ro: evil, blocks: [['bogus', evil, evil]] },
    { id: 'c1', cat: 'nope', en: 'dup', blocks: [['action', 'x']] },
    { id: 'c2', blocks: [] },
    'garbage', null,
    { id: 'c3', cat: 'dialogue', en: 'Mine', blocks: [['character', 'ANA (V.O.)']] },
  ]);
  assert.equal(out.length, 3); // duplicate id repaired to a unique id
  assert.equal(new Set(out.map(x => x.id)).size, out.length);
  assert.equal(out[0].en, evil); // data preserved; renderer escapes
  assert.equal(out[0].blocks[0].kind, 'action'); // bogus kind repaired
  assert.deepEqual(L.normalizeWriter('corrupt'), { customSnippets: [], shotTemplates: [] });
  assert.deepEqual(L.normalizeWriter({ customSnippets: 'x', shotTemplates: 42 }),
    { customSnippets: [], shotTemplates: [] });
  // renderer escapes snippet labels/previews
  assert.ok(renderer.includes('esc(L.snippetLabel(sn, lang()))'));
  assert.ok(renderer.includes('esc(snippetPreview(sn))'));
});

test('smart helpers: cue extensions, slugline builder RO, transitions', () => {
  assert.equal(L.toggleCueExtension('ana', "(CONT'D)"), "ANA (CONT'D)");
  assert.equal(L.toggleCueExtension("ANA (CONT'D)", '(V.O.)'), 'ANA (V.O.)');
  assert.equal(L.toggleCueExtension('ANA (V.O.)', '(V.O.)'), 'ANA');
  assert.equal(L.toggleCueExtension('', '(O.S.)'), 'CHARACTER (O.S.)');
  assert.deepEqual(L.splitCueExtension('ANA (V.O.)'), { name: 'ANA', ext: '(V.O.)' });
  assert.equal(L.buildSlugline({ intExt: 'EXT', location: 'Școala - curte', time: 'NOAPTE' }),
    'EXT. ȘCOALA - CURTE - NIGHT');
  assert.equal(L.buildSlugline({ intExt: 'INT.', location: 'casă', sublocation: 'bucătărie', time: 'ZI' }),
    'INT. CASĂ - BUCĂTĂRIE - DAY');
  assert.equal(L.normalizeSluglineTime('dimineață'), 'MORNING');
  const blocks = [
    { id: '1', kind: 'sceneHeading', text: 'INT. SCHOOL - DAY' },
    { id: '2', kind: 'sceneHeading', text: 'EXT. SCHOOLYARD - DAWN' },
    { id: '3', kind: 'sceneHeading', text: 'INT. SCHOOL - NIGHT' },
  ];
  const locs = L.sluglineLocations(blocks);
  assert.ok(locs.includes('SCHOOL') && locs.includes('SCHOOLYARD'));
  assert.equal(locs.filter(x => x === 'SCHOOL').length, 1);
  assert.ok(L.transitionSuggestions('CU').includes('CUT TO:'));
  assert.ok(L.transitionSuggestions('').length >= 5);
});

test('shot templates: 6 presets, dialogue coverage composition', () => {
  assert.equal(L.SHOT_TEMPLATES.length, 6);
  assert.deepEqual(L.SHOT_TEMPLATES.map(t => t.id),
    ['dialogue-coverage','action','establishing','insert-set','interview','music-video']);
  const dc = L.shotTemplateById('dialogue-coverage', null);
  assert.equal(dc.shots.length, 6);
  const descs = dc.shots.map(s => s.desc).join(' | ');
  assert.match(descs, /Master/);
  assert.equal((descs.match(/OTS/g) || []).length, 2);
  assert.match(descs, /reaction/i);
  for (const t of L.SHOT_TEMPLATES) {
    assert.ok(t.en && t.ro, t.id);
    assert.ok(t.shots.length >= 5, t.id);
  }
});

test('shot templates: apply fills speakers/location/prop, links, board cards', () => {
  const state = L.exampleProjectState({});
  const sceneId = state.blocks.find(b => b.kind === 'sceneHeading').id;
  const beforeShots = state.shots.length;
  const board = state.boards.boards[0];
  const beforeCards = board.cards.length, beforeArrows = board.arrows.length;
  const tpl = L.shotTemplateById('dialogue-coverage', state.writer);
  const result = L.applyShotTemplate(state, tpl, sceneId,
    { speakers: ['ANA', 'MATEI'], location: 'SCHOOLYARD', prop: 'pocket watch', board });
  assert.equal(result.shots.length, 6);
  assert.equal(state.shots.length, beforeShots + 6);
  assert.ok(result.shots.some(s => s.desc.includes('ANA')));
  assert.ok(result.shots.some(s => s.desc.includes('MATEI')));
  assert.ok(!result.shots.some(s => /\{[A-Z]+\}/.test(s.desc)));
  // chained prev/next
  for (let i = 0; i + 1 < result.shots.length; i++) {
    assert.equal(result.shots[i].nextShotId, result.shots[i + 1].id);
    assert.equal(result.shots[i + 1].prevShotId, result.shots[i].id);
  }
  assert.equal(result.cards.length, 6);
  assert.equal(board.cards.length, beforeCards + 6);
  assert.equal(board.arrows.length, beforeArrows + 5);
  assert.ok(result.cards.every(c => /^C\d+$/.test(c.code) && c.shotId));
  // no board option -> no cards
  const r2 = L.applyShotTemplate(state, tpl, sceneId, { speakers: [] });
  assert.equal(r2.cards.length, 0);
  assert.equal(L.applyShotTemplate(state, null, sceneId, {}), null);
});

test('shot templates: save from selected + corrupt repair + persistence', () => {
  const state = L.exampleProjectState({});
  const tpl = L.templateFromShots('My <b>setup</b>', state.shots.slice(0, 3));
  assert.equal(tpl.shots.length, 3);
  assert.ok(tpl.shots.every(s => !s.sceneId && s.status === 'planned' && !s.prevShotId));
  const writer = L.normalizeWriter({ customSnippets: [], shotTemplates: [tpl, 'junk',
    { id: 'x', name: '', shots: [] }] });
  assert.equal(writer.shotTemplates.length, 1);
  const roundTrip = L.normalizeState({ ...state, writer });
  assert.equal(roundTrip.writer.shotTemplates[0].name, 'My <b>setup</b>');
  assert.ok(L.shotTemplateById(tpl.id, roundTrip.writer));
});

test('example project: integrity, coverage, doctor, reset independence', () => {
  const ex = L.exampleProjectState({});
  assert.equal(ex.title, 'The Last Reel');
  assert.equal(ex.exampleProject, true);
  const scenes = L.scenesOf(ex.blocks);
  assert.ok(scenes.length >= 6 && scenes.length <= 8, String(scenes.length));
  assert.equal(ex.beats.length, scenes.length);
  assert.ok(ex.beats.every((b, i) => i === ex.beats.length - 1 || b.links.length === 1));
  assert.ok(scenes.every(s => ex.sceneMeta[s.id] && ex.sceneMeta[s.id].synopsis));
  assert.ok(ex.shots.length >= 24);
  assert.ok(ex.tags.length >= 12);
  assert.equal(ex.schedule.days.length, 2);
  const placed = ex.schedule.days.flatMap(d => d.sceneIds);
  assert.deepEqual([...placed].sort(), scenes.map(s => s.id).sort());
  assert.ok(ex.budget.items.length >= 6);
  assert.ok(L.budgetTotals(ex.budget).total > 0);
  const board = ex.boards.boards[0];
  assert.equal(board.cards.length, 8);
  assert.deepEqual(board.cards.map(c => c.code),
    ['C1','C2','C3','C4','C5','C6','C7','C8']);
  assert.equal(board.arrows.length, 7);
  assert.ok(board.cards.every(c => c.description.includes('[reference placeholder]')));
  assert.ok(board.cards.every(c => c.shotId));
  const coverage = L.analyzeCoverage(ex);
  assert.ok(coverage.filmScore >= 80, String(coverage.filmScore));
  const doctor = L.analyzeDoctor ? L.analyzeDoctor(ex) : null;
  if (doctor) assert.ok(doctor.summary && doctor.summary.total >= 0);
  // editing a copy never destroys the template: fresh call is pristine
  ex.blocks[0].text = 'MUTATED'; ex.shots.length = 0; board.cards.length = 0;
  const fresh = L.exampleProjectState({});
  assert.notEqual(fresh.blocks[0].text, 'MUTATED');
  assert.ok(fresh.shots.length >= 24);
  assert.equal(fresh.boards.boards[0].cards.length, 8);
  // RO language preserved
  assert.equal(L.exampleProjectState({ language: 'ro' }).settings.language, 'ro');
});

test('advanced shots: normalize corrupt, update clamps, statuses', () => {
  const sh = L.normalizeShotFields({ id: 'x', status: 'bogus', takes: '3',
    circledTake: 99, estSetupMin: -5, estShootMin: 99999 });
  assert.equal(sh.status, 'planned');
  assert.equal(sh.takes, 3);
  assert.equal(sh.circledTake, 3);
  assert.equal(sh.estSetupMin, 0);
  assert.equal(sh.estShootMin, 1440);
  L.updateShotField(sh, 'status', 'approved');
  assert.equal(sh.status, 'approved');
  L.updateShotField(sh, 'takes', 2);
  assert.equal(sh.circledTake, 2);
  L.updateShotField(sh, 'prevShotId', 'x'); // self link cleared
  assert.equal(sh.prevShotId, '');
  L.updateShotField(sh, 'evilField', '<script>');
  assert.equal(sh.evilField, undefined);
});

test('advanced shots: totals by scene/day, omit excluded, filters, CSV', () => {
  const ex = L.exampleProjectState({});
  const totals = L.shotTotals(ex);
  assert.equal(totals.grand.shots, ex.shots.length);
  assert.equal(totals.grand.totalMin, totals.grand.setupMin + totals.grand.shootMin);
  const daySum = Object.values(totals.byDay).reduce((a, d) => a + d.totalMin, 0);
  assert.equal(daySum + totals.unassigned.totalMin, totals.grand.totalMin);
  // omit contributes no minutes
  const omit = ex.shots.find(s => s.status === 'omit');
  assert.ok(omit);
  const sceneBucket = totals.byScene[omit.sceneId];
  const manual = ex.shots.filter(s => s.sceneId === omit.sceneId && s.status !== 'omit')
    .reduce((a, s) => a + s.estSetupMin + s.estShootMin, 0);
  assert.equal(sceneBucket.totalMin, manual);
  const approved = L.filterShots(ex.shots, { status: 'approved', sceneId: 'all' });
  assert.ok(approved.length >= 1 && approved.every(s => s.status === 'approved'));
  assert.equal(L.filterShots(ex.shots, { status: 'all', sceneId: 'all' }).length,
    ex.shots.length);
  const csv = L.shotListCSV(ex);
  const header = csv.split('\n')[0];
  for (const col of ['Status','Takes','Circled take','Take notes','Continuity note',
    'Setup','Est setup (min)','Est shoot (min)','Prev shot','Next shot','Board'])
    assert.ok(header.includes(col), col);
  assert.ok(csv.includes('C1'));
});

test('advanced shots: CSV formula injection + XSS text neutralised/quoted', () => {
  const state = L.normalizeState({ blocks: [
    { id: 's1', kind: 'sceneHeading', text: 'INT. X - DAY' }],
    shots: [{ id: 'sh1', sceneId: 's1', desc: '=HYPERLINK("evil")',
      size: 'CU', movement: 'Static', lens: '', notes: '<script>alert(1)</script>',
      status: 'shot', takes: 2, circledTake: 1, takeNotes: '+cmd',
      continuityNote: '@sum', setup: 'A', estSetupMin: 5, estShootMin: 10 }] });
  const csv = L.shotListCSV(state);
  assert.ok(!csv.includes('"=HYPERLINK'), 'formula neutralised');
  assert.ok(csv.includes('<script>alert(1)</script>')); // quoted data, inert in CSV
  // renderer escapes shot fields
  assert.ok(renderer.includes('esc(sh.desc)'));
  assert.ok(renderer.includes('esc(sh[field]'));
});

test('persistence repair: writer/example/shots round-trip + corrupt', () => {
  const ex = L.exampleProjectState({});
  const rt = L.normalizeState(JSON.parse(JSON.stringify(ex)));
  assert.equal(rt.exampleProject, true);
  assert.equal(rt.shots.length, ex.shots.length);
  assert.ok(rt.shots.every(s => L.SHOT_STATUSES.includes(s.status)));
  const corrupt = L.normalizeState({ writer: 'junk', exampleProject: 'yes',
    shots: [{ id: 'a', status: 42, takes: 'x' }, 'junk', null] });
  assert.deepEqual(corrupt.writer, { customSnippets: [], shotTemplates: [] });
  assert.equal(corrupt.exampleProject, false);
  assert.equal(corrupt.shots.length, 1);
  assert.equal(corrupt.shots[0].status, 'planned');
});

test('board geometry: endpoint == handle centre at S/M/L, zooms 50/100/150%', () => {
  for (const size of ['S','M','L']) {
    const dims = L.boardCardDims(size);
    const from = { x: 40, y: 40 }, to = { x: 40 + dims.w + 64, y: 90 };
    const geom = L.boardArrowGeom(from, to, dims);
    const handle = L.boardHandleCenter(from, dims);
    assert.equal(geom.x1, handle.x, size + ' x1');
    assert.equal(geom.y1, handle.y, size + ' y1');
    assert.equal(geom.x2, to.x, size + ' tip at target edge');
    assert.equal(geom.y2, to.y + dims.h / 2);
    for (const zoom of [0.5, 1, 1.5]) {
      // screen-space error after transform must stay within 1px
      assert.ok(Math.abs(geom.x1 * zoom - handle.x * zoom) <= 1);
      assert.ok(Math.abs(geom.y1 * zoom - handle.y * zoom) <= 1);
    }
    const pathD = L.boardArrowPath(from, to, dims);
    assert.ok(pathD.startsWith('M ' + geom.x1 + ' ' + geom.y1), pathD);
    assert.ok(pathD.endsWith(geom.x2 + ' ' + geom.y2), pathD);
  }
  // S is the compact default
  assert.deepEqual(L.boardCardDims('S'), { w: 180, h: 156, img: 54 });
  assert.equal(L.normalizeBoards(null).boards[0].cardSize, 'S');
  assert.equal(L.normalizeBoards({ boards: [{ cardSize: 'XL', cards: [], arrows: [] }] })
    .boards[0].cardSize, 'S');
  // elegant defaults: muted first color, thin stroke, small marker, exact tip
  assert.equal(L.ARROW_COLORS[0], '#9c9ca6');
  const board = L.normalizeBoards(null).boards[0];
  const a = L.boardAddCard(board, { x: 40, y: 40 });
  const b = L.boardAddCard(board, { x: 284, y: 40 });
  L.boardAddArrow(board, a.id, b.id, { label: 'Cut' });
  const svg = L.boardSVG(board, {});
  assert.ok(svg.includes('stroke-width="1.75"'));
  assert.ok(svg.includes('refX="7"'));
  assert.ok(!svg.includes('stroke-width="2.5"'));
});

test('board minimalist CSS: hover-only handles, ghost fields, small minimap', () => {
  assert.ok(styles.includes('.boardHandle{right:-10px;top:50%;transform:translateY(-50%)'));
  assert.ok(styles.includes('.boardCard:hover .boardHandle'));
  assert.ok(styles.includes('#boardCanvas.boardDragging .boardHandle'));
  assert.ok(styles.includes('.boardMeta{opacity:0'));
  assert.ok(styles.includes('#boardMinimap{width:104px;height:68px;opacity:.32'));
  assert.ok(styles.includes('.boardCardsS .boardCard{width:180px;height:156px'));
  assert.ok(styles.includes('.boardArrow{stroke-width:1.75;opacity:.55'));
  assert.ok(renderer.includes('data-board-size'));
  assert.ok(renderer.includes('scenarist-board-card-size'));
  assert.ok(renderer.includes('scenarist-board-hint-off'));
  // description clamps to 2 lines with ellipsis, no scrollbar chrome;
  // textarea only appears in edit mode
  assert.ok(styles.includes('-webkit-line-clamp:2'));
  assert.ok(styles.includes('.boardDesc{overflow:hidden;scrollbar-width:none}'));
  assert.ok(renderer.includes('boardDescText'));
  const ex2 = L.exampleProjectState({});
  const card0 = ex2.boards.boards[0].cards[0];
  const shot0 = ex2.shots.find(s => s.id === card0.shotId);
  L.boardSyncShotToCard(shot0, card0);
  assert.ok(card0.description.endsWith('[reference placeholder]'));
});

test('renderer wiring: picker, slash, commands, example, shot tools, schedule', () => {
  for (const needle of ['openSnippetPicker', 'insertSnippet', 'planSnippetInsert',
    'pushUndo(true); // exactly one undo step',
    "e.code === 'Space'", "e.key === '/'", 'openSluglineBuilder',
    'toggleCueExt', 'data-cue-ext', 'transitionSuggestions',
    'sluglineLocations', 'openExampleProject', 'resetExampleProject',
    'exampleLibraryCard', 'data-newtpl', 'renderShotTools', 'applyShotTemplateUI',
    'saveShotTemplateUI', 'shotDetails', 'data-shot-field',
    'shotTotals', 'shotSceneMinutes', 'shotDayMinutes',
    'writingStarter:', 'exampleProject:', 'ensureWriter',
    'scenarist-writer'])
    assert.ok(renderer.includes(needle), needle);
  const ids = L.COMMAND_DEFS.map(d => d.id);
  for (const id of ['writingStarter','sluglineBuilder','shotTemplates',
    'exampleProject','resetExampleProject'])
    assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, 'command ids unique');
});
