'use strict';
/* v2.2 round-2 fix batch D: sync project identity, machine-local
   settings ping-pong, preserve-cache leaks across project replacement,
   collab lamport adoption clamp, atomic write through broken symlinks,
   pending collab deletions surviving normalization.
   Renderer/main are browser/Electron scripts, so pure helpers and the
   sync/preserve sections are extracted and run against stubs; the
   atomic writer runs against a real temp directory. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');

function slice(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers present: ' + start);
  return src.slice(a, b);
}
const pureCode = slice(renderer, '/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pureCode +
  ';({ qaSyncHashInput, qaSyncPayload, qaAdoptLamport })');

/* ---------- 1. project identity in state ---------- */

test('projectId: minted once, preserved, invalid replaced, snapshot inherits', () => {
  const a = L.normalizeState({ title: 'T',
    blocks: [{ id: 'b1', kind: 'action', text: 'hi' }] });
  assert.ok(L.isValidProjectId(a.projectId), 'minted valid id');
  assert.equal(L.normalizeState(a).projectId, a.projectId,
    'renormalize keeps identity');
  assert.equal(L.normalizeState(JSON.parse(JSON.stringify(a))).projectId,
    a.projectId, 'identity carried in serialized JSON');
  const b = L.normalizeState({ title: 'T',
    blocks: [{ id: 'b1', kind: 'action', text: 'hi' }] });
  assert.notEqual(b.projectId, a.projectId,
    'same title/content, different project, different identity');
  for (const bad of ['../../etc/passwd', 'x', '', 42, null, 'has space in it',
      'a'.repeat(200)])
    assert.ok(L.isValidProjectId(
      L.normalizeState({ projectId: bad, blocks: [] }).projectId),
      'invalid id replaced, not sanitized: ' + JSON.stringify(bad));
  const withSnap = L.normalizeState({ title: 'T', blocks: [],
    snapshots: [{ id: 's1', label: 'old',
      data: { title: 'old', blocks: [] } }] });
  assert.equal(withSnap.snapshots[0].data.projectId, withSnap.projectId,
    'pre-identity snapshot inherits outer identity');
  const foreignSnap = L.normalizeState({ projectId: a.projectId, blocks: [],
    snapshots: [{ id: 's1', label: 'old',
      data: { projectId: b.projectId, title: 'old', blocks: [] } }] });
  assert.equal(foreignSnap.snapshots[0].data.projectId, a.projectId,
    'snapshot restore can never fork identity');
});

test('projectId: duplicate and imported copy get fresh identity + baseline', () => {
  const src = L.normalizeState({ title: 'Film', blocks: [],
    sync: { folder: '/sync', lastHash: 'abc', lastSyncAt: '2026-01-01',
      intervalMin: 5 } });
  const lib = L.normalizeLibrary([{ id: 'e1', state: src }]);
  const dup = L.libraryDuplicate(lib, 'e1', { newId: 'e2' });
  const copy = dup.find(e => e.id === 'e2');
  assert.notEqual(copy.state.projectId, src.projectId,
    'duplicate must not sync over the original');
  assert.equal(copy.state.sync.lastHash, '', 'duplicate baseline reset');
  assert.equal(dup.find(e => e.id === 'e1').state.projectId, src.projectId,
    'original keeps identity');
  // Same project file imported as a second library entry.
  const upserted = L.libraryUpsert(lib,
    L.makeLibraryEntry(JSON.parse(JSON.stringify(src)), { id: 'e3' }));
  const imported = upserted.find(e => e.id === 'e3');
  assert.notEqual(imported.state.projectId, src.projectId,
    'imported copy reidentified at upsert');
  assert.equal(upserted.find(e => e.id === 'e1').state.projectId,
    src.projectId, 'original not reidentified by the copy');
  assert.equal(imported.state.sync.lastHash, '', 'copy baseline reset');
  // Updating the owning entry keeps identity.
  const updated = L.libraryUpsert(lib,
    L.makeLibraryEntry(src, { id: 'e1' }));
  assert.equal(updated.find(e => e.id === 'e1').state.projectId,
    src.projectId, 'owner update keeps identity');
  // Pre-existing duplicate identities in a stored library: first keeps
  // the id, later entry derives deterministically (stable renorm).
  const stored = [
    { id: 'e1', state: JSON.parse(JSON.stringify(src)) },
    { id: 'e2', state: JSON.parse(JSON.stringify(src)) }];
  const once = L.normalizeLibrary(stored).map(e => e.state.projectId);
  const twice = L.normalizeLibrary(L.normalizeLibrary(stored))
    .map(e => e.state.projectId);
  assert.equal(once[0], src.projectId);
  assert.notEqual(once[1], src.projectId);
  assert.deepEqual(twice, once, 'derived identity is stable');
});

/* ---------- 2. machine-local settings: hash + payload ---------- */

function machineState(over) {
  const st = L.normalizeState({ title: 'Film',
    blocks: [{ id: 'b1', kind: 'action', text: 'hi' }],
    settings: { authorName: 'Me', updateFeedUrl: 'https://mine.example/f',
      checkUpdatesOnStart: true },
    sync: { folder: '/mine', lastHash: 'x', intervalMin: 5 },
    collab: { name: 'Me', color: '#111111' } });
  st.settings.showChangesPdf = true;
  return Object.assign(st, over || {});
}

test('sync hash/payload: machine settings, sync, collab, projectId excluded', () => {
  const a = machineState();
  const b = JSON.parse(JSON.stringify(a)); // same project, other machine
  b.projectId = L.newProjectId();
  b.settings.authorName = 'Other';
  b.settings.updateFeedUrl = 'https://other.example/f';
  b.settings.checkUpdatesOnStart = false;
  b.settings.showChangesPdf = false;
  b.sync = { folder: '/other', lastHash: 'y', intervalMin: 30 };
  b.collab = { name: 'Other', color: '#222222' };
  assert.equal(H.qaSyncHashInput(a), H.qaSyncHashInput(b),
    'different machines, same content: same hash, no ping-pong');
  const c = machineState();
  c.blocks[0].text = 'changed';
  assert.notEqual(H.qaSyncHashInput(a), H.qaSyncHashInput(c),
    'content change still changes hash');
  const payload = H.qaSyncPayload(a);
  assert.equal(payload.projectId, a.projectId, 'payload identifies itself');
  assert.equal(H.qaSyncPayload({ projectId: '../../etc', blocks: [] })
    .projectId, undefined, 'invalid identity never shipped');
  assert.equal(payload.sync, undefined, 'sync folder not shipped');
  assert.equal(payload.collab, undefined, 'collab identity not shipped');
  for (const k of ['updateFeedUrl', 'checkUpdatesOnStart', 'authorName',
      'showChangesPdf'])
    assert.equal(payload.settings[k], undefined, k + ' stripped on push');
  assert.equal(payload.blocks[0].text, 'hi', 'content shipped');
  assert.equal(H.qaSyncHashInput(payload), H.qaSyncHashInput(a),
    'stripped payload hashes like the full local state');
  // Snapshot machine state must not ping-pong either.
  const withSnap = machineState({ snapshots: [{ id: 's1', label: 'x',
    data: machineState() }] });
  const otherSnap = JSON.parse(JSON.stringify(withSnap));
  otherSnap.snapshots[0].data.settings.authorName = 'Other';
  otherSnap.snapshots[0].data.sync.folder = '/elsewhere';
  assert.equal(H.qaSyncHashInput(withSnap), H.qaSyncHashInput(otherSnap));
});

/* ---------- sync folder simulation ---------- */

function makeSyncHarness() {
  const files = new Map(); // filename -> content
  const toasts = [];
  const ensureProjectIdCode = slice(renderer,
    'function ensureProjectId(st) {', '\n}\n') + '\n}\n';
  const syncCode = slice(renderer, '/* ---- sync folder ---- */',
    'function scheduleSync()');
  const preamble = `
    let state = null, stateRev = 0, dirty = false;
    function ensureP4(st) { return st; }
    function settings() { return state.settings; }
    function persist() {}
    function renderEditor() {} function renderNavigator() {}
    function renderInspector() {} function syncDocState() {}
    function applyLanguage() {} function pushUndo() {}
    function openSyncModal() {}
    const $ = () => null;
    const esc = s => String(s); // icon() comes from the pure section
    const lang = () => 'en';
    const T = k => k; const PT = k => k;
    const toast = (msg, isError) => { __toasts.push([msg, !!isError]); };
    const confirm = () => true;
  `;
  const ctx = { L, console, __toasts: toasts,
    window: { api: {
      syncStat: async p => {
        const name = p.split('/').pop();
        return files.has(name)
          ? { exists: true, size: files.get(name).length }
          : { exists: false };
      },
      syncRead: async p => {
        const name = p.split('/').pop();
        return files.has(name) ? { content: files.get(name) } : null;
      },
      syncWrite: async (folder, filename, content) => {
        files.set(filename, content);
        return { path: folder + '/' + filename };
      },
    } } };
  const api = vm.runInNewContext(
    pureCode + preamble + ensureProjectIdCode + syncCode +
    ';({ syncNowInner, syncFileName, syncLegacyFileName,' +
    ' setState: s => { state = s; }, getState: () => state,' +
    ' getRev: () => stateRev })', ctx);
  return { files, toasts, api };
}
function syncState(title, text, extra) {
  const st = L.normalizeState({ title,
    blocks: [{ id: 'b1', kind: 'action', text }],
    settings: { authorName: 'Me', updateFeedUrl: 'https://mine.example/f',
      checkUpdatesOnStart: true },
    sync: { folder: '/sync', lastHash: '', intervalMin: 5 } });
  st.settings.showChangesPdf = true;
  return Object.assign(st, extra || {});
}
const hashOf = st => L.hashString(H.qaSyncHashInput(st));

test('sync: same-title different project never adopts legacy file', async () => {
  const { files, api } = makeSyncHarness();
  const a = syncState('Same Title', 'project A text');
  const legacyName = 'Same Title.scenarist.json';
  const legacyContent = JSON.stringify(H.qaSyncPayload(a));
  files.set(legacyName, legacyContent);
  const b = syncState('Same Title', 'project B text');
  api.setState(b);
  await api.syncNowInner(true);
  assert.equal(files.get(legacyName), legacyContent,
    'legacy file of project A untouched');
  const bName = 'scenarist-' + b.projectId + '.scenarist.json';
  assert.ok(files.has(bName), 'B syncs to its own stable file');
  assert.equal(JSON.parse(files.get(bName)).projectId, b.projectId);
  assert.equal(api.getState().blocks[0].text, 'project B text',
    'B did not pull A');
  // Unidentified legacy file (pre-identity), first sync: same protection.
  const h2 = makeSyncHarness();
  const old = syncState('Same Title', 'old unknown text');
  delete old.projectId;
  h2.files.set(legacyName, JSON.stringify(old));
  const b2 = syncState('Same Title', 'project B text');
  h2.api.setState(b2);
  await h2.api.syncNowInner(true);
  assert.equal(JSON.parse(h2.files.get(legacyName)).blocks[0].text,
    'old unknown text', 'unidentified legacy untouched on first sync');
  assert.ok(h2.files.has('scenarist-' + b2.projectId + '.scenarist.json'));
  assert.equal(h2.api.getState().blocks[0].text, 'project B text');
});

test('sync: legacy migration on continuity writes stable + legacy once', async () => {
  const { files, api } = makeSyncHarness();
  const legacyName = 'Film.scenarist.json';
  // Remote legacy: pre-identity content, exactly our last synced hash.
  const before = syncState('Film', 'before edit');
  const legacyRaw = JSON.parse(JSON.stringify(before));
  delete legacyRaw.projectId;
  files.set(legacyName, JSON.stringify(legacyRaw));
  const local = syncState('Film', 'after edit');
  local.projectId = before.projectId;
  local.sync.lastHash = hashOf(before);
  api.setState(local);
  await api.syncNowInner(true);
  const stableName = 'scenarist-' + local.projectId + '.scenarist.json';
  for (const name of [stableName, legacyName]) {
    const written = JSON.parse(files.get(name));
    assert.equal(written.projectId, local.projectId, name + ' identified');
    assert.equal(written.blocks[0].text, 'after edit', name + ' updated');
    assert.equal(written.settings.authorName, undefined,
      name + ' carries no machine settings');
    assert.equal(written.sync, undefined, name + ' carries no sync state');
  }
  assert.equal(local.sync.lastHash, hashOf(local), 'baseline stamped');
  // Next sync reads only the stable file: legacy edit is inert.
  files.set(legacyName, JSON.stringify(syncState('Film', 'stale legacy')));
  await api.syncNowInner(true);
  assert.equal(api.getState().blocks[0].text, 'after edit',
    'stale legacy never pulled once stable exists');
});

test('sync: legacy in-sync migration; unidentified changed legacy refused', async () => {
  const { files, api } = makeSyncHarness();
  const legacyName = 'Film.scenarist.json';
  const local = syncState('Film', 'same text');
  const legacyRaw = JSON.parse(JSON.stringify(local));
  delete legacyRaw.projectId;
  legacyRaw.settings.authorName = 'Other Machine';
  legacyRaw.settings.updateFeedUrl = 'https://other.example/f';
  files.set(legacyName, JSON.stringify(legacyRaw));
  api.setState(local);
  await api.syncNowInner(true);
  assert.ok(files.has('scenarist-' + local.projectId + '.scenarist.json'),
    'identical legacy content migrates despite machine settings');
  assert.equal(JSON.parse(files.get(legacyName)).projectId,
    local.projectId, 'legacy updated with identity once');
  // Baseline present, legacy changed by unknown project: refuse pull.
  const h2 = makeSyncHarness();
  const local2 = syncState('Film', 'my text');
  local2.sync.lastHash = hashOf(local2);
  const unknown = syncState('Film', 'unknown newer text');
  delete unknown.projectId;
  h2.files.set(legacyName, JSON.stringify(unknown));
  h2.api.setState(local2);
  await h2.api.syncNowInner(true);
  assert.equal(h2.api.getState().blocks[0].text, 'my text', 'no pull');
  assert.equal(h2.files.size, 1, 'nothing written over the unknown file');
  assert.ok(h2.toasts.some(([, isErr]) => isErr), 'conflict surfaced');
});

test('sync: stable foreign file refused; pull keeps machine settings', async () => {
  const { files, api, toasts } = makeSyncHarness();
  const local = syncState('Film', 'my text');
  const foreign = syncState('Film', 'foreign text');
  const stableName = 'scenarist-' + local.projectId + '.scenarist.json';
  files.set(stableName, JSON.stringify(H.qaSyncPayload(foreign)));
  api.setState(local);
  await api.syncNowInner(true);
  assert.equal(JSON.parse(files.get(stableName)).projectId,
    foreign.projectId, 'foreign stable file not overwritten');
  assert.equal(api.getState().blocks[0].text, 'my text', 'not pulled');
  assert.ok(toasts.some(([, isErr]) => isErr));
  // Legit pull: same identity, remote newer, local at baseline.
  const h2 = makeSyncHarness();
  const local2 = syncState('Film', 'old text');
  local2.sync.lastHash = hashOf(local2);
  const remote = syncState('Film', 'new text');
  remote.projectId = local2.projectId;
  remote.settings.authorName = 'Other';
  remote.settings.updateFeedUrl = 'https://other.example/f';
  remote.settings.checkUpdatesOnStart = false;
  remote.settings.showChangesPdf = false;
  h2.files.set('scenarist-' + local2.projectId + '.scenarist.json',
    JSON.stringify(remote));
  h2.api.setState(local2);
  const revBefore = h2.api.getRev();
  await h2.api.syncNowInner(true);
  const pulled = h2.api.getState();
  assert.equal(pulled.blocks[0].text, 'new text', 'pulled');
  assert.equal(pulled.projectId, local2.projectId, 'identity kept');
  assert.equal(pulled.settings.authorName, 'Me', 'authorName stays local');
  assert.equal(pulled.settings.updateFeedUrl, 'https://mine.example/f');
  assert.equal(pulled.settings.checkUpdatesOnStart, true);
  assert.equal(pulled.settings.showChangesPdf, true);
  assert.equal(pulled.sync.folder, '/sync', 'folder stays local');
  assert.ok(h2.api.getRev() > revBefore, 'replacement bumps stateRev');
});

test('sync filename: from state.projectId, never library id or title', () => {
  const sync = slice(renderer, '/* ---- sync folder ---- */',
    'function scheduleSync()');
  assert.ok(sync.includes('ensureProjectId(state)'),
    'filename identity minted/carried in state');
  assert.ok(!/currentLibraryId\s*\|\|/.test(sync),
    'machine-local library id not a filename source');
  assert.ok(sync.includes("'scenarist-' + safeId + '.scenarist.json'"));
  assert.ok(renderer.includes('identityMinted'),
    'library identities persisted on load');
  assert.ok(renderer.includes('known.state.projectId'),
    'reopening a path reuses library identity');
});

/* ---------- 3. preserve caches across replacement ---------- */

function makePreserveHarness() {
  const preserveCode = slice(renderer, 'let lastPreservedRev',
    'let lastRecentKey');
  const ensureProjectIdCode = slice(renderer,
    'function ensureProjectId(st) {', '\n}\n') + '\n}\n';
  const preamble = `
    let state = null, stateRev = 0, dirty = true;
    let currentLibraryId = null, currentPath = null;
    let projectLibrary = [], __saveOk = true, __saveCalls = 0;
    function loadLibrary() { return projectLibrary; }
    function saveLibrary() { __saveCalls++; return __saveOk; }
    function librarySaveFailedToast() {}
    function setCurrentLibraryId(id) { currentLibraryId = id || null; }
    function persist() {}
  `;
  const ctx = { L, console };
  return vm.runInNewContext(preamble + ensureProjectIdCode + preserveCode +
    ';({ preserveCurrentToLibrary,' +
    ' setState: (s, libId, p) => { state = s; currentLibraryId = libId;' +
    '   currentPath = p || null; },' +
    ' getState: () => state,' +
    ' library: () => projectLibrary,' +
    ' saveCalls: () => __saveCalls,' +
    ' setSaveOk: v => { __saveOk = v; },' +
    ' stampTombstone: () => { preserveTombstoneKey = preserveCacheKey(); } })',
    ctx);
}
const libState = (title, text) => L.normalizeState({ title,
  blocks: [{ id: 'b1', kind: 'action', text }] });

test('preserve caches: replacement at same rev is not skipped/tombstoned', () => {
  const h = makePreserveHarness();
  const p1 = libState('One', 'first');
  h.setState(p1, null, '/one.json');
  assert.ok(h.preserveCurrentToLibrary(), 'first preserve writes');
  assert.equal(h.preserveCurrentToLibrary(), null,
    'same state/rev/library/path: cached, no rewrite');
  // Replace the project without an edit: same stateRev.
  const p2 = libState('Two', 'second');
  h.setState(p2, null, '/two.json');
  assert.ok(h.preserveCurrentToLibrary(),
    'replaced project preserved despite same rev');
  assert.ok(h.library().some(e => e.state.title === 'Two'),
    'library holds the new project');
  // Tombstone from deleting project Two must not block project Three.
  h.stampTombstone();
  assert.equal(h.preserveCurrentToLibrary(), null,
    'just-deleted project stays deleted');
  const p3 = libState('Three', 'third');
  h.setState(p3, null, '/three.json');
  assert.ok(h.preserveCurrentToLibrary(),
    'tombstone does not leak across replacement');
  // Save-failure throttle must not leak either.
  h.setSaveOk(false);
  const p4 = libState('Four', 'fourth');
  h.setState(p4, null, '/four.json');
  assert.equal(h.preserveCurrentToLibrary(), false, 'save failure reported');
  const calls = h.saveCalls();
  assert.equal(h.preserveCurrentToLibrary(), false, 'retry throttled');
  assert.equal(h.saveCalls(), calls, 'throttle skips re-save');
  const p5 = libState('Five', 'fifth');
  h.setState(p5, null, '/five.json');
  h.preserveCurrentToLibrary();
  assert.ok(h.saveCalls() > calls,
    'replaced project retries immediately, not throttled');
  // Replacement sites bump stateRev as a second line of defence.
  for (const marker of ['async function openFrom(result)',
      'function activateLibraryState(entry)'])
    assert.ok(slice(renderer, marker, '\n}\n').includes('stateRev++'),
      marker + ' bumps stateRev');
});

/* ---------- 4. collab lamport adoption clamp ---------- */

test('lamport adoption: finite only, <=1e12, <=local+100000, batch-capped', () => {
  const adopt = H.qaAdoptLamport;
  assert.equal(adopt(10, [{ lamport: 25 }]), 25, 'normal adoption');
  assert.equal(adopt(10, [{ lamport: 5 }]), 10, 'never goes backwards');
  assert.equal(adopt(10, [{ lamport: 1e15 }]), 100010,
    'far-future clamped to local+100000');
  assert.equal(adopt(999999999999, [{ lamport: 1e15 }]), 1e12,
    'absolute cap 1e12');
  assert.equal(adopt(10, [{ lamport: NaN }, { lamport: Infinity },
    { lamport: 'bogus' }, {}, null]), 10, 'non-finite ignored');
  assert.equal(adopt(10, [{ lamport: -50 }]), 10, 'negative ignored');
  assert.equal(adopt(10, [{ lamport: 25.9 }]), 25, 'truncated');
  const batch = Array.from({ length: 1000 },
    (_, i) => ({ lamport: 1e12 + i }));
  assert.equal(adopt(0, batch), 100000,
    'batch cap computed once, not walked up per op');
  assert.equal(adopt(5e12, []), 1e12, 'poisoned local clock clamped down');
  assert.ok(renderer.includes(
    'collab.lamport = qaAdoptLamport(collab.lamport, ops)'),
    'renderer adopts through the clamp');
  assert.ok(!renderer.includes('Number.MAX_SAFE_INTEGER'),
    'old unbounded adoption gone');
});

/* ---------- 5a. atomic write through broken symlink ---------- */

test('atomic write: broken symlink target created, link kept', (t) => {
  const atomicCode = slice(main, 'function atomicWriteFileSync(dest',
    '\nfunction writeJSON(');
  const { atomicWriteFileSync } = vm.runInNewContext(
    atomicCode + ';({ atomicWriteFileSync })',
    { fs, path, crypto: require('node:crypto'), process, console });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenarist-atomic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const link = (target, at) => {
    try { fs.symlinkSync(target, at); return true; }
    catch (e) { if (e.code === 'EPERM') return false; throw e; }
  };
  // Broken relative symlink: target missing.
  const dest = path.join(dir, 'project.json');
  if (!link('real/project.json', dest)) { t.skip('symlinks unavailable'); return; }
  atomicWriteFileSync(dest, '{"a":1}');
  assert.ok(fs.lstatSync(dest).isSymbolicLink(), 'link survives');
  assert.equal(fs.readFileSync(dest, 'utf8'), '{"a":1}',
    'content readable through link');
  assert.equal(fs.readFileSync(path.join(dir, 'real', 'project.json'),
    'utf8'), '{"a":1}', 'missing target (and folder) created');
  // Existing target: written through, link kept.
  atomicWriteFileSync(dest, '{"a":2}');
  assert.ok(fs.lstatSync(dest).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(dir, 'real', 'project.json'),
    'utf8'), '{"a":2}');
  // Broken chain: dest -> mid -> missing.
  const chainDest = path.join(dir, 'chain.json');
  link('mid.json', chainDest);
  link('final.json', path.join(dir, 'mid.json'));
  atomicWriteFileSync(chainDest, 'chain');
  assert.ok(fs.lstatSync(chainDest).isSymbolicLink(), 'chain head kept');
  assert.ok(fs.lstatSync(path.join(dir, 'mid.json')).isSymbolicLink(),
    'chain middle kept');
  assert.equal(fs.readFileSync(path.join(dir, 'final.json'), 'utf8'),
    'chain', 'chain target created');
  // followSymlink:false replaces the link itself (sync folder rule).
  const noFollow = path.join(dir, 'nofollow.json');
  link('elsewhere.json', noFollow);
  atomicWriteFileSync(noFollow, 'plain', { followSymlink: false });
  assert.ok(!fs.lstatSync(noFollow).isSymbolicLink(), 'link replaced');
  assert.equal(fs.readFileSync(noFollow, 'utf8'), 'plain');
  assert.ok(!fs.existsSync(path.join(dir, 'elsewhere.json')),
    'target not created when not following');
  // Symlink loop: error, link not clobbered.
  const loop = path.join(dir, 'loop.json');
  link('loop.json', loop);
  assert.throws(() => atomicWriteFileSync(loop, 'x'), /symbolic links/);
  assert.ok(fs.lstatSync(loop).isSymbolicLink(), 'loop link intact');
  // Plain new file still works.
  const plain = path.join(dir, 'plain.json');
  atomicWriteFileSync(plain, 'plain');
  assert.equal(fs.readFileSync(plain, 'utf8'), 'plain');
});

/* ---------- 5b. pending collab deletions ---------- */

test('pending collab ops: rev:null / contd false survive normalize + apply', () => {
  const st = L.normalizeState({
    blocks: [{ id: 'b1', kind: 'character', text: 'ANA', rev: 'Blue',
      autoContd: true, contdOptOut: true, dual: 'left' }],
    collab: { pending: [{ id: 'o1', clientId: 'c', lamport: 5,
      type: 'update', blockId: 'b1',
      block: { id: 'b1', kind: 'character', text: 'ANA', rev: null,
        autoContd: false, contdOptOut: false, dual: null } }] } });
  const pendingBlock = st.collab.pending[0].block;
  assert.equal(pendingBlock.rev, null, 'rev deletion kept');
  assert.equal(pendingBlock.autoContd, false, 'autoContd deletion kept');
  assert.equal(pendingBlock.contdOptOut, false, 'contdOptOut deletion kept');
  assert.equal(pendingBlock.dual, null, 'dual deletion kept');
  // Round-trip through JSON + renormalize (persist/reload).
  const reloaded = L.normalizeState(JSON.parse(JSON.stringify(st)));
  assert.equal(reloaded.collab.pending[0].block.rev, null);
  assert.equal(reloaded.collab.pending[0].block.autoContd, false);
  // Update-before-insert: pending deletion applies when insert lands.
  const fresh = L.normalizeState({ blocks: [],
    collab: { pending: reloaded.collab.pending } });
  L.applyCollabOps(fresh, [
    L.makeCollabOp('c', 1, 'update', { blockId: 'b1',
      block: { id: 'b1', kind: 'character', text: 'ANA', rev: null,
        autoContd: false, contdOptOut: false, dual: null } }),
    L.makeCollabOp('c', 2, 'insert', { blockId: 'b1',
      block: { id: 'b1', kind: 'character', text: 'ANA', rev: 'Blue',
        autoContd: true, contdOptOut: true, dual: 'left' } }),
  ]);
  const block = fresh.blocks.find(b => b.id === 'b1');
  assert.ok(block, 'insert landed');
  // Pending op (lamport 5 in meta, applied on insert) deletes the fields.
  assert.equal(block.rev, undefined, 'rev deleted by pending op');
  assert.equal(block.autoContd, undefined, 'autoContd deleted');
  assert.equal(block.contdOptOut, undefined, 'contdOptOut deleted');
  assert.equal(block.dual, undefined, 'dual deleted');
  // Absence still means unchanged; sender emits explicit deletions.
  const absent = L.normalizeState({ blocks: [],
    collab: { pending: [{ id: 'o2', clientId: 'c', lamport: 3,
      type: 'update', blockId: 'b1',
      block: { id: 'b1', kind: 'character', text: 'ANA' } }] } });
  assert.ok(!('rev' in absent.collab.pending[0].block),
    'absent rev stays absent');
  assert.ok(renderer.includes('rev: b.rev || null'),
    'sender emits explicit rev deletion');
  assert.ok(renderer.includes('autoContd: !!b.autoContd'),
    'sender emits explicit contd deletion');
});
