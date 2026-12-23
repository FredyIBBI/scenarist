// Regenerate director-differentiator examples: sample-coverage.md +
// sample-script-doctor.md from examples/sample.fountain.
// Run: node examples/make-director-samples.mjs
import { parseFountain } from '../src/fountain.ts';
import { generateShotList, scenesOf } from '../src/breakdown.ts';
import { analyzeCoverage, renderCoverageMarkdown } from '../src/coverage.ts';
import { analyzeScript, renderDoctorMarkdown } from '../src/script-doctor.ts';
import { readFileSync, writeFileSync } from 'node:fs';

const doc = parseFountain(readFileSync(new URL('./sample.fountain', import.meta.url), 'utf8'));
const scenes = scenesOf(doc.nodes);
const shots = generateShotList(doc.nodes);
// Tag the pocket watch so the insert check has something real to judge.
const watchNode = doc.nodes.find(n => n.kind === 'action' && /ceas/i.test(n.text));
const tags = watchNode ? [{
  id: 'tag-ceas', sceneId: scenes[0].sceneId, nodeId: watchNode.id,
  category: 'props', label: 'ceas de buzunar',
}] : [];

const coverage = analyzeCoverage(doc.nodes, shots, tags);
writeFileSync(new URL('./sample-coverage.md', import.meta.url),
  renderCoverageMarkdown(coverage));

const doctor = analyzeScript(doc.nodes, { templateId: 'short' });
writeFileSync(new URL('./sample-script-doctor.md', import.meta.url),
  renderDoctorMarkdown(doctor, doc.titlePage.title ?? 'Sample'));

console.log(`coverage filmScore=${coverage.filmScore} gaps=${coverage.scenes.reduce((a, s) => a + s.gaps.length, 0)}`);
console.log(`doctor findings=${doctor.summary.total} bySeverity=${JSON.stringify(doctor.summary.bySeverity)}`);
