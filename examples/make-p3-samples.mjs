// Regenerate P3 examples: sample-schedule.csv, sample.docx, sample.rtf
// from examples/sample.fountain. Run: node examples/make-p3-samples.mjs
import { parseFountain } from '../src/fountain.ts';
import { buildStrips, createSchedule, scheduleCsv, doodReport, doodCsv }
  from '../src/scheduling.ts';
import { renderDocx, validateDocx } from '../src/docx.ts';
import { renderRtf, validateRtf } from '../src/rtf.ts';
import { readFileSync, writeFileSync } from 'node:fs';

const doc = parseFountain(readFileSync(new URL('./sample.fountain', import.meta.url), 'utf8'));

// Stripboard demo: cap 3/8 page/day so the 3/8 + 1/8 sample scenes land on
// separate shooting days (day scene + night scene, as a real schedule would).
const strips = buildStrips(doc.nodes, { pageSize: doc.pageSize });
const schedule = createSchedule(strips, { maxEighthsPerDay: 3, startDate: '2027-01-04' });
writeFileSync(new URL('./sample-schedule.csv', import.meta.url), scheduleCsv(schedule));
writeFileSync(new URL('./sample-dood.csv', import.meta.url),
  doodCsv(doodReport(schedule, { travelBeforeFirst: true })));
console.log('sample-schedule.csv:', schedule.days.length, 'shooting day(s),',
  strips.length, 'strips;', strips.map(s => `${s.sceneNumber}:${s.eighthsLabel}`).join(' '));

const docx = renderDocx(doc, { sceneNumbers: true });
writeFileSync(new URL('./sample.docx', import.meta.url), docx);
console.log('sample.docx', docx.length, 'bytes; validate:', validateDocx(docx));

const rtf = renderRtf(doc, { sceneNumbers: true });
writeFileSync(new URL('./sample.rtf', import.meta.url), rtf);
console.log('sample.rtf', rtf.length, 'bytes; validate:', validateRtf(rtf),
  '; ascii-only:', /^[\x00-\x7F]*$/.test(rtf));
