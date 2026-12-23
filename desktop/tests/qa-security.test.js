'use strict';
/* QA security/a11y tranche: static assertions over the desktop shell
   (main.js / preload.js / index.html / styles.css). Renderer-side items
   are reported, not asserted here — renderer.js is another owner's file. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'app', 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'app', 'preload.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app', 'styles.css'), 'utf8');

test('CSP: tight directives, ws: only for LAN collab join', () => {
  const m = indexHtml.match(/Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'CSP meta present');
  const dirs = {};
  for (const part of m[1].split(';')) {
    const [name, ...vals] = part.trim().split(/\s+/);
    if (name) dirs[name] = vals;
  }
  assert.deepEqual(dirs['default-src'], ["'self'"]);
  assert.deepEqual(dirs['script-src'], ["'self'"]); // no unsafe-inline/eval
  assert.deepEqual(dirs['connect-src'], ['ws:']); // no wss:/https:/self fetch
  assert.deepEqual(dirs['object-src'], ["'none'"]);
  assert.deepEqual(dirs['base-uri'], ["'none'"]);
  assert.deepEqual(dirs['frame-src'], ["'none'"]);
  assert.deepEqual(dirs['worker-src'], ["'none'"]);
  assert.deepEqual(dirs['media-src'], ["'none'"]);
  assert.deepEqual(dirs['form-action'], ["'self'"]);
  assert.ok(!m[1].includes('unsafe-eval'));
  // style-src keeps 'unsafe-inline' only (inline style attributes in shell)
  assert.deepEqual(dirs['style-src'], ["'self'", "'unsafe-inline'"]);
});

test('webPreferences hardening on main + PDF windows', () => {
  for (const flag of ['contextIsolation: true', 'nodeIntegration: false',
    'sandbox: true', 'webSecurity: true', 'allowRunningInsecureContent: false'])
    assert.ok(main.split(flag).length - 1 >= 2, flag + ' on both windows');
  assert.ok(main.includes('experimentalFeatures: false'));
  assert.ok(main.includes('navigateOnDragDrop: false'));
  assert.ok(main.includes('javascript: false'), 'PDF window runs no JS');
});

test('navigation, popup, webview and permission denial', () => {
  assert.ok(main.includes("on('will-navigate'"));
  assert.ok(main.includes("on('will-redirect'"));
  assert.ok(main.includes("on('will-attach-webview'"));
  assert.ok(main.includes("setWindowOpenHandler(() => ({ action: 'deny' }))"));
  assert.ok(main.includes('setPermissionRequestHandler'));
  assert.ok(main.includes('setPermissionCheckHandler'));
  // only sanitized clipboard write, only from the main window
  assert.ok(main.includes("permission === 'clipboard-sanitized-write'"));
  assert.ok(main.includes('wc === win.webContents'));
});

test('IPC inventory: preload channels == main channels, all sender-checked', () => {
  const mainChannels = [...main.matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)].map(x => x[1]);
  const preloadChannels = [...preload.matchAll(/ipcRenderer\.(?:invoke|send)\('([^']+)'/g)].map(x => x[1]);
  assert.deepEqual([...new Set(preloadChannels)].sort(), [...new Set(mainChannels)].sort());
  assert.equal(mainChannels.length, 24, 'channel count changed — update the audit table');
  // each handler segment (up to the next ipcMain registration) asserts sender
  const starts = [...main.matchAll(/ipcMain\.(?:handle|on)\('([^']+)'/g)];
  starts.forEach((hit, i) => {
    const seg = main.slice(hit.index, i + 1 < starts.length ? starts[i + 1].index : undefined);
    assert.ok(seg.includes('assertSender(e)'), hit[1] + ' must assertSender(e)');
  });
  assert.ok(main.includes('e.sender !== win.webContents'));
  assert.ok(!preload.includes('ipcRenderer,') || preload.includes('contextBridge'),
    'preload never exposes ipcRenderer itself');
  assert.ok(!/exposeInMainWorld\('api',\s*\{[^}]*ipcRenderer\s*[,}]/.test(preload));
});

test('IPC argument caps: text/base64/html/collab/name/word/url', () => {
  assert.ok(main.includes('const MAX_TEXT_BYTES = 64 * 1024 * 1024'));
  assert.ok(main.includes('const MAX_BASE64_CHARS'));
  assert.ok(main.includes('const MAX_COLLAB_SEND_BYTES = 5 * 1024 * 1024'));
  // checkText guards save/write/sync/pdf paths
  assert.ok((main.match(/checkText\(/g) || []).length >= 6);
  assert.ok((main.match(/checkBase64\(/g) || []).length >= 3);
  assert.ok(main.includes('checkFilters(filters)'));
  assert.ok(main.includes('checkDefaultName'));
  assert.ok(main.includes('MAX_URL_CHARS'));
  assert.ok(main.includes('stripControls'), 'doc title / header / collab name sanitized');
  assert.ok(main.includes('w.length > 64'), 'dictionary word length cap');
  assert.ok(main.includes('MAX_READ_BYTES'), 'open-file size cap');
  assert.ok(main.includes('tooLarge: true'), 'sync stat refuses to hash oversized file');
  assert.ok(main.includes('refusing to overwrite'), 'sync write never clobbers oversized file');
});

test('collab: 128-bit token, peer/rate/queue caps intact', () => {
  assert.ok(main.includes('crypto.randomBytes(16)'));
  assert.ok(!main.includes('randomBytes(9)'));
  assert.ok(main.includes('COLLAB_MAX_CLIENTS = 8'));
  assert.ok(main.includes('COLLAB_RATE_MAX_MSGS'));
  assert.ok(main.includes('COLLAB_QUEUE_MAX_BYTES'));
  assert.ok(main.includes('timingSafeEqual'));
});

test('prototype pollution: userData JSON parse drops polluting keys', () => {
  for (const k of ["'__proto__'", "'constructor'", "'prototype'"])
    assert.ok(main.includes(k), k + ' dropped in readJSON reviver');
});

test('update flow stays HTTPS + sha256 verified + capped', () => {
  assert.ok(main.includes("parsed.protocol !== 'https:'"));
  assert.ok(main.includes('UPDATE_MAX_BYTES = 300 * 1024 * 1024'));
  assert.ok(main.includes('sha256-mismatch'));
});

/* ---- contrast ------------------------------------------------------- */
function themeVars(selectorRe) {
  const m = styles.match(selectorRe);
  assert.ok(m, 'theme block ' + selectorRe);
  const vars = {};
  for (const [, k, v] of m[1].matchAll(/(--[\w-]+):(#[0-9a-fA-F]{3,6})\b/g)) vars[k] = v;
  return vars;
}
function luminance(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(x => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('contrast: text vars >= 4.5:1 on every surface, all themes', () => {
  const base = themeVars(/^body\{([^}]*)\}/m);
  const themes = {
    dark: base,
    light: { ...base, ...themeVars(/body\[data-theme=light\]\{([^}]*)\}/) },
    sepia: { ...base, ...themeVars(/body\[data-theme=sepia\]\{([^}]*)\}/) },
  };
  /* v2.0.0: the screenplay page is warm white in every theme, so
     --pageText is checked against --page (its only surface) and the
     chrome text vars against the chrome surfaces. */
  const fgs = ['--text', '--muted', '--accentText', '--danger', '--ok', '--info'];
  const bgs = ['--bg', '--panel', '--panel2'];
  for (const [name, vars] of Object.entries(themes)) {
    for (const fg of fgs) for (const bg of bgs) {
      assert.ok(vars[fg] && vars[bg], `${name} defines ${fg}/${bg}`);
      const r = ratio(vars[fg], vars[bg]);
      assert.ok(r >= 4.5, `${name}: ${fg} ${vars[fg]} on ${bg} ${vars[bg]} = ${r.toFixed(2)} < 4.5`);
    }
    assert.ok(vars['--pageText'] && vars['--page'], name + ' defines page pair');
    const pr = ratio(vars['--pageText'], vars['--page']);
    assert.ok(pr >= 4.5, `${name}: --pageText on --page = ${pr.toFixed(2)} < 4.5`);
    // primary-button label (dark text on the accent fill)
    assert.ok(ratio('#171310', vars['--accent']) >= 4.5, name + ': button label on accent');
  }
});

test('a11y shell: reduced motion, focus-visible, skip link, icon labels', () => {
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes(':focus-visible{outline:2px solid var(--accentText)'));
  assert.ok(styles.includes('.skipLink:focus'));
  assert.ok(indexHtml.includes('class="skipLink" href="#pageWrap"'));
  assert.ok(indexHtml.includes('id="pageWrap" tabindex="-1"'));
  assert.ok(indexHtml.includes('<html lang="en">')); // renderer updates lang on switch
  // every static button with no visible text carries an aria-label
  for (const [, attrs, inner] of indexHtml.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)) {
    const text = inner.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').trim();
    if (!text) assert.ok(/aria-label=/.test(attrs), 'icon-only button needs aria-label: ' + attrs.trim());
  }
});

test('200% zoom / narrow reflow breakpoints present', () => {
  assert.ok(styles.includes('@media (max-width:900px)'));
  assert.ok(styles.includes('@media (max-width:760px)'));
  assert.ok(styles.includes('@media (max-width:560px)'));
  assert.ok(styles.includes('minmax(min('), 'grids cannot overflow narrow center');
  assert.ok(!/minmax\(\d+px,1fr\)/.test(styles), 'no fixed-min grid tracks left');
});
