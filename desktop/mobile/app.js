'use strict';
/* Scenarist Mobile — phone-first screenwriting companion.
   Vanilla JS, no dependencies. State autosaves to localStorage;
   scripts move in/out as Fountain; PDF goes through the print stylesheet. */

const KINDS = ['sceneHeading', 'action', 'character', 'parenthetical',
  'dialogue', 'transition', 'shot', 'centered', 'section'];
/* What Enter creates next — mirrors the desktop app (app/logic.js ON_ENTER). */
const ON_ENTER = { sceneHeading: 'action', action: 'action', character: 'dialogue',
  parenthetical: 'dialogue', dialogue: 'action', transition: 'sceneHeading',
  shot: 'action', centered: 'action', section: 'sceneHeading' };
const CAPS_KINDS = ['sceneHeading', 'character', 'transition', 'shot'];
/* Characters per printed line, for the page estimate (desktop WIDTH table). */
const WIDTH = { sceneHeading: 60, action: 60, character: 40, parenthetical: 30,
  dialogue: 35, transition: 60, shot: 60, centered: 60, section: 60 };
const STORAGE_KEY = 'scenarist-mobile-v1';

const I18N = {
  en: {
    title: 'Title', author: 'Author', scenes: 'Scenes',
    newScript: 'New script', open: 'Open .fountain…',
    exportFountain: 'Export .fountain', exportPdf: 'Export PDF (print)',
    loadSample: 'Load sample script', addBlock: '+ Add block',
    scenesWord: 'scenes', pagesWord: 'pages (est.)', wordsWord: 'words',
    saved: 'Autosaved on this device', noScenes: 'No scenes yet — add a scene heading.',
    confirmNew: 'Start a new script? The current one will be replaced (export it first if you need it).',
    confirmSample: 'Replace the current script with the sample?',
    hint: 'Enter adds the next element (slugline → action, character → dialogue). ' +
      'Tap a block to change its type or move it. Everything autosaves offline.',
    untitled: 'Untitled', writtenBy: 'written by',
    kinds: { sceneHeading: 'Scene heading', action: 'Action', character: 'Character',
      parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition',
      shot: 'Shot', centered: 'Centered', section: 'Section' },
    placeholders: { sceneHeading: 'INT. PLACE - DAY', action: 'Describe what happens…',
      character: 'CHARACTER', parenthetical: '(beat)', dialogue: 'Dialogue…',
      transition: 'CUT TO:', shot: 'CLOSE UP - …', centered: 'Centered text',
      section: 'ACT ONE' },
    moveUp: 'Move up', moveDown: 'Move down', deleteBlock: 'Delete block',
    kindLabel: 'Element type', openError: 'Could not read that file.',
  },
  ro: {
    title: 'Titlu', author: 'Autor', scenes: 'Scene',
    newScript: 'Scenariu nou', open: 'Deschide .fountain…',
    exportFountain: 'Exportă .fountain', exportPdf: 'Exportă PDF (tipărire)',
    loadSample: 'Încarcă scenariul exemplu', addBlock: '+ Adaugă bloc',
    scenesWord: 'scene', pagesWord: 'pagini (est.)', wordsWord: 'cuvinte',
    saved: 'Salvat automat pe acest dispozitiv',
    noScenes: 'Nicio scenă încă — adaugă un titlu de scenă.',
    confirmNew: 'Începi un scenariu nou? Cel curent va fi înlocuit (exportă-l întâi dacă ai nevoie de el).',
    confirmSample: 'Înlocuiești scenariul curent cu exemplul?',
    hint: 'Enter adaugă elementul următor (titlu de scenă → acțiune, personaj → dialog). ' +
      'Atinge un bloc ca să-i schimbi tipul sau să-l muți. Totul se salvează automat, offline.',
    untitled: 'Fără titlu', writtenBy: 'scris de',
    kinds: { sceneHeading: 'Titlu de scenă', action: 'Acțiune', character: 'Personaj',
      parenthetical: 'Paranteză', dialogue: 'Dialog', transition: 'Tranziție',
      shot: 'Cadru', centered: 'Centrat', section: 'Secțiune' },
    placeholders: { sceneHeading: 'INT. LOC - ZI', action: 'Descrie ce se întâmplă…',
      character: 'PERSONAJ', parenthetical: '(pauză)', dialogue: 'Dialog…',
      transition: 'CUT TO:', shot: 'PLAN DETALIU - …', centered: 'Text centrat',
      section: 'ACTUL ÎNTÂI' },
    moveUp: 'Mută sus', moveDown: 'Mută jos', deleteBlock: 'Șterge blocul',
    kindLabel: 'Tipul elementului', openError: 'Fișierul nu a putut fi citit.',
  },
};

/* Own inline-SVG icons, same 20px grid / 1.5 stroke / currentColor as desktop. */
const ICONS = {
  navigator:'<rect x="3.5" y="3.5" width="13" height="13" rx="1.5"/><path d="M7.5 3.5v13"/>',
  theme:'<circle cx="10" cy="10" r="6.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none"/>',
  more:'<circle cx="10" cy="4.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>',
  close:'<path d="M5 5l10 10M15 5L5 15"/>',
  new:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M10 9v5M7.5 11.5h5"/>',
  open:'<path d="M2.5 6a1 1 0 0 1 1-1h4l2 2.5h7a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/>',
  export:'<path d="M10 13V3.5M6.8 6.5L10 3.3l3.2 3.2"/><path d="M4 12v4.5h12V12"/>',
  pdf:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M10 9v5M8 12l2 2 2-2"/>',
  templates:'<rect x="3" y="3" width="14" height="14" rx="1.5"/><path d="M3 8h14M8 8v9"/>',
  plus:'<path d="M10 4v12M4 10h12"/>',
  check:'<path d="M4 10.5l4 4L16 6"/>',
  slugline:'<path d="M3.5 6.5h13M3.5 6.5v8a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-8"/><path d="M6 3.8l1.8 2.7M10.5 3.8l1.8 2.7M15 3.8l1.5 2.7"/>',
  produce:'<path d="M3 7.5h14V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3.4 4.2l13.2-1.6.5 3.4L4 7.5z"/><path d="M7 3.8l2 3.4M11.5 3.2l2 3.4"/>',
  up:'<path d="M10 16V4M5.5 8.5L10 4l4.5 4.5"/>',
  down:'<path d="M10 4v12M5.5 11.5L10 16l4.5-4.5"/>',
  generic:'<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none"/>',
};
function icon(name, size) {
  const s = size || 18;
  return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 20 20" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true" focusable="false">' + (ICONS[name] || ICONS.generic) + '</svg>';
}
function setBtnLabel(id, text) {
  const el = $(id); if (!el) return;
  const lbl = el.querySelector('.btnLabel');
  if (lbl) lbl.textContent = text; else el.textContent = text;
}

let uidCounter = 0;
const uid = () => 'b' + Date.now().toString(36) + (uidCounter++).toString(36);
const block = (kind, text) => ({ id: uid(), kind, text: text || '' });
const $ = (id) => document.getElementById(id);
const t = () => I18N[state.lang] || I18N.en;

function sampleScript() {
  return {
    title: 'The Last Tram', author: '',
    blocks: [
      block('section', 'ACT ONE'),
      block('sceneHeading', 'INT. TRAM DEPOT - NIGHT'),
      block('action', 'Rain hammers the corrugated roof. MARA (30s), coat soaked, ' +
        'watches the last tram roll in, its windows fogged gold.'),
      block('character', 'MARA'),
      block('parenthetical', '(to herself)'),
      block('dialogue', 'One more stop. That is all I am asking.'),
      block('action', 'The DRIVER leans out, unimpressed.'),
      block('character', 'DRIVER'),
      block('dialogue', 'Depot is the end of the line, miss. Always has been.'),
      block('shot', 'CLOSE UP - THE ROUTE MAP'),
      block('action', 'Her finger traces the line past the depot, to a stop ' +
        'that is not printed on any map.'),
      block('transition', 'CUT TO:'),
      block('sceneHeading', 'EXT. EMPTY PLATFORM - CONTINUOUS'),
      block('action', 'Mara steps off into the rain. Somewhere beyond the ' +
        'floodlights, another tram bell rings.'),
      block('centered', 'THE END'),
    ],
  };
}

let state = load() || Object.assign(sampleScript(), { lang: 'en', theme: 'dark' });
if (!I18N[state.lang]) state.lang = 'en';
if (!Array.isArray(state.blocks) || !state.blocks.length) state.blocks = [block('sceneHeading')];

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || typeof s !== 'object') return null;
    s.title = String(s.title || ''); s.author = String(s.author || '');
    s.blocks = (Array.isArray(s.blocks) ? s.blocks : [])
      .filter((b) => b && KINDS.includes(b.kind))
      .map((b) => ({ id: String(b.id || uid()), kind: b.kind, text: String(b.text || '') }));
    return s;
  } catch (e) { return null; }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      $('savedNote').innerHTML = icon('check', 14) + '<span></span>';
      $('savedNote').querySelector('span').textContent = t().saved + ' · ' +
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (e) { /* storage full/blocked: keep editing in memory */ }
  }, 250);
}

/* ---------- Rendering ---------- */

function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

function render() {
  document.documentElement.lang = state.lang;
  document.documentElement.dataset.theme = state.theme === 'light' ? 'light' : 'dark';
  $('btnLang').textContent = state.lang === 'en' ? 'RO' : 'EN';
  $('lblTitle').textContent = t().title;
  $('lblAuthor').textContent = t().author;
  $('drawerTitle').textContent = t().scenes;
  setBtnLabel('btnNew', t().newScript);
  setBtnLabel('btnOpen', t().open);
  setBtnLabel('btnExportFountain', t().exportFountain);
  setBtnLabel('btnExportPdf', t().exportPdf);
  setBtnLabel('btnSample', t().loadSample);
  setBtnLabel('btnAdd', t().addBlock);
  $('hint').textContent = t().hint;
  if ($('scriptTitle').value !== state.title) $('scriptTitle').value = state.title;
  if ($('scriptAuthor').value !== state.author) $('scriptAuthor').value = state.author;

  const wrap = $('blocks');
  wrap.textContent = '';
  state.blocks.forEach((b, i) => wrap.appendChild(blockEl(b, i)));
  renderScenes();
  renderStats();
}

function blockEl(b, i) {
  const el = document.createElement('div');
  el.className = 'block k-' + b.kind;
  el.dataset.id = b.id;

  const tools = document.createElement('div');
  tools.className = 'block-tools';
  const picker = document.createElement('select');
  picker.className = 'kind-picker';
  picker.setAttribute('aria-label', t().kindLabel);
  KINDS.forEach((k) => {
    const opt = document.createElement('option');
    opt.value = k; opt.textContent = t().kinds[k]; opt.selected = k === b.kind;
    picker.appendChild(opt);
  });
  picker.addEventListener('change', () => {
    b.kind = picker.value; save(); render(); focusBlock(b.id, false);
  });
  tools.appendChild(picker);
  tools.appendChild(toolBtn('up', t().moveUp, () => move(i, -1)));
  tools.appendChild(toolBtn('down', t().moveDown, () => move(i, 1)));
  tools.appendChild(toolBtn('close', t().deleteBlock, () => removeBlock(i)));
  el.appendChild(tools);

  const ta = document.createElement('textarea');
  ta.value = b.text;
  ta.rows = 1;
  ta.placeholder = t().placeholders[b.kind];
  ta.setAttribute('aria-label', t().kinds[b.kind]);
  ta.autocapitalize = CAPS_KINDS.includes(b.kind) ? 'characters' : 'sentences';
  ta.addEventListener('input', () => {
    b.text = ta.value; autoGrow(ta); save(); renderStats(); renderScenes();
  });
  ta.addEventListener('keydown', (ev) => onBlockKey(ev, b, i));
  el.appendChild(ta);
  requestAnimationFrame(() => autoGrow(ta));
  return el;
}

function toolBtn(iconName, aria, fn) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool-btn'; btn.innerHTML = icon(iconName, 16);
  btn.setAttribute('aria-label', aria); btn.title = aria;
  btn.addEventListener('click', fn);
  return btn;
}

function onBlockKey(ev, b, i) {
  if (ev.key === 'Enter' && !ev.shiftKey) {
    ev.preventDefault();
    const next = block(ON_ENTER[b.kind] || 'action');
    state.blocks.splice(i + 1, 0, next);
    save(); render(); focusBlock(next.id, true);
  } else if (ev.key === 'Backspace' && !b.text && state.blocks.length > 1) {
    ev.preventDefault();
    const prev = state.blocks[i - 1] || state.blocks[i + 1];
    state.blocks.splice(i, 1);
    save(); render(); if (prev) focusBlock(prev.id, true);
  }
}

function focusBlock(id, scroll) {
  const el = document.querySelector('.block[data-id="' + id + '"] textarea');
  if (!el) return;
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  if (scroll) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function move(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= state.blocks.length) return;
  const tmp = state.blocks[i];
  state.blocks[i] = state.blocks[j]; state.blocks[j] = tmp;
  save(); render(); focusBlock(tmp.id, true);
}

function removeBlock(i) {
  const removed = state.blocks[i];
  state.blocks.splice(i, 1);
  if (!state.blocks.length) state.blocks.push(block('action'));
  save(); render();
  const near = state.blocks[Math.min(i, state.blocks.length - 1)];
  if (near && near.id !== removed.id) focusBlock(near.id, false);
}

function renderScenes() {
  const list = $('sceneList');
  list.textContent = '';
  const scenes = state.blocks.filter((b) => b.kind === 'sceneHeading');
  if (!scenes.length) {
    const p = document.createElement('p');
    p.className = 'scene-empty'; p.innerHTML = icon('slugline', 16) + '<span></span>';
    p.querySelector('span').textContent = t().noScenes;
    list.appendChild(p); return;
  }
  scenes.forEach((b, n) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'scene-item';
    btn.innerHTML = icon('slugline', 15);
    const num = document.createElement('span');
    num.className = 'n'; num.textContent = String(n + 1);
    btn.appendChild(num);
    btn.appendChild(document.createTextNode(
      (b.text.trim() || t().placeholders.sceneHeading).toUpperCase()));
    btn.addEventListener('click', () => {
      closeDrawer();
      const el = document.querySelector('.block[data-id="' + b.id + '"]');
      if (el) {
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
        el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      }
    });
    list.appendChild(btn);
  });
}

function renderStats() {
  const scenes = state.blocks.filter((b) => b.kind === 'sceneHeading' && b.text.trim()).length;
  const words = state.blocks.reduce((sum, b) =>
    sum + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0), 0);
  /* ~55 printed lines per screenplay page; blank line between most blocks. */
  let lines = 0;
  state.blocks.forEach((b, i) => {
    if (!b.text.trim()) return;
    lines += Math.max(1, Math.ceil(b.text.trim().length / (WIDTH[b.kind] || 60)));
    const next = state.blocks[i + 1];
    const tight = (b.kind === 'character' && next &&
        (next.kind === 'dialogue' || next.kind === 'parenthetical')) ||
      (b.kind === 'parenthetical' && next && next.kind === 'dialogue');
    if (!tight) lines += 1;
  });
  const pages = Math.max(0.1, lines / 55);
  $('stats').textContent = scenes + ' ' + t().scenesWord + ' · ' +
    pages.toFixed(1) + ' ' + t().pagesWord + ' · ' + words + ' ' + t().wordsWord;
}

/* ---------- Fountain in / out (subset matching the desktop app) ---------- */

function toFountain() {
  const out = [];
  if (state.title.trim()) out.push('Title: ' + state.title.trim());
  if (state.author.trim()) out.push('Author: ' + state.author.trim());
  if (out.length) out.push('');
  state.blocks.forEach((b, i) => {
    const text = b.text.trim();
    if (!text) return;
    if (b.kind === 'section') out.push('# ' + text.replace(/^#+\s*/, ''));
    else if (b.kind === 'centered') out.push('> ' + text + ' <');
    else if (b.kind === 'transition') out.push('> ' + text.toUpperCase());
    else if (CAPS_KINDS.includes(b.kind)) out.push(text.toUpperCase());
    else if (b.kind === 'parenthetical') {
      out.push(text.startsWith('(') ? text : '(' + text + (text.endsWith(')') ? '' : ')'));
    } else out.push(text);
    const next = state.blocks[i + 1];
    const tight = (b.kind === 'character' && next &&
        (next.kind === 'dialogue' || next.kind === 'parenthetical')) ||
      (b.kind === 'parenthetical' && next && next.kind === 'dialogue');
    if (!tight) out.push('');
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const SLUGLINE_RE = /^(INT|EXT|EST|INT\.\/EXT|I\/E)[.\s]/i;
const SHOT_RE = /^(CLOSE UP|EXTREME CLOSE UP|WIDE SHOT|MEDIUM SHOT|POV|ANGLE ON|TRACKING SHOT|INSERT|OTS|ECU)\b/i;
const isCaps = (s) => s === s.toUpperCase() && /[A-ZĂÂÎȘȚÀ-Þ]/.test(s);

function parseFountain(text) {
  const doc = { title: '', author: '', blocks: [] };
  const lines = String(text || '').replace(/\r\n?/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '').split('\n');
  let i = 0;
  while (i < lines.length &&
      /^(Title|Author|Draft date|Contact|Copyright|Source|Notes|Revision):/i.test(lines[i])) {
    const m = lines[i].match(/^(Title|Author):\s*(.*)$/i);
    if (m) doc[m[1].toLowerCase()] = m[2].trim();
    i++;
  }
  let expectDialogue = false;
  while (i < lines.length) {
    const raw = lines[i].trim().replace(/\[\[[\s\S]*?\]\]/g, '').trim();
    i++;
    if (!raw) { expectDialogue = false; continue; }
    if (/^#{1,6}(\s|$)/.test(raw)) {
      doc.blocks.push(block('section', raw.replace(/^#+\s*/, '')));
      expectDialogue = false; continue;
    }
    if (/^=/.test(raw)) continue; /* synopsis: not a printable block */
    if (/^>.*<$/.test(raw)) {
      doc.blocks.push(block('centered', raw.replace(/^>\s*/, '').replace(/\s*<$/, '')));
      expectDialogue = false; continue;
    }
    if (/^>/.test(raw)) {
      doc.blocks.push(block('transition', raw.replace(/^>\s*/, '')));
      expectDialogue = false; continue;
    }
    if (/^\./.test(raw) && !/^\.\./.test(raw)) {
      doc.blocks.push(block('sceneHeading', raw.slice(1).trim()));
      expectDialogue = false; continue;
    }
    if (/^@/.test(raw)) {
      doc.blocks.push(block('character', raw.slice(1).trim().replace(/\s*\^$/, '')));
      expectDialogue = true; continue;
    }
    if (/^!/.test(raw)) {
      doc.blocks.push(block('action', raw.slice(1).trim()));
      expectDialogue = false; continue;
    }
    if (SLUGLINE_RE.test(raw)) {
      doc.blocks.push(block('sceneHeading', raw.replace(/\s+#[\w-]+#\s*$/, '')));
      expectDialogue = false; continue;
    }
    if (/^(FADE IN:|FADE OUT\.?|.*\bTO:)$/.test(raw) && isCaps(raw) && !expectDialogue) {
      doc.blocks.push(block('transition', raw)); continue;
    }
    if (expectDialogue && /^\(.*\)$/.test(raw)) {
      doc.blocks.push(block('parenthetical', raw)); continue;
    }
    if (expectDialogue) {
      let txt = raw;
      while (i < lines.length && lines[i].trim() && !/^\(.*\)$/.test(lines[i].trim())) {
        txt += ' ' + lines[i].trim(); i++;
      }
      doc.blocks.push(block('dialogue', txt)); continue;
    }
    if (SHOT_RE.test(raw) && isCaps(raw)) { doc.blocks.push(block('shot', raw)); continue; }
    const next = (lines[i] || '').trim();
    if (isCaps(raw) && raw.length <= 40 && next && !SLUGLINE_RE.test(next) &&
        !/[.!?]$/.test(raw.replace(/\s*\([^)]*\)\s*$/, ''))) {
      doc.blocks.push(block('character', raw.replace(/\s*\^$/, '')));
      expectDialogue = true; continue;
    }
    let txt = raw;
    while (i < lines.length && lines[i].trim() && !SLUGLINE_RE.test(lines[i].trim())) {
      txt += ' ' + lines[i].trim(); i++;
    }
    doc.blocks.push(block('action', txt));
  }
  if (!doc.blocks.length) doc.blocks.push(block('sceneHeading'));
  return doc;
}

/* ---------- Export ---------- */

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function fileStem() {
  return (state.title.trim() || t().untitled).replace(/[\\/:*?"<>|]+/g, '').trim() || 'script';
}

function exportPdf() {
  const doc = $('printDoc');
  doc.textContent = '';
  const titlePage = document.createElement('div');
  titlePage.className = 'title-page';
  const title = document.createElement('p');
  title.className = 'p t'; title.textContent = state.title.trim() || t().untitled;
  titlePage.appendChild(title);
  if (state.author.trim()) {
    const by = document.createElement('p');
    by.className = 'p'; by.textContent = t().writtenBy;
    const author = document.createElement('p');
    author.className = 'p'; author.textContent = state.author.trim();
    titlePage.appendChild(by); titlePage.appendChild(author);
  }
  doc.appendChild(titlePage);
  state.blocks.forEach((b) => {
    if (!b.text.trim()) return;
    const p = document.createElement('p');
    p.className = 'p ' + b.kind;
    p.textContent = CAPS_KINDS.includes(b.kind) ? b.text.trim().toUpperCase() : b.text.trim();
    doc.appendChild(p);
  });
  window.print();
}

/* ---------- Chrome: menu, drawer, toggles ---------- */

function closeDrawer() {
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  $('scrim').hidden = true;
}
function openDrawer() {
  renderScenes();
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  $('scrim').hidden = false;
}

function replaceDoc(doc) {
  state.title = doc.title; state.author = doc.author; state.blocks = doc.blocks;
  save(); render(); window.scrollTo({ top: 0 });
}

$('scriptTitle').addEventListener('input', (e) => { state.title = e.target.value; save(); });
$('scriptAuthor').addEventListener('input', (e) => { state.author = e.target.value; save(); });
$('btnAdd').addEventListener('click', () => {
  const last = state.blocks[state.blocks.length - 1];
  const next = block(last ? (ON_ENTER[last.kind] || 'action') : 'sceneHeading');
  state.blocks.push(next); save(); render(); focusBlock(next.id, true);
});
$('btnScenes').addEventListener('click', openDrawer);
$('btnCloseDrawer').addEventListener('click', closeDrawer);
$('scrim').addEventListener('click', closeDrawer);
$('btnMenu').addEventListener('click', () => { $('menu').hidden = !$('menu').hidden; });
document.addEventListener('click', (e) => {
  if (!$('menu').hidden && !$('menu').contains(e.target) && e.target !== $('btnMenu')) {
    $('menu').hidden = true;
  }
});
$('btnLang').addEventListener('click', () => {
  state.lang = state.lang === 'en' ? 'ro' : 'en'; save(); render();
});
$('btnTheme').addEventListener('click', () => {
  state.theme = state.theme === 'light' ? 'dark' : 'light'; save(); render();
});
$('btnNew').addEventListener('click', () => {
  $('menu').hidden = true;
  if (!window.confirm(t().confirmNew)) return;
  replaceDoc({ title: '', author: '', blocks: [block('sceneHeading')] });
});
$('btnSample').addEventListener('click', () => {
  $('menu').hidden = true;
  if (!window.confirm(t().confirmSample)) return;
  replaceDoc(sampleScript());
});
$('btnOpen').addEventListener('click', () => { $('menu').hidden = true; $('fileInput').click(); });
$('fileInput').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  file.text()
    .then((text) => replaceDoc(parseFountain(text)))
    .catch(() => window.alert(t().openError));
});
$('btnExportFountain').addEventListener('click', () => {
  $('menu').hidden = true;
  download(fileStem() + '.fountain', toFountain(), 'text/plain;charset=utf-8');
});
$('btnExportPdf').addEventListener('click', () => { $('menu').hidden = true; exportPdf(); });

render();
save();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache is a bonus */ });
  });
}
