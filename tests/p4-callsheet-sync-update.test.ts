// P4: call sheets, folder-sync classification/manifests, semver/update feed.
// Run: node --test tests/p4-callsheet-sync-update.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCallSheet, renderCallSheetHtml, renderCallSheetText, escapeHtml }
  from '../src/callsheet.ts';
import { hashContent, normalizePath, classifySync, compareManifests,
         buildManifest, parseManifest } from '../src/sync-folder.ts';
import type { FileState } from '../src/sync-folder.ts';
import { parseSemver, compareSemver, isNewer, parseUpdateFeed, selectUpdate,
         updateAvailable } from '../src/update.ts';
import type { Schedule, SceneStrip, ShootingDay } from '../src/scheduling.ts';

// --- fixtures ----------------------------------------------------------------
const strip = (over: Partial<SceneStrip>): SceneStrip => ({
  kind: 'scene', sceneId: 's1', sceneNumber: '1',
  slugline: 'INT. HOUSE - DAY', intExt: 'INT', location: 'HOUSE',
  dayNight: 'DAY', eighths: 8, eighthsLabel: '1', cast: ['ANA'], ...over,
});
const day: ShootingDay = {
  id: 'day-2', index: 1, date: '2027-01-12', label: 'Day 2',
  strips: [
    strip({ sceneId: 's1', sceneNumber: '4', cast: ['ANA', 'BOGDAN'], eighths: 12, eighthsLabel: '1 4/8', description: 'Ana finds the letter.' }),
    strip({ sceneId: 's2', sceneNumber: '5', slugline: 'EXT. GARDEN - NIGHT', intExt: 'EXT', location: 'GARDEN', dayNight: 'NIGHT', cast: ['BOGDAN', 'CARMEN'], eighths: 5, eighthsLabel: '5/8' }),
  ],
  banners: [{ kind: 'banner', id: 'b1', label: 'COMPANY MOVE', position: 1 }],
};
const schedule: Schedule = { days: [{ ...day, id: 'day-1', index: 0, label: 'Day 1', strips: [], banners: [] }, day], unscheduled: [] };

// --- call sheet --------------------------------------------------------------
test('callsheet: build from schedule+dayIndex, auto cast, totals', () => {
  const sheet = buildCallSheet({
    productionTitle: '  Post Decembrie ', schedule, dayIndex: 1,
    generalCallTime: '06:30', location: 'Studio A', weather: 'Clear, 4°C',
    meals: [{ label: 'Lunch', time: '13:00' }],
    crewCalls: [{ name: 'Dana', role: '1st AD' }],
    notes: 'Bring umbrellas.',
    advanceSchedule: ['Day 3: EXT. FIELD - DAWN'],
  });
  assert.equal(sheet.productionTitle, 'Post Decembrie');
  assert.equal(sheet.dayLabel, 'Day 2');
  assert.equal(sheet.dayNumber, 2);
  assert.equal(sheet.date, '2027-01-12');
  assert.equal(sheet.totalEighths, 17);
  assert.equal(sheet.totalEighthsLabel, '2 1/8');
  // Auto-derived: unique, first-appearance order, call = general call.
  assert.deepEqual(sheet.castCalls.map(c => [c.name, c.callTime]),
    [['ANA', '06:30'], ['BOGDAN', '06:30'], ['CARMEN', '06:30']]);
  assert.equal(sheet.crewCalls[0].callTime, '06:30'); // defaulted
  assert.deepEqual(sheet.notes, ['Bring umbrellas.']);
  assert.equal(sheet.scenes[0].description, 'Ana finds the letter.');
});

test('callsheet: supplied castCalls respected (incl. explicit empty), defaults filled', () => {
  const sheet = buildCallSheet({
    productionTitle: 'X', scheduleDay: day, generalCallTime: '07:00',
    castCalls: [{ name: 'Maria P.', character: 'ANA', makeupTime: '06:00' }],
  });
  assert.deepEqual(sheet.castCalls,
    [{ name: 'Maria P.', character: 'ANA', callTime: '07:00', makeupTime: '06:00', notes: undefined }]);
  const none = buildCallSheet({
    productionTitle: 'X', scheduleDay: day, generalCallTime: '07:00', castCalls: [],
  });
  assert.deepEqual(none.castCalls, []);
  assert.throws(() => buildCallSheet({ productionTitle: 'X', generalCallTime: '07:00' }), /scheduleDay/);
  assert.throws(() => buildCallSheet({ productionTitle: 'X', schedule, dayIndex: 9, generalCallTime: '07:00' }), /out of range/);
  assert.throws(() => buildCallSheet({ productionTitle: ' ', scheduleDay: day, generalCallTime: '07:00' }), /productionTitle/);
});

test('callsheet: HTML escapes script injection everywhere, print-ready shell', () => {
  const evil = '<script>alert("x")</script>';
  const sheet = buildCallSheet({
    productionTitle: evil, scheduleDay: {
      ...day,
      strips: [strip({ slugline: `INT. ${evil} - DAY`, cast: [evil], description: evil })],
      banners: [{ kind: 'banner', id: 'b', label: evil, position: 0 }],
    },
    generalCallTime: '06:30', location: evil, notes: [evil],
    castCalls: [{ name: evil, character: evil, notes: evil }],
    crewCalls: [{ name: evil, role: evil }],
    meals: [{ label: evil, time: '13:00' }],
    advanceSchedule: [evil],
  });
  const html = renderCallSheetHtml(sheet);
  assert.ok(!html.includes('<script>'), 'no raw script tag survives');
  assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'));
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('@media print') && html.includes('@page'));
  assert.ok(html.includes('<table>'));
  assert.equal(escapeHtml(`a&<>"'`), 'a&amp;&lt;&gt;&quot;&#39;');
});

test('callsheet: text render contains scenes, cast, banner, total', () => {
  const sheet = buildCallSheet({
    productionTitle: 'Post Decembrie', scheduleDay: day, generalCallTime: '06:30',
    location: 'Studio A', sunrise: '07:48', sunset: '16:52',
    meals: [{ label: 'Lunch', time: '13:00' }],
  });
  const text = renderCallSheetText(sheet);
  assert.match(text, /POST DECEMBRIE/);
  assert.match(text, /CALL SHEET — Day 2 — 2027-01-12 \(Day 2\)/);
  assert.match(text, /General call: 06:30/);
  assert.match(text, /4\. INT\. HOUSE - DAY \[DAY\] 1 4\/8 pp\. Cast: ANA, BOGDAN/);
  assert.match(text, /Ana finds the letter\./);
  assert.match(text, /--- COMPANY MOVE ---/);
  assert.match(text, /5\. EXT\. GARDEN - NIGHT \[NIGHT\] 5\/8 pp\./);
  assert.match(text, /Total: 2 1\/8 pages, 2 scene\(s\)/);
  assert.match(text, /CAST CALLS\n {2}ANA — call 06:30/);
  assert.match(text, /Lunch: 13:00/);
  // Banner sits between scene 4 and scene 5.
  assert.ok(text.indexOf('COMPANY MOVE') > text.indexOf('4. INT'));
  assert.ok(text.indexOf('COMPANY MOVE') < text.indexOf('5. EXT'));
});

// --- sync classification -----------------------------------------------------
const fs = (hash: string, over: Partial<FileState> = {}): FileState =>
  ({ path: 'script.fountain', hash, mtimeMs: 1000, size: 10, ...over });
const H1 = hashContent('one'), H2 = hashContent('two'), H3 = hashContent('three');

test('sync: hashContent + normalizePath', () => {
  assert.equal(hashContent(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(hashContent(new TextEncoder().encode('one')), H1);
  assert.equal(normalizePath('./a\\b//c.fountain'), 'a/b/c.fountain');
  assert.equal(normalizePath('/a/./b/'), 'a/b');
  assert.throws(() => normalizePath('../escape'), /\.\./);
  assert.throws(() => normalizePath('./'), /empty/);
});

test('sync: classification without base — never guess from mtime', () => {
  assert.equal(classifySync(fs(H1), fs(H1, { mtimeMs: 999_999 })), 'clean'); // hash wins over mtime
  assert.equal(classifySync(fs(H1), null), 'local-only');
  assert.equal(classifySync(null, fs(H1)), 'remote-only');
  assert.equal(classifySync(null, null), 'clean');
  // Different content, local clock far ahead: still conflict, not local-newer.
  assert.equal(classifySync(fs(H1, { mtimeMs: 10_000_000 }), fs(H2, { mtimeMs: 1 })), 'conflict');
  assert.equal(classifySync(fs(H1, { mtimeMs: 1 }), fs(H2, { mtimeMs: 10_000_000 })), 'conflict');
});

test('sync: classification with base — changed side wins, deletes propagate', () => {
  const base = fs(H1);
  assert.equal(classifySync(fs(H2), fs(H1), base), 'local-newer');
  assert.equal(classifySync(fs(H1), fs(H2), base), 'remote-newer');
  assert.equal(classifySync(fs(H2), fs(H3), base), 'conflict');       // both changed
  assert.equal(classifySync(fs(H2), fs(H2), base), 'clean');          // both changed identically
  assert.equal(classifySync(fs(H1), fs(H1), base), 'clean');
  assert.equal(classifySync(null, fs(H1), base), 'deleted-local');
  assert.equal(classifySync(fs(H1), null, base), 'deleted-remote');
  assert.equal(classifySync(null, null, base), 'both-deleted');
  assert.equal(classifySync(null, fs(H2), base), 'conflict');         // delete vs modify
  assert.equal(classifySync(fs(H2), null, base), 'conflict');
  // Hash-less fallback: size+mtime equality counts as unchanged.
  const noHash = (mtimeMs: number, size = 10): FileState => ({ path: 'x', mtimeMs, size });
  assert.equal(classifySync(noHash(1000), noHash(1000), noHash(1000)), 'clean');
  assert.equal(classifySync(noHash(2000), noHash(1000), noHash(1000)), 'local-newer');
});

test('sync: compareManifests — entries, summary, action plan', () => {
  const f = (path: string, hash: string): FileState => ({ path, hash, mtimeMs: 1, size: 1 });
  const base = [f('same.txt', H1), f('edited.txt', H1), f('gone-local.txt', H1), f('clash.txt', H1)];
  const local = [f('same.txt', H1), f('edited.txt', H2), f('clash.txt', H2), f('new-local.txt', H1)];
  const remote = [f('same.txt', H1), f('edited.txt', H1), f('gone-local.txt', H1), f('clash.txt', H3), f('new-remote.txt', H1)];
  const cmp = compareManifests(local, remote, base);
  assert.deepEqual(cmp.entries.map(e => e.path),
    ['clash.txt', 'edited.txt', 'gone-local.txt', 'new-local.txt', 'new-remote.txt', 'same.txt']);
  assert.deepEqual(Object.fromEntries(cmp.entries.map(e => [e.path, e.classification])), {
    'clash.txt': 'conflict', 'edited.txt': 'local-newer', 'gone-local.txt': 'deleted-local',
    'new-local.txt': 'local-only', 'new-remote.txt': 'remote-only', 'same.txt': 'clean',
  });
  assert.deepEqual(Object.fromEntries(cmp.plan.map(p => [p.path, p.action])), {
    'clash.txt': 'conflict', 'edited.txt': 'upload', 'gone-local.txt': 'delete-remote',
    'new-local.txt': 'upload', 'new-remote.txt': 'download', 'same.txt': 'none',
  });
  assert.equal(cmp.summary.total, 6);
  assert.equal(cmp.summary.conflict, 1);
  assert.equal(cmp.summary.clean, 1);
  assert.equal(cmp.summary['both-deleted'], 0);
  // Windows-style paths normalize and match their POSIX twins.
  const win = compareManifests([f('a\\b.txt', H1)], [f('a/b.txt', H1)]);
  assert.equal(win.entries[0].classification, 'clean');
  assert.throws(() => compareManifests([f('a.txt', H1), f('./a.txt', H2)], []), /duplicate/);
});

test('sync: manifest build/parse round-trip, rootHash stability, malformed throws', () => {
  const files = [
    { path: 'b/notes.md', content: 'hello' },
    { path: './script.fountain', content: 'INT. HOUSE - DAY' },
  ];
  const m1 = buildManifest(files, { generatedAt: '2027-01-12T06:00:00Z', deviceId: 'laptop' });
  const m2 = buildManifest([...files].reverse(), { generatedAt: 123, deviceId: 'desktop' });
  assert.deepEqual(m1.files.map(f => f.path), ['b/notes.md', 'script.fountain']); // sorted, normalized
  assert.equal(m1.rootHash, m2.rootHash); // order/device/time independent
  assert.equal(m1.files[0].size, 5);
  assert.equal(m1.files[0].hash, hashContent('hello'));
  assert.equal(m2.files[0].mtimeMs, 123); // numeric generatedAt default
  assert.notEqual(buildManifest([{ path: 'b/notes.md', content: 'changed' }],
    { generatedAt: 1, deviceId: 'x' }).rootHash, m1.rootHash);

  const parsed = parseManifest(JSON.stringify(m1));
  assert.deepEqual(parsed, m1);
  assert.deepEqual(parseManifest(m1), m1); // already-parsed value accepted

  assert.throws(() => parseManifest('not json'), /not valid JSON/);
  assert.throws(() => parseManifest('[]'), /must be a JSON object/);
  assert.throws(() => parseManifest(JSON.stringify({ ...m1, version: 2 })), /version/);
  assert.throws(() => parseManifest(JSON.stringify({ ...m1, rootHash: H1 })), /rootHash mismatch/);
  const tampered = JSON.parse(JSON.stringify(m1));
  tampered.files[0].hash = H2;
  assert.throws(() => parseManifest(tampered), /rootHash mismatch/);
  const badHash = JSON.parse(JSON.stringify(m1));
  badHash.files[0].hash = 'xyz';
  assert.throws(() => parseManifest(badHash), /sha256/);
  assert.throws(() => buildManifest(
    [{ path: 'a.txt', content: '1' }, { path: './a.txt', content: '2' }],
    { generatedAt: 1, deviceId: 'x' }), /duplicate/);
});

// --- semver / update feed ----------------------------------------------------
test('semver: parse strictness', () => {
  assert.deepEqual(parseSemver('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] });
  assert.deepEqual(parseSemver('1.0.0-alpha.1+build.42'),
    { major: 1, minor: 0, patch: 0, prerelease: ['alpha', 1], build: 'build.42' });
  for (const bad of ['1.2', '1.2.3.4', '01.2.3', '1.0.0-01', '1.0.0-', 'a.b.c', '', '1.0.0-alpha..1'])
    assert.equal(parseSemver(bad), null, bad);
});

test('semver: prerelease precedence chain + build ignored', () => {
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
  for (let i = 0; i < chain.length - 1; i++) {
    assert.equal(compareSemver(chain[i], chain[i + 1]), -1, `${chain[i]} < ${chain[i + 1]}`);
    assert.equal(compareSemver(chain[i + 1], chain[i]), 1);
    assert.ok(isNewer(chain[i + 1], chain[i]));
  }
  assert.equal(compareSemver('1.0.0+build1', '1.0.0+build2'), 0);
  assert.equal(compareSemver('2.0.0', '1.999.999'), 1);
  assert.equal(compareSemver('v1.2.3', '1.2.3'), 0);
  assert.throws(() => compareSemver('nope', '1.0.0'), /invalid semver/);
});

const feedJson = JSON.stringify({
  releases: [
    { version: '1.2.0', channel: 'stable', downloads: { 'win32-x64': 'https://x/1.2.0.exe' } },
    { version: '1.3.0-beta.1', channel: 'beta', downloads: { 'win32-x64': 'https://x/beta.exe' } },
    { version: '1.1.0', channel: 'stable' },
    { version: '2.0.0', channel: 'stable', minSupportedVersion: '1.2.0',
      downloads: { 'darwin-arm64': 'https://x/2.0.0.dmg' } },
  ],
});

test('update: feed parse + channel-aware selection', () => {
  const feed = parseUpdateFeed(feedJson);
  // Stable channel: newest stable, beta invisible.
  const stable = selectUpdate(feed, '1.1.0', { channel: 'stable', platform: 'win32-x64' });
  assert.equal(stable?.version, '2.0.0');
  assert.equal(stable?.downloadUrl, undefined); // no win build: attached as undefined, not filtered
  assert.equal(stable?.mandatory, true);        // 1.1.0 < minSupported 1.2.0
  // Beta channel from 1.2.0: 2.0.0 stable still beats 1.3.0-beta.1.
  assert.equal(selectUpdate(feed, '1.2.0', { channel: 'beta' })?.version, '2.0.0');
  // Without 2.0.0, beta sees the prerelease, stable doesn't.
  const noTwo = parseUpdateFeed({ releases: feed.releases.filter(r => r.version !== '2.0.0') });
  const beta = selectUpdate(noTwo, '1.2.0', { channel: 'beta', platform: 'win32-x64' });
  assert.equal(beta?.version, '1.3.0-beta.1');
  assert.equal(beta?.downloadUrl, 'https://x/beta.exe');
  assert.equal(beta?.mandatory, false);
  assert.equal(selectUpdate(noTwo, '1.2.0', { channel: 'stable' }), null);
  assert.equal(selectUpdate(feed, '2.0.0'), null); // up to date (default channel)
  assert.equal(updateAvailable(feed, '1.0.0'), true);
  assert.equal(updateAvailable(feed, '2.0.0'), false);
  // Same version in both channels → stable entry wins (promotion).
  const promoted = parseUpdateFeed({ releases: [
    { version: '1.5.0', channel: 'beta', notes: 'beta notes' },
    { version: '1.5.0', channel: 'stable', notes: 'stable notes' },
  ] });
  assert.equal(selectUpdate(promoted, '1.0.0', { channel: 'beta' })?.notes, 'stable notes');
});

test('update: feed validation throws, skips nothing silently', () => {
  assert.throws(() => parseUpdateFeed('nope'), /not valid JSON/);
  assert.throws(() => parseUpdateFeed({}), /releases must be an array/);
  assert.throws(() => parseUpdateFeed({ releases: [{ version: 'x', channel: 'stable' }] }), /valid semver/);
  assert.throws(() => parseUpdateFeed({ releases: [{ version: '1.0.0' }] }), /channel/);
  assert.throws(() => parseUpdateFeed({ releases: [{ version: '1.0.0', channel: 'nightly' }] }), /channel/);
  assert.throws(() => parseUpdateFeed({ releases: [
    { version: '1.0.0', channel: 'stable', downloads: { win: 42 } }] }), /URL/);
  assert.throws(() => parseUpdateFeed({ releases: [
    { version: '1.0.0', channel: 'stable' }, { version: 'v1.0.0', channel: 'stable' }] }), /duplicate/);
  assert.throws(() => parseUpdateFeed({ channel: 'nightly', releases: [] }), /channel/);
  assert.deepEqual(parseUpdateFeed({ releases: [] }), { releases: [] });
});
