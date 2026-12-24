const test = require('node:test'); const assert = require('node:assert');
const L = require('../app/logic.js');
test('keymap table matches spec', () => {
  assert.equal(L.ON_ENTER.sceneHeading,'action'); assert.equal(L.ON_ENTER.character,'dialogue');
  assert.equal(L.ON_ENTER.dialogue,'action'); assert.equal(L.ON_ENTER.transition,'sceneHeading');
  assert.equal(L.ON_TAB.action,'character'); assert.equal(L.ON_TAB.character,'parenthetical');
  assert.equal(L.ON_SHIFT_TAB.action,'sceneHeading'); assert.equal(L.ON_SHIFT_TAB.sceneHeading,'shot');
  assert.equal(L.SHORTCUTS['1'],'sceneHeading'); assert.equal(L.SHORTCUTS['7'],'shot');
});
test('slugline detect', () => { assert.ok(L.isSlugline('INT. LICEU - ZI')); assert.ok(L.isSlugline('ext. curte - noapte')); assert.ok(!L.isSlugline('Interiorul era gol.')); });
const SAMPLE = 'Title: Bacău, 2026\nAuthor: Fredy\n\nINT. LICEU - CORIDOR - ZI\n\nANDREI ține un ceas de buzunar.\n\nANDREI\n(șoptind)\nNu trebuia să fii aici, Ștefan.\n\nEXT. CURTE - NOAPTE\n\n> THE END <\n';
test('fountain parse + round-trip with diacritics', () => {
  const s = L.parseFountain(SAMPLE);
  assert.equal(s.title,'Bacău, 2026');
  assert.deepEqual(s.blocks.map(b=>b.kind),['sceneHeading','action','character','parenthetical','dialogue','sceneHeading','centered']);
  const out = L.toFountain(s); assert.match(out,/Ștefan/); assert.match(out,/INT\. LICEU/);
  const s2 = L.parseFountain(out); assert.deepEqual(s2.blocks.map(b=>b.kind), s.blocks.map(b=>b.kind));
});
test('scenes, eighths, pages', () => {
  const s = L.parseFountain(SAMPLE); const sc = L.scenesOf(s.blocks);
  assert.equal(sc.length,2); assert.ok(sc[0].eighths>=1); assert.equal(L.formatEighths(10),'1 2/8');
  assert.deepEqual(sc[0].characters,['ANDREI']); assert.ok(L.totalPages(s.blocks)>=1);
});
test('fdx export escapes + diacritics', () => {
  const s = L.parseFountain(SAMPLE); s.blocks.push(L.block('action','A < B & "citat" Ștefan'));
  const fdx = L.toFDX(s); assert.match(fdx,/Scene Heading/); assert.match(fdx,/&lt; B &amp;/); assert.match(fdx,/Ștefan/);
});
test('csv quoting', () => { assert.match(L.csv([['a','b"c']]), /"b""c"/); });

test('normalizeState repairs corrupt/imported state, never throws', () => {
  assert.ok(L.normalizeState(null).blocks.length >= 1);
  assert.ok(L.normalizeState('garbage').blocks.length >= 1);
  const s = L.normalizeState({ title: 42, blocks: [{ kind: 'bogus', text: 7, id: 'x' }, { kind: 'action', text: 'hi', id: 'x' }, null, 'no'],
    shots: 'nope', tags: [{ category: 'Recuzită', label: 'ceas' }], sceneMeta: { a: { status: 'Blocat' } } });
  assert.equal(s.blocks.length, 2); assert.equal(s.blocks[0].kind, 'action'); assert.equal(s.blocks[0].text, '7');
  assert.notEqual(s.blocks[0].id, s.blocks[1].id); // duplicate ids repaired
  assert.deepEqual(s.shots, []); assert.equal(s.tags[0].category, 'Props'); // RO category migrated
  assert.equal(s.sceneMeta.a.status, 'Locked');
  assert.equal(s.revision.color, 'White'); assert.deepEqual(s.snapshots, []);
});
test('dual dialogue round-trips through Fountain ^', () => {
  const s = L.parseFountain('INT. ROOM - DAY\n\nMARIA\nHello.\n\nION ^\nHi back.\n');
  assert.deepEqual(s.blocks.map(b => b.dual || '-'), ['-','left','left','right','right']);
  const out = L.toFountain(s); assert.match(out, /ION \^/);
  const s2 = L.parseFountain(out);
  assert.deepEqual(s2.blocks.map(b => b.dual || '-'), s.blocks.map(b => b.dual || '-'));
});
test('sections, forced elements, notes, boneyard', () => {
  const s = L.parseFountain('# ACT I\n\n.FORCED SLUG\n\nAction [[secret note]] here.\n\n/* boneyard\nstuff */\n\n@weird name\nLine.\n');
  // Boneyard is preserved as a non-printing block, never dropped.
  assert.deepEqual(s.blocks.map(b => b.kind), ['section','sceneHeading','action','action','character','dialogue']);
  assert.equal(s.blocks[3].sub, 'boneyard');
  assert.match(L.toFountain(s), /^# ACT I/m);
  assert.equal(L.stripNotes('Action [[secret]] here.'), 'Action here.');
});
test('wrapped dialogue merges; uppercase action ending in period is not a character', () => {
  const s = L.parseFountain('INT. ROOM - DAY\n\nMARIA\nHello there\nwrapped line.\n\nTHE DOOR SLAMS SHUT.\nMore action follows here.\n');
  assert.equal(s.blocks[2].text, 'Hello there wrapped line.');
  assert.equal(s.blocks[3].kind, 'action');
});
test('shotLabel beyond Z, filename sanitize, csv formula guard', () => {
  assert.equal(L.shotLabel(1, 0), '1A'); assert.equal(L.shotLabel(1, 25), '1Z');
  assert.equal(L.shotLabel(1, 26), '1AA'); assert.equal(L.shotLabel(12, 27), '12AB');
  assert.equal(L.sanitizeFilename('a/b:c?d*e'), 'abcde');
  assert.equal(L.sanitizeFilename('///', 'screenplay'), 'screenplay');
  assert.match(L.csv([['=2+2', '@cmd', 'normal']]), /"'=2\+2","'@cmd","normal"/);
});
test('character + location reports', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nOne two three.\n\nEXT. KITCHEN - NIGHT\n\nMARIA\nFour.\n\nION\nFive six.\n');
  const cr = L.characterReport(s.blocks);
  assert.equal(cr[0].name, 'MARIA'); assert.equal(cr[0].words, 4); assert.deepEqual(cr[0].scenes, [1, 2]);
  const lr = L.locationReport(s.blocks);
  assert.equal(lr.length, 1); assert.equal(lr[0].location, 'KITCHEN');
  assert.deepEqual(lr[0].scenes, [1, 2]); assert.ok(lr[0].dayNight.includes('DAY'));
});
test('fdx strips invalid XML control chars, centered alignment, body Content first (FD order)', () => {
  const s = L.parseFountain('Title: T\n\nINT. ROOM - DAY\n\n> THE END <\n');
  s.blocks.push(L.block('action', 'bad\u0007char'));
  const fdx = L.toFDX(s);
  assert.ok(!fdx.includes('\u0007')); assert.match(fdx, /Alignment="Center"/);
  assert.ok(fdx.indexOf('<Content>') < fdx.indexOf('<TitlePage>')); // genuine FD order
});
test('empty script: one page floor, eighths floor, revision colors', () => {
  assert.equal(L.totalPages([]), 1); // QA: consistent with paginate([]) assert.equal(L.wordCount([]), 0);
  assert.deepEqual(L.REVISION_COLORS, ['White','Blue','Pink','Yellow','Green','Goldenrod','Buff','Salmon','Cherry','Tan',
    '2nd White','2nd Blue','2nd Pink','2nd Yellow','2nd Green','2nd Goldenrod','2nd Buff','2nd Salmon','2nd Cherry','2nd Tan']);
});
test('printHTML: title page, notes excluded, scene numbers + revision marks when on', () => {
  const s = L.parseFountain('Title: My Film\nAuthor: Fredy\n\nINT. ROOM - DAY\n\nAction [[hidden note]] here.\n\nMARIA\nHello.\n');
  s.revision = { enabled: true, color: 'Blue' }; s.blocks[1].rev = 'Blue';
  const on = L.printHTML(s, { sceneNumbers: true, date: 'today' });
  assert.match(on, /MY FILM/); assert.match(on, /written by/);
  assert.ok(!on.includes('hidden note'));
  assert.match(on, /sceneNumL/); assert.match(on, /revMark/); assert.match(on, /Blue revision/);
  const off = L.printHTML(s, { sceneNumbers: false });
  assert.ok(!off.includes('class="sceneNumL"'));
  const noTitle = L.printHTML(s, { titlePage: false });
  assert.ok(!noTitle.includes('written by'));
});
test('parseFDX imports Final Draft XML, rejects garbage', () => {
  const s = L.parseFountain('Title: T\n\nINT. ROOM - DAY\n\nMARIA\nHello & <bye>.\n');
  const f = L.parseFDX(L.toFDX(s));
  assert.equal(f.title, 'T');
  assert.deepEqual(f.blocks.map(b => b.kind), ['sceneHeading','character','dialogue']);
  assert.match(f.blocks[2].text, /Hello & <bye>/);
  assert.throws(() => L.parseFDX('<xml/>'), /No screenplay/);
});

/* ================= P2 tests ================= */
const filler = lines => L.block('action', Array.from({length: lines}, (_, i) => 'Line ' + i + ' ' + 'x'.repeat(50)).join(' '));
test('paginate: discrete pages, capacity, pageOfBlock, A4 longer', () => {
  const blocks = [];
  for (let s = 0; s < 10; s++) { blocks.push(L.block('sceneHeading', 'INT. ROOM ' + s + ' - DAY'));
    blocks.push(filler(20)); blocks.push(L.block('character', 'MARIA'));
    blocks.push(L.block('dialogue', 'Hello there. General Kenobi.')); }
  const p = L.paginate(blocks, {});
  assert.ok(p.pageCount > 3); assert.equal(p.capacity, 54);
  p.pages.forEach(items => assert.ok(items.reduce((a, i) => a + i.lines + (i.kind === 'character' || i.kind === 'parenthetical' || i.kind === 'contdCue' ? 0 : 1), 0) <= 55));
  assert.equal(p.pageOfBlock[blocks[0].id], 1);
  const a4 = L.paginate(blocks, { pageSize: 'A4' });
  assert.equal(a4.capacity, 58); assert.ok(a4.pageCount <= p.pageCount);
  assert.equal(L.paginate([], {}).pageCount, 1);
});
test('paginate: slugline orphan control (never alone at page bottom)', () => {
  // fill page 1 to 52 used lines, slugline needs 1+1+2 -> must move to page 2
  const blocks = [filler(51), L.block('sceneHeading', 'INT. LATE - NIGHT'), filler(5)];
  const p = L.paginate(blocks, {});
  assert.equal(p.pageOfBlock[blocks[1].id], 2);
  assert.ok(!p.pages[0].some(i => i.blockId === blocks[1].id));
});
test('paginate: character cue never stranded without dialogue', () => {
  const blocks = [filler(52), L.block('character', 'MARIA'), L.block('dialogue', 'Hello.')];
  const p = L.paginate(blocks, {});
  assert.equal(p.pageOfBlock[blocks[1].id], p.pageOfBlock[blocks[2].id]);
  assert.equal(p.pageOfBlock[blocks[1].id], 2);
});
test('paginate: long dialogue splits at sentence with (MORE) + NAME (CONT\'D)', () => {
  const speech = Array.from({length: 140}, (_, i) => 'Sentence ' + i + ' ends here.').join(' ');
  const blocks = [L.block('sceneHeading', 'INT. ROOM - DAY'), L.block('character', 'MARIA'),
    L.block('dialogue', speech)];
  const p = L.paginate(blocks, {});
  assert.ok(p.pageCount >= 2);
  const flat = p.pages.flat();
  const more = flat.find(i => i.more); assert.ok(more, 'has (MORE) segment');
  assert.ok(/[.!?…]$/.test(more.text.trim()), 'split at sentence boundary: ' + more.text.slice(-30));
  const cue = flat.find(i => i.kind === 'contdCue');
  assert.equal(cue.text, "MARIA (CONT'D)");
  // cue is first item of its page, MORE segment is last of previous
  const cuePage = p.pages.findIndex(pg => pg.includes(cue));
  assert.equal(p.pages[cuePage][0], cue);
  assert.equal(p.pages[cuePage - 1][p.pages[cuePage - 1].length - 1], more);
  // no dialogue text lost across segments
  const joined = flat.filter(i => i.blockId === blocks[2].id).map(i => i.text).join(' ');
  assert.equal(joined.replace(/\s+/g, ' '), speech.replace(/\s+/g, ' '));
});
test('paginate: 120-page synthetic script is fast', () => {
  const blocks = [];
  for (let s = 0; s < 360; s++) { blocks.push(L.block('sceneHeading', 'INT. ROOM ' + s + ' - DAY'));
    blocks.push(filler(12)); blocks.push(L.block('character', 'MARIA'));
    blocks.push(L.block('dialogue', 'A line of dialogue here. And another sentence follows.')); }
  const t0 = Date.now(); const p = L.paginate(blocks, {}); const ms = Date.now() - t0;
  assert.ok(p.pageCount >= 100, 'pages=' + p.pageCount);
  assert.ok(ms < 1000, 'paginate took ' + ms + 'ms');
});
test('auto (CONT\'D): inserts, no duplicate, respects opt-out, removes when stale, toggle off', () => {
  const mk = () => [L.block('sceneHeading', 'INT. ROOM - DAY'), L.block('character', 'MARIA'),
    L.block('dialogue', 'Hello.'), L.block('action', 'She turns.'), L.block('character', 'MARIA'),
    L.block('dialogue', 'Again.')];
  let b = mk(); let changed = L.applyAutoContd(b, true);
  assert.equal(b[4].text, "MARIA (CONT'D)"); assert.deepEqual(changed, [b[4].id]);
  assert.deepEqual(L.applyAutoContd(b, true), []); // no duplicate
  b[4].contdOptOut = true; delete b[4].autoContd; b[4].text = 'MARIA';
  assert.deepEqual(L.applyAutoContd(b, true), []); assert.equal(b[4].text, 'MARIA');
  // different speaker between -> no contd; scene change -> no contd; long action -> no contd
  b = mk(); b.splice(4, 0, L.block('character', 'ION'), L.block('dialogue', 'Hi.'));
  L.applyAutoContd(b, true); assert.equal(b[6].text, 'MARIA');
  b = mk(); b[3] = L.block('sceneHeading', 'EXT. STREET - DAY');
  L.applyAutoContd(b, true); assert.equal(b[4].text, 'MARIA');
  b = mk(); b[3] = filler(10);
  L.applyAutoContd(b, true); assert.equal(b[4].text, 'MARIA');
  // toggle off removes auto-added only
  b = mk(); L.applyAutoContd(b, true); L.applyAutoContd(b, false);
  assert.equal(b[4].text, 'MARIA');
  b = mk(); b[4].text = "MARIA (CONT'D)"; // manual, not auto
  L.applyAutoContd(b, false); assert.equal(b[4].text, "MARIA (CONT'D)");
});
test('find/replace: regex, case sensitivity, capture groups, invalid regex', () => {
  const blocks = [L.block('action', 'Maria met MARIA and maria2.'), L.block('dialogue', 'Call Maria.')];
  assert.equal(L.findMatches(blocks, 'maria', {}).length, 4);
  assert.equal(L.findMatches(blocks, 'Maria', { caseSensitive: true }).length, 2);
  assert.equal(L.findMatches(blocks, 'maria\\d', { regex: true }).length, 1);
  const r = L.replaceInBlocks(blocks, '(Maria) met', '$1 saw', { regex: true, caseSensitive: true });
  assert.equal(r.count, 1); assert.match(r.blocks[0].text, /Maria saw MARIA/);
  const lit = L.replaceInBlocks(blocks, 'Maria', '$5', { caseSensitive: true });
  assert.match(lit.blocks[1].text, /Call \$5\./); // literal $ in non-regex mode
  assert.throws(() => L.findMatches(blocks, '(', { regex: true }), /Invalid regular expression/);
  assert.equal(blocks[0].text, 'Maria met MARIA and maria2.'); // originals untouched
});
test('diff: same/added/removed/modified with word-level marks', () => {
  const a = [L.block('sceneHeading', 'INT. ROOM - DAY'), L.block('action', 'Maria opens the door.'),
    L.block('dialogue', 'Hello.')];
  const b = [L.block('sceneHeading', 'INT. ROOM - DAY'), L.block('action', 'Maria closes the door.'),
    L.block('dialogue', 'Hello.'), L.block('action', 'New beat.')];
  const d = L.diffBlocks(a, b);
  assert.deepEqual(d.map(x => x.type), ['same', 'modified', 'same', 'added']);
  const wd = d[1].wordDiff;
  assert.ok(wd.some(w => w.type === 'removed' && /opens/.test(w.text)));
  assert.ok(wd.some(w => w.type === 'added' && /closes/.test(w.text)));
  const d2 = L.diffBlocks(b, a);
  assert.ok(d2.some(x => x.type === 'removed'));
  assert.deepEqual(L.diffBlocks(a, a).map(x => x.type), ['same', 'same', 'same']);
});
test('bible extraction preserves edits; dialogue extraction; presence grid', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nOne.\n\nEXT. STREET - NIGHT\n\nION\nTwo.\n\nMARIA\nThree.\n');
  let bible = L.extractBible(s.blocks, null);
  assert.deepEqual(Object.keys(bible.characters).sort(), ['ION', 'MARIA']);
  assert.deepEqual(Object.keys(bible.locations).sort(), ['KITCHEN', 'STREET']);
  bible.characters.MARIA.age = '17'; bible.locations.KITCHEN.technical = 'No dolly.';
  bible = L.extractBible(s.blocks, bible); // re-extract keeps edits
  assert.equal(bible.characters.MARIA.age, '17');
  assert.equal(bible.locations.KITCHEN.technical, 'No dolly.');
  const dlg = L.characterDialogue(s.blocks, 'MARIA');
  assert.deepEqual(dlg.map(d => d.text), ['One.', 'Three.']);
  assert.match(dlg[1].scene, /STREET/);
  const g = L.presenceGrid(s.blocks);
  assert.deepEqual(g.characters, ['MARIA', 'ION']); // MARIA in 2 scenes first
  assert.deepEqual(g.matrix, [[true, true], [false, true]]);
  assert.equal(g.scenes.length, 2);
});
test('fdx: dual dialogue + notes + revisions round-trip', () => {
  const s = L.parseFountain('Title: T\n\nINT. ROOM - DAY\n\nMARIA\nHello [[fix this]] there.\n\nION ^\nHi back.\n');
  s.revision = { enabled: true, color: 'Blue' }; s.blocks[1].rev = 'Blue';
  const fdx = L.toFDX(s);
  assert.match(fdx, /<Paragraph><DualDialogue>/); // FD untyped wrapper
  assert.ok(!/Type="Dual Dialogue"/.test(fdx));
  assert.match(fdx, /<ScriptNote/); assert.match(fdx, /fix this/);
  assert.match(fdx, /<Revisions ActiveSet="1" Location="7\.75"/);
  assert.match(fdx, /RevisionID="1"/);
  assert.ok(!/<Text[^>]*>[^<]*\[\[/.test(fdx), 'notes not inside Text runs');
  const back = L.parseFDX(fdx);
  assert.deepEqual(back.blocks.map(b => b.kind), s.blocks.map(b => b.kind));
  assert.deepEqual(back.blocks.map(b => b.dual || '-'), s.blocks.map(b => b.dual || '-'));
  assert.match(back.blocks[2].text, /\[\[fix this\]\]/);
  assert.equal(back.revision.color, 'Blue');
  assert.equal(back.blocks[1].rev, 'Blue');
});
test('normalize: P2 settings/bible/scratchpad/dictionary survive + repair', () => {
  const s = L.normalizeState({ blocks: [{ kind: 'action', text: 'hi' }],
    settings: { pageSize: 'A4', autoContd: false, watermarkOn: true, watermarkText: 'DRAFT',
      headerText: 'v2', pageNumStyle: 'none', typewriter: true },
    bible: { characters: { MARIA: { age: '17', bogus: 1 } }, locations: { KITCHEN: { technical: 'x' } } },
    scratchpad: [{ kind: 'dialogue', text: 'cut line' }, { kind: 'bogus', text: 5 }],
    dictionary: ['Bacau', 'bacau', ' Stefan '] });
  assert.equal(s.settings.pageSize, 'A4'); assert.equal(s.settings.autoContd, false);
  assert.equal(s.settings.watermarkText, 'DRAFT'); assert.equal(s.settings.pageNumStyle, 'none');
  assert.equal(s.bible.characters.MARIA.age, '17'); assert.equal(s.bible.characters.MARIA.bio, '');
  assert.equal(s.bible.locations.KITCHEN.technical, 'x');
  assert.equal(s.scratchpad.length, 2); assert.equal(s.scratchpad[1].kind, 'action');
  assert.deepEqual(s.dictionary, ['bacau', 'stefan']);
  const d = L.normalizeState({ blocks: [] });
  assert.equal(d.settings.pageSize, 'Letter'); assert.equal(d.settings.autoContd, true);
  assert.deepEqual(L.addDictionaryWord(['b'], ' A '), ['a', 'b']);
  assert.deepEqual(L.addDictionaryWord(['a'], 'a'), ['a']);
});
test('printHTML: watermark + custom header', () => {
  const s = L.parseFountain('Title: T\n\nINT. ROOM - DAY\n\nAction.\n');
  const html = L.printHTML(s, { watermark: 'CONFIDENTIAL - MARIA', headerText: 'DRAFT 2' });
  assert.match(html, /class="watermark">CONFIDENTIAL - MARIA/);
  assert.match(html, /printHeaderLeft">DRAFT 2/);
  assert.ok(!L.printHTML(s, {}).includes('watermark'));
});

/* ================= P3 tests ================= */
test('normalize: P3 state fields survive + corrupt values repaired', () => {
  const s = L.normalizeState({ blocks: [{ kind: 'action', text: 'hi', id: 'b1' }],
    sceneMeta: { b1: { synopsis: 'x', threads: ['t1', 't1', 7, ''], omitted: 1 } },
    shots: [{ sceneId: 'b1', image: 'data:image/png;base64,AAA' },
            { sceneId: 'b1', image: 'http://evil/x.png' },
            { sceneId: 'b1', image: 'data:image/png;base64,' + 'A'.repeat(3000001) }],
    settings: { authorName: 'Fredy', trackChanges: true, includeCommentsPdf: 1, coloredRevisionPages: true },
    bible: { characters: { MARIA: { gender: 'female', pronouns: 'she/her' } } },
    threads: [{ id: 't1', name: 'Love', color: '#f00' }, { name: 5 }, 'junk'],
    beats: [{ id: 'bt1', title: 'Inciting', x: 10, y: 'no', links: ['bt2', 'bt2'] }],
    schedule: { days: [{ id: 'd1', label: 'Day 1', sceneIds: ['s1', 's2'] },
                       { id: 'd2', label: 'Day 2', sceneIds: ['s2', 's3'] }] },
    comments: [{ id: 'c1', blockId: 'b1', author: 'F', text: 'hi', resolved: 1,
                 replies: [{ author: 'G', text: 'yo' }, 'junk'] }],
    changes: [{ id: 'ch1', blockId: 'b1', type: 'modify', kind: 'action', oldText: 'a', newText: 'b' },
              { id: 'ch2', type: 'bogus' }],
    bechdel: { s1: { twoWomen: true, talk: 'yes', notAboutMan: false } },
    lock: { pages: { locked: true, total: 3, blockPage: { b1: 2, bad: 0, worse: 'x' }, anchors: ['b1'] },
            scenes: { locked: true, total: 2, numbers: { s1: 1, s2: -1 } } },
    dismissedTags: ['k1', 'k1', ''] });
  assert.deepEqual(s.sceneMeta.b1.threads, ['t1', '7']); assert.equal(s.sceneMeta.b1.omitted, true);
  assert.match(s.shots[0].image, /^data:image\//); assert.equal(s.shots[1].image, '');
  assert.equal(s.shots[2].image, ''); // oversized image dropped
  assert.equal(s.settings.authorName, 'Fredy'); assert.equal(s.settings.trackChanges, true);
  assert.equal(s.settings.includeCommentsPdf, true); assert.equal(s.settings.coloredRevisionPages, true);
  assert.equal(s.bible.characters.MARIA.gender, 'female');
  assert.equal(s.bible.characters.MARIA.pronouns, 'she/her');
  assert.equal(s.threads.length, 2); assert.equal(s.threads[0].name, 'Love');
  assert.equal(s.beats[0].x, 10); assert.equal(s.beats[0].y, 0);
  assert.deepEqual(s.beats[0].links, ['bt2']);
  assert.deepEqual(s.schedule.days[0].sceneIds, ['s1', 's2']);
  assert.deepEqual(s.schedule.days[1].sceneIds, ['s3']); // deduped across days, first wins
  assert.equal(s.comments[0].resolved, true); assert.equal(s.comments[0].replies.length, 1);
  assert.equal(s.changes.length, 1); assert.equal(s.changes[0].type, 'modify');
  assert.deepEqual(s.bechdel.s1, { twoWomen: true, talk: null, notAboutMan: false });
  assert.equal(s.lock.pages.locked, true); assert.deepEqual(s.lock.pages.blockPage, { b1: 2 });
  assert.deepEqual(s.lock.scenes.numbers, { s1: 1 });
  assert.deepEqual(s.dismissedTags, ['k1']);
  const d = L.normalizeState(null);
  assert.deepEqual(d.threads, []); assert.deepEqual(d.beats, []); assert.deepEqual(d.schedule, { days: [] });
  assert.deepEqual(d.comments, []); assert.deepEqual(d.changes, []); assert.deepEqual(d.bechdel, {});
  assert.equal(d.lock.pages.locked, false); assert.equal(d.lock.scenes.locked, false);
  assert.equal(d.settings.authorName, ''); assert.equal(d.settings.trackChanges, false);
});
const fillerBlock = n => L.block('action',
  Array.from({ length: n }, (_, i) => 'Line ' + i + ' ' + 'x'.repeat(50)).join(' '));
const threePageBlocks = () => [L.block('sceneHeading', 'INT. A - DAY'), fillerBlock(50),
  L.block('sceneHeading', 'INT. B - DAY'), fillerBlock(50),
  L.block('sceneHeading', 'INT. C - DAY'), fillerBlock(50)];
test('page locking: lock, A-pages on insert, OMITTED on delete, front insert', () => {
  const blocks = threePageBlocks();
  const lock = L.lockPages(blocks, {});
  assert.equal(lock.locked, true); assert.equal(lock.total, 3);
  assert.equal(lock.anchors.length, 3); assert.equal(lock.blockPage[blocks[0].id], 1);
  assert.deepEqual(L.lockedPagination(blocks, null, {}).labels, ['1', '2', '3']);
  assert.deepEqual(L.lockedPagination(blocks, lock, {}).labels, ['1', '2', '3']);
  assert.deepEqual(L.lockedPagination(blocks, lock, {}).omitted, []);
  // insert a page of new material after page 1: overflow becomes 1A, anchors keep numbers
  const inserted = [blocks[0], blocks[1], fillerBlock(60), ...blocks.slice(2)];
  const lp = L.lockedPagination(inserted, lock, {});
  assert.deepEqual(lp.labels, ['1', '1A', '2', '3', '3A']);
  assert.equal(lp.labelOfBlock[blocks[2].id], '2');
  assert.equal(lp.pageOfBlock[blocks[2].id], 3);
  // delete everything that was on locked page 2
  const deleted = blocks.filter(b => lock.blockPage[b.id] !== 2);
  const ld = L.lockedPagination(deleted, lock, {});
  assert.deepEqual(ld.labels, ['1', '3']);
  assert.deepEqual(ld.omitted, [{ label: '2', afterPageIndex: 0 }]);
  // insert before page 1: new page is 1A, anchor page stays 1
  const front = L.lockedPagination([fillerBlock(60), ...blocks], lock, {});
  assert.equal(front.labels[0], '1A'); assert.equal(front.labels[1], '1');
  // suffix beyond Z
  assert.equal(L.alphaSuffix(0), 'A'); assert.equal(L.alphaSuffix(25), 'Z');
  assert.equal(L.alphaSuffix(26), 'AA'); assert.equal(L.alphaSuffix(27), 'AB');
  assert.equal(L.alphaSuffix(51), 'AZ'); assert.equal(L.alphaSuffix(52), 'BA');
});
test('scene locking: 2A inserts, 1A before first, omitted deleted scene', () => {
  const s = L.parseFountain('INT. A - DAY\n\nMARIA\nHi.\n\nEXT. B - NIGHT\n\nION\nYo.\n\nINT. C - DAY\n\nMARIA\nAgain.\n');
  const lock = L.lockScenes(s.blocks);
  assert.equal(lock.total, 3);
  assert.deepEqual(L.sceneLabels(s.blocks, null).list.map(x => x.label), ['1', '2', '3']);
  const sc = L.scenesOf(s.blocks);
  const afterTwo = [...s.blocks.slice(0, 6), L.block('sceneHeading', 'INT. NEW - DAY'),
    L.block('action', 'x'), L.block('sceneHeading', 'INT. NEW2 - DAY'),
    L.block('action', 'y'), ...s.blocks.slice(6)];
  assert.deepEqual(L.sceneLabels(afterTwo, lock).list.map(x => x.label),
    ['1', '2', '2A', '2B', '3']);
  const beforeFirst = [L.block('sceneHeading', 'INT. PRE - DAY'), L.block('action', 'x'), ...s.blocks];
  assert.deepEqual(L.sceneLabels(beforeFirst, lock).list.map(x => x.label),
    ['1A', '1', '2', '3']);
  const deleted = s.blocks.filter((b, i) => i < 3 || i >= 6);
  const dl = L.sceneLabels(deleted, lock);
  assert.deepEqual(dl.list.map(x => x.label), ['1', '3']);
  assert.deepEqual(dl.omitted, [{ label: '2', afterSceneId: sc[0].id }]);
  // 27 inserted scenes after scene 1 reach 1AA
  const many = [...s.blocks.slice(0, 3)];
  for (let i = 0; i < 27; i++) many.push(L.block('sceneHeading', 'INT. X' + i + ' - DAY'), L.block('action', 'x'));
  many.push(...s.blocks.slice(3));
  assert.equal(L.sceneLabels(many, lock).list[27].label, '1AA');
});
test('arc matrix + thread filter', () => {
  const s = L.parseFountain('INT. A - DAY\n\nMARIA\nHi.\n\nEXT. B - NIGHT\n\nION\nYo.\n\nINT. C - DAY\n\nMARIA\nAgain.\n');
  const sc = L.scenesOf(s.blocks);
  s.threads = [{ id: 't1', name: 'Love', color: '#f00' }, { id: 't2', name: 'Heist', color: '#00f' }];
  s.sceneMeta = { [sc[0].id]: { threads: ['t1'] }, [sc[1].id]: { threads: ['t1', 't2'] } };
  const arc = L.arcMatrix(s);
  assert.equal(arc.threads.length, 2); assert.equal(arc.scenes.length, 3);
  assert.equal(arc.scenes[0].label, '1'); assert.match(arc.scenes[0].heading, /INT\. A/);
  assert.deepEqual(arc.matrix, [[true, true, false], [false, true, false]]);
  assert.deepEqual(L.filterScenesByThread(s, 't2'), [sc[1].id]);
  assert.equal(L.filterScenesByThread(s, null).length, 3);
  assert.equal(L.filterScenesByThread(s, '').length, 3);
});
test('stripboard data, color classes, moveStrip purity, DOOD', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nHi.\n\nEXT. STREET - NIGHT\n\nION\nYo.\n\nINT. CELLAR - NIGHT\n\nMARIA\nDark.\n\nEXT. FIELD - DAY\n\nELENA\nSun.\n');
  const sc = L.scenesOf(s.blocks);
  s.schedule = { days: [{ id: 'd1', label: 'Day 1', date: '2027-01-01', sceneIds: [sc[0].id, sc[1].id] },
                        { id: 'd2', label: 'Day 2', date: '', sceneIds: [sc[2].id] }] };
  const board = L.stripboardData(s);
  assert.equal(board.days[0].strips[0].colorClass, 'int-day');
  assert.equal(board.days[0].strips[1].colorClass, 'ext-night');
  assert.equal(board.days[1].strips[0].colorClass, 'int-night');
  assert.equal(board.unassigned[0].colorClass, 'ext-day');
  assert.equal(board.days[0].totalEighths,
    board.days[0].strips.reduce((a, x) => a + x.eighths, 0));
  assert.deepEqual(board.days[0].strips[0].characters, ['MARIA']);
  const moved = L.moveStrip(s.schedule, sc[3].id, 'd1', 0);
  assert.deepEqual(moved.days[0].sceneIds, [sc[3].id, sc[0].id, sc[1].id]);
  assert.deepEqual(s.schedule.days[0].sceneIds, [sc[0].id, sc[1].id]); // original untouched
  const unassigned = L.moveStrip(moved, sc[0].id, null);
  assert.ok(!unassigned.days.some(d => d.sceneIds.includes(sc[0].id)));
  const badDay = L.moveStrip(s.schedule, sc[0].id, 'nope');
  assert.deepEqual(badDay.days[0].sceneIds, [sc[0].id, sc[1].id]); // strip not lost
  const dood = L.doodData(s);
  assert.deepEqual(dood.days, ['Day 1', 'Day 2']);
  const maria = dood.cast.indexOf('MARIA');
  assert.deepEqual(dood.grid[maria], [true, true]); assert.equal(dood.counts[maria], 2);
  assert.equal(dood.byName.ION, 1);
});
test('auto-tag suggestions: lexicon, capitalized phrases, exclusions', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMaria grabs a pocket watch and a gun. A dog barks near the Carpathian Mountains, then Maria leaves. Rain falls. She wears a wedding dress and holds a cuțit.\n\nMARIA\nWe go.\n\nEXT. STREET - NIGHT\n\nA taxi waits by the old mașină.\n\nION\nHurry.\n');
  const sug = L.autoTagSuggestions(s);
  const labels = sug.map(x => x.category + ':' + x.label);
  assert.ok(labels.includes('Props:pocket watch')); assert.ok(labels.includes('Props:gun'));
  assert.ok(labels.includes('Animals:dog')); assert.ok(labels.includes('SFX:rain'));
  assert.ok(labels.includes('Wardrobe:wedding dress')); assert.ok(labels.includes('Props:cuțit'));
  assert.ok(labels.includes('Vehicles:taxi')); assert.ok(labels.includes('Vehicles:mașină'));
  assert.ok(sug.some(x => x.label === 'Carpathian Mountains'));
  assert.ok(!sug.some(x => x.label.toLowerCase() === 'maria')); // character name, sentence-initial too
  assert.ok(sug.every(x => x.key && x.sceneId && x.evidence));
  // already-tagged and dismissed are excluded
  const sc = L.scenesOf(s.blocks);
  s.tags = [{ id: 'x', sceneId: sc[0].id, category: 'Props', label: 'Gun' }];
  const dog = sug.find(x => x.label === 'dog');
  s.dismissedTags = [dog.key];
  const sug2 = L.autoTagSuggestions(s);
  assert.ok(!sug2.some(x => x.label === 'gun'));
  assert.ok(!sug2.some(x => x.label === 'dog'));
  assert.ok(sug2.some(x => x.label === 'pocket watch'));
});
test('scene report + filters', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nHi.\n\nEXT. KITCHEN - NIGHT\n\nION\nYo.\n\nINT. CELLAR - NIGHT\n\nMARIA\nDark.\n');
  const sc = L.scenesOf(s.blocks);
  s.threads = [{ id: 't1', name: 'Love', color: '#f00' }];
  s.sceneMeta = { [sc[0].id]: { synopsis: 'Meet cute', status: 'Locked', threads: ['t1'] } };
  const rows = L.sceneReport(s, {});
  assert.equal(rows.length, 3);
  assert.equal(rows[0].location, 'KITCHEN'); assert.equal(rows[0].intExt, 'INT');
  assert.equal(rows[0].dayNight, 'DAY'); assert.deepEqual(rows[0].threads, ['Love']);
  assert.equal(rows[0].status, 'Locked'); assert.equal(rows[0].synopsis, 'Meet cute');
  assert.equal(L.sceneReport(s, { location: 'kitchen' }).length, 2);
  assert.equal(L.sceneReport(s, { intExt: 'EXT' }).length, 1);
  assert.equal(L.sceneReport(s, { dayNight: 'night' }).length, 2);
  assert.equal(L.sceneReport(s, { character: 'maria' }).length, 2);
  assert.equal(L.sceneReport(s, { threadId: 't1' }).length, 1);
  assert.equal(L.sceneReport(s, { status: 'Draft' }).length, 2);
  assert.equal(L.sceneReport(s, { intExt: 'INT', dayNight: 'NIGHT' }).length, 1);
});
test('readability report', () => {
  const longSpeech = Array.from({ length: 45 }, (_, i) => 'word' + i).join(' ') + '.';
  const blocks = [L.block('sceneHeading', 'INT. ROOM - DAY'),
    L.block('action', 'The shadow moves. The shadow waits. The shadow hides. The shadow runs quickly and slowly. The family stays only here.'),
    L.block('character', 'MARIA'), L.block('dialogue', longSpeech),
    L.block('action', 'the door opens wide. Later, the door opens wide again.')];
  const r = L.readabilityReport(blocks);
  assert.equal(r.longDialogue.length, 1); assert.equal(r.longDialogue[0].speaker, 'MARIA');
  assert.ok(r.longDialogue[0].words > 40);
  assert.ok(r.repeatedWords.some(w => w.word === 'shadow' && w.count === 4));
  assert.ok(r.repeatedPhrases.some(p => p.phrase === 'the door opens' && p.count === 2));
  assert.equal(r.adverbs.count, 2); // quickly, slowly — not family/only
  assert.ok(r.adverbs.per1000 > 0);
  assert.ok(r.dialogueWords >= 45); assert.ok(r.actionWords > 0);
  assert.ok(r.dialogueShare > 0 && r.dialogueShare < 1);
  assert.equal(r.sceneCount, 1); assert.ok(r.avgSceneWords > 0); assert.ok(r.avgSceneEighths >= 1);
});
test('bechdel: pass / fail / incomplete / manual override', () => {
  const mk = () => L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nWe leave now.\n\nELENA\nI agree.\n\nEXT. STREET - NIGHT\n\nION\nHurry.\n');
  let s = mk();
  assert.equal(L.bechdelReport(s).verdict, 'incomplete'); // no gender data
  assert.equal(L.bechdelReport(s).scenes[0].pass, null);
  s.bible.characters = { MARIA: { gender: 'female' }, ELENA: { gender: 'woman' }, ION: { gender: 'male' } };
  let r = L.bechdelReport(s);
  assert.equal(r.verdict, 'pass'); assert.equal(r.passedScenes, 1);
  assert.deepEqual(r.scenes[0].women, ['MARIA', 'ELENA']);
  assert.deepEqual(r.scenes[0].suggested, { twoWomen: true, talk: true, notAboutMan: true });
  // talking about a named man fails notAboutMan
  s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nIon said we leave.\n\nELENA\nI agree.\n');
  s.bible.characters = { MARIA: { gender: 'f' }, ELENA: { gender: 'she/her' }, ION: { gender: 'male' } };
  r = L.bechdelReport(s);
  assert.equal(r.scenes[0].suggested.notAboutMan, false);
  assert.equal(r.verdict, 'fail');
  // manual override wins
  const sc = L.scenesOf(s.blocks);
  s.bechdel = { [sc[0].id]: { twoWomen: null, talk: null, notAboutMan: true } };
  r = L.bechdelReport(s);
  assert.equal(r.scenes[0].pass, true); assert.equal(r.verdict, 'pass');
});
test('thesaurus lookup hit/miss/coverage note', () => {
  assert.ok(Object.keys(L.THESAURUS).length >= 300);
  const hit = L.thesaurusLookup('Walk.');
  assert.equal(hit.found, true); assert.ok(hit.synonyms.includes('stroll'));
  assert.equal(L.thesaurusLookup('WHISPER').found, true);
  const miss = L.thesaurusLookup('xyzzyplugh');
  assert.equal(miss.found, false); assert.deepEqual(miss.synonyms, []);
  assert.match(L.THESAURUS_NOTE, /not a complete dictionary/);
  assert.equal(hit.note, L.THESAURUS_NOTE);
});
test('track changes: coalesce, cancel, accept/reject all types, purity', () => {
  const s = L.parseFountain('INT. A - DAY\n\nOriginal action.\n\nMARIA\nHello.\n');
  const act = s.blocks[1];
  const c1 = L.recordChange(s, { blockId: act.id, type: 'modify', kind: 'action',
    oldText: 'Original action.', newText: 'Changed.', author: 'Fredy' });
  act.text = 'Changed.';
  const c2 = L.recordChange(s, { blockId: act.id, type: 'modify', kind: 'action',
    oldText: 'Changed.', newText: 'Changed again.' });
  assert.equal(s.changes.length, 1); assert.equal(c2.id, c1.id);
  assert.equal(c2.oldText, 'Original action.'); assert.equal(c2.newText, 'Changed again.');
  act.text = 'Changed again.';
  const rej = L.rejectChange(s, c2.id);
  assert.equal(rej.blocks[1].text, 'Original action.'); assert.equal(rej.changes.length, 0);
  assert.equal(s.blocks[1].text, 'Changed again.'); assert.equal(s.changes.length, 1); // pure
  const acc = L.acceptChange(s, c2.id);
  assert.equal(acc.blocks[1].text, 'Changed again.'); assert.equal(acc.changes.length, 0);
  // modify back to original cancels
  L.recordChange(s, { blockId: act.id, type: 'modify', oldText: 'Changed again.', newText: 'Original action.' });
  assert.equal(s.changes.length, 0);
  // insert + delete cancel
  const nb = L.block('action', 'Brand new.'); s.blocks.push(nb);
  L.recordChange(s, { blockId: nb.id, type: 'insert', kind: 'action', newText: 'Brand new.' });
  assert.equal(s.changes.length, 1);
  assert.equal(L.recordChange(s, { blockId: nb.id, type: 'delete', kind: 'action', oldText: 'Brand new.' }), null);
  assert.equal(s.changes.length, 0);
  // delete + reject reinserts after anchor; accept keeps deleted
  const cue = s.blocks[2]; const afterId = s.blocks[1].id;
  s.blocks.splice(2, 1);
  const cd = L.recordChange(s, { blockId: cue.id, type: 'delete', kind: 'character',
    oldText: 'MARIA', afterBlockId: afterId });
  assert.deepEqual(L.rejectChange(s, cd.id).blocks.map(b => b.text),
    ['INT. A - DAY', 'Changed again.', 'MARIA', 'Hello.', 'Brand new.']);
  assert.ok(!L.acceptChange(s, cd.id).blocks.some(b => b.text === 'MARIA'));
  // rejectAll / acceptAll across mixed changes
  const t = L.parseFountain('INT. A - DAY\n\nOriginal.\n\nMARIA\nHello.\n');
  const tAct = t.blocks[1];
  L.recordChange(t, { blockId: tAct.id, type: 'modify', oldText: 'Original.', newText: 'Edited.' });
  tAct.text = 'Edited.';
  const ins = L.block('action', 'Inserted.'); t.blocks.push(ins);
  L.recordChange(t, { blockId: ins.id, type: 'insert', kind: 'action', newText: 'Inserted.' });
  const tCue = t.blocks[2]; t.blocks.splice(2, 1);
  L.recordChange(t, { blockId: tCue.id, type: 'delete', kind: 'character',
    oldText: 'MARIA', afterBlockId: tAct.id });
  assert.equal(t.changes.length, 3);
  assert.deepEqual(L.rejectAllChanges(t).blocks.map(b => b.text),
    ['INT. A - DAY', 'Original.', 'MARIA', 'Hello.']);
  assert.deepEqual(L.acceptAllChanges(t).blocks.map(b => b.text),
    ['INT. A - DAY', 'Edited.', 'Hello.', 'Inserted.']);
  assert.equal(t.changes.length, 3); // input untouched
});
test('comments helpers', () => {
  const s = L.parseFountain('INT. A - DAY\n\nAction.\n');
  s.settings.authorName = 'Fredy';
  const c = L.addComment(s, { blockId: s.blocks[1].id, text: 'Tighten this.' });
  assert.equal(c.author, 'Fredy'); assert.equal(c.resolved, false);
  assert.equal(s.comments.length, 1);
  const reply = L.addCommentReply(s, c.id, { author: 'Elena', text: 'Agreed.' });
  assert.equal(reply.text, 'Agreed.'); assert.equal(c.replies.length, 1);
  assert.equal(L.resolveComment(s, c.id, true).resolved, true);
  assert.equal(L.resolveComment(s, c.id, false).resolved, false);
  assert.equal(L.resolveComment(s, 'nope', true), null);
});
test('crc32 known vector + zipStore/readZipEntries round-trip', () => {
  assert.equal(L.crc32('123456789'), 0xCBF43926);
  assert.equal(L.crc32(new Uint8Array(0)), 0);
  const z = L.zipStore([{ name: 'a.txt', data: 'hello Ștefan' },
    { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3, 255]) }]);
  const { entries, warnings } = L.readZipEntries(z);
  assert.deepEqual(warnings, []); assert.equal(entries.length, 2);
  assert.equal(new TextDecoder().decode(entries[0].data), 'hello Ștefan');
  assert.deepEqual([...entries[1].data], [1, 2, 3, 255]);
  const bad = L.readZipEntries(new Uint8Array([1, 2, 3]));
  assert.deepEqual(bad.entries, []); assert.ok(bad.warnings.length >= 1);
});
test('zip deflate: sync warning, inflateFn, async DecompressionStream', async () => {
  const zlib = require('node:zlib');
  const payload = new TextEncoder().encode('deflated hello '.repeat(20));
  const comp = zlib.deflateRawSync(payload);
  // hand-build a one-entry zip with method 8
  const name = new TextEncoder().encode('x.txt'); const crc = L.crc32(payload);
  const u16 = v => [v & 255, (v >>> 8) & 255];
  const u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  const local = [...u32(0x04034b50), ...u16(20), ...u16(0x800), ...u16(8), ...u16(0), ...u16(0x21),
    ...u32(crc), ...u32(comp.length), ...u32(payload.length), ...u16(name.length), ...u16(0), ...name];
  const centralStart = local.length + comp.length;
  const central = [...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x800), ...u16(8), ...u16(0),
    ...u16(0x21), ...u32(crc), ...u32(comp.length), ...u32(payload.length), ...u16(name.length),
    ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...name];
  const eocd = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1),
    ...u32(central.length), ...u32(centralStart), ...u16(0)];
  const zip = new Uint8Array([...local, ...comp, ...central, ...eocd]);
  const noInflate = L.readZipEntries(zip);
  assert.equal(noInflate.entries.length, 0);
  assert.match(noInflate.warnings.join(' '), /deflated/);
  const withFn = L.readZipEntries(zip, d => zlib.inflateRawSync(d));
  assert.equal(new TextDecoder().decode(withFn.entries[0].data),
    'deflated hello '.repeat(20));
  const asyncRead = await L.readZipEntriesAsync(zip);
  assert.equal(new TextDecoder().decode(asyncRead.entries[0].data),
    'deflated hello '.repeat(20));
});
test('importForeign: highland / celtx / fadein / html / txt / garbage', async () => {
  const hl = L.zipStore([{ name: 'script.fountain',
    data: 'Title: HL\n\nINT. ROOM - DAY\n\nMARIA\nHi.\n' }]);
  let r = await L.importForeign('film.highland', hl);
  assert.equal(r.format, 'highland'); assert.equal(r.state.title, 'HL');
  assert.deepEqual(r.state.blocks.map(b => b.kind), ['sceneHeading', 'character', 'dialogue']);
  const celtx = L.zipStore([{ name: 'script.html', data:
    '<html><head><title>CX</title></head><body>' +
    '<p class="sceneheading">INT. ROOM - DAY</p><p class="action">Maria enters.</p>' +
    '<p class="character">MARIA</p><p class="dialog">Hello &amp; bye.</p>' +
    '<p class="parenthetical">(softly)</p><p class="transition">CUT TO:</p></body></html>' }]);
  r = await L.importForeign('film.celtx', celtx);
  assert.equal(r.format, 'celtx'); assert.equal(r.state.title, 'CX');
  assert.deepEqual(r.state.blocks.map(b => b.kind),
    ['sceneHeading', 'action', 'character', 'dialogue', 'parenthetical', 'transition']);
  assert.match(r.state.blocks[3].text, /Hello & bye/);
  const fade = L.zipStore([{ name: 'document.xml', data:
    '<document><title>FI</title><paragraphs>' +
    '<paragraph type="Scene Heading"><text>INT. ROOM - DAY</text></paragraph>' +
    '<paragraph type="Action"><text>Maria enters.</text></paragraph>' +
    '<paragraph type="Character"><text>MARIA</text></paragraph>' +
    '<paragraph type="Dialogue"><text>Hello.</text></paragraph>' +
    '</paragraphs></document>' }]);
  r = await L.importForeign('film.fadein', fade);
  assert.equal(r.format, 'fadein'); assert.equal(r.state.title, 'FI');
  assert.deepEqual(r.state.blocks.map(b => b.kind),
    ['sceneHeading', 'action', 'character', 'dialogue']);
  r = await L.importForeign('film.html', new TextEncoder().encode(
    '<p class="scene">EXT. FIELD - DAY</p><p class="shot">WIDE SHOT</p>' +
    '<p class="centered">THE END</p>'));
  assert.equal(r.format, 'html');
  assert.deepEqual(r.state.blocks.map(b => b.kind), ['sceneHeading', 'shot', 'centered']);
  r = await L.importForeign('film.txt', new TextEncoder().encode('INT. ROOM - DAY\n\nMARIA\nHi.\n'));
  assert.equal(r.format, 'txt'); assert.equal(r.state.blocks[0].kind, 'sceneHeading');
  r = await L.importForeign('film.weird', new Uint8Array([1, 2, 3, 4]));
  assert.ok(r.state.blocks.length >= 1); assert.ok(r.warnings.length >= 1); // never throws
  r = await L.importForeign('film.celtx', new Uint8Array([9, 9, 9]));
  assert.equal(r.format, 'celtx'); assert.ok(r.warnings.length >= 1);
});
test('toRTF: structure, indents, escaping, comments, changes, A4', () => {
  const s = L.parseFountain('Title: Bacău {Test} \\ 2026\nAuthor: Fredy\n\nINT. LICEU - ZI\n\nȘtefan ține un ceas. [[fix note]]\n\nMARIA\n(șoptind)\nNu trebuia.\n\nCUT TO:\n\n> THE END <\n');
  const rtf = L.toRTF(s, { sceneNumbers: true });
  assert.match(rtf, /^\{\\rtf1\\ansi/); assert.match(rtf, /Courier New/);
  assert.match(rtf, /\\paperw12240\\paperh15840/); assert.match(rtf, /\\margl2160/);
  assert.match(rtf, /\\li2880\\ri360/); // character 3.50-7.25in
  assert.match(rtf, /\\li1440\\ri2160/); // dialogue 2.50-6.00in
  assert.match(rtf, /\\li2160\\ri2880\\fi-144/); // parenthetical 3.00-5.50in, first line 2.90in
  assert.match(rtf, /\\qr\\li0\\ri576/); // transition right edge 7.10in
  assert.match(rtf, /\\qr[^}]*CUT TO:/); assert.match(rtf, /\\qc[^}]*THE END/);
  assert.match(rtf, /\\\{TEST\\\}/); assert.match(rtf, /\\\\/); // escaped braces/backslash
  assert.match(rtf, /\\u258\?/); // Ă as unicode escape
  assert.match(rtf, /1\\tab INT\. LICEU/); // scene number prefix
  assert.ok(!rtf.includes('fix note')); // notes excluded by default
  L.addComment(s, { blockId: s.blocks[1].id, author: 'Fredy', text: 'tighten' });
  const withComments = L.toRTF(s, { includeComments: true });
  assert.match(withComments, /\[Fredy: tighten\]/);
  assert.match(withComments, /\[\[fix note\]\]/);
  const act = s.blocks[1];
  L.recordChange(s, { blockId: act.id, type: 'modify', oldText: act.text, newText: 'New action.' });
  act.text = 'New action.';
  const clean = L.toRTF(s, {});
  assert.ok(!clean.includes('\\strike'));
  const shown = L.toRTF(s, { showChanges: true });
  assert.match(shown, /\\strike/); assert.match(shown, /\\ul/);
  assert.match(L.toRTF(s, { pageSize: 'A4' }), /\\paperw11906\\paperh16838/);
  assert.match(L.toRTF(s, { pageSize: 'A4' }), /\\margr1106/); // A4 fixed 60ch measure
});
test('toDOCX: OOXML parts, indents, diacritics, comments, changes', () => {
  const s = L.parseFountain('Title: Bacău\nAuthor: Fredy\n\nINT. LICEU - ZI\n\nȘtefan ține un ceas.\n\nMARIA\nNu trebuia să fii aici.\n');
  const docx = L.toDOCX(s, { sceneNumbers: true });
  const { entries, warnings } = L.readZipEntries(docx);
  assert.deepEqual(warnings, []);
  assert.deepEqual(entries.map(e => e.name),
    ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'docProps/core.xml']);
  const doc = new TextDecoder().decode(entries[2].data);
  assert.match(doc, /Courier New/); assert.match(doc, /<w:sz w:val="24"\/>/);
  assert.match(doc, /w:left="2160"/); // 1.5in left margin
  assert.match(doc, /<w:ind w:left="2880" w:right="360"\/>/); // character 3.50-7.25in
  assert.match(doc, /<w:ind w:left="1440" w:right="2160"\/>/); // dialogue 2.50-6.00in
  assert.match(doc, /Ștefan/); // raw UTF-8 diacritics
  assert.match(doc, /BACĂU/); assert.match(doc, /w:type="page"/); // title page + break
  assert.match(doc, /1 {3}/); // scene number
  assert.match(new TextDecoder().decode(entries[3].data), /Bacău/);
  L.addComment(s, { blockId: s.blocks[1].id, author: 'Fredy', text: 'tighten' });
  const withComments = new TextDecoder().decode(
    L.readZipEntries(L.toDOCX(s, { includeComments: true })).entries[2].data);
  assert.match(withComments, /\[Fredy: tighten\]/);
  const act = s.blocks[1];
  L.recordChange(s, { blockId: act.id, type: 'modify', oldText: act.text, newText: 'New.' });
  act.text = 'New.';
  const shown = new TextDecoder().decode(
    L.readZipEntries(L.toDOCX(s, { showChanges: true })).entries[2].data);
  assert.match(shown, /<w:strike\/>/); assert.match(shown, /<w:u w:val="single"\/>/);
  const a4 = new TextDecoder().decode(
    L.readZipEntries(L.toDOCX(s, { pageSize: 'A4' })).entries[2].data);
  assert.match(a4, /w:w="11906" w:h="16838"/);
  assert.match(a4, /w:right="1106"/); // A4 fixed 60ch measure, right margin shrinks
});
test('printHTML P3: paginated sheets, omitted, tint, comments, changes, labels', () => {
  const s = L.parseFountain('Title: T\nAuthor: F\n\nINT. ROOM - DAY\n\nAction here.\n\nMARIA\nHello.\n');
  s.revision = { enabled: true, color: 'Blue' }; s.blocks[1].rev = 'Blue';
  s.settings.coloredRevisionPages = true;
  L.addComment(s, { blockId: s.blocks[1].id, author: 'Fredy', text: 'note here' });
  const paged = L.printHTML(s, { paginated: true, includeComments: true, sceneNumbers: true });
  assert.match(paged, /class="pageSheet revTint" data-label="1" style="background:#dbeafe"/);
  assert.match(paged, /class="marginComment"/); assert.match(paged, /note here/);
  assert.match(paged, /Blue revision/);
  // omitted page sheet from a page lock with page 2 deleted
  const blocks = threePageBlocks();
  const lock = L.lockPages(blocks, {});
  const st = L.normalizeState({ title: '', blocks: blocks.filter(b => lock.blockPage[b.id] !== 2) });
  st.lock.pages = lock;
  const omittedHtml = L.printHTML(st, { paginated: true, titlePage: false });
  assert.match(omittedHtml, /data-label="1"/); assert.match(omittedHtml, /2 OMITTED/);
  assert.match(omittedHtml, /data-label="3"/);
  assert.ok(omittedHtml.indexOf('2 OMITTED') > omittedHtml.indexOf('data-label="1"'));
  assert.ok(omittedHtml.indexOf('2 OMITTED') < omittedHtml.indexOf('data-label="3"'));
  // sceneLabels override + showChanges in flowing mode
  const act = s.blocks[1];
  L.recordChange(s, { blockId: act.id, type: 'modify', oldText: act.text, newText: 'Edited action.' });
  act.text = 'Edited action.';
  const flow = L.printHTML(s, { sceneNumbers: true, showChanges: true,
    sceneLabels: { [s.blocks[0].id]: '2A' } });
  assert.match(flow, /sceneNumL">2A</);
  assert.match(flow, /<del class="changeDel">Action here\.<\/del>/);
  assert.match(flow, /<ins class="changeIns">Edited action\.<\/ins>/);
  assert.deepEqual(Object.keys(L.REVISION_TINTS).sort(), [...L.REVISION_COLORS].sort());
});
test('index cards / storyboard / schedule / scene report HTML', () => {
  const scenes = Array.from({ length: 5 }, (_, i) =>
    'INT. ROOM ' + i + ' - DAY\n\nMARIA\nLine ' + i + '.\n').join('\n');
  const s = L.parseFountain(scenes);
  const sc = L.scenesOf(s.blocks);
  s.threads = [{ id: 't1', name: 'Love', color: '#ff0000' }];
  s.sceneMeta = { [sc[0].id]: { synopsis: 'Opening beat', status: 'Locked', threads: ['t1'] } };
  const cards = L.indexCardsHTML(s);
  assert.equal((cards.match(/class="cardPage"/g) || []).length, 2); // 4 + 1
  assert.equal((cards.match(/class="indexCard"/g) || []).length, 5);
  assert.match(cards, /Opening beat/); assert.match(cards, /background:#ff0000/);
  assert.match(cards, /Locked/);
  s.shots = [
    { id: 'sh1', sceneId: sc[0].id, desc: 'Wide master', size: 'WS', movement: 'Static',
      lens: '24mm', notes: 'crane', image: 'data:image/png;base64,AAA' },
    { id: 'sh2', sceneId: sc[0].id, desc: 'Close-up', size: 'CU', movement: 'Push in',
      lens: '50mm', notes: '', image: '' }];
  const board = L.storyboardHTML(s);
  assert.match(board, /<img class="shotImage" src="data:image\/png;base64,AAA"/);
  assert.match(board, /shotPlaceholder/);
  assert.match(board, /shotNumber">1A</); assert.match(board, /shotNumber">1B</);
  assert.match(board, /Wide master/); assert.match(board, /24mm/);
  s.schedule = { days: [{ id: 'd1', label: 'Day 1', date: '2027-01-01', sceneIds: [sc[0].id] }] };
  const sched = L.scheduleHTML(s);
  assert.match(sched, /class="strip int-day"/); assert.match(sched, /Day Out of Days/);
  assert.match(sched, /●/); assert.match(sched, /Unassigned/);
  const report = L.sceneReportHTML(L.sceneReport(s, {}));
  assert.match(report, /class="sceneReport"/); assert.match(report, /ROOM 0/);
  assert.match(report, /Opening beat/);
});

/* ================= P4 tests ================= */
test('templates: 7 ids, differing standards, templateState valid for all', () => {
  assert.deepEqual(L.TEMPLATES.map(x => x.id),
    ['feature','short','tv-hour','tv-half','sitcom','stage','comic']);
  for (const tpl of L.TEMPLATES) {
    assert.ok(tpl.name && tpl.description && tpl.acts.length >= 2);
    assert.ok(['Letter','A4'].includes(tpl.pageSize));
    assert.ok(tpl.linesPerPage > 0);
    for (const k of ['action','dialogue','parenthetical','character'])
      assert.ok(tpl.widths[k] > 0, tpl.id + ' width ' + k);
    const s = L.templateState(tpl.id, { title: 'My Film', author: 'Fredy' });
    assert.equal(s.title, 'My Film'); assert.equal(s.author, 'Fredy');
    assert.equal(s.templateId, tpl.id); assert.equal(s.settings.templateId, tpl.id);
    assert.equal(s.settings.pageSize, tpl.pageSize);
    assert.equal(s.settings.language, 'en');
    assert.deepEqual(s.titlePage, { contact:'', draftDate:'', copyright:'' });
    // sections for every act, beats seeded from acts, survives re-normalize
    assert.deepEqual(s.blocks.filter(b => b.kind === 'section').map(b => b.text),
      tpl.acts.map(a => a.toUpperCase()));
    assert.deepEqual(s.beats.map(b => b.title), tpl.acts);
    assert.deepEqual(L.normalizeState(s).blocks.map(b => b.id), s.blocks.map(b => b.id));
    assert.ok(s.budget && s.callSheets && s.sync && s.collab);
  }
  const byId = Object.fromEntries(L.TEMPLATES.map(x => [x.id, x]));
  assert.ok(byId.sitcom.linesPerPage < byId.feature.linesPerPage); // double-spaced
  assert.ok(byId.sitcom.widths.dialogue > byId.feature.widths.dialogue);
  assert.ok(byId.stage.widths.dialogue > byId.feature.widths.dialogue);
  assert.match(L.templateState('comic').blocks[1].text, /PAGE 1, PANEL 1/);
  assert.equal(L.templateState('bogus').templateId, 'feature'); // fallback
  assert.equal(L.templateState('stage').settings.pageSize, 'A4');
});
test('normalize: P4 fields survive + corrupt values repaired', () => {
  const s = L.normalizeState({ blocks: [{ kind:'action', text:'hi' }],
    templateId: 'sitcom',
    settings: { language:'ro', updateFeedUrl:'https://example.com/feed.json',
      checkUpdatesOnStart:true },
    budget: { currency:'EUR', rates:{ RON:1, EUR:5, USD:'x' }, items:[
      { id:'i1', account:'1400', category:'cast', name:'MARIA', qty:3, rate:100,
        unit:'day', notes:'lead' },
      { category:'crew', name:'DP', qty:-2, rate:'50', aboveLine:true },
      { category:'mystery', name:'?', qty:1, rate:10 }, 'junk'] },
    callSheets: { d1:{ callTime:'06:00', location:'Studio', weather:'Sunny',
        notes:'n', hospital:'H', emergency:'112',
        crew:[{ role:'DP', name:'Ana', call:'05:30' }, 'junk'],
        castCalls:{ MARIA:'06:30', ION:7 } }, bad:'junk' },
    sync: { folder:'/tmp/sync', lastHash:'abc', lastSyncAt:'2026-12-22', intervalMin:99999 },
    collab: { name:'Fredy', color:'red' } });
  assert.equal(s.templateId, 'sitcom'); assert.equal(s.settings.templateId, 'sitcom');
  assert.equal(s.settings.language, 'ro');
  assert.equal(s.settings.updateFeedUrl, 'https://example.com/feed.json');
  assert.equal(s.settings.checkUpdatesOnStart, true);
  assert.equal(s.budget.currency, 'EUR');
  assert.deepEqual(s.budget.rates, { RON:1, EUR:5, USD:4.6 }); // bad rate repaired
  assert.equal(s.budget.items.length, 3);
  assert.equal(s.budget.items[0].aboveLine, true); // derived from category
  assert.equal(s.budget.items[1].qty, -2); // QA: negative qty = credit line, preserved
  assert.equal(s.budget.items[1].rate, 50); assert.equal(s.budget.items[1].aboveLine, true);
  assert.equal(s.budget.items[2].aboveLine, false);
  assert.equal(s.callSheets.d1.crew.length, 1);
  assert.equal(s.callSheets.d1.castCalls.MARIA, '06:30');
  assert.equal(s.callSheets.d1.castCalls.ION, '7');
  assert.equal(s.callSheets.bad, undefined);
  assert.equal(s.sync.folder, '/tmp/sync'); assert.equal(s.sync.intervalMin, 1440);
  assert.equal(s.collab.name, 'Fredy'); assert.equal(s.collab.color, '#f07818');
  const d = L.normalizeState(null);
  assert.equal(d.templateId, 'feature'); assert.equal(d.settings.language, 'en');
  assert.equal(d.settings.updateFeedUrl, ''); assert.equal(d.settings.checkUpdatesOnStart, false);
  assert.deepEqual(d.budget, { currency:'RON', rates:{ RON:1, EUR:5, USD:4.6 }, items:[] });
  assert.deepEqual(d.callSheets, {});
  assert.deepEqual(d.sync, { folder:'', lastHash:'', lastSyncAt:'', intervalMin:5 });
  assert.deepEqual(d.collab, { name:'', color:'#f07818' });
  assert.equal(L.normalizeState({ settings:{ language:'fr' } }).settings.language, 'en');
  assert.equal(L.normalizeState({ budget:{ currency:'GBP' } }).budget.currency, 'GBP'); // QA: unknown currency preserved + warned
});
test('i18n: EN/RO key parity, >=120 keys, interpolation + fallback', () => {
  assert.deepEqual(Object.keys(L.I18N.ro).sort(), Object.keys(L.I18N.en).sort());
  assert.deepEqual([...L.I18N_KEYS].sort(), Object.keys(L.I18N.en).sort());
  assert.ok(L.I18N_KEYS.length >= 120, 'keys=' + L.I18N_KEYS.length);
  for (const k of ['editor','corkboard','beats','schedule','production','outline',
      'bible','scratchpad','analytics','budget','callsheets','focus','typewriter',
      'theme','zen','titlePage','snapshots','help','trackChanges','thesaurus',
      'export','exportPdf','save','scenes','newScene','sceneInspector','find',
      'replace','add','delete','edit','cancel','close','exportCsv','total','notes',
      'name','date','location','cast','crew','weather','callTime','saved','exported',
      'error','tpl_feature','tpl_sitcom','tpl_comic'])
    assert.ok(L.I18N_KEYS.includes(k), 'missing key ' + k);
  assert.equal(L.t('en', 'budget'), 'Budget');
  assert.equal(L.t('ro', 'budget'), 'Buget');
  assert.equal(L.t('ro', 'matchesCount', { count: 3 }), '3 rezultate');
  assert.equal(L.t('en', 'updateAvailable', { version: '1.3.0' }),
    'Update available: 1.3.0');
  assert.equal(L.t('fr', 'save'), 'Save'); // unknown lang -> en
  assert.equal(L.t('ro', 'no-such-key'), 'no-such-key'); // unknown key -> key
  assert.equal(L.t('ro', 'tpl_tv-hour'), L.t('ro', 'tpl_tv_hour'));
  assert.match(L.t('ro', 'callsheets'), /chemare/);
  assert.ok(Object.values(L.I18N.ro).some(v => /[ăâîșț]/i.test(v))); // diacritics
  assert.ok(Object.values(L.I18N.en).every(v => typeof v === 'string' && v.length));
  assert.ok(Object.values(L.I18N.ro).every(v => typeof v === 'string' && v.length));
});
test('budgetTotals: category/above/below math + conversion (rates = RON per unit)', () => {
  // rates[c] = RON value of 1 unit of c, so 250 EUR = 1250 RON = 312.50 USD at 4.
  const totals = L.budgetTotals({ currency:'EUR', rates:{ RON:1, EUR:5, USD:4 },
    items:[ { category:'cast', name:'MARIA', qty:2, rate:100 },
            { category:'director', name:'Dir', qty:1, rate:0 },
            { category:'crew', name:'DP', qty:1, rate:50 },
            { category:'catering', name:'Food', qty:2, rate:0 } ] });
  assert.equal(totals.byCategory.cast, 200); assert.equal(totals.byCategory.crew, 50);
  assert.equal(totals.byCategory.locations, 0); // all categories present
  assert.equal(totals.aboveLine, 200); assert.equal(totals.belowLine, 50);
  assert.equal(totals.total, 250); assert.equal(totals.currency, 'EUR');
  assert.deepEqual(totals.converted, { RON:1250, EUR:250, USD:312.5 });
  // explicit aboveLine flag beats category default
  const flipped = L.budgetTotals({ currency:'RON', items:[
    { category:'crew', qty:1, rate:10, aboveLine:true }] });
  assert.equal(flipped.aboveLine, 10); assert.equal(flipped.belowLine, 0);
  assert.equal(flipped.converted.RON, 10);
  assert.equal(L.budgetTotals(null).total, 0);
  assert.ok(L.BUDGET_CATEGORIES.some(c => c.id === 'cast' && c.aboveLine));
  assert.ok(L.BUDGET_CATEGORIES.some(c => c.id === 'crew' && !c.aboveLine));
  assert.ok(L.BUDGET_CATEGORIES.every(c => c.id && c.label &&
    typeof c.aboveLine === 'boolean'));
});
test('budgetSuggestions from cast/locations/schedule + CSV + HTML topsheet', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nHi.\n\nEXT. STREET - NIGHT\n\nION\nYo.\n\nINT. KITCHEN - NIGHT\n\nMARIA\nAgain.\n');
  const sc = L.scenesOf(s.blocks);
  s.schedule = { days:[ { id:'d1', label:'Day 1', date:'', sceneIds:[sc[0].id, sc[1].id] },
                        { id:'d2', label:'Day 2', date:'', sceneIds:[sc[2].id] } ] };
  const sug = L.budgetSuggestions(s);
  const maria = sug.find(i => i.category === 'cast' && i.name === 'MARIA');
  assert.equal(maria.qty, 2); assert.equal(maria.rate, 0); assert.equal(maria.aboveLine, true);
  assert.equal(sug.find(i => i.name === 'ION').qty, 1);
  assert.equal(sug.find(i => i.category === 'locations' && i.name === 'KITCHEN').qty, 2);
  assert.equal(sug.find(i => i.category === 'catering').qty, 2); // per shoot day
  assert.equal(sug.find(i => i.category === 'crew').qty, 2);
  assert.ok(sug.every(i => i.id && i.account && i.unit && i.rate === 0));
  s.title = 'Bacău <Film>';
  s.budget = { currency:'RON', rates:{ RON:1, EUR:5, USD:4.6 }, items:[
    { id:'a', account:'1400', category:'cast', name:'MARIA, lead', qty:2, rate:500,
      unit:'day', notes:'', aboveLine:true },
    { id:'b', account:'2300', category:'catering', name:'Food', qty:2, rate:100,
      unit:'day', notes:'', aboveLine:false } ] };
  const csvOut = L.budgetCSV(s.budget);
  assert.match(csvOut, /"MARIA, lead"/); assert.match(csvOut, /"TOTAL \(RON\)"/);
  assert.match(csvOut, /"1200"/); assert.match(csvOut, /"TOTAL \(EUR\)"/);
  const html = L.budgetHTML(s);
  assert.match(html, /budgetTopsheet/); assert.match(html, /Bacău &lt;Film&gt;/);
  assert.match(html, /Above the line/); assert.match(html, /1,200\.00 RON/);
  assert.match(html, /240\.00 EUR/); // converted
});
test('call sheet data + HTML from schedule fixture, overrides merged, null day', () => {
  const s = L.parseFountain('INT. KITCHEN - DAY\n\nMARIA\nHi.\n\nEXT. STREET - NIGHT\n\nION\nYo.\n\nINT. CELLAR - NIGHT\n\nMARIA\nDark.\n');
  const sc = L.scenesOf(s.blocks);
  s.title = 'Night Shoot';
  s.schedule = { days:[ { id:'d1', label:'Day 1', date:'2027-01-01',
      sceneIds:[sc[0].id, sc[1].id] },
    { id:'d2', label:'', date:'2027-01-02', sceneIds:[sc[2].id] } ] };
  s.callSheets = { d1:{ callTime:'06:00', location:'Studio A', weather:'Sunny, 2°C',
    notes:'Bring coats', hospital:'Spitalul Județean', emergency:'112',
    crew:[{ role:'DP', name:'Ana', call:'05:30' }],
    castCalls:{ MARIA:'06:30' } } };
  const d = L.callSheetData(s, 'd1');
  assert.equal(d.dayLabel, 'Day 1'); assert.equal(d.date, '2027-01-01');
  assert.equal(d.location, 'Studio A'); assert.deepEqual(d.locations, ['KITCHEN','STREET']);
  assert.deepEqual(d.scenes.map(x => x.label), ['1','2']);
  assert.match(d.scenes[0].heading, /KITCHEN/);
  assert.deepEqual(d.scenes[0].characters, ['MARIA']);
  assert.equal(d.totalEighths, d.scenes.reduce((a, x) => a + x.eighths, 0));
  assert.deepEqual(d.cast, [{ name:'MARIA', call:'06:30' }, { name:'ION', call:'06:00' }]);
  assert.deepEqual(d.crew, [{ role:'DP', name:'Ana', call:'05:30' }]);
  assert.equal(d.weather, 'Sunny, 2°C'); assert.equal(d.hospital, 'Spitalul Județean');
  const d2 = L.callSheetData(s, 'd2'); // no overrides: location from sluglines
  assert.equal(d2.dayLabel, 'Day 2'); assert.equal(d2.location, 'CELLAR');
  assert.deepEqual(d2.cast, [{ name:'MARIA', call:'' }]); assert.deepEqual(d2.crew, []);
  assert.equal(L.callSheetData(s, 'nope'), null);
  const html = L.callSheetHTML(s, 'd1');
  assert.match(html, /class="callSheet"/); assert.match(html, /Night Shoot/);
  assert.match(html, /General call: 06:00/); assert.match(html, /Studio A/);
  assert.match(html, /Spitalul Județean/); assert.match(html, /Emergency: 112/);
  assert.equal(L.callSheetHTML(s, 'nope'), null);
});
test('hashString deterministic + syncDecision matrix', () => {
  assert.equal(L.hashString('hello'), L.hashString('hello'));
  assert.notEqual(L.hashString('hello'), L.hashString('hellp'));
  assert.match(L.hashString('Ștefan ține un ceas'), /^[0-9a-f]{16}$/);
  assert.equal(L.hashString(''), 'cbf29ce484222325'); // FNV offset basis
  assert.equal(L.hashString(null), L.hashString(''));
  const D = L.syncDecision;
  assert.equal(D('', '', ''), 'in-sync');
  assert.equal(D('a', '', ''), 'no-remote');
  assert.equal(D('a', '', 'a'), 'deleted-remote'); // QA: baseline proves remote deletion
  assert.equal(D('', 'b', ''), 'no-local');
  assert.equal(D('a', 'a', ''), 'in-sync');
  assert.equal(D('a', 'a', 'z'), 'in-sync');
  assert.equal(D('a', 'b', ''), 'conflict'); // no baseline
  assert.equal(D('a', 'b', 'a'), 'pull'); // only remote moved
  assert.equal(D('b', 'a', 'a'), 'push'); // only local moved
  assert.equal(D('b', 'c', 'a'), 'conflict'); // both moved
  assert.equal(D(null, null, null), 'in-sync');
});
test('collab ops: make/sort ordering by lamport, clientId, id', () => {
  const op = L.makeCollabOp('ana', 3, 'update', { blockId:'b1', text:'Hi' });
  assert.equal(op.clientId, 'ana'); assert.equal(op.lamport, 3);
  assert.equal(op.type, 'update'); assert.equal(op.blockId, 'b1');
  assert.equal(op.text, 'Hi'); assert.ok(op.id);
  assert.equal(L.makeCollabOp('ana', 3, 'bogus', {}).type, 'update');
  const ops = [L.makeCollabOp('bob', 2, 'update', { blockId:'b1', text:'b2' }),
    L.makeCollabOp('ana', 2, 'update', { blockId:'b1', text:'a2' }),
    L.makeCollabOp('ana', 1, 'insert', { block:{ id:'b1', kind:'action', text:'x' } })];
  const sorted = L.sortCollabOps(ops);
  assert.deepEqual(sorted.map(o => o.clientId + o.lamport), ['ana1','ana2','bob2']);
  assert.equal(ops[0].clientId, 'bob'); // input order untouched
});
test('collab apply: insert/update/delete/move, idempotent, missing ignored', () => {
  const base = [L.block('sceneHeading','INT. A - DAY'), L.block('action','One.')];
  const [h, one] = base;
  const ins = L.makeCollabOp('ana', 1, 'insert',
    { block:{ id:'nb', kind:'dialogue', text:'New.' }, afterId: h.id });
  let out = L.applyCollabOp(base, ins);
  assert.deepEqual(out.map(b => b.id), [h.id, 'nb', one.id]);
  out = L.applyCollabOp(out, ins); // re-apply: update in place, no duplicate
  assert.deepEqual(out.map(b => b.id), [h.id, 'nb', one.id]);
  assert.equal(base.length, 2); // original untouched
  const upd = L.makeCollabOp('ana', 2, 'update', { blockId:'nb', text:'Edited.' });
  assert.equal(L.applyCollabOp(out, upd)[1].text, 'Edited.');
  assert.equal(out[1].text, 'New.'); // immutable-ish
  const missing = L.makeCollabOp('ana', 3, 'update', { blockId:'ghost', text:'x' });
  assert.deepEqual(L.applyCollabOp(out, missing).map(b => b.id), out.map(b => b.id));
  const move = L.makeCollabOp('ana', 4, 'move', { blockId:'nb', afterId: one.id });
  assert.deepEqual(L.applyCollabOp(out, move).map(b => b.id), [h.id, one.id, 'nb']);
  const moveGhost = L.makeCollabOp('ana', 5, 'move', { blockId:'ghost', index:0 });
  assert.deepEqual(L.applyCollabOp(out, moveGhost).map(b => b.id), out.map(b => b.id));
  const del = L.makeCollabOp('ana', 6, 'delete', { blockId:'nb' });
  assert.deepEqual(L.applyCollabOp(out, del).map(b => b.id), [h.id, one.id]);
  assert.deepEqual(L.applyCollabOp(out, del).length, 2);
  const delGhost = L.makeCollabOp('ana', 7, 'delete', { blockId:'ghost' });
  assert.equal(L.applyCollabOp(out, delGhost).length, 3);
});
test('collab merge: dedupe by op id, deterministic winner on same-block conflict', () => {
  const base = [{ id:'b1', kind:'action', text:'Original.' }];
  // Two clients edit the same block at the same lamport: sorted order applies
  // ana then bob, so bob (later clientId) wins on every replica.
  const anaEdit = L.makeCollabOp('ana', 5, 'update', { blockId:'b1', text:'Ana version.' });
  const bobEdit = L.makeCollabOp('bob', 5, 'update', { blockId:'b1', text:'Bob version.' });
  assert.equal(L.applyCollabOps(base, [anaEdit, bobEdit])[0].text, 'Bob version.');
  assert.equal(L.applyCollabOps(base, [bobEdit, anaEdit])[0].text, 'Bob version.');
  // Higher lamport wins regardless of clientId.
  const anaLater = L.makeCollabOp('ana', 6, 'update', { blockId:'b1', text:'Ana later.' });
  assert.equal(L.applyCollabOps(base, [bobEdit, anaLater])[0].text, 'Ana later.');
  // Duplicate delivery of the same op is applied once.
  const ins = L.makeCollabOp('ana', 1, 'insert',
    { block:{ id:'b2', kind:'action', text:'Inserted.' } });
  const merged = L.applyCollabOps(base, [ins, ins, anaEdit, anaEdit]);
  assert.deepEqual(merged.map(b => b.id), ['b1','b2']);
  assert.equal(merged[0].text, 'Ana version.');
  assert.equal(base[0].text, 'Original.'); // input untouched
});
test('prunePresence: ttl window, array + map forms', () => {
  const now = 100000;
  const peers = [{ name:'Ana', lastSeen: now - 1000 },
    { name:'Bob', lastSeen: now - 60000 }, { name:'Cid' }, 'junk'];
  assert.deepEqual(L.prunePresence(peers, now, 30000).map(p => p.name), ['Ana']);
  assert.deepEqual(L.prunePresence(peers, now, 120000).map(p => p.name), ['Ana','Bob']);
  const map = { a:{ name:'Ana', at: now }, b:{ name:'Bob', ts: now - 99999 } };
  assert.deepEqual(Object.keys(L.prunePresence(map, now, 30000)), ['a']);
  assert.deepEqual(L.prunePresence(null, now, 30000), []);
});
test('compareVersions / isNewerVersion', () => {
  assert.equal(L.compareVersions('1.3.0', '1.2.0'), 1);
  assert.equal(L.compareVersions('1.2.0', '1.3.0'), -1);
  assert.equal(L.compareVersions('v1.3.0', '1.3.0'), 0);
  assert.equal(L.compareVersions('1.3', '1.3.0'), 0);
  assert.equal(L.compareVersions('2.0.0', '1.9.9'), 1);
  assert.equal(L.compareVersions('1.10.0', '1.9.1'), 1); // numeric, not lexical
  assert.equal(L.compareVersions('1.3.0-beta', '1.3.0'), -1);
  assert.equal(L.compareVersions('1.3.0', '1.3.0-beta'), 1);
  assert.equal(L.compareVersions('1.3.0-beta.2', '1.3.0-beta.10'), -1);
  assert.equal(L.compareVersions('', '0.0.0'), 0);
  assert.equal(L.isNewerVersion('1.3.0', '1.2.0'), true);
  assert.equal(L.isNewerVersion('1.2.0', '1.2.0'), false);
  assert.equal(L.isNewerVersion('v1.2.1', '1.2.0'), true);
});
test('templateState: sample openings per format (stage/comic/sitcom)', () => {
  const stage = L.templateState('stage');
  assert.equal(stage.blocks[1].kind, 'action'); // stage direction, no slugline
  assert.ok(!stage.blocks.some(b => b.kind === 'sceneHeading'));
  const comic = L.templateState('comic');
  assert.ok(comic.blocks.some(b => b.kind === 'centered' && /CAPTION/.test(b.text)));
  const sitcom = L.templateState('sitcom');
  assert.match(sitcom.blocks[2].text, /^[A-Z ]+\.$/); // caps stage direction
  for (const tpl of L.TEMPLATES)
    assert.ok(tpl.sampleKinds.every(k => L.KINDS.includes(k)), tpl.id);
  const named = L.templateState('tv-hour', { title:'Serial', author:'Ana' });
  assert.equal(named.beats.length, 6); assert.equal(named.beats[0].act, 'Teaser');
});
test('collab insert/move by index; update can change kind', () => {
  const base = [{ id:'a', kind:'action', text:'A' }, { id:'b', kind:'action', text:'B' }];
  const ins = L.makeCollabOp('ana', 1, 'insert',
    { block:{ id:'x', kind:'action', text:'X' }, index: 0 });
  assert.deepEqual(L.applyCollabOp(base, ins).map(b => b.id), ['x','a','b']);
  const move = L.makeCollabOp('ana', 2, 'move', { blockId:'a', index: 99 });
  assert.deepEqual(L.applyCollabOp(base, move).map(b => b.id), ['b','a']); // clamped
  const kind = L.makeCollabOp('ana', 3, 'update', { blockId:'a', kind:'character' });
  const out = L.applyCollabOp(base, kind);
  assert.equal(out[0].kind, 'character'); assert.equal(out[0].text, 'A');
  assert.equal(base[0].kind, 'action');
});
test('budget/call-sheet/sync helpers tolerate garbage input', () => {
  assert.equal(L.budgetTotals('junk').total, 0);
  assert.deepEqual(L.budgetSuggestions(null).filter(i => i.category === 'cast'), []);
  assert.match(L.budgetCSV(null), /TOTAL \(RON\)/);
  assert.match(L.budgetHTML(null), /budgetTopsheet/);
  assert.equal(L.callSheetData(null, 'd1'), null);
  assert.equal(L.callSheetHTML({}, 'd1'), null);
  assert.notEqual(L.hashString('a'), L.hashString('A'));
  assert.equal(L.applyCollabOps(null, null).length, 0);
  assert.deepEqual(L.sortCollabOps(null), []);
});

/* ================= P5 fidelity tests ================= */
const fs = require('node:fs'); const path = require('node:path');
const SAMPLES = path.join(__dirname, '..', '..', 'fidelity', 'samples');
const readSample = name => L.parseFDX(fs.readFileSync(path.join(SAMPLES, name), 'utf8'));

test('P5 FDX import: genuine FD sample corpus (body Content first, TitlePage later)', () => {
  // rsdoiel genuine FD v3: 17 typed paragraphs incl. trailing empty General.
  const s02 = readSample('rsdoiel-sample-02.fdx');
  assert.equal(s02.blocks.length, 17);
  assert.equal(s02.blocks.filter(b => b.kind === 'sceneHeading').length, 3);
  assert.equal(s02.title, ''); // empty TitlePage; never misread from body
  assert.ok(!s02.blocks.some(b => /SAMPLE/.test(b.text)));
  const s03 = readSample('rsdoiel-sample-03.fdx');
  assert.equal(s03.blocks.length, 8);
  assert.match(s03.title, /SAMPLE 03/);
  assert.equal(s03.author, 'Jane Doe');
  assert.equal(s03.titlePage.copyright, 'Copyright (c) 2018');
  assert.equal(s03.titlePage.draftDate, '2018-01-01');
  // Untyped <Paragraph><DualDialogue> wrapper -> left/right block pairs.
  const dual = readSample('dual-dialogue.fdx');
  assert.deepEqual(dual.blocks.map(b => [b.kind, b.text, b.dual]),
    [['character','GIRL','left'],['dialogue','Hey!','left'],
     ['character','GUY','right'],['dialogue','Hello!','right']]);
  // Brick-and-Steel: 84 core nodes = 87 desktop blocks (the one dual node
  // expands to 4 left/right blocks STEEL/BRICK), 8 scenes.
  const brick = readSample('Brick-and-Steel.fdx');
  assert.equal(brick.blocks.length, 87);
  assert.equal(brick.blocks.filter(b => b.kind === 'sceneHeading').length, 8);
  assert.deepEqual(brick.blocks.filter(b => b.dual).map(b => [b.text, b.dual]),
    [['STEEL','left'],['Screw retirement.','left'],
     ['BRICK','right'],['Screw retirement.','right']]);
  // Every sample parses non-empty and sane (no title-page/settings leakage).
  for (const f of fs.readdirSync(SAMPLES).filter(x => x.endsWith('.fdx'))) {
    const r = readSample(f);
    assert.ok(r.blocks.length >= 1, f);
    assert.ok(r.blocks.some(b => b.text.trim()), f + ' has text');
    assert.ok(r.blocks.every(b => L.KINDS.includes(b.kind)), f + ' kinds');
    assert.ok(!r.blocks.some(b => /Courier Final Draft|ElementSettings/.test(b.text)), f);
  }
});

test('P5 FDX import: namespaces, CDATA, hex entities, self-closing, single quotes', () => {
  const xml = `<?xml version="1.0"?><fd:FinalDraft xmlns:fd="urn:x" Version="3">
    <fd:Content>
      <fd:Paragraph Type='Scene Heading'><fd:Text>INT. CAF&#xC9; - DAY</fd:Text></fd:Paragraph>
      <fd:Paragraph Type="Action"><fd:Text><![CDATA[A < B & C]]></fd:Text></fd:Paragraph>
      <fd:Paragraph Type="General"/>
      <fd:Paragraph><fd:DualDialogue>
        <fd:Paragraph Type="Character"><fd:Text>ANA</fd:Text></fd:Paragraph>
        <fd:Paragraph Type="Dialogue"><fd:Text>Salut &#x219;!</fd:Text></fd:Paragraph>
        <fd:Paragraph Type="Character"><fd:Text>ION</fd:Text></fd:Paragraph>
        <fd:Paragraph Type="Dialogue"><fd:Text>Hei.</fd:Text></fd:Paragraph>
      </fd:DualDialogue></fd:Paragraph>
    </fd:Content>
    <fd:TitlePage><fd:Content>
      <fd:Paragraph Alignment="Center"><fd:Text></fd:Text></fd:Paragraph>
      <fd:Paragraph Alignment="Center"><fd:Text>REAL TITLE</fd:Text></fd:Paragraph>
      <fd:Paragraph Alignment="Center"><fd:Text>written by</fd:Text></fd:Paragraph>
      <fd:Paragraph Alignment="Center"><fd:Text>Ana</fd:Text></fd:Paragraph>
    </fd:Content></fd:TitlePage></fd:FinalDraft>`;
  const r = L.parseFDX(xml);
  assert.equal(r.title, 'REAL TITLE'); assert.equal(r.author, 'Ana');
  assert.equal(r.blocks[0].text, 'INT. CAFÉ - DAY');
  assert.equal(r.blocks[1].text, 'A < B & C');
  assert.deepEqual(r.blocks.slice(3).map(b => b.dual), ['left','left','right','right']);
  assert.match(r.blocks[4].text, /Salut/);
});

test('P5 geometry: FD defaults in GEOMETRY, wrap widths, A4 fixed measure', () => {
  const G = L.GEOMETRY, E = G.elements;
  assert.deepEqual([E.character.leftIn, E.character.rightIn, E.character.widthCh], [3.5, 7.25, 37]);
  assert.deepEqual([E.parenthetical.leftIn, E.parenthetical.rightIn, E.parenthetical.widthCh,
    E.parenthetical.firstLeftIn, E.parenthetical.firstWidthCh], [3.0, 5.5, 25, 2.9, 26]);
  assert.equal(E.transition.rightIn, 7.10);
  assert.equal(E.shot.spaceBeforeLines, 2); assert.equal(E.sceneHeading.spaceBeforeLines, 2);
  assert.equal(G.revisionAsteriskIn, 7.75);
  assert.deepEqual([G.sceneNumberLeftIn, G.sceneNumberRightIn], [0.75, 7.38]);
  assert.equal(G.pageNumberRightIn, 7.25);
  assert.deepEqual([G.page.Letter.linesPerPage, G.page.A4.linesPerPage], [54, 58]);
  assert.equal(E.action.widthCh, 60); // A4 keeps 60ch, right margin shrinks
  // Parenthetical first line wraps at 26ch, following lines at 25ch.
  const par = '(' + 'word '.repeat(12).trim() + ')';
  const lines = L.wrapLines(par, 25, 26);
  assert.ok(lines[0].text.length <= 26 && lines.length >= 2);
  assert.ok(lines.slice(1).every(l => l.text.length <= 25));
  const p = L.paginate([L.block('action', 'x'.repeat(60))], { pageSize: 'A4' });
  assert.equal(p.capacity, 58); assert.equal(p.pages[0][0].lines, 1); // 60ch fits A4
  // Shot space-before: 2 blank lines in pagination (action 1 + shot 2 + 1).
  const blocks = [L.block('action', 'Before.'), L.block('shot', 'CLOSE UP'),
    L.block('action', 'After.')];
  const pg = L.paginate(blocks, {});
  assert.equal(pg.pages.flat().length, 3);
  const html = L.printHTML(L.normalizeState({ title: 'T', blocks }),
    { paginated: true, sceneNumbers: true });
  assert.match(html, /\.p\.shot[^{]*\{margin-top:2em\}/);
  assert.match(html, /margin-left:2\.00in;width:3\.75in/); // character cue 3.50in
  assert.match(html, /text-indent:-0\.10in/); // parenthetical first line
  assert.match(html, /\.sceneNumL\{position:absolute;left:0\.75in\}/);
  assert.match(html, /\.sceneNumR\{position:absolute;left:7\.38in\}/);
  assert.match(html, /\.revMark\{position:absolute;left:7\.75in\}/);
  assert.match(html, /\.pageLabel\{text-align:right;margin-right:0\.25in\}/); // ends 7.25in
});

test('P5 FDX export: FD shape, order, round-trip blocks/title/revision/dual', () => {
  const s = L.parseFountain('Title: Bacău\nAuthor: Fredy\n\nINT. LICEU - ZI\n\n' +
    'MARIA\n(șoptind)\nNu trebuia. [[fix]]\n\nION ^\nBa da.\n\nCUT TO:\n');
  s.revision = { enabled: true, color: 'Tan' }; s.blocks[1].rev = 'Tan';
  s.titlePage = { contact: 'fredy@example.com', draftDate: '2026-12-22', copyright: '' };
  const fdx = L.toFDX(s);
  assert.match(fdx, /<FinalDraft DocumentType="Script" Template="No" Version="3">/);
  const order = ['<Content>', '<HeaderAndFooter', '<PageLayout', '<ElementSettings Type="General">',
    '<TitlePage>', '<SmartType>', '<MoresAndContinueds>', '<LockedPages',
    '<Revisions', '<SceneNumberOptions'];
  const idx = order.map(t => fdx.indexOf(t));
  assert.ok(idx.every(i => i >= 0), 'all FD sections present: ' + order.join(','));
  assert.deepEqual(idx, [...idx].sort((a, b) => a - b), 'FD element order');
  assert.ok(!/<Element[\s>]/.test(fdx), 'no custom wrapper elements');
  assert.match(fdx, /<ElementSettings Type="Character"><FontSpec[^>]*Style="AllCaps"\/>/);
  assert.match(fdx, /<ParagraphSpec Alignment="Left" FirstIndent="0\.00" Leading="Regular" LeftIndent="3\.50" RightIndent="7\.25" SpaceBefore="12"/);
  assert.match(fdx, /<ParagraphSpec Alignment="Left" FirstIndent="-0\.10" Leading="Regular" LeftIndent="3\.00" RightIndent="5\.50" SpaceBefore="0"/);
  assert.match(fdx, /<Behavior PaginateAs="Character" ReturnKey="Dialogue" Shortcut="3"\/><Outline\/>/);
  assert.match(fdx, /BreakDialogueAndActionAtSentences="Yes"/);
  assert.match(fdx, /<DynamicLabel Type="Page #"\/>/);
  assert.match(fdx, /<Tabstop Position="7\.25" Type="Right"\/>/);
  assert.match(fdx, /<Revisions ActiveSet="9" Location="7\.75" RevisionMode="Yes"/);
  assert.match(fdx, /Name="Tan"/); assert.match(fdx, /Name="2nd Tan"/);
  assert.match(fdx, /<SceneNumberOptions LeftLocation="0\.75" NumberScheme="1A" RightLocation="7\.38"/);
  const back = L.parseFDX(fdx);
  assert.equal(back.title, 'Bacău'); assert.equal(back.author, 'Fredy');
  assert.equal(back.titlePage.contact, 'fredy@example.com');
  assert.equal(back.titlePage.draftDate, '2026-12-22');
  assert.deepEqual(back.blocks.map(b => [b.kind, b.dual || '-']),
    s.blocks.map(b => [b.kind, b.dual || '-']));
  assert.equal(back.revision.color, 'Tan');
  assert.equal(back.blocks[1].rev, 'Tan');
  assert.match(back.blocks[3].text, /\[\[fix\]\]/);
});

test('P5 revision cycle: Tan + 2nd cycle normalize, FDX parse, tints', () => {
  assert.equal(L.REVISION_COLORS.length, 20);
  assert.deepEqual(Object.keys(L.REVISION_TINTS).sort(), [...L.REVISION_COLORS].sort());
  assert.equal(L.REVISION_TINTS['2nd Tan'], L.REVISION_TINTS.Tan);
  const n = L.normalizeState({ blocks: [{ kind: 'action', text: 'x', rev: '2nd blue' }],
    revision: { enabled: true, color: '2nd blue' } });
  assert.equal(n.revision.color, '2nd Blue');
  assert.equal(n.blocks[0].rev, '2nd Blue');
  assert.equal(L.normalizeState({ revision: { enabled: true, color: 'tan' } }).revision.color, 'Tan');
  // Foreign FDX naming the set '2nd blue' in Name, hex in Color.
  const foreign = '<FinalDraft Version="3"><Content>' +
    '<Paragraph Type="Action" RevisionID="2"><Text>Changed.</Text></Paragraph></Content>' +
    '<Revisions ActiveSet="2" Location="7.75" RevisionMode="Yes">' +
    '<Revision ID="1" Name="Blue" Color="#00000000FFFF"/>' +
    '<Revision ID="2" Name="2nd blue" Color="#00000000FFFF"/></Revisions></FinalDraft>';
  const r = L.parseFDX(foreign);
  assert.equal(r.revision.color, '2nd Blue');
  assert.equal(r.blocks[0].rev, '2nd Blue');
  // Round-trip a 2nd-cycle colour through our own export.
  const s = L.parseFountain('INT. ROOM - DAY\n\nAction.\n');
  s.revision = { enabled: true, color: '2nd Cherry' }; s.blocks[1].rev = '2nd Cherry';
  const back = L.parseFDX(L.toFDX(s));
  assert.equal(back.revision.color, '2nd Cherry');
  assert.equal(back.blocks[1].rev, '2nd Cherry');
  // Print tint lookup resolves 2nd-cycle colours.
  s.settings.coloredRevisionPages = true;
  assert.match(L.printHTML(s, { paginated: true }), /background:#ffd9e2/);
});

test('P5 performance: paginate 360-scene synthetic under 50ms budget', () => {
  const blocks = [];
  for (let sc = 0; sc < 360; sc++) {
    blocks.push(L.block('sceneHeading', 'INT. ROOM ' + sc + ' - DAY'));
    blocks.push(filler(12));
    blocks.push(L.block('character', 'MARIA'));
    blocks.push(L.block('dialogue', 'A line of dialogue here. And another sentence follows.'));
  }
  L.paginate(blocks, {}); // warm-up (JIT), as in the live editor
  const times = [];
  let p = null;
  for (let k = 0; k < 3; k++) {
    const t0 = performance.now(); p = L.paginate(blocks, {});
    times.push(performance.now() - t0);
  }
  const best = Math.min(...times);
  console.log('paginate 360 scenes: ' + times.map(t => t.toFixed(1)).join('/') +
    'ms, pages=' + p.pageCount);
  assert.ok(p.pageCount >= 100);
  assert.ok(best < 50, 'paginate best ' + best.toFixed(1) + 'ms over 50ms budget');
});

/* ================= v1.3.2 declutter ================= */
test('v1.3.2 modes: every view in exactly one of 4 modes', () => {
  assert.deepEqual(L.UI_MODES.map(m => m.id), ['write','plan','produce','analyze']);
  const all = L.UI_MODES.flatMap(m => m.views);
  assert.deepEqual([...all].sort(), [...L.UI_VIEWS].sort());
  assert.equal(new Set(all).size, L.UI_VIEWS.length);
  assert.equal(L.modeOfView('editor'), 'write');
  assert.equal(L.modeOfView('corkboard'), 'plan');
  assert.equal(L.modeOfView('production'), 'produce');
  assert.equal(L.modeOfView('analytics'), 'analyze');
  // sub-nav anchors point at real views; Write has no sub-nav
  for (const m of L.UI_MODES) for (const sub of m.sub)
    assert.ok(L.UI_VIEWS.includes(sub.view), m.id + ' sub ' + sub.view);
  assert.equal(L.UI_MODES[0].sub.length, 0);
});
test('v1.3.2 command palette: defs unique, views covered, labels resolve EN+RO', () => {
  const ids = L.COMMAND_DEFS.map(d => d.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate command ids');
  for (const v of L.UI_VIEWS) assert.ok(ids.includes('view:' + v), 'missing view cmd ' + v);
  for (const d of L.COMMAND_DEFS) {
    assert.notEqual(L.t('en', d.labelKey), d.labelKey, 'EN label ' + d.id);
    assert.notEqual(L.t('ro', d.labelKey), d.labelKey, 'RO label ' + d.id);
  }
  assert.ok(ids.includes('exportPdf') && ids.includes('settings') && ids.includes('toggleInspector'));
});
test('v1.3.2 fuzzy filter: subsequence, ranking, diacritics-insensitive', () => {
  const label = d => L.t('en', d.labelKey);
  assert.equal(L.filterCommands(L.COMMAND_DEFS, 'pdf', label)[0].id, 'exportPdf');
  assert.equal(L.filterCommands(L.COMMAND_DEFS, 'exp pdf', label)[0].id, 'exportPdf');
  assert.ok(L.filterCommands(L.COMMAND_DEFS, 'shot', label).some(d => d.id === 'view:production'));
  assert.equal(L.filterCommands(L.COMMAND_DEFS, 'zzzzqq', label).length, 0);
  assert.equal(L.filterCommands(L.COMMAND_DEFS, '', label).length, L.COMMAND_DEFS.length);
  assert.ok(L.fuzzyScore('scrie', 'Scrie') > 0);
  assert.ok(L.fuzzyScore('analizeaza', 'Analizează') > 0);
  assert.equal(L.fuzzyScore('xyz', 'Editor'), -1);
});
test('v1.3.2 i18n: new declutter keys present EN+RO, key sets identical', () => {
  const en = Object.keys(L.I18N.en).sort(), ro = Object.keys(L.I18N.ro).sort();
  assert.deepEqual(ro, en);
  for (const k of ['modeWrite','modePlan','modeProduce','modeAnalyze','commandPalette',
    'palettePlaceholder','toggleInspector','toggleNavigator','moreActions','settingsTitle'])
    assert.ok(L.I18N.en[k] && L.I18N.ro[k], k);
});
test('v1.3.2 DOM structure: decluttered chrome counts', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  const header = html.slice(html.indexOf('<header id="topbar">'), html.indexOf('</header>'));
  const headerButtons = (header.match(/<button/g) || []).length;
  // 4 modes + Export PDF + overflow = 6 (was 11 tabs + 19 tools = 30)
  assert.equal(headerButtons, 6, 'topbar buttons: ' + headerButtons);
  assert.ok(!html.includes('id="tabs"') && !html.includes('class="tools"'), 'tab/tool sprawl removed');
  assert.ok(!html.includes('id="authorInput"'), 'author input out of chrome');
  assert.ok(html.includes('class="inspector-hidden"'), 'inspector hidden by default');
  assert.ok(html.includes('id="palette"') && html.includes('id="overflowMenu"') &&
    html.includes('id="settingsPop"') && html.includes('id="elementPicker"'));
  const footer = html.slice(html.indexOf('<footer id="statusbar">'), html.indexOf('</footer>'));
  assert.equal((footer.match(/<button/g) || []).length, 2, 'statusbar quiet toggles');
  for (const id of ['pageNote','sceneNote','wordNote','elementNote','savedNote'])
    assert.ok(footer.includes('id="' + id + '"'), 'status ' + id);
  // status bar is after main (bottom), subnav hidden by default (Write home)
  assert.ok(html.indexOf('<footer id="statusbar">') > html.indexOf('</main>'));
  assert.ok(html.includes('<nav id="subnav" aria-label="Section" hidden>'));
  assert.ok(html.includes('v2.4.10') && !html.includes('v1.3.3'));
});
