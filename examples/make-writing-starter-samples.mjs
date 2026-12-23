// Regenerate writing-starter examples: example-project.json (the full
// "The Last Tram" demo project) + snippet-catalog.md (EN/RO catalog).
// Run: node examples/make-writing-starter-samples.mjs
import { SNIPPET_CATALOG, SNIPPET_CATEGORIES } from '../src/writing-starter.ts';
import { SHOT_TEMPLATES } from '../src/shot-templates.ts';
import { buildExampleProject, validateExampleProject } from '../src/example-project.ts';
import { writeFileSync } from 'node:fs';

const example = buildExampleProject();
const integrity = validateExampleProject(example);
if (!integrity.ok) throw new Error(`example integrity: ${integrity.errors.join('; ')}`);
writeFileSync(new URL('./example-project.json', import.meta.url),
  JSON.stringify(example, null, 2) + '\n');

const lines = ['# Writing starter — snippet catalog', '',
  `${SNIPPET_CATALOG.length} snippets. Insert with \`insertSnippet(nodes, atIndex, id, values)\`.`, ''];
for (const cat of SNIPPET_CATEGORIES) {
  lines.push(`## ${cat.labelEn} / ${cat.labelRo}`, '');
  for (const sn of SNIPPET_CATALOG.filter(s => s.category === cat.id))
    lines.push(`- \`${sn.id}\` — ${sn.labelEn} / ${sn.labelRo} ` +
      `(${sn.blocks.length} block${sn.blocks.length === 1 ? '' : 's'})`);
  lines.push('');
}
lines.push('## Shot templates', '');
for (const tpl of SHOT_TEMPLATES)
  lines.push(`- \`${tpl.id}\` — ${tpl.labelEn} / ${tpl.labelRo}: ${tpl.descriptionEn}`);
lines.push('');
writeFileSync(new URL('./snippet-catalog.md', import.meta.url), lines.join('\n'));

console.log(`example: ${integrity.stats.scenes} scenes, ${integrity.stats.shots} shots, ` +
  `coverage ${integrity.stats.coverageScore}/100 (${integrity.stats.coverageGaps} gap)`);
console.log(`snippets: ${SNIPPET_CATALOG.length}, templates: ${SHOT_TEMPLATES.length}`);
