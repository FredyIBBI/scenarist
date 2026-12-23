import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptNode } from '../src/types.ts';
import { formatEighths } from '../src/pagination.ts';
import {
  buildStrips, deriveDayNight, createSchedule, assignStrip, moveStrip, unschedule,
  addDay, removeDay, addBanner, dayTotals, scheduleTotals, doodReport,
  validateSchedule, scheduleCsv, doodCsv,
  type SceneStrip, type Schedule, type ShootingDay,
} from '../src/scheduling.ts';
import {
  lockPages, applyPageLock, lockSceneNumbers, applySceneNumbers,
  relock, unlock, isLocked, suffixLabel,
} from '../src/page-lock.ts';
import {
  createThread, assignScene, unassignScene, setThreadScenes, threadsForScene,
  scenesForCharacter, arcTimeline, threadStats, coverageReport, validateThreads,
  threadCsv,
} from '../src/threads.ts';

const sh = (id: string, text: string): ScriptNode => ({ id, kind: 'sceneHeading', text });
const act = (id: string, text = 'Something happens.'): ScriptNode => ({ id, kind: 'action', text });
const chr = (id: string, text: string): ScriptNode => ({ id, kind: 'character', text });
const dlg = (id: string, text: string): ScriptNode => ({ id, kind: 'dialogue', text });
const pb = (id: string): ScriptNode => ({ id, kind: 'pageBreak', text: '' });

const strip = (sceneId: string, over: Partial<SceneStrip> = {}): SceneStrip => ({
  kind: 'scene', sceneId, sceneNumber: sceneId.replace(/\D/g, '') || sceneId,
  slugline: `INT. ${over.location ?? 'ROOM'} - DAY`,
  intExt: 'INT', location: 'ROOM', timeOfDay: 'DAY', dayNight: 'DAY',
  eighths: 8, eighthsLabel: formatEighths(over.eighths ?? 8), cast: [],
  ...over,
});
const mkDay = (index: number, strips: SceneStrip[]): ShootingDay =>
  ({ id: `day-${index + 1}`, index, label: `Day ${index + 1}`, strips, banners: [] });

// --- Scheduling: strips -------------------------------------------------------
const script: ScriptNode[] = [
  sh('s1', 'INT. KITCHEN - DAY'),
  { id: 'syn1', kind: 'synopsis', text: 'Andrei confronts Maria.' },
  act('a1'), chr('c1', 'ANDREI'), dlg('d1', 'You came back.'),
  chr('c2', 'MARIA (V.O.)'), dlg('d2', 'I never left.'),
  chr('c3', 'ANDREI'), dlg('d3', 'Then stay.'),
  sh('s2', 'EXT. STREET - NOAPTE'), act('a2'), chr('c4', 'ANDREI'), dlg('d4', 'Wait.'),
  sh('s3', 'INT. KITCHEN - ZORI'), act('a3'),
  sh('s4', 'EXT. FIELD - AMURG'), act('a4'),
  sh('s5', 'INT. OFFICE - CONTINUU'), act('a5'),
  sh('s6', 'INT. VOID'), act('a6'),
];

test('buildStrips: EN+RO day/night, cast dedup, synopsis, extra cast, page start', () => {
  const strips = buildStrips(script, {
    extraCast: { s2: ['extra guy', 'ANDREI'] },
    synopses: { s2: 'Night chase.' },
  });
  assert.deepEqual(strips.map(s => s.dayNight),
    ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'UNKNOWN']);
  assert.deepEqual(strips.map(s => s.sceneNumber), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(strips[0].cast, ['ANDREI', 'MARIA']);
  assert.deepEqual(strips[1].cast, ['ANDREI', 'EXTRA GUY']);
  assert.equal(strips[0].description, 'Andrei confronts Maria.');
  assert.equal(strips[1].description, 'Night chase.');
  assert.equal(strips[0].intExt, 'INT'); assert.equal(strips[0].location, 'KITCHEN');
  assert.equal(strips[1].timeOfDay, 'NOAPTE');
  assert.ok(strips.every(s => s.pageStart === 1 && s.eighths >= 1 && s.eighthsLabel));
  assert.equal(deriveDayNight('ZI'), 'DAY');
  assert.equal(deriveDayNight('MAI TÂRZIU'), 'CONTINUOUS');
  assert.equal(deriveDayNight('SEARA'), 'DUSK');
  assert.equal(deriveDayNight(undefined), 'UNKNOWN');
});

test('createSchedule: greedy pack, oversize strip alone, weekday dates skip weekend', () => {
  const strips = [32, 32, 32, 80].map((e, i) => strip(`sc${i + 1}`, { eighths: e }));
  const schedule = createSchedule(strips, { maxEighthsPerDay: 64, startDate: '2027-01-01' });
  assert.deepEqual(schedule.days.map(d => d.strips.map(s => s.sceneId)),
    [['sc1', 'sc2'], ['sc3'], ['sc4']]);
  // 2027-01-01 is a Friday; default Mon-Fri shooting skips the weekend.
  assert.deepEqual(schedule.days.map(d => d.date), ['2027-01-01', '2027-01-04', '2027-01-05']);
  assert.deepEqual(schedule.days.map(d => d.label), ['Day 1', 'Day 2', 'Day 3']);
  assert.deepEqual(createSchedule([]).days, []);
  assert.throws(() => createSchedule(strips, { startDate: '2027-02-30' }), RangeError);
});

test('manual ops are immutable: assign/move/unschedule/addDay/removeDay/banner', () => {
  const base = createSchedule([strip('sc1'), strip('sc2'), strip('sc3')], { maxEighthsPerDay: 16 });
  assert.deepEqual(base.days.map(d => d.strips.map(s => s.sceneId)), [['sc1', 'sc2'], ['sc3']]);

  const moved = moveStrip(base, 'sc3', 0, 0);
  assert.deepEqual(moved.days.map(d => d.strips.map(s => s.sceneId)), [['sc3', 'sc1', 'sc2'], []]);
  assert.deepEqual(base.days.map(d => d.strips.map(s => s.sceneId)), [['sc1', 'sc2'], ['sc3']]);

  const unscheduled = unschedule(moved, 'sc1');
  assert.deepEqual(unscheduled.unscheduled.map(s => s.sceneId), ['sc1']);
  const reassigned = assignStrip(unscheduled, 'sc1', 1);
  assert.deepEqual(reassigned.days[1].strips.map(s => s.sceneId), ['sc1']);
  assert.deepEqual(reassigned.unscheduled, []);

  const withDay = addDay(reassigned, { index: 1, label: 'Pickup' });
  assert.deepEqual(withDay.days.map(d => d.label), ['Day 1', 'Pickup', 'Day 3']);
  assert.deepEqual(withDay.days.map(d => d.index), [0, 1, 2]);
  const removed = removeDay(withDay, 2);
  assert.deepEqual(removed.unscheduled.map(s => s.sceneId), ['sc1']);
  assert.equal(removed.days.length, 2);

  const bannered = addBanner(base, 0, 'COMPANY MOVE', 1);
  assert.equal(bannered.days[0].banners[0].label, 'COMPANY MOVE');
  assert.equal(base.days[0].banners.length, 0);
  assert.throws(() => assignStrip(base, 'nope', 0), RangeError);
  assert.throws(() => assignStrip(base, 'sc1', 5), RangeError);
});

test('dayTotals + scheduleTotals', () => {
  const schedule: Schedule = {
    days: [mkDay(0, [
      strip('sc1', { eighths: 12, location: 'KITCHEN', cast: ['ANDREI', 'MARIA'] }),
      strip('sc2', { eighths: 4, location: 'STREET', cast: ['ANDREI'] }),
    ])],
    unscheduled: [strip('sc3', { eighths: 8, cast: ['STEFAN'] })],
  };
  const [day] = dayTotals(schedule);
  assert.equal(day.eighths, 16); assert.equal(day.label, '2'); assert.equal(day.eighthsLabel, '2');
  assert.equal(day.sceneCount, 2);
  assert.deepEqual(day.locations, ['KITCHEN', 'STREET']);
  assert.deepEqual(day.cast, ['ANDREI', 'MARIA']);
  const totals = scheduleTotals(schedule);
  assert.equal(totals.scheduledEighths, 16);
  assert.equal(totals.unscheduledEighths, 8);
  assert.equal(totals.totalEighths, 24);
  assert.equal(totals.eighthsLabel, '3');
  assert.deepEqual(totals.cast, ['ANDREI', 'MARIA', 'STEFAN']);
});

test('DOOD: exact W/H/T/O matrix with travel, and without', () => {
  const schedule: Schedule = {
    days: [
      mkDay(0, [strip('sc1', { cast: ['ANA'] })]),
      mkDay(1, [strip('sc2', { cast: ['BOGDAN'] })]),
      mkDay(2, [strip('sc3', { cast: ['ANA'] })]),
      mkDay(3, [strip('sc4', { cast: ['CARMEN'] })]),
    ],
    unscheduled: [],
  };
  const dood = doodReport(schedule, {
    cast: ['ANA', 'BOGDAN', 'CARMEN', 'DAN'],
    travelBeforeFirst: true, travelAfterLast: true,
  });
  assert.deepEqual(dood.rows.map(r => [r.cast, r.codes.join('')]), [
    ['ANA', 'WHWT'], ['BOGDAN', 'TWTO'], ['CARMEN', 'OOTW'], ['DAN', 'OOOO'],
  ]);
  assert.deepEqual(dood.rows[0].totals,
    { work: 2, hold: 1, travel: 1, off: 0, firstDay: 1, lastDay: 3 });
  assert.equal(dood.rows[3].firstDay, null);
  const noTravel = doodReport(schedule);
  assert.deepEqual(noTravel.rows.map(r => r.codes.join('')), ['WHWO', 'OWOO', 'OOOW']);
});

test('validateSchedule: capacity, light order, empty, unscheduled, unknown, duplicate', () => {
  const schedule: Schedule = {
    days: [
      mkDay(0, [
        strip('sc1', { eighths: 40, dayNight: 'NIGHT', timeOfDay: 'NIGHT' }),
        strip('sc2', { eighths: 40 }),
      ]),
      mkDay(1, []),
      mkDay(2, [
        strip('sc1', { location: 'ELSEWHERE' }),
        strip('sc9', { location: 'ELSEWHERE', dayNight: 'UNKNOWN', timeOfDay: undefined }),
      ]),
    ],
    unscheduled: [strip('sc7')],
  };
  const warnings = validateSchedule(schedule, { maxEighthsPerDay: 64 });
  const codes = warnings.map(w => w.code);
  for (const code of ['day-over-capacity', 'day-after-night', 'empty-day',
                      'unscheduled-scene', 'unknown-time-of-day', 'duplicate-scene'])
    assert.ok(codes.includes(code), `expected ${code} in ${codes}`);
  assert.equal(warnings.find(w => w.code === 'day-over-capacity')?.severity, 'error');
  assert.equal(warnings.find(w => w.code === 'day-after-night')?.sceneId, 'sc2');
});

test('validateSchedule: location changes/split, magic hour, dawn, cast hold', () => {
  const schedule: Schedule = {
    days: [
      mkDay(0, ['A', 'B', 'C', 'D'].map((loc, i) =>
        strip(`sc${i + 1}`, { location: loc, cast: i === 0 ? ['SOLO'] : [] }))),
      mkDay(1, [
        strip('sc5', { location: 'X', dayNight: 'DAWN', timeOfDay: 'DAWN' }),
        strip('sc6', { location: 'X', dayNight: 'DUSK', timeOfDay: 'DUSK' }),
      ]),
      mkDay(2, [
        strip('sc7', { location: 'A' }),
        strip('sc8', { location: 'A', dayNight: 'DAWN', timeOfDay: 'DAWN' }),
      ]),
      mkDay(3, [strip('sc9', { location: 'Y', cast: ['SOLO'] })]),
    ],
    unscheduled: [],
  };
  const codes = validateSchedule(schedule, { maxHoldDays: 1 }).map(w => w.code);
  for (const code of ['too-many-location-changes', 'location-split',
                      'magic-hour-conflict', 'dawn-after-day', 'cast-long-hold'])
    assert.ok(codes.includes(code), `expected ${code} in ${codes}`);
});

test('scheduleCsv + doodCsv: BOM, RFC4180 quoting, banner and unscheduled rows', () => {
  let schedule: Schedule = {
    days: [{ ...mkDay(0, [strip('sc1', {
      location: 'KITCHEN, MAIN', cast: ['ANDREI', 'MARIA'],
      description: 'He said "go", then left.',
    })]), date: '2027-01-04' }],
    unscheduled: [strip('sc2')],
  };
  schedule = addBanner(schedule, 0, 'COMPANY MOVE', 0);
  const csv = scheduleCsv(schedule);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('\r\n'));
  assert.ok(csv.startsWith('\uFEFFDay,Date,Scene,Int/Ext,Location,Time,Pages,Cast,Description\r\n'));
  assert.ok(csv.includes('COMPANY MOVE'));
  assert.ok(csv.includes('"KITCHEN, MAIN"'));
  assert.ok(csv.includes('"He said ""go"", then left."'));
  assert.ok(csv.includes('ANDREI; MARIA'));
  assert.ok(csv.includes('UNSCHEDULED,,2,'));

  const dood = doodCsv(doodReport(schedule, { travelAfterLast: true }));
  assert.equal(dood.charCodeAt(0), 0xFEFF);
  assert.ok(dood.includes('Cast,Day 1 (2027-01-04),Work,Hold,Travel,Off,First Day,Last Day'));
  assert.ok(dood.includes('ANDREI,W,1,0,0,0,1,1'));
});

// --- Page locking --------------------------------------------------------------
const pageScript: ScriptNode[] = [
  sh('s1', 'INT. KITCHEN - DAY'), act('a1'), pb('pb1'),
  act('a2'), pb('pb2'), act('a3'),
];

test('lockPages + inserted page gets A suffix, locked labels unchanged', () => {
  const state = lockPages(pageScript);
  assert.deepEqual(state.pages.map(p => p.label), ['1', '2', '3']);
  assert.deepEqual(state.pages[0].nodeIds, ['s1', 'a1']);
  assert.equal(state.pages[0].firstNodeId, 's1');
  assert.deepEqual(state.sceneNumbers, { s1: '1' });

  const edited = [sh('s1', 'INT. KITCHEN - DAY'), act('a1'), pb('pb1'),
                  act('aNew'), pb('pbNew'), act('a2'), pb('pb2'), act('a3')];
  const result = applyPageLock(edited, state);
  assert.deepEqual(result.pages.map(p => p.label), ['1', '1A', '2', '3']);
  assert.equal(result.pages[1].inserted, true);
  assert.deepEqual(result.pages.map(p => p.number), [1, 2, 3, 4]);
});

test('locked page content overflowing to a second page takes the A suffix', () => {
  const state = lockPages(pageScript);
  const edited = [sh('s1', 'INT. KITCHEN - DAY'), act('a1', 'x'.repeat(3600)), pb('pb1'),
                  act('a2'), pb('pb2'), act('a3')];
  assert.deepEqual(applyPageLock(edited, state).pages.map(p => p.label), ['1', '1A', '2', '3']);
});

test('deleted locked page retained as OMITTED; all deleted keeps placeholders', () => {
  const state = lockPages(pageScript);
  const edited = [sh('s1', 'INT. KITCHEN - DAY'), act('a1'), pb('pb1'), act('a3')];
  const result = applyPageLock(edited, state);
  assert.deepEqual(result.pages.map(p => p.label), ['1', '2', '3']);
  assert.equal(result.pages[1].omitted, true);
  assert.equal(result.pages[1].lines[0].text, 'OMITTED');

  const wiped = applyPageLock([], state);
  assert.deepEqual(wiped.pages.map(p => [p.label, p.omitted]),
    [['1', true], ['2', true], ['3', true]]);
});

test('page inserted before locked page 1 is prefix page "A"', () => {
  const state = lockPages(pageScript);
  const edited = [act('aNew'), pb('pbNew'), ...pageScript];
  assert.deepEqual(applyPageLock(edited, state).pages.map(p => p.label), ['A', '1', '2', '3']);
});

const sceneScript = (ids: string[]): ScriptNode[] =>
  ids.flatMap(id => [sh(id, `INT. ROOM ${id} - DAY`), act(`act-${id}`)]);

test('scene numbers: inserted 2A/2B, prefix "A" before scene 1', () => {
  const locked = lockSceneNumbers(sceneScript(['s1', 's2', 's3']));
  assert.deepEqual(locked, { s1: '1', s2: '2', s3: '3' });
  const edited = sceneScript(['s0', 's1', 's2', 'x1', 'x2', 's3']);
  const assignments = applySceneNumbers(edited, locked);
  assert.deepEqual(assignments.map(a => a.number), ['A', '1', '2', '2A', '2B', '3']);
  assert.deepEqual(assignments.filter(a => a.inserted).map(a => a.sceneId), ['s0', 'x1', 'x2']);
});

test('scene numbers: deleted locked scene stays as OMITTED placeholder', () => {
  const state = lockPages(sceneScript(['s1', 's2', 's3']));
  const edited = sceneScript(['s1', 'x1', 's3']);
  const assignments = applySceneNumbers(edited, state);
  assert.deepEqual(assignments.map(a => a.number), ['1', 'OMITTED', '1A', '3']);
  const omitted = assignments[1];
  assert.equal(omitted.sceneId, 's2');
  assert.equal(omitted.lockedNumber, '2');
  assert.equal(omitted.afterSceneId, 's1');
  assert.match(omitted.slugline ?? '', /ROOM s2/);
  // applyPageLock carries the same assignments + lookup map.
  const paged = applyPageLock(edited, state);
  assert.deepEqual(paged.sceneNumberById, { s1: '1', x1: '1A', s3: '3' });
});

test('relock renumbers, unlock/isLocked, suffixLabel overflow', () => {
  const state = lockPages(pageScript);
  assert.ok(isLocked(state));
  assert.equal(unlock(state), null);
  assert.equal(isLocked(null), false);
  const edited = [act('aNew'), pb('pbNew'), ...pageScript];
  const relocked = relock(edited, state);
  assert.deepEqual(relocked.pages.map(p => p.label), ['1', '2', '3', '4']);
  assert.equal(suffixLabel('12', 0), '12A');
  assert.equal(suffixLabel('12', 25), '12Z');
  assert.equal(suffixLabel('12', 26), '12AA');
  assert.equal(suffixLabel('', 0), 'A');
});

// --- Threads -------------------------------------------------------------------
const threadScript: ScriptNode[] = [
  sh('sc1', 'INT. A - DAY'), chr('t1', 'ANDREI'), dlg('t2', 'Hi.'),
  sh('sc2', 'INT. B - DAY'), act('t3'),
  sh('sc3', 'INT. C - DAY'), chr('t4', 'MARIA'), dlg('t5', 'Yo.'),
  sh('sc4', 'INT. D - DAY'), act('t6'),
  sh('sc5', 'INT. E - DAY'), act('t7'),
  sh('sc6', 'INT. F - DAY'), chr('t8', 'ANDREI'), dlg('t9', 'Bye.'),
];

test('thread ops + arcTimeline presence vector', () => {
  let a = createThread('a', 'Andrei arc', { color: 'orange' });
  a = assignScene(assignScene(a, 'sc1'), 'sc1'); // duplicate assign is a no-op
  a = setThreadScenes(a, ['sc1', 'sc3', 'sc6']);
  const b = createThread('b', 'Maria arc', { sceneIds: ['sc3', 'sc4', 'sc3'] });
  assert.deepEqual(b.sceneIds, ['sc3', 'sc4']);
  assert.deepEqual(unassignScene(a, 'sc3').sceneIds, ['sc1', 'sc6']);
  assert.deepEqual(a.sceneIds, ['sc1', 'sc3', 'sc6']); // immutable
  assert.deepEqual(threadsForScene([a, b], 'sc3').map(t => t.id), ['a', 'b']);
  assert.deepEqual(scenesForCharacter(threadScript, 'andrei'), ['sc1', 'sc6']);

  const [timeline] = arcTimeline([a], threadScript);
  assert.deepEqual(timeline.presence, [true, false, true, false, false, true]);
  assert.deepEqual(timeline.points.map(p => p.sceneNumber), ['1', '2', '3', '4', '5', '6']);
  assert.equal(timeline.firstAppearance?.sceneIndex, 0);
  assert.equal(timeline.lastAppearance?.sceneNumber, '6');
});

test('threadStats: exact coverage, gaps, leading/trailing', () => {
  const a = createThread('a', 'A', { sceneIds: ['sc1', 'sc3', 'sc6'] });
  const b = createThread('b', 'B', { sceneIds: ['sc3', 'sc4'] });
  const empty = createThread('e', 'E');
  const [sa, sb, se] = threadStats([a, b, empty], threadScript);
  assert.equal(sa.sceneCount, 3); assert.equal(sa.coveragePct, 50);
  assert.equal(sa.firstScene, '1'); assert.equal(sa.lastScene, '6');
  assert.deepEqual(sa.gaps.map(g => [g.fromScene, g.toScene, g.length]),
    [['1', '3', 1], ['3', '6', 2]]);
  assert.equal(sa.longestGap, 2); assert.equal(sa.avgGap, 1.5);
  assert.equal(sa.leadingGap, 0); assert.equal(sa.trailingGap, 0);
  assert.equal(sb.coveragePct, 33.3);
  assert.equal(sb.leadingGap, 2); assert.equal(sb.trailingGap, 2);
  assert.equal(sb.longestGap, 0); assert.equal(sb.avgGap, 0);
  assert.equal(se.sceneCount, 0); assert.equal(se.firstScene, null);
  assert.equal(se.longestGap, 6); assert.equal(se.leadingGap, 6);
});

test('coverageReport, validateThreads, threadCsv', () => {
  const a = createThread('a', 'A', { sceneIds: ['sc1', 'sc3', 'sc6'] });
  const b = createThread('b', 'B', { sceneIds: ['sc3', 'sc4'] });
  const report = coverageReport([a, b], threadScript);
  assert.equal(report.totalScenes, 6);
  assert.equal(report.coveredScenes, 4);
  assert.equal(report.coveragePct, 66.7);
  assert.deepEqual(report.uncoveredScenes.map(s => s.sceneNumber), ['2', '5']);
  assert.deepEqual(report.multiThreadScenes.map(s => [s.sceneNumber, s.threadIds]),
    [['3', ['a', 'b']]]);
  assert.deepEqual(report.overlaps.map(o => [o.threadA, o.threadB, o.sharedScenes, o.sceneIds]),
    [['A', 'B', 1, ['sc3']]]);

  const bad = { id: 'a', name: '', sceneIds: ['sc1', 'sc1', 'ghost'] };
  const codes = validateThreads([a, bad, createThread('e', 'E')], threadScript).map(w => w.code);
  for (const code of ['duplicate-thread-id', 'missing-name', 'duplicate-scene',
                      'unknown-scene', 'empty-thread'])
    assert.ok(codes.includes(code), `expected ${code} in ${codes}`);

  const csv = threadCsv(threadStats([a, b], threadScript));
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('Thread,Scenes,Coverage %,First Scene,Last Scene'));
  assert.ok(csv.includes('A,3,50,1,6,2,1.5,0,0'));
});
