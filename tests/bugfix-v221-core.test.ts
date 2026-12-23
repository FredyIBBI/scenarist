// Regression tests for the v2.2.1 core bug hunt (seeded property fuzzing,
// malformed corpus, pathological perf, CRDT interleavings, soak).
// Every test names the plain-language bug it guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptDocument, ScriptNode } from '../src/types.ts';
import { parseFountain, serializeFountain } from '../src/fountain.ts';
import { parseFdx, serializeFdx, revisionColorName } from '../src/fdx.ts';
import { wrapText, paginate, formatEighths } from '../src/pagination.ts';
import {
  createReplica, applyOp, applyOps, sortSyncOps, mergePresence,
} from '../src/collab-sync.ts';
import {
  applyOps as applyLegacyOps, mergeComments, prunePresence,
} from '../src/collab.ts';
import {
  splitCharacterName, cueWithExtension, characterSuggestions,
} from '../src/keymap.ts';
import { renderDocx } from '../src/docx.ts';
import { renderRtf } from '../src/rtf.ts';
import { renderPdf, renderPdfWithReport } from '../src/pdf-writer.ts';
import { normalizePath, parseManifest, hashContent } from '../src/sync-folder.ts';
import { formatDate } from '../src/i18n.ts';
import { createSchedule } from '../src/scheduling.ts';

let seq = 0;
const n = (kind: ScriptNode['kind'], text: string, extra: object = {}): ScriptNode =>
  ({ id: `n${++seq}`, kind, text, ...extra } as ScriptNode);
const doc = (nodes: ScriptNode[], extra: object = {}): ScriptDocument =>
  ({ id: 'd', titlePage: { title: 'T' }, nodes, pageSize: 'us-letter', ...extra } as ScriptDocument);

test('pagination: wrapText firstWidth != width neither duplicates nor drops chars', () => {
  // Parenthetical measure: first line 26ch, rest 25ch. The old code
  // re-read the width after pushing the first chunk and duplicated a char.
  const paren = '(' + 'x'.repeat(80) + ')';
  const lines = wrapText(paren, 25, 26);
  assert.equal(lines.join(''), paren);
  assert.deepEqual(lines.map(l => l.length), [26, 25, 25, 6]);
  // firstWidth < width used to DROP a whole chunk.
  const word = 'y'.repeat(50);
  assert.equal(wrapText(word, 20, 10).join(''), word);
  // Seeded property: any width/firstWidth preserves every character.
  let seed = 42;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 500; i++) {
    const text = Array.from({ length: 1 + Math.floor(rnd() * 200) },
      () => 'abcde '[Math.floor(rnd() * 6)]).join('');
    const w = 1 + Math.floor(rnd() * 40), fw = 1 + Math.floor(rnd() * 40);
    const out = wrapText(text, w, fw);
    assert.equal(out.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
    assert.ok(out.every((l, li) => [...l].length <= (li === 0 ? fw : w)));
  }
});

test('pagination: huge single word wraps in linear time (was ~70s for 500k)', () => {
  const t = Date.now();
  const lines = wrapText('x'.repeat(500_000), 60);
  assert.equal(lines.join('').length, 500_000);
  assert.ok(Date.now() - t < 2000, `wrap took ${Date.now() - t}ms`);
  const t2 = Date.now();
  wrapText('👩‍👩‍👧‍👦'.repeat(50_000), 60);
  assert.ok(Date.now() - t2 < 2000, `emoji wrap took ${Date.now() - t2}ms`);
});

test('pagination: wrapped slugline is one scene in sceneEighths, not one per line', () => {
  const nodes = [
    n('sceneHeading', 'INT. ' + 'VERY LONG LOCATION NAME '.repeat(6) + '- DAY'),
    n('action', 'Something happens.'),
    n('sceneHeading', 'EXT. PARK - NIGHT'),
    n('action', 'Later.'),
  ];
  const res = paginate(nodes);
  assert.equal(res.sceneEighths.length, 2);
  assert.equal(res.sceneEighths[0].sceneId, nodes[0].id);
});

test('pagination: formatEighths guards hostile values', () => {
  assert.equal(formatEighths(0), '0');
  assert.equal(formatEighths(8), '1');
  assert.equal(formatEighths(10), '1 2/8');
  assert.equal(formatEighths(-8), '0');
  assert.equal(formatEighths(NaN), '0');
});

test('collab-sync: forked ops with identical stamp converge regardless of arrival order', () => {
  const base = [{ id: 'a', kind: 'action', text: 'base' }] as ScriptNode[];
  const opA = { type: 'update', nodeId: 'a', patch: { text: 'AAA' },
    opId: 'c:1', clientId: 'c', lamport: 1, nonce: 'aaa' } as const;
  const opB = { type: 'update', nodeId: 'a', patch: { text: 'BBB' },
    opId: 'c:1', clientId: 'c', lamport: 1, nonce: 'bbb' } as const;
  const r1 = applyOps(createReplica(base, 'o1'), [opA, opB] as never);
  const r2 = applyOps(createReplica(base, 'o2'), [opB, opA] as never);
  const r3 = applyOp(applyOp(createReplica(base, 'o3'), opA as never), opB as never);
  const r4 = applyOp(applyOp(createReplica(base, 'o4'), opB as never), opA as never);
  assert.equal(r1.nodes[0].text, r2.nodes[0].text);
  assert.equal(r1.nodes[0].text, r3.nodes[0].text);
  assert.equal(r1.nodes[0].text, r4.nodes[0].text);
  // Same for duplicate-id inserts.
  const insA = { type: 'insert', node: { id: 'x', kind: 'action', text: 'AAA' },
    afterId: null, opId: 'c:1', clientId: 'c', lamport: 1, nonce: 'aaa' } as const;
  const insB = { type: 'insert', node: { id: 'x', kind: 'action', text: 'BBB' },
    afterId: null, opId: 'c:1', clientId: 'c', lamport: 1, nonce: 'bbb' } as const;
  const i1 = applyOps(createReplica(base, 'o'), [insA, insB] as never);
  const i2 = applyOps(createReplica(base, 'o'), [insB, insA] as never);
  assert.deepEqual(i1.nodes.map(x => x.text), i2.nodes.map(x => x.text));
  // sortSyncOps itself is a total order now.
  assert.deepEqual(sortSyncOps([opB, opA] as never).map(o => o.nonce), ['aaa', 'bbb']);
});

test('collab: legacy op log tie (same lamport+clientId) is arrival-order independent', () => {
  const ops = [
    { type: 'updateText', nodeId: 'a', text: 'AAA', lamport: 1, clientId: 'c' },
    { type: 'updateText', nodeId: 'a', text: 'BBB', lamport: 1, clientId: 'c' },
  ] as never[];
  const base = [{ id: 'a', kind: 'action', text: 'base' }] as ScriptNode[];
  assert.equal(applyLegacyOps(base, ops)[0].text,
    applyLegacyOps(base, [...ops].reverse())[0].text);
});

test('collab: far-future presence is pruned and cannot poison merges', () => {
  const future = { clientId: 'c', user: 'future', color: 'red', updatedAt: 1e15 };
  assert.deepEqual(prunePresence([future], 2000), []);
  const merged = mergePresence(
    [{ clientId: 'c', user: 'real', color: 'red', updatedAt: 1000 }],
    [future], 2000);
  assert.deepEqual(merged.map(p => p.user), ['real']);
});

test('collab: mergeComments unions nested replies recursively', () => {
  const mk = (deepId: string) => [{
    id: '1', nodeId: 'n', author: 'a', body: 'x', createdAt: '2026-01-01',
    resolved: false,
    replies: [{ id: 'r', nodeId: 'n', author: 'a', body: 'r1',
      createdAt: '2026-01-02', resolved: false,
      replies: [{ id: deepId, nodeId: 'n', author: 'a', body: deepId,
        createdAt: '2026-01-03', resolved: false }] }],
  }] as never[];
  const merged = mergeComments(mk('deep1'), mk('deep2'));
  const deep = merged[0].replies![0].replies!.map(r => r.id).sort();
  assert.deepEqual(deep, ['deep1', 'deep2']);
  assert.deepEqual(mergeComments(mk('deep2'), mk('deep1')), merged);
});

test('keymap: splitCharacterName is linear on paren soup and keeps semantics', () => {
  const t = Date.now();
  splitCharacterName('ANA ' + '('.repeat(100_000));
  assert.ok(Date.now() - t < 1000, `splitCharacterName took ${Date.now() - t}ms`);
  assert.deepEqual(splitCharacterName('ANA (V.O.)'), { name: 'ANA', extension: '(V.O.)' });
  assert.deepEqual(splitCharacterName('(beat)'), { name: '(BEAT)' });
  assert.deepEqual(splitCharacterName('ANA (V.O.) JR'), { name: 'ANA (V.O.) JR' });
  assert.deepEqual(splitCharacterName('ANA ((V.O.))'), { name: 'ANA ((V.O.))' });
});

test('keymap: cue extension already present mid-name does not suppress appending', () => {
  assert.equal(cueWithExtension('ANA (V.O.) JR', '(V.O.)'), 'ANA (V.O.) JR (V.O.)');
  assert.equal(cueWithExtension('ANA (V.O.)', '(V.O.)'), 'ANA (V.O.)');
  assert.equal(cueWithExtension('ANA (v.o.)', '(V.O.)'), 'ANA (v.o.)');
});

test('keymap: characterSuggestions clamps beforeIndex past the end', () => {
  const nodes = [n('character', 'ANA'), n('dialogue', 'hi')];
  assert.deepEqual(characterSuggestions(nodes, 99), ['ANA']);
  assert.deepEqual(characterSuggestions(nodes, -5), []);
});

test('fountain: forced lowercase transition parses uppercase (round-trip stable)', () => {
  const parsed = parseFountain('INT. X - DAY\n\n> dissolve to:\n\nEXT. Y - NIGHT\n');
  const tr = parsed.nodes.find(x => x.kind === 'transition');
  assert.equal(tr?.text, 'DISSOLVE TO:');
  const again = parseFountain(serializeFountain(parsed));
  assert.deepEqual(again.nodes.map(x => [x.kind, x.text]),
    parsed.nodes.map(x => [x.kind, x.text]));
});

test('fountain: title-page value with a blank line round-trips', () => {
  const d = doc([n('action', 'hi')], { titlePage: { title: 'A\n\nB', author: 'Me' } });
  const back = parseFountain(serializeFountain(d));
  assert.equal(back.titlePage.title, 'A\n\nB');
  assert.equal(back.titlePage.author, 'Me');
  assert.deepEqual(back.nodes.map(x => [x.kind, x.text]), [['action', 'hi']]);
});

test('fountain: custom title key that cannot round-trip does not corrupt other fields', () => {
  const d = doc([n('action', 'hi')],
    { titlePage: { title: 'T', 'x:y': 'z', 'my-key': 'v' } });
  const back = parseFountain(serializeFountain(d));
  assert.equal(back.titlePage.title, 'T');
  assert.equal(back.titlePage['my-key'], 'v');
  assert.deepEqual(back.nodes.map(x => [x.kind, x.text]), [['action', 'hi']]);
});

test('fountain: synopsis with an empty line stays one synopsis node', () => {
  const d = doc([n('sceneHeading', 'INT. X - DAY'), n('synopsis', 'a\n\nb')]);
  const back = parseFountain(serializeFountain(d));
  const syn = back.nodes.filter(x => x.kind === 'synopsis');
  assert.equal(syn.length, 1);
  assert.equal(syn[0].text, 'a\n\nb');
});

test('fdx: dual dialogue extension is split into the extension field on parse', () => {
  const d = doc([{ id: 'dd', kind: 'dualDialogue', text: '',
    left: { character: 'ANA', extension: '(V.O.)', dialogue: 'hi' },
    right: { character: 'BOB', dialogue: 'yo' } } as ScriptNode]);
  const back = parseFdx(serializeFdx(d));
  const dd = back.nodes.find(x => x.kind === 'dualDialogue');
  assert.ok(dd && dd.kind === 'dualDialogue');
  assert.equal(dd.left.character, 'ANA');
  assert.equal(dd.left.extension, '(V.O.)');
});

test('fdx: hostile revision colour / alignment / NaN settings never crash or emit NaN', () => {
  assert.equal(revisionColorName('' as never), 'White');
  const xml = serializeFdx(doc([], {
    revisions: [{ id: '1', color: '', label: 'x', createdAt: '' }],
    headerFooter: { header: 'H', headerAlignment: '' },
    elementSettings: { action: { leftIndentIn: NaN, rightIndentIn: Infinity,
      spaceBeforePt: NaN, spaceAfterPt: NaN, alignment: 'left',
      fontName: 'X', fontSizePt: NaN } },
  }));
  assert.ok(!/NaN|Infinity/.test(xml), xml.slice(0, 400));
});

test('docx/rtf: unknown pageSize is a RangeError, like PDF/pagination', () => {
  const bad = doc([], { pageSize: 'tabloid' });
  assert.throws(() => renderDocx(bad), RangeError);
  assert.throws(() => renderRtf(bad), RangeError);
});

test('pdf: negative font size in layout is sanitised, not emitted', () => {
  const bytes = renderPdf({ pages: [{ number: 1, label: '1', widthPt: 612,
    heightPt: 792, background: 'white',
    draw: [{ text: 'hi', xPt: 10, yPt: 10, sizePt: -5, font: 'Courier',
      align: 'left' }] }] } as never, { compress: false });
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(!/-5 Tf/.test(text), text.match(/BT[^\n]*/)?.[0]);
});

test('sync-folder: control-char and Windows-reserved paths are rejected', () => {
  for (const p of ['a\nb.txt', 'a\rb.txt', 'CON.txt', 'aux', 'file.txt.',
                   'file.txt ', 'dir/NUL.md', 'com1.txt'])
    assert.throws(() => normalizePath(p), RangeError, p);
  assert.equal(normalizePath('dir/scene 1.fountain'), 'dir/scene 1.fountain');
});

test('sync-folder: parseManifest rejects case-colliding paths like buildManifest', () => {
  const files = [
    { path: 'A.txt', hash: 'a'.repeat(64), mtimeMs: 0, size: 1 },
    { path: 'a.txt', hash: 'b'.repeat(64), mtimeMs: 0, size: 1 },
  ];
  const rootHash = hashContent(files.map(f => `${f.path}:${f.hash}`).join('\n'));
  assert.throws(() => parseManifest(
    { version: 1, generatedAt: 0, deviceId: 'd', files, rootHash }),
    /case-colliding/);
});

test('i18n: formatDate of an invalid date returns empty instead of throwing', () => {
  assert.equal(formatDate('en', 'not-a-date'), '');
  assert.equal(formatDate('ro', NaN), '');
  assert.ok(formatDate('en', 0).length > 0);
});

test('scheduling: default day cap is 64 eighths (8 pages) — mutation survivor guard', () => {
  const strip = (i: number, eighths: number) => ({
    sceneId: `s${i}`, sceneNumber: String(i), slugline: `INT. X${i} - DAY`,
    location: 'X', cast: [], eighths, pageStart: 1,
  }) as never;
  // 8 scenes x 8 eighths = exactly one 8-page day at the default cap.
  assert.equal(createSchedule(Array.from({ length: 8 }, (_, i) => strip(i, 8))).days.length, 1);
  assert.equal(createSchedule(Array.from({ length: 9 }, (_, i) => strip(i, 8))).days.length, 2);
});

test('pdf: truncated cmap in embedded font falls back instead of throwing', () => {
  // Minimal TTF whose cmap format-12 claims a huge group count past EOF:
  // glyph lookups must return .notdef, not throw out of render.
  const fake = new Uint8Array(512);
  const dv = new DataView(fake.buffer);
  const tables: [string, number][] = [['head', 100], ['hhea', 160],
    ['maxp', 200], ['hmtx', 240], ['cmap', 280]];
  dv.setUint16(4, tables.length);
  tables.forEach(([name, off], i) => {
    for (let k = 0; k < 4; k++) fake[12 + i * 16 + k] = name.charCodeAt(k);
    dv.setUint32(12 + i * 16 + 8, off);
  });
  dv.setUint16(100 + 18, 1000); // unitsPerEm
  dv.setUint16(200 + 4, 10);    // numGlyphs
  dv.setUint16(160 + 34, 1);    // longMetrics
  dv.setUint16(280 + 2, 1);     // cmap: one subtable
  dv.setUint16(280 + 4, 3); dv.setUint16(280 + 6, 10); // platform 3,10
  dv.setUint32(280 + 8, 16);    // subtable at cmap+16
  dv.setUint16(296, 12);        // format 12
  dv.setUint32(296 + 12, 0xffffff); // nGroups: far past EOF
  const report = renderPdfWithReport({ pages: [{ number: 1, label: '1',
    widthPt: 612, heightPt: 792, background: 'white',
    draw: [{ text: 'hi', xPt: 10, yPt: 10, sizePt: 12, font: 'Courier',
      align: 'left' }] }] } as never, { fonts: { regular: fake } });
  assert.ok(report.bytes.length > 0);
});
