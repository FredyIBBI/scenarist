'use strict';
/* v2.0.0 UI redesign — hybrid 2+4 (Linear-minimal light +
   director-cinematic dark), chosen by Fredy from mockups. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'app', 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const mobileCss = fs.readFileSync(path.join(root, 'mobile', 'styles.css'), 'utf8');

test('v2 tokens: charcoal dark, soft-gray light, warm-white page, one accent', () => {
  assert.ok(css.includes('--bg:#141416'), 'dark charcoal bg');
  assert.ok(css.includes('--page:#f6f1e7'), 'warm-white page in dark');
  assert.ok(css.includes('body[data-theme=light]{--bg:#f6f6f4;--panel:#ffffff'),
    'light soft-gray + white panels');
  assert.ok(css.includes('--accent:#e86a10'), 'burnt-orange accent');
  assert.ok(css.includes('--accentText:#9a4300'), 'light accent text');
  assert.ok(css.includes('v2.0.0 UI redesign: hybrid 2+4'));
  assert.ok(!css.includes('radial-gradient(1100px 520px'),
    'launcher glow removed');
});

test('v2 typography + quiet chrome: underline tabs, hairlines, tabular', () => {
  assert.ok(css.includes('"Inter","Segoe UI Variable Text"'));
  assert.ok(css.includes('box-shadow:inset 0 -2px 0 var(--accent)'),
    'underline active tab');
  assert.ok(css.includes('.stageSep{display:none}'), 'no stage arrows');
  assert.ok(css.includes('font-variant-numeric:tabular-nums'));
  assert.ok(css.includes('letter-spacing:.08em'), 'precise labels');
  assert.ok(css.includes('#navigator{width:244px;background:var(--panel)'),
    'slim white/charcoal navigator');
});

test('v2 navigator act grouping from section blocks', () => {
  assert.ok(renderer.includes("b.kind === 'section'"), 'sections name acts');
  assert.ok(renderer.includes('class="navAct"'));
  assert.ok(renderer.includes('navActBar'), 'act progress bar');
  assert.ok(css.includes('.navAct{'), 'act header styled');
  assert.ok(css.includes('body.nav-collapsed .navAct'), 'rail hides acts');
});

test('v2 shot thumbnails + storyboard strip in Produce', () => {
  assert.ok(renderer.includes('shotThumbGen'), 'generated title thumb');
  assert.ok(renderer.includes('class="shotStrip"'), 'frame strip');
  assert.ok(renderer.includes('data-strip-shot'), 'strip frames wired');
  assert.ok(renderer.includes("switchView('storyboard')"));
  assert.ok(css.includes('.shotThumb,.shotThumbGen{width:84px;height:47px'));
  assert.ok(css.includes('.stripFrame{flex:0 0 132px'));
  /* attach-image action preserved, just quieter */
  assert.ok(renderer.includes('data-shot-img='));
  assert.ok(renderer.includes('shotImgBtn'));
});

test('v2 no function removed: ids, modes, palette, tutorial intact', () => {
  for (const id of ['topbar', 'modes', 'stageBar', 'navigator', 'inspector',
    'statusbar', 'palette', 'snippetPicker', 'startScreen', 'splash',
    'shotTable', 'storyboard', 'coverage', 'doctor'])
    assert.ok(indexHtml.includes('id="' + id + '"'), id + ' preserved');
  assert.ok(indexHtml.includes('Scenarist v2.4.10'));
  assert.ok(css.includes('#tutCard{border-radius:14px'), 'tutorial restyled');
  assert.ok(mobileCss.includes('v2.0.0 harmonized'), 'mobile harmonized');
});
