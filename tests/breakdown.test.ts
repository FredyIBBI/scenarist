import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFountain } from '../src/fountain.ts';
import { scenesOf, generateShotList, groupShotsByScene, breakdownSheets,
         castReport, locationReport, shotListCsv, breakdownCsv, inferShot } from '../src/breakdown.ts';
import type { BreakdownTag } from '../src/types.ts';

const doc = parseFountain(`INT. LICEU - CORIDOR - ZI

ANDREI ține un ceas de buzunar.

CLOSE UP - CEASUL

ANDREI
Nu trebuia să fii aici.

TRACKING SHOT - ANDREI MERGE

EXT. CURTEA ȘCOLII - NOAPTE

ȘTEFAN așteaptă lângă poartă.

ȘTEFAN
Ai întârziat, Andrei.

INT. LICEU - CORIDOR - ZI

ANDREI
M-am întors.
`);
// Fountain has no shot syntax in our parser path above (uppercase action);
// mark shot elements the way the editor would:
doc.nodes.forEach(n => { if (/^(CLOSE UP|TRACKING SHOT)/.test(n.text)) (n as { kind: string }).kind = 'shot'; });

test('scenesOf: numbers, slugline parts, speaking cast', () => {
  const scenes = scenesOf(doc.nodes);
  assert.equal(scenes.length, 3);
  assert.deepEqual(scenes.map(s => s.number), ['1', '2', '3']);
  assert.equal(scenes[0].location, 'LICEU - CORIDOR');
  assert.equal(scenes[1].intExt, 'EXT'); assert.equal(scenes[1].timeOfDay, 'NOAPTE');
  assert.deepEqual(scenes[0].characters, ['ANDREI']);
});

test('shot list: 1A/1B numbering, inferred size/move, master for shotless scene', () => {
  const shots = generateShotList(doc.nodes);
  assert.deepEqual(shots.map(s => s.number), ['1A', '1B', '2A', '3A']);
  assert.equal(shots[0].size, 'CU');
  assert.equal(shots[1].movement, 'tracking');
  assert.match(shots[2].description, /^Master/); assert.equal(shots[2].size, 'WS');
  assert.equal(inferShot('POV HANDHELD').size, 'POV');
  const grouped = groupShotsByScene(shots, doc.nodes);
  assert.equal(grouped[0].shots.length, 2); assert.equal(grouped[1].shots.length, 1);
});

test('breakdown sheets: tags by category, auto cast, eighths', () => {
  const scenes = scenesOf(doc.nodes);
  const tags: BreakdownTag[] = [
    { id: 't1', sceneId: scenes[0].sceneId, nodeId: 'x', category: 'props', label: 'ceas de buzunar' },
    { id: 't2', sceneId: scenes[0].sceneId, nodeId: 'x', category: 'wardrobe', label: 'uniformă', quantity: 2 },
    { id: 't3', sceneId: scenes[1].sceneId, nodeId: 'y', category: 'vehicles', label: 'Mercedes vechi' },
  ];
  const sheets = breakdownSheets(doc.nodes, tags);
  assert.equal(sheets[0].byCategory.props?.[0].label, 'ceas de buzunar');
  assert.deepEqual(sheets[0].cast, ['ANDREI']);
  assert.match(sheets[0].eighthsLabel, /\/8|^\d+$/);
  const csv = breakdownCsv(sheets);
  assert.ok(csv.startsWith('\uFEFF'));                       // Excel diacritics BOM
  assert.match(csv, /props,ceas de buzunar/);
  assert.match(csv, /cast,ANDREI/);
});

test('reports: cast lines/words/scenes, locations INT/EXT day/night', () => {
  const cast = castReport(doc.nodes);
  const andrei = cast.find(c => c.name === 'ANDREI')!;
  assert.deepEqual(andrei.scenes, ['1', '3']); assert.equal(andrei.lines, 2);
  assert.ok(andrei.words >= 6);
  const locs = locationReport(doc.nodes);
  const liceu = locs.find(l => l.location.includes('LICEU'))!;
  assert.equal(liceu.intExt, 'INT'); assert.equal(liceu.day, 2); assert.equal(liceu.night, 0);
  assert.equal(locs.find(l => l.intExt === 'EXT')?.night, 1);
});

test('shot list CSV: header, quoting, diacritics', () => {
  const csv = shotListCsv(generateShotList(doc.nodes), doc.nodes);
  assert.match(csv, /Shot,Scene,Slugline,Size,Movement/);
  assert.match(csv, /1A,1,"?INT\. LICEU/);
  assert.match(csv, /CURTEA ȘCOLII/);
});
