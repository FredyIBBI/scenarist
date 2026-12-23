'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const app = path.join(__dirname, '..', 'app');
const assets = path.join(app, 'assets');
const read = p => fs.readFileSync(p);

/* Minimal PNG decoder (8-bit RGBA, no interlace) for pixel assertions. */
function decodePng(buf) {
  assert.deepEqual([...buf.slice(0, 4)], [137, 80, 78, 71], 'png magic');
  let off = 8, width = 0, height = 0, colorType = -1;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.slice(off + 4, off + 8).toString();
    const data = buf.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      assert.equal(data[8], 8, 'bit depth 8');
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  assert.equal(colorType, 6, 'RGBA');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? out[y * stride + x - 4] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? out[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (filter === 1) v = (v + left) & 255;
      else if (filter === 2) v = (v + up) & 255;
      else if (filter === 3) v = (v + ((left + up) >> 1)) & 255;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up),
          pc = Math.abs(p - upLeft);
        v = (v + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 255;
      }
      out[y * stride + x] = v;
    }
  }
  return { width, height,
    pixel: (x, y) => [...out.slice((y * width + x) * 4, (y * width + x) * 4 + 4)] };
}

test('logo: vector flat film-strip S primary, legacy raster kept', () => {
  // v2.2.0 Fredy chose vector option 1 (flat S film-strip). Hand-authored
  // SVG masters are primary; old raster preserved as legacy.
  for (const f of ['logo.svg', 'logo-transparent.svg', 'logo-mono.svg']) {
    const svg = read(path.join(assets, f)).toString();
    assert.ok(svg.includes('<svg') && svg.includes('viewBox="0 0 1024 1024"'), f + ' valid svg');
    assert.ok(svg.includes('<mask') && svg.includes('stroke-width="158"'), f + ' ribbon+perforations');
  }
  assert.ok(read(path.join(assets, 'logo.svg')).toString().includes('#E86A10'), 'burnt orange');
  assert.ok(read(path.join(assets, 'logo.svg')).toString().includes('#1B1B1E'), 'charcoal square');
  assert.ok(fs.existsSync(path.join(assets, 'logo-legacy-raster.png')), 'legacy raster kept');
  const tool = read(path.join(__dirname, '..', 'tools', 'make-logo.py')).toString();
  assert.ok(tool.includes('hand-authored') || tool.includes('Hand-authored'), 'generator documents vector');
  const logo = decodePng(read(path.join(assets, 'logo.png')));
  assert.equal(logo.width, 512); assert.equal(logo.height, 512);
  assert.equal(logo.pixel(0, 0)[3], 0, 'corner transparent');
  const [r, g, b, a] = logo.pixel(200, 150);
  assert.ok(a === 255 && r > 200 && g > 70 && g < 170 && b < 80,
    'orange S pixel: ' + [r, g, b, a]);
  const [br, bg, bb] = logo.pixel(256, 20);
  assert.ok(br < 40 && bg < 40 && bb < 40, 'charcoal square');
  const mono = decodePng(read(path.join(assets, 'logo-mono.png')));
  const [mr, mg, mb, ma] = mono.pixel(200, 150);
  assert.ok(mr < 40 && mg < 40 && mb < 45); assert.equal(ma, 255);
  assert.equal(mono.pixel(0, 0)[3], 0, 'mono corner transparent');
});

test('logo: icon set present and valid (png/ico/icns/pwa)', () => {
  for (const sz of [16, 32, 48, 64, 128, 192, 256, 512, 1024]) {
    const png = read(path.join(assets, `icon-${sz}.png`));
    assert.deepEqual([...png.slice(0, 4)], [137, 80, 78, 71], 'png ' + sz);
    assert.equal(png.readUInt32BE(16), sz, 'width ' + sz);
    assert.equal(png.readUInt32BE(20), sz, 'height ' + sz);
    assert.ok(png.length > 300, 'non-blank ' + sz);
  }
  // Same source image at every size: logo.png == icon-512, PWA copies match.
  assert.ok(read(path.join(assets, 'logo.png'))
    .equals(read(path.join(assets, 'icon-512.png'))), 'logo = 512 resize');
  assert.ok(read(path.join(__dirname, '..', 'mobile', 'icons', 'icon-512.png'))
    .equals(read(path.join(assets, 'icon-512.png'))), 'pwa 512 = desktop 512');
  assert.ok(read(path.join(__dirname, '..', 'mobile', 'icons', 'icon-192.png'))
    .equals(read(path.join(assets, 'icon-192.png'))), 'pwa 192 = desktop 192');
  for (const icoPath of [path.join(__dirname, '..', 'scenarist.ico'),
      path.join(assets, 'favicon.ico')]) {
    const ico = read(icoPath);
    assert.deepEqual([...ico.slice(0, 4)], [0, 0, 1, 0], 'ico magic');
    assert.ok(ico.readUInt16LE(4) >= 7, 'ico entries');
  }
  const icns = read(path.join(assets, 'icon.icns'));
  assert.equal(icns.slice(0, 4).toString(), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const manifest = JSON.parse(read(
    path.join(__dirname, '..', 'mobile', 'manifest.webmanifest')).toString());
  assert.ok(manifest.icons.some(i => i.sizes === '512x512'));
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  assert.ok(manifest.icons.every(i => i.type === 'image/png'),
    'pwa icons are raster only');
});

test('logo: wired into shell, start screen, help, favicon', () => {
  const html = read(path.join(app, 'index.html')).toString();
  assert.ok(html.includes('assets/logo.svg'), 'top bar / help logo');
  assert.ok(html.includes('assets/logo.svg') || html.includes('assets/logo.svg'), 'logo in shell');
  assert.ok(html.includes('assets/favicon.ico'), 'favicon');
  const renderer = read(path.join(app, 'renderer.js')).toString();
  assert.ok(renderer.includes('startMark') &&
    renderer.includes('assets/logo.svg'), 'start screen logo');
  const main = read(path.join(app, 'main.js')).toString();
  assert.ok(main.includes("icon: path.join(__dirname, 'icon.png')"), 'window icon');
  const readme = read(path.join(__dirname, '..', 'README-WINDOWS.md')).toString();
  assert.ok(readme.includes('app/assets/logo.svg'), 'readme logo');
});

test('separation: no legacy project references in product tree', () => {
  const roots = ['app', 'mobile', 'src-tauri'];
  const files = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|html|css|json|md|toml|svg|webmanifest)$/.test(e.name))
        files.push(p);
    }
  };
  roots.forEach(r => walk(path.join(__dirname, '..', r)));
  for (const f of ['installer.nsi', 'package-all.sh', 'package-windows.sh',
      'README-WINDOWS.md', 'FEATURE-PARITY.md'])
    files.push(path.join(__dirname, '..', f));
  for (const f of files)
    assert.ok(!new RegExp(['post', 'decembrie'].join(''), 'i').test(read(f).toString()),
      'clean: ' + path.relative(path.join(__dirname, '..'), f));
});

test('board chrome minimalist: picker + Add frame + overflow only', () => {
  const renderer = read(path.join(app, 'renderer.js')).toString();
  const bar = renderer.slice(renderer.indexOf("'<div class=\"boardTools\">'"),
    renderer.indexOf("'<div id=\"boardMenu\""));
  assert.ok(bar.includes('boardPick') && bar.includes('boardAdd') &&
    bar.includes('boardMore'), 'three visible controls');
  for (const hidden of ['boardFromShots', 'boardGrid', 'boardChain',
      'boardClearArrows', 'boardPng', 'boardPrint', 'boardPdf', 'boardName'])
    assert.ok(!bar.includes('id="' + hidden + '"'), hidden + ' in menu, not bar');
  assert.ok(renderer.includes('boardZoomFloat'), 'zoom floats in canvas');
  assert.ok(renderer.includes('scenarist-board-hint-off'), 'hint dismissible');
});
