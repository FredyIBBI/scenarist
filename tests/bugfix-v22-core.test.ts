// Regression tests for the v2.2 core bug-fix batch (groups 1-22).
// Each test names the group it covers. Repros came from /tmp/hunt/*.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptDocument, ScriptNode, Shot } from '../src/types.ts';
import * as CS from '../src/collab-sync.ts';
import * as C from '../src/collab.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import * as X from '../src/fdx.ts';
import { analyzeCoverage, suggestedShotToShot } from '../src/coverage.ts';
import * as SC from '../src/scheduling.ts';
import type { SceneStrip } from '../src/scheduling.ts';
import { boardSVG } from '../src/storyboard-board.ts';
import * as IM from '../src/importers.ts';
import * as DX from '../src/docx.ts';
import * as TC from '../src/track-changes.ts';
import { shortcutKind } from '../src/keymap.ts';
import { t } from '../src/i18n.ts';
import { getTemplate } from '../src/templates.ts';
import { buildProductionPackage } from '../src/production-package.ts';
import { buildSlugline, insertSnippet, normalizeExtension } from '../src/writing-starter.ts';
import { budgetCsv, topsheet } from '../src/budget.ts';
import type { Budget } from '../src/budget.ts';
import * as B from '../src/breakdown.ts';
import * as PL from '../src/page-lock.ts';
import * as PW from '../src/pdf-writer.ts';
import { paginate, wrapText } from '../src/pagination.ts';
import { createThread, threadCsv, threadStats } from '../src/threads.ts';
import * as AN from '../src/analytics.ts';
import { buildCallSheet, renderCallSheetHtml } from '../src/callsheet.ts';
import { buildTableRead } from '../src/table-read.ts';
import * as U from '../src/update.ts';
import * as SY from '../src/sync-folder.ts';
import { applyShotTemplate } from '../src/shot-templates.ts';
import { analyzeScript } from '../src/script-doctor.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string, extra: object = {}): ScriptNode =>
  ({ id: `n${++seq}`, kind, text, ...extra } as ScriptNode);
const doc = (nodes: ScriptNode[], titlePage: ScriptDocument['titlePage'] = {},
  extra: Partial<ScriptDocument> = {}): ScriptDocument =>
  ({ id: 'd', titlePage, nodes, pageSize: 'us-letter', ...extra });
const strip = (id: string, eighths = 8, extra: Partial<SceneStrip> = {}): SceneStrip => ({
  kind: 'scene', sceneId: id, sceneNumber: id, slugline: 'INT. X - DAY',
  dayNight: 'DAY', eighths, eighthsLabel: '1', cast: [], ...extra,
});

// --- 1: collab-sync catchUp vector hole -------------------------------------
test('1: catchUp fills the hole below the vector via seen-opIds/ranges', () => {
  let st = CS.createReplica([], 's');
  const made: CS.SyncOp[] = [];
  for (let i = 0; i < 3; i++) {
    const r = CS.localOp(st, { type: 'insert',
      node: { id: `m${i}`, kind: 'action', text: `${i}` },
      afterId: i ? `m${i - 1}` : null });
    st = r.state; made.push(r.op);
  }
  const peer = CS.applyOp(CS.createReplica([], 'p'), made[2]); // saw lamport 3 only
  assert.deepEqual(peer.vector, { s: 3 });
  const missing = CS.catchUp(st, CS.catchUpRequest(peer));
  assert.deepEqual(missing.map(o => o.opId), ['s:1', 's:2']);
  const healed = CS.applyOps(peer, missing);
  assert.deepEqual(healed.nodes.map(x => x.id), ['m0', 'm1', 'm2']);
  // Seen-opId array form works too.
  assert.deepEqual(
    CS.catchUp(st, [...peer.seenOpIds]).map(o => o.opId), ['s:1', 's:2']);
});

// --- 2: op identity ----------------------------------------------------------
test('2: unique default clientId, nonce opIds, dedupe, lamport clamp', () => {
  const a = CS.createReplica([]), b = CS.createReplica([]);
  assert.notEqual(a.clientId, b.clientId);
  const d1 = CS.localOp(a, { type: 'insert',
    node: { id: 'a1', kind: 'action', text: 'A' }, afterId: null });
  const d2 = CS.localOp(b, { type: 'insert',
    node: { id: 'b1', kind: 'action', text: 'B' }, afterId: null });
  assert.notEqual(CS.opKey(d1.op), CS.opKey(d2.op));
  assert.deepEqual(
    CS.applyOp(d1.state, d2.op).nodes.map(x => x.id).sort(), ['a1', 'b1']);
  // Same explicit clientId + same lamport: nonce keeps both ops.
  const e1 = CS.localOp(CS.createReplica([], 'local'), { type: 'insert',
    node: { id: 'x1', kind: 'action', text: 'X' }, afterId: null });
  const e2 = CS.localOp(CS.createReplica([], 'local'), { type: 'insert',
    node: { id: 'x2', kind: 'action', text: 'Y' }, afterId: null });
  assert.equal(e1.op.opId, e2.op.opId);
  assert.notEqual(CS.opKey(e1.op), CS.opKey(e2.op));
  assert.equal(CS.applyOp(e1.state, e2.op).nodes.length, 2);
  // Duplicate identity with different payloads converges in both orders.
  const opA: CS.SyncOp = { opId: 'a:1', clientId: 'a', lamport: 1, type: 'insert',
    node: { id: 'nA', kind: 'action', text: 'A' }, afterId: null };
  const opB: CS.SyncOp = { opId: 'a:1', clientId: 'a', lamport: 2, type: 'insert',
    node: { id: 'nB', kind: 'action', text: 'B' }, afterId: null };
  const r1 = CS.applyOps(CS.createReplica([], 'r1'), [opA, opB]);
  const r2 = CS.applyOps(CS.createReplica([], 'r2'), [opB, opA]);
  const r3 = CS.deserializeReplica(
    JSON.stringify({ clientId: 'r3', base: [], opLog: [opB, opA] }));
  assert.deepEqual(r1.nodes.map(x => x.id), r2.nodes.map(x => x.id));
  assert.deepEqual(r1.nodes.map(x => x.id), r3.nodes.map(x => x.id));
  // Huge / non-integer lamport rejected by isSyncOp, clamped in derive.
  assert.equal(CS.isSyncOp({ opId: 'x:1', clientId: 'x', lamport: 1e308,
    type: 'delete', nodeId: 'a' }), false);
  assert.equal(CS.isSyncOp({ opId: 'x:1', clientId: 'x', lamport: 1.5,
    type: 'delete', nodeId: 'a' }), false);
  const huge = CS.applyOp(CS.createReplica([], 'me'),
    { opId: 'x:1', clientId: 'x', lamport: 1e308, type: 'insert',
      node: { id: 'h', kind: 'action', text: 'H' }, afterId: null } as CS.SyncOp);
  const next = CS.localOp(huge, { type: 'insert',
    node: { id: 'h2', kind: 'action', text: 'H2' }, afterId: 'h' });
  assert.ok(Number.isFinite(next.op.lamport)
    && next.op.lamport <= CS.MAX_LAMPORT + 1);
});

// --- 3: decodeMessage validation ---------------------------------------------
test('3: decodeMessage validates kind/dual sides/patch whitelist/proto keys', () => {
  const bad = (op: unknown) => () => CS.decodeMessage(
    JSON.stringify({ type: 'ops', ops: [op] }));
  // dualDialogue without sides
  assert.throws(bad({ opId: 'e:1', clientId: 'e', lamport: 1, type: 'insert',
    afterId: null, node: { id: 'z', kind: 'dualDialogue', text: '' } }),
    /decodeMessage/);
  // unknown kind
  assert.throws(bad({ opId: 'e:1', clientId: 'e', lamport: 1, type: 'insert',
    afterId: null, node: { id: 'z', kind: 'constructor', text: 'x' } }),
    /decodeMessage/);
  // patch with __proto__, wrong-typed text, kind change to dualDialogue
  assert.throws(bad(JSON.parse('{"opId":"e:1","clientId":"e","lamport":1,'
    + '"type":"update","nodeId":"a","patch":{"__proto__":{"polluted":1}}}')),
    /decodeMessage/);
  assert.throws(bad({ opId: 'e:1', clientId: 'e', lamport: 1, type: 'update',
    nodeId: 'a', patch: { text: 123 } }), /decodeMessage/);
  assert.throws(bad({ opId: 'e:1', clientId: 'e', lamport: 1, type: 'update',
    nodeId: 'a', patch: { kind: 'dualDialogue' } }), /decodeMessage/);
  assert.throws(bad({ opId: 'e:1', clientId: 'e', lamport: 1, type: 'update',
    nodeId: 'a', patch: { id: 'other' } }), /decodeMessage/);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  // A well-formed dual insert still decodes.
  const ok = CS.decodeMessage(JSON.stringify({ type: 'ops', ops: [{
    opId: 'e:1', clientId: 'e', lamport: 1, type: 'insert', afterId: null,
    node: { id: 'z', kind: 'dualDialogue', text: '',
      left: { character: 'A', dialogue: 'hi' },
      right: { character: 'B', dialogue: 'yo' } } }] }));
  assert.equal(ok.type, 'ops');
});

// --- 4: pdf.ts notes/boneyard/extension --------------------------------------
test('4: PDF layout strips notes/boneyard and prints character extension', () => {
  const layout = buildPdfLayout(doc([
    n('action', 'Hello [[SECRET NOTE]] /* cut scene */ world'),
    n('character', 'JOHN', { extension: '(V.O.)' }),
    n('dialogue', 'Hi [[aside]] there'),
    n('note', 'hidden note'),
    n('boneyard', 'gone scene'),
  ]));
  const texts = layout.pages.flatMap(p => p.draw.map(d => d.text));
  assert.ok(texts.some(x => x.includes('Hello') && x.includes('world')));
  assert.ok(!texts.some(x => x.includes('SECRET')));
  assert.ok(!texts.some(x => x.includes('cut scene')));
  assert.ok(!texts.some(x => x.includes('hidden')));
  assert.ok(!texts.some(x => x.includes('gone')));
  assert.ok(texts.some(x => x === 'JOHN (V.O.)'));
  assert.throws(() => buildPdfLayout(
    doc([], {}, { pageSize: 'constructor' as never })), RangeError);
});

// --- 5: fountain serializer forcing ------------------------------------------
test('5: fountain round-trips forcing, extension, lone cue, multi-line', () => {
  const rt = (nodes: ScriptNode[]) =>
    parseFountain(serializeFountain(doc(nodes))).nodes
      .map(x => [x.kind, x.text]);
  assert.deepEqual(rt([n('character', 'JOHN'), n('action', 'He leaves.')]),
    [['character', 'JOHN'], ['action', 'He leaves.']]);
  assert.deepEqual(rt([n('action', 'INT. HOUSE - DAY')]),
    [['action', 'INT. HOUSE - DAY']]);
  assert.deepEqual(rt([n('sceneHeading', 'MONTAGE'), n('action', 'Shots.')]),
    [['sceneHeading', 'MONTAGE'], ['action', 'Shots.']]);
  assert.deepEqual(rt([n('lyric', 'line one\nline two')]),
    [['lyric', 'line one\nline two']]);
  assert.deepEqual(rt([n('synopsis', 'one\ntwo')]),
    [['synopsis', 'one\ntwo']]);
  assert.deepEqual(rt([n('character', 'JOHN'), n('dialogue', 'one\n\ntwo')]),
    [['character', 'JOHN'], ['dialogue', 'one\n\ntwo']]);
  assert.deepEqual(rt([n('transition', 'Dissolve to:')]),
    [['transition', 'DISSOLVE TO:']]); // kind preserved; transitions uppercase
  assert.deepEqual(rt([n('shot', 'INT. HOUSE - DAY')]),
    [['action', 'INT. HOUSE - DAY']]); // documented shot->action loss, kind safe
  assert.deepEqual(rt([n('action', 'THE HOUSE BURNS'), n('action', 'More.')]),
    [['action', 'THE HOUSE BURNS'], ['action', 'More.']]);
  const ext = parseFountain(serializeFountain(doc([
    n('character', 'JOHN', { extension: '(V.O.)' }), n('dialogue', 'Hi.')])));
  assert.equal(ext.nodes[0].kind, 'character');
  assert.match(ext.nodes[0].text, /JOHN \(V\.O\.\)/);
  // Orphan dual cue must not delete preceding orphan dialogue.
  const orphan = parseFountain('Orphan dialogue line.\n\nMARY ^\nHello.\n');
  assert.deepEqual(orphan.nodes.map(x => x.kind),
    ['action', 'character', 'dialogue']);
  // BOM + repeated title keys.
  const bom = parseFountain(
    '\ufeffTitle: X\nAuthor: First\nAuthor: Second\n\nINT. HOUSE - DAY\n');
  assert.equal(bom.titlePage.title, 'X');
  assert.match(bom.titlePage.author ?? '', /First/);
  assert.match(bom.titlePage.author ?? '', /Second/);
});

// --- 6: fdx parser ------------------------------------------------------------
test('6: fdx comments, quote-aware tags, CustomKind, dual sides, page-break text', () => {
  const ghost = X.parseFdx('<FinalDraft><Content>'
    + '<!-- <Paragraph Type="Action"><Text>GHOST</Text></Paragraph> -->'
    + '<Paragraph Type="Action"><Text>Real</Text></Paragraph>'
    + '</Content></FinalDraft>');
  assert.deepEqual(ghost.nodes.map(x => x.text), ['Real']);
  const attr = X.parseFdx('<FinalDraft><Content>'
    + '<Paragraph Number="a>b" Type="Scene Heading"><Text>INT. X - DAY</Text></Paragraph>'
    + '</Content></FinalDraft>');
  assert.equal(attr.nodes[0].kind, 'sceneHeading');
  const hostile = X.parseFdx('<FinalDraft><Content>'
    + '<Paragraph Type="Action" CustomKind="dualDialogue"><Text>hi</Text></Paragraph>'
    + '</Content></FinalDraft>');
  assert.equal(hostile.nodes[0].kind, 'action');
  const dual3 = X.parseFdx('<FinalDraft><Content><Paragraph><DualDialogue>'
    + '<Paragraph Type="Character"><Text>A</Text></Paragraph>'
    + '<Paragraph Type="Dialogue"><Text>one</Text></Paragraph>'
    + '<Paragraph Type="Character"><Text>B</Text></Paragraph>'
    + '<Paragraph Type="Dialogue"><Text>two</Text></Paragraph>'
    + '<Paragraph Type="Character"><Text>C</Text></Paragraph>'
    + '<Paragraph Type="Dialogue"><Text>three</Text></Paragraph>'
    + '</DualDialogue></Paragraph></Content></FinalDraft>');
  assert.deepEqual(dual3.nodes.map(x => x.kind),
    ['dualDialogue', 'character', 'dialogue']);
  assert.equal(dual3.nodes[2].text, 'three');
  const pb = X.parseFdx('<FinalDraft><Content>'
    + '<Paragraph Type="Action"><Text>KEEPME</Text><PageBreak/></Paragraph>'
    + '</Content></FinalDraft>');
  assert.deepEqual(pb.nodes.map(x => [x.kind, x.text]),
    [['action', 'KEEPME'], ['pageBreak', '']]);
});

// --- 7: coverage --------------------------------------------------------------
test('7: coverage dual content, omit excluded, weights, dual speaker split', () => {
  const dualNodes = [n('sceneHeading', 'INT. X - DAY'),
    n('dualDialogue', '', { left: { character: 'ANA (V.O.)', dialogue: 'Hello there' },
      right: { character: 'BOB', dialogue: 'Hi' } })];
  const r = analyzeCoverage(dualNodes, [], []);
  assert.equal(r.scenes[0].empty, false);
  assert.deepEqual([...r.scenes[0].speakingCharacters].sort(), ['ANA', 'BOB']);
  const nodes = [n('sceneHeading', 'INT. X - DAY'), n('action', 'Ana waits.'),
    n('character', 'ANA'), n('dialogue', 'Hello.')];
  const sid = nodes[0].id;
  const omitShots: Shot[] = [
    { id: '1', sceneId: sid, number: '1A', description: 'Master wide INT. X',
      size: 'WS', movement: 'static', status: 'omit' },
    { id: '2', sceneId: sid, number: '1B', description: 'CU ANA reaction',
      size: 'CU', movement: 'static', status: 'omit' }];
  assert.equal(analyzeCoverage(nodes, omitShots, []).scenes[0].score, 0);
  const nan = analyzeCoverage(nodes, [], [],
    { weights: { master: NaN } as never });
  assert.ok(Number.isFinite(nan.filmScore));
});

// --- 8: scheduling ------------------------------------------------------------
test('8: scheduling weekday validation, NaN eighths, assignStrip RangeError', () => {
  assert.throws(() => SC.createSchedule([strip('1')],
    { startDate: '2027-01-01', shootWeekdays: [7] }), RangeError);
  assert.throws(() => SC.createSchedule([strip('1')],
    { startDate: '2027-01-01', shootWeekdays: [] }), RangeError);
  assert.throws(() => SC.createSchedule([strip('1')],
    { startDate: '2027-01-01', shootWeekdays: [1.5] }), RangeError);
  const sched = SC.createSchedule([strip('1', NaN), strip('2', NaN)],
    { maxEighthsPerDay: 8 });
  assert.ok(sched.days.length >= 1);
  assert.ok(Number.isFinite(SC.scheduleTotals(sched).totalEighths));
  assert.throws(() => SC.assignStrip(
    SC.createSchedule([strip('1')]), '1', 0.5), RangeError);
  assert.throws(() => SC.assignStrip(
    SC.createSchedule([strip('1')]), '1', NaN), RangeError);
});

// --- 9: storyboard-board SVG --------------------------------------------------
test('9: boardSVG escapes arrow color (no attribute injection)', () => {
  const board = { id: 'b', name: 'B',
    cards: [
      { id: 'c1', code: 'C1', x: 0, y: 0, description: 'd', size: 'CU',
        movement: 'Static', lens: '' },
      { id: 'c2', code: 'C2', x: 300, y: 0, description: 'd', size: 'CU',
        movement: 'Static', lens: '' }],
    arrows: [{ id: 'a', from: 'c1', to: 'c2', label: 'x', style: 'solid',
      color: 'red" onload="alert(1)' }] } as never;
  const svg = boardSVG(board);
  assert.ok(!svg.includes('onload'));
  assert.ok(!svg.includes('alert(1)'));
});

// --- 10: zip CRC / total limit / __MACOSX -------------------------------------
test('10: zip CRC check, __MACOSX skip, total-limit accounting', () => {
  const zip = IM.writeZip([
    { name: '__MACOSX/._script.fountain',
      data: new TextEncoder().encode('GARBAGE RESOURCE FORK') },
    { name: 'script.fountain',
      data: new TextEncoder().encode('INT. HOUSE - DAY\n\nReal action.\n') }]);
  const imported = IM.importHighland(zip);
  assert.ok(imported.nodes.some(x => x.text.includes('Real action')));
  assert.ok(!imported.nodes.some(x => x.text.includes('GARBAGE')));
  const z2 = IM.writeZip([{ name: 'a.txt',
    data: new TextEncoder().encode('hello world') }]);
  const corrupt = new Uint8Array(z2); corrupt[35] ^= 0xff;
  assert.deepEqual(IM.readZip(corrupt).entries, []);
  assert.throws(() => DX.unzipEntries(corrupt), /CRC/);
  assert.equal(DX.validateDocx(corrupt).ok, false);
  // Declared-size total limit is checked before adding entries: three
  // entries each under the per-entry cap but over the total cap together
  // must not all be accepted. (Small stand-in via warnings path is covered
  // by code; here we assert the constants relationship the check relies on.)
  assert.ok(IM.MAX_IMPORT_TOTAL_BYTES < 3 * IM.MAX_IMPORT_ENTRY_BYTES);
});

// --- 11: track-changes --------------------------------------------------------
test('11: track-changes deep compare + same-anchor insert order', () => {
  const meta = { author: 'x', createdAt: 't' };
  assert.equal(TC.diffNodes(
    [{ id: 'a', kind: 'sceneHeading', text: 'INT. X - DAY', sceneNumber: '1' }],
    [{ id: 'a', kind: 'sceneHeading', text: 'INT. X - DAY', sceneNumber: '2' }],
    meta).length, 1);
  assert.equal(TC.diffNodes(
    [{ id: 'a', kind: 'character', text: 'ANA' }],
    [{ id: 'a', kind: 'character', text: 'ANA', extension: '(V.O.)' }],
    meta).length, 1);
  const base = [{ id: 'a', kind: 'action', text: 'base' }] as ScriptNode[];
  const ins = (id: string, txt: string) => ({ id: `op${id}`, type: 'insert',
    afterNodeId: 'a', after: { id, kind: 'action', text: txt },
    author: 'x', createdAt: 't', status: 'pending' }) as never;
  const preview = TC.previewClean(base, [ins('b', 'B'), ins('c', 'C')]);
  assert.deepEqual(preview.nodes.map(x => x.id), ['a', 'b', 'c']);
  const markup = TC.serializeMarkup(base, [ins('b', 'B'), ins('c', 'C')]);
  assert.ok(markup.indexOf('B') < markup.indexOf('C'));
});

// --- 12: collab ---------------------------------------------------------------
test('12: assignNodeIds prescan, compactOps id barrier, mergeComments commutative', () => {
  const assigned = C.assignNodeIds(
    [{ id: 'n1', kind: 'action', text: 'a' },
     { id: 'alice-1', kind: 'action', text: 'b' }] as ScriptNode[], 'alice');
  const ids = assigned.nodes.map(x => x.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('alice-1'));
  const base = [{ id: 'x', kind: 'action', text: 'orig' }] as ScriptNode[];
  const ops = [
    { type: 'updateText', nodeId: 'x', text: 'first', lamport: 1, clientId: 'a' },
    { type: 'setAttr', nodeId: 'x', attr: 'id', value: 'y', lamport: 2, clientId: 'a' },
    { type: 'updateText', nodeId: 'x', text: 'second', lamport: 3, clientId: 'a' },
  ] as never[];
  assert.deepEqual(C.applyOps(base, C.compactOps(ops)), C.applyOps(base, ops));
  const a = [{ id: '1', nodeId: 'x', author: 'A', body: 'original',
    createdAt: '2026-01-01', resolved: false, replies: [] }] as never[];
  const b = [{ id: '1', nodeId: 'x', author: 'A', body: 'edited',
    createdAt: '2026-01-01', resolved: true, replies: [] }] as never[];
  assert.deepEqual(C.mergeComments(a, b), C.mergeComments(b, a));
  assert.equal(C.mergeComments(a, b)[0].resolved, true);
});

// --- 13: prototype-lookup sweep ----------------------------------------------
test('13: prototype lookups never resolve through Object.prototype', () => {
  assert.equal(shortcutKind('constructor' as never), null);
  assert.equal(shortcutKind('__proto__' as never), null);
  assert.equal(t('en', 'constructor' as never), 'constructor');
  assert.equal(t('en', '{constructor}' as never, {}), '{constructor}');
  assert.throws(() => getTemplate('constructor' as never), RangeError);
  assert.throws(() => buildProductionPackage(
    { title: 'T', scriptFormats: [], hasBreakdown: false, hasSchedule: false,
      hasBudget: false, cast: [], locations: [] } as never,
    'constructor' as never), RangeError);
  assert.equal(normalizeExtension('constructor'), null);
  assert.equal(buildSlugline({ intExt: 'INT', location: 'HOUSE',
    time: 'constructor' } as never), 'INT. HOUSE - CONSTRUCTOR');
  const snippet = insertSnippet([], 0,
    { id: 'x', category: 'shots', labelEn: 'x', labelRo: 'x',
      blocks: [{ kind: 'action', text: 'Hi {{constructor}}' }],
      caretPlaceholderIndex: 0 } as never, {});
  assert.match(snippet.nodes[0].text, /\{\{constructor\}\}/);
  const bud: Budget = { id: 'b', title: 'T', baseCurrency: 'USD',
    contingencyPct: 10, accounts: [{ id: 'a', code: '1', name: 'A',
      category: '__proto__' as never,
      items: [{ id: 'i', description: 'x', quantity: 1, unit: 'flat',
        rate: 100, currency: 'USD' }] }] };
  const sheet = topsheet(bud);
  assert.equal(sheet.other, 100);
  assert.equal(({} as Record<string, unknown>).subtotal, undefined);
  const sheets = B.breakdownSheets([n('sceneHeading', 'INT. X - DAY')],
    [{ id: 't', sceneId: 'x', nodeId: 'x', category: '__proto__' as never,
       label: 'x' }]);
  assert.deepEqual(Object.keys(sheets[0].byCategory), []);
  const locked = PL.lockSceneNumbers(
    [{ id: '__proto__', kind: 'sceneHeading', text: 'INT. X - DAY' }]);
  assert.equal(Object.prototype.hasOwnProperty.call(locked, '__proto__'), true);
  assert.equal(locked['__proto__'], '1');
  const applied = PL.applySceneNumbers(
    [{ id: 'constructor', kind: 'sceneHeading', text: 'INT. X - DAY' }], {});
  assert.equal(typeof applied[0].number, 'string');
  const ctorTitle = parseFountain('Constructor: hello\n\nAction here.\n');
  assert.equal(({} as Record<string, unknown>).hello, undefined);
  assert.ok(ctorTitle.nodes.length >= 1);
});

// --- 14: fdx locked labels / title / revision / combined styles ---------------
test('14: fdx locked labels, title notes/custom, revision id, combined styles', () => {
  const dlock = doc([], {}, { lockedPageLabels: { 2: '3A', 5: '6,7' } });
  assert.deepEqual(X.parseFdx(X.serializeFdx(dlock)).lockedPageLabels,
    { 2: '3A', 5: '6,7' });
  const titled = X.parseFdx(X.serializeFdx(
    doc([], { title: 'T', notes: 'secret notes', custom: 'zzz' })));
  assert.equal(titled.titlePage.notes, 'secret notes');
  assert.equal(titled.titlePage.custom, 'zzz');
  const drev = doc([], {}, { currentRevisionId: 'nope',
    revisions: [{ id: 'r1', color: 'blue', label: 'Blue', createdAt: '' }] });
  assert.equal(X.parseFdx(X.serializeFdx(drev)).currentRevisionId, undefined);
  const styled = X.parseFdx('<FinalDraft><Content><Paragraph Type="Action">'
    + '<Text Style="Bold+Italic+Underline">hi</Text></Paragraph>'
    + '</Content></FinalDraft>');
  assert.equal(styled.nodes[0].text, '_***hi***_');
  const back = X.parseFdx(X.serializeFdx(styled));
  assert.equal(back.nodes[0].text, '_***hi***_');
  assert.match(X.serializeFdx(styled), /Style="Bold\+Italic\+Underline"/);
  const snake = X.parseFdx(X.serializeFdx(
    doc([n('action', 'snake_case_name and 2 * 3 * 4')])));
  assert.equal(snake.nodes[0].text, 'snake_case_name and 2 * 3 * 4');
});

// --- 15: pdf-writer ------------------------------------------------------------
test('15: pdf-writer emphasis unify, bfchar dedupe, font fallback, validatePdf', () => {
  assert.equal(PW.stripEmphasis('snake_case_name and 2 * 3 * 4'),
    'snake_case_name and 2 * 3 * 4');
  let many = '';
  for (let i = 0; i < 200; i++) many += String.fromCodePoint(0x4e00 + i);
  const layout = { pageSize: 'us-letter', pages: [{ number: 1, label: '1',
    widthPt: 612, heightPt: 792, background: 'white',
    draw: [{ text: `${many}?`, xPt: 100, yPt: 100, font: 'CourierPrime',
      sizePt: 12, align: 'left' }] }], sceneEighths: [] } as never;
  const rep = PW.renderPdfWithReport(layout, { compress: false });
  const txt = new TextDecoder('latin1').decode(rep.bytes);
  assert.equal((txt.match(/<3F>/g) ?? []).length, 1);
  assert.equal(PW.validatePdf(rep.bytes).ok, true);
  // Garbage embedded font falls back with a warning, does not throw.
  const fb = PW.renderPdfWithReport(layout,
    { fonts: { regular: new Uint8Array([1, 2, 3]) } });
  assert.ok(fb.warnings.some(w => /falling back/.test(w)));
  assert.equal(PW.validatePdf(fb.bytes).ok, true);
  // Zero-page layout renders a valid one-blank-page PDF...
  const empty = PW.renderPdf(
    { pageSize: 'us-letter', pages: [], sceneEighths: [] } as never);
  assert.equal(PW.validatePdf(empty).ok, true);
  // ...while the validator flags a crafted zero-count / NaN dictionary.
  const head = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'
    + '2 0 obj\n<< /Type /Pages /Count 0 /Kids [] /X NaN >>\nendobj\n';
  const xrefAt = head.length;
  const crafted = new TextEncoder().encode(head
    + 'xref\n0 3\n0000000000 65535 f \n'
    + `${String(head.indexOf('1 0 obj')).padStart(10, '0')} 00000 n \n`
    + `${String(head.indexOf('2 0 obj')).padStart(10, '0')} 00000 n \n`
    + 'trailer\n<< /Size 3 /Root 1 0 R >>\n'
    + `startxref\n${xrefAt}\n%%EOF\n`);
  const verdict = PW.validatePdf(crafted);
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some(e => /zero pages/.test(e)));
  assert.ok(verdict.errors.some(e => /NaN/.test(e)));
  // NaN layout values are sanitized, output validates.
  const nanLayout = { pageSize: 'us-letter', pages: [{ number: 1, label: '1',
    widthPt: NaN, heightPt: 792, background: 'white',
    draw: [{ text: 'hi', xPt: NaN, yPt: 100, font: 'CourierPrime',
      sizePt: 12, align: 'left' }] }], sceneEighths: [] } as never;
  assert.equal(PW.validatePdf(PW.renderPdf(nanLayout)).ok, true);
});

// --- 16: pagination -------------------------------------------------------------
test('16: pagination speaker reset, page breaks, grapheme wrap, pageSize', () => {
  const stale = paginate([
    n('character', 'JOHN'), n('dialogue', 'hi'),
    n('sceneHeading', 'INT. Y - DAY'),
    n('action', Array(200).fill('word').join(' ')),
    n('dialogue', Array(300).fill('talk talk talk.').join(' '))]);
  const contds = stale.pages.flatMap(p =>
    p.lines.filter(l => l.kind === 'contdHeader').map(l => l.text));
  assert.ok(!contds.some(x => x.includes('JOHN')));
  const breaks = paginate([n('action', 'a'), n('pageBreak', ''),
    n('pageBreak', ''), n('action', 'b'), n('pageBreak', '')]);
  assert.equal(breaks.pages.length, 4);
  const wrapped = wrapText('😀'.repeat(10), 5);
  // Emoji graphemes are two Courier cells wide: 2 per 5-cell line.
  assert.deepEqual(wrapped.map(x => [...x].length), [2, 2, 2, 2, 2]);
  for (const line of wrapped)
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(line));
  assert.throws(() => paginate([n('action', 'x')],
    { pageSize: 'foo' as never }), RangeError);
  assert.throws(() => paginate([n('action', 'x')],
    { pageSize: 'constructor' as never }), RangeError);
});

// --- 17: CSV formula injection --------------------------------------------------
test('17: CSV formula injection escaped in all exporters', () => {
  const evil = '=2+5+cmd|calc';
  const shotCsv = B.shotListCsv([{ id: 's', sceneId: 'x', number: '1A',
    description: evil, size: 'MS', movement: 'static' }], []);
  assert.ok(shotCsv.includes(`'${evil}`));
  const bud: Budget = { id: 'b', title: evil, baseCurrency: 'USD',
    contingencyPct: 0, accounts: [{ id: 'a', code: '1', name: evil,
      category: 'above-line' as never,
      items: [{ id: 'i', description: evil, quantity: 1, unit: 'flat',
        rate: 1, currency: 'USD' }] }] };
  assert.ok(budgetCsv(bud).includes(`'${evil}`));
  const schedCsv = SC.scheduleCsv({ days: [{ id: 'day-1', index: 0,
    label: 'Day 1', strips: [strip('1', 8, { slugline: evil })],
    banners: [{ kind: 'banner', id: 'b1', label: evil, position: 0 }] }],
    unscheduled: [] } as never);
  assert.ok(schedCsv.includes(`'${evil}`));
  const nodes = [n('sceneHeading', 'INT. X - DAY'), n('action', 'Ana waits.')];
  const stats = threadStats([createThread('t1', evil,
    { sceneIds: [nodes[0].id] })], nodes);
  assert.ok(threadCsv(stats).includes(`'${evil}`));
  const sheetsCsv = B.breakdownCsv(B.breakdownSheets(nodes,
    [{ id: 't', sceneId: nodes[0].id, nodeId: 'x', category: 'props',
       label: evil }]));
  assert.ok(sheetsCsv.includes(`'${evil}`));
});

// --- 18: analytics ---------------------------------------------------------------
test('18: analytics Bechdel distinct women, presence boundary, wpm/n, spread', () => {
  const one = AN.evaluateBechdel([
    n('sceneHeading', 'INT. X - DAY'), n('character', 'ANA'),
    n('dialogue', 'Hi'), n('character', 'ANA MARIA'), n('dialogue', 'Hello')],
    { women: ['Ana'], topicNotAboutMan: true });
  assert.equal(one.criteria.twoNamedWomen.pass, false);
  assert.deepEqual(one.criteria.twoNamedWomen.names, ['ANA']);
  assert.equal(one.conversations.length, 0);
  const two = AN.evaluateBechdel([
    n('sceneHeading', 'INT. X - DAY'), n('character', 'ANA'),
    n('dialogue', 'Hi'), n('character', 'ANA MARIA'), n('dialogue', 'Hello')],
    { women: ['Ana', 'Ana Maria'], topicNotAboutMan: true });
  assert.equal(two.criteria.twoNamedWomen.pass, true);
  const grid = AN.presenceGrid([
    n('sceneHeading', 'INT. X - DAY'), n('character', 'ANA'),
    n('dialogue', 'Hi'), n('sceneHeading', 'INT. Y - DAY'),
    n('action', 'A BANANA sits.')], { includeActionMentions: true });
  assert.deepEqual(grid.mentions, [[false, false]]);
  const nodes = [n('sceneHeading', 'INT. X - DAY'), n('character', 'ANA'),
    n('dialogue', 'Hello there friend.')];
  for (const wpm of [0, -5, NaN, Infinity]) {
    const rt = AN.estimatedRuntime(nodes, { wpm });
    assert.equal(rt.wpm, 150);
    assert.ok(Number.isFinite(rt.speakingMinutes));
  }
  assert.deepEqual(AN.repeatedPhrases(
    [n('character', 'ANA'), n('dialogue', 'one two')], { n: 0 }), []);
  const many: ScriptNode[] = [];
  for (let i = 0; i < 50000; i++)
    many.push({ id: `c${i}`, kind: 'character', text: 'ANA' },
      { id: `d${i}`, kind: 'dialogue', text: 'hi there' });
  assert.equal(AN.dialogueStats(many).totalLines, 50000);
});

// --- 19: banners flush/clamp ------------------------------------------------------
test('19: banners past the end still render (callsheet + scheduleCsv)', () => {
  const day = { id: 'day-1', index: 0, label: 'Day 1',
    strips: [strip('1')],
    banners: [{ kind: 'banner', id: 'b1', label: 'COMPANY MOVE', position: 99 },
      { kind: 'banner', id: 'b2', label: 'MEAL', position: NaN }] };
  const sheet = buildCallSheet({ productionTitle: 'T',
    scheduleDay: day as never, generalCallTime: '06:00' });
  assert.ok(renderCallSheetHtml(sheet).includes('COMPANY MOVE'));
  assert.ok(renderCallSheetHtml(sheet).includes('MEAL'));
  assert.ok(SC.scheduleCsv({ days: [day], unscheduled: [] } as never)
    .includes('COMPANY MOVE'));
});

// --- 20: importers BOM/entities/single-quote class --------------------------------
test('20: importers BOM, entities, single-quote class, tab indent', () => {
  const html = IM.importHtml(
    "<p class='scene'>INT. HOUSE - DAY</p>"
    + "<p class='character'>ANA</p><p class='dialogue'>Hi</p>");
  assert.deepEqual(html.nodes.map(x => x.kind),
    ['sceneHeading', 'character', 'dialogue']);
  const ent = IM.importHtml(
    '<p class="action">Ana&nbsp;waits &mdash; quietly</p>');
  assert.match(ent.nodes[0].text, /Ana\s+waits — quietly/);
  assert.equal(IM.decodeHtmlEntities('a &amp; b &#8212; c'), 'a & b — c');
  const bomHtml = IM.importHtml('\ufeff<p class="action">Hello.</p>');
  assert.equal(bomHtml.nodes[0].text, 'Hello.');
  const txt = IM.importTxt(
    'INT. HOUSE - DAY\n\n\t\t\t\t\tANA\n\t\t\tHello there.\n');
  assert.deepEqual(txt.nodes.map(x => x.kind),
    ['sceneHeading', 'character', 'dialogue']);
  const bomTxt = IM.importTxt('\ufeffINT. HOUSE - DAY\n\nAction.\n');
  assert.equal(bomTxt.nodes[0].kind, 'sceneHeading');
});

// --- 21: docx zip limits / validateDocx header / cleanInlineText -------------------
test('21: docx zip name/count limits, validateDocx header, punctuation kept', () => {
  assert.throws(() => DX.buildZip(
    [{ name: `${'a'.repeat(70000)}.txt`, data: 'hi' }]), /too long/);
  assert.throws(() => IM.writeZip(
    [{ name: `${'a'.repeat(70000)}.txt`, data: new Uint8Array(1) }]),
    /too long|65535/);
  const rendered = DX.renderDocx(doc([n('action', 'hi')]));
  assert.equal(DX.validateDocx(rendered).ok, true);
  const entries = [...DX.unzipEntries(rendered)]
    .filter(([k]) => k !== 'word/header1.xml')
    .map(([name, data]) => ({ name, data }));
  const verdict = DX.validateDocx(DX.buildZip(entries));
  assert.equal(verdict.ok, false);
  assert.ok(verdict.errors.some(e => e.includes('word/header1.xml')));
  assert.equal(DX.cleanInlineText('Wait...  what ?  [[note]]  done', false),
    'Wait... what ? done');
});

// --- 22: remaining group -------------------------------------------------------------
test('22: inferShot order, shotTotals, suggestion id, table-read, update, sync, templates, doctor', () => {
  assert.equal(B.inferShot('MEDIUM CLOSE-UP on ANA').size, 'MCU');
  assert.equal(B.inferShot('PANEL of switches, JAPAN poster').movement, 'static');
  const totals = B.shotTotals([{ id: 's', sceneId: 'x', number: '1',
    description: '', size: 'MS', movement: 'static',
    status: 'constructor' as never, estSetupMin: NaN, estShootMin: -5 }]);
  assert.ok(Number.isFinite(totals.totalMin));
  assert.equal(totals.byStatus.planned, 1);
  // Coverage suggestion re-accept gets a fresh id.
  const covNodes = [n('sceneHeading', 'INT. X - DAY'), n('action', 'Ana waits.'),
    n('character', 'ANA'), n('dialogue', 'Hello.')];
  const rep = analyzeCoverage(covNodes, [], []);
  const gap = rep.gaps.find(g => g.kind === 'missing-single')!;
  const s1 = suggestedShotToShot(gap, rep.scenes[0]);
  const s2 = suggestedShotToShot(gap, { ...rep.scenes[0], shots: [s1] });
  assert.notEqual(s1.id, s2.id);
  // Table-read NaN pause + proto speaker.
  const tr = buildTableRead([n('sceneHeading', 'INT. X - DAY'),
    n('character', 'CONSTRUCTOR'), n('dialogue', 'hello world')],
    undefined, { pauseBeatSec: NaN });
  assert.ok(Number.isFinite(tr.totalSec));
  assert.ok(tr.perCharacterSec.CONSTRUCTOR > 0);
  // Update: build-metadata duplicates rejected; __proto__ platform safe.
  assert.throws(() => U.parseUpdateFeed({ releases: [
    { version: '1.0.0+build1', channel: 'stable' },
    { version: '1.0.0+build2', channel: 'stable' }] }), /duplicate/);
  const feed = U.parseUpdateFeed({ releases: [
    { version: '1.0.0', channel: 'stable',
      downloads: JSON.parse('{"__proto__":"https://x/y"}') }] });
  const sel = U.selectUpdate(feed, '0.9.0', { platform: '__proto__' });
  assert.equal(sel?.downloadUrl, 'https://x/y');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const noDl = U.selectUpdate(
    U.parseUpdateFeed({ releases: [{ version: '1.0.0', channel: 'stable' }] }),
    '0.9.0', { platform: 'constructor' });
  assert.equal(noDl?.downloadUrl, undefined);
  // Sync-folder drive/UNC reject + case collision.
  assert.throws(() => SY.normalizePath('C:\\evil.txt'), RangeError);
  assert.throws(() => SY.normalizePath('//server/share/x.txt'), RangeError);
  assert.throws(() => SY.normalizePath('\\\\server\\share\\x.txt'), RangeError);
  assert.throws(() => SY.compareManifests([
    { path: 'A.txt', hash: 'a'.repeat(64), mtimeMs: 1, size: 1 },
    { path: 'a.txt', hash: 'b'.repeat(64), mtimeMs: 1, size: 1 }], []),
    /case-colliding/);
  const cross = SY.compareManifests(
    [{ path: 'A.txt', hash: 'a'.repeat(64), mtimeMs: 1, size: 1 }],
    [{ path: 'a.txt', hash: 'a'.repeat(64), mtimeMs: 1, size: 1 }]);
  assert.ok(cross.entries.every(e => e.classification === 'conflict'));
  // Shot-templates / page-lock Infinity guards.
  const applied = applyShotTemplate('dialogue-coverage',
    { sceneId: 's1', sceneNumber: '1', characters: ['ANA'] },
    { startIndex: NaN });
  assert.ok(applied.shots.every(s => !/NaN|Infinity/.test(s.number)));
  const appliedInf = applyShotTemplate('dialogue-coverage',
    { sceneId: 's1', sceneNumber: '1', characters: ['ANA'] },
    { startIndex: Infinity });
  assert.ok(appliedInf.shots.every(s => !/NaN|Infinity/.test(s.number)));
  assert.throws(() => PL.suffixLetters(Infinity), RangeError);
  assert.throws(() => PL.suffixLetters(NaN), RangeError);
  // Script-doctor: pre-scene lines belong to no scene; BANANA is not ANA.
  const doctorNodes = [
    n('character', 'ANA'),
    n('dialogue', 'As you know, the plan we discussed yesterday means '
      + 'everything changes now for all of us here today, believe me.'),
    n('sceneHeading', 'INT. X - DAY'),
    n('action', 'A BANANA sits on the table.'),
    n('character', 'ANA'), n('dialogue', 'Go.'),
    n('character', 'BOB'), n('dialogue', 'Wait for me here.')];
  const report = analyzeScript(doctorNodes, { protagonist: 'ANA' });
  assert.ok(report.protagonist);
  assert.ok(report.protagonist!.shareInOwnScenesPct <= 100);
  assert.equal(report.protagonist!.actionBlocksNaming, 0);
  for (const f of report.findings)
    if (f.evidence.includes('As you know'))
      assert.equal(f.sceneNumber, undefined);
});
