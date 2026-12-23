// Regenerate examples/sample.pdf (subset-embedded Liberation Mono if present
// on this machine, else base-14 Courier path; streams FlateDecode-compressed).
// Run: node examples/make-sample-pdf.mjs
import { parseFountain } from '../src/fountain.ts';
import { buildPdfLayout } from '../src/pdf.ts';
import { renderPdfWithReport, validatePdf } from '../src/pdf-writer.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const doc = parseFountain(readFileSync(new URL('./sample.fountain', import.meta.url), 'utf8'));
const layout = buildPdfLayout(doc, { includeSceneNumbers: true });
const F = '/usr/share/fonts/truetype/liberation/';
const fonts = {};
for (const [style, file] of [['regular', 'LiberationMono-Regular.ttf'],
    ['bold', 'LiberationMono-Bold.ttf'], ['italic', 'LiberationMono-Italic.ttf']])
  if (existsSync(F + file)) fonts[style] = readFileSync(F + file);
const { bytes, warnings, embeddedFonts, embeddedFontBytes } = renderPdfWithReport(layout, {
  title: doc.titlePage.title, author: doc.titlePage.author, fonts });
writeFileSync(new URL('./sample.pdf', import.meta.url), bytes);
console.log('sample.pdf', bytes.length, 'bytes; embedded:', embeddedFonts.join(',') || 'none',
  embeddedFontBytes,
  '; warnings:', warnings, '; validate:', validatePdf(bytes));
