'use strict';
/* Perf bench: 1000-scene synthetic (~273 pages desktop pagination).
 * Run: node desktop/qa/perf-bench.cjs */
const L = require('../app/logic.js');
let s = 'Title: Big\n\n';
for (let i = 1; i <= 1000; i++) {
  s += `INT. LOCATIA ${i % 40} - ZI\n\nAndrei intră cu ceasul de buzunar și privește camera ${i}. Lumina cade oblic peste masă, Maria așteaptă lângă fereastră.\n\nANDREI\nTrebuie să plecăm acum, înainte să se întunece.\n\nMARIA\nNu plec nicăieri până nu-mi spui adevărul.\n\n`;
}
const t = (n, f) => { const a = performance.now(); const r = f();
  console.log(n.padEnd(22), (performance.now() - a).toFixed(1) + 'ms',
    r && r.length !== undefined ? 'len=' + r.length : '',
    r && r.pages ? 'pages=' + r.pages.length : ''); return r; };
const st = t('parseFountain', () => L.parseFountain(s));
console.log('blocks', st.blocks.length);
t('paginate (cold)', () => L.paginate(st.blocks, {}));
t('paginate (warm)', () => L.paginate(st.blocks, {}));
t('paginate (warm2)', () => L.paginate(st.blocks, {}));
t('toFountain', () => L.toFountain(st));
t('toFDX', () => L.toFDX(st));
t('printHTML (PDF src)', () => L.printHTML(st, {}));
t('toDOCX', () => L.toDOCX(st, {}));
t('findMatches', () => L.findMatches(st.blocks, 'ceas', {}));
const scenes = L.scenesOf(st.blocks);
st.shots = scenes.map((sc, i) => ({ id: 's' + i, sceneId: sc.id, size: 'WS',
  description: 'MASTER Andrei Maria ceasul' }));
st.tags = scenes.map((sc, i) => ({ id: 't' + i, sceneId: sc.id,
  category: 'Props', label: 'ceas de buzunar' }));
t('coverage', () => L.analyzeCoverage(st, {}));
t('script doctor', () => L.analyzeScript(st, {}));
t('continuity', () => L.trackContinuity(st, []));
console.log('rss MB', (process.memoryUsage().rss / 1048576).toFixed(0));
