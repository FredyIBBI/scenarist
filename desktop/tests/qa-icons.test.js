'use strict';
/* Icons pass: own inline-SVG set coverage + well-formedness, palette mapping,
   static shell icons, i18n-safe label structure, mobile parity. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../app/logic.js');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');
const mobileJs = fs.readFileSync(path.join(root, 'mobile', 'app.js'), 'utf8');
const mobileHtml = fs.readFileSync(path.join(root, 'mobile', 'index.html'), 'utf8');

function extract(src, start, end) {
  const a = src.indexOf(start); const b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'markers: ' + start);
  return src.slice(a, b);
}
const pure = extract(renderer, '/* QA-PURE-BEGIN', '/* QA-PURE-END */');
const H = vm.runInNewContext(pure + `;({ ICONS, icon, SUBNAV_ICONS, ELEMENT_ICONS,
  COMMAND_ICONS, GROUP_ICONS, commandIconName, STAGE_DEFS })`);
const polishCode = extract(renderer, 'const POLISH_STRINGS = {', '\nfunction polishLang()');
const POLISH = vm.runInNewContext('(' +
  polishCode.replace('const POLISH_STRINGS =', '').trim().replace(/;$/, '') + ')');

test('icon map: sizable own set, every svg well-formed-ish and quiet', () => {
  const names = Object.keys(H.ICONS);
  assert.ok(names.length >= 65, 'icon count ' + names.length);
  for (const name of names) {
    const body = H.ICONS[name];
    assert.ok(typeof body === 'string' && body.includes('<'), name);
    assert.ok(!/https?:|url\(|@import|<image|<text|font-family/i.test(body),
      name + ': no external/copied assets');
    // balanced tags (self-closing only)
    for (const m of body.matchAll(/<(\w+)([^>]*)>/g))
      assert.ok(m[2].trim().endsWith('/'), name + ': unclosed <' + m[1] + '>');
    const svg = H.icon(name, 16);
    assert.ok(svg.includes('viewBox="0 0 20 20"'), name + ' grid');
    assert.ok(svg.includes('stroke="currentColor"'), name + ' currentColor');
    assert.ok(svg.includes('stroke-width="1.5"'), name + ' stroke');
    assert.ok(svg.includes('fill="none"'), name + ' fill none');
    assert.ok(svg.includes('aria-hidden="true"'), name + ' aria-hidden');
    assert.ok(svg.includes('focusable="false"'), name + ' focusable');
    assert.ok(svg.includes('width="16" height="16"'), name + ' fixed box');
  }
  assert.ok(H.icon('does-not-exist', 20).includes('width="20"'), 'fallback icon');
  assert.equal(H.icon('write', 16), H.icon('write', 16), 'deterministic');
});

test('no emoji anywhere in the icon maps (desktop + mobile)', () => {
  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
  assert.ok(!emoji.test(JSON.stringify(H.ICONS)), 'desktop icons emoji-free');
  const mIcons = extract(mobileJs, 'const ICONS = {', 'function icon(');
  assert.ok(!emoji.test(mIcons), 'mobile icons emoji-free');
  assert.ok(!emoji.test(indexHtml), 'desktop shell emoji-free');
  assert.ok(!emoji.test(mobileHtml), 'mobile shell emoji-free');
});

test('coverage: modes, sub-views, overflow, settings, elements all have icons', () => {
  for (const m of L.UI_MODES) assert.ok(H.ICONS[m.id], 'mode icon ' + m.id);
  for (const m of L.UI_MODES) for (const sub of m.sub) {
    const name = H.SUBNAV_ICONS[sub.labelKey] || H.SUBNAV_ICONS[sub.view];
    assert.ok(name && H.ICONS[name], 'subnav icon ' + sub.labelKey);
  }
  for (const v of L.UI_VIEWS)
    assert.ok(H.ICONS[H.SUBNAV_ICONS[v]], 'view icon ' + v);
  const overflow = extract(renderer, 'const OVERFLOW_ITEMS = [', '];');
  const ids = [...overflow.matchAll(/\['([A-Za-z]+)'/g)].map(m => m[1]);
  assert.ok(ids.length >= 18, 'overflow items ' + ids.length);
  for (const id of ids) {
    const def = L.COMMAND_DEFS.find(d => d.id === id);
    assert.ok(H.ICONS[H.commandIconName(def || id)], 'overflow icon ' + id);
  }
  for (const name of ['theme', 'language', 'zoom', 'focus', 'typewriter',
      'sceneNumbers', 'revision', 'zen', 'settings'])
    assert.ok(H.ICONS[name], 'settings icon ' + name);
  for (const kind of ['sceneHeading', 'action', 'character', 'parenthetical',
      'dialogue', 'transition', 'shot', 'centered', 'section'])
    assert.ok(H.ICONS[H.ELEMENT_ICONS[kind]], 'element icon ' + kind);
  for (const name of ['palette', 'inspector', 'navigator', 'pdf', 'more',
      'chevronLeft', 'chevronRight', 'close', 'check', 'home', 'arrowRight'])
    assert.ok(H.ICONS[name], 'chrome icon ' + name);
});

test('palette: every COMMAND_DEFS id/group maps to a real icon', () => {
  assert.ok(L.COMMAND_DEFS.length >= 70);
  for (const def of L.COMMAND_DEFS) {
    const name = H.commandIconName(def);
    assert.ok(H.ICONS[name], def.id + ' -> ' + name);
    assert.notEqual(name, 'generic', def.id + ' should not need the fallback');
  }
  for (const g of new Set(L.COMMAND_DEFS.map(d => d.group)))
    assert.ok(H.ICONS[H.GROUP_ICONS[g]], 'group fallback ' + g);
  assert.equal(H.commandIconName({ id: 'view:corkboard', group: 'view' }), 'corkboard');
  assert.equal(H.commandIconName({ id: 'anchor:diff', group: 'view' }), 'compare');
  assert.equal(H.commandIconName({ id: 'element:dialogue', group: 'element' }), 'dialogue');
  assert.equal(H.commandIconName({ id: 'theme:sepia', group: 'settings' }), 'theme');
  assert.equal(H.commandIconName({ id: 'lang:ro', group: 'settings' }), 'language');
  assert.equal(H.commandIconName({ id: 'mystery', group: 'nope' }), 'generic');
});

test('render sites use icon() with text labels kept', () => {
  for (const needle of ["icon(SUBNAV_ICONS[x.labelKey]", 'icon(commandIconName(def',
      'icon(commandIconName(d)', 'icon(ELEMENT_ICONS[k]', "icon('close', 14)",
      "icon(collapsed ? 'chevronRight' : 'chevronLeft'", "icon('sync', 13)",
      "icon('collab', 13)", 'EMPTY_ICONS[key]'])
    assert.ok(renderer.includes(needle), 'render site: ' + needle);
  // B/I/U stay text in the element picker
  assert.ok(renderer.includes('<b>B</b>') && renderer.includes('<i>I</i>') &&
    renderer.includes('<u>U</u>'));
});

test('static shell icons present and i18n cannot wipe them', () => {
  const svgs = indexHtml.match(/<svg class="ic"/g) || [];
  assert.ok(svgs.length >= 16, 'static icons ' + svgs.length);
  for (const m of indexHtml.matchAll(/<svg class="ic"[^>]*>/g)) {
    assert.ok(m[0].includes('aria-hidden="true"'), m[0]);
    assert.ok(m[0].includes('stroke="currentColor"'), m[0]);
    assert.ok(m[0].includes('viewBox="0 0 20 20"'), m[0]);
  }
  // No data-i18n on an element that also contains an svg: labels live in spans,
  // so applyI18nToDom's textContent replacement only touches the span.
  for (const m of indexHtml.matchAll(/<button[^>]*data-i18n="[^"]+"[^>]*>([\s\S]*?)<\/button>/g))
    assert.ok(!m[1].includes('<svg'), 'data-i18n button with svg would lose it: ' + m[0].slice(0, 90));
  for (const key of ['modeWrite', 'modePlan', 'modeProduce', 'modeAnalyze',
      'exportPdf', 'inspector', 'newSceneLabel'])
    assert.ok(indexHtml.includes('<span class="btnLabel" data-i18n="' + key + '">'),
      'label span ' + key);
  // EN -> RO -> EN at logic level: both catalogs carry every shell label
  for (const key of ['modeWrite', 'exportPdf'])
    assert.ok(L.I18N.en[key] && L.I18N.ro[key] && L.I18N.en[key] !== L.I18N.ro[key], key);
  assert.ok(L.I18N.en.inspector && L.I18N.ro.inspector, 'inspector in both');
  assert.ok(POLISH.en.newSceneLabel && POLISH.ro.newSceneLabel);
  assert.ok(renderer.includes("b.querySelector('.btnLabel')"),
    'applyLanguage updates label span only');
});

test('icon CSS: fixed boxes, currentColor themes, reduced motion safe', () => {
  assert.ok(styles.includes('.ic{flex:none'));
  assert.ok(!/\.ic\{[^}]*animation/.test(styles), 'icons do not animate');
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes('#elementPicker{flex-wrap:wrap'),
    'picker wraps instead of overflowing with icons+labels');
});

test('mobile: same icon style for main actions, labels survive re-render', () => {
  const svgs = mobileHtml.match(/<svg class="ic"/g) || [];
  assert.ok(svgs.length >= 10, 'mobile static icons ' + svgs.length);
  for (const id of ['btnScenes', 'btnTheme', 'btnMenu', 'btnCloseDrawer'])
    assert.ok(new RegExp('id="' + id + '"[^>]*>\\s*<svg').test(mobileHtml), id + ' icon');
  for (const id of ['btnNew', 'btnOpen', 'btnExportFountain', 'btnExportPdf',
      'btnSample', 'btnAdd'])
    assert.ok(mobileHtml.includes('id="' + id + '"') &&
      mobileHtml.includes('<span class="btnLabel"></span>'), id + ' label span');
  assert.ok(mobileJs.includes('function setBtnLabel'), 'label-span updates');
  assert.ok(!/\$\('btn(New|Open|Add)'\)\.textContent/.test(mobileJs),
    'render must not wipe mobile icons');
  assert.ok(mobileJs.includes("toolBtn('up'") && mobileJs.includes("toolBtn('close'"));
});
