// Fidelity analysis: parse sample FDX with our core, paginate, extract the
// sample's own ElementSettings/PageLayout/SceneProperties as ground truth.
// Run: node fidelity/analyze.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { parseFdx } from '../src/fdx.ts';
import { paginate, charsPerLine, MARGINS, SPACE_BEFORE } from '../src/pagination.ts';

const dir = new URL('./samples/', import.meta.url).pathname;
for (const f of readdirSync(dir).filter(x => x.endsWith('.fdx')).sort()) {
  const xml = readFileSync(dir + f, 'utf8');
  const version = xml.match(/<FinalDraft[^>]*Version="([^"]*)"/)?.[1];
  let doc, err = null;
  try { doc = parseFdx(xml); } catch (e) { err = String(e); }
  console.log(`\n=== ${f} (FDX v${version}, ${xml.length} bytes)`);
  if (err) { console.log('PARSE ERROR:', err); continue; }
  const kinds = {};
  for (const n of doc.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  const pag = paginate(doc.nodes);
  console.log(`nodes=${doc.nodes.length} kinds=${JSON.stringify(kinds)}`);
  console.log(`our pagination: ${pag.pages.length} page(s), lines/page=${pag.pages.map(p => p.lines.length).join(',')}`);
  console.log(`our scene eighths: ${pag.sceneEighths.map(s => `${s.slugline.slice(0, 40)}=${s.label} (${s.lines} lines)`).join(' | ') || 'none'}`);
  const scenes = [...xml.matchAll(/SceneProperties Length="([^"]*)" Page="([^"]*)"/g)];
  if (scenes.length) console.log(`FD SceneProperties: ${scenes.map(m => `Length=${m[1]} Page=${m[2]}`).join(' | ')}`);
  const pl = xml.match(/<PageLayout[^>]*>/)?.[0];
  if (pl) console.log('PageLayout:', pl.replace(/\s+/g, ' '));
  const ps = xml.match(/<PageSize[^>]*\/>/)?.[0];
  if (ps) console.log('PageSize:', ps);
  for (const m of xml.matchAll(/<ElementSettings Type="([^"]*)">([\s\S]*?)<\/ElementSettings>/g)) {
    const spec = m[2].match(/<ParagraphSpec[^>]*\/>/)?.[0];
    if (spec) console.log(`  ES ${m[1]}: ${spec.replace(/\s+/g, ' ')}`);
  }
  const mores = xml.match(/<DialogueBreaks[^>]*\/>/)?.[0];
  if (mores) console.log('DialogueBreaks:', mores);
  const sn = xml.match(/<SceneNumberOptions[^>]*>/)?.[0];
  if (sn) console.log('SceneNumberOptions:', sn);
  const rev = xml.match(/<Revisions[^>]*>/)?.[0];
  if (rev) console.log('Revisions:', rev);
}
console.log('\n=== OUR MODEL');
for (const k of Object.keys(MARGINS))
  console.log(`${k}: left=${MARGINS[k].left} rightMargin=${MARGINS[k].right} chars/line=${charsPerLine(k)} spaceBefore=${SPACE_BEFORE[k] ?? '-'}`);
console.log('dualDialogue chars/column =', charsPerLine('dualDialogue'));
