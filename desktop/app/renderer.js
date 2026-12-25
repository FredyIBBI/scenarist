'use strict';
const L = window.ScriptLogic, $ = s => document.querySelector(s);
const SAMPLE = `Title: Bacau, 2026

# ACT I

INT. HIGH SCHOOL - CORRIDOR - DAY

Cold light cuts the corridor. ANDREI (17) grips a pocket watch. On the wall, the film festival poster hangs torn in half. [[check poster rights]]

CLOSE UP - THE WATCH

ANDREI
(whispering)
You were not supposed to be here, Stefan.

STEFAN
Yes I was. And you know why.

ANDREI
If they catch us, the film is over.

TRACKING SHOT - ANDREI WALKS TO THE DOOR

EXT. SCHOOLYARD - NIGHT

STEFAN waits by the gate, an old camera in his hand. A train sounds in the distance. \u0218i \u021bine minte: diacriticele merg.

STEFAN
Tomorrow we shoot. With or without permission.

> THE END <
`;
let state, currentPath = null, focusId = null, selSceneId = null;
let zoom = parseFloat(localStorage.getItem('scenarist-zoom') || '1') || 1;
let dirty = false, saveTimer = null, toastTimer = null;
let lastNextSig = ''; // declared early: initial renderEditor() reaches renderWorkflow()
let stateRev = 0; // bumped by markDirty(); keys scenes/analysis memoization
let workflowTimer = null;
const collab = { mode: null, ws: null, clientId: 'c' + Math.random().toString(36).slice(2, 9),
  lamport: 0, peers: Object.create(null), prevBlocks: null, applying: false, code: '',
  offline: false, offlineQueue: [] };
let showSceneNumbers = localStorage.getItem('scenarist-scenenums') === '1';

/* ---------- state load / recovery ---------- */
/* QA-PURE-BEGIN: pure helpers (no DOM) — unit-tested in desktop/tests/qa-renderer.test.js */
function qaSafeColor(v, fallback) {
  const c = String(v == null ? '' : v).trim();
  if (/^#[0-9a-f]{3}([0-9a-f]{3}([0-9a-f]{2})?)?$/i.test(c)) return c;
  if (/^[a-z]+$/i.test(c)) return c; // plain CSS color name, no punctuation to inject with
  return fallback || '#f07818';
}
function qaSafeImageSrc(v) {
  const c = String(v == null ? '' : v);
  return /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(c) ? c : '';
}
function qaStableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(qaStableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort()
    .filter(k => value[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + qaStableStringify(value[k])).join(',') + '}';
}
/* Sync identity = project content only. sync.* (folder, lastHash, lastSyncAt,
   interval), collab identity and machine-local settings are personal
   state: including them made every push change the hash, so sync never
   reached in-sync — and two machines with different update feeds /
   author names / PDF toggles ping-ponged pushes forever, each pull
   adopting the other machine's settings and changing the hash again.
   projectId is identity, not content: the filename carries it, and a
   legacy remote without one must hash like the same content with one. */
const QA_MACHINE_SETTINGS = ['updateFeedUrl', 'checkUpdatesOnStart',
  'authorName', 'showChangesPdf', 'includeCommentsPdf', 'language'];
function qaStripMachineState(o, depth) {
  if (!o || typeof o !== 'object') return o;
  // writer (custom snippets / shot templates) is personal, kept across
  // projects and backed by localStorage — like authorName it must not
  // ping-pong the sync hash or ride along in the payload. Snapshot
  // data is a full state, so strip recursively (a raw remote payload
  // can nest snapshots inside snapshot data).
  delete o.sync; delete o.collab; delete o.projectId; delete o.writer;
  if (o.settings && typeof o.settings === 'object')
    for (const k of QA_MACHINE_SETTINGS) delete o.settings[k];
  if (Array.isArray(o.snapshots) && !(depth > 20))
    for (const snap of o.snapshots)
      if (snap && snap.data && typeof snap.data === 'object')
        qaStripMachineState(snap.data, (depth || 0) + 1);
  return o;
}
function qaSyncHashInput(stateObj) {
  const o = qaStripMachineState(
    JSON.parse(JSON.stringify(stateObj || {})));
  return qaStableStringify(o);
}
/* What actually lands in the sync folder: project content + projectId
   (so the file identifies itself on every machine), without this
   machine's sync folder, collab identity or machine-local settings. */
function qaSyncPayload(stateObj) {
  const o = JSON.parse(JSON.stringify(stateObj || {}));
  const projectId = o.projectId;
  qaStripMachineState(o);
  if (typeof projectId === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(projectId))
    o.projectId = projectId;
  return o;
}
/* Adopt a peer's lamport clock, clamped: only finite values, at most
   1e12 and at most local+100000 (the same window logic.js accepts ops
   in). The cap is computed once from the local clock at batch start,
   so a batch of far-future ops cannot walk the clock up 100k per op. */
function qaAdoptLamport(current, ops) {
  // Strict numeric type: a wire op with lamport '999999' (string) or
  // true must not coerce into a clock adoption.
  const cur = (typeof current === 'number' && Number.isFinite(current))
    ? Math.max(0, Math.trunc(current)) : 0;
  let best = cur;
  ops = Array.isArray(ops) ? ops : [ops];
  for (const o of ops) {
    const v = (o && typeof o === 'object') ? o.lamport : o;
    if (typeof v === 'number' && Number.isFinite(v) && v > best)
      best = Math.trunc(v);
  }
  return Math.min(best, 1e12, cur + 100000);
}
function qaJoinPasteText(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a) return b;
  if (!b) return a;
  if (/\s$/.test(a) || /^\s/.test(b) || /^[.,;:!?%)\]]/.test(b) || /[([\-\u2019']$/.test(a)) return a + b;
  return a + ' ' + b;
}
/* Plan a multi-block paste into block `kind` split at before|after.
   Returns {firstKind, firstText, firstDual, insert:[{kind,text,dual}],
   focusInsert: index into insert or -1 for current block, focusCaret}. */
function qaPlanPaste(blocks, kind, before, after) {
  const list = (blocks || []).filter(b => b && typeof b.text === 'string');
  if (!list.length) return null;
  before = String(before || ''); after = String(after || '');
  const asInsert = b => ({ kind: b.kind, text: b.text, dual: b.dual || null });
  let firstKind = kind, firstText, firstDual = null, rest, firstCaret;
  if (!before) { // adopt the pasted first block's kind (slugline stays a slugline)
    firstKind = list[0].kind; firstText = list[0].text; firstDual = list[0].dual || null;
    rest = list.slice(1); firstCaret = firstText.length;
    if (!rest.length && after && firstKind === kind) { firstText = qaJoinPasteText(firstText, after); after = ''; }
  } else if (list[0].kind === kind) { // continuing the same element: join with one space
    firstText = qaJoinPasteText(before, list[0].text); rest = list.slice(1);
    firstCaret = firstText.length;
    if (!rest.length && after) { firstText = qaJoinPasteText(firstText, after); after = ''; }
  } else { // different element follows: keep current text, insert everything after
    firstText = before; rest = list.slice(); firstCaret = before.length;
  }
  const insert = rest.map(asInsert);
  const afterInsert = !!after;
  if (after) insert.push({ kind, text: after, dual: null });
  const focusInsert = insert.length ? insert.length - 1 : -1;
  // Caret lands at the paste junction: start of the split-off tail when
  // there is one, else end of the last pasted block / joined first block
  // (not 0, and not past the tail text that followed the caret).
  return { firstKind, firstText, firstDual, insert, focusInsert,
    focusCaret: focusInsert >= 0
      ? (afterInsert ? 0 : insert[focusInsert].text.length) : firstCaret };
}
const QA_CUE_EXTENSIONS = ['(V.O.)', '(O.S.)', "(CONT'D)"];
function qaCueSuggestions(cur, names) {
  cur = String(cur || '').trim().toUpperCase();
  const uniq = [...new Set((names || []).map(n => String(n || '').trim().toUpperCase()).filter(Boolean))];
  const baseOf = n => n.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const bases = [...new Set(uniq.map(baseOf))];
  let items = uniq.filter(n => n !== cur && n.startsWith(cur));
  const paren = cur.match(/^(.*?)\s*(\([^)]*)?$/);
  const curBase = paren ? paren[1].trim() : cur;
  if (cur && bases.includes(curBase) && (curBase === cur || cur.includes('('))) {
    // full known name (or partial extension of one): offer extensions that
    // still match what was typed, e.g. "ANDREI (V" -> "ANDREI (V.O.)"
    items = items.concat(QA_CUE_EXTENSIONS.map(x => curBase + ' ' + x)
      .filter(x => x !== cur && x.startsWith(cur)));
  }
  return [...new Set(items)].slice(0, 7);
}
/* Dual dialogue validity: a left character group must be immediately
   followed by a right character group; anything else (dual on action,
   orphan dialogue, unpaired left, right without left) loses its dual
   flags instead of rendering/exporting a broken pair. Mutates + returns
   whether anything changed. */
function qaNormalizeDual(blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  let changed = false;
  const clear = b => { if (b && b.dual) { delete b.dual; changed = true; } };
  const groups = [];
  for (let i = 0; i < list.length;) {
    const b = list[i];
    if (b && b.kind === 'character') {
      let j = i + 1;
      while (j < list.length && ['dialogue', 'parenthetical'].includes(list[j].kind)) j++;
      groups.push({ start: i, end: j - 1, head: b }); i = j;
    } else { clear(b); i++; }
  }
  for (let g = 0; g < groups.length; g++) {
    const grp = groups[g], next = groups[g + 1];
    const paired = grp.head.dual === 'left' && next &&
      next.start === grp.end + 1 && next.head.dual === 'right';
    const isRight = grp.head.dual === 'right' && g > 0 &&
      groups[g - 1].head.dual === 'left' && grp.start === groups[g - 1].end + 1;
    if (!paired && !isRight)
      for (let i = grp.start; i <= grp.end; i++) clear(list[i]);
    else { // group members inherit the head's side
      const side = paired ? 'left' : 'right';
      for (let i = grp.start; i <= grp.end; i++)
        if (list[i].dual !== side) { list[i].dual = side; changed = true; }
    }
  }
  return changed;
}
/* Decode imported text bytes: UTF-16 LE/BE and UTF-8 BOMs are common
   from Windows editors; decoding them as plain UTF-8 produced NUL-
   riddled garbage that parsed as a blank script. */
function qaDecodeTextBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let enc = 'utf-8';
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
  else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
  const text = new TextDecoder(enc).decode(b);
  return text.replace(/^\uFEFF/, '');
}
/* Highest lamport stamp carried in adopted collab metadata, so a
   joining client seeds its clock past existing stamps instead of
   minting ops that lose to every prior edit. */
function qaLamportSeed(collabMeta) {
  let best = 0;
  const see = v => { if (typeof v === 'number' && Number.isFinite(v) &&
    v > best && v < 1e12) best = Math.trunc(v); };
  const walk = (v, depth) => {
    if (typeof v === 'number') { see(v); return; }
    if (!v || depth > 4) return;
    if (Array.isArray(v)) {
      if (typeof v[0] === 'number') see(v[0]);
      v.forEach(x => walk(x, depth + 1)); return;
    }
    if (typeof v === 'object') {
      see(v.lamport);
      Object.values(v).forEach(x => walk(x, depth + 1));
    }
  };
  walk(collabMeta, 0);
  return best;
}
function qaCapStack(stack, cap) {
  const max = cap || 100;
  while (stack.length > max) stack.shift();
  return stack;
}
function qaParseStoredProject(raw, normalizeState) {
  if (!raw) return null;
  const parsed = JSON.parse(raw); // throws on corrupt JSON: caller falls back
  if (!parsed || typeof parsed !== 'object') return null;
  // Session envelope: project + path/dirty/libraryId bound in one value,
  // so a crash between the project and meta writes cannot pair a new
  // project with the previous project's path/library entry.
  const inner = parsed.__scenaristSession === 1 ? parsed.state : parsed;
  if (!inner || typeof inner !== 'object' || !Array.isArray(inner.blocks))
    return null;
  return normalizeState(inner);
}
function qaSessionEnvelope(raw) {
  try {
    const parsed = JSON.parse(raw || 'null');
    return (parsed && parsed.__scenaristSession === 1 &&
      parsed.state && Array.isArray(parsed.state.blocks)) ? parsed : null;
  } catch (e) { return null; }
}
function qaLoadSession(storage, normalizeState, makeSample) {
  let meta = {};
  try { meta = JSON.parse(storage.getItem('scenarist-session') || '{}') || {}; }
  catch (e) { meta = {}; } // corrupt meta must not nuke a good project
  const path = typeof meta.path === 'string' ? meta.path : null;
  const dirtyFlag = !!meta.dirty;
  try {
    const rawMain = storage.getItem('scenarist-project');
    const st = qaParseStoredProject(rawMain, normalizeState);
    if (st) {
      const env = qaSessionEnvelope(rawMain);
      // Envelope wins; legacy meta is trusted only when it carries the
      // same generation (or predates generations entirely).
      if (env) return { state: st,
        path: typeof env.path === 'string' ? env.path : null,
        dirty: !!env.dirty, libraryId: env.libraryId || null,
        gen: env.gen || 0, recoveredFromBackup: false };
      return { state: st, path, dirty: dirtyFlag,
        libraryId: meta.libraryId || null, gen: meta.gen || 0,
        recoveredFromBackup: false };
    }
  } catch (e) { /* corrupt main copy: try the backup below */ }
  try {
    const rawBackup = storage.getItem('scenarist-project-backup');
    const st = qaParseStoredProject(rawBackup, normalizeState);
    if (st) {
      const env = qaSessionEnvelope(rawBackup);
      return { state: st,
        path: env && typeof env.path === 'string' ? env.path : path,
        dirty: true, libraryId: env ? (env.libraryId || null)
          : (meta.libraryId || null),
        gen: env ? (env.gen || 0) : (meta.gen || 0),
        recoveredFromBackup: true };
    }
  } catch (e) { /* both corrupt: sample below */ }
  return { state: makeSample(), path: null, dirty: false,
    libraryId: null, gen: 0, recoveredFromBackup: false };
}
/* Write project first; the backup is expendable. On quota failure prune the
   backup and retry the project, so a full store loses the backup, not work. */
function qaWriteSession(storage, projectJson, sessionJson) {
  let prev = null;
  try { prev = storage.getItem('scenarist-project'); } catch (e) {}
  let prunedBackup = false;
  try { storage.setItem('scenarist-project', projectJson); }
  catch (e) {
    try { storage.removeItem('scenarist-project-backup'); prunedBackup = true; } catch (e2) {}
    try { storage.setItem('scenarist-project', projectJson); }
    catch (e3) { return { ok: false, prunedBackup, error: e3 }; }
  }
  // Rotate only a VALID previous copy into the backup slot: rotating a
  // corrupt main value would destroy the last good recovery copy.
  let prevValid = false;
  if (prev && prev !== projectJson) {
    try { const p = JSON.parse(prev);
      const inner = p && p.__scenaristSession === 1 ? p.state : p;
      prevValid = !!(inner && Array.isArray(inner.blocks));
    } catch (e) { prevValid = false; }
  }
  if (prevValid) {
    try { storage.setItem('scenarist-project-backup', prev); }
    catch (e) { try { storage.removeItem('scenarist-project-backup'); } catch (e2) {}
      prunedBackup = true; }
  }
  // Session meta (path/dirty) failing is NOT ok: the project bytes landed
  // but a restart would pair them with stale meta. Report it distinctly
  // (metaFailed) and do not prune the backup to make room for meta — the
  // backup is the recovery copy if that stale meta misleads the loader.
  try { storage.setItem('scenarist-session', sessionJson); }
  catch (e) { return { ok: false, metaFailed: true, prunedBackup, error: e }; }
  return { ok: true, prunedBackup };
}
/* ---- icons: own inline-SVG set, 20px grid, 1.5 stroke, currentColor.
   Decorative only (aria-hidden); text labels stay in menus/palette/subnav. ---- */
const ICONS = {
  write:'<path d="M13.5 3.5l3 3L8 15H5v-3z"/><path d="M12 5l3 3"/>',
  plan:'<circle cx="10" cy="10" r="6.5"/><path d="M12.8 7.2l-1.6 4-4 1.6 1.6-4z"/>',
  produce:'<path d="M3 7.5h14V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3.4 4.2l13.2-1.6.5 3.4L4 7.5z"/><path d="M7 3.8l2 3.4M11.5 3.2l2 3.4"/>',
  analyze:'<path d="M3.5 3.5v13h13"/><path d="M6 13l3.5-4 2.5 2L15.5 6"/>',
  editor:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M7.5 9h5M7.5 12h5M7.5 15h3"/>',
  corkboard:'<rect x="3" y="3.5" width="6" height="6" rx="1"/><rect x="11" y="3.5" width="6" height="6" rx="1"/><rect x="3" y="11.5" width="6" height="6" rx="1"/><rect x="11" y="11.5" width="6" height="6" rx="1"/>',
  beats:'<circle cx="4.5" cy="14.5" r="2"/><circle cx="10" cy="6" r="2"/><circle cx="15.5" cy="12" r="2"/><path d="M6 13l2.6-5.2M11.8 7.2l2.2 3"/>',
  outline:'<path d="M7 4.5h9.5M7 10h9.5M7 15.5h9.5"/><circle cx="3.8" cy="4.5" r=".9" fill="currentColor" stroke="none"/><circle cx="3.8" cy="10" r=".9" fill="currentColor" stroke="none"/><circle cx="3.8" cy="15.5" r=".9" fill="currentColor" stroke="none"/>',
  threads:'<path d="M4 3.5c0 6 12 7 12 13M16 3.5c0 6-12 7-12 13"/>',
  bible:'<path d="M5 3h10a1 1 0 0 1 1 1v13H6a1 1 0 0 1-1-1z"/><path d="M5 16a1 1 0 0 1 1-1h10M8.5 6.5h4"/>',
  scratchpad:'<path d="M5 3h10v11l-3.5 3.5H5z"/><path d="M15 14h-3.5v3.5M7.5 7h5M7.5 10.5h3"/>',
  production:'<rect x="4.5" y="3" width="11" height="14.5" rx="1.5"/><path d="M8 3.5h4M7.5 8h5M7.5 11.5h5M7.5 15h3"/>',
  storyboard:'<rect x="2.5" y="4" width="15" height="12" rx="1.5"/><path d="M2.5 8h15M7.5 8v8M12.5 8v8"/>',
  schedule:'<rect x="3" y="4.5" width="14" height="12.5" rx="1.5"/><path d="M3 8.5h14M6.5 2.8v3.4M13.5 2.8v3.4"/>',
  budget:'<rect x="2.5" y="5.5" width="15" height="9" rx="1.5"/><circle cx="10" cy="10" r="2.4"/><path d="M5.5 8v.01M14.5 12v.01"/>',
  callsheets:'<rect x="4.5" y="3" width="11" height="14.5" rx="1.5"/><path d="M8 3.5h4M7.3 9.2l1.8 1.8 3.4-3.6M7.5 14.5h5"/>',
  analytics:'<path d="M3.5 17h13"/><path d="M6 17v-5M10 17V7M14 17v-8"/>',
  reports:'<rect x="3.5" y="3.5" width="13" height="13" rx="1"/><path d="M3.5 8h13M3.5 12.5h13M8.5 3.5v13"/>',
  readability:'<path d="M3.5 5h9M3.5 8.5h7M3.5 12h5"/><circle cx="13.5" cy="13.5" r="3.2"/><path d="M16 16l2 2"/>',
  bechdel:'<circle cx="7" cy="6.5" r="2.6"/><path d="M2.8 17c.6-2.6 2.2-4 4.2-4s3.6 1.4 4.2 4"/><circle cx="14.8" cy="6.5" r="2.2"/><path d="M13.5 13.2c2 .2 3.3 1.5 3.8 3.8"/>',
  compare:'<rect x="3" y="4" width="5.5" height="12" rx="1"/><rect x="11.5" y="4" width="5.5" height="12" rx="1"/><path d="M5 8h1.5M13.5 8H15M5 11.5h1.5"/>',
  snapshots:'<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6"/><path d="M16.8 2.8v3h-3"/><circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none"/>',
  new:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M10 9v5M7.5 11.5h5"/>',
  open:'<path d="M2.5 6a1 1 0 0 1 1-1h4l2 2.5h7a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/>',
  templates:'<rect x="3" y="3" width="14" height="14" rx="1.5"/><path d="M3 8h14M8 8v9"/>',
  save:'<path d="M4 3.5h9l3 3v10H4z"/><path d="M6.5 3.5v4h6v-4M6.5 16.5v-5h7v5"/>',
  saveAs:'<path d="M4 3.5h9l3 3v10H4z"/><path d="M6.5 3.5v4h6v-4M10 15.5v-4M8 13.5l2 2 2-2"/>',
  backup:'<rect x="3" y="4" width="14" height="4" rx="1"/><path d="M4.5 8v7.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V8M8.5 11.5h3"/>',
  export:'<path d="M10 13V3.5M6.8 6.5L10 3.3l3.2 3.2"/><path d="M4 12v4.5h12V12"/>',
  pdf:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3M10 9v5M8 12l2 2 2-2"/>',
  print:'<path d="M6 7V3.5h8V7"/><rect x="3" y="7" width="14" height="6.5" rx="1.5"/><path d="M6 11.5h8v5H6z"/>',
  titlePage:'<path d="M5 2.5h10v15H5z"/><path d="M7.5 7.5h5M8.5 10.5h3M8.5 14.5h3"/>',
  find:'<circle cx="9" cy="9" r="5"/><path d="M12.8 12.8L17 17"/>',
  thesaurus:'<path d="M5 3.5h11v13H5z"/><path d="M5 16.5a2 2 0 0 1 2-2h9M8.5 7h4.5M8.5 10h3"/>',
  trackChanges:'<path d="M4 5.5h9M4 10h12M4 14.5h9"/><path d="M15.5 3.8v3.4M13.8 5.5h3.4M13.8 14.5h3.4"/>',
  sync:'<path d="M15.8 6.2A6.2 6.2 0 0 0 4.6 8M4.2 13.8a6.2 6.2 0 0 0 11.2-1.8"/><path d="M16.2 3v3.4h-3.4M3.8 17v-3.4h3.4"/>',
  collab:'<circle cx="7.5" cy="7" r="2.8"/><path d="M2.5 17c.7-2.8 2.6-4.2 5-4.2s4.3 1.4 5 4.2"/><circle cx="14.8" cy="7.5" r="2.2"/><path d="M14.2 12.9c1.9.3 3 1.6 3.4 3.6"/>',
  settings:'<path d="M3.5 6h7M14 6h2.5M3.5 10h3M10 10h6.5M3.5 14h9M16 14h.5"/><circle cx="12.2" cy="6" r="1.8"/><circle cx="8.2" cy="10" r="1.8"/><circle cx="14.2" cy="14" r="1.8"/>',
  shortcuts:'<rect x="2.5" y="5.5" width="15" height="9" rx="1.5"/><path d="M5.5 8.5v.01M8.5 8.5v.01M11.5 8.5v.01M14.5 8.5v.01M6 12h8"/>',
  updates:'<path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6"/><path d="M16.8 2.8v3h-3M10 7v5M8 10.2l2 2 2-2"/>',
  help:'<circle cx="10" cy="10" r="7"/><path d="M8 7.8A2.2 2.2 0 1 1 10 10.4V12"/><circle cx="10" cy="14.8" r=".9" fill="currentColor" stroke="none"/>',
  home:'<path d="M3.5 9.5L10 3.5l6.5 6"/><path d="M5.5 8v8.5h9V8M8.5 16.5v-4h3v4"/>',
  theme:'<circle cx="10" cy="10" r="6.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none"/>',
  language:'<circle cx="10" cy="10" r="6.8"/><path d="M3.2 10h13.6M10 3.2c-3.6 4-3.6 9.6 0 13.6 3.6-4 3.6-9.6 0-13.6z"/>',
  zoom:'<circle cx="9" cy="9" r="5"/><path d="M12.8 12.8L17 17M9 6.5v5M6.5 9h5"/>',
  zoomIn:'<circle cx="9" cy="9" r="5"/><path d="M12.8 12.8L17 17M9 6.5v5M6.5 9h5"/>',
  zoomOut:'<circle cx="9" cy="9" r="5"/><path d="M12.8 12.8L17 17M6.5 9h5"/>',
  focus:'<path d="M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13"/><circle cx="10" cy="10" r="2.2"/>',
  typewriter:'<path d="M6 3.5h8v5H6z"/><path d="M3.5 10.5h13l-1 6h-11z"/><path d="M6.5 13.5v.01M10 13.5v.01M13.5 13.5v.01"/>',
  sceneNumbers:'<path d="M8 4.5h8.5M8 10h8.5M8 15.5h8.5"/><path d="M4 3.8v2.4M3.4 5h1.4M3.6 9.2h1.6l-1.6 1.8h1.6M3.4 14.8h1.8M4.3 13.8v3.4"/>',
  revision:'<path d="M10 3v14M4 6.5l12 7M16 6.5l-12 7"/>',
  zen:'<circle cx="10" cy="10" r="6.8"/><circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none"/>',
  slugline:'<path d="M3.5 6.5h13M3.5 6.5v8a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-8"/><path d="M6 3.8l1.8 2.7M10.5 3.8l1.8 2.7M15 3.8l1.5 2.7"/>',
  action:'<path d="M3.5 5h13M3.5 10h13M3.5 15h8"/>',
  character:'<circle cx="10" cy="6.8" r="3"/><path d="M4 17.2c.8-3.2 3-4.8 6-4.8s5.2 1.6 6 4.8"/>',
  parenthetical:'<path d="M8 3.5C5.5 6 5.5 14 8 16.5M12 3.5c2.5 2.5 2.5 10.5 0 13"/>',
  dialogue:'<path d="M3.5 4.5h13v9h-8l-4 3.5v-3.5h-1z"/><path d="M6.5 8h7M6.5 11h4.5"/>',
  transition:'<path d="M3 10h11M11 6.5L14.5 10 11 13.5M17 4v12"/>',
  shot:'<rect x="3" y="6.5" width="11" height="8" rx="1.5"/><path d="M14 9.5l3.5-2v6L14 11.5"/><circle cx="8.5" cy="10.5" r="2"/>',
  centered:'<path d="M5 5h10M7 10h6M5 15h10"/>',
  section:'<path d="M6 3h8v14l-4-3-4 3z"/>',
  type:'<path d="M4 5h12M10 5v11M7 16h6"/>',
  palette:'<path d="M7 5.5a3 3 0 1 0 3 3h3a3 3 0 1 0-3-3z"/><path d="M13 14.5a3 3 0 1 0-3-3H7a3 3 0 1 0 3 3z"/>',
  inspector:'<rect x="3.5" y="3.5" width="13" height="13" rx="1.5"/><path d="M12.5 3.5v13"/>',
  navigator:'<rect x="3.5" y="3.5" width="13" height="13" rx="1.5"/><path d="M7.5 3.5v13"/>',
  chevronLeft:'<path d="M12.5 4L6.5 10l6 6"/>',
  chevronRight:'<path d="M7.5 4l6 6-6 6"/>',
  chevronDown:'<path d="M4 7.5l6 6 6-6"/>',
  arrowRight:'<path d="M3.5 10h12M12 5.5L16.5 10 12 14.5"/>',
  more:'<circle cx="10" cy="4.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>',
  close:'<path d="M5 5l10 10M15 5L5 15"/>',
  plus:'<path d="M10 4v12M4 10h12"/>',
  check:'<path d="M4 10.5l4 4L16 6"/>',
  clock:'<circle cx="10" cy="10" r="6.8"/><path d="M10 6v4l2.8 1.8"/>',
  lock:'<rect x="4.5" y="9" width="11" height="7.5" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
  trash:'<path d="M3.5 5.5h13M8 5.5v-2h4v2M5.5 5.5l1 11h7l1-11M8.5 8.5v5M11.5 8.5v5"/>',
  comment:'<path d="M3.5 4.5h13v9h-8l-4 3.5v-3.5h-1z"/>',
  tag:'<path d="M3.5 3.5H11l5.5 5.5-7.5 7.5L3.5 11z"/><circle cx="7" cy="7" r="1" fill="currentColor" stroke="none"/>',
  link:'<path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L9.8 5.2"/><path d="M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1.2-1.2"/>',
  download:'<path d="M10 3.5v9M6.8 9.5L10 12.7l3.2-3.2"/><path d="M4 15.5h12"/>',
  upload:'<path d="M10 12.5v-9M6.8 6.5L10 3.3l3.2 3.2"/><path d="M4 15.5h12"/>',
  undo:'<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4.2 8.5H12a4.5 4.5 0 0 1 0 9H8"/>',
  redo:'<path d="M12.5 5L16 8.5 12.5 12"/><path d="M15.8 8.5H8a4.5 4.5 0 0 0 0 9h4"/>',
  eye:'<path d="M2.5 10S5 4.8 10 4.8 17.5 10 17.5 10 15 15.2 10 15.2 2.5 10 2.5 10z"/><circle cx="10" cy="10" r="2.6"/>',
  file:'<path d="M5 2.5h7l3 3v12H5z"/><path d="M12 2.5v3h3"/>',
  folder:'<path d="M2.5 6a1 1 0 0 1 1-1h4l2 2.5h7a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/>',
  star:'<path d="M10 3l2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.8l-4.3 2.3.9-4.8L3.1 8l4.8-.6z"/>',
  coverage:'<path d="M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13"/><path d="M7 10.5l2 2 4-4.5"/>',
  continuity:'<path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5L9.8 5.2"/><path d="M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1.2-1.2"/>',
  doctor:'<path d="M3 10h4l2-4.5 3 9L14 10h3"/><circle cx="10" cy="10" r="7.5"/>',
  tableread:'<path d="M4 4.5h9M4 8h9M4 11.5h6"/><path d="M13.5 11.5l4 2.5-4 2.5z"/>',
  package:'<path d="M10 3l6.5 3.2v7.6L10 17l-6.5-3.2V6.2z"/><path d="M3.5 6.2L10 9.4l6.5-3.2M10 9.4V17"/>',
  play:'<path d="M6.5 4.5l8 5.5-8 5.5z"/>',
  pause:'<path d="M6.5 4.5v11M13.5 4.5v11"/>',
  stop:'<rect x="5.5" y="5.5" width="9" height="9" rx="1"/>',
  grid:'<rect x="3" y="3.5" width="6" height="6" rx="1"/><rect x="11" y="3.5" width="6" height="6" rx="1"/><rect x="3" y="11.5" width="6" height="6" rx="1"/><rect x="11" y="11.5" width="6" height="6" rx="1"/>',
  list:'<path d="M7 5h10M7 10h10M7 15h10"/><path d="M3.5 5v.01M3.5 10v.01M3.5 15v.01"/>',
  copy:'<rect x="6.5" y="6.5" width="10" height="10" rx="1.5"/><path d="M13.5 6.5v-2a1 1 0 0 0-1-1h-8a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2"/>',
  info:'<circle cx="10" cy="10" r="7"/><path d="M10 9v4.5"/><circle cx="10" cy="6.2" r=".9" fill="currentColor" stroke="none"/>',
  import:'<path d="M10 3.5v8M6.8 8.5L10 11.7l3.2-3.2"/><path d="M4 14.5v2h12v-2"/>',
  generic:'<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r=".9" fill="currentColor" stroke="none"/>',
  snippet:'<path d="M4 4.5h12M4 8.5h8M4 12.5h10"/><path d="M14.5 12.5l2 2-4.5 1 1-4.5z"/>',
  shotTemplate:'<rect x="3" y="6.5" width="11" height="8" rx="1.5"/><path d="M14 9.5l3.5-2v6L14 11.5"/><path d="M6 3.5h8"/>',
  example:'<path d="M5 3h10a1 1 0 0 1 1 1v13H6a1 1 0 0 1-1-1z"/><path d="M8.5 7.5l4 2.5-4 2.5z"/>',
  statusPlanned:'<circle cx="10" cy="10" r="6.5"/><path d="M10 6.5V10l2.5 1.5"/>',
  statusShot:'<path d="M4 10.5l4 4L16 6"/>',
  statusApproved:'<path d="M10 3l2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.8l-4.3 2.3.9-4.8L3.1 8l4.8-.6z"/>',
  statusOmit:'<circle cx="10" cy="10" r="6.5"/><path d="M5.5 5.5l9 9"/>',
};
function icon(name, size) {
  const s = size || 16;
  return '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 20 20" fill="none" ' +
    'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true" focusable="false">' + (ICONS[name] || ICONS.generic) + '</svg>';
}
/* Icon per sub-nav label key / element kind / command id (palette + overflow). */
const SUBNAV_ICONS = { corkboard:'corkboard', beats:'beats', outline:'outline', threads:'threads',
  bible:'bible', scratchpad:'scratchpad', production:'production', storyboard:'storyboard',
  schedule:'schedule', budget:'budget', callsheets:'callsheets', analytics:'analytics',
  reports:'reports', readability:'readability', bechdel:'bechdel', compareVersions:'compare',
  coverage:'coverage', continuity:'continuity', doctor:'doctor', tableread:'tableread',
  package:'package', editor:'editor' };
const ELEMENT_ICONS = { sceneHeading:'slugline', action:'action', character:'character',
  parenthetical:'parenthetical', dialogue:'dialogue', transition:'transition', shot:'shot',
  centered:'centered', section:'section' };
const COMMAND_ICONS = { new:'new', templates:'templates', open:'open', save:'save', saveAs:'saveAs',
  saveBackup:'backup', export:'export', exportPdf:'pdf', print:'print', titlePage:'titlePage',
  snapshots:'snapshots', undo:'undo', redo:'redo', find:'find', thesaurus:'thesaurus',
  trackChanges:'trackChanges', addScene:'slugline', moveToScratchpad:'scratchpad', zen:'zen',
  focusMode:'focus', typewriter:'typewriter', toggleInspector:'inspector',
  toggleNavigator:'navigator', zoomIn:'zoomIn', zoomOut:'zoomOut', zoomReset:'zoom',
  sceneNumbers:'sceneNumbers', revisionMode:'revision', settings:'settings',
  lockPages:'lock', lockScenes:'lock', printCards:'corkboard', printStoryboard:'storyboard',
  printSchedule:'schedule', sync:'sync', collabHost:'collab', collabJoin:'collab',
  checkUpdates:'updates', help:'shortcuts', home:'home', tutorial:'help',
  coverageAcceptAll:'coverage', doctorThresholds:'doctor', tableReadPlay:'play',
  tableReadExport:'download', packageExportZip:'package', packageExportIndex:'package',
  boardAddCard:'storyboard', boardFromShots:'shot', boardExportPng:'download', boardPrint:'print',
  exportStoryboard:'download',
  writingStarter:'snippet', sluglineBuilder:'slugline', shotTemplates:'shotTemplate',
  exampleProject:'example', resetExampleProject:'snapshots', writeStrip:'storyboard' };
const GROUP_ICONS = { file:'file', edit:'write', view:'eye', element:'type',
  settings:'settings', produce:'produce', share:'collab', help:'help' };
function commandIconName(def) {
  const id = typeof def === 'string' ? def : (def && def.id) || '';
  const group = (def && def.group) || '';
  if (id.startsWith('view:')) return SUBNAV_ICONS[id.slice(5)] || 'eye';
  if (id.startsWith('anchor:')) return SUBNAV_ICONS[id.slice(7)] ||
    ({ diff:'compare' })[id.slice(7)] || 'eye';
  if (id.startsWith('element:')) return ELEMENT_ICONS[id.slice(8)] || 'type';
  if (id.startsWith('format:')) return 'type';
  if (id.startsWith('theme:')) return 'theme';
  if (id.startsWith('lang:')) return 'language';
  return COMMAND_ICONS[id] || GROUP_ICONS[group] || 'generic';
}
/* ---- workflow: Write -> Plan -> Produce -> Analyze (mirrors UI_MODES) ---- */
const STAGE_DEFS = [
  { id:'write', purposeKey:'stageWritePurpose', views:['editor'], tools:[] },
  { id:'plan', purposeKey:'stagePlanPurpose',
    views:['corkboard','beats','outline','bible','scratchpad'],
    tools:['corkboard','beats','outline','threads','bible','scratchpad'] },
  { id:'produce', purposeKey:'stageProducePurpose',
    views:['production','storyboard','coverage','continuity','schedule','budget','callsheets','package'],
    tools:['production','storyboard','coverage','continuity','schedule','budget','callsheets','package'] },
  { id:'analyze', purposeKey:'stageAnalyzePurpose', views:['analytics','doctor','tableread'],
    tools:['doctor','tableread','analytics','reports','readability','bechdel','compareVersions'] },
];
function qaWorkflowProgress(st, extras) {
  st = st || {}; extras = extras || {};
  const blocks = Array.isArray(st.blocks) ? st.blocks : [];
  const sceneIds = blocks.filter(b => b && b.kind === 'sceneHeading').map(b => b.id);
  const meta = (st.sceneMeta && typeof st.sceneMeta === 'object') ? st.sceneMeta : {};
  const synopses = sceneIds.filter(id => meta[id] && String(meta[id].synopsis || '').trim()).length;
  const words = kind => blocks.filter(b => b && b.kind === kind)
    .reduce((a, b) => a + (String(b.text || '').trim()
      ? String(b.text).trim().split(/\s+/).length : 0), 0);
  const dlg = words('dialogue'), act = words('action');
  const days = (st.schedule && Array.isArray(st.schedule.days)) ? st.schedule.days : [];
  const scheduled = new Set(days.flatMap(d => (d && d.sceneIds) || [])).size;
  const budgetItems = (st.budget && Array.isArray(st.budget.items)) ? st.budget.items : [];
  const budgetTotal = budgetItems.reduce((a, i) =>
    a + (Number(i && i.qty) || 0) * (Number(i && i.rate) || 0), 0);
  const callSheets = (st.callSheets && typeof st.callSheets === 'object')
    ? Object.values(st.callSheets).filter(v => v && typeof v === 'object' &&
        (String(v.callTime || '').trim() || String(v.location || '').trim() ||
         (Array.isArray(v.crew) && v.crew.length) ||
         (v.castCalls && Object.keys(v.castCalls).length))).length : 0;
  return {
    scenes: sceneIds.length,
    pages: Number(extras.pages) || 0,
    beats: Array.isArray(st.beats) ? st.beats.length : 0,
    threads: Array.isArray(st.threads) ? st.threads.length : 0,
    synopses,
    shots: Array.isArray(st.shots) ? st.shots.length : 0,
    tags: Array.isArray(st.tags) ? st.tags.length : 0,
    days: days.length,
    scheduledScenes: scheduled,
    budgetItems: budgetItems.length,
    budgetTotal: Math.round(budgetTotal * 100) / 100,
    budgetCurrency: (st.budget && st.budget.currency) || 'RON',
    callSheets,
    dialogueShare: (act + dlg) ? Math.round(dlg / (act + dlg) * 100) : 0,
    readabilityFlags: Number(extras.readabilityFlags) || 0,
    coverageScore: extras.coverageScore != null ? Number(extras.coverageScore) : null,
    doctorFindings: extras.doctorFindings != null ? Number(extras.doctorFindings) : null,
  };
}
/* One quiet next step, in pipeline order. Returns {id, view, anchor, action}. */
function qaNextStep(p, stage) {
  p = p || {};
  if (!p.scenes) return { id:'writeScene', view:'editor' };
  if (!p.beats && p.synopses < Math.ceil(p.scenes / 2))
    return { id:'planOutline', view:'outline' };
  if (!p.shots) return { id:'produceShots', view:'production' };
  if (!p.tags) return { id:'produceBreakdown', view:'production' };
  if (p.coverageScore != null && p.coverageScore < 70)
    return { id:'produceCoverage', view:'coverage' };
  if (!p.scheduledScenes) return { id:'produceSchedule', view:'schedule' };
  if (!p.budgetItems) return { id:'produceBudget', view:'budget' };
  if (!p.callSheets) return { id:'produceCallSheet', view:'callsheets' };
  if (p.doctorFindings) return { id:'analyzeDoctor', view:'doctor' };
  if (stage !== 'analyze') return { id:'analyzeReports', view:'analytics' };
  return { id:'exportPdf', action:'exportPdf' };
}
function qaNextStepSig(p, stepId) {
  return stepId + ':' + [p.scenes, p.synopses, p.beats, p.shots, p.tags,
    p.scheduledScenes, p.budgetItems, p.callSheets,
    p.coverageScore == null ? '' : Math.round(p.coverageScore / 10),
    p.doctorFindings == null ? '' : p.doctorFindings].join(',');
}
/* Slim copy for autosave when the full project exceeds the localStorage
   quota: snapshots (full nested copies) and shot frame images are the bulk;
   dropping them from the autosave copy keeps the script text recoverable
   instead of losing the whole autosave. Live state is untouched. */
function qaSlimStateForAutosave(stateObj) {
  const copy = JSON.parse(JSON.stringify(stateObj || {}));
  if (Array.isArray(copy.snapshots)) copy.snapshots = [];
  if (Array.isArray(copy.shots))
    copy.shots.forEach(sh => { if (sh && typeof sh === 'object') delete sh.image; });
  if (copy.boards && Array.isArray(copy.boards.boards))
    copy.boards.boards.forEach(b => (b.cards || []).forEach(c => delete c.image));
  // Collab convergence bulk (shadow duplicates every block; seenOps/
  // stamps/origins grow to 10k entries) can alone bust the quota on a
  // long script, leaving slimming with nothing to slim. The recovery
  // copy keeps the script; convergence meta rebuilds on rejoin.
  if (copy.collab && typeof copy.collab === 'object')
    for (const k of ['seenOps','tombstones','stamps','moveStamps',
        'shadow','pending','origins']) delete copy.collab[k];
  return copy;
}
/* Cap an undo/redo stack by total serialized size as well as count: 100
   snapshots of a project with frame images can be hundreds of MB. */
function qaCapStackBytes(stack, maxChars) {
  const cap = maxChars || 32000000;
  let total = stack.reduce((a, x) => a + String(x).length, 0);
  while (stack.length > 1 && total > cap) total -= String(stack.shift()).length;
  return stack;
}
/* Next index for a Tab focus trap: cycles within count items. */
function qaTrapTabIndex(count, current, shiftKey) {
  if (!count) return -1;
  if (current < 0) return shiftKey ? count - 1 : 0;
  return (current + (shiftKey ? -1 : 1) + count) % count;
}
/* Memoize a zero-arg computation by (revision, identity) pair: repeated
   renders at the same state revision reuse the result; any edit (revision
   bump) or state replacement (new identity) recomputes. */
function qaMakeRevMemo() {
  let rev = -1, idRef = null, value;
  return (nextRev, nextId, compute) => {
    if (nextRev === rev && nextId === idRef) return value;
    value = compute(); rev = nextRev; idRef = nextId;
    return value;
  };
}
/* SmartType popup placement: below the block normally, flipped above
   when it would overflow the viewport bottom, clamped on both axes so
   it never renders off-screen at window edges. */
function qaAcPosition(rect, w, h, vw, vh) {
  const margin = 4;
  const left = Math.max(margin,
    Math.min(rect.left, Math.max(margin, vw - w - margin)));
  let top = rect.bottom + 2;
  if (top + h > vh - margin && rect.top - h - 2 >= margin)
    top = rect.top - h - 2; // flip above the block
  top = Math.max(margin, Math.min(top, Math.max(margin, vh - h - margin)));
  return { left, top };
}
/* QA-PURE-END */
let recoveredFromBackup = false;
function loadSession() {
  const r = qaLoadSession(localStorage, x => L.normalizeState(x), () => L.parseFountain(SAMPLE));
  recoveredFromBackup = !!r.recoveredFromBackup;
  return r;
}
/* Project identity lives in the state (logic.js mints it in
   normalizeState and carries it through every serialization). This
   guard covers state objects built without normalizeState: mint once,
   in place, so autosave / library / sync all serialize the same id. */
function ensureProjectId(st) {
  const target = st || state;
  if (target && !L.isValidProjectId(target.projectId))
    target.projectId = L.newProjectId();
  return target && target.projectId;
}
{ const s = loadSession(); state = s.state; currentPath = s.path; dirty = s.dirty; ensureP3(state);
  window.__scenaristSessionGen = s.gen || 0;
  window.__scenaristSessionLibraryId = s.libraryId || null;
  ensureProjectId(state);
  // A pre-projectId stored project just minted its identity in memory:
  // persist it now, or the next launch mints a different one and the
  // sync filename forks. (No stored project = sample: leave it alone.)
  try {
    const raw = localStorage.getItem('scenarist-project') ||
      localStorage.getItem('scenarist-project-backup');
    if (raw && state.projectId && !raw.includes(state.projectId)) persist();
  } catch (e) { /* storage unavailable: identity still stable in-session */ } }

function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
/* Escape an id for use inside a quoted attribute selector. */
function selAttr(id) { return String(id == null ? '' : id).replace(/["\\]/g, '\\$&'); }
function safeColor(v, fallback) { return qaSafeColor(v, fallback); }
/* Toast floats clear of whatever bottom bars are on screen (Write
   strip captions, board hint bar, statusbar) instead of a fixed 44px
   that parked it on the strip (headed QA). */
function positionToast() {
  const t = $('#toast'); if (!t || t.hidden) return;
  let bottom = 12;
  for (const sel of ['#statusbar', '#view-editor.active #writeStrip',
      '#view-storyboard.active .boardHintBar']) {
    const el = document.querySelector(sel);
    if (el && el.offsetParent !== null) bottom += el.getBoundingClientRect().height;
  }
  t.style.bottom = Math.min(bottom, Math.max(44, window.innerHeight - 180)) + 'px';
}
function toast(msg, isError) {
  const t = $('#toast'); t.className = isError ? 'error' : ''; t.hidden = false;
  positionToast();
  t.setAttribute('role', isError ? 'alert' : 'status');
  t.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  t.textContent = msg; // after unhiding, so the live region announces it
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 3200);
}

/* ================= P5 polish: geometry, i18n strings, welcome =================
   New UI strings live here (EN+RO parity) because logic.js i18n is owned
   elsewhere; PT() mirrors L.t's {var} substitution. */
const POLISH_STRINGS = {
en:{emptyScenes:'No scenes yet. Type INT. or EXT. in the editor to start your first slugline.',
emptyScenesThread:'No scenes in this thread yet. Assign threads in the Inspector or the Analytics arc view.',
emptyOutline:'No scenes yet. Write a slugline (INT. / EXT.) in the Editor and it will appear here for outlining.',
emptyShots:'No shots yet. Pick a scene above, describe the first shot, then Add shot.',
emptyTags:'No tagged elements yet. Tag props, cast, wardrobe and more above so production can prepare them.',
emptyDialogue:'No dialogue yet. Add a character cue (Tab from action) and a line of dialogue.',
emptyPresence:'No characters or scenes yet. Write a slugline and a character cue to build the presence grid.',
emptyChars:'No characters yet — write a character cue in the Editor and a profile card appears here.',
emptyLocs:'No locations yet — write a slugline (INT. / EXT.) and its location card appears here.',
emptyScratch:'Nothing here yet. Cut a block with Ctrl+Shift+B and it waits here instead of dying.',
emptyBeats:'No beats yet. Add beats for your story turns, link them into a chain, then convert each beat into a scene.',
emptyBeatsAct:'No beats in this act. Add one, or switch the act filter to All acts.',
emptyScheduleScenes:'No scenes yet. Write sluglines in the Editor, then drag their strips into shooting days here.',
emptyScheduleDay:'Drop strips here.',
emptyBudget:'No budget items yet. Add an item above, or use Suggest budget to seed lines from your script.',
emptyCast:'No cast called this day yet. Assign scenes with characters to this day in Schedule.',
emptyCrew:'No crew calls yet. Add crew rows with the button below.',
emptyComments:'No comments on this block yet. Write one below to leave a margin note.',
emptyThreads:'No threads yet — add one in the Corkboard header, then assign scenes to it here.',
emptySnapshots:'No snapshots yet. Save one below before a big rewrite so you can compare or restore.',
emptySearch:'Not found. Check the spelling, or turn off Regex / Case and search again.',
emptyStoryboard:'No shots yet — add shots above, then attach a frame (photo, sketch, reference still) to each.',
emptyAutoTags:'No suggestions right now. Write more action, or refresh after editing.',
emptySceneReport:'No scenes match these filters. Clear a filter to see more scenes.',
emptyDoodChars:'No characters yet. Write character cues so the day-out-of-days grid can track them.',
emptyDoodDays:'Add a shooting day to see the DOOD grid.',
emptyNoScene:'No scene selected. Write a slugline (INT. / EXT.) or pick a scene on the left.',
welcomeTitle:'Welcome to Scenarist',
welcomeBody:'A sample screenplay is open. Enter moves to the next element, Tab changes its type, and Ctrl+K finds every action. The page is yours — everything else stays out of the way.',
welcomeSample:'Keep the sample',welcomeTemplate:'Start from a template',welcomeBlank:'New blank screenplay',
welcomeShortcuts:'Shortcuts (F1)',welcomeDismiss:'Dismiss welcome',
errSave:'Save failed: {msg} Your work is still here and autosaved locally — try Save again or choose another folder.',
errOpen:'Could not open that file: {msg} Your current screenplay is untouched — check the file and try again.',
errPdf:'PDF export failed: {msg} Your screenplay is unchanged — try again, or use Print as a fallback.',
errGeneric:'{what} failed: {msg} Your work is preserved — try again in a moment.',
deleteLabel:'Delete',recovered:'Recovered your last session with unsaved changes. Nothing was lost.',
newSceneLabel:'+ New scene',screenplayTitle:'Screenplay title',hostBtn:'Host',cameraRentalPlaceholder:'Camera rental',directorPlaceholder:'Director',pendingChangeTitle:'Pending tracked change',hideInspectorTitle:'Hide inspector (Ctrl+I)',collapseNavigator:'Collapse navigator',expandNavigator:'Expand navigator',
hideInspector:'Hide inspector',modeLabel:'Mode',sectionLabel:'Section',
exportPdfTitle:'Export PDF (Ctrl+E)',paletteHintTitle:'Command palette (Ctrl+K)',
inspectorTitle:'Inspector (Ctrl+I)',navToggleTitle:'Collapse navigator (Ctrl+B)',
findLabel:'Find',replaceWithLabel:'Replace with',findNextLabel:'Find next',
replaceLabel:'Replace',replaceAllLabel:'Replace all',regexLabel:'Regex',caseLabel:'Case',
regexTitle:'Regular expression',caseTitle:'Case sensitive',closeFindLabel:'Close find bar',
closeEscTitle:'Close (Esc)',sceneLabel:'Scene',shotDescPlaceholder:'Shot description (e.g. Andrei enters)',
shotDescLabel:'Shot description',shotSizeLabel:'Shot size',cameraMoveLabel:'Camera movement',
lensPlaceholder:'Lens (35mm)',lensLabel:'Lens',lightingPlaceholder:'Lighting / sound note',
addShotLabel:'Add shot',exportShotCsvLabel:'Export Shot List CSV',breakdownLabel:'Breakdown',
categoryLabel:'Category',tagPlaceholder:'Element (e.g. pocket watch)',tagLabelLabel:'Breakdown element',
tagElementLabel:'Tag element',exportBreakdownCsvLabel:'Export Breakdown CSV',
shotListLabel:'Shot List',suggestionsLabel:'Suggestions',elementTypeLabel:'Element type',
findReplaceLabel:'Find and replace',commandPaletteLabel:'Command palette',commandsLabel:'Commands',
palettePlaceholderLabel:'Type a command, view or setting…',settingsLabel:'Settings',
foldFilters:'Filters',foldExports:'Export',foldMore:'More',foldCurrency:'Currency & rates',
tutorialReplay:'Replay tutorial',tutorialSkip:'Skip',tutorialBack:'Back',
tutorialNext:'Next',tutorialDone:'Start writing',tutorialStepOf:'Step {n} of {total}',
tut1Title:'Your projects live here',
tut1Body:'The launcher holds every project. Open one, start from a template, or try the example project pinned first.',
tut2Title:'Write with Enter and Tab',
tut2Body:'Enter moves to the next logical element — slugline, action, character, dialogue. Tab changes the element type. Formatting and pagination are automatic.',
tut3Title:'Snippets and the command palette',
tut3Body:'Ctrl+Shift+Space inserts shots, transitions and structures like CLOSE UP or MONTAGE. Ctrl+K finds every action, view and setting.',
tut4Title:'One workflow, four stages',
tut4Body:'Write, then Plan the story, Produce the shoot, and Analyze the script. The quiet line under the stages always suggests the next step.',
tut5Title:'Shot list meets storyboard',
tut5Body:'Plan shots per scene, send them to the whiteboard as C1, C2, C3 cards, add reference images and drag arrows between frames.',
tut6Title:'Coverage and Script Doctor',
tut6Body:'Coverage checks every scene for missing singles, reactions and inserts. The Doctor flags exposition, vanished characters and pacing problems — with evidence.',
tut7Title:'Export a real PDF',
tut7Body:'Ctrl+E exports a production-ready PDF with correct screenplay geometry. Fountain and FDX are in the export menu too. Happy writing!',
foldPackageFields:'Package fields',foldCallDetails:'Call sheet details',
foldProfile:'Profile details',foldVoices:'Voices',foldNewThread:'New thread',
dialogLabel:'Dialog',shortcutsLabel:'Keyboard shortcuts',closeLabel:'Close',
autosavedAt:'Autosaved locally · {time}',unsavedFileTitle:'Changes are autosaved locally, but not yet saved to a file (Ctrl+S).',savedFileTitle:'Saved to file. Local autosave is also on.',autosaveFailed:'Autosave failed (storage full?) — save to a file.',
autosavePruned:'Autosaved locally (backup pruned to free space) · {time}',
pageOf:'Page {page} of {total}',lockedSuffix:' (locked)',savedTo:'Saved: {path}',
pdfSavedTo:'PDF saved: {path}',nothingToUndo:'Nothing to undo.',nothingToRedo:'Nothing to redo.',
recoveredBackup:'Your saved project was damaged, so the backup copy was restored. Nothing else was lost.',
pasteBlocks:'Pasted {count} blocks as screenplay elements.',
pasteTitleAdopted:'Title set from paste: {title}.',pasteAuthorAdopted:'Author set from paste: {author}.',
pasteTitleKept:'Pasted title “{title}” was not applied (current title kept).',
pasteAuthorKept:'Pasted author “{author}” was not applied (current author kept).',
dualNeedBlock:'Dual dialogue: put the cursor in a character or dialogue block first.',
dualNeedSecond:'Dual dialogue needs a second character right after this one.',
pageSizeToast:'Page size: {size}.',clickBlockFirst:'Click in a block first.',
dictAdded:'Added to dictionary: {word}',sceneOrderUpdated:'Scene order updated in the script.',
writeSceneFirst:'Write a scene first (INT. / EXT.).',shotAdded:'Shot added.',elementTagged:'Element tagged.',
movedScratch:'Moved to Scratchpad. Restore it from the Scratchpad tab.',restoredScratch:'Restored from Scratchpad.',
typewriterOn:'Typewriter scrolling on — caret stays centered.',typewriterOff:'Typewriter scrolling off.',
replacedCount:'Replaced {count} occurrence(s).',matchesCountLabel:'{count} match(es) in script.',
notFoundLabel:'Not found.',titlePageSaved:'Title page saved. It is included in Print/PDF.',
snapshotSaved:'Snapshot saved: {label}',snapshotRestored:'Snapshot restored: {label}',
backupSaved:'Project backup saved: {path}',docxImportUnsupported:'DOCX import is not supported. Export DOCX from Scenarist, or import Fountain/FDX/Highland/Celtx/Fade In/HTML.',
foreignImportUnavailable:'Foreign import is not available in this build.',
binaryReadFailed:'Could not read that file as binary for import.',unsupportedFileType:'That file type is not a screenplay Scenarist can open.',
importedToast:'Imported ({format}): {path}',openedToast:'Opened: {path}',
openDesktopOnly:'Opening files works in the desktop program.',
pdfDesktopOnly:'PDF export works in the desktop program. Use Print here.',
pdfDesktopPrint:'PDF export works in the desktop program. Printing instead.',
newScreenplayToast:'New screenplay.',desktopOnly:'Desktop program only.',
syncDesktopOnly:'Sync works in the desktop program.',syncTooLarge:'Remote sync file is too large (>64 MB) — sync stopped, nothing overwritten.',
pagesUnlocked:'Page numbers unlocked.',pagesLocked:'Page numbers locked at {total} pages. New material gets A-pages (e.g. 12A); deleted pages show as OMITTED.',
scenesUnlocked:'Scene numbers unlocked.',scenesLocked:'Scene numbers locked ({total} scenes). New scenes get A-numbers.',
unlockPagesConfirm:'Unlock page numbers? Pages will renumber normally again.',
unlockScenesConfirm:'Unlock scene numbers? Scenes will renumber normally again.',
nameThreadFirst:'Name the thread first.',
threadAdded:'Thread added: {name}. Assign it to scenes in the Inspector or Analytics arc view.',
deleteThreadConfirm:'Delete thread “{name}”? Scenes keep everything else.',
commentFirst:'Write the comment first.',commentAdded:'Comment added.',replyAdded:'Reply added.',
linkModeToast:'Link mode: click the source beat, then the target beat. Esc cancels.',
beatsLinked:'Beats linked.',beatSaved:'Beat saved.',beatDeleted:'Beat deleted.',
beatSceneCreated:'Scene {scene} created at the end of the script from beat “{title}”. Rename the slugline in the Editor.',
attachDesktopOnly:'Attaching images works in the desktop program.',
imageTooBig:'Image is {mb} MB — over the 3 MB limit. Resize/compress it first; big images bloat the project file.',
imageAttachConfirm:'Image is {mb} MB. It is stored inside the project. Attach anyway?',
imageAttached:'Storyboard image attached to shot {shot}.',imageAttachFailed:'Could not attach image: {msg}',
tagsAccepted:'Accepted {count} tag suggestion(s).',taggedToast:'Tagged: {label} ({category}).',
thesaurusSelectFirst:'Click in the script and select a word first, then Thesaurus (Ctrl+Shift+T).',
thesaurusSingleWord:'Select a single word for the thesaurus.',
thesaurusReplaced:'Replaced “{word}” with “{syn}”.',
docxUnavailable:'DOCX export is not available in this build.',docxSaved:'DOCX saved: {path}',
rtfUnavailable:'RTF export is not available in this build.',
syncPackageFailed:'Sync package failed: {msg}',collabHostFailed:'Collab host failed: {msg}',
collabCodeFormat:'Session code must look like 192.168.1.10:47821',
collabJoinFailed:'Could not join session {code}',updateCheckFailed:'Update check failed: {msg}',
downloadFailed:'Download failed: {msg}',selectTextFirst:'Select text in the editor first.',
cursorBlockFirst:'Put the cursor in a block first.',
changesAccepted:'Change(s) accepted.',changesRejected:'Change(s) rejected.',
trackOnToast:'Track changes ON. Edits, inserts and deletes are recorded for accept/reject.',
trackOffToast:'Track changes off. Pending changes stay in the Inspector until accepted/rejected.',
unsavedConfirm:'You have unsaved changes. Save them first? (Cancel = discard and continue)',
snapshotRestoreConfirm:'Restore “{label}”? Current version stays in Undo and autosave backup.',
removeDayConfirm:'Remove “{label}”? Its scenes go back to Unassigned.',
outlineLabel:'Outline',noCharacters:'no characters',synopsisPlaceholder:'Synopsis…',
noSynopsisCard:'No synopsis — add one in the Inspector or Outline.',sceneWord:'SCENE',
shotWord:'Shot',imageWord:'Image',descriptionWord:'Description',sizeWord:'Size',
movementWord:'Movement',notesWord:'Notes',replaceWord:'Replace',attachImage:'Attach image',
removeImage:'Remove image',orphanTags:'{count} tag(s) belong to deleted scenes.',
characterWord:'Character',totalWord:'Total',pagesMinutes:'pages ≈ minutes',scenesWord:'scenes',
dialogueLines:'dialogue lines',shotsInList:'shots in shot list',dialogueByCharacter:'Dialogue by character (words)',
pacingLabel:'Pacing',actionWord:'Action',dialogueWord:'Dialogue',dialogueShare:'Dialogue share',
wordsWord:'words',presenceLabel:'Character scene presence',
exportCharCsv:'Export character report CSV',exportLocCsv:'Export location report CSV',
charBible:'Character Bible',charBibleNote:'Auto-created from your script. Profiles are saved in the project backup (.json).',
locBible:'Location Bible',locBibleNote:'Auto-created from sluglines.',scenesColon:'Scenes:',
ageLabel:'Age',genderLabel:'Gender (for Bechdel tracker — e.g. woman)',pronounsLabel:'Pronouns (e.g. she/her)',
bioLabel:'Biography',objectiveLabel:'Objective',flawLabel:'Fatal flaw',actorLabel:'Actor',
viewScenes:'View scenes',extractDialogue:'Extract dialogue',visualDesc:'Visual description',
techRestrictions:'Technical restrictions',noScenesYetToast:'{name} has no scenes yet.',
appearsInScenes:'{name} appears in scene(s): {scenes}',allDialogue:'{name} — all dialogue ({count} lines)',
dialogueTitle:'{name} — dialogue',saveTxt:'Save as .txt',
scratchTitle:'Scratchpad / Boneyard',
scratchNote:'Cut lines live here instead of dying. Move a block here with Ctrl+Shift+B or the Inspector button; restore inserts it after the current block.',
emptyWord:'(empty)',restoreWord:'Restore',
compareVersionsLabel:'Compare versions',changedBlocks:'{changed} changed block(s), {same} unchanged.',
noDifferences:'No differences.',
titlePageLabel:'Title page',titleWord:'Title',authorWord:'Author',yourNamePlaceholder:'Your Name',contactLabel:'Contact',
contactPlaceholder:'email / phone',draftDateLabel:'Draft date',draftDatePlaceholder:'e.g. 21 December 2026',
copyrightLabel:'Copyright',copyrightPlaceholder:'e.g. (c) 2026',saveTitlePage:'Save title page',cancelWord:'Cancel',
snapshotsLabel:'Snapshots',snapshotsNote:'Frozen copies of the whole project, stored inside it (max 20).',
compareWord:'Compare',newSnapshotLabel:'New snapshot label',snapshotPlaceholder:'e.g. Before Act II rewrite',
saveSnapshot:'Save snapshot',snapshotWord:'Snapshot',currentVersionLabel:'Current version',
documentLabel:'Document',pageSizeLabel:'Page size',usLetter:'US Letter',
autoContdLabel:"Auto (CONT'D) for repeated speaker",typewriterLabel:'Typewriter scrolling',
paragraphFocus:'Paragraph focus',headerTextLabel:'Header text (editor + PDF)',headerPlaceholder:'e.g. DRAFT 2',
pageNumbersLabel:'Page numbers',pageNumStandard:'12. (standard)',noneWord:'None',
watermarkOnLabel:'Watermark on pages + PDF',watermarkTextLabel:'Watermark text',
showSceneNumbersLabel:'Show scene numbers',revisionModeLabel:'Revision mode',revisionColorLabel:'Revision color',
inlineNotes:'Inline notes [[...]]: {count} (hidden from print/PDF)',
insertNoteBtn:'Insert note in current block',moveScratchBtn:'Move current block to Scratchpad',
customDict:'Custom dictionary',noCustomWords:'No custom words yet.',
addWordLabel:'Add word (names, places)',dictPlaceholder:'e.g. Bacau',addDictBtn:'Add to dictionary',
removeWord:'Remove',revisionOnToast:'Revision mode on ({color}). Changed lines get *.',
revisionOffToast:'Revision mode off.',synopsisLabel:'Synopsis',synopsisScenePlaceholder:'What happens in this scene?',
colorThreadLabel:'Color / story thread',statusLabel:'Status',charactersInScene:'Characters in scene',
pageWord:'page',blocksWord:'blocks',statusDraft:'Draft',statusRevised:'Revised',statusLocked:'Locked',
colorOrange:'Orange',colorBlue:'Blue',colorGreen:'Green',colorPink:'Pink',colorYellow:'Yellow',
colorPurple:'Purple',colorRed:'Red',
lockingReview:'Locking & review',yourNameComments:'Your name (comments / tracked changes)',
trackChangesLabel:'Track changes',coloredRevLabel:'Colored revision pages',
includeCommentsLabel:'Include comments in PDF/print',showChangesLabel:'Show tracked changes in PDF/print',
pagesColon:'Pages:',sceneNumbersColon:'Scene numbers:',lockedWord:'locked',notLocked:'not locked',
atWord:'at',scenesParen:'({total} scenes)',unlockPages:'Unlock pages',lockPagesLabel:'Lock pages',
unlockSceneNumbers:'Unlock scene numbers',lockSceneNumbers:'Lock scene numbers',
exportEllipsis:'Export…',thesaurusLabel:'Thesaurus',
storyThreads:'Story threads',commentsLabel:'Comments',onCurrentBlock:'On current block:',
noneWordLower:'none',resolvedWord:'resolved',reopenWord:'Reopen',resolveWord:'Resolve',replyWord:'Reply',
addCommentPlaceholder:'Add a margin comment…',addCommentBtn:'Add comment',
trackedChangesCount:'Tracked changes ({count})',acceptWord:'Accept',rejectWord:'Reject',
acceptAll:'Accept all',rejectAll:'Reject all',
noPendingChanges:'No pending changes.',turnOnTrack:' Turn on Track changes (top bar or Document below) to record edits.',
replyTitle:'Reply to comment',yourReply:'Your reply',addReply:'Add reply',
allScenes:'All scenes',filterThreadLabel:'Filter by thread',newThreadPlaceholder:'New thread (e.g. A-story)',
newThreadNameLabel:'New thread name',threadColorLabel:'Thread color',addThread:'Add thread',
deleteThread:'Delete this thread',printCardsLabel:'Print cards',exportCardsPdf:'Export cards PDF',
beatBoardLabel:'Beat board',addBeat:'+ Add beat',linkBeats:'Link beats',
clickSourceBeat:'Click the source beat…',clickTargetBeat:'Now click the target beat…',
actLabel:'Act',allActs:'All acts',resetView:'Reset view',
beatHint:'Drag cards to arrange · drag background to pan · mouse wheel zooms · click a card to edit / convert to scene',
untitledBeat:'Untitled beat',editBeat:'Edit beat',beatTitleLabel:'Title',beatSynopsisLabel:'Synopsis',
beatActPlaceholder:'Act I / Act II / Act III',colorLabel:'Color',linksTo:'Links to',removeLink:'Remove link',
saveBeat:'Save beat',convertScene:'Convert to scene',deleteBeat:'Delete beat',newBeat:'New beat',
scheduleTitle:'Shooting schedule',
scheduleNote:'Drag scene strips between days. Strip color: yellow INT day · blue INT night · green EXT day · purple EXT night.',
addShootingDay:'+ Add shooting day',exportScheduleCsvLabel:'Export schedule CSV',
printScheduleLabel:'Print schedule',exportSchedulePdf:'Export schedule PDF',unassignedLabel:'Unassigned',
dayLabelWord:'Day',removeDay:'Remove day',dayLabelAria:'Day label',shootDateAria:'Shoot date',
scenesPagesMeta:'{count} scene(s) · {pages} pages',doodTitle:'Day out of days (DOOD)',daysWord:'Days',
storyboardLabel:'Storyboard',printStoryboardLabel:'Print storyboard',exportStoryboardPdf:'Export storyboard PDF',
writeStripScene:'Scene',writeStripAll:'All frames',writeStripFrames:'{count} frames',
writeStripAdd:'Add frame',writeStripEmpty:'No frames yet for this scene.',
writeStripEmptyAll:'No storyboard frames yet.',
writeStripCollapse:'Collapse storyboard strip',writeStripExpand:'Expand storyboard strip',
writeStripOpenBoard:'Open in storyboard (double-click)',writeStripOpenShort:'Storyboard ↗',boardTransitionHint:'Synced from the script transition — editing writes back.',
writeStripMin:'{minutes} min',helpWriteStrip:'Storyboard frame strip at the bottom of Write',
autoSceneCards:'Auto-add scenes to board',boardOrphan:'Scene deleted — frame kept',
noFrameYet:'No frame yet',replaceImage:'Replace image',removeWordBtn:'Remove',
autoTagTitle:'Auto-tag suggestions',
autoTagNote:'Elements spotted in your action lines. Nothing is tagged until you accept it.',
refreshSuggestions:'Refresh suggestions',acceptAllCount:'Accept all ({count})',sceneColon:'Scene',
sceneReportTitle:'Scene report',locationLabel:'Location',containsPlaceholder:'contains…',
anyWord:'Any',threadWord:'Thread',statusWord:'Status',scenesMatch:'{count} scene(s) match.',
exportCsvLabel:'Export CSV',exportTxtLabel:'Export TXT',exportPdfLabel:'Export PDF',
arcTitle:'Story arc timeline (threads × scenes)',readabilityTitle:'Readability',bechdelTitle:'Bechdel tracker',
noThreadsArc:'No story threads yet — add them in the Corkboard header, then click cells here to assign scenes.',
noScenesShort:'No scenes yet.',threadWordCap:'Thread',clickRemoveFrom:'Click to remove from {name}',
clickAddTo:'Click to add to {name}',jumpTo:'Jump to',
readabilityUnavailable:'Readability analysis is not available in this build.',
readabilityFailed:'Readability failed: {msg}',nothingAnalyse:'Nothing to analyse yet.',
adverbsLabel:'Adverbs',per1000:'per 1,000 words',noneFlagged:'None flagged.',
nothingFlaggedClean:'Nothing flagged. Clean writing.',wordsCount:'{count} words',
bechdelNote:'Per scene: two women, who talk to each other, about something besides a man. Women are detected from the Gender field in the Bible — open Bible to set it. Tick boxes to override manually.',
openBible:'open Bible',scenesPass:'{passed} / {total} scene(s) pass.',womenInScene:'Women in scene:',
noneDetected:'none detected',twoWomen:'Two women',theyTalk:'They talk',notAboutMan:'Not about a man',passWord:'PASS',
thesaurusTitle:'Thesaurus — “{word}”',clickSynonym:'Click a synonym to replace the selected word.',
noSynonyms:'No synonyms in the built-in list for “{word}”. Try a more common word.',
exportTitle:'Export — {title}',exportFormatLabel:'Format',includeTitlePageLabel:'Include title page',exportSummaryLabel:'Summary',exportNowLabel:'Export',writtenByLabel:'Written by',htmlLabel:'HTML',exportPagesScenes:'{pages} pages \u00b7 {scenes} scenes \u00b7 {file}',exportBtn:'Export',
exportPdfDesc:'{file} · paginated, locked numbers, revision color',
exportFountainDesc:'{file} · plain-text screenplay standard',
exportFdxDesc:'{file} · for Final Draft / Fade In / WriterDuet',
exportDocxDesc:'{file} · for producers / readers',exportRtfDesc:'{file} · opens in any word processor',
exportJsonDesc:'{file} · everything: beats, schedule, comments, images',
projectBackupLabel:'Project backup (.json)',plainTextLabel:'Plain text',scenaristProjectLabel:'Scenarist project (.scenarist) — share everything',scenaristShared:'Project shared: {path}',
reportsTitle:'Reports',zoomInLabel:'Zoom in',zoomOutLabel:'Zoom out',
helpNextElement:'Next logical element (slugline → action → character → dialogue)',
helpTab:'Change current element type',
helpCtrlNums:'Slugline / Action / Character / Parenthetical / Dialogue / Transition / Shot',
helpFile:'New / Open / Save (Ctrl+Shift+S = Save As)',helpFind:'Find & replace',
helpPalette:'Command palette — every action, view and setting',
helpPanels:'Inspector / scene navigator',
helpEsc:'Leave the editor for the mode tabs; close suggestions / Zen / dialogs / link mode; back to the editor (Write)',
helpUndo:'Undo / Redo',helpZen:'Zen mode',helpFocus:'Paragraph focus',helpDual:'Dual dialogue toggle',
helpPdf:'Export PDF (real .pdf file)',helpScratch:'Move current block to Scratchpad',
helpPrint:'Print / Export PDF',helpThesaurus:'Thesaurus for the selected word',
helpRegions:'Move between regions (mode tabs, scenes, editor, inspector, status bar)',
helpPara1:'Type INT. or EXT. in an action paragraph to turn it into a slugline. Character and slugline suggestions come from your script (arrow keys + Enter).',
helpPara2:'Beats: drag cards, pan by dragging the background, zoom with the mouse wheel, link beats into a story chain, convert a beat into a scene. Schedule: drag scene strips between shooting days. Locking: Inspector → Document locks page and scene numbers so new material gets A-pages / A-scenes instead of renumbering production. Comments & track changes live in the Inspector; both are off/clean in PDF unless you switch them on there. Import supports Fountain, FDX, Highland, Celtx, Fade In and HTML; export adds DOCX and RTF.',
stageWritePurpose:'Write the pages.',stagePlanPurpose:'Shape the story before you shoot it.',
stageProducePurpose:'Plan the shoot: shots, breakdown, days, money.',
stageAnalyzePurpose:'Check the draft before anyone else reads it.',
progWrite:'{scenes} scenes · {pages} pages',
progPlan:'{beats} beats · {synopses}/{scenes} synopses · {threads} threads',
progProduce:'{shots} shots · {tags} tags · {days} days · {budget}',
progAnalyze:'{share}% dialogue · {flags} readability flags',
nextStepLabel:'Next',nextDismiss:'Dismiss this suggestion',
next_writeScene:'Write your first scene',next_planOutline:'Outline the scenes in Plan',
next_produceShots:'Plan shots in Produce',next_produceBreakdown:'Tag the breakdown in Produce',
next_produceSchedule:'Schedule the shoot',next_produceBudget:'Build the budget',
next_produceCallSheet:'Make the first call sheet',next_analyzeReports:'Check the draft in Analyze',
next_exportPdf:'Export the PDF',
homeLabel:'Home',skipToEditor:'Skip to editor',startTitle:'Scenarist',startContinue:'Continue',
startContinueMeta:'{scenes} scenes · {pages} pages',startRecent:'Recent projects',
startNoRecent:'No recent projects yet.',startClose:'Back to the editor',
startHint:'Ctrl+K finds every action. The page comes first.',
launcherSubtitle:'Project library',launcherNew:'New Project',launcherOpen:'Open',
launcherImport:'Import',launcherSearch:'Search projects…',launcherSortRecent:'Recent first',
launcherSortName:'Name A–Z',launcherGrid:'Grid view',launcherList:'List view',
launcherContinue:'Continue',launcherBack:'Back to editor',launcherBlank:'Blank screenplay',
launcherBlankDesc:'One slugline and a blank page. No structure imposed.',
launcherExampleBadge:'Example',exampleDeleted:'Example removed. Restore it anytime in Settings.',exampleRestore:'Restore example project',exampleRestored:'Example project restored.',launcherPinned:'Pinned',launcherModified:'Modified {date}',
launcherStats:'{scenes} scenes · {pages} pages · {shots} shots',
launcherCoverage:'coverage {score}/100',launcherNoCoverage:'no coverage yet',
launcherOpenCard:'Open',launcherDuplicate:'Duplicate',launcherRename:'Rename',
launcherDelete:'Delete',launcherInfo:'Info',launcherCopySuffix:' copy',
launcherDeleteConfirm:'Delete “{name}” from the library? The project file on disk is not touched.',
launcherDeleted:'Project removed from the library.',launcherDuplicated:'Duplicated as “{name}”.',
launcherRenamed:'Renamed to “{name}”.',launcherRenameTitle:'Rename project',
launcherNameLabel:'Project name',launcherEmpty:'No projects in your library yet.',
launcherEmptyHint:'Create a new project, open a screenplay, or explore the example.',
launcherNoResults:'No projects match “{query}”.',
launcherInfoCreated:'Created {date}',launcherInfoFile:'File: {path}',
launcherInfoLibraryOnly:'Stored in the local library (no file yet)',
launcherInfoTemplate:'Format: {template}',launcherCurrent:'Current project',
launcherChooseTemplate:'Choose a starting point',launcherImported:'Imported into the library.',
launcherSavedLibrary:'Saved to the project library.',launcherUnsaved:'Unsaved changes',
splashTagline:'Write. Plan. Produce. Analyze.',
acceptLabel:'Accept',dismissLabel:'Dismiss',yesWord:'Yes',noWord:'No',
sev_high:'High',sev_medium:'Medium',sev_low:'Low',
coverageFilmScore:'film coverage',coverageGaps:'{count} gaps ({high} high, {medium} medium, {low} low)',
coverageAcceptAll:'Accept all suggested shots',coverageAllAdded:'Suggested shots added to the shot list.',
coverageRestoreDismissed:'Restore dismissed ({count})',
coverageNote:'Master, singles per speaker, reaction, prop inserts and establishing — checked against your shot list. Name subjects in shot descriptions (“MCU single on ANA”) so coverage can see them. Dismissed gaps stay out of the list; the score does not change.',
coverageSceneMeta:'Speakers: {speakers} · {beats} action beats · props: {props} · {shots} shots planned',
coverageNewLocation:'new location',coverageSuggested:'Suggested',coverageFull:'Fully covered.',
coverageEmpty:'Empty scene (heading only) — nothing to cover.',coverageOmitted:'Omitted scene — not scored.',
coverageShotAdded:'Shot {shot} added to the shot list.',
doctorFindings:'{count} findings ({high} high, {medium} medium, {low} low)',
doctorMethod:'Local rule-based heuristics — no external LLM. Each finding quotes its evidence; patterns can false-positive on deliberate choices. You decide. Click a finding to jump to it.',
doctorStats:'{scenes} scenes · {lines} dialogue lines · {dialogue} dialogue words · {action} action words',
doctorProtagonist:'Protagonist {name}: {share}% of dialogue, present in {present}/{scenes} scenes, {questions} questions vs {statements} statements.',
doctorNoFindings:'No findings. That means no heuristic fired — not that the script is finished.',
doctorThresholds:'Thresholds',doctorThresholdsNote:'Script Doctor thresholds (blank = default)',
doctorThExposition:'Exposition ratio',doctorThLongLine:'Long line (words)',doctorThLocationRun:'Same-location run',doctorThAbsence:'Absence gap (scenes)',
narratorLabel:'Narrator',tableReadMeta:'{cues} cues · about {time}',
tableReadPlay:'Play table read',tableReadPause:'Pause',tableReadResume:'Resume',tableReadStop:'Stop',
tableReadExport:'Export reading script (.txt)',tableReadDone:'Table read finished.',
tableReadEmpty:'Nothing to read yet — write a scene first.',
tableReadNote:'Voices come from your operating system; pitch and rate keep characters apart even with one system voice. Click a cue to start there.',
tableReadNoTts:'No speech synthesis on this system: cues will highlight in time instead of speaking. Export the reading script for a live read.',
tableReadVoices:'Voices',tableReadVoice:'Voice',tableReadDefaultVoice:'System default',
tableReadPitch:'Pitch',tableReadRate:'Rate',tableReadSpeaking:'speaks about {time}',
tableReadCues:'Cues',
continuityMeta:'{warnings} warnings · {subjects} tracked subjects',
continuityNote:'Breakdown tags mark presence; your state annotations say what condition a prop, costume or character is in. A note explains a change and silences its warning.',
continuityKind:'Kind',contKind_prop:'Prop',contKind_wardrobe:'Wardrobe',contKind_character:'Character',contKind_makeup:'Makeup/Hair',
continuitySubject:'Subject',continuitySubjectPlaceholder:'pocket watch / ANA — red coat',
continuityState:'State',continuityStatePlaceholder:'loaded, in pocket / wet',
continuityNotePlaceholder:'Why it changed (optional)',continuityAdd:'Add annotation',continuityAdded:'Continuity annotation added.',
continuityWarnings:'Warnings',continuityClean:'No continuity warnings.',
continuityTimelines:'Timelines',continuityPresentNoState:'present, no state note',
continuityAbsent:'Absent in scene(s): {scenes}',
continuityEmpty:'Tag props, wardrobe or makeup in Breakdown, or add a state annotation above.',
continuityAnnotations:'Your annotations',
packageComplete:'of required items',packageOverall:'overall',
packageExportZip:'Export package (.zip)',packageIndexMd:'Index (.md)',packageIndexHtml:'Index (.html)',
packageProfile:'Package profile',packageProfile_festival:'Festival',packageProfile_cnc:'CNC',packageProfile_sales:'Sales',
packageNote:'Completeness counts required items for the chosen profile. The zip bundles the index, script PDF + Fountain + FDX, and breakdown / shot list / schedule / budget CSVs when they exist.',
packageDirector:'Director',packageContact:'Contact email',packageLanguage:'Language',packageCountry:'Country',
packageLogline:'Logline',packageSynopsis:'Synopsis',packageTreatment:'Treatment',packageStatement:'Director statement',
packageRuntime:'Runtime (min, blank = pages)',packageStills:'Stills count',packageSubtitles:'Subtitles (comma list)',
packagePoster:'Poster / key art ready',packageSaveFields:'Save package fields',packageFieldsSaved:'Package fields saved.',
packageWarnings:'Warnings',packageChecklist:'Checklist',packageItem:'Item',packageRequired:'Required',packageDetail:'Detail',
packageZipSaved:'Package saved: {path}',packagePdfSkipped:'(PDF could not be rendered into the zip; export it separately.)',
next_produceCoverage:'Check coverage in Produce',next_analyzeDoctor:'Run the Script Doctor',
progProduceCoverage:'coverage {score}/100',progAnalyzeDoctor:'{count} doctor findings',
emptyBoard:'Empty board. Double-click anywhere to drop frame C1, or send shots here from the shot list.',
boardHint:'Double-click: new frame · drag the dot on a card edge onto another card: arrow · paste/drop an image onto a card',
boardPick:'Storyboard board',boardNameLabel:'Board name',boardNameDefault:'Storyboard {n}',
boardNew:'New board',boardDelete:'Delete board',boardDeleteConfirm:'Delete board “{name}” with all its frames and arrows?',
boardAddCard:'Add frame',boardFromShots:'From shot list',boardGrid:'Grid',boardGrid2Rows:'Grid · 2 rows',boardChain:'Chain in order',
boardClearArrows:'Clear arrows',boardSnap:'Snap',boardCardSize:'Card size',boardFit:'Fit',boardMore:'Board options',
boardCardAdded:'Frame {code} on the board.',boardFromShotsDone:'{cards} frame(s) on the board, {arrows} arrow(s) chained.',
boardNoShots:'No shots yet — add shots in Production first.',
boardSendShot:'Send this shot to the storyboard board',boardSendShotShort:'Board',
boardCodeLabel:'Frame code (C1, C2…)',boardDupCode:'This code is used by another frame on the board.',
boardAddImage:'Add reference image',boardImageAdded:'Reference image on {code}.',
boardImageType:'Only PNG, JPEG or WebP images.',boardImageTooBig:'Image is too large even after downscaling.',
boardDescPlaceholder:'What happens in this frame…',boardDragArrow:'Drag onto another frame to connect',
boardArrowLabel:'Arrow label',boardArrowLabelPlaceholder:'Cut / Match cut / Camera move…',
boardArrowStyle:'Arrow style',boardSolid:'Solid',boardDashed:'Dashed',boardDeleteArrow:'Delete arrow',
boardArrowAdded:'{from} → {to} connected.',boardArrowExists:'That arrow already exists.',
boardNoScene:'No scene',boardLinked:'Linked to shot list',boardLinkedHint:'Linked to the shot list — edits sync both ways.',
boardCreateShot:'Create shot from frame',boardShotCreated:'Shot created from {code}.',
boardDuplicate:'Duplicate frame',boardSelectedCount:'{count} frames selected',
accentLabel:'Accent color',updManualDownload:'Download manually',updAttemptedNote:'Silent update was already tried for this version. Use manual download if it did not install.',accentCustom:'Custom',boardModeFrames:'Frames',boardModeScript:'Script blocks',boardScriptHint:'Build the whole script here: add blocks, edit text, drag to reorder — order here is script order, synced both ways.',boardAddBlock:'Add block',boardBlockKind_sceneHeading:'Scene',boardBlockKind_action:'Action',boardBlockKind_character:'Character',boardBlockKind_dialogue:'Dialogue',boardBlockKind_parenthetical:'Parenthetical',boardBlockKind_transition:'Transition',boardBlockKind_shot:'Shot',boardBlockKind_section:'Section',boardBlockKind_centered:'Centered',boardBlockKind_general:'General',boardBlockKind_lyric:'Lyric',boardBlockKind_synopsis:'Synopsis',boardBlockMoveL:'Move earlier',boardBlockMoveR:'Move later',boardBlockDelete:'Delete block',boardBlockText:'Block text',boardScriptEmpty:'No script blocks yet. Add a Scene block to start building the script from the board.',boardPreview:'Live script preview',boardKeysHint:'Enter = next block · Tab = change kind · Ctrl+Enter = new scene · Delete = delete focused block',
boardPngFailed:'Could not render the board PNG.',
sbExportTitle:'Export storyboard',sbExportNote:'Frames follow the arrow chain, then board position. CSV/JSON always include every field.',
sbFormat:'Format',sbFmtPdf:'PDF grid',sbFmtPng:'PNG contact sheet',
sbScope:'Scope',sbScopeCurrent:'Current board ({name})',sbScopeAll:'All boards',sbScopeScenes:'Selected scenes…',
sbPickScenes:'Scenes to include',sbOrientation:'Orientation',sbLandscape:'Landscape',sbPortrait:'Portrait',
sbPerRow:'Frames per row',sbInclude:'Include under each frame',
sbIncCode:'Frame code',sbIncDesc:'Description',sbIncSize:'Shot size',sbIncLens:'Lens',sbIncScene:'Scene',sbIncArrow:'Arrow order',
sbFramesCount:'{count} frame(s)',sbPagesCount:'{count} page(s)',
sbExportEmpty:'No frames in this selection — add frames or pick another scope.',
sbPickSceneFirst:'Pick at least one scene first.',
sbExportFailed:'Storyboard export failed: {msg}',
snippetTitle:'Writing starter',snippetSearch:'Search snippets — close up, montage, V.O.…',
snippetAll:'All',snippetCat_shots:'Shots',snippetCat_dialogue:'Dialogue',
snippetCat_transitions:'Transitions',snippetCat_structures:'Structures',snippetCat_custom:'Custom',
snippetEmpty:'No snippet matches. Try “close”, “montage” or “cut”.',
snippetHint:'Enter inserts at the caret · placeholder text stays selected · one Undo removes it',
snippetNewCustom:'New custom snippet',snippetEditCustom:'Edit',snippetDeleteCustom:'Delete',
snippetCustomName:'Snippet name',snippetCustomCat:'Category',snippetCustomBlocks:'Blocks, one per line as kind: text',
snippetCustomBlocksHint:'Kinds: sceneHeading, action, character, parenthetical, dialogue, transition, shot, centered, section. Wrap the placeholder in [brackets] to select it after inserting.',
snippetCustomSave:'Save snippet',snippetCustomSaved:'Custom snippet saved: {name}',
snippetCustomDeleted:'Custom snippet deleted.',snippetNameFirst:'Name the snippet first.',
snippetBlocksFirst:'Add at least one block line (kind: text).',
snippetInserted:'Inserted: {name}',snippetSluglineBtn:'Slugline builder…',
sluglineTitle:'Slugline builder',sluglineIntExt:'INT / EXT',sluglineLocation:'Location',
sluglineSublocation:'Sublocation (optional)',sluglineTime:'Time of day',
sluglinePreview:'Preview',sluglineInsert:'Insert slugline',
sluglineTimeHint:'Romanian times work too (ZI, NOAPTE, DIMINEAȚĂ…) — the slugline is written in English convention.',
cueExtensionLabel:'Cue extension',
shotTplTitle:'Shot templates',shotTplApply:'Apply template',shotTplBoard:'Also create board cards',
shotTplApplied:'{count} shots added from template {name}.',
shotTplSaveSelected:'Save selected as template',shotTplNamePrompt:'Template name',
shotTplSaved:'Shot template saved: {name}',shotTplSelectFirst:'Tick at least one shot first.',
shotTplDelete:'Delete template',shotTplDeleted:'Shot template deleted.',
shotTplCustomSuffix:'(custom)',shotStatusLabel:'Status',
shotStatus_planned:'Planned',shotStatus_shot:'Shot',shotStatus_approved:'Approved',shotStatus_omit:'Omit',
shotFilterStatus:'Filter by status',shotFilterScene:'Filter by scene',shotFilterAll:'All',
shotTakesLabel:'Takes',shotCircledLabel:'Circled take',shotTakeNotesLabel:'Take notes',
shotContinuityLabel:'Continuity note',shotSetupLabel:'Setup',shotEstSetupLabel:'Est. setup (min)',
shotEstShootLabel:'Est. shoot (min)',shotPrevLabel:'Prev shot',shotNextLabel:'Next shot',
shotDetailsLabel:'Details',shotSelectLabel:'Select shot',
shotTotalsLine:'{shots} shots · {minutes} min planned · {takes} takes',
shotSceneMinutes:'{minutes} min shots',shotDayMinutes:'shots {minutes} min',
shotNoneFiltered:'No shots match these filters.',
exampleOpen:'Open example project',exampleReset:'Reset example project',
exampleMeta:'Complete short film: 7 scenes, beats, shot list, storyboard, schedule, budget',
exampleOpened:'Example project opened as a copy — edit freely, Reset restores it.',
exampleResetDone:'Example project reset to the original.',
exampleResetConfirm:'Reset the example project? Your edits to this copy are replaced (Undo can bring them back).',
helpSnippets:'Writing starter — snippet picker (also “/” in an empty block)',
helpSlugline:'Slugline builder / cue extensions live in the snippet picker and element picker',
},
ro:{emptyScenes:'Nicio scenă încă. Scrie INT. sau EXT. în editor pentru prima ta scenă.',
emptyScenesThread:'Nicio scenă în acest fir încă. Atribuie fire din Inspector sau din vederea arc din Analiză.',
emptyOutline:'Nicio scenă încă. Scrie un slugline (INT. / EXT.) în Editor și va apărea aici pentru structură.',
emptyShots:'Niciun cadru încă. Alege o scenă mai sus, descrie primul cadru, apoi Adaugă cadru.',
emptyTags:'Niciun element etichetat încă. Etichetează recuzită, distribuție, costume și altele mai sus, ca producția să le pregătească.',
emptyDialogue:'Niciun dialog încă. Adaugă un personaj (Tab din acțiune) și o replică.',
emptyPresence:'Niciun personaj sau scenă încă. Scrie un slugline și un personaj pentru grila de prezență.',
emptyChars:'Niciun personaj încă — scrie un personaj în Editor și fișa lui apare aici.',
emptyLocs:'Nicio locație încă — scrie un slugline (INT. / EXT.) și fișa locației apare aici.',
emptyScratch:'Nimic aici încă. Taie un bloc cu Ctrl+Shift+B și te așteaptă aici în loc să dispară.',
emptyBeats:'Niciun beat încă. Adaugă beaturi pentru cotiturile poveștii, leagă-le într-un lanț, apoi transformă fiecare beat în scenă.',
emptyBeatsAct:'Niciun beat în acest act. Adaugă unul sau comută filtrul pe Toate actele.',
emptyScheduleScenes:'Nicio scenă încă. Scrie slugline-uri în Editor, apoi trage benzile lor în zilele de filmare aici.',
emptyScheduleDay:'Trage benzile aici.',
emptyBudget:'Niciun element de buget încă. Adaugă unul mai sus sau folosește Sugerează buget pentru linii din scenariu.',
emptyCast:'Niciun actor chemat în această zi încă. Atribuie scene cu personaje acestei zile în Program.',
emptyCrew:'Nicio chemare de echipă încă. Adaugă rânduri de echipă cu butonul de mai jos.',
emptyComments:'Niciun comentariu pe acest bloc încă. Scrie unul mai jos ca notă în margine.',
emptyThreads:'Niciun fir încă — adaugă unul în antetul Corkboard, apoi atribuie scene aici.',
emptySnapshots:'Niciun instantaneu încă. Salvează unul mai jos înainte de o rescriere mare, ca să poți compara sau restaura.',
emptySearch:'Negăsit. Verifică ortografia sau dezactivează Regex / Majuscule și caută din nou.',
emptyStoryboard:'Niciun cadru încă — adaugă cadre mai sus, apoi atașează un cadru (foto, schiță, referință) fiecăruia.',
emptyAutoTags:'Nicio sugestie acum. Scrie mai multă acțiune sau reîmprospătează după editare.',
emptySceneReport:'Nicio scenă nu corespunde filtrelor. Șterge un filtru ca să vezi mai multe scene.',
emptyDoodChars:'Niciun personaj încă. Scrie personaje ca grila day-out-of-days să le urmărească.',
emptyDoodDays:'Adaugă o zi de filmare ca să vezi grila DOOD.',
emptyNoScene:'Nicio scenă selectată. Scrie un slugline (INT. / EXT.) sau alege o scenă din stânga.',
welcomeTitle:'Bine ai venit în Scenarist',
welcomeBody:'Un scenariu exemplu este deschis. Enter trece la elementul următor, Tab îi schimbă tipul, iar Ctrl+K găsește orice acțiune. Pagina e a ta — restul stă deoparte.',
welcomeSample:'Păstrează exemplul',welcomeTemplate:'Începe dintr-un șablon',welcomeBlank:'Scenariu nou gol',
welcomeShortcuts:'Scurtături (F1)',welcomeDismiss:'Închide bun-venitul',
errSave:'Salvarea a eșuat: {msg} Munca ta este încă aici și salvată automat local — încearcă din nou Salvează sau alege alt folder.',
errOpen:'Fișierul nu a putut fi deschis: {msg} Scenariul curent este neatins — verifică fișierul și încearcă din nou.',
errPdf:'Exportul PDF a eșuat: {msg} Scenariul este neschimbat — încearcă din nou sau folosește Print ca rezervă.',
errGeneric:'{what} a eșuat: {msg} Munca ta este păstrată — încearcă din nou peste un moment.',
deleteLabel:'Șterge',recovered:'Sesiunea anterioară cu modificări nesalvate a fost recuperată. Nimic nu s-a pierdut.',
newSceneLabel:'+ Scenă nouă',screenplayTitle:'Titlul scenariului',hostBtn:'Găzduiește',cameraRentalPlaceholder:'Închiriere cameră',directorPlaceholder:'Regizor',pendingChangeTitle:'Modificare urmărită în așteptare',hideInspectorTitle:'Ascunde inspectorul (Ctrl+I)',collapseNavigator:'Restrânge navigatorul',expandNavigator:'Extinde navigatorul',
hideInspector:'Ascunde inspectorul',modeLabel:'Mod',sectionLabel:'Secțiune',
exportPdfTitle:'Exportă PDF (Ctrl+E)',paletteHintTitle:'Paletă de comenzi (Ctrl+K)',
inspectorTitle:'Inspector (Ctrl+I)',navToggleTitle:'Restrânge navigatorul (Ctrl+B)',
findLabel:'Caută',replaceWithLabel:'Înlocuiește cu',findNextLabel:'Caută următorul',
replaceLabel:'Înlocuiește',replaceAllLabel:'Înlocuiește tot',regexLabel:'Regex',caseLabel:'Majuscule',
regexTitle:'Expresie regulată',caseTitle:'Sensibil la majuscule',closeFindLabel:'Închide bara de căutare',
closeEscTitle:'Închide (Esc)',sceneLabel:'Scenă',shotDescPlaceholder:'Descrierea cadrului (ex. Andrei intră)',
shotDescLabel:'Descrierea cadrului',shotSizeLabel:'Plan',cameraMoveLabel:'Mișcarea camerei',
lensPlaceholder:'Obiectiv (35mm)',lensLabel:'Obiectiv',lightingPlaceholder:'Notă lumină / sunet',
addShotLabel:'Adaugă cadru',exportShotCsvLabel:'Exportă lista de cadre CSV',breakdownLabel:'Descompunere',
categoryLabel:'Categorie',tagPlaceholder:'Element (ex. ceas de buzunar)',tagLabelLabel:'Element de descompunere',
tagElementLabel:'Etichetează elementul',exportBreakdownCsvLabel:'Exportă descompunerea CSV',
shotListLabel:'Listă de cadre',suggestionsLabel:'Sugestii',elementTypeLabel:'Tip de element',
findReplaceLabel:'Caută și înlocuiește',commandPaletteLabel:'Paletă de comenzi',commandsLabel:'Comenzi',
palettePlaceholderLabel:'Scrie o comandă, o vedere sau o setare…',settingsLabel:'Setări',
foldFilters:'Filtre',foldExports:'Export',foldMore:'Mai mult',foldCurrency:'Monedă și cursuri',
tutorialReplay:'Reia tutorialul',tutorialSkip:'Sari peste',tutorialBack:'Înapoi',
tutorialNext:'Înainte',tutorialDone:'Începe să scrii',tutorialStepOf:'Pasul {n} din {total}',
tut1Title:'Proiectele tale stau aici',
tut1Body:'Launcher-ul ține toate proiectele. Deschide unul, pornește dintr-un șablon sau încearcă proiectul-exemplu fixat primul.',
tut2Title:'Scrie cu Enter și Tab',
tut2Body:'Enter trece la următorul element logic — slugline, acțiune, personaj, dialog. Tab schimbă tipul elementului. Formatarea și paginarea sunt automate.',
tut3Title:'Fragmente și paleta de comenzi',
tut3Body:'Ctrl+Shift+Space inserează cadre, tranziții și structuri ca CLOSE UP sau MONTAGE. Ctrl+K găsește orice acțiune, vedere și setare.',
tut4Title:'Un flux, patru etape',
tut4Body:'Scrie, apoi Planifică povestea, Produ filmarea și Analizează scenariul. Linia discretă de sub etape sugerează mereu pasul următor.',
tut5Title:'Lista de cadre întâlnește storyboard-ul',
tut5Body:'Planifică cadrele per scenă, trimite-le pe whiteboard ca C1, C2, C3, adaugă imagini de referință și trage săgeți între cadre.',
tut6Title:'Coverage și Script Doctor',
tut6Body:'Coverage verifică fiecare scenă: singles, reacții și inserts lipsă. Doctorul semnalează expoziția, personajele dispărute și problemele de ritm — cu dovezi.',
tut7Title:'Exportă un PDF real',
tut7Body:'Ctrl+E exportă un PDF gata de producție, cu geometrie corectă de scenariu. Fountain și FDX sunt și ele în meniul de export. Spor la scris!',
foldPackageFields:'Câmpuri pachet',foldCallDetails:'Detalii call sheet',
foldProfile:'Detalii profil',foldVoices:'Voci',foldNewThread:'Fir nou',
dialogLabel:'Dialog',shortcutsLabel:'Scurtături de tastatură',closeLabel:'Închide',
autosavedAt:'Salvat automat local · {time}',unsavedFileTitle:'Modificările sunt salvate automat local, dar nu încă într-un fișier (Ctrl+S).',savedFileTitle:'Salvat în fișier. Salvarea automată locală este și ea activă.',autosaveFailed:'Salvarea automată a eșuat (stocare plină?) — salvează într-un fișier.',
autosavePruned:'Salvat automat local (copia de rezervă a fost ștearsă pentru spațiu) · {time}',
pageOf:'Pagina {page} din {total}',lockedSuffix:' (blocat)',savedTo:'Salvat: {path}',
pdfSavedTo:'PDF salvat: {path}',nothingToUndo:'Nimic de anulat.',nothingToRedo:'Nimic de refăcut.',
recoveredBackup:'Proiectul salvat era deteriorat, așa că a fost restaurată copia de rezervă. Nimic altceva nu s-a pierdut.',
pasteBlocks:'Au fost lipite {count} blocuri ca elemente de scenariu.',
pasteTitleAdopted:'Titlul a fost preluat din lipire: {title}.',pasteAuthorAdopted:'Autorul a fost preluat din lipire: {author}.',
pasteTitleKept:'Titlul lipit „{title}” nu a fost aplicat (titlul curent a fost păstrat).',
pasteAuthorKept:'Autorul lipit „{author}” nu a fost aplicat (autorul curent a fost păstrat).',
dualNeedBlock:'Dialog dublu: pune cursorul mai întâi într-un bloc de personaj sau dialog.',
dualNeedSecond:'Dialogul dublu are nevoie de un al doilea personaj imediat după acesta.',
pageSizeToast:'Format pagină: {size}.',clickBlockFirst:'Dă clic mai întâi într-un bloc.',
dictAdded:'Adăugat în dicționar: {word}',sceneOrderUpdated:'Ordinea scenelor a fost actualizată în scenariu.',
writeSceneFirst:'Scrie mai întâi o scenă (INT. / EXT.).',shotAdded:'Cadru adăugat.',elementTagged:'Element etichetat.',
movedScratch:'Mutat în Ciorne. Restaurează-l din fila Ciorne.',restoredScratch:'Restaurat din Ciorne.',
typewriterOn:'Derulare tip mașină de scris activată — cursorul rămâne centrat.',typewriterOff:'Derulare tip mașină de scris dezactivată.',
replacedCount:'Au fost înlocuite {count} apariții.',matchesCountLabel:'{count} rezultate în scenariu.',
notFoundLabel:'Negăsit.',titlePageSaved:'Pagina de titlu a fost salvată. Este inclusă în Print/PDF.',
snapshotSaved:'Instantaneu salvat: {label}',snapshotRestored:'Instantaneu restaurat: {label}',
backupSaved:'Copie de rezervă a proiectului salvată: {path}',docxImportUnsupported:'Importul DOCX nu este acceptat. Exportă DOCX din Scenarist sau importă Fountain/FDX/Highland/Celtx/Fade In/HTML.',
foreignImportUnavailable:'Importul străin nu este disponibil în această versiune.',
binaryReadFailed:'Fișierul nu a putut fi citit binar pentru import.',unsupportedFileType:'Acest tip de fișier nu este un scenariu pe care Scenarist îl poate deschide.',
importedToast:'Importat ({format}): {path}',openedToast:'Deschis: {path}',
openDesktopOnly:'Deschiderea fișierelor funcționează în programul desktop.',
pdfDesktopOnly:'Exportul PDF funcționează în programul desktop. Folosește Print aici.',
pdfDesktopPrint:'Exportul PDF funcționează în programul desktop. Se tipărește în schimb.',
newScreenplayToast:'Scenariu nou.',desktopOnly:'Doar în programul desktop.',
syncDesktopOnly:'Sincronizarea funcționează în programul desktop.',syncTooLarge:'Fișierul de sincronizare la distanță e prea mare (>64 MB) — sincronizare oprită, nimic suprascris.',
pagesUnlocked:'Numerele paginilor au fost deblocate.',pagesLocked:'Numerele paginilor au fost blocate la {total} pagini. Materialul nou primește pagini A (ex. 12A); paginile șterse apar ca OMITTED.',
scenesUnlocked:'Numerele scenelor au fost deblocate.',scenesLocked:'Numerele scenelor au fost blocate ({total} scene). Scenele noi primesc numere A.',
unlockPagesConfirm:'Deblochezi numerele paginilor? Paginile se vor renumerota normal.',
unlockScenesConfirm:'Deblochezi numerele scenelor? Scenele se vor renumerota normal.',
nameThreadFirst:'Numește mai întâi firul.',
threadAdded:'Fir adăugat: {name}. Atribuie-l scenelor din Inspector sau din vederea arc din Analiză.',
deleteThreadConfirm:'Ștergi firul „{name}”? Scenele păstrează restul.',
commentFirst:'Scrie mai întâi comentariul.',commentAdded:'Comentariu adăugat.',replyAdded:'Răspuns adăugat.',
linkModeToast:'Mod de legare: dă clic pe beatul sursă, apoi pe cel țintă. Esc anulează.',
beatsLinked:'Beaturi legate.',beatSaved:'Beat salvat.',beatDeleted:'Beat șters.',
beatSceneCreated:'Scena {scene} a fost creată la sfârșitul scenariului din beatul „{title}”. Redenumește slugline-ul în Editor.',
attachDesktopOnly:'Atașarea imaginilor funcționează în programul desktop.',
imageTooBig:'Imaginea are {mb} MB — peste limita de 3 MB. Redimensioneaz-o/comprim-o mai întâi; imaginile mari umflă fișierul proiectului.',
imageAttachConfirm:'Imaginea are {mb} MB. Este stocată în proiect. O atașezi oricum?',
imageAttached:'Imagine storyboard atașată cadrului {shot}.',imageAttachFailed:'Imaginea nu a putut fi atașată: {msg}',
tagsAccepted:'Au fost acceptate {count} sugestii de etichete.',taggedToast:'Etichetat: {label} ({category}).',
thesaurusSelectFirst:'Dă clic în scenariu și selectează un cuvânt mai întâi, apoi Sinonime (Ctrl+Shift+T).',
thesaurusSingleWord:'Selectează un singur cuvânt pentru dicționarul de sinonime.',
thesaurusReplaced:'„{word}” a fost înlocuit cu „{syn}”.',
docxUnavailable:'Exportul DOCX nu este disponibil în această versiune.',docxSaved:'DOCX salvat: {path}',
rtfUnavailable:'Exportul RTF nu este disponibil în această versiune.',
syncPackageFailed:'Pachetul de sincronizare a eșuat: {msg}',collabHostFailed:'Găzduirea colaborării a eșuat: {msg}',
collabCodeFormat:'Codul sesiunii trebuie să arate ca 192.168.1.10:47821',
collabJoinFailed:'Nu s-a putut intra în sesiunea {code}',updateCheckFailed:'Verificarea actualizărilor a eșuat: {msg}',
downloadFailed:'Descărcarea a eșuat: {msg}',selectTextFirst:'Selectează mai întâi text în editor.',
cursorBlockFirst:'Pune cursorul mai întâi într-un bloc.',
changesAccepted:'Modificare/modificări acceptate.',changesRejected:'Modificare/modificări respinse.',
trackOnToast:'Urmărire modificări ACTIVĂ. Editările, inserările și ștergerile sunt înregistrate pentru acceptare/respingere.',
trackOffToast:'Urmărire modificări dezactivată. Modificările în așteptare rămân în Inspector până la acceptare/respingere.',
unsavedConfirm:'Ai modificări nesalvate. Le salvezi mai întâi? (Cancel = renunță și continuă)',
snapshotRestoreConfirm:'Restaurezi „{label}”? Versiunea curentă rămâne în Undo și în copia automată.',
removeDayConfirm:'Ștergi „{label}”? Scenele ei revin la Neatribuite.',
outlineLabel:'Structură',noCharacters:'fără personaje',synopsisPlaceholder:'Sinopsis…',
noSynopsisCard:'Fără sinopsis — adaugă unul în Inspector sau Structură.',sceneWord:'SCENA',
shotWord:'Cadru',imageWord:'Imagine',descriptionWord:'Descriere',sizeWord:'Plan',
movementWord:'Mișcare',notesWord:'Note',replaceWord:'Înlocuiește',attachImage:'Atașează imagine',
removeImage:'Șterge imaginea',orphanTags:'{count} etichete aparțin unor scene șterse.',
characterWord:'Personaj',totalWord:'Total',pagesMinutes:'pagini ≈ minute',scenesWord:'scene',
dialogueLines:'replici',shotsInList:'cadre în lista de cadre',dialogueByCharacter:'Dialog pe personaj (cuvinte)',
pacingLabel:'Ritm',actionWord:'Acțiune',dialogueWord:'Dialog',dialogueShare:'Ponderea dialogului',
wordsWord:'cuvinte',presenceLabel:'Prezența personajelor în scene',
exportCharCsv:'Exportă raportul de personaje CSV',exportLocCsv:'Exportă raportul de locații CSV',
charBible:'Biblia personajelor',charBibleNote:'Creată automat din scenariu. Profilele sunt salvate în copia de rezervă a proiectului (.json).',
locBible:'Biblia locațiilor',locBibleNote:'Creată automat din slugline-uri.',scenesColon:'Scene:',
ageLabel:'Vârstă',genderLabel:'Gen (pentru Bechdel — ex. woman)',pronounsLabel:'Pronume (ex. she/her)',
bioLabel:'Biografie',objectiveLabel:'Obiectiv',flawLabel:'Defect fatal',actorLabel:'Actor',
viewScenes:'Vezi scenele',extractDialogue:'Extrage dialogul',visualDesc:'Descriere vizuală',
techRestrictions:'Restricții tehnice',noScenesYetToast:'{name} nu are încă scene.',
appearsInScenes:'{name} apare în scena/scenele: {scenes}',allDialogue:'{name} — tot dialogul ({count} replici)',
dialogueTitle:'{name} — dialog',saveTxt:'Salvează ca .txt',
scratchTitle:'Ciorne / Boneyard',
scratchNote:'Replicile tăiate trăiesc aici în loc să moară. Mută un bloc aici cu Ctrl+Shift+B sau butonul din Inspector; restaurarea îl inserează după blocul curent.',
emptyWord:'(gol)',restoreWord:'Restaurează',
compareVersionsLabel:'Compară versiuni',changedBlocks:'{changed} blocuri modificate, {same} neschimbate.',
noDifferences:'Nicio diferență.',
titlePageLabel:'Pagină de titlu',titleWord:'Titlu',authorWord:'Autor',yourNamePlaceholder:'Numele tău',contactLabel:'Contact',
contactPlaceholder:'email / telefon',draftDateLabel:'Data versiunii',draftDatePlaceholder:'ex. 21 decembrie 2026',
copyrightLabel:'Copyright',copyrightPlaceholder:'ex. (c) 2026',saveTitlePage:'Salvează pagina de titlu',cancelWord:'Anulează',
snapshotsLabel:'Instantanee',snapshotsNote:'Copii înghețate ale întregului proiect, stocate în el (max. 20).',
compareWord:'Compară',newSnapshotLabel:'Eticheta noului instantaneu',snapshotPlaceholder:'ex. Înainte de rescrierea Actului II',
saveSnapshot:'Salvează instantaneul',snapshotWord:'Instantaneu',currentVersionLabel:'Versiunea curentă',
documentLabel:'Document',pageSizeLabel:'Format pagină',usLetter:'US Letter',
autoContdLabel:"Auto (CONT'D) pentru vorbitorul repetat",typewriterLabel:'Derulare tip mașină de scris',
paragraphFocus:'Concentrare pe paragraf',headerTextLabel:'Text antet (editor + PDF)',headerPlaceholder:'ex. VERSIUNEA 2',
pageNumbersLabel:'Numere de pagină',pageNumStandard:'12. (standard)',noneWord:'Niciunul',
watermarkOnLabel:'Filigran pe pagini + PDF',watermarkTextLabel:'Text filigran',
showSceneNumbersLabel:'Arată numerele scenelor',revisionModeLabel:'Mod revizie',revisionColorLabel:'Culoare revizie',
inlineNotes:'Note inline [[...]]: {count} (ascunse din print/PDF)',
insertNoteBtn:'Inserează notă în blocul curent',moveScratchBtn:'Mută blocul curent în Ciorne',
customDict:'Dicționar personalizat',noCustomWords:'Niciun cuvânt personalizat încă.',
addWordLabel:'Adaugă cuvânt (nume, locuri)',dictPlaceholder:'ex. Bacau',addDictBtn:'Adaugă în dicționar',
removeWord:'Șterge',revisionOnToast:'Mod revizie activ ({color}). Liniile modificate primesc *.',
revisionOffToast:'Mod revizie dezactivat.',synopsisLabel:'Sinopsis',synopsisScenePlaceholder:'Ce se întâmplă în această scenă?',
colorThreadLabel:'Culoare / fir narativ',statusLabel:'Stare',charactersInScene:'Personaje în scenă',
pageWord:'pagină',blocksWord:'blocuri',statusDraft:'Ciornă',statusRevised:'Revizuit',statusLocked:'Blocat',
colorOrange:'Portocaliu',colorBlue:'Albastru',colorGreen:'Verde',colorPink:'Roz',colorYellow:'Galben',
colorPurple:'Mov',colorRed:'Roșu',
lockingReview:'Blocare și revizuire',yourNameComments:'Numele tău (comentarii / modificări urmărite)',
trackChangesLabel:'Urmărire modificări',coloredRevLabel:'Pagini de revizie colorate',
includeCommentsLabel:'Include comentariile în PDF/print',showChangesLabel:'Arată modificările urmărite în PDF/print',
pagesColon:'Pagini:',sceneNumbersColon:'Numere de scenă:',lockedWord:'blocat',notLocked:'neblocat',
atWord:'la',scenesParen:'({total} scene)',unlockPages:'Deblochează paginile',lockPagesLabel:'Blochează paginile',
unlockSceneNumbers:'Deblochează numerele scenelor',lockSceneNumbers:'Blochează numerele scenelor',
exportEllipsis:'Exportă…',thesaurusLabel:'Sinonime',
storyThreads:'Fire narative',commentsLabel:'Comentarii',onCurrentBlock:'Pe blocul curent:',
noneWordLower:'niciunul',resolvedWord:'rezolvat',reopenWord:'Redeschide',resolveWord:'Rezolvă',replyWord:'Răspunde',
addCommentPlaceholder:'Adaugă un comentariu marginal…',addCommentBtn:'Adaugă comentariu',
trackedChangesCount:'Modificări urmărite ({count})',acceptWord:'Acceptă',rejectWord:'Respinge',
acceptAll:'Acceptă tot',rejectAll:'Respinge tot',
noPendingChanges:'Nicio modificare în așteptare.',turnOnTrack:' Activează Urmărire modificări (bara de sus sau Document mai jos) pentru a înregistra editările.',
replyTitle:'Răspunde la comentariu',yourReply:'Răspunsul tău',addReply:'Adaugă răspuns',
allScenes:'Toate scenele',filterThreadLabel:'Filtrează după fir',newThreadPlaceholder:'Fir nou (ex. Firul A)',
newThreadNameLabel:'Numele firului nou',threadColorLabel:'Culoarea firului',addThread:'Adaugă fir',
deleteThread:'Șterge acest fir',printCardsLabel:'Tipărește fișele',exportCardsPdf:'Exportă fișele PDF',
beatBoardLabel:'Panou de beaturi',addBeat:'+ Adaugă beat',linkBeats:'Leagă beaturi',
clickSourceBeat:'Dă clic pe beatul sursă…',clickTargetBeat:'Acum dă clic pe beatul țintă…',
actLabel:'Act',allActs:'Toate actele',resetView:'Resetează vederea',
beatHint:'Trage fișele pentru aranjare · trage fundalul pentru panoramare · rotița mărește · clic pe o fișă pentru editare / transformare în scenă',
untitledBeat:'Beat fără titlu',editBeat:'Editează beatul',beatTitleLabel:'Titlu',beatSynopsisLabel:'Sinopsis',
beatActPlaceholder:'Act I / Act II / Act III',colorLabel:'Culoare',linksTo:'Legături către',removeLink:'Șterge legătura',
saveBeat:'Salvează beatul',convertScene:'Transformă în scenă',deleteBeat:'Șterge beatul',newBeat:'Beat nou',
scheduleTitle:'Program de filmare',
scheduleNote:'Trage benzile scenelor între zile. Culoarea benzii: galben INT zi · albastru INT noapte · verde EXT zi · mov EXT noapte.',
addShootingDay:'+ Adaugă zi de filmare',exportScheduleCsvLabel:'Exportă programul CSV',
printScheduleLabel:'Tipărește programul',exportSchedulePdf:'Exportă programul PDF',unassignedLabel:'Neatribuite',
dayLabelWord:'Ziua',removeDay:'Șterge ziua',dayLabelAria:'Eticheta zilei',shootDateAria:'Data filmării',
scenesPagesMeta:'{count} scene · {pages} pagini',doodTitle:'Day out of days (DOOD)',daysWord:'Zile',
storyboardLabel:'Storyboard',printStoryboardLabel:'Tipărește storyboard-ul',exportStoryboardPdf:'Exportă storyboard PDF',
writeStripScene:'Scena',writeStripAll:'Toate cadrele',writeStripFrames:'{count} cadre',
writeStripAdd:'Adaugă cadru',writeStripEmpty:'Niciun cadru încă pentru scena aceasta.',
writeStripEmptyAll:'Niciun cadru de storyboard încă.',
writeStripCollapse:'Restrânge banda de cadre',writeStripExpand:'Extinde banda de cadre',
writeStripOpenBoard:'Deschide în storyboard (dublu clic)',writeStripOpenShort:'Storyboard ↗',boardTransitionHint:'Sincronizat din tranziția scenariului — editarea scrie înapoi.',
writeStripMin:'{minutes} min',helpWriteStrip:'Banda de cadre storyboard jos în Scrie',
autoSceneCards:'Adaugă automat scenele pe board',boardOrphan:'Scenă ștearsă — cadru păstrat',
noFrameYet:'Niciun cadru încă',replaceImage:'Înlocuiește imaginea',removeWordBtn:'Șterge',
autoTagTitle:'Sugestii de etichetare automată',
autoTagNote:'Elemente observate în liniile de acțiune. Nimic nu este etichetat până nu accepți.',
refreshSuggestions:'Reîmprospătează sugestiile',acceptAllCount:'Acceptă tot ({count})',sceneColon:'Scena',
sceneReportTitle:'Raport de scene',locationLabel:'Locație',containsPlaceholder:'conține…',
anyWord:'Oricare',threadWord:'Fir',statusWord:'Stare',scenesMatch:'{count} scene corespund.',
exportCsvLabel:'Exportă CSV',exportTxtLabel:'Exportă TXT',exportPdfLabel:'Exportă PDF',
arcTitle:'Cronologia arcului narativ (fire × scene)',readabilityTitle:'Lizibilitate',bechdelTitle:'Urmărire Bechdel',
noThreadsArc:'Niciun fir narativ încă — adaugă-le în antetul Panoului cu fișe, apoi dă clic pe celule aici pentru a atribui scene.',
noScenesShort:'Nicio scenă încă.',threadWordCap:'Fir',clickRemoveFrom:'Clic pentru a scoate din {name}',
clickAddTo:'Clic pentru a adăuga la {name}',jumpTo:'Sari la',
readabilityUnavailable:'Analiza de lizibilitate nu este disponibilă în această versiune.',
readabilityFailed:'Lizibilitatea a eșuat: {msg}',nothingAnalyse:'Nimic de analizat încă.',
adverbsLabel:'Adverbe',per1000:'la 1.000 de cuvinte',noneFlagged:'Niciunul semnalat.',
nothingFlaggedClean:'Nimic semnalat. Scriere curată.',wordsCount:'{count} cuvinte',
bechdelNote:'Pe scenă: două femei, care vorbesc între ele, despre altceva decât un bărbat. Femeile sunt detectate din câmpul Gen din Biblie — deschide Biblia pentru a-l seta. Bifează pentru suprascriere manuală.',
openBible:'deschide Biblia',scenesPass:'{passed} / {total} scene trec.',womenInScene:'Femei în scenă:',
noneDetected:'niciuna detectată',twoWomen:'Două femei',theyTalk:'Vorbesc între ele',notAboutMan:'Nu despre un bărbat',passWord:'TRECUT',
thesaurusTitle:'Sinonime — „{word}”',clickSynonym:'Dă clic pe un sinonim pentru a înlocui cuvântul selectat.',
noSynonyms:'Niciun sinonim în lista încorporată pentru „{word}”. Încearcă un cuvânt mai comun.',
exportTitle:'Export — {title}',exportFormatLabel:'Format',includeTitlePageLabel:'Include pagina de titlu',exportSummaryLabel:'Rezumat',exportNowLabel:'Exportă',writtenByLabel:'Scris de',htmlLabel:'HTML',exportPagesScenes:'{pages} pagini \u00b7 {scenes} scene \u00b7 {file}',exportBtn:'Exportă',
exportPdfDesc:'{file} · paginat, numere blocate, culoare de revizie',
exportFountainDesc:'{file} · standard de scenariu în text simplu',
exportFdxDesc:'{file} · pentru Final Draft / Fade In / WriterDuet',
exportDocxDesc:'{file} · pentru producători / cititori',exportRtfDesc:'{file} · se deschide în orice procesor de text',
exportJsonDesc:'{file} · totul: beaturi, program, comentarii, imagini',
projectBackupLabel:'Copie de rezervă a proiectului (.json)',plainTextLabel:'Text simplu',scenaristProjectLabel:'Proiect Scenarist (.scenarist) — partajează tot',scenaristShared:'Proiect partajat: {path}',
reportsTitle:'Rapoarte',zoomInLabel:'Mărește',zoomOutLabel:'Micșorează',
helpNextElement:'Elementul logic următor (slugline → acțiune → personaj → dialog)',
helpTab:'Schimbă tipul elementului curent',
helpCtrlNums:'Slugline / Acțiune / Personaj / Paranteză / Dialog / Tranziție / Cadru',
helpFile:'Nou / Deschide / Salvează (Ctrl+Shift+S = Salvează ca)',helpFind:'Caută și înlocuiește',
helpPalette:'Paletă de comenzi — orice acțiune, vedere și setare',
helpPanels:'Inspector / navigator de scene',
helpEsc:'Ieși din editor la filele de mod; închide sugestii / Zen / dialoguri / mod de legare; înapoi la editor (Scrie)',
helpUndo:'Anulează / Refă',helpZen:'Mod Zen',helpFocus:'Concentrare pe paragraf',helpDual:'Comută dialogul dublu',
helpPdf:'Exportă PDF (fișier .pdf real)',helpScratch:'Mută blocul curent în Ciorne',
helpPrint:'Tipărește / Exportă PDF',helpThesaurus:'Sinonime pentru cuvântul selectat',
helpRegions:'Mută-te între regiuni (file de mod, scene, editor, inspector, bară de stare)',
helpPara1:'Scrie INT. sau EXT. într-un paragraf de acțiune pentru a-l transforma în slugline. Sugestiile de personaje și slugline-uri vin din scenariul tău (săgeți + Enter).',
helpPara2:'Beaturi: trage fișele, panoramează trăgând fundalul, mărește cu rotița, leagă beaturile într-un lanț, transformă un beat în scenă. Program: trage benzile scenelor între zilele de filmare. Blocare: Inspector → Document blochează numerele paginilor și scenelor, ca materialul nou să primească pagini/scene A în loc să renumeroteze producția. Comentariile și modificările urmărite sunt în Inspector; ambele sunt oprite/curate în PDF dacă nu le activezi acolo. Importul acceptă Fountain, FDX, Highland, Celtx, Fade In și HTML; exportul adaugă DOCX și RTF.',
stageWritePurpose:'Scrie paginile.',stagePlanPurpose:'Dă formă poveștii înainte de filmare.',
stageProducePurpose:'Planifică filmarea: cadre, descompunere, zile, bani.',
stageAnalyzePurpose:'Verifică scenariul înainte să-l citească altcineva.',
progWrite:'{scenes} scene · {pages} pagini',
progPlan:'{beats} beaturi · {synopses}/{scenes} sinopsisuri · {threads} fire',
progProduce:'{shots} cadre · {tags} etichete · {days} zile · {budget}',
progAnalyze:'{share}% dialog · {flags} semnalări de lizibilitate',
nextStepLabel:'Următorul pas',nextDismiss:'Ascunde sugestia',
next_writeScene:'Scrie prima scenă',next_planOutline:'Structurează scenele în Plan',
next_produceShots:'Planifică cadrele în Producție',next_produceBreakdown:'Etichetează descompunerea în Producție',
next_produceSchedule:'Programează filmarea',next_produceBudget:'Construiește bugetul',
next_produceCallSheet:'Fă prima fișă de chemare',next_analyzeReports:'Verifică scenariul în Analiză',
next_exportPdf:'Exportă PDF-ul',
homeLabel:'Acasă',skipToEditor:'Sari la editor',startTitle:'Scenarist',startContinue:'Continuă',
startContinueMeta:'{scenes} scene · {pages} pagini',startRecent:'Proiecte recente',
startNoRecent:'Niciun proiect recent încă.',startClose:'Înapoi la editor',
startHint:'Ctrl+K găsește orice acțiune. Pagina e pe primul loc.',
launcherSubtitle:'Biblioteca de proiecte',launcherNew:'Proiect nou',launcherOpen:'Deschide',
launcherImport:'Importă',launcherSearch:'Caută proiecte…',launcherSortRecent:'Recente primele',
launcherSortName:'Nume A–Z',launcherGrid:'Vizualizare grilă',launcherList:'Vizualizare listă',
launcherContinue:'Continuă',launcherBack:'Înapoi la editor',launcherBlank:'Scenariu gol',
launcherBlankDesc:'Un slugline și o pagină goală. Fără structură impusă.',
launcherExampleBadge:'Exemplu',exampleDeleted:'Exemplul a fost șters. Îl poți restaura din Setări.',exampleRestore:'Restaurează proiectul exemplu',exampleRestored:'Proiectul exemplu a fost restaurat.',launcherPinned:'Fixat',launcherModified:'Modificat {date}',
launcherStats:'{scenes} scene · {pages} pagini · {shots} cadre',
launcherCoverage:'acoperire {score}/100',launcherNoCoverage:'fără acoperire încă',
launcherOpenCard:'Deschide',launcherDuplicate:'Duplică',launcherRename:'Redenumește',
launcherDelete:'Șterge',launcherInfo:'Info',launcherCopySuffix:' copie',
launcherDeleteConfirm:'Ștergi „{name}” din bibliotecă? Fișierul de pe disc nu este atins.',
launcherDeleted:'Proiectul a fost scos din bibliotecă.',launcherDuplicated:'Duplicat ca „{name}”.',
launcherRenamed:'Redenumit în „{name}”.',launcherRenameTitle:'Redenumește proiectul',
launcherNameLabel:'Numele proiectului',launcherEmpty:'Niciun proiect în bibliotecă încă.',
launcherEmptyHint:'Creează un proiect nou, deschide un scenariu sau explorează exemplul.',
launcherNoResults:'Niciun proiect nu se potrivește cu „{query}”.',
launcherInfoCreated:'Creat {date}',launcherInfoFile:'Fișier: {path}',
launcherInfoLibraryOnly:'Stocat în biblioteca locală (încă fără fișier)',
launcherInfoTemplate:'Format: {template}',launcherCurrent:'Proiectul curent',
launcherChooseTemplate:'Alege un punct de pornire',launcherImported:'Importat în bibliotecă.',
launcherSavedLibrary:'Salvat în biblioteca de proiecte.',launcherUnsaved:'Modificări nesalvate',
splashTagline:'Scrie. Planifică. Produ. Analizează.',
acceptLabel:'Acceptă',dismissLabel:'Respinge',yesWord:'Da',noWord:'Nu',
sev_high:'Ridicată',sev_medium:'Medie',sev_low:'Scăzută',
coverageFilmScore:'acoperirea filmului',coverageGaps:'{count} lipsuri ({high} ridicate, {medium} medii, {low} scăzute)',
coverageAcceptAll:'Acceptă toate cadrele sugerate',coverageAllAdded:'Cadrele sugerate au fost adăugate în lista de cadre.',
coverageRestoreDismissed:'Restaurează respinsele ({count})',
coverageNote:'Master, singles pentru fiecare vorbitor, reacție, inserturi de recuzită și establishing — verificate față de lista ta de cadre. Numește subiectele în descrieri („MCU single on ANA”) ca acoperirea să le vadă. Lipsurile respinse rămân afară din listă; scorul nu se schimbă.',
coverageSceneMeta:'Vorbitori: {speakers} · {beats} momente de acțiune · recuzită: {props} · {shots} cadre planificate',
coverageNewLocation:'locație nouă',coverageSuggested:'Sugerat',coverageFull:'Acoperită complet.',
coverageEmpty:'Scenă goală (doar slugline) — nimic de acoperit.',coverageOmitted:'Scenă omisă — nescorată.',
coverageShotAdded:'Cadrul {shot} a fost adăugat în lista de cadre.',
doctorFindings:'{count} observații ({high} ridicate, {medium} medii, {low} scăzute)',
doctorMethod:'Euristici locale pe reguli — fără LLM extern. Fiecare observație își citează dovada; tiparele pot da fals-pozitive pe alegeri deliberate. Tu decizi. Apasă o observație ca să sari la ea.',
doctorStats:'{scenes} scene · {lines} replici · {dialogue} cuvinte de dialog · {action} cuvinte de acțiune',
doctorProtagonist:'Protagonist {name}: {share}% din dialog, prezent în {present}/{scenes} scene, {questions} întrebări vs {statements} afirmații.',
doctorNoFindings:'Nicio observație. Asta înseamnă că nicio euristică nu s-a declanșat — nu că scenariul e gata.',
doctorThresholds:'Praguri',doctorThresholdsNote:'Praguri Doctor de scenariu (gol = implicit)',
doctorThExposition:'Raport expunere',doctorThLongLine:'Replică lungă (cuvinte)',doctorThLocationRun:'Scene la rând în aceeași locație',doctorThAbsence:'Absență (scene)',
narratorLabel:'Narator',tableReadMeta:'{cues} replici · circa {time}',
tableReadPlay:'Redă lectura',tableReadPause:'Pauză',tableReadResume:'Continuă',tableReadStop:'Oprește',
tableReadExport:'Exportă scenariul de lectură (.txt)',tableReadDone:'Lectura s-a încheiat.',
tableReadEmpty:'Nimic de citit încă — scrie mai întâi o scenă.',
tableReadNote:'Vocile vin din sistemul de operare; înălțimea și ritmul țin personajele separate chiar și cu o singură voce de sistem. Apasă o replică ca să începi de acolo.',
tableReadNoTts:'Fără sinteză vocală pe acest sistem: replicile se vor evidenția în timp în loc să fie rostite. Exportă scenariul de lectură pentru o lectură live.',
tableReadVoices:'Voci',tableReadVoice:'Voce',tableReadDefaultVoice:'Implicită de sistem',
tableReadPitch:'Înălțime',tableReadRate:'Ritm',tableReadSpeaking:'vorbește circa {time}',
tableReadCues:'Replici',
continuityMeta:'{warnings} avertismente · {subjects} subiecte urmărite',
continuityNote:'Etichetele de descompunere marchează prezența; adnotările tale de stare spun în ce condiție e un obiect, un costum sau un personaj. O notă explică schimbarea și oprește avertismentul.',
continuityKind:'Tip',contKind_prop:'Recuzită',contKind_wardrobe:'Costume',contKind_character:'Personaj',contKind_makeup:'Machiaj/Păr',
continuitySubject:'Subiect',continuitySubjectPlaceholder:'ceas de buzunar / ANA — haină roșie',
continuityState:'Stare',continuityStatePlaceholder:'încărcat, în buzunar / ud',
continuityNotePlaceholder:'De ce s-a schimbat (opțional)',continuityAdd:'Adaugă adnotare',continuityAdded:'Adnotare de continuitate adăugată.',
continuityWarnings:'Avertismente',continuityClean:'Niciun avertisment de continuitate.',
continuityTimelines:'Cronologii',continuityPresentNoState:'prezent, fără notă de stare',
continuityAbsent:'Absent în scena/scenele: {scenes}',
continuityEmpty:'Etichetează recuzită, costume sau machiaj în Descompunere, sau adaugă o adnotare de stare mai sus.',
continuityAnnotations:'Adnotările tale',
packageComplete:'din elementele obligatorii',packageOverall:'total',
packageExportZip:'Exportă pachetul (.zip)',packageIndexMd:'Index (.md)',packageIndexHtml:'Index (.html)',
packageProfile:'Profil de pachet',packageProfile_festival:'Festival',packageProfile_cnc:'CNC',packageProfile_sales:'Vânzări',
packageNote:'Completitudinea numără elementele obligatorii pentru profilul ales. Zip-ul include indexul, scenariul PDF + Fountain + FDX și CSV-urile de descompunere / cadre / program / buget când există.',
packageDirector:'Regizor',packageContact:'Email de contact',packageLanguage:'Limbă',packageCountry:'Țară',
packageLogline:'Logline',packageSynopsis:'Sinopsis',packageTreatment:'Treatment',packageStatement:'Declarația regizorului',
packageRuntime:'Durată (min, gol = pagini)',packageStills:'Număr de still-uri',packageSubtitles:'Subtitrări (listă cu virgulă)',
packagePoster:'Poster / key art gata',packageSaveFields:'Salvează câmpurile pachetului',packageFieldsSaved:'Câmpurile pachetului au fost salvate.',
packageWarnings:'Avertismente',packageChecklist:'Listă de verificare',packageItem:'Element',packageRequired:'Obligatoriu',packageDetail:'Detaliu',
packageZipSaved:'Pachet salvat: {path}',packagePdfSkipped:'(PDF-ul nu a putut fi randat în zip; exportă-l separat.)',
next_produceCoverage:'Verifică acoperirea în Producție',next_analyzeDoctor:'Rulează Doctorul de scenariu',
progProduceCoverage:'acoperire {score}/100',progAnalyzeDoctor:'{count} observații doctor',
emptyBoard:'Panou gol. Dublu-clic oriunde pentru cadrul C1, sau trimite cadre aici din lista de cadre.',
boardHint:'Dublu-clic: cadru nou · trage punctul de pe marginea cardului peste alt cadru: săgeată · lipește/aruncă o imagine pe un cadru',
boardPick:'Panou storyboard',boardNameLabel:'Numele panoului',boardNameDefault:'Storyboard {n}',
boardNew:'Panou nou',boardDelete:'Șterge panoul',boardDeleteConfirm:'Ștergi panoul „{name}” cu toate cadrele și săgețile lui?',
boardAddCard:'Adaugă cadru',boardFromShots:'Din lista de cadre',boardGrid:'Grilă',boardGrid2Rows:'Grilă · 2 rânduri',boardChain:'Lanț în ordine',
boardClearArrows:'Șterge săgețile',boardSnap:'Aliniere',boardCardSize:'Mărime carduri',boardFit:'Încadrează',boardMore:'Opțiuni panou',
boardCardAdded:'Cadrul {code} e pe panou.',boardFromShotsDone:'{cards} cadre pe panou, {arrows} săgeți în lanț.',
boardNoShots:'Niciun cadru încă — adaugă cadre în Producție întâi.',
boardSendShot:'Trimite cadrul pe panoul storyboard',boardSendShotShort:'Panou',
boardCodeLabel:'Codul cadrului (C1, C2…)',boardDupCode:'Codul e folosit de alt cadru de pe panou.',
boardAddImage:'Adaugă imagine de referință',boardImageAdded:'Imagine de referință pe {code}.',
boardImageType:'Doar imagini PNG, JPEG sau WebP.',boardImageTooBig:'Imaginea e prea mare chiar și după micșorare.',
boardDescPlaceholder:'Ce se întâmplă în cadrul ăsta…',boardDragArrow:'Trage peste alt cadru ca să le legi',
boardArrowLabel:'Eticheta săgeții',boardArrowLabelPlaceholder:'Cut / Match cut / Mișcare cameră…',
boardArrowStyle:'Stilul săgeții',boardSolid:'Continuă',boardDashed:'Întreruptă',boardDeleteArrow:'Șterge săgeata',
boardArrowAdded:'{from} → {to} legate.',boardArrowExists:'Săgeata asta există deja.',
boardNoScene:'Fără scenă',boardLinked:'Legat de lista de cadre',boardLinkedHint:'Legat de lista de cadre — editările se sincronizează în ambele sensuri.',
boardCreateShot:'Creează cadru în listă',boardShotCreated:'Cadru creat din {code}.',
boardDuplicate:'Duplică cadrul',boardSelectedCount:'{count} cadre selectate',
accentLabel:'Culoare accent',updManualDownload:'Descarcă manual',updAttemptedNote:'Actualizarea silențioasă a fost deja încercată pentru versiunea asta. Folosește descărcarea manuală dacă nu s-a instalat.',accentCustom:'Personalizată',boardModeFrames:'Cadre',boardModeScript:'Blocuri scenariu',boardScriptHint:'Construiește tot scenariul aici: adaugă blocuri, editează textul, trage ca să reordonezi — ordinea de aici e ordinea scenariului, sincronizat în ambele sensuri.',boardAddBlock:'Adaugă bloc',boardBlockKind_sceneHeading:'Scenă',boardBlockKind_action:'Acțiune',boardBlockKind_character:'Personaj',boardBlockKind_dialogue:'Dialog',boardBlockKind_parenthetical:'Paranteză',boardBlockKind_transition:'Tranziție',boardBlockKind_shot:'Cadru',boardBlockKind_section:'Secțiune',boardBlockKind_centered:'Centrat',boardBlockKind_general:'General',boardBlockKind_lyric:'Versuri',boardBlockKind_synopsis:'Sinopsis',boardBlockMoveL:'Mută mai devreme',boardBlockMoveR:'Mută mai târziu',boardBlockDelete:'Șterge blocul',boardBlockText:'Textul blocului',boardScriptEmpty:'Niciun bloc încă. Adaugă un bloc Scenă ca să construiești scenariul de pe panou.',boardPreview:'Previzualizare scenariu live',boardKeysHint:'Enter = bloc următor · Tab = schimbă tipul · Ctrl+Enter = scenă nouă · Delete = șterge blocul focusat',
boardPngFailed:'Nu am putut randa PNG-ul panoului.',
sbExportTitle:'Exportă storyboard',sbExportNote:'Cadrele urmează lanțul de săgeți, apoi poziția pe panou. CSV/JSON includ mereu toate câmpurile.',
sbFormat:'Format',sbFmtPdf:'PDF grilă',sbFmtPng:'PNG contact sheet',
sbScope:'Domeniu',sbScopeCurrent:'Panoul curent ({name})',sbScopeAll:'Toate panourile',sbScopeScenes:'Scene selectate…',
sbPickScenes:'Scene de inclus',sbOrientation:'Orientare',sbLandscape:'Peisaj',sbPortrait:'Portret',
sbPerRow:'Cadre pe rând',sbInclude:'Include sub fiecare cadru',
sbIncCode:'Cod cadru',sbIncDesc:'Descriere',sbIncSize:'Plan',sbIncLens:'Obiectiv',sbIncScene:'Scenă',sbIncArrow:'Ordine săgeți',
sbFramesCount:'{count} cadru/cadre',sbPagesCount:'{count} pagină/pagini',
sbExportEmpty:'Niciun cadru în această selecție — adaugă cadre sau alege alt domeniu.',
sbPickSceneFirst:'Alege mai întâi cel puțin o scenă.',
sbExportFailed:'Exportul storyboard a eșuat: {msg}',
snippetTitle:'Ajutor de scriere',snippetSearch:'Caută fragmente — prim-plan, montaj, V.O.…',
snippetAll:'Toate',snippetCat_shots:'Cadre',snippetCat_dialogue:'Dialog',
snippetCat_transitions:'Tranziții',snippetCat_structures:'Structuri',snippetCat_custom:'Personalizate',
snippetEmpty:'Niciun fragment nu corespunde. Încearcă „prim-plan”, „montaj” sau „cut”.',
snippetHint:'Enter inserează la cursor · textul-placeholder rămâne selectat · un Undo îl scoate',
snippetNewCustom:'Fragment personalizat nou',snippetEditCustom:'Editează',snippetDeleteCustom:'Șterge',
snippetCustomName:'Numele fragmentului',snippetCustomCat:'Categorie',snippetCustomBlocks:'Blocuri, câte unul pe rând, ca tip: text',
snippetCustomBlocksHint:'Tipuri: sceneHeading, action, character, parenthetical, dialogue, transition, shot, centered, section. Pune placeholderul între [paranteze] ca să fie selectat după inserare.',
snippetCustomSave:'Salvează fragmentul',snippetCustomSaved:'Fragment personalizat salvat: {name}',
snippetCustomDeleted:'Fragmentul personalizat a fost șters.',snippetNameFirst:'Dă mai întâi un nume fragmentului.',
snippetBlocksFirst:'Adaugă cel puțin un rând de bloc (tip: text).',
snippetInserted:'Inserat: {name}',snippetSluglineBtn:'Constructor de slugline…',
sluglineTitle:'Constructor de slugline',sluglineIntExt:'INT / EXT',sluglineLocation:'Locație',
sluglineSublocation:'Sublocație (opțional)',sluglineTime:'Momentul zilei',
sluglinePreview:'Previzualizare',sluglineInsert:'Inserează slugline',
sluglineTimeHint:'Merg și momentele în română (ZI, NOAPTE, DIMINEAȚĂ…) — slugline-ul se scrie în convenția engleză.',
cueExtensionLabel:'Extensie personaj',
shotTplTitle:'Șabloane de cadre',shotTplApply:'Aplică șablonul',shotTplBoard:'Creează și carduri pe panou',
shotTplApplied:'{count} cadre adăugate din șablonul {name}.',
shotTplSaveSelected:'Salvează selecția ca șablon',shotTplNamePrompt:'Numele șablonului',
shotTplSaved:'Șablon de cadre salvat: {name}',shotTplSelectFirst:'Bifează mai întâi cel puțin un cadru.',
shotTplDelete:'Șterge șablonul',shotTplDeleted:'Șablonul de cadre a fost șters.',
shotTplCustomSuffix:'(personalizat)',shotStatusLabel:'Status',
shotStatus_planned:'Planificat',shotStatus_shot:'Filmat',shotStatus_approved:'Aprobat',shotStatus_omit:'Omite',
shotFilterStatus:'Filtrează după status',shotFilterScene:'Filtrează după scenă',shotFilterAll:'Toate',
shotTakesLabel:'Duble',shotCircledLabel:'Dubla încercuită',shotTakeNotesLabel:'Note despre duble',
shotContinuityLabel:'Notă de continuitate',shotSetupLabel:'Setup',shotEstSetupLabel:'Setup estimat (min)',
shotEstShootLabel:'Filmare estimată (min)',shotPrevLabel:'Cadrul anterior',shotNextLabel:'Cadrul următor',
shotDetailsLabel:'Detalii',shotSelectLabel:'Selectează cadrul',
shotTotalsLine:'{shots} cadre · {minutes} min planificate · {takes} duble',
shotSceneMinutes:'{minutes} min cadre',shotDayMinutes:'cadre {minutes} min',
shotNoneFiltered:'Niciun cadru nu corespunde filtrelor.',
exampleOpen:'Deschide proiectul exemplu',exampleReset:'Resetează proiectul exemplu',
exampleMeta:'Scurtmetraj complet: 7 scene, momente, listă de cadre, storyboard, program, buget',
exampleOpened:'Proiectul exemplu s-a deschis ca o copie — editează liber, Reset îl restaurează.',
exampleResetDone:'Proiectul exemplu a fost resetat la original.',
exampleResetConfirm:'Resetezi proiectul exemplu? Editările din această copie sunt înlocuite (Undo le poate aduce înapoi).',
helpSnippets:'Ajutor de scriere — selector de fragmente (și „/” într-un bloc gol)',
helpSlugline:'Constructorul de slugline / extensiile de personaj sunt în selectorul de fragmente și de elemente',
}};
function polishLang() {
  if (state && state.settings && state.settings.language) return state.settings.language === 'ro' ? 'ro' : 'en';
  try { return localStorage.getItem('scenarist-lang') === 'ro' ? 'ro' : 'en'; } catch (e) { return 'en'; }
}
function PT(key, vars) {
  let v = (POLISH_STRINGS[polishLang()] || {})[key] || POLISH_STRINGS.en[key] || key;
  if (vars) for (const [k, val] of Object.entries(vars)) v = v.split('{' + k + '}').join(String(val));
  return v;
}
/* v1.9.1 declutter: secondary forms/filters fold behind a quiet summary.
   Native <details> keeps keyboard access; ids/handlers inside unchanged. */
/* Keyed folds remember open/closed across innerHTML rerenders (budget /
   call-sheet forms used to slam shut on every change-rerender). */
const foldOpenKeys = new Set();
function foldHTML(label, body, cls, open, key) {
  const isOpen = key ? foldOpenKeys.has(key) : open;
  return '<details class="fold' + (cls ? ' ' + cls : '') + '"' +
    (key ? ' data-fold-key="' + esc(key) + '"' : '') +
    (isOpen ? ' open' : '') + '><summary>' +
    esc(label) + '</summary><div class="foldBody">' + body + '</div></details>';
}
function wireFoldState(root) {
  if (!root) return;
  root.querySelectorAll('details[data-fold-key]').forEach(d =>
    d.addEventListener('toggle', () => {
      if (d.open) foldOpenKeys.add(d.dataset.foldKey);
      else foldOpenKeys.delete(d.dataset.foldKey);
    }));
}
const EMPTY_ICONS = { emptyScenes:'slugline', emptyScenesThread:'threads', emptyOutline:'outline',
  emptyShots:'shot', emptyTags:'tag', emptyDialogue:'dialogue', emptyPresence:'collab',
  emptyChars:'character', emptyLocs:'slugline', emptyScratch:'scratchpad', emptyBeats:'beats',
  emptyBeatsAct:'beats', emptyScheduleScenes:'schedule', emptyScheduleDay:'schedule',
  emptyBudget:'budget', emptyCast:'collab', emptyCrew:'collab', emptyComments:'comment',
  emptyThreads:'threads', emptySnapshots:'snapshots', emptyStoryboard:'storyboard', emptyBoard:'storyboard',
  emptyAutoTags:'tag', emptySceneReport:'reports', emptyDoodChars:'character',
  emptyDoodDays:'schedule', emptyNoScene:'slugline', emptySearch:'find' };
function emptyHTML(key) {
  return '<p class="emptyState">' + icon(EMPTY_ICONS[key] || 'generic', 15) +
    '<span>' + esc(PT(key)) + '</span></p>';
}
/* Early-safe translator (T is defined in the P4 section, after first render). */
function TT(key, vars) { return L.t(polishLang(), key, vars); }
/* Unified string lookup: renderer POLISH_STRINGS first, then logic catalog. */
function STR(key, vars) {
  if (POLISH_STRINGS.en[key] != null) return PT(key, vars);
  return TT(key, vars);
}
/* Editor geometry: FD inches from sheet left edge. Prefer Logic.GEOMETRY
   (parallel fidelity work) with alias-tolerant reads; CSS defaults match. */
function applyGeometryVars() {
  const g = (window.Logic && window.Logic.GEOMETRY) || L.GEOMETRY || {};
  const el = g.elements || {};
  const pick = (vals, dflt) => { for (const raw of vals) { const v = Number(raw);
    if (isFinite(v) && v > 0 && v < 8.5) return v; } return dflt; };
  const vars = {
    '--geo-cue': pick([el.character && el.character.leftIn, g.cue, g.characterX], 3.50),
    '--geo-parenthetical': pick([el.parenthetical && el.parenthetical.leftIn, g.parenthetical], 3.00),
    '--geo-transition-right': pick([el.transition && el.transition.rightIn, g.transitionRight], 7.10),
    '--geo-asterisk': pick([g.revisionAsteriskIn, g.asterisk], 7.75),
    '--geo-scene-left': pick([g.sceneNumberLeftIn, g.sceneNumberLeft], 0.75),
    '--geo-scene-right': pick([g.sceneNumberRightIn, g.sceneNumberRight], 7.38),
    '--geo-page-num-right': pick([g.pageNumberRightIn, g.pageNumberRight], 7.25) };
  for (const [k, v] of Object.entries(vars))
    document.documentElement.style.setProperty(k, v + 'in');
}
applyGeometryVars();
/* Typewriter: centre only when caret leaves the middle band (no oscillation
   from scrollIntoView on every focus/repaginate). */
function centerCaret(ta) {
  const view = $('#editorScroll'); if (!view || !ta) return;
  const vr = view.getBoundingClientRect(), tr = ta.getBoundingClientRect();
  const mid = vr.top + vr.height / 2, y = tr.top + tr.height / 2;
  if (Math.abs(y - mid) < vr.height * 0.18) return;
  view.scrollTop += (y - mid);
}
/* First-run welcome: non-modal card, shown once, dismissal persisted. */
function dismissWelcome() {
  try { localStorage.setItem('scenarist-welcome-dismissed', '1'); } catch (e) {}
  const el = $('#welcomeCard'); if (el) el.remove();
}
function renderWelcome() {
  let dismissed = false;
  try { dismissed = localStorage.getItem('scenarist-welcome-dismissed') === '1'; } catch (e) {}
  if (dismissed) return;
  let el = $('#welcomeCard');
  if (!el) { el = document.createElement('div'); el.id = 'welcomeCard';
    el.setAttribute('role', 'region'); el.setAttribute('aria-label', PT('welcomeTitle'));
    document.body.appendChild(el); }
  el.innerHTML = '<button id="welcomeClose" aria-label="' + esc(PT('welcomeDismiss')) + '">' + icon('close', 14) + '</button>'
    + '<h2>' + esc(PT('welcomeTitle')) + '</h2><p>' + esc(PT('welcomeBody')) + '</p>'
    + '<div class="row"><button id="welcomeSample" class="primary">' + icon('check', 14) + '<span class="btnLabel">' + esc(PT('welcomeSample')) + '</span></button>'
    + '<button id="welcomeTemplate" class="quiet">' + icon('templates', 14) + '<span class="btnLabel">' + esc(PT('welcomeTemplate')) + '</span></button>'
    + '<button id="welcomeBlank" class="quiet">' + icon('new', 14) + '<span class="btnLabel">' + esc(PT('welcomeBlank')) + '</span></button>'
    + '<button id="welcomeShortcuts" class="quiet">' + icon('shortcuts', 14) + '<span class="btnLabel">' + esc(PT('welcomeShortcuts')) + '</span></button></div>';
  $('#welcomeClose').addEventListener('click', dismissWelcome);
  $('#welcomeSample').addEventListener('click', () => { dismissWelcome(); switchView('editor'); });
  $('#welcomeTemplate').addEventListener('click', () => { dismissWelcome();
    if (typeof openTemplatesModal === 'function') openTemplatesModal(); });
  $('#welcomeBlank').addEventListener('click', () => { dismissWelcome();
    if (typeof menuAction === 'function') menuAction('new'); });
  $('#welcomeShortcuts').addEventListener('click', () => openHelpModal());
}
let lastFocusBeforeModal = null;
const modalFocusStack = [];
function rememberModalOpener() {
  const active = document.activeElement;
  // A modal replacing another modal (snapshots -> diff, beat re-edit) must
  // not overwrite the original opener with a button inside the old modal.
  if (active && active.closest && active.closest('#docModal,#helpModal')) return;
  lastFocusBeforeModal = active;
  modalFocusStack.push(active);
  if (modalFocusStack.length > 8) modalFocusStack.shift();
}
function restoreModalFocus() {
  // Pop until a still-connected opener is found (nested/replaced modals).
  while (modalFocusStack.length) {
    const target = modalFocusStack.pop();
    if (target && target.focus && document.contains(target) &&
        !target.closest('#docModal,#helpModal')) {
      lastFocusBeforeModal = target; target.focus(); return;
    }
  }
  if (lastFocusBeforeModal && lastFocusBeforeModal.focus &&
      document.contains(lastFocusBeforeModal) &&
      !lastFocusBeforeModal.closest('#docModal,#helpModal')) {
    lastFocusBeforeModal.focus(); return; }
  const tab = document.querySelector('#modes button.active') ||
    document.querySelector('#modes button');
  if (tab) tab.focus();
}
/* Tab trap for aria-modal dialogs and transient popovers: Tab cycles inside
   the container instead of escaping to the background page. */
function trapTab(container, e) {
  if (e.key !== 'Tab' || !container || container.hidden) return;
  const items = [...container.querySelectorAll(
    'button:not([disabled]),input:not([disabled]),select:not([disabled]),' +
    'textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) { e.preventDefault(); return; }
  const next = qaTrapTabIndex(items.length, items.indexOf(document.activeElement),
    e.shiftKey);
  e.preventDefault();
  items[next].focus();
}
function openHelpModal() { rememberModalOpener();
  $('#helpModal').hidden = false; const c = $('#helpClose'); if (c) c.focus(); }
function closeHelpModal() { $('#helpModal').hidden = true; restoreModalFocus(); }

function docName() { return currentPath ? currentPath.split(/[\\/]/).pop() : (state.title || 'Untitled'); }
function syncDocState() { if (window.api && window.api.setDocState) window.api.setDocState({ dirty, name: docName() });
  if (typeof recordRecent === 'function') recordRecent(); }
function markDirty() { dirty = true; stateRev++; syncDocState(); persist(); if (typeof p4OnDirty === 'function') p4OnDirty();
  if (typeof renderWorkflow === 'function') { clearTimeout(workflowTimer);
    workflowTimer = setTimeout(() => { try { renderWorkflow(); } catch (e) {} }, 600); } }
let sessionGen = window.__scenaristSessionGen || 0, slimWarnedAt = 0;
function persistNow() {
  clearTimeout(saveTimer); saveTimer = null;
  ensureProjectId(state); // autosave carries the identity it will reload
  const note = $('#savedNote');
  // One envelope binds state+path+dirty+libraryId+generation: a crash
  // mid-switch can no longer reload the new project under the old
  // project's path/library entry (which then overwrote it on save).
  const gen = ++sessionGen;
  let libId = null;
  try { libId = currentLibraryId; } catch (e) { /* TDZ: pre-launcher */ }
  if (!libId && window.__scenaristSessionLibraryId)
    libId = window.__scenaristSessionLibraryId;
  const envelope = st => JSON.stringify({ __scenaristSession: 1, gen,
    path: currentPath, dirty, libraryId: libId || null,
    projectId: state.projectId, state: st });
  const sessionJson = JSON.stringify({ path: currentPath, dirty, gen,
    libraryId: libId || null, projectId: state.projectId });
  let r;
  try {
    r = qaWriteSession(localStorage, envelope(state), sessionJson);
    if (!r.ok && !r.metaFailed) { // quota: retry without snapshots/frame images
      const slim = qaWriteSession(localStorage,
        envelope(qaSlimStateForAutosave(state)), sessionJson);
      if (slim.ok) { r = { ok: true, prunedBackup: true, slimmed: true };
        // Explicit, not a vague "pruned" note: the autosave copy lost
        // snapshots + frame images (live project untouched).
        if (Date.now() - slimWarnedAt > 60000) { slimWarnedAt = Date.now();
          toast(polishLang() === 'ro'
            ? 'Autosave redus din lipsă de spațiu: snapshot-urile și imaginile cadrelor NU sunt în copia de recuperare. Salvează proiectul într-un fișier.'
            : 'Autosave slimmed for space: snapshots and frame images are NOT in the recovery copy. Save the project to a file.', true); } }
      else if (slim.metaFailed) r = slim; // surface meta failure, not quota
    }
    // metaFailed: project is saved but session meta is stale — the note
    // below reports autosaveFailed instead of claiming success.
  } catch (e) { r = { ok: false }; }
  if (!note) return r.ok;
  const time = new Date().toLocaleTimeString('en-GB');
  note.textContent = !r.ok ? PT('autosaveFailed')
    : r.slimmed ? (polishLang() === 'ro'
        ? 'Autosave redus (fără snapshot-uri/imagini) ' + time
        : 'Autosave slimmed (no snapshots/images) ' + time)
    : PT(r.prunedBackup ? 'autosavePruned' : 'autosavedAt', { time });
  return r.ok;
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 250);
}
/* Never lose the debounced autosave to a window close / tab hide. */
window.addEventListener('beforeunload', () => { if (saveTimer) persistNow(); });
window.addEventListener('pagehide', () => { if (saveTimer) persistNow(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && saveTimer) persistNow();
});
const scenesMemo = qaMakeRevMemo();
function scenes() {
  return scenesMemo(stateRev, state.blocks, () => L.scenesOf(state.blocks));
}
function currentScene() { const sc = scenes(); return sc.find(s => s.id === selSceneId) || sc[0] || null; }

/* ---------- undo / redo (own history; structural ops survive) ---------- */
const undoStack = [], redoStack = []; let typingSnapshotAt = 0;
/* Snapshots carry currentPath: clearing on project open/new/library switch
   stops Ctrl+Z from restoring the previous project (and its file path)
   over the one just opened. */
function clearUndoHistory() {
  undoStack.length = 0; redoStack.length = 0; typingSnapshotAt = 0;
  // Project switch: a table read of the old project must not keep
  // speaking over the new one. tablePlayer is declared later (TDZ on
  // very early calls), hence the guard.
  try { if (tablePlayer.playing) stopTableRead(true); } catch (e) {}
  try { budgetDraft = null; budgetSettingsDraft = null; } catch (e) {}
}
/* sceneMeta is a plain object keyed by block id: an id like 'constructor'
   or '__proto__' must not resolve through the prototype chain (the
   inspector used to edit Object's constructor instead of a meta entry).
   Reads go through sceneMetaOf; writes through sceneMetaEntry, which
   creates a real own entry (defineProperty so '__proto__' is data). */
function sceneMetaOf(id) {
  const meta = state && state.sceneMeta;
  if (!meta || typeof meta !== 'object' ||
      !Object.prototype.hasOwnProperty.call(meta, id)) return {};
  const m = meta[id];
  return (m && typeof m === 'object') ? m : {};
}
function sceneMetaEntry(id) {
  if (!state.sceneMeta || typeof state.sceneMeta !== 'object') state.sceneMeta = {};
  if (Object.prototype.hasOwnProperty.call(state.sceneMeta, id) &&
      state.sceneMeta[id] && typeof state.sceneMeta[id] === 'object')
    return state.sceneMeta[id];
  const entry = { synopsis: '', color: '#f07818', status: 'Draft',
    threads: [], omitted: false };
  Object.defineProperty(state.sceneMeta, id, { value: entry, writable: true,
    enumerable: true, configurable: true });
  return entry;
}
function snapshotState() { return JSON.stringify({ state, currentPath }); }
function pushUndo(force) {
  const now = Date.now();
  if (!force && now - typingSnapshotAt < 1500) return;
  // A structural (forced) snapshot is the PRE-op state; typing right
  // after it needs its own snapshot of the post-op state, or one undo
  // eats both the typing and the structural change. Reset the typing
  // clock on force so the next keystroke snapshots.
  typingSnapshotAt = force ? 0 : now;
  undoStack.push(snapshotState()); qaCapStack(undoStack, 100); qaCapStackBytes(undoStack);
  redoStack.length = 0;
}
function restoreSnapshot(json) {
  const keepProjectId = state && state.projectId;
  try { const o = JSON.parse(json); state = L.normalizeState(o.state); ensureP3(state); ensureWriter(state);
    if (L.isValidProjectId(keepProjectId)) state.projectId = keepProjectId;
    if (typeof ensureP4 === 'function') ensureP4(state);
    currentPath = o.currentPath || null; }
  catch (e) { return; }
  qaNormalizeDual(state.blocks);
  markDirty(); renderEditor(focusId); renderProduction(); renderCorkboard(); renderOutline(); renderBeats(); renderSchedule();
  if (currentView === 'callsheets' && typeof renderCallSheets === 'function') renderCallSheets();
  if (currentView === 'package' && typeof renderPackage === 'function') renderPackage();
  if (currentView === 'tableread' && typeof renderTableRead === 'function') renderTableRead();
  if (currentView === 'storyboard') renderStoryboard();
  if (typeof applyLanguage === 'function') applyLanguage();
}
function doUndo() { if (!undoStack.length) { toast(PT('nothingToUndo')); return; }
  typingSnapshotAt = 0;
  redoStack.push(snapshotState()); qaCapStack(redoStack, 100); qaCapStackBytes(redoStack); restoreSnapshot(undoStack.pop()); }
function doRedo() { if (!redoStack.length) { toast(PT('nothingToRedo')); return; }
  typingSnapshotAt = 0;
  undoStack.push(snapshotState()); qaCapStack(undoStack, 100); qaCapStackBytes(undoStack); restoreSnapshot(redoStack.pop()); }

/* ---------- editor: visual page-by-page pagination (P2) ---------- */
let pagination = null, repaginateTimer = null, chromeTimer = null;
function settings() {
  if (!state.settings) state.settings = L.normalizeState(state).settings;
  // Default ON: existing/imported projects may lack the key; undefined
  // must not silently disable auto (CONT'D) (Fredy bug).
  if (state.settings.autoContd === undefined) state.settings.autoContd = true;
  return state.settings;
}
function sceneIndexOf(blockId) { const s = scenes().find(x => x.id === blockId); return s ? s.index : null; }
function currentPageOf(blockId) { return pagination && blockId ? (pagination.pageOfBlock[blockId] || 1) : 1; }
function updatePageNote() {
  const el = $('#pageNote'); if (!el) return;
  el.textContent = pagination ? PT('pageOf', {
      page: (focusId && pagination.labelOfBlock && pagination.labelOfBlock[focusId]
        ? pagination.labelOfBlock[focusId] : currentPageOf(focusId)),
      total: pagination.pageCount })
    + (state.lock && state.lock.pages && state.lock.pages.locked ? PT('lockedSuffix') : '') : '';
}
function paginationSignature(pg) {
  if (!pg) return '';
  return pg.pages.map(items => items.map(it => it.kind === 'dualGroup' ? 'dual'
    : (it.blockId || it.kind) + ':' + (it.part || '') + ':' + (it.lines || 0)
      + ':' + (it.start || 0) + '-' + (it.end || 0) + (it.more ? 'M' : '')).join(',')).join('|');
}
function scheduleRepaginate() {
  clearTimeout(repaginateTimer);
  repaginateTimer = setTimeout(() => {
    const active = document.activeElement;
    const id = active && active.dataset ? active.dataset.id : focusId;
    const caret = active && active.dataset && active.selectionStart != null
      ? (+active.dataset.start || 0) + active.selectionStart : null;
    /* Typing that does not move any block across a page/segment boundary
       needs no DOM rebuild: the current textarea already shows the text.
       This keeps caret, scroll and focus untouched on most pauses. */
    try {
      const next = computePagination();
      if (pagination && paginationSignature(next) === paginationSignature(pagination)) {
        pagination = next; updatePageNote(); return;
      }
    } catch (e) { /* fall through to full render */ }
    renderEditor(id, caret);
  }, 800);
}
function scheduleChrome() { // navigator/stats are not per-keystroke work on long scripts
  clearTimeout(chromeTimer);
  chromeTimer = setTimeout(() => {
    renderNavigator(); renderStats();
    // slugline typed/renamed without repagination still syncs board+strip
    if (typeof syncSceneCardsNow === 'function') {
      syncSceneCardsNow(); renderWriteStrip();
    }
  }, 350);
}
function makeTextarea(b, segItem) {
  const ta = document.createElement('textarea');
  ta.className = 'blk ' + b.kind;
  ta.value = segItem.part === 'full' ? b.text : segItem.text;
  ta.dataset.id = b.id; ta.dataset.start = segItem.start; ta.dataset.end = segItem.end;
  ta.dataset.part = segItem.part; ta.rows = Math.max(1, segItem.lines);
  ta.style.height = Math.max(16, segItem.lines * 16) + 'px';
  ta.spellcheck = true; // all elements (custom dictionary in Inspector)
  ta.placeholder = b.kind === 'sceneHeading' ? 'INT. LOCATION - DAY' : b.kind === 'character' ? 'CHARACTER' : '';
  ta.setAttribute('aria-label', b.kind);
  ta.addEventListener('input', () => onInput(b, ta));
  ta.addEventListener('keydown', e => onKey(e, b, ta));
  ta.addEventListener('paste', e => onPaste(e, b, ta));
  ta.addEventListener('focus', () => { focusId = b.id; updatePageNote(); updateElementNote(); tcFocusBlock(b);
    const sc = scenes().find(s => s.blocks.some(x => x.id === b.id));
    if (sc && sc.id !== selSceneId) { selSceneId = sc.id; renderNavigator(); renderInspector(); }
    if (settings().typewriter) centerCaret(ta); });
  ta.addEventListener('blur', () => { tcBlurBlock(b);
    if (b.kind === 'character') setTimeout(applyAutoContdAndRefresh, 0); });
  return ta;
}
function blockWrap(b, segItem) {
  const wrap = document.createElement('div'); wrap.className = 'blkWrap';
  const firstSeg = segItem.part !== 'middle' && segItem.part !== 'last';
  const pend = firstSeg ? pendingChangeFor(b.id) : null;
  if (pend) wrap.classList.add('tcChanged', pend.type === 'insert' ? 'tcInsert' : 'tcModify');
  const gutter = document.createElement('span'); gutter.className = 'gutter';
  let g = '';
  if (pend) g += '<span class="tcMark" title="' + esc(PT('pendingChangeTitle')) + '">\u00B1</span>';
  const cc = firstSeg ? commentCountFor(b.id) : 0;
  if (cc) g += '<span class="cmtBadge" data-cmt="' + esc(b.id) + '" tabindex="0" role="button" aria-label="' + cc + ' ' + esc(PT('commentsLabel')) + '" title="' + cc + ' ' + esc(PT('commentsLabel')) + '">C\u00B7' + cc + '</span>';
  gutter.innerHTML = g; wrap.appendChild(gutter);
  if (showSceneNumbers && b.kind === 'sceneHeading' && firstSeg) {
    const lbl = esc(sceneLabelOf(b.id));
    wrap.insertAdjacentHTML('beforeend',
      '<span class="sceneNumL" aria-hidden="true">' + lbl + '</span>'
      + '<span class="sceneNumR" aria-hidden="true">' + lbl + '</span>');
  }
  if (state.revision.enabled && b.rev && firstSeg)
    wrap.insertAdjacentHTML('beforeend', '<span class="revMarkR" aria-hidden="true">*</span>');
  const badge = gutter.querySelector('[data-cmt]');
  if (badge) {
    const open = () => { focusId = b.id; toggleInspector(true); renderInspector(); };
    badge.addEventListener('click', open);
    badge.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  wrap.appendChild(makeTextarea(b, segItem));
  return wrap;
}
function renderEditor(keepFocus, caret) {
  pagination = computePagination();
  const byId = Object.create(null); state.blocks.forEach(b => byId[b.id] = b);
  const page = $('#page'); page.innerHTML = '';
  $('#pageWrap').style.width = settings().pageSize === 'A4' ? '794px' : '816px';
  const omittedAfter = {};
  (pagination.omitted || []).forEach(o => {
    const k = (o.afterPageIndex == null ? -1 : o.afterPageIndex);
    (omittedAfter[k] = omittedAfter[k] || []).push(o); });
  const addOmitted = k => (omittedAfter[k] || []).forEach(o => {
    const sh = document.createElement('div');
    sh.className = 'sheet omittedSheet' + (settings().pageSize === 'A4' ? ' a4' : '');
    sh.innerHTML = '<div class="pageNum">' + esc(o.label) + '.</div><div class="omittedWord">OMITTED</div>';
    page.appendChild(sh); });
  addOmitted(-1);
  pagination.pages.forEach((items, pi) => {
    const sheet = document.createElement('div');
    sheet.className = 'sheet' + (settings().pageSize === 'A4' ? ' a4' : '');
    sheet.dataset.page = pi + 1;
    if (settings().coloredRevisionPages) {
      const revBlock = items.map(it => byId[it.blockId]).find(b => b && b.rev);
      if (revBlock) { sheet.classList.add('revTint');
        const tint = revisionTint(revBlock.rev);
        if (tint && qaSafeColor(tint, '') === tint) { sheet.style.background = tint; sheet.style.setProperty('--pageText', '#1a1a1a'); } }
    }
    if (settings().headerText) { const h = document.createElement('div');
      h.className = 'pageHeader'; h.textContent = settings().headerText; sheet.appendChild(h); }
    if (settings().pageNumStyle !== 'none' && pi > 0) { const n = document.createElement('div');
      n.className = 'pageNum';
      n.textContent = pageLabel(pi) + (settings().pageNumStyle === 'number-dot' ? '.' : '');
      sheet.appendChild(n); }
    if (settings().watermarkOn && settings().watermarkText) { const w = document.createElement('div');
      w.className = 'wm'; w.textContent = settings().watermarkText; sheet.appendChild(w); }
    items.forEach(it => {
      if (it.kind === 'contdCue') { const d = document.createElement('div');
        d.className = 'contdCue'; d.textContent = it.text; sheet.appendChild(d); return; }
      if (it.kind === 'dualGroup') {
        const row = document.createElement('div'); row.className = 'dualRow';
        [it.left, it.right].forEach(side => { const col = document.createElement('div');
          col.className = 'dualColE';
          side.forEach(sg => { const b = byId[sg.blockId]; if (b) col.appendChild(blockWrap(b, sg)); });
          row.appendChild(col); });
        sheet.appendChild(row); return;
      }
      const b = byId[it.blockId]; if (!b) return;
      sheet.appendChild(blockWrap(b, it));
      if (it.more) { const d = document.createElement('div');
        d.className = 'moreMark'; d.textContent = '(MORE)'; sheet.appendChild(d); }
    });
    page.appendChild(sheet);
    addOmitted(pi);
  });
  if (keepFocus) {
    const tas = [...page.querySelectorAll('textarea[data-id="' + selAttr(keepFocus) + '"]')];
    if (tas.length) {
      let ta = tas[tas.length - 1];
      if (caret != null) ta = tas.find(t => caret >= +t.dataset.start && caret <= +t.dataset.end) || ta;
      const view = $('#editorScroll');
      const keepScroll = view && !settings().typewriter ? view.scrollTop : null;
      try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); }
      const pos = caret == null ? ta.value.length
        : Math.max(0, Math.min(caret - (+ta.dataset.start || 0), ta.value.length));
      ta.setSelectionRange(pos, pos);
      if (settings().typewriter) centerCaret(ta);
      else if (view && keepScroll != null) view.scrollTop = keepScroll;
    }
  }
  updatePageNote();
  renderNavigator(); renderInspector(); renderStats(); persist();
  if (typeof renderWriteStrip === 'function') {
    syncSceneCardsNow(); renderWriteStrip();
  }
}
function markRevision(b) { if (state.revision.enabled && state.revision.color !== 'White') b.rev = state.revision.color; }
function syncSegment(b, ta) { // fold a page-segment edit back into the full block text
  // A block is one logical line: a newline smuggled into a segment
  // (drag-drop text, IME, single-line paste with trailing \n) must not
  // inject a line break into b.text and corrupt pagination/exports.
  if (/[\r\n]/.test(ta.value)) {
    const p = ta.selectionStart, q = ta.selectionEnd;
    // Map caret through the collapse: CRLF is one space, so reusing
    // raw offsets landed the caret a character late per CRLF.
    const mapPos = pos => ta.value.slice(0, pos)
      .replace(/\r\n?|\n/g, ' ').length;
    ta.value = ta.value.replace(/\r\n?|\n/g, ' ');
    try { ta.setSelectionRange(mapPos(p), mapPos(q)); } catch (e) {}
  }
  if (ta.dataset.part === 'full') { b.text = ta.value; return; }
  const start = +ta.dataset.start, end = +ta.dataset.end;
  const delta = ta.value.length - (end - start);
  b.text = b.text.slice(0, start) + ta.value + b.text.slice(end);
  ta.dataset.end = start + ta.value.length;
  // Sibling segments of the same block keep stale start/end until the
  // debounced repagination; editing one in that window folded it at
  // the old offset and duplicated/lost characters. Shift them now.
  if (delta && typeof document !== 'undefined') {
    document.querySelectorAll('textarea.blk[data-id="' + selAttr(b.id) + '"]')
      .forEach(other => {
        if (other === ta || other.dataset.part === 'full') return;
        if (+other.dataset.start >= end) {
          other.dataset.start = +other.dataset.start + delta;
          other.dataset.end = +other.dataset.end + delta;
        }
      });
  }
}
function fullCaret(ta) { return (+ta.dataset.start || 0) + (ta.selectionStart || 0); }
function maybeConvertSlugline(b, ta) {
  const text = (ta ? ta.value : b.text || '').trim();
  if (!L.isSlugline(text) || !/^\S+\s/.test(text)) return false;
  // Action/general converts on INT./EXT. + space (FD behaviour).
  // Dialogue/character only on a strong slugline (location - time),
  // so a spoken "INT. ..." line is not stolen mid-dialogue.
  const strong = /^(INT\.?|EXT\.?|INT\.?\/EXT\.?|EXT\.?\/INT\.?|EST\.?)\s+.+\s[-–—]\s+\S+/i.test(text);
  if (b.kind !== 'action' && !(strong &&
      ['dialogue','character','parenthetical','centered','section'].includes(b.kind)))
    return false;
  b.kind = 'sceneHeading'; delete b.sub; selSceneId = b.id;
  if (ta) { ta.className = 'blk sceneHeading';
    ta.placeholder = 'INT. LOCATION - DAY'; }
  return true;
}
function onInput(b, ta) {
  try { performance.mark('scenarist-input'); } catch (e) {}
  redoStack.length = 0; // typing after undo invalidates redo at once
  pushUndo(false);
  const before = b.text;
  syncSegment(b, ta); markRevision(b);
  if (b.kind === 'character') {
    if (/\(CONT'D\)/i.test(before) && !/\(CONT'D\)/i.test(b.text)) b.contdOptOut = true; // user removed it: respect that
    if (b.autoContd && !/\(CONT'D\)\s*$/i.test(b.text.trim())) delete b.autoContd;
  }
  maybeConvertSlugline(b, ta);
  if (L.CAPS_KINDS.includes(b.kind) && ta.value !== ta.value.toUpperCase()) {
    const p = ta.selectionStart, q = ta.selectionEnd;
    // ß -> SS (and friends) change length: map the caret through the
    // uppercased prefix instead of reusing raw offsets.
    const upP = ta.value.slice(0, p).toUpperCase().length;
    const upQ = ta.value.slice(0, q).toUpperCase().length;
    ta.value = ta.value.toUpperCase(); syncSegment(b, ta);
    ta.setSelectionRange(upP, upQ);
  }
  markDirty(); scheduleChrome(); scheduleRepaginate(); showAutocomplete(b, ta); tcScheduleRecord(b);
}
function applyAutoContdAndRefresh() {
  const changed = L.applyAutoContd(state.blocks, settings().autoContd);
  if (!changed.length) return;
  markDirty();
  const active = document.activeElement;
  const id = active && active.dataset ? active.dataset.id : focusId;
  const caret = active && active.dataset && active.selectionStart != null ? fullCaret(active) : null;
  renderEditor(id, caret);
}
function insertAfter(b, kind, text, dual, skipUndo) {
  if (!skipUndo) pushUndo(true);
  const nb = L.block(kind, text || ''); if (dual) nb.dual = dual;
  const i = state.blocks.findIndex(x => x.id === b.id);
  state.blocks.splice(i + 1, 0, nb); markDirty(); renderEditor(nb.id, 0); return nb;
}
function groupRange(i) { // character..dialogue group containing index i
  let start = i; while (start > 0 && ['dialogue','parenthetical'].includes(state.blocks[start].kind)) start--;
  let end = start; while (end + 1 < state.blocks.length && ['dialogue','parenthetical'].includes(state.blocks[end + 1].kind)) end++;
  return [start, end];
}
function toggleDual(b, opts) {
  opts = opts || {};
  const i = state.blocks.findIndex(x => x.id === b.id);
  if (!['character','dialogue','parenthetical'].includes(b.kind)) { toast(PT('dualNeedBlock'), true); return; }
  const [s1, e1] = groupRange(i);
  if (!state.blocks[s1].dual) {
    const nextI = e1 + 1;
    if (!state.blocks[nextI] || state.blocks[nextI].kind !== 'character') {
      toast(PT('dualNeedSecond'), true); return; }
  }
  if (!opts.skipUndo) pushUndo(true);
  if (state.blocks[s1].dual) { // turn off for this + paired group
    for (let j = s1; j <= e1; j++) delete state.blocks[j].dual;
    const [s2, e2] = groupRange(Math.min(e1 + 1, state.blocks.length - 1));
    if (state.blocks[s2] && state.blocks[s2].kind === 'character')
      for (let j = s2; j <= e2; j++) delete state.blocks[j].dual;
  } else {
    const [s2, e2] = groupRange(e1 + 1);
    for (let j = s1; j <= e1; j++) state.blocks[j].dual = 'left';
    for (let j = s2; j <= e2; j++) state.blocks[j].dual = 'right';
  }
  qaNormalizeDual(state.blocks);
  markDirty(); renderEditor(b.id, opts.caret);
}
function onPaste(e, b, ta) {
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (!text || !/\n/.test(text)) return; // single line: native plain-text paste
  e.preventDefault();
  const parsed = L.parseFountain(text);
  // Title/Author metadata: adopt when empty, otherwise say so (never drop silently).
  const notes = [];
  const adoptMeta = () => {
    if (parsed.title) {
      if (!state.title) { state.title = parsed.title; notes.push(PT('pasteTitleAdopted', { title: parsed.title })); }
      else if (state.title !== parsed.title) notes.push(PT('pasteTitleKept', { title: parsed.title }));
    }
    if (parsed.author) {
      if (!state.author) { state.author = parsed.author; notes.push(PT('pasteAuthorAdopted', { author: parsed.author })); }
      else if (state.author !== parsed.author) notes.push(PT('pasteAuthorKept', { author: parsed.author }));
    }
  };
  const realBlocks = parsed.blocks.filter(x => x.text.trim() && x.text.trim() !== 'INT.');
  if (!realBlocks.length) { // metadata-only paste
    if (parsed.title || parsed.author) { pushUndo(true); adoptMeta(); markDirty(); renderStats();
      toast(notes.join(' ')); }
    return;
  }
  pushUndo(true); syncSegment(b, ta); adoptMeta();
  const pos = fullCaret(ta), before = b.text.slice(0, pos),
    after = b.text.slice(pos + Math.max(0, ta.selectionEnd - ta.selectionStart));
  const plan = qaPlanPaste(parsed.blocks, b.kind, before, after);
  if (!plan) return;
  const origDual = b.dual;
  b.kind = plan.firstKind; b.text = plan.firstText;
  if (plan.firstDual) b.dual = plan.firstDual;
  else if (!before) delete b.dual;
  const inserted = plan.insert.map(x => {
    const nb = L.block(x.kind, x.text);
    if (x.dual) nb.dual = x.dual;
    else if (origDual && x.kind === b.kind && plan.focusInsert >= 0
      && x === plan.insert[plan.insert.length - 1] && after) nb.dual = origDual;
    return nb;
  });
  const i = state.blocks.findIndex(x => x.id === b.id);
  // Chunked: spreading a huge paste (100k+ blocks) into splice() blows
  // the argument/stack limit and loses the whole paste.
  for (let off = 0; off < inserted.length; off += 8192)
    state.blocks.splice(i + 1 + off, 0, ...inserted.slice(off, off + 8192));
  qaNormalizeDual(state.blocks);
  markDirty();
  if (plan.focusInsert >= 0) renderEditor(inserted[plan.focusInsert].id, plan.focusCaret);
  else renderEditor(b.id, plan.focusCaret);
  toast([PT('pasteBlocks', { count: parsed.blocks.length }), ...notes].join(' '));
}
let lastEmptySpace = { id:'', at:0 };
function onKey(e, b, ta) {
  // v2.4.0 Final Draft Elements menu: Ctrl+Space anywhere in a block,
  // or Space twice quickly at the start of an empty block (FD behaviour).
  // Mid-sentence double-space typing is untouched.
  if ((e.ctrlKey || e.metaKey) && e.code === 'Space' && !e.shiftKey) {
    e.preventDefault(); syncSegment(b, ta); openElementsMenu(b, ta); return;
  }
  if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey &&
      ta.selectionStart === ta.selectionEnd &&
      (+ta.dataset.start || 0) === 0) {
    const onlySpace = b.text === ' ' && ta.selectionStart === 1;
    const emptyStart = !b.text && ta.selectionStart === 0;
    const now = Date.now();
    if (onlySpace && lastEmptySpace.id === b.id &&
        now - lastEmptySpace.at < 700) {
      // Second Space quickly after a lone leading space: Elements menu.
      e.preventDefault(); lastEmptySpace = { id:'', at:0 };
      b.text = ''; ta.value = '';
      openElementsMenu(b, ta); return;
    }
    if (emptyStart) {
      // Do NOT swallow the first Space (it was eaten when the next key
      // was not Space): let it insert natively, remember when, and a
      // slow second Space stays a plain second space.
      lastEmptySpace = { id:b.id, at:now };
    }
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !b.text.trim() && ta.selectionStart === 0 && ta.selectionEnd === 0 &&
      (+ta.dataset.start || 0) === 0) {
    e.preventDefault(); syncSegment(b, ta);
    openSnippetPicker({ blockId: b.id, start: 0, end: 0 }); return;
  }
  const ac = $('#autocomplete');
  if (!ac.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); moveAc(e.key === 'ArrowDown' ? 1 : -1); return; }
  if (!ac.hidden && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey &&
      !e.metaKey && !e.altKey && acItems.length &&
      (ac.querySelector('.hl') ||
       acItems[0].toUpperCase() !== b.text.trim().toUpperCase())) {
    e.preventDefault(); acceptAc(b, ta); return; }
  if (e.key === 'Escape' && !ac.hidden) { e.preventDefault(); e.stopPropagation(); hideAc(); return; }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && (e.key === 'B' || e.key === 'b')) { e.preventDefault(); moveBlockToScratchpad(b); return; }
  if (mod && L.SHORTCUTS[e.key]) { e.preventDefault(); pushUndo(true); syncSegment(b, ta);
    b.kind = L.SHORTCUTS[e.key]; delete b.sub; qaNormalizeDual(state.blocks);
    markDirty(); renderEditor(b.id, fullCaret(ta)); return; }
  if (mod && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); syncSegment(b, ta); toggleDual(b); return; }
  if (e.isComposing || e.keyCode === 229) return; // IME composition owns Enter/Tab
  if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
    e.preventDefault(); hideAc(); syncSegment(b, ta);
    const pos = fullCaret(ta), before = b.text.slice(0, pos), after = b.text.slice(pos + (ta.selectionEnd - ta.selectionStart));
    pushUndo(true); // snapshot BEFORE truncating, or undo loses the split tail
    b.text = before; maybeConvertSlugline(b, null); tcFlushModify(b);
    const nbIns = insertAfter(b, L.ON_ENTER[b.kind] || 'action', after, b.dual, true);
    if (qaNormalizeDual(state.blocks)) renderEditor(nbIns.id, 0);
    tcRecordInsert(nbIns, b);
    if (b.kind === 'character') applyAutoContdAndRefresh();
  } else if (e.key === 'Tab' && !mod && !e.altKey) {
    // Ctrl/Alt+Tab belong to region cycling / the OS, not element type.
    e.preventDefault(); hideAc(); pushUndo(true); syncSegment(b, ta);
    b.kind = (e.shiftKey ? L.ON_SHIFT_TAB : L.ON_TAB)[b.kind] || 'action';
    delete b.sub; // a lyric/general sub must not ride onto the new kind
    qaNormalizeDual(state.blocks);
    markDirty(); renderEditor(b.id, fullCaret(ta));
  } else if (e.key === 'Backspace' && !mod && !e.altKey && ta.selectionStart === 0 && ta.selectionEnd === 0) {
    if (+ta.dataset.start > 0) { // start of a page segment, not of the block: step back a character
      e.preventDefault(); syncSegment(b, ta); pushUndo(true);
      const pos = Math.max(0, fullCaret(ta) - 1);
      b.text = b.text.slice(0, pos) + b.text.slice(pos + 1);
      markDirty(); renderEditor(b.id, pos); return;
    }
    const i = state.blocks.findIndex(x => x.id === b.id);
    if (i <= 0) return;
    e.preventDefault(); pushUndo(true); hideAc(); syncSegment(b, ta);
    const prev = state.blocks[i - 1]; const caret = prev.text.length;
    tcRecordDelete(b, prev);
    prev.text += b.text; state.blocks.splice(i, 1);
    if (!state.blocks.length) state.blocks = [L.block('action','')];
    qaNormalizeDual(state.blocks);
    markDirty(); renderEditor(prev.id, caret);
  } else if (e.key === 'Delete' && !mod && !e.altKey && ta.selectionStart === ta.value.length && ta.selectionEnd === ta.value.length) {
    if (+ta.dataset.end < b.text.length) { e.preventDefault(); syncSegment(b, ta); pushUndo(true);
      const pos = fullCaret(ta);
      b.text = b.text.slice(0, pos) + b.text.slice(pos + 1);
      markDirty(); renderEditor(b.id, pos); return; }
    const i = state.blocks.findIndex(x => x.id === b.id);
    if (i < 0 || i >= state.blocks.length - 1) return;
    e.preventDefault(); pushUndo(true); syncSegment(b, ta);
    const caret = b.text.length; tcRecordDelete(state.blocks[i + 1], b);
    b.text += state.blocks[i + 1].text;
    state.blocks.splice(i + 1, 1); qaNormalizeDual(state.blocks);
    markDirty(); renderEditor(b.id, caret);
  }
}
/* autocomplete */
let acItems = [], acIndex = -1, acTa = null;
function showAutocomplete(b, ta) {
  let items = [];
  if (b.kind === 'character') {
    items = qaCueSuggestions(b.text, L.characterNames(state.blocks));
  } else if (b.kind === 'transition') {
    items = L.transitionSuggestions(b.text);
  } else if (b.kind === 'sceneHeading' ||
      ((b.kind === 'action' || b.kind === 'general') &&
       /^(i|in|int|int\.|e|ex|ext|ext\.|est|int\.\/ext\.?)$/i.test(b.text.trim()))) {
    const t = b.text.trim().toUpperCase();
    const times = ['DAY','NIGHT','DAWN','DUSK','CONTINUOUS','LATER','MOMENTS LATER'];
    const timePart = t.match(/-\s*([A-Z ]*)$/);
    if (t.length < 4) items = ['INT. ','EXT. ','INT./EXT. '].filter(x => x.startsWith(t));
    else if (timePart && timePart[1] && !times.includes(timePart[1].trim()))
      items = times.filter(x => x.startsWith(timePart[1].trim()) && x !== timePart[1].trim())
        .map(x => b.text.trim().slice(0, b.text.trim().length - timePart[1].length) + x);
    else if (/-\s*$/.test(t)) items = times.map(x => b.text.trim() + ' ' + x);
    else {
      const head = t.match(/^(INT\.|EXT\.|INT\.\/EXT\.)\s*(.*)$/);
      if (head && head[2] && !head[2].includes(' - '))
        items = L.sluglineLocations(state.blocks)
          .filter(n => n.startsWith(head[2]) && n !== head[2])
          .map(n => head[1] + ' ' + n + ' - ');
      else items = L.locations(state.blocks).filter(n => n !== t && n.startsWith(t));
    }
  }
  items = [...new Set(items)].slice(0, 7); acItems = items; acIndex = -1;
  const ac = $('#autocomplete');
  ta.setAttribute('aria-expanded', items.length ? 'true' : 'false');
  if (!items.length) { ac.hidden = true; ta.removeAttribute('aria-activedescendant'); return; }
  acTa = ta;
  ac.innerHTML = items.map((x, i) => '<div role="option" id="acOpt' + i + '" aria-selected="false" data-i="' + esc(i) + '">' + esc(x) + '</div>').join(''); ac.hidden = false;
  // Measure first, then flip above / clamp inside the viewport.
  const r = ta.getBoundingClientRect();
  const pos = qaAcPosition(r, ac.offsetWidth, ac.offsetHeight,
    window.innerWidth, window.innerHeight);
  ac.style.left = pos.left + 'px'; ac.style.top = pos.top + 'px';
  ac.querySelectorAll('div').forEach(d => d.addEventListener('mousedown', ev => {
    ev.preventDefault(); acIndex = +d.dataset.i; acceptAc(b, ta); }));
}
function moveAc(d) { acIndex = Math.max(0, Math.min(acItems.length - 1, acIndex + d));
  [...$('#autocomplete').children].forEach((el, i) => {
    el.classList.toggle('hl', i === acIndex);
    el.setAttribute('aria-selected', i === acIndex ? 'true' : 'false'); });
  if (acTa && acItems.length) acTa.setAttribute('aria-activedescendant', 'acOpt' + acIndex); }
function acceptAc(b, ta) { if (acIndex < 0) acIndex = 0;
  const accepted = acItems[acIndex]; if (accepted == null) { hideAc(); return; }
  pushUndo(true); b.text = accepted;
  if (/^(INT\.|EXT\.|INT\.\/EXT\.)/.test(b.text)) { b.kind = 'sceneHeading'; delete b.sub; }
  maybeConvertSlugline(b, null); hideAc(); markDirty();
  renderEditor(b.id, b.text.length); applyAutoContdAndRefresh(); }
function hideAc() { $('#autocomplete').hidden = true; acItems = []; acIndex = -1;
  if (acTa) { acTa.setAttribute('aria-expanded', 'false');
    acTa.removeAttribute('aria-activedescendant'); acTa = null; } }

/* ---------- navigator / inspector / stats ---------- */
function renderNavigator() {
  const sc = scenes(); if (!selSceneId && sc[0]) selSceneId = sc[0].id;
  /* v2.0.0: act grouping from section blocks (mockup 2 slim navigator).
     Sections name the act; header shows scene count + share of script. */
  const actOf = {}; let act = '';
  for (const b of state.blocks) {
    if (b.kind === 'section' && b.text.trim()) act = b.text.trim();
    else if (b.kind === 'sceneHeading') actOf[b.id] = act;
  }
  const actCounts = {};
  sc.forEach(s => { const a = actOf[s.id] || ''; actCounts[a] = (actCounts[a] || 0) + 1; });
  const grouped = Object.keys(actCounts).some(a => a);
  let lastAct = null;
  $('#sceneList').innerHTML = sc.map(s => { const m = sceneMetaOf(s.id);
    let head = '';
    const a = actOf[s.id] || '';
    if (grouped && a !== lastAct) {
      lastAct = a;
      const n = actCounts[a] || 0;
      head = '<div class="navAct"><span>' + esc(a || STR('scenes')) + '</span>' +
        '<span class="navActCount">' + n + '</span></div>' +
        '<div class="navActBar" aria-hidden="true"><i style="width:' +
        Math.round(100 * n / Math.max(1, sc.length)) + '%"></i></div>';
    }
    return head + '<div class="sceneItem' + (s.id === selSceneId ? ' sel' : '') + '" tabindex="0" role="button" data-id="' + esc(s.id) +
      '" title="' + esc(s.heading || '') + '"><span class="sceneNum">' + esc(sceneLabelOf(s.id)) + '</span>' +
      '<span class="sceneMain"><b>' + esc(s.heading || '(' + PT('sceneWord').toLowerCase() + ')') + threadDotsHTML(s.id) +
      '</b><small>' + L.formatEighths(s.eighths) + ' \u00B7 ' + esc(s.characters.join(', ') || PT('noCharacters')) + '</small></span></div>'; }).join('')
    || emptyHTML('emptyScenes');
  document.querySelectorAll('.sceneItem').forEach(el => {
    const go = () => { selSceneId = el.dataset.id; switchView('editor'); renderNavigator(); renderInspector();
      const ta = document.querySelector('textarea.blk[data-id="' + selAttr(selSceneId) + '"]');
      if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); } };
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  if (typeof renderWriteStrip === 'function') renderWriteStrip();
}
function renderInspector() {
  const s = currentScene(), el = $('#inspBody');
  const noteCount = state.blocks.reduce((a, b) => a + (b.text.match(/\[\[/g) || []).length, 0);
  const st = settings();
  let doc = '<h3 style="margin-top:20px">' + esc(PT('documentLabel')) + '</h3>'
    + '<label for="inspPageSize">' + esc(PT('pageSizeLabel')) + '</label><select id="inspPageSize">'
    + ['Letter','A4'].map(x => '<option value="' + esc(x) + '"' + (st.pageSize === x ? ' selected' : '') + '>' + (x === 'Letter' ? PT('usLetter') : 'A4') + '</option>').join('') + '</select>'
    + '<label><input type="checkbox" id="inspAutoContd"' + (st.autoContd ? ' checked' : '') + '> ' + esc(PT('autoContdLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspTypewriter"' + (st.typewriter ? ' checked' : '') + '> ' + esc(PT('typewriterLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspFocusMode"' + (document.body.classList.contains('focusMode') ? ' checked' : '') + '> ' + esc(PT('paragraphFocus')) + '</label>'
    + '<label for="inspHeader">' + esc(PT('headerTextLabel')) + '</label><input type="text" id="inspHeader" value="' + esc(st.headerText) + '" placeholder="' + esc(PT('headerPlaceholder')) + '">'
    + '<label for="inspPageNumStyle">' + esc(PT('pageNumbersLabel')) + '</label><select id="inspPageNumStyle">'
    + [['number-dot',PT('pageNumStandard')],['number','12'],['none',PT('noneWord')]].map(([v,n]) =>
        '<option value="' + esc(v) + '"' + (st.pageNumStyle === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>'
    + '<label><input type="checkbox" id="inspWatermarkOn"' + (st.watermarkOn ? ' checked' : '') + '> ' + esc(PT('watermarkOnLabel')) + '</label>'
    + '<label for="inspWatermark">' + esc(PT('watermarkTextLabel')) + '</label><input type="text" id="inspWatermark" value="' + esc(st.watermarkText) + '">'
    + '<label><input type="checkbox" id="inspSceneNums"' + (showSceneNumbers ? ' checked' : '') + '> ' + esc(PT('showSceneNumbersLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspRevOn"' + (state.revision.enabled ? ' checked' : '') + '> ' + esc(PT('revisionModeLabel')) + '</label>'
    + '<label for="inspRevColor">' + esc(PT('revisionColorLabel')) + '</label><select id="inspRevColor">'
    + revisionColorOptions() + '</select>'
    + '<div style="color:var(--muted);font-size:12px;margin-top:8px">' + esc(PT('inlineNotes', { count: noteCount })) + '</div>'
    + '<button id="inspAddNote" style="margin-top:8px">' + esc(PT('insertNoteBtn')) + '</button>'
    + '<button id="inspScratch" style="margin-top:8px">' + esc(PT('moveScratchBtn')) + '</button>'
    + inspectorDocP3HTML()
    + '<h3 style="margin-top:20px">' + esc(PT('customDict')) + '</h3>'
    + '<div>' + ((state.dictionary || []).map(w => '<span class="chip dictWord">' + esc(w) +
        ' <a href="#" data-deldict="' + esc(w) + '" title="' + esc(PT('removeWord')) + '" aria-label="' + esc(PT('removeWord')) + ' ' + esc(w) + '">x</a></span>').join('')
        || '<span style="color:var(--muted);font-size:12px">' + esc(PT('noCustomWords')) + '</span>') + '</div>'
    + '<label for="inspDictWord">' + esc(PT('addWordLabel')) + '</label><input type="text" id="inspDictWord" placeholder="' + esc(PT('dictPlaceholder')) + '">'
    + '<button id="inspDictAdd" style="margin-top:8px">' + esc(PT('addDictBtn')) + '</button>';
  if (!s) { el.innerHTML = emptyHTML('emptyNoScene') + inspectorSceneP3HTML(null) + doc;
    wireInspectorSceneP3(null); wireInspectorDoc(); return; }
  const m = sceneMetaEntry(s.id);
  el.innerHTML = '<b>' + esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</b><div style="color:var(--muted);font-size:12px;margin-top:4px">'
    + L.formatEighths(s.eighths) + ' ' + esc(PT('pageWord')) + ' \u00B7 ' + s.blocks.length + ' ' + esc(PT('blocksWord')) + '</div>'
    + '<label for="inspSyn">' + esc(PT('synopsisLabel')) + '</label><textarea id="inspSyn" rows="4" placeholder="' + esc(PT('synopsisScenePlaceholder')) + '">' + esc(m.synopsis) + '</textarea>'
    + '<label for="inspColor">' + esc(PT('colorThreadLabel')) + '</label><select id="inspColor">'
    + [['#f07818',PT('colorOrange')],['#3b82f6',PT('colorBlue')],['#22c55e',PT('colorGreen')],['#ec4899',PT('colorPink')],['#eab308',PT('colorYellow')],['#a855f7',PT('colorPurple')],['#ef4444',PT('colorRed')]]
      .map(([v, n]) => '<option value="' + esc(v) + '"' + (m.color === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>'
    + '<label for="inspStatus">' + esc(PT('statusLabel')) + '</label><select id="inspStatus">'
    + ['Draft','Revised','Locked'].map(x => '<option value="' + x + '"' + (m.status === x ? ' selected' : '') + '>' + esc(PT('status' + x)) + '</option>').join('') + '</select>'
    + '<label>' + esc(PT('charactersInScene')) + '</label><div>'
    + (s.characters.map(c => '<span class="chip">' + esc(c) + '</span>').join('') || '<span style="color:var(--muted)">\u2014</span>') + '</div>'
    + inspectorSceneP3HTML(s) + doc;
  $('#inspSyn').addEventListener('input', e => { m.synopsis = e.target.value; markDirty(); });
  $('#inspColor').addEventListener('change', e => { m.color = e.target.value; markDirty(); renderNavigator(); });
  $('#inspStatus').addEventListener('change', e => { m.status = e.target.value; markDirty(); });
  wireInspectorSceneP3(s);
  wireInspectorDoc();
}
function wireInspectorDoc() {
  const sn = $('#inspSceneNums'), ro = $('#inspRevOn'), rc = $('#inspRevColor'), an = $('#inspAddNote');
  const st = settings();
  const ps = $('#inspPageSize'); if (ps) ps.addEventListener('change', e => { st.pageSize = e.target.value;
    markDirty(); renderEditor(focusId); toast(PT('pageSizeToast', { size: st.pageSize === 'A4' ? 'A4 (58)' : PT('usLetter') + ' (54)' })); });
  const ac2 = $('#inspAutoContd'); if (ac2) ac2.addEventListener('change', e => { st.autoContd = e.target.checked;
    markDirty(); applyAutoContdAndRefresh(); });
  const tw = $('#inspTypewriter'); if (tw) tw.addEventListener('change', e => { st.typewriter = e.target.checked;
    markDirty(); syncTypewriterBtn(); });
  const fm = $('#inspFocusMode'); if (fm) fm.addEventListener('change', e => {
    document.body.classList.toggle('focusMode', e.target.checked); });
  const hd = $('#inspHeader'); if (hd) hd.addEventListener('change', e => { st.headerText = e.target.value;
    markDirty(); renderEditor(focusId); });
  const pn = $('#inspPageNumStyle'); if (pn) pn.addEventListener('change', e => { st.pageNumStyle = e.target.value;
    markDirty(); renderEditor(focusId); });
  const wo = $('#inspWatermarkOn'); if (wo) wo.addEventListener('change', e => { st.watermarkOn = e.target.checked;
    markDirty(); renderEditor(focusId); });
  const wm = $('#inspWatermark'); if (wm) wm.addEventListener('change', e => { st.watermarkText = e.target.value;
    markDirty(); renderEditor(focusId); });
  const sc2 = $('#inspScratch'); if (sc2) sc2.addEventListener('click', () => {
    const b = state.blocks.find(x => x.id === focusId); if (b) moveBlockToScratchpad(b);
    else toast(PT('clickBlockFirst'), true); });
  const da = $('#inspDictAdd'); if (da) da.addEventListener('click', () => {
    const w = $('#inspDictWord').value.trim(); if (!w) return;
    state.dictionary = L.addDictionaryWord(state.dictionary, w);
    if (window.api && window.api.addDictionaryWord) window.api.addDictionaryWord(L.normalizeWord(w));
    markDirty(); renderInspector(); toast(PT('dictAdded', { word: L.normalizeWord(w) })); });
  document.querySelectorAll('[data-deldict]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault(); pushUndo(true);
    state.dictionary = (state.dictionary || []).filter(w => w !== a.dataset.deldict);
    markDirty(); renderInspector(); }));
  if (sn) sn.addEventListener('change', e => { showSceneNumbers = e.target.checked;
    localStorage.setItem('scenarist-scenenums', showSceneNumbers ? '1' : '0'); renderEditor(focusId); });
  if (ro) ro.addEventListener('change', e => { state.revision.enabled = e.target.checked; markDirty(); renderEditor(focusId);
    toast(state.revision.enabled ? PT('revisionOnToast', { color: state.revision.color }) : PT('revisionOffToast')); });
  if (rc) rc.addEventListener('change', e => { state.revision.color = e.target.value; markDirty(); renderEditor(focusId); });
  if (an) an.addEventListener('click', () => {
    const b = state.blocks.find(x => x.id === focusId) || state.blocks[state.blocks.length - 1];
    if (!b) return; pushUndo(true); b.text = (b.text ? b.text + ' ' : '') + '[[note: ]]';
    markDirty(); renderEditor(b.id, b.text.length - 2); });
  wireInspectorDocP3();
}
function renderStats() {
  const sc = scenes(), pages = pagination ? pagination.pageCount : L.totalPages(state.blocks);
  const cur = currentScene();
  const set = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
  set('#sceneNote', cur ? TT('scene') + ' ' + sceneLabelOf(cur.id) + ' / ' + sc.length : '');
  set('#wordNote', L.wordCount(state.blocks) + ' ' + TT('words'));
  const ss = $('#saveState');
  if (ss) {
    const html = icon(dirty ? 'generic' : 'check', 13) +
      '<span>' + esc(dirty ? TT('unsaved') : TT('savedState')) + '</span>';
    if (ss._lastHtml !== html) { ss._lastHtml = html; ss.innerHTML = html; }
    ss.title = PT(dirty ? 'unsavedFileTitle' : 'savedFileTitle');
  }
  if (typeof renderWorkflow === 'function') renderWorkflow();
  const dot = $('#dirtyDot'); if (dot) { dot.hidden = !dirty;
    dot.title = PT('unsavedFileTitle'); }
  updateElementNote();
  if (document.activeElement !== $('#titleInput')) $('#titleInput').value = state.title || '';
  syncDocState();
}
function updateElementNote() {
  const el = $('#elementNote'); if (!el) return;
  const b = state.blocks.find(x => x.id === focusId);
  el.innerHTML = b ? icon(ELEMENT_ICONS[b.kind] || 'type', 13) +
    '<span>' + esc(blockElementLabel(b)) + '</span>' : '';
}
function elementLabel(kind) {
  const key = kind === 'sceneHeading' ? 'slugline' : kind;
  const v = TT(key); return v === key ? kind : v;
}
function blockElementLabel(b) {
  if (!b) return '';
  const id = L.currentElementId(b);
  return id === b.kind ? elementLabel(b.kind) : TT(id);
}
/* ---------- corkboard / outline ---------- */
function renderCorkboard() {
  renderCorkTools();
  let sc = scenes();
  if (corkThreadFilter) sc = filterScenesByThreadUI(corkThreadFilter);
  $('#cards').innerHTML = sc.map(s => { const m = sceneMetaOf(s.id);
    return '<div class="card" draggable="true" tabindex="0" role="button" aria-label="' +
      esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '" data-id="' + esc(s.id) + '" style="border-top-color:' + safeColor(m.color) +
      '"><small>' + esc(PT('sceneWord')) + ' ' + esc(sceneLabelOf(s.id)) + ' \u00B7 ' + L.formatEighths(s.eighths) + ' \u00B7 ' + esc(PT('status' + (['Draft','Revised','Locked'].includes(m.status) ? m.status : 'Draft'))) + '</small>' + threadDotsHTML(s.id) + '<br><b>' +
      esc(s.heading) + '</b><p>' + esc(m.synopsis || PT('noSynopsisCard')) +
      '</p><small>' + esc(s.characters.join(', ')) + '</small></div>'; }).join('')
    || emptyHTML(corkThreadFilter ? 'emptyScenesThread' : 'emptyScenes');
  let dragId = null;
  // Dropping on the grid's empty area (after the last card) moves the
  // scene to the end; cards themselves drop before/after by pointer half.
  const cardsEl = $('#cards');
  cardsEl.ondragover = e => { if (dragId) e.preventDefault(); };
  cardsEl.ondrop = e => {
    if (!dragId || e.target.closest('.card')) return;
    e.preventDefault(); reorderScenes(dragId, null); dragId = null;
  };
  document.querySelectorAll('.card').forEach(card => {
    card.addEventListener('dragstart', () => { dragId = card.dataset.id; });
    card.addEventListener('dragend', () => { dragId = null;
      document.querySelectorAll('.card').forEach(c => c.classList.remove('dragOver')); });
    card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('dragOver'); });
    card.addEventListener('dragleave', () => card.classList.remove('dragOver'));
    card.addEventListener('drop', e => { e.preventDefault(); card.classList.remove('dragOver');
      const r = card.getBoundingClientRect();
      reorderScenes(dragId, card.dataset.id, e.clientY > r.top + r.height / 2);
      dragId = null; });
    card.addEventListener('dblclick', () => { selSceneId = card.dataset.id; switchView('editor');
      renderNavigator(); renderInspector(); });
    card.addEventListener('keydown', e => {
      const cards = [...document.querySelectorAll('.card')];
      const i = cards.indexOf(card);
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault();
        selSceneId = card.dataset.id; switchView('editor');
        renderNavigator(); renderInspector(); focusEditorBlock(); }
      else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const other = cards[i + (e.key === 'ArrowUp' ? -1 : 1)];
        // Alt+Down must land AFTER the next card; inserting before it
        // was the card's current slot (silent no-op).
        if (other) { reorderScenes(card.dataset.id, other.dataset.id,
            e.key === 'ArrowDown');
          const again = document.querySelector('.card[data-id="' +
            selAttr(card.dataset.id) + '"]');
          if (again) again.focus(); }
      }
    });
  });
}
function reorderScenes(fromId, toId, after) {
  // toId null = move to the very end (drop after the last card).
  if (!fromId || fromId === toId) return;
  const sc = scenes(); if (!sc.length) return;
  if (!sc.some(x => x.id === fromId)) return;
  if (toId && !sc.some(x => x.id === toId)) return;
  pushUndo(true);
  const groups = new Map(sc.map(s => [s.id, s.blocks]));
  const pre = state.blocks.slice(0, sc[0].start);
  const order = sc.map(s => s.id);
  order.splice(order.indexOf(fromId), 1);
  if (!toId) order.push(fromId);
  else order.splice(order.indexOf(toId) + (after ? 1 : 0), 0, fromId);
  state.blocks = pre.concat(...order.map(id => groups.get(id)));
  markDirty(); renderEditor(); renderCorkboard(); toast(PT('sceneOrderUpdated'));
}
function renderOutline() {
  const sc = scenes();
  $('#outline').innerHTML = '<h2 style="margin:0 0 14px">' + esc(PT('outlineLabel')) + '</h2>' + (sc.map(s => {
    const m = sceneMetaEntry(s.id);
    return '<div class="outRow"><span>' + esc(sceneLabelOf(s.id)) + '</span><div><b data-goto="' + esc(s.id) + '" tabindex="0" role="button">' + esc(s.heading) +
      '</b><div style="color:var(--muted);font-size:12px">' + esc(s.characters.join(', ') || PT('noCharacters')) +
      ' \u00B7 ' + esc(PT('status' + (['Draft','Revised','Locked'].includes(m.status) ? m.status : 'Draft'))) + '</div></div>'
      + '<textarea rows="2" data-syn="' + esc(s.id) + '" placeholder="' + esc(PT('synopsisPlaceholder')) + '" aria-label="' + esc(PT('synopsisLabel')) + '">' + esc(m.synopsis) + '</textarea>'
      + '<span>' + L.formatEighths(s.eighths) + '</span></div>'; }).join('')
    || emptyHTML('emptyOutline'));
  document.querySelectorAll('textarea[data-syn]').forEach(t => t.addEventListener('input', () => {
    sceneMetaEntry(t.dataset.syn).synopsis = t.value; markDirty(); }));
  document.querySelectorAll('[data-goto]').forEach(el => {
    const go = () => {
      selSceneId = el.dataset.goto; switchView('editor'); renderNavigator(); renderInspector();
      const ta = document.querySelector('textarea.blk[data-id="' + selAttr(selSceneId) + '"]');
      if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); } };
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

/* ---------- production: shot list + breakdown ---------- */
function sceneOptions(sel, keep) {
  const cur = keep ? sel.value : null;
  sel.innerHTML = scenes().map(s => '<option value="' + esc(s.id) + '">' + esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</option>').join('');
  if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
}
let shotNumberCache = { rev: -1, shots: null, map: null };
function shotNumberMap() {
  if (shotNumberCache.rev === stateRev &&
      shotNumberCache.shots === state.shots && shotNumberCache.map)
    return shotNumberCache.map;
  const sceneById = new Map(scenes().map(s => [s.id, s]));
  const perScene = Object.create(null);
  const map = new Map();
  for (const sh of state.shots) {
    const idx = perScene[sh.sceneId] || 0;
    perScene[sh.sceneId] = idx + 1;
    const s = sceneById.get(sh.sceneId);
    map.set(sh.id, L.shotLabel(s ? sceneLabelOf(s.id) : '?', idx));
  }
  shotNumberCache = { rev: stateRev, shots: state.shots, map };
  return map;
}
function shotNumber(shot) {
  return shotNumberMap().get(shot.id) || '?';
}
function renderProduction() {
  sceneOptions($('#shotScene'), true); sceneOptions($('#tagScene'), true);
  state.shots.forEach(sh => Object.assign(sh, L.normalizeShotFields(sh)));
  renderShotTools();
  $('#shotTable').innerHTML = shotTableHTML();
  const byScene = {}; state.tags.forEach(t => { (byScene[t.sceneId] = byScene[t.sceneId] || []).push(t); });
  const orphanTags = state.tags.filter(t => !scenes().some(s => s.id === t.sceneId));
  $('#tagTable').innerHTML = state.tags.length
    ? scenes().filter(s => byScene[s.id]).map(s =>
        '<b>' + esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</b> <small style="color:var(--muted)">' + L.formatEighths(s.eighths) + '</small><table>'
        + byScene[s.id].map(t => '<tr><td>' + esc(t.category) + '</td><td>' + esc(t.label) +
          '</td><td><button class="del" data-tag="' + esc(t.id) + '" title="' + esc(PT('deleteLabel')) + '" aria-label="' + esc(PT('deleteLabel')) + '">x</button></td></tr>').join('') + '</table>').join('')
      + (orphanTags.length ? '<p style="color:var(--muted)">' + esc(PT('orphanTags', { count: orphanTags.length })) + '</p>' : '')
    : emptyHTML('emptyTags');
  wireShotRows();
  document.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', () => {
    pushUndo(true); state.tags = state.tags.filter(x => x.id !== b.dataset.tag);
    markDirty(); renderProduction(); }));
  renderAutoTags(); renderSceneReport();
  if (typeof renderWriteStrip === 'function') renderWriteStrip();
}
$('#shotForm').addEventListener('submit', e => { e.preventDefault();
  if (!scenes().length) { toast(PT('writeSceneFirst'), true); return; }
  pushUndo(true);
  state.shots.push(L.normalizeShotFields({ id: L.uid(), sceneId: $('#shotScene').value, desc: $('#shotDesc').value.trim(),
    size: $('#shotSize').value, movement: $('#shotMove').value,
    lens: $('#shotLens').value.trim(), notes: $('#shotNotes').value.trim() }));
  $('#shotDesc').value = ''; $('#shotNotes').value = ''; markDirty(); renderProduction(); toast(PT('shotAdded')); });
$('#tagForm').addEventListener('submit', e => { e.preventDefault();
  if (!scenes().length) { toast(PT('writeSceneFirst'), true); return; }
  pushUndo(true);
  state.tags.push({ id: L.uid(), sceneId: $('#tagScene').value,
    category: $('#tagCat').value, label: $('#tagLabel').value.trim() });
  $('#tagLabel').value = ''; markDirty(); renderProduction(); toast(PT('elementTagged')); });
$('#shotCsv').addEventListener('click', () => saveText('shot-list.csv', shotListCsvText()));
$('#sbExportBtn').addEventListener('click', openStoryboardExport);
$('#tagCsv').addEventListener('click', () => saveText('breakdown.csv',
  L.csv([['Scene','Eighths','Category','Element'],
    ...state.tags.map(t => { const s = scenes().find(x => x.id === t.sceneId);
      return [s ? s.index + '. ' + s.heading : '(deleted scene)', s ? L.formatEighths(s.eighths) : '', t.category, t.label]; })])));

/* ---------- analytics + reports ---------- */
function presenceGridHTML() {
  const g = L.presenceGrid(state.blocks);
  if (!g.characters.length || !g.scenes.length) return emptyHTML('emptyPresence');
  return '<div class="presenceWrap"><table><tr><th>' + esc(PT('characterWord')) + '</th>'
    + g.scenes.map(x => '<th title="' + esc(x.heading) + '">' + esc(sceneLabelOf(x.id)) + '</th>').join('') + '<th>' + esc(PT('totalWord')) + '</th></tr>'
    + g.characters.map((c, ci) => '<tr><td>' + esc(c) + '</td>'
      + g.matrix[ci].map(v => '<td class="' + (v ? 'yes' : '') + '">' + (v ? '\u25CF' : '\u00B7') + '</td>').join('')
      + '<td>' + g.matrix[ci].filter(Boolean).length + '</td></tr>').join('')
    + '</table></div>';
}
function renderAnalytics() {
  const report = L.characterReport(state.blocks);
  const dlgWords = report.reduce((a, r) => a + r.words, 0);
  const actWords = state.blocks.filter(b => b.kind === 'action')
    .reduce((a, b) => a + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0), 0);
  const lines = report.reduce((a, r) => a + r.lines, 0);
  const max = report.length ? report[0].words : 1;
  $('#analytics').innerHTML = '<div class="statRow">'
    + '<div class="stat"><b>' + (pagination ? pagination.pageCount : L.totalPages(state.blocks)) + '</b><span>' + esc(PT('pagesMinutes')) + '</span></div>'
    + '<div class="stat"><b>' + scenes().length + '</b><span>' + esc(PT('scenesWord')) + '</span></div>'
    + '<div class="stat"><b>' + lines + '</b><span>' + esc(PT('dialogueLines')) + '</span></div>'
    + '<div class="stat"><b>' + state.shots.length + '</b><span>' + esc(PT('shotsInList')) + '</span></div></div>'
    + '<h3>' + esc(PT('dialogueByCharacter')) + '</h3>'
    + (report.map(r => '<div class="barRow"><span>' + esc(r.name) + '</span><div class="bar"><i style="width:' +
        Math.round(r.words / max * 100) + '%"></i></div><span>' + r.words + ' (' +
        (dlgWords ? Math.round(r.words / dlgWords * 100) : 0) + '%)</span></div>').join('')
      || emptyHTML('emptyDialogue'))
    + '<h3 style="margin-top:22px">' + esc(PT('pacingLabel')) + '</h3><p>' + esc(PT('actionWord')) + ': <b>' + actWords + '</b> ' + esc(PT('wordsWord')) + ' \u00B7 ' + esc(PT('dialogueWord')) + ': <b>' + dlgWords +
      '</b> ' + esc(PT('wordsWord')) + ' \u00B7 ' + esc(PT('dialogueShare')) + ': <b>' + (actWords + dlgWords ? Math.round(dlgWords / (actWords + dlgWords) * 100) : 0) + '%</b></p>'
    + '<h3 style="margin-top:22px">' + esc(PT('presenceLabel')) + '</h3>' + presenceGridHTML()
    + '<h3 id="anchor-reports" style="margin-top:22px">' + esc(PT('reportsTitle')) + '</h3><div class="docBtns"><button id="repChar">' + esc(PT('exportCharCsv')) + '</button>'
    + '<button id="repLoc">' + esc(PT('exportLocCsv')) + '</button></div>'
    + '<div id="analyticsP3"></div>';
  $('#repChar').addEventListener('click', () => saveText('character-report.csv',
    L.csv([['Character','Lines','Words','Scenes'],
      ...L.characterReport(state.blocks).map(r => [r.name, r.lines, r.words, r.scenes.join(' ')])])));
  renderAnalyticsP3();
  $('#repLoc').addEventListener('click', () => saveText('location-report.csv',
    L.csv([['Location','Scenes','INT/EXT','Day/Night','Eighths'],
      ...L.locationReport(state.blocks).map(r => [r.location, r.scenes.join(' '), r.intExt.join('/'),
        r.dayNight.join('/'), L.formatEighths(r.eighths)])])));
}

/* ---------- P2: character / location bible ---------- */
function ensureBible() { state.bible = L.extractBible(state.blocks, state.bible); return state.bible; }
function renderBible() {
  const bible = ensureBible(); const sc = scenes();
  const charField = (name, key, label, rows) => '<label>' + esc(label) + '</label>'
    + (rows ? '<textarea rows="' + rows + '" data-bible-char="' + esc(name) + '" data-field="' + esc(key) + '" aria-label="' + esc(label) + '">'
        + esc(bible.characters[name][key]) + '</textarea>'
      : '<input data-bible-char="' + esc(name) + '" data-field="' + esc(key) + '" aria-label="' + esc(label) + '" value="' + esc(bible.characters[name][key]) + '">');
  const locField = (name, key, label, rows) => '<label>' + esc(label) + '</label>'
    + (rows ? '<textarea rows="' + rows + '" data-bible-loc="' + esc(name) + '" data-field="' + esc(key) + '" aria-label="' + esc(label) + '">'
        + esc(bible.locations[name][key]) + '</textarea>'
      : '<input data-bible-loc="' + esc(name) + '" data-field="' + esc(key) + '" aria-label="' + esc(label) + '" value="' + esc(bible.locations[name][key]) + '">');
  const chars = Object.keys(bible.characters).sort();
  const locs = Object.keys(bible.locations).sort();
  $('#bible').innerHTML = '<h2 style="margin:0 0 6px">' + esc(PT('charBible')) + '</h2>'
    + '<p style="color:var(--muted);margin:0 0 14px">' + esc(PT('charBibleNote')) + '</p>'
    + '<div class="bibleGrid">' + (chars.map(name => {
        const inScenes = sc.filter(x => x.characters.includes(name)).map(x => x.index);
        return '<div class="bibleCard"><h4>' + esc(name) + '</h4>'
          + '<small style="color:var(--muted)">' + esc(PT('scenesColon')) + ' ' + (inScenes.join(', ') || '—') + '</small>'
          + charField(name, 'bio', PT('bioLabel'), 3)
          + charField(name, 'objective', PT('objectiveLabel'))
          + foldHTML(PT('foldProfile'),
              charField(name, 'age', PT('ageLabel'))
              + charField(name, 'gender', PT('genderLabel'))
              + charField(name, 'pronouns', PT('pronounsLabel'))
              + charField(name, 'flaw', PT('flawLabel'))
              + charField(name, 'actor', PT('actorLabel'))
              + charField(name, 'notes', PT('notesWord'), 2), 'foldCard')
          + '<div class="row"><button data-char-scenes="' + esc(name) + '">' + esc(PT('viewScenes')) + '</button>'
          + '<button data-char-dialogue="' + esc(name) + '">' + esc(PT('extractDialogue')) + '</button></div></div>';
      }).join('') || emptyHTML('emptyChars')) + '</div>'
    + '<h2 style="margin:0 0 6px">' + esc(PT('locBible')) + '</h2>'
    + '<p style="color:var(--muted);margin:0 0 14px">' + esc(PT('locBibleNote')) + '</p>'
    + '<div class="bibleGrid">' + (locs.map(name => {
        const inScenes = sc.filter(x => L.locationName(x.heading) === name).map(x => x.index);
        return '<div class="bibleCard"><h4>' + esc(name) + '</h4>'
          + '<small style="color:var(--muted)">' + esc(PT('scenesColon')) + ' ' + (inScenes.join(', ') || '—') + '</small>'
          + locField(name, 'description', PT('visualDesc'), 3)
          + foldHTML(PT('foldMore'),
              locField(name, 'technical', PT('techRestrictions'), 2)
              + locField(name, 'notes', PT('notesWord'), 2), 'foldCard') + '</div>';
      }).join('') || emptyHTML('emptyLocs')) + '</div>';
  document.querySelectorAll('[data-bible-char]').forEach(el => el.addEventListener('input', () => {
    pushUndo(false); // coalesced snapshot BEFORE the first keystroke lands
    ensureBible().characters[el.dataset.bibleChar][el.dataset.field] = el.value; markDirty(); }));
  document.querySelectorAll('[data-bible-loc]').forEach(el => el.addEventListener('input', () => {
    pushUndo(false);
    ensureBible().locations[el.dataset.bibleLoc][el.dataset.field] = el.value; markDirty(); }));
  document.querySelectorAll('[data-char-scenes]').forEach(btn => btn.addEventListener('click', () => {
    const name = btn.dataset.charScenes;
    const first = scenes().find(x => x.characters.includes(name));
    if (!first) { toast(PT('noScenesYetToast', { name }), true); return; }
    selSceneId = first.id; switchView('editor'); renderNavigator(); renderInspector();
    const ta = document.querySelector('textarea.blk[data-id="' + selAttr(first.id) + '"]');
    if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); }
    toast(PT('appearsInScenes', { name, scenes: scenes().filter(x => x.characters.includes(name)).map(x => x.index).join(', ') }));
  }));
  document.querySelectorAll('[data-char-dialogue]').forEach(btn => btn.addEventListener('click', () => {
    const name = btn.dataset.charDialogue;
    const lines = L.characterDialogue(state.blocks, name);
    const text = PT('allDialogue', { name, count: lines.length }) + '\n\n'
      + lines.map(l => '[' + l.scene + ']\n' + l.text).join('\n\n') + '\n';
    openDocModal('<h2>' + esc(PT('dialogueTitle', { name })) + '</h2>'
      + '<div class="diffWrap" style="white-space:pre-wrap">' + esc(text) + '</div>'
      + '<div class="docBtns"><button id="dlgSave" class="primary">' + esc(PT('saveTxt')) + '</button>'
      + '<button id="dlgClose">' + esc(PT('closeLabel')) + '</button></div>');
    $('#dlgClose').addEventListener('click', closeDocModal);
    $('#dlgSave').addEventListener('click', () =>
      saveText(L.sanitizeFilename(name.toLowerCase(), 'character') + '-dialogue.txt', text));
  }));
}

/* ---------- P2: scratchpad / boneyard ---------- */
function moveBlockToScratchpad(b) {
  if (!b) return;
  pushUndo(true);
  state.scratchpad = state.scratchpad || [];
  state.scratchpad.unshift({ id: L.uid(), kind: b.kind, text: b.text, at: new Date().toLocaleString('en-GB') });
  const i = state.blocks.findIndex(x => x.id === b.id);
  state.blocks.splice(i, 1);
  if (!state.blocks.length) state.blocks = [L.block('action', '')];
  const next = state.blocks[Math.min(i, state.blocks.length - 1)];
  markDirty(); renderEditor(next.id, 0);
  toast(PT('movedScratch'));
}
function renderScratchpad() {
  const items = state.scratchpad || [];
  $('#scratchpad').innerHTML = '<h2 style="margin:0 0 6px">' + esc(PT('scratchTitle')) + '</h2>'
    + '<p style="color:var(--muted);margin:0 0 14px">' + esc(PT('scratchNote')) + '</p>'
    + (items.map(it => '<div class="scratchRow"><div class="txt"><small>' + esc(it.kind) + ' · ' + esc(it.at) + '</small>'
        + esc(it.text || PT('emptyWord')) + '</div>'
        + '<button data-scratch-restore="' + esc(it.id) + '">' + esc(PT('restoreWord')) + '</button>'
        + '<button data-scratch-del="' + esc(it.id) + '">' + esc(PT('deleteLabel')) + '</button></div>').join('')
      || emptyHTML('emptyScratch'));
  document.querySelectorAll('[data-scratch-restore]').forEach(btn => btn.addEventListener('click', () => {
    const it = (state.scratchpad || []).find(x => x.id === btn.dataset.scratchRestore); if (!it) return;
    pushUndo(true);
    const nb = L.block(it.kind, it.text);
    const at = state.blocks.findIndex(x => x.id === focusId);
    state.blocks.splice(at >= 0 ? at + 1 : state.blocks.length, 0, nb);
    state.scratchpad = state.scratchpad.filter(x => x.id !== it.id);
    markDirty(); switchView('editor'); renderEditor(nb.id, 0); toast(PT('restoredScratch'));
  }));
  document.querySelectorAll('[data-scratch-del]').forEach(btn => btn.addEventListener('click', () => {
    pushUndo(true);
    state.scratchpad = (state.scratchpad || []).filter(x => x.id !== btn.dataset.scratchDel);
    markDirty(); renderScratchpad();
  }));
}

/* ---------- P2: visual diff ---------- */
function showDiff(oldBlocks, newBlocks, oldLabel, newLabel) {
  const diff = L.diffBlocks(oldBlocks, newBlocks);
  const changed = diff.filter(d => d.type !== 'same');
  const cell = (b, cls, wordParts, side) => '<div class="diffCell ' + cls + '">'
    + (b ? '<span class="kind">' + esc(b.kind) + '</span>' : '')
    + (wordParts ? wordParts.filter(w => side === 'old' ? w.type !== 'added' : w.type !== 'removed')
        .map(w => w.type === 'same' ? esc(w.text)
          : '<' + (w.type === 'removed' ? 'del' : 'ins') + '>' + esc(w.text) + '</' + (w.type === 'removed' ? 'del' : 'ins') + '>')
        .join('')
      : esc(b ? b.text : '')) + '</div>';
  openDocModal('<h2>' + esc(PT('compareVersionsLabel')) + '</h2><p style="color:var(--muted)">' + esc(oldLabel) + ' → ' + esc(newLabel)
    + ' · ' + esc(PT('changedBlocks', { changed: changed.length, same: diff.filter(d => d.type === 'same').length })) + '</p>'
    + '<div class="diffWrap">'
    + (changed.map(d => '<div class="diffRow">'
        + cell(d.oldBlock, 'old', d.wordDiff, 'old')
        + cell(d.newBlock, 'new', d.wordDiff, 'new') + '</div>').join('')
      || '<p style="color:var(--muted)">' + esc(PT('noDifferences')) + '</p>')
    + '</div><div class="docBtns"><button id="diffClose" class="primary">' + esc(PT('closeLabel')) + '</button></div>');
  $('#diffClose').addEventListener('click', closeDocModal);
}
function syncTypewriterBtn() { if (typeof renderSettingsPop === 'function' && !$('#settingsPop').hidden) renderSettingsPop(); }

/* ---------- views / chrome ---------- */
let currentView = 'editor', currentAnchor = null;
function switchView(v, anchor) {
  if (v !== 'tableread') {
    try { if (tablePlayer.playing) stopTableRead(true); } catch (e) {}
  }
  if (v !== 'callsheets' && currentView === 'callsheets') {
    try { if (harvestCallSheetForm()) markDirty(); } catch (e) {}
  }
  if (v !== 'package' && currentView === 'package') {
    try { harvestPackageForm(); } catch (e) {}
  }
  currentView = v; currentAnchor = anchor || null;
  /* Editor floaters must not follow the user into other views (the
     element picker sat over storyboard cards after a text selection). */
  if (v !== 'editor') {
    if (typeof hideElementPicker === 'function') hideElementPicker();
    if (typeof hideAc === 'function') hideAc();
    const em = $('#elementsMenu'); if (em) em.hidden = true;
  }
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
  if (typeof positionToast === 'function') positionToast();
  if (v === 'editor' && typeof renderWriteStrip === 'function') renderWriteStrip();
  if (v === 'corkboard') renderCorkboard();
  if (v === 'production') renderProduction();
  if (v === 'storyboard') renderStoryboard();
  if (v === 'analytics') renderAnalytics();
  if (v === 'outline') renderOutline();
  if (v === 'bible') renderBible();
  if (v === 'scratchpad') renderScratchpad();
  if (v === 'beats') renderBeats();
  if (v === 'schedule') renderSchedule();
  if (v === 'budget' && typeof renderBudget === 'function') renderBudget();
  if (v === 'callsheets' && typeof renderCallSheets === 'function') renderCallSheets();
  if (v === 'coverage') renderCoverage();
  if (v === 'continuity') renderContinuity();
  if (v === 'doctor') renderDoctor();
  if (v === 'tableread') renderTableRead();
  if (v === 'package') renderPackage();
  updateModeUI();
  if (typeof applyI18nToDom === 'function') applyI18nToDom(document.body);
  if (anchor) requestAnimationFrame(() => requestAnimationFrame(() => scrollToAnchor(anchor)));
}
function scrollToAnchor(anchor) {
  if (anchor === 'diff') { renderSnapshots(); return; }
  const targets = { threads:'#corkTools',
    reports:'#anchor-reports', readability:'#anchor-readability', bechdel:'#anchor-bechdel' };
  const el = document.querySelector(targets[anchor] || '');
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  const view = el.closest('.view');
  if (view && view.scrollTop != null && el.getBoundingClientRect().top < 0)
    view.scrollTop += el.getBoundingClientRect().top - 8;
}
function updateModeUI() {
  const mode = L.modeOfView(currentView);
  document.querySelectorAll('#modes button').forEach(b => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.tabIndex = on ? 0 : -1;
  });
  renderSubnav(mode);
  if (typeof renderWorkflow === 'function') renderWorkflow();
}
function renderSubnav(mode) {
  const nav = $('#subnav'); if (!nav) return;
  const def = L.UI_MODES.find(m => m.id === mode);
  if (!def || !def.sub.length) { nav.hidden = true; nav.innerHTML = ''; return; }
  nav.hidden = false;
  nav.innerHTML = def.sub.map(x => {
    const on = x.view === currentView && (x.anchor || null) === currentAnchor;
    return '<button data-subview="' + esc(x.view) + '" data-anchor="' + esc(x.anchor || '') + '"' +
      (on ? ' class="active" aria-current="page"' : '') + '>' +
      icon(SUBNAV_ICONS[x.labelKey] || SUBNAV_ICONS[x.view] || 'generic', 15) +
      '<span class="btnLabel">' + esc(TT(x.labelKey)) + '</span></button>'; }).join('');
  nav.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const view = b.dataset.subview, anchor = b.dataset.anchor || '';
    const hadFocus = document.activeElement === b;
    switchView(view, anchor || null);
    if (hadFocus) { // renderSubnav recreated the buttons: keep keyboard focus
      const again = nav.querySelector('button[data-subview="' + selAttr(view) +
        '"][data-anchor="' + selAttr(anchor) + '"]');
      if (again) again.focus();
    }
  }));
}
document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => {
  const def = L.UI_MODES.find(m => m.id === b.dataset.mode);
  if (def) switchView(def.views.includes(currentView) ? currentView : def.views[0]);
}));
$('#subnav').addEventListener('keydown', e => {
  if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
  const btns = [...document.querySelectorAll('#subnav button')];
  const i = btns.indexOf(document.activeElement); if (i < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? btns[0] : e.key === 'End' ? btns[btns.length - 1]
    : btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length];
  if (next) next.focus();
});
$('#modes').addEventListener('keydown', e => {
  if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key)) return;
  const tabs = [...document.querySelectorAll('#modes button')];
  const i = tabs.indexOf(document.activeElement); if (i < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1]
    : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.click(); next.focus();
});
$('#addScene').addEventListener('click', () => { pushUndo(true);
  const nb = L.block('sceneHeading', 'INT. '); state.blocks.push(nb, L.block('action', ''));
  selSceneId = nb.id; switchView('editor'); markDirty(); renderEditor(nb.id); });
$('#titleInput').addEventListener('input', e => { state.title = e.target.value; markDirty(); scheduleChrome(); });

/* Accent color customization: presets + custom hex, persisted,
   accentText derived for contrast on dark vs light/sepia themes. */
const ACCENTS = { orange:'#e86a10', red:'#dc2626', blue:'#2563eb', teal:'#0d9488',
  green:'#16a34a', purple:'#7c3aed', pink:'#db2777', gold:'#b8860b' };
function accentLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * f(n >> 16 & 255) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255);
}
function accentShade(hex, amt) { // amt -1..1 toward black/white
  const n = parseInt(hex.slice(1), 16);
  const mix = v => Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt));
  return '#' + [n >> 16 & 255, n >> 8 & 255, n & 255]
    .map(v => mix(v).toString(16).padStart(2, '0')).join('');
}
function currentAccent() {
  try { const v = localStorage.getItem('scenarist-accent');
    if (v && /^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase(); } catch (e) {}
  return ACCENTS.orange;
}
function accentContrast(a, b) {
  const la = accentLuminance(a), lb = accentLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function applyAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) hex = ACCENTS.orange;
  hex = hex.toLowerCase();
  const theme = document.body.dataset.theme;
  const dark = theme !== 'light' && theme !== 'sepia';
  const bg = dark ? '#171717' : theme === 'sepia' ? '#f4ecd8' : '#ffffff';
  // accentText must reach WCAG 4.5:1 against the theme background
  // (luminance thresholds alone left gold-on-light unreadable).
  let text = hex, guard = 0;
  while (guard++ < 40 && accentContrast(text, bg) < 4.5)
    text = accentShade(text, dark ? .12 : -.12);
  if (accentContrast(text, bg) < 4.5) text = dark ? '#ffffff' : '#000000';
  document.body.style.setProperty('--accent', hex);
  document.body.style.setProperty('--accentText', text);
  try { localStorage.setItem('scenarist-accent', hex); } catch (e) {}
  return hex;
}
const THEMES = ['dark','light','sepia'];
function setTheme(t) { document.body.dataset.theme = THEMES.includes(t) ? t : 'dark'; applyAccent(currentAccent());
  try { localStorage.setItem('scenarist-theme', document.body.dataset.theme); } catch (e) {}
  if (typeof renderSettingsPop === 'function' && !$('#settingsPop').hidden) renderSettingsPop(); }
function cycleTheme() { setTheme(THEMES[(THEMES.indexOf(document.body.dataset.theme) + 1) % 3]); }
setTheme(localStorage.getItem('scenarist-theme') || 'dark');
function setZoom(z) { zoom = Math.max(.5, Math.min(2.5, z));
  $('#pageWrap').style.zoom = zoom;
  try { localStorage.setItem('scenarist-zoom', String(zoom)); } catch (e) {}
  if (typeof renderSettingsPop === 'function' && !$('#settingsPop').hidden) renderSettingsPop(); }
function toggleZen() { document.body.classList.toggle('zen'); }
function toggleFocusMode() { document.body.classList.toggle('focusMode'); renderInspector(); }
function toggleTypewriter() { settings().typewriter = !settings().typewriter;
  markDirty(); syncTypewriterBtn(); renderInspector();
  toast(settings().typewriter ? PT('typewriterOn') : PT('typewriterOff')); }
$('#pdfBtn').addEventListener('click', () => openExportModal());
$('#helpClose').addEventListener('click', closeHelpModal);
$('#helpModal').addEventListener('click', e => { if (e.target.id === 'helpModal') closeHelpModal(); });
$('#helpModal').addEventListener('keydown', e => trapTab($('#helpModal'), e));
document.addEventListener('click', e => { if (!e.target.closest('#autocomplete')) hideAc(); });
document.addEventListener('scroll', () => hideAc(), true);

/* ---------- find & replace ---------- */
let findCursor = { block: -1, pos: 0, matchLen: 0 }, findReturnFocus = null;
function openFind() {
  if ($('#findbar').hidden) findReturnFocus = document.activeElement;
  $('#findbar').hidden = false; $('#findInput').focus(); $('#findInput').select();
}
function closeFind(restoreFocus) {
  $('#findbar').hidden = true; $('#findNote').textContent = '';
  if (restoreFocus && findReturnFocus && findReturnFocus.focus
      && document.contains(findReturnFocus)) findReturnFocus.focus();
}
function findOpts() { return { regex: $('#findRegex').checked, caseSensitive: $('#findCase').checked }; }
function findNext() {
  const q = $('#findInput').value; if (!q) return;
  let matches;
  try { matches = L.findMatches(state.blocks, q, findOpts()); }
  catch (e) { $('#findNote').textContent = e.message; return; }
  if (!matches.length) { $('#findNote').textContent = PT('emptySearch'); return; }
  // Resolve the cursor block by id first: blockIndex goes stale when
  // blocks are inserted/deleted/reordered between finds.
  const cursorIdx = findCursor.blockId
    ? state.blocks.findIndex(x => x.id === findCursor.blockId) : -1;
  const fromBlock = cursorIdx >= 0 ? cursorIdx : findCursor.block;
  // Zero-width regex match: pos == start, so >= would re-find the
  // same empty match forever; step one char past it.
  const minStart = findCursor.pos
    + (findCursor.blockId && findCursor.matchLen === 0 ? 1 : 0);
  const next = matches.find(m => m.blockIndex > fromBlock
    || (m.blockIndex === fromBlock && m.start >= minStart)) || matches[0];
  findCursor = { block: next.blockIndex, pos: next.end, matchLen: next.end - next.start,
    blockId: next.blockId, query: q, opts: findOpts(),
    text: state.blocks[next.blockIndex] ? state.blocks[next.blockIndex].text : '' };
  switchView('editor'); renderEditor(next.blockId, next.start);
  const tas = [...document.querySelectorAll('textarea.blk[data-id="' + selAttr(next.blockId) + '"]')];
  const ta = tas.find(t => next.start >= +t.dataset.start && next.start <= +t.dataset.end) || tas[0];
  if (ta) { ta.scrollIntoView({ block: 'center' });
    ta.setSelectionRange(Math.max(0, next.start - (+ta.dataset.start || 0)),
      Math.max(0, next.end - (+ta.dataset.start || 0))); }
  $('#findNote').textContent = PT('matchesCountLabel', { count: matches.length });
  const fi = $('#findInput'); if (!$('#findbar').hidden && document.activeElement !== fi) fi.focus();
}
function replaceAll() {
  const q = $('#findInput').value, r = $('#replaceInput').value; if (!q) return;
  let result;
  try { result = L.replaceInBlocks(state.blocks, q, r, findOpts()); }
  catch (e) { $('#findNote').textContent = e.message; return; }
  if (result.count) { pushUndo(true); state.blocks = result.blocks; qaNormalizeDual(state.blocks); findCursor = { block: -1, pos: 0, matchLen: 0 }; markDirty(); renderEditor(focusId); }
  $('#findNote').textContent = result.count ? PT('replacedCount', { count: result.count }) : PT('notFoundLabel');
  if (result.count) toast(PT('replacedCount', { count: result.count }));
}
$('#findNext').addEventListener('click', findNext);
$('#replaceAll').addEventListener('click', replaceAll);
$('#replaceOne').addEventListener('click', () => {
  const q = $('#findInput').value, r = $('#replaceInput').value;
  const b = (findCursor.blockId &&
    state.blocks.find(x => x.id === findCursor.blockId)) ||
    state.blocks[findCursor.block];
  // stale-offset guard: block edited since find -> re-find instead of corrupting text
  if (b && q && findCursor.text !== undefined && b.text !== findCursor.text) { findNext(); return; }
  // Query/options edited since find: the cursor match belongs to the
  // old search; replacing it under the new query corrupts text.
  if (b && q && findCursor.query !== undefined
      && (findCursor.query !== q
        || JSON.stringify(findCursor.opts) !== JSON.stringify(findOpts()))) {
    findCursor = { block: -1, pos: 0, matchLen: 0 }; findNext(); return; }
  if (b && q && findCursor.matchLen >= 0) {
    const start = findCursor.pos - findCursor.matchLen;
    if (start >= 0) { pushUndo(true);
      let replacement = r;
      if (findOpts().regex) { try { replacement = b.text.slice(start, findCursor.pos)
        .replace(L.makeSearchRegex(q, findOpts()), r); } catch (e) { $('#findNote').textContent = e.message; return; } }
      b.text = b.text.slice(0, start) + replacement + b.text.slice(findCursor.pos);
      findCursor.blockId = b.id;
      findCursor.block = state.blocks.findIndex(x => x.id === b.id);
      findCursor.text = b.text;
      findCursor.pos = start + replacement.length; findCursor.matchLen = replacement.length;
      markDirty(); renderEditor(b.id, start); } }
  findNext();
});
$('#findClose').addEventListener('click', () => closeFind(true));
$('#findInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') findNext();
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(true); }
});
$('#findbar').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(true); }
});

/* ---------- title page & snapshots modals ---------- */
let updateModalVersion = null, updateModalGeneration = 0;
function openDocModal(html) { rememberModalOpener();
  if (typeof closePopovers === 'function') closePopovers();
  if (typeof closePalette === 'function') closePalette();
  if (typeof closeSnippetPicker === 'function') closeSnippetPicker(false);
  const em = $('#elementsMenu'); if (em) em.hidden = true;
  $('#docCard').innerHTML = html; $('#docModal').hidden = false;
  const first = $('#docCard').querySelector('input,textarea,select,button.primary,button');
  if (first) first.focus(); }
function closeDocModal() {
  // Closing the update dialog any way (X/Esc/backdrop) records the
  // dismissal, so the same version does not re-nag immediately.
  if (updateModalVersion && !$('#docModal').hidden &&
      document.querySelector('#updFeed')) {
    try { localStorage.setItem('scenarist-update-dismissed',
      JSON.stringify({ version: updateModalVersion, at: Date.now() })); }
    catch (e) {}
  }
  updateModalVersion = null;
  updateModalGeneration++;
  $('#docModal').hidden = true; restoreModalFocus(); }
$('#docModal').addEventListener('click', e => { if (e.target.id === 'docModal') closeDocModal(); });
$('#docModal').addEventListener('keydown', e => trapTab($('#docModal'), e));
function openTitlePage() {
  const tp = state.titlePage || {};
  openDocModal('<h2>' + esc(PT('titlePageLabel')) + '</h2>'
    + '<label for="tpTitle">' + esc(PT('titleWord')) + '</label><input id="tpTitle" value="' + esc(state.title) + '">'
    + '<label for="tpAuthor">' + esc(PT('authorWord')) + '</label><input id="tpAuthor" value="' + esc(state.author) + '" placeholder="' + esc(PT('yourNamePlaceholder')) + '">'
    + '<label for="tpContact">' + esc(PT('contactLabel')) + '</label><input id="tpContact" value="' + esc(tp.contact) + '" placeholder="' + esc(PT('contactPlaceholder')) + '">'
    + '<label for="tpDate">' + esc(PT('draftDateLabel')) + '</label><input id="tpDate" value="' + esc(tp.draftDate) + '" placeholder="' + esc(PT('draftDatePlaceholder')) + '">'
    + '<label for="tpCopy">' + esc(PT('copyrightLabel')) + '</label><input id="tpCopy" value="' + esc(tp.copyright) + '" placeholder="' + esc(PT('copyrightPlaceholder')) + '">'
    + '<div class="docBtns"><button id="tpSave" class="primary">' + esc(PT('saveTitlePage')) + '</button>'
    + '<button id="tpCancel">' + esc(PT('cancelWord')) + '</button></div>');
  $('#tpCancel').addEventListener('click', closeDocModal);
  $('#tpSave').addEventListener('click', () => {
    state.title = $('#tpTitle').value; state.author = $('#tpAuthor').value;
    // Preserve credit/extra (FDX title-page fields this dialog does not
    // edit) instead of dropping them on every save.
    state.titlePage = Object.assign({}, state.titlePage, {
      contact: $('#tpContact').value, draftDate: $('#tpDate').value,
      copyright: $('#tpCopy').value });
    markDirty(); renderStats(); closeDocModal(); toast(PT('titlePageSaved')); });
}
function renderSnapshots() {
  const rows = state.snapshots.map(s =>
    '<div class="snapRow"><span><b>' + esc(s.label) + '</b><br><small style="color:var(--muted)">' + esc(s.at) + '</small></span>'
    + '<button data-compare="' + esc(s.id) + '">' + esc(PT('compareWord')) + '</button>'
    + '<button data-restore="' + esc(s.id) + '">' + esc(PT('restoreWord')) + '</button><button data-delsnap="' + esc(s.id) + '">' + esc(PT('deleteLabel')) + '</button></div>').join('');
  openDocModal('<h2>' + esc(PT('snapshotsLabel')) + '</h2><p style="color:var(--muted)">' + esc(PT('snapshotsNote')) + '</p>'
    + (rows || emptyHTML('emptySnapshots'))
    + '<label for="snapLabel">' + esc(PT('newSnapshotLabel')) + '</label><input id="snapLabel" placeholder="' + esc(PT('snapshotPlaceholder')) + '">'
    + '<div class="docBtns"><button id="snapSave" class="primary">' + esc(PT('saveSnapshot')) + '</button>'
    + '<button id="snapClose">' + esc(PT('closeLabel')) + '</button></div>');
  $('#snapClose').addEventListener('click', closeDocModal);
  $('#snapSave').addEventListener('click', () => {
    const label = $('#snapLabel').value.trim() || (PT('snapshotWord') + ' ' + (state.snapshots.length + 1));
    const data = JSON.parse(JSON.stringify({ ...state, snapshots: [] }));
    state.snapshots.unshift({ id: L.uid(), label, at: new Date().toLocaleString('en-GB'), data });
    state.snapshots = state.snapshots.slice(0, 20);
    markDirty(); renderSnapshots(); toast(PT('snapshotSaved', { label })); });
  document.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', () => {
    const snap = state.snapshots.find(x => x.id === b.dataset.restore); if (!snap) return;
    if (!confirm(PT('snapshotRestoreConfirm', { label: snap.label }))) return;
    try { if (tablePlayer.playing) stopTableRead(true); } catch (e) {}
    pushUndo(true); const keep = state.snapshots;
    const keepProjectId = state.projectId;
    const keepWriter = state.writer;
    state = L.normalizeState(JSON.parse(JSON.stringify(snap.data))); ensureP3(state); state.snapshots = keep;
    if (keepWriter) state.writer = keepWriter;
    if (L.isValidProjectId(keepProjectId)) state.projectId = keepProjectId;
    selSceneId = null; markDirty(); closeDocModal(); switchView('editor'); renderEditor();
    toast(PT('snapshotRestored', { label: snap.label })); }));
  document.querySelectorAll('[data-compare]').forEach(b => b.addEventListener('click', () => {
    const snap = state.snapshots.find(x => x.id === b.dataset.compare); if (!snap) return;
    const oldState = L.normalizeState(JSON.parse(JSON.stringify(snap.data)));
    showDiff(oldState.blocks, state.blocks, snap.label, PT('currentVersionLabel')); }));
  document.querySelectorAll('[data-delsnap]').forEach(b => b.addEventListener('click', () => {
    pushUndo(true);
    state.snapshots = state.snapshots.filter(x => x.id !== b.dataset.delsnap);
    markDirty(); renderSnapshots(); }));
}

/* ---------- files ---------- */
async function saveText(name, content) {
  const ext = (name.split('.').pop() || 'txt').toLowerCase();
  try {
    if (window.api) {
      const p = await window.api.saveFile({ defaultName: name, content,
        filters: [{ name: ext.toUpperCase() + ' file', extensions: [ext] }, { name: 'All Files', extensions: ['*'] }] });
      if (p) { toast(PT('savedTo', { path: p })); $('#savedNote').textContent = PT('savedTo', { path: p }); }
      return p;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return name;
  } catch (e) { toast(PT('errSave', { msg: e.message }), true); return null; }
}
function projectJSON() {
  ensureProjectId(state); // saved/synced/shared copies carry the identity
  return JSON.stringify(state, null, 2);
}
let saveInFlight = null;
function saveProject(saveAs) {
  // Coalesce concurrent saves (Ctrl+S spam, save-and-close during a save):
  // two dialogs / two writes racing currentPath+dirty is how a save lands
  // on the wrong path. A Save-As during a plain save waits, then runs.
  if (saveInFlight) {
    if (!saveAs) return saveInFlight;
    return saveInFlight.then(() => saveProject(true));
  }
  saveInFlight = saveProjectInner(saveAs)
    .finally(() => { saveInFlight = null; });
  return saveInFlight;
}
async function saveProjectInner(saveAs) {
  const saveState = state;
  const base = L.sanitizeFilename(state.title, 'screenplay');
  try {
    if (!saveAs && currentPath && window.api) {
      const lower = currentPath.toLowerCase();
      const revAtSave = stateRev;
      if (lower.endsWith('.scenarist') && window.api.writeBinary) {
        ensureProjectId(state);
        const bundle = L.createScenaristBundle(state, { appVersion: APP_VERSION });
        const writePath = currentPath;
        await window.api.writeBinary(writePath, base64FromBytes(bundle.bytes));
        if (state !== saveState) { toast(PT('savedTo', { path: writePath })); return true; }
        if (stateRev === revAtSave) dirty = false;
        syncDocState(); persistNow(); renderStats();
        try { preserveCurrentToLibrary(true); } catch (e) {}
        toast(PT('savedTo', { path: writePath })); return true;
      }
      const content = lower.endsWith('.json') ? projectJSON()
        : lower.endsWith('.fdx') ? L.toFDX(state) : L.toFountain(state);
      const writePath = currentPath;
      await window.api.writeFile(writePath, content);
      if (state !== saveState) { toast(PT('savedTo', { path: writePath })); return true; }
      if (stateRev === revAtSave) dirty = false;
      syncDocState(); persistNow(); renderStats();
      try { preserveCurrentToLibrary(true); } catch (e) {}
      toast(PT('savedTo', { path: writePath })); return true;
    }
    if (window.api) {
      const revAtSave = stateRev;
      const p = await window.api.saveFile({ defaultName: base + '.fountain', content: L.toFountain(state),
        contentByExt: { json: projectJSON(), fdx: L.toFDX(state) },
        filters: [{ name: 'Fountain screenplay', extensions: ['fountain'] },
                  { name: 'Final Draft', extensions: ['fdx'] },
                  { name: 'Text', extensions: ['txt'] },
                  { name: 'Project backup', extensions: ['json'] }] });
      if (!p) return false;
      // Project switched while the dialog was open: the file holds the
      // old project; do not stamp its path/dirty onto the new one.
      if (state !== saveState) { toast(PT('savedTo', { path: p })); return true; }
      currentPath = p; if (stateRev === revAtSave) dirty = false;
      syncDocState(); persistNow(); renderStats();
      try { preserveCurrentToLibrary(true); } catch (e) {}
      toast(PT('savedTo', { path: p })); return true;
    }
    const p = await saveText(base + '.fountain', L.toFountain(state));
    if (p) { dirty = false; renderStats(); return true; }
    return false;
  } catch (e) { toast(PT('errSave', { msg: e.message }), true); return false; }
}
async function saveBackup() {
  const p = await saveText(L.sanitizeFilename(state.title, 'screenplay') + '.json', projectJSON());
  if (p) toast(PT('backupSaved', { path: p }));
}
async function confirmDiscard() {
  if (!dirty) return true;
  if (confirm(PT('unsavedConfirm'))) return saveProject(false);
  return true;
}
let openGeneration = 0, openInFlight = false;
function applyMachineLanguageToState() {
  // UI language is a machine preference: opening a project must not
  // flip the interface to the file's stored language.
  try {
    const saved = localStorage.getItem('scenarist-lang');
    if (saved === 'ro' || saved === 'en') {
      if (!state.settings) state.settings = {};
      state.settings.language = saved;
    }
  } catch (e) {}
}
function preserveBeforeReplace() {
  try {
    return !(typeof preserveCurrentToLibrary === 'function' &&
      preserveCurrentToLibrary() === false);
  } catch (e) { return true; }
}
function finishProjectSwitch() {
  applyMachineLanguageToState();
  try { if (typeof closeStartScreen === 'function') closeStartScreen(false); }
  catch (e) {}
  persistNow(); // crash right after switch must reload THIS project
  try { if (typeof applyLanguage === 'function') applyLanguage(); } catch (e) {}
}
async function openFrom(result) {
  if (!result) return false;
  const gen = ++openGeneration;
  try {
    const lowerPath = result.path.toLowerCase();
    if (lowerPath.endsWith('.docx')) {
      toast(PT('docxImportUnsupported'), true);
      return false;
    }
    // Binary payload that is not a known import format (user picked an
    // .exe/.zip/... via All Files): never fall through to the text parser,
    // which would replace the project with a blank one whose currentPath
    // points at that binary file — a later Ctrl+S would overwrite it.
    if (lowerPath.endsWith('.scenarist')) {
      if (!result.base64) { toast(PT('binaryReadFailed'), true); return false; }
      const opened = await L.parseScenaristBundleAsync(bytesFromBase64(result.base64));
      if (gen !== openGeneration) return false; // a newer open won
      // Same corrupt/empty guard as every other import path: an
      // all-empty bundle must not replace the open project (and then
      // let Ctrl+S overwrite the bundle file with the blank).
      if (!opened.state || !Array.isArray(opened.state.blocks)
          || !opened.state.blocks.some(b => b && String(b.text || '').trim()))
        throw new Error('import produced an empty project (corrupt file?)');
      if (!preserveBeforeReplace()) return false;
      clearUndoHistory();
      state = L.normalizeState(opened.state); ensureP3(state);
      stateRev++;
      currentPath = /[\\/]/.test(result.path) ? result.path : null;
      selSceneId = null; dirty = !currentPath;
      switchView('editor'); renderEditor(); syncDocState();
      toast(PT('openedToast', { path: result.path }));
      setCurrentLibraryId(null); preserveCurrentToLibrary();
      finishProjectSwitch();
      return true;
    }
    if (result.base64 && !/\.(highland|celtx|fadein|html|htm)$/.test(lowerPath)) {
      toast(PT('unsupportedFileType'), true);
      return false;
    }
    if (/\.(highland|celtx|fadein|html|htm)$/.test(lowerPath)) {
      if (typeof L.importForeign !== 'function') { toast(PT('foreignImportUnavailable'), true); return false; }
      if (!result.base64) { toast(PT('binaryReadFailed'), true); return false; }
      const imported = await L.importForeign(result.path.split(/[\\/]/).pop(), bytesFromBase64(result.base64));
      if (gen !== openGeneration) return false;
      const importedState = imported.state || imported;
      if (!importedState || !Array.isArray(importedState.blocks) ||
          !importedState.blocks.some(b => b && String(b.text || '').trim()))
        throw new Error('import produced an empty project (corrupt file?)');
      if (!preserveBeforeReplace()) return false;
      clearUndoHistory(); // project switch: no undo into the previous project
      state = L.normalizeState(importedState); ensureP3(state);
      stateRev++; // replacement: preserve/memo caches must not leak across
      currentPath = null; selSceneId = null; dirty = true;
      switchView('editor'); renderEditor(); syncDocState();
      const warn = (imported.warnings || []).filter(Boolean);
      toast(PT('importedToast', { format: imported.format || 'foreign', path: result.path })
        + (warn.length ? ' — ' + warn.slice(0, 3).join(' ') : '')
        + ' ' + STR('saveAs') + '.', !!warn.length);
      setCurrentLibraryId(null); preserveCurrentToLibrary();
      finishProjectSwitch();
      return true;
    }
    const isJson = lowerPath.endsWith('.json');
    const content = String(result.content || '').replace(/^\uFEFF/, '');
    // Corrupt/binary content must abort, not parse into a blank script
    // that replaces the open project.
    const controlCount = (content.match(/[\u0000-\u0008\u000e-\u001f]/g) || []).length;
    if (content.includes('\u0000') || controlCount > Math.max(8, content.length / 20))
      throw new Error('file looks binary/corrupt, not a screenplay');
    const parsed = isJson ? JSON.parse(content) : null;
    if (isJson && (!parsed || typeof parsed !== 'object' ||
        !Array.isArray(parsed.blocks) || !parsed.blocks.length))
      throw new Error('not a Scenarist project file');
    const nextState = isJson ? L.normalizeState(parsed)
      : lowerPath.endsWith('.fdx') ? L.parseFDX(content)
      : L.parseFountain(content);
    if (content.trim() &&
        !(nextState.blocks || []).some(b => b && String(b.text || '').trim()))
      throw new Error('import produced an empty project (corrupt file?)');
    if (!preserveBeforeReplace()) return false;
    clearUndoHistory(); // project switch: snapshots carry the old path
    state = nextState;
    ensureP3(state);
    stateRev++; // replacement: preserve/memo caches must not leak across
    // A file without a project identity (Fountain/FDX/pre-identity JSON)
    // mints one on parse; reopening the same path must reuse the
    // library entry's identity instead of forking the sync file. A
    // JSON file carrying a valid identity always wins.
    if (!(isJson && L.isValidProjectId(parsed.projectId)) &&
        typeof loadLibrary === 'function') {
      try {
        const known = loadLibrary().find(e => e.filePath === result.path &&
          e.state && L.isValidProjectId(e.state.projectId));
        if (known) {
          state.projectId = known.state.projectId;
          (state.snapshots || []).forEach(snap => {
            if (snap && snap.data) snap.data.projectId = state.projectId;
          });
        }
      } catch (e) { /* library unavailable: minted identity stands */ }
    }
    // Drag-drop gives a bare file name, not a path: never let Ctrl+S
    // write to that fake relative path.
    const realPath = /[\\/]/.test(result.path) ? result.path : null;
    currentPath = realPath; selSceneId = null; dirty = !realPath;
    switchView('editor'); renderEditor(); syncDocState();
    toast(PT('openedToast', { path: result.path }));
    setCurrentLibraryId(null); preserveCurrentToLibrary();
    finishProjectSwitch();
    return true;
  } catch (e) { toast(PT('errOpen', { msg: e.message }), true); return false; }
}
async function openProject() {
  if (!window.api) { toast(PT('openDesktopOnly'), true); return false; }
  if (openInFlight) return false;
  openInFlight = true;
  try {
    if (!(await confirmDiscard())) return false;
    return await openFrom(await window.api.openFile());
  } catch (e) { toast(PT('errOpen', { msg: e.message }), true); return false; }
  finally { openInFlight = false; }
}
async function openRecent(p) {
  if (openInFlight) return false;
  openInFlight = true;
  try {
    if (!(await confirmDiscard())) return false;
    return await openFrom(await window.api.openPath(p));
  } catch (e) { toast(PT('errOpen', { msg: e.message }), true); return false; }
  finally { openInFlight = false; }
}
function printBody(extra) {
  const st = settings();
  return L.printHTML(state, Object.assign({ sceneNumbers: showSceneNumbers,
    sceneLabels: sceneLabelsMap(),
    paginated: true,
    includeComments: !!st.includeCommentsPdf,
    showChanges: !!st.showChangesPdf,
    coloredRevisionPages: !!st.coloredRevisionPages,
    pageSize: st.pageSize,
    date: new Date().toLocaleDateString('en-GB'),
    watermark: st.watermarkOn ? st.watermarkText : '',
    pageNumStyle: st.pageNumStyle,
    headerText: st.headerText }, extra || {}));
}
function doPrint() { $('#printArea').innerHTML = printBody(); window.print(); }
async function exportPdf(opts) {
  opts = opts || {};
  const name = L.sanitizeFilename(state.title, 'screenplay') + '.pdf';
  if (!window.api || !window.api.exportPdf) { toast(PT('pdfDesktopOnly'), true);
    $('#printArea').innerHTML = printBody(opts.print); window.print(); return; }
  try {
    const st = settings();
    // printHTML already emits the header + locked page labels; the
    // native print template must not stamp a second header/number.
    const p = await window.api.exportPdf({ defaultName: name, html: printBody(opts.print),
      pageSize: opts.pageSize || st.pageSize, headerText: '', pageNumStyle: 'none',
      printBackground: true });
    if (p) { toast(PT('pdfSavedTo', { path: p })); $('#savedNote').textContent = PT('pdfSavedTo', { path: p }); }
  } catch (e) { toast(PT('errPdf', { msg: e.message }), true); }
}

/* ---------- menu + global keys (menu accelerators are the single source in Electron) ---------- */
async function menuAction(a) {
  if (a === 'new') { if (!(await confirmDiscard())) return;
    if (typeof preserveCurrentToLibrary === 'function' &&
        preserveCurrentToLibrary() === false) return; // library save failed
    clearUndoHistory();
    const keepWriter = ensureWriter(state);
    state = L.normalizeState({ title: '', author: state.author, writer: keepWriter, blocks: [L.block('sceneHeading','INT. '), L.block('action','')] });
    stateRev++; // replacement: preserve/memo caches must not leak across
    ensureP3(state); ensureWriter(state);
    currentPath = null; selSceneId = null; dirty = false;
    setCurrentLibraryId(null);
    applyMachineLanguageToState();
    switchView('editor'); renderEditor(state.blocks[0].id); syncDocState(); persistNow(); preserveCurrentToLibrary(true); toast(PT('newScreenplayToast')); }
  else if (a === 'open') openProject();
  else if (a.startsWith('openPath:')) openRecent(a.slice(9));
  else if (a === 'save') saveProject(false);
  else if (a === 'saveAs') saveProject(true);
  else if (a === 'saveAndClose') {
    const closeState = state, closeRev = stateRev;
    if (await saveProject(false)) {
      // Edited/switched during the save: closing would lose that work.
      if (state === closeState && !dirty &&
          (stateRev === closeRev || !dirty)) window.api.closeNow();
      else toast(lang() === 'ro'
        ? 'Modificări noi în timpul salvării — fereastra rămâne deschisă.'
        : 'New edits during save — window stays open.', true);
    }
  }
  else if (a === 'exportFountain') saveText(L.sanitizeFilename(state.title,'screenplay') + '.fountain', L.toFountain(state));
  else if (a === 'exportFdx') saveText(L.sanitizeFilename(state.title,'screenplay') + '.fdx', L.toFDX(state));
  else if (a === 'exportTxt') saveText(L.sanitizeFilename(state.title,'screenplay') + '.txt', L.toFountain(state));
  else if (a === 'print') doPrint();
  else if (a === 'exportPdf') openExportModal();
  else if (a === 'saveBackup') saveBackup();
  else if (a === 'zen') document.body.classList.toggle('zen');
  else if (a === 'focusMode') document.body.classList.toggle('focusMode');
  else if (a === 'find') openFind();
  else if (a === 'help') openHelpModal();
  else if (a === 'undo' || a === 'redo') {
    const ae = document.activeElement;
    const inField = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)
      && !ae.classList.contains('blk');
    if (inField) { try { document.execCommand(a); } catch (e) {} }
    else if (a === 'undo') doUndo(); else doRedo();
  }
  else if (a === 'exportDocx') exportDocx();
  else if (a === 'exportRtf') exportRtf();
  else if (a === 'lockPages') toggleLockPages();
  else if (a === 'lockScenes') toggleLockScenes();
  else if (a === 'printCards') printCards();
  else if (a === 'printStoryboard') printStoryboard();
  else if (a === 'printSchedule') printSchedule();
  else if (a.startsWith('template:')) newFromTemplate(a.slice(9));
  else if (a.startsWith('lang:')) setLanguage(a.slice(5));
  else if (a === 'syncFolder') openSyncModal();
  else if (a === 'syncExport') exportSyncPackage();
  else if (a === 'syncImport') importSyncPackage();
  else if (a === 'collabHost') openCollabModal('host');
  else if (a === 'collabJoin') openCollabModal('join');
  else if (a === 'checkUpdates') checkForUpdates(true);
  else if (a.startsWith('view:')) switchView(a.slice(5));
  else if (a === 'palette') openPalette();
  else if (a === 'inspector') toggleInspector();
  else if (a === 'navigator') toggleNavigator();
  else if (a === 'settings') toggleSettingsPop();
  else if (a === 'titlePage') openTitlePage();
  else if (a === 'snapshots') renderSnapshots();
  else if (a === 'templates') openTemplatesModal();
  else if (a === 'export') openExportModal();
  else if (a === 'thesaurus') openThesaurus();
  else if (a === 'trackChanges') setTrackChanges(!trackOn());
  else if (a === 'typewriter') toggleTypewriter();
  else if (a.startsWith('theme:')) setTheme(a.slice(6));
  else if (a === 'zoomIn') setZoom(zoom + .1);
  else if (a === 'zoomOut') setZoom(zoom - .1);
  else if (a === 'zoomReset') setZoom(1);
  else if (a === 'writingStarter') openSnippetPicker();
  else if (a === 'sluglineBuilder') { snippetTarget = captureSnippetTarget(); openSluglineBuilder(); }
  else if (a === 'exampleProject') openExampleProject();
  else if (a === 'resetExampleProject') resetExampleProject();
  else if (a === 'shotTemplates') { switchView('production');
    const sel = $('#shotTplSelect'); if (sel) sel.focus(); }
}
if (window.api && window.api.onMenu) window.api.onMenu(menuAction);
function focusEditorBlock() {
  switchView('editor');
  const ta = document.querySelector('textarea.blk[data-id="' + selAttr(focusId || '') + '"]')
    || document.querySelector('textarea.blk');
  if (ta) { ta.focus(); return true; }
  return false;
}
function cycleRegions(backwards) {
  const regions = [
    () => document.querySelector('#modes button.active') || document.querySelector('#modes button'),
    () => document.querySelector('#subnav:not([hidden]) button.active')
      || document.querySelector('#subnav:not([hidden]) button'),
    () => document.querySelector('.sceneItem.sel') || $('#addScene'),
    () => currentView !== 'editor' ? null
      : document.querySelector('textarea.blk[data-id="' + selAttr(focusId || '') + '"]')
        || document.querySelector('textarea.blk'),
    () => document.body.classList.contains('inspector-hidden') ? null
      : ($('#inspector').querySelector('input,select,textarea,button') || $('#inspClose')),
    () => $('#paletteHint'),
  ];
  const active = document.activeElement;
  const containers = ['#modes', '#subnav', '#navigator', '#view-editor', '#inspector', '#statusbar'];
  let cur = containers.findIndex(sel => active && active.closest && active.closest(sel));
  for (let step = 1; step <= regions.length; step++) {
    const idx = ((cur + (backwards ? -step : step)) % regions.length + regions.length) % regions.length;
    const el = regions[idx]();
    if (el) { el.focus(); return; }
  }
}
document.addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'F6' || (mod && e.key === 'Tab')) {
    if (!$('#palette').hidden || !$('#helpModal').hidden || !$('#docModal').hidden ||
        !$('#startScreen').hidden || !$('#snippetPicker').hidden ||
        !$('#overflowMenu').hidden || !$('#settingsPop').hidden ||
        !$('#elementPicker').hidden || !$('#elementsMenu').hidden ||
        (document.querySelector('#tutorial') && !document.querySelector('#tutorial').hidden)) {
      e.preventDefault(); return; // modal trap wins
    }
    e.preventDefault(); cycleRegions(e.shiftKey); return;
  }
  if (e.key === 'Escape') {
    if (!$('#snippetPicker').hidden) { e.preventDefault(); closeSnippetPicker(true); return; }
    if (!$('#palette').hidden) { e.preventDefault(); closePalette(); return; }
    if (!$('#overflowMenu').hidden || !$('#settingsPop').hidden) { closePopovers(true); return; }
    if (!$('#elementsMenu').hidden) { closeElementsMenu(true); return; }
    if (!$('#elementPicker').hidden) { hideElementPicker(true); return; }
    if (!$('#helpModal').hidden) { closeHelpModal(); return; }
    if (!$('#docModal').hidden) { closeDocModal(); return; }
    if (!$('#findbar').hidden) { closeFind(true); return; }
    const boardMenu = $('#boardMenu');
    if (boardMenu && !boardMenu.hidden) {
      e.preventDefault(); boardMenu.hidden = true;
      const more = $('#boardMore');
      if (more) { more.setAttribute('aria-expanded', 'false'); more.focus(); }
      return;
    }
    if (beatLinkMode) { beatLinkMode = false; beatLinkSource = null; renderBeats(); return; }
    if (document.body.classList.contains('zen')) { document.body.classList.remove('zen'); return; }
    const active = document.activeElement;
    if (active && active.classList && active.classList.contains('blk')) {
      // keyboard exit from the editor (Tab changes element type there)
      const tab = document.querySelector('#modes button.active') || document.querySelector('#modes button');
      if (tab) { e.preventDefault(); tab.focus(); }
      return;
    }
    if (currentView !== 'editor') { switchView('editor'); setTimeout(() => focusEditorBlock(), 0); return; }
    return;
  }
  const modK = e.ctrlKey || e.metaKey;
  if (modK && e.shiftKey && e.code === 'Space') {
    e.preventDefault();
    if ($('#snippetPicker').hidden) openSnippetPicker();
    return;
  }
  if (!window.api && modK && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (!window.api && modK && e.key.toLowerCase() === 'i') { e.preventDefault(); toggleInspector(); return; }
  if (!window.api && modK && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleNavigator(); return; }
  if (modK && e.key === '.') { e.preventDefault(); showElementPicker(true); return; }
  if (modK && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(zoom + .1); return; }
  if (modK && e.key === '-') { e.preventDefault(); setZoom(zoom - .1); return; }
  if (modK && e.key === '0') { e.preventDefault(); setZoom(1); return; }
  if (e.key === 'F1') { e.preventDefault(); openHelpModal(); return; }
  /* Ctrl+A on storyboard selects board CARDS only, never all UI text
     (Fredy). Editable fields keep native select-all. */
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'a' &&
      currentView === 'storyboard') {
    const t = e.target;
    const editable = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' || t.isContentEditable);
    if (!editable) {
      e.preventDefault();
      try { window.getSelection().removeAllRanges(); } catch (err) {}
      boardSel = new Set(curBoard().cards.map(c => c.id));
      boardSelArrow = null;
      renderStoryboard();
      return;
    }
  }
  if (mod && e.shiftKey && e.key.toLowerCase() === 't') { e.preventDefault(); openThesaurus(); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'j') { e.preventDefault(); toggleWriteStrip(); return; }
  if (!window.api) { // browser fallback only; Electron menu accelerators handle these (no double-fire)
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(e.shiftKey); }
    if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); doPrint(); }
    if (mod && e.key.toLowerCase() === 'f' && !e.shiftKey) { e.preventDefault(); openFind(); }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); document.body.classList.toggle('zen'); }
    if (mod && e.key.toLowerCase() === 'z') {
      const ae = document.activeElement;
      const inField = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' ||
        ae.isContentEditable) && !ae.classList.contains('blk');
      if (!inField) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    }
  } else if (mod && e.key.toLowerCase() === 'y') {
    const ae = document.activeElement;
    const inField = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' ||
      ae.isContentEditable) && !ae.classList.contains('blk');
    if (!inField) { e.preventDefault(); doRedo(); }
  }
});

/* ================= P3 v1.2.0: locking, threads, comments, track changes ================= */
function ensureP3(st) {
  if (!st || typeof st !== 'object') return st;
  st.threads = Array.isArray(st.threads) ? st.threads : [];
  if (!st.boards || !Array.isArray(st.boards.boards)) st.boards = L.normalizeBoards(st.boards);
  st.beats = Array.isArray(st.beats) ? st.beats : [];
  st.comments = Array.isArray(st.comments) ? st.comments : [];
  st.changes = Array.isArray(st.changes) ? st.changes : [];
  st.dismissedTags = Array.isArray(st.dismissedTags) ? st.dismissedTags : [];
  st.bechdel = (st.bechdel && typeof st.bechdel === 'object') ? st.bechdel : {};
  st.schedule = (st.schedule && typeof st.schedule === 'object' && Array.isArray(st.schedule.days))
    ? st.schedule : { days: [] };
  st.lock = (st.lock && typeof st.lock === 'object') ? st.lock : {};
  if (!st.lock.pages || typeof st.lock.pages !== 'object') st.lock.pages = { locked: false };
  if (!st.lock.scenes || typeof st.lock.scenes !== 'object') st.lock.scenes = { locked: false };
  st.settings = (st.settings && typeof st.settings === 'object') ? st.settings : {};
  if (st.settings.authorName == null) st.settings.authorName = '';
  if (st.settings.trackChanges == null) st.settings.trackChanges = false;
  if (st.settings.includeCommentsPdf == null) st.settings.includeCommentsPdf = false;
  if (st.settings.coloredRevisionPages == null) st.settings.coloredRevisionPages = false;
  if (st.settings.showChangesPdf == null) {
    try { st.settings.showChangesPdf = localStorage.getItem('scenarist-showchanges') === '1'; }
    catch (e) { st.settings.showChangesPdf = false; }
  }
  st.sceneMeta = (st.sceneMeta && typeof st.sceneMeta === 'object') ? st.sceneMeta : {};
  Object.values(st.sceneMeta).forEach(m => {
    if (m && typeof m === 'object') {
      if (!Array.isArray(m.threads)) m.threads = [];
      if (m.omitted == null) m.omitted = false;
    }
  });
  (st.shots || []).forEach(sh => { if (sh && sh.image != null && typeof sh.image !== 'string') delete sh.image; });
  if (st.bible && st.bible.characters) Object.values(st.bible.characters).forEach(c => {
    if (c && typeof c === 'object') { if (c.gender == null) c.gender = ''; if (c.pronouns == null) c.pronouns = ''; }
  });
  return st;
}
function authorName() { return (settings().authorName || state.author || 'Author').trim() || 'Author'; }

/* --- locked pagination + scene labels --- */
function computePagination() {
  const opts = { pageSize: settings().pageSize };
  const lock = state.lock && state.lock.pages;
  if (lock && lock.locked && typeof L.lockedPagination === 'function') {
    try {
      const r = L.lockedPagination(state.blocks, lock, opts);
      if (r && Array.isArray(r.pages)) {
        r.labels = Array.isArray(r.labels) && r.labels.length === r.pages.length
          ? r.labels : r.pages.map((_, i) => String(i + 1));
        r.omitted = Array.isArray(r.omitted) ? r.omitted : [];
        r.pageCount = r.pageCount || r.pages.length;
        r.pageOfBlock = r.pageOfBlock || {};
        if (!r.labelOfBlock) { r.labelOfBlock = {};
          Object.entries(r.pageOfBlock).forEach(([id, pg]) => { r.labelOfBlock[id] = r.labels[pg - 1] || pg; }); }
        return r;
      }
    } catch (e) { /* fall through to plain pagination */ }
  }
  const r = L.paginate(state.blocks, opts);
  r.labels = r.pages.map((_, i) => String(i + 1));
  r.omitted = [];
  r.labelOfBlock = {};
  Object.entries(r.pageOfBlock).forEach(([id, pg]) => { r.labelOfBlock[id] = String(pg); });
  return r;
}
function pageLabel(pi) { return (pagination && pagination.labels && pagination.labels[pi]) || String(pi + 1); }
let sceneLabelCache = { sig: '', map: {}, rev: -1, blocks: null };
function sceneLabelsMap() {
  if (sceneLabelCache.rev === stateRev && sceneLabelCache.blocks === state.blocks)
    return sceneLabelCache.map;
  const sc = scenes();
  const sig = sc.map(x => x.id).join(',') + '|' + JSON.stringify(state.lock && state.lock.scenes || {});
  let map = Object.create(null);
  sc.forEach(x => { map[x.id] = String(x.index); });
  if (typeof L.sceneLabels === 'function') {
    try {
      const r = L.sceneLabels(state.blocks, state.lock && state.lock.scenes);
      if (r && r.labels) {
        if (Array.isArray(r.labels)) r.labels.forEach((v, i) => {
          if (v && typeof v === 'object' && v.id) map[v.id] = String(v.label);
          else if (sc[i]) map[sc[i].id] = String(v);
        });
        else Object.entries(r.labels).forEach(([k, v]) => { map[k] = String(v); });
      }
      if (r && Array.isArray(r.list)) r.list.forEach(v => {
        const vid = v && (v.sceneId || v.id);
        if (vid && v.label != null) map[vid] = String(v.label); });
    } catch (e) { /* keep numeric labels */ }
  }
  sceneLabelCache = { sig, map, rev: stateRev, blocks: state.blocks };
  return map;
}
function sceneLabelOf(id) { return sceneLabelsMap()[id] || String(sceneIndexOf(id) || '?'); }
const FALLBACK_TINTS = { Blue: '#dbeafe', Pink: '#fce7f3', Yellow: '#fef9c3', Green: '#dcfce7',
  Goldenrod: '#fef3c7', Buff: '#f5e6c8', Salmon: '#ffe4e0', Cherry: '#ffe0e6', Tan: '#e8dcc3', White: '' };
function revisionColorList() {
  const list = Array.isArray(L.REVISION_COLORS) && L.REVISION_COLORS.length
    ? L.REVISION_COLORS.slice() : ['White'];
  if (state.revision && state.revision.color && !list.includes(state.revision.color))
    list.push(state.revision.color); // never silently drop a saved color
  return list;
}
function revisionColorOptions() {
  return revisionColorList().map(c =>
    '<option' + (state.revision.color === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
}
function revisionTint(color) {
  const direct = (L.REVISION_TINTS && L.REVISION_TINTS[color]) || FALLBACK_TINTS[color];
  if (direct) return direct;
  /* 2nd-cycle colors (e.g. "Blue 2", "2nd Blue", "Blue (2nd)") tint as base. */
  const base = String(color || '').replace(/\(?2nd\)?/gi, '').replace(/\s*2\s*$/, '').trim();
  const named = Object.keys(FALLBACK_TINTS).find(k => k.toLowerCase() === base.toLowerCase());
  return (L.REVISION_TINTS && named && L.REVISION_TINTS[named]) || (named && FALLBACK_TINTS[named]) || '';
}
function normalizeLockResult(r, key) {
  if (!r || typeof r !== 'object') return null;
  if (r[key] && typeof r[key] === 'object' && (r[key].locked !== undefined || r[key].anchors || r[key].numbers))
    return r[key];
  return r;
}
function toggleLockPages() {
  ensureP3(state);
  if (state.lock.pages.locked) {
    if (!confirm(PT('unlockPagesConfirm'))) return;
    pushUndo(true); state.lock.pages = { locked: false };
    markDirty(); renderEditor(focusId); toast(PT('pagesUnlocked')); return;
  }
  pushUndo(true);
  let lock = null;
  if (typeof L.lockPages === 'function') {
    try { lock = normalizeLockResult(L.lockPages(state.blocks, { pageSize: settings().pageSize }), 'pages'); }
    catch (e) { lock = null; }
  }
  if (!lock) lock = { locked: true, at: new Date().toISOString(),
    total: pagination ? pagination.pageCount : L.totalPages(state.blocks),
    blockPage: pagination ? { ...pagination.pageOfBlock } : {}, anchors: {} };
  lock.locked = true; if (!lock.at) lock.at = new Date().toISOString();
  state.lock.pages = lock; markDirty(); renderEditor(focusId);
  toast(PT('pagesLocked', { total: lock.total || (pagination && pagination.pageCount) || '?' }));
}
function toggleLockScenes() {
  ensureP3(state);
  if (state.lock.scenes.locked) {
    if (!confirm(PT('unlockScenesConfirm'))) return;
    pushUndo(true); state.lock.scenes = { locked: false };
    markDirty(); renderEditor(focusId); renderNavigator(); toast(PT('scenesUnlocked')); return;
  }
  pushUndo(true);
  let lock = null;
  if (typeof L.lockScenes === 'function') {
    try { lock = normalizeLockResult(L.lockScenes(state.blocks), 'scenes'); } catch (e) { lock = null; }
  }
  if (!lock) { const numbers = {}; scenes().forEach(x => { numbers[x.id] = String(x.index); });
    lock = { locked: true, at: new Date().toISOString(), total: scenes().length, numbers }; }
  lock.locked = true; if (!lock.at) lock.at = new Date().toISOString();
  state.lock.scenes = lock; markDirty(); renderEditor(focusId); renderNavigator();
  toast(PT('scenesLocked', { total: lock.total || scenes().length }));
}

/* --- story threads --- */
let corkThreadFilter = '';
function threadById(id) { return (state.threads || []).find(t => t.id === id) || null; }
function sceneThreadIds(sceneId) {
  const m = sceneMetaOf(sceneId);
  return (m && Array.isArray(m.threads)) ? m.threads : [];
}
function threadDotsHTML(sceneId) {
  const dots = sceneThreadIds(sceneId).map(id => threadById(id)).filter(Boolean)
    .map(t => '<i style="background:' + safeColor(t.color) + '" title="' + esc(t.name) + '"></i>').join('');
  return dots ? '<span class="threadDots">' + dots + '</span>' : '';
}
function filterScenesByThreadUI(threadId) {
  const sc = scenes();
  if (typeof L.filterScenesByThread === 'function') {
    try {
      const r = L.filterScenesByThread(state, threadId);
      if (Array.isArray(r)) {
        const ids = r.map(x => (x && typeof x === 'object') ? (x.id || x.sceneId) : x);
        const picked = sc.filter(x => ids.includes(x.id));
        if (picked.length || !sc.some(x => sceneThreadIds(x.id).includes(threadId))) return picked;
      }
    } catch (e) { /* manual fallback */ }
  }
  return sc.filter(x => sceneThreadIds(x.id).includes(threadId));
}
function renderCorkTools() {
  const el = $('#corkTools'); if (!el) return;
  ensureP3(state);
  el.innerHTML = '<b>' + esc(PT('storyThreads')) + '</b>'
    + '<select id="corkThreadFilter" aria-label="' + esc(PT('filterThreadLabel')) + '"><option value="">' + esc(PT('allScenes')) + '</option>'
    + state.threads.map(t => '<option value="' + esc(t.id) + '"' + (corkThreadFilter === t.id ? ' selected' : '')
        + '>' + esc(t.name) + '</option>').join('') + '</select>'
    + foldHTML(PT('foldNewThread'),
        '<input id="newThreadName" placeholder="' + esc(PT('newThreadPlaceholder')) + '" aria-label="' + esc(PT('newThreadNameLabel')) + '">'
        + '<input type="color" id="newThreadColor" value="#3b82f6" aria-label="' + esc(PT('threadColorLabel')) + '">'
        + '<button id="addThreadBtn">' + esc(PT('addThread')) + '</button>'
        + (corkThreadFilter ? '<button id="delThreadBtn">' + esc(PT('deleteThread')) + '</button>' : ''),
        'foldInline')
    + '<span class="spacer"></span>'
    + '<span class="foldWrap">' + foldHTML(PT('foldExports'),
        '<button id="printCardsBtn">' + esc(PT('printCardsLabel')) + '</button>'
        + '<button id="exportCardsBtn">' + esc(PT('exportCardsPdf')) + '</button>',
        'foldInline') + '</span>';
  $('#corkThreadFilter').addEventListener('change', e => { corkThreadFilter = e.target.value; renderCorkboard(); });
  $('#addThreadBtn').addEventListener('click', () => {
    const name = $('#newThreadName').value.trim();
    if (!name) { toast(PT('nameThreadFirst'), true); return; }
    pushUndo(true);
    state.threads.push({ id: L.uid(), name, color: $('#newThreadColor').value });
    markDirty(); renderCorkboard(); renderInspector();
    toast(PT('threadAdded', { name }));
  });
  const del = $('#delThreadBtn');
  if (del) del.addEventListener('click', () => {
    const t = threadById(corkThreadFilter); if (!t) return;
    if (!confirm(PT('deleteThreadConfirm', { name: t.name }))) return;
    pushUndo(true);
    state.threads = state.threads.filter(x => x.id !== t.id);
    Object.values(state.sceneMeta).forEach(m => { if (m.threads) m.threads = m.threads.filter(id => id !== t.id); });
    corkThreadFilter = ''; markDirty(); renderCorkboard(); renderNavigator(); renderInspector();
  });
  $('#printCardsBtn').addEventListener('click', printCards);
  $('#exportCardsBtn').addEventListener('click', exportCardsPdf);
}
function cardsHTML() {
  if (typeof L.indexCardsHTML === 'function') {
    try { const h = L.indexCardsHTML(state); if (h) return h; } catch (e) { /* fallback */ }
  }
  return '<div class="indexCards">' + scenes().map(x => {
    const m = sceneMetaOf(x.id);
    return '<div class="indexCard" style="border-top-color:' + safeColor(m.color) + '"><small>' + esc(PT('sceneWord')) + ' '
      + esc(sceneLabelOf(x.id)) + ' · ' + L.formatEighths(x.eighths) + '</small><br><b>' + esc(x.heading)
      + '</b><p>' + esc(m.synopsis || '') + '</p><small>' + esc(x.characters.join(', ')) + '</small></div>';
  }).join('') + '</div>';
}
function printHTMLDoc(html) { $('#printArea').innerHTML = html; window.print(); }
async function exportHtmlPdf(html, name) {
  if (!window.api || !window.api.exportPdf) { toast(PT('pdfDesktopPrint'), true); printHTMLDoc(html); return; }
  try {
    const p = await window.api.exportPdf({ defaultName: name, html,
      pageSize: settings().pageSize, printBackground: true });
    if (p) { toast(PT('pdfSavedTo', { path: p })); $('#savedNote').textContent = PT('pdfSavedTo', { path: p }); }
  } catch (e) { toast(PT('errPdf', { msg: e.message }), true); }
}
function printCards() { printHTMLDoc(cardsHTML()); }
function exportCardsPdf() { exportHtmlPdf(cardsHTML(), L.sanitizeFilename(state.title, 'screenplay') + '-cards.pdf'); }

/* --- comments --- */
function commentCountFor(blockId) {
  return (state.comments || []).filter(c => c.blockId === blockId && !c.resolved).length;
}
function focusedBlock() {
  return state.blocks.find(b => b.id === focusId)
    || (currentScene() ? state.blocks.find(b => b.id === currentScene().id) : null)
    || state.blocks[0] || null;
}
function addCommentUI(blockId, text) {
  const payload = { id: L.uid(), blockId, author: authorName(), text,
    at: new Date().toISOString(), resolved: false, replies: [] };
  if (typeof L.addComment === 'function') {
    try {
      const before = (state.comments || []).length;
      const r = L.addComment(state, payload);
      if (r && Array.isArray(r.blocks)) { state = ensureP3(r); return; }
      if ((state.comments || []).length > before) { ensureP3(state); return; }
    } catch (e) { /* manual fallback */ }
  }
  state.comments.push(payload);
}
function resolveCommentUI(id, resolved) {
  if (typeof L.resolveComment === 'function') {
    try {
      const r = L.resolveComment(state, id, resolved);
      if (r && Array.isArray(r.blocks)) state = ensureP3(r);
    } catch (e) { /* manual below */ }
  }
  const c = (state.comments || []).find(x => x.id === id);
  if (c && !!c.resolved !== !!resolved) c.resolved = !!resolved;
}
function fmtWhen(at) {
  const d = new Date(at);
  return isNaN(d) ? String(at || '') : d.toLocaleString('en-GB');
}

/* --- track changes core --- */
let tcBaseline = Object.create(null), tcTimers = Object.create(null), lastCommentBlockId = null;
function trackOn() { return !!settings().trackChanges; }
function pendingChangeFor(blockId) {
  return (state.changes || []).find(c => c.blockId === blockId) || null;
}
function recordChangeUI(change) {
  const payload = { id: L.uid(), author: authorName(), at: new Date().toISOString(), ...change };
  if (typeof L.recordChange === 'function') {
    try {
      const r = L.recordChange(state, payload);
      if (r && Array.isArray(r.blocks)) { state = ensureP3(r); return; }
      /* recordChange handled it even when it returns null (insert
         cancelled by delete, no-op modify): falling through would
         re-push the payload and resurrect the cancelled change,
         losing the anchor rewrite reject-all depends on. */
      ensureP3(state); return;
    } catch (e) { /* manual fallback */ }
  }
  state.changes.push(payload);
}
function tcFocusBlock(b) {
  if (trackOn() && !(b.id in tcBaseline)) tcBaseline[b.id] = b.text;
  if (lastCommentBlockId !== b.id) {
    lastCommentBlockId = b.id;
    setTimeout(() => { if (focusId === b.id) renderInspector(); }, 0);
  }
}
function tcFlushModify(b) {
  if (!trackOn() || !(b.id in tcBaseline)) return;
  const oldText = tcBaseline[b.id];
  if (oldText === b.text) return;
  const pend = pendingChangeFor(b.id);
  if (pend && (pend.type === 'modify' || pend.type === 'insert')) {
    pend.newText = b.text;
    if (pend.type === 'modify' && pend.newText === pend.oldText)
      state.changes = state.changes.filter(c => c.id !== pend.id);
  } else {
    recordChangeUI({ blockId: b.id, type: 'modify', kind: b.kind, oldText, newText: b.text });
  }
  tcBaseline[b.id] = b.text;
  syncTrackBtn();
}
function tcBlurBlock(b) {
  clearTimeout(tcTimers[b.id]);
  tcFlushModify(b);
  delete tcBaseline[b.id];
  if (trackOn()) setTimeout(() => renderInspector(), 0);
}
function tcScheduleRecord(b) {
  if (!trackOn()) return;
  if (!(b.id in tcBaseline)) tcBaseline[b.id] = b.text;
  clearTimeout(tcTimers[b.id]);
  tcTimers[b.id] = setTimeout(() => { tcFlushModify(b); renderInspector(); }, 2500);
}
function tcRecordInsert(nb, afterB) {
  if (!trackOn() || !nb) return;
  recordChangeUI({ blockId: nb.id, type: 'insert', kind: nb.kind,
    oldText: '', newText: nb.text, afterBlockId: afterB ? afterB.id : null });
  tcBaseline[nb.id] = nb.text;
  syncTrackBtn();
}
function tcRecordDelete(b, afterB) {
  if (!trackOn() || !b) return;
  /* Let recordChange cancel insert/modify pendings itself: it also
     rewrites anchors pointing at a cancelled insert, which manual
     filtering here used to skip (reject-all then misplaced blocks). */
  recordChangeUI({ blockId: b.id, type: 'delete', kind: b.kind,
    oldText: b.text, newText: '', afterBlockId: afterB ? afterB.id : null });
  delete tcBaseline[b.id];
  syncTrackBtn();
}
function manualRejectChange(c) {
  if (c.type === 'modify') {
    const b = state.blocks.find(x => x.id === c.blockId);
    if (b) b.text = c.oldText;
  } else if (c.type === 'insert') {
    state.blocks = state.blocks.filter(x => x.id !== c.blockId);
    if (!state.blocks.length) state.blocks = [L.block('action', '')];
  } else if (c.type === 'delete') {
    const nb = L.block(c.kind || 'action', c.oldText || '');
    const at = state.blocks.findIndex(x => x.id === c.afterBlockId);
    state.blocks.splice(at >= 0 ? at + 1 : state.blocks.length, 0, nb);
  }
}
function applyChangeAction(action, id) {
  pushUndo(true);
  const fn = { accept: L.acceptChange, reject: L.rejectChange,
    acceptAll: L.acceptAllChanges, rejectAll: L.rejectAllChanges }[action];
  let done = false;
  if (typeof fn === 'function') {
    try {
      const r = (action === 'acceptAll' || action === 'rejectAll') ? fn(state) : fn(state, id);
      if (r && Array.isArray(r.blocks)) { state = ensureP3(r); done = true; }
    } catch (e) { done = false; }
  }
  if (!done) {
    if (action === 'accept') state.changes = state.changes.filter(c => c.id !== id);
    else if (action === 'reject') {
      const c = state.changes.find(x => x.id === id);
      if (c) manualRejectChange(c);
      state.changes = state.changes.filter(x => x.id !== id);
    } else if (action === 'acceptAll') state.changes = [];
    else if (action === 'rejectAll') {
      [...state.changes].reverse().forEach(manualRejectChange);
      state.changes = [];
    }
  }
  tcBaseline = Object.create(null);
  markDirty(); renderEditor(focusId); syncTrackBtn();
  toast(action.startsWith('accept') ? PT('changesAccepted') : PT('changesRejected'));
}
function syncTrackBtn() {
  const b = $('#trackBtn'); if (!b) return;
  const n = (state.changes || []).length;
  b.classList.toggle('toggled', trackOn());
  b.textContent = PT('trackChangesLabel') + (trackOn() ? ' ON' : '') + (n ? ' (' + n + ')' : '');
}

/* --- Inspector P3 sections --- */
function inspectorDocP3HTML() {
  const st = settings();
  const pl = state.lock && state.lock.pages, sl = state.lock && state.lock.scenes;
  return '<h3 style="margin-top:20px">' + esc(PT('lockingReview')) + '</h3>'
    + '<label for="inspAuthorName">' + esc(PT('yourNameComments')) + '</label>'
    + '<input type="text" id="inspAuthorName" value="' + esc(st.authorName || '') + '" placeholder="' + esc(state.author || PT('authorWord')) + '">'
    + '<label><input type="checkbox" id="inspTrack"' + (st.trackChanges ? ' checked' : '') + '> ' + esc(PT('trackChangesLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspColoredRev"' + (st.coloredRevisionPages ? ' checked' : '') + '> ' + esc(PT('coloredRevLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspIncludeComments"' + (st.includeCommentsPdf ? ' checked' : '') + '> ' + esc(PT('includeCommentsLabel')) + '</label>'
    + '<label><input type="checkbox" id="inspShowChanges"' + (st.showChangesPdf ? ' checked' : '') + '> ' + esc(PT('showChangesLabel')) + '</label>'
    + '<div class="lockStatus">' + esc(PT('pagesColon')) + ' ' + (pl && pl.locked
        ? esc(PT('lockedWord')) + (pl.total ? ' ' + esc(PT('atWord')) + ' ' + pl.total : '') + (pl.at ? ' · ' + esc(fmtWhen(pl.at)) : '')
        : esc(PT('notLocked'))) + '<br>' + esc(PT('sceneNumbersColon')) + ' ' + (sl && sl.locked
        ? esc(PT('lockedWord')) + (sl.total ? ' ' + esc(PT('scenesParen', { total: sl.total })) : '') + (sl.at ? ' · ' + esc(fmtWhen(sl.at)) : '')
        : esc(PT('notLocked'))) + '</div>'
    + '<div class="inspBtnRow"><button id="inspLockPages">' + esc(PT(pl && pl.locked ? 'unlockPages' : 'lockPagesLabel')) + '</button>'
    + '<button id="inspLockScenes">' + esc(PT(sl && sl.locked ? 'unlockSceneNumbers' : 'lockSceneNumbers')) + '</button></div>'
    + '<div class="inspBtnRow"><button id="inspExport" class="primary">' + esc(PT('exportEllipsis')) + '</button>'
    + '<button id="inspThesaurus">' + esc(PT('thesaurusLabel')) + '</button></div>';
}
function wireInspectorDocP3() {
  const st = settings();
  const an = $('#inspAuthorName');
  if (an) an.addEventListener('change', e => { st.authorName = e.target.value; markDirty(); });
  const tr = $('#inspTrack');
  if (tr) tr.addEventListener('change', e => setTrackChanges(e.target.checked));
  const cr = $('#inspColoredRev');
  if (cr) cr.addEventListener('change', e => { st.coloredRevisionPages = e.target.checked;
    markDirty(); renderEditor(focusId); });
  const ic = $('#inspIncludeComments');
  if (ic) ic.addEventListener('change', e => { st.includeCommentsPdf = e.target.checked; markDirty(); });
  const sc3 = $('#inspShowChanges');
  if (sc3) sc3.addEventListener('change', e => { st.showChangesPdf = e.target.checked;
    try { localStorage.setItem('scenarist-showchanges', st.showChangesPdf ? '1' : '0'); } catch (err) {}
    markDirty(); });
  const lp = $('#inspLockPages'); if (lp) lp.addEventListener('click', toggleLockPages);
  const ls = $('#inspLockScenes'); if (ls) ls.addEventListener('click', toggleLockScenes);
  const ex = $('#inspExport'); if (ex) ex.addEventListener('click', openExportModal);
  const th = $('#inspThesaurus'); if (th) th.addEventListener('click', openThesaurus);
}
function setTrackChanges(on) {
  settings().trackChanges = !!on;
  tcBaseline = Object.create(null);
  markDirty(); syncTrackBtn(); renderInspector();
  toast(on ? PT('trackOnToast') : PT('trackOffToast'));
}
function inspectorSceneP3HTML(s) {
  ensureP3(state);
  let html = '';
  if (s) {
    html += '<h3 style="margin-top:20px">' + esc(PT('storyThreads')) + '</h3>'
      + (state.threads.length
        ? state.threads.map(t => '<label class="threadCheck"><input type="checkbox" data-thread-assign="' + esc(t.id) + '"'
            + (sceneThreadIds(s.id).includes(t.id) ? ' checked' : '') + '><i style="background:'
            + safeColor(t.color) + '"></i>' + esc(t.name) + '</label>').join('')
        : emptyHTML('emptyThreads'));
  }
  const fb = focusedBlock();
  const list = fb ? (state.comments || []).filter(c => c.blockId === fb.id) : [];
  html += '<h3 style="margin-top:20px">' + esc(PT('commentsLabel')) + '</h3>'
    + '<div style="color:var(--muted);font-size:12px;margin-bottom:8px">' + esc(PT('onCurrentBlock')) + ' '
    + esc(fb ? (elementLabel(fb.kind) + ' — ' + (fb.text.slice(0, 60) || PT('emptyWord'))) : PT('noneWordLower')) + '</div>'
    + list.map(c => '<div class="commentRow' + (c.resolved ? ' resolved' : '') + '"><b>' + esc(c.author)
        + '</b> <small>' + esc(fmtWhen(c.at)) + (c.resolved ? ' · ' + esc(PT('resolvedWord')) : '') + '</small><div>'
        + esc(c.text) + '</div>'
        + (c.replies || []).map(r => '<div class="reply"><b>' + esc(r.author) + '</b> <small>'
            + esc(fmtWhen(r.at)) + '</small><div>' + esc(r.text) + '</div></div>').join('')
        + '<div class="row"><button data-comment-resolve="' + esc(c.id) + '">' + esc(PT(c.resolved ? 'reopenWord' : 'resolveWord'))
        + '</button><button data-comment-reply="' + esc(c.id) + '">' + esc(PT('replyWord')) + '</button></div></div>').join('')
    + (list.length ? '' : emptyHTML('emptyComments'))
    + '<label for="commentText">' + esc(PT('addCommentBtn')) + '</label><textarea id="commentText" rows="2" placeholder="' + esc(PT('addCommentPlaceholder')) + '" aria-label="' + esc(PT('addCommentPlaceholder')) + '"></textarea>'
    + '<div class="inspBtnRow"><button id="commentAdd" class="primary">' + esc(PT('addCommentBtn')) + '</button></div>';
  const changes = state.changes || [];
  html += '<h3 style="margin-top:20px">' + esc(PT('trackedChangesCount', { count: changes.length })) + '</h3>'
    + (changes.length
      ? changes.map(c => '<div class="changeRow ' + (c.type === 'delete' ? 'del' : c.type === 'insert' ? 'ins' : '')
          + '"><b>' + esc(c.type) + '</b> <small>' + esc(c.kind || '') + ' · ' + esc(c.author || '')
          + ' · ' + esc(fmtWhen(c.at)) + '</small><div>'
          + (c.oldText ? '<del>' + esc(c.oldText) + '</del> ' : '')
          + (c.newText ? '<ins>' + esc(c.newText) + '</ins>' : '') + '</div>'
          + '<div class="row"><button data-change-accept="' + esc(c.id) + '">' + esc(PT('acceptWord')) + '</button>'
          + '<button data-change-reject="' + esc(c.id) + '">' + esc(PT('rejectWord')) + '</button></div></div>').join('')
        + '<div class="inspBtnRow"><button id="changesAcceptAll" class="primary">' + esc(PT('acceptAll')) + '</button>'
        + '<button id="changesRejectAll">' + esc(PT('rejectAll')) + '</button></div>'
      : '<div style="color:var(--muted);font-size:12px">' + esc(PT('noPendingChanges'))
        + (trackOn() ? '' : esc(PT('turnOnTrack'))) + '</div>');
  return html;
}
function wireInspectorSceneP3(s) {
  if (s) document.querySelectorAll('[data-thread-assign]').forEach(cb =>
    cb.addEventListener('change', () => {
      pushUndo(true);
      const m = sceneMetaEntry(s.id);
      if (!Array.isArray(m.threads)) m.threads = [];
      if (cb.checked && !m.threads.includes(cb.dataset.threadAssign)) m.threads.push(cb.dataset.threadAssign);
      if (!cb.checked) m.threads = m.threads.filter(id => id !== cb.dataset.threadAssign);
      markDirty(); renderNavigator();
    }));
  const add = $('#commentAdd');
  if (add) add.addEventListener('click', () => {
    const text = $('#commentText').value.trim();
    const fb = focusedBlock();
    if (!text || !fb) { toast(PT('commentFirst'), true); return; }
    pushUndo(true); addCommentUI(fb.id, text);
    markDirty(); renderEditor(focusId); toast(PT('commentAdded'));
  });
  document.querySelectorAll('[data-comment-resolve]').forEach(b => b.addEventListener('click', () => {
    const c = state.comments.find(x => x.id === b.dataset.commentResolve); if (!c) return;
    pushUndo(true); resolveCommentUI(c.id, !c.resolved);
    markDirty(); renderEditor(focusId);
  }));
  document.querySelectorAll('[data-comment-reply]').forEach(b => b.addEventListener('click', () => {
    const c = state.comments.find(x => x.id === b.dataset.commentReply); if (!c) return;
    openDocModal('<h2>' + esc(PT('replyTitle')) + '</h2><p style="color:var(--muted)"><b>' + esc(c.author)
      + ':</b> ' + esc(c.text) + '</p><label for="replyText">' + esc(PT('yourReply')) + '</label><textarea id="replyText" rows="3" '
      + 'style="width:100%;background:var(--panel2);border:1px solid var(--line);border-radius:7px;padding:8px"></textarea>'
      + '<div class="docBtns"><button id="replySave" class="primary">' + esc(PT('addReply')) + '</button>'
      + '<button id="replyCancel">' + esc(PT('cancelWord')) + '</button></div>');
    $('#replyCancel').addEventListener('click', closeDocModal);
    $('#replySave').addEventListener('click', () => {
      const text = $('#replyText').value.trim(); if (!text) return;
      pushUndo(true);
      if (!Array.isArray(c.replies)) c.replies = [];
      c.replies.push({ author: authorName(), text, at: new Date().toISOString() });
      markDirty(); closeDocModal(); renderInspector(); toast(PT('replyAdded'));
    });
  }));
  document.querySelectorAll('[data-change-accept]').forEach(b =>
    b.addEventListener('click', () => applyChangeAction('accept', b.dataset.changeAccept)));
  document.querySelectorAll('[data-change-reject]').forEach(b =>
    b.addEventListener('click', () => applyChangeAction('reject', b.dataset.changeReject)));
  const aa = $('#changesAcceptAll'); if (aa) aa.addEventListener('click', () => applyChangeAction('acceptAll'));
  const ra = $('#changesRejectAll'); if (ra) ra.addEventListener('click', () => applyChangeAction('rejectAll'));
}


/* ================= P3: beat board ================= */
let beatPan = { x: 40, y: 40 }, beatZoom = 1, beatFitted = false, beatLinkMode = false, beatLinkSource = null, beatActFilter = 'all';
function beatById(id) { return (state.beats || []).find(b => b.id === id) || null; }
function renderBeats() {
  const tools = $('#beatTools'), board = $('#beatBoard');
  if (!tools || !board) return;
  ensureP3(state);
  const acts = [...new Set(state.beats.map(b => b.act || 'Act I'))];
  tools.innerHTML = '<b>' + esc(PT('beatBoardLabel')) + '</b>'
    + '<button id="beatAdd" class="primary">' + esc(PT('addBeat')) + '</button>'
    + '<button id="beatLink" class="' + (beatLinkMode ? 'toggled' : '') + '">'
    + esc(PT(beatLinkMode ? (beatLinkSource ? 'clickTargetBeat' : 'clickSourceBeat') : 'linkBeats')) + '</button>'
    + '<label>' + esc(PT('actLabel')) + ' <select id="beatActFilter"><option value="all">' + esc(PT('allActs')) + '</option>'
    + acts.map(a => '<option' + (beatActFilter === a ? ' selected' : '') + '>' + esc(a) + '</option>').join('')
    + '</select></label>'
    + '<button id="beatZoomOut" aria-label="' + esc(PT('zoomOutLabel')) + '">-</button><span style="color:var(--muted);font-size:12px">'
    + Math.round(beatZoom * 100) + '%</span><button id="beatZoomIn" aria-label="' + esc(PT('zoomInLabel')) + '">+</button>'
    + '<button id="beatZoomReset" class="quiet" title="' + esc(PT('beatHint')) + '">' + esc(PT('resetView')) + '</button>';
  const visible = state.beats.filter(b => beatActFilter === 'all' || (b.act || 'Act I') === beatActFilter);
  board.innerHTML = '<div id="beatWorld"><svg id="beatSvg"></svg>'
    + (visible.length ? '' : '<div class="beatEmpty">' + emptyHTML(beatActFilter === 'all' ? 'emptyBeats' : 'emptyBeatsAct') + '</div>')
    + visible.map(b => '<div class="beatCard' + (beatLinkSource === b.id ? ' linkSource' : '')
        + '" tabindex="0" role="button" aria-label="' + esc(b.title || PT('untitledBeat')) +
        '" data-beat="' + esc(b.id) + '" style="left:' + (Number(b.x) || 0) + 'px;top:' + (Number(b.y) || 0)
        + 'px;border-top-color:' + safeColor(b.color) + '"><small>' + esc(b.act || 'Act I')
        + '</small><b>' + esc(b.title || PT('untitledBeat')) + '</b><p>' + esc(b.synopsis || '') + '</p></div>').join('')
    + '</div>';
  // v2.3.1: first enter fits all beat cards in the viewport (at 1024px
  // Act Two/Three cards sat off-screen with no affordance).
  if (!beatFitted && visible.length && board.clientWidth > 0) {
    beatFitted = true;
    const minX = Math.min(...visible.map(b => Number(b.x) || 0));
    const minY = Math.min(...visible.map(b => Number(b.y) || 0));
    const maxX = Math.max(...visible.map(b => (Number(b.x) || 0) + 220));
    const maxY = Math.max(...visible.map(b => (Number(b.y) || 0) + 140));
    beatZoom = Math.max(.3, Math.min(1,
      (board.clientWidth - 48) / Math.max(1, maxX - minX),
      (board.clientHeight - 48) / Math.max(1, maxY - minY)));
    beatPan = { x: (board.clientWidth - (maxX - minX) * beatZoom) / 2 - minX * beatZoom,
      y: Math.max(16, (board.clientHeight - (maxY - minY) * beatZoom) / 2 - minY * beatZoom) };
    const lbl = tools.querySelector('span');
    if (lbl) lbl.textContent = Math.round(beatZoom * 100) + '%';
  }
  applyBeatTransform(); drawBeatLinks();
  $('#beatAdd').addEventListener('click', addBeat);
  $('#beatLink').addEventListener('click', () => {
    beatLinkMode = !beatLinkMode; beatLinkSource = null; renderBeats();
    if (beatLinkMode) toast(PT('linkModeToast'));
  });
  $('#beatActFilter').addEventListener('change', e => { beatActFilter = e.target.value; renderBeats(); });
  $('#beatZoomIn').addEventListener('click', () => { beatZoom = Math.min(2, beatZoom * 1.2); renderBeats(); });
  $('#beatZoomOut').addEventListener('click', () => { beatZoom = Math.max(.3, beatZoom / 1.2); renderBeats(); });
  $('#beatZoomReset').addEventListener('click', () => { beatFitted = false; renderBeats(); });
  board.onwheel = e => {
    e.preventDefault();
    const r = board.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const next = Math.max(.3, Math.min(2, beatZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    beatPan.x = mx - (mx - beatPan.x) * (next / beatZoom);
    beatPan.y = my - (my - beatPan.y) * (next / beatZoom);
    beatZoom = next; applyBeatTransform();
    const lbl = tools.querySelector('span'); if (lbl) lbl.textContent = Math.round(beatZoom * 100) + '%';
  };
  board.onmousedown = e => {
    if (e.target.closest('.beatCard')) return;
    const sx = e.clientX, sy = e.clientY, px = beatPan.x, py = beatPan.y;
    board.classList.add('panning');
    const move = ev => { beatPan.x = px + ev.clientX - sx; beatPan.y = py + ev.clientY - sy; applyBeatTransform(); };
    const up = () => { board.classList.remove('panning');
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  };
  board.querySelectorAll('.beatCard').forEach(card => {
    card.addEventListener('keydown', e => {
      const beat = beatById(card.dataset.beat); if (!beat) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault();
        if (beatLinkMode) {
          if (!beatLinkSource) { beatLinkSource = beat.id; renderBeats();
            const again = board.querySelector('[data-beat="' + selAttr(beat.id) + '"]');
            if (again) again.focus(); return; }
          if (beatLinkSource !== beat.id) {
            const src = beatById(beatLinkSource);
            if (src) { if (!Array.isArray(src.links)) src.links = [];
              if (!src.links.includes(beat.id)) { pushUndo(true); src.links.push(beat.id); markDirty(); } }
          }
          beatLinkMode = false; beatLinkSource = null; renderBeats();
          toast(PT('beatsLinked')); return;
        }
        editBeat(beat.id); return;
      }
      const step = e.shiftKey ? 1 : 10;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      if (dx || dy) { e.preventDefault();
        if (!e.repeat) pushUndo(true); // one undo step per key press/hold
        beat.x = Math.round((Number(beat.x) || 0) + dx);
        beat.y = Math.round((Number(beat.y) || 0) + dy);
        card.style.left = beat.x + 'px'; card.style.top = beat.y + 'px';
        drawBeatLinks(); markDirty(); }
    });
    card.addEventListener('mousedown', e => {
      e.stopPropagation();
      const beat = beatById(card.dataset.beat); if (!beat) return;
      const sx = e.clientX, sy = e.clientY, ox = beat.x || 0, oy = beat.y || 0;
      let moved = false, undoPushed = false;
      const move = ev => {
        const dx = (ev.clientX - sx) / beatZoom, dy = (ev.clientY - sy) / beatZoom;
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true;
        if (!moved) return;
        if (!undoPushed) { pushUndo(true); undoPushed = true; } // before first mutation
        beat.x = Math.round(ox + dx); beat.y = Math.round(oy + dy);
        card.style.left = beat.x + 'px'; card.style.top = beat.y + 'px';
        drawBeatLinks();
      };
      const up = () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        if (moved) { markDirty(); return; }
        if (beatLinkMode) {
          if (!beatLinkSource) { beatLinkSource = beat.id; renderBeats(); return; }
          if (beatLinkSource !== beat.id) {
            const src = beatById(beatLinkSource);
            if (src) { if (!Array.isArray(src.links)) src.links = [];
              if (!src.links.includes(beat.id)) { pushUndo(true); src.links.push(beat.id); markDirty(); } }
          }
          beatLinkMode = false; beatLinkSource = null; renderBeats();
          toast(PT('beatsLinked'));
          return;
        }
        editBeat(beat.id);
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  });
}
function applyBeatTransform() {
  const w = $('#beatWorld');
  if (w) w.style.transform = 'translate(' + beatPan.x + 'px,' + beatPan.y + 'px) scale(' + beatZoom + ')';
}
function drawBeatLinks() {
  const svg = $('#beatSvg'); if (!svg) return;
  const visibleIds = new Set([...document.querySelectorAll('.beatCard')].map(c => c.dataset.beat));
  let lines = '<defs><marker id="beatArrow" markerWidth="9" markerHeight="9" refX="8" refY="3" orient="auto">'
    + '<path d="M0,0 L8,3 L0,6 z" fill="#f07818"></path></marker></defs>';
  (state.beats || []).forEach(b => {
    if (!visibleIds.has(b.id)) return;
    (b.links || []).forEach(tid => {
      const t = beatById(tid);
      if (!t || !visibleIds.has(tid)) return;
      lines += '<line x1="' + ((Number(b.x) || 0) + 220) + '" y1="' + ((Number(b.y) || 0) + 45)
        + '" x2="' + (Number(t.x) || 0) + '" y2="' + ((Number(t.y) || 0) + 45)
        + '" stroke="#f07818" stroke-width="2.5" marker-end="url(#beatArrow)"></line>';
    });
  });
  svg.innerHTML = lines;
}
function addBeat() {
  ensureP3(state); pushUndo(true);
  const board = $('#beatBoard');
  const cx = board ? (board.clientWidth / 2 - beatPan.x) / beatZoom : 120;
  const cy = board ? (board.clientHeight / 2 - beatPan.y) / beatZoom : 120;
  const off = (state.beats.length % 5) * 28;
  const beat = { id: L.uid(), title: PT('newBeat'), synopsis: '', color: '#f07818',
    act: beatActFilter === 'all' ? 'Act I' : beatActFilter,
    x: Math.round(cx - 110 + off), y: Math.round(cy - 50 + off), links: [] };
  state.beats.push(beat); markDirty(); renderBeats(); editBeat(beat.id);
}
function editBeat(id) {
  const b = beatById(id); if (!b) return;
  openDocModal('<h2>' + esc(PT('editBeat')) + '</h2>'
    + '<label for="beatTitle">' + esc(PT('beatTitleLabel')) + '</label><input id="beatTitle" value="' + esc(b.title || '') + '">'
    + '<label for="beatSyn">' + esc(PT('beatSynopsisLabel')) + '</label><textarea id="beatSyn" rows="4" style="width:100%;background:var(--panel2);'
    + 'border:1px solid var(--line);border-radius:7px;padding:8px">' + esc(b.synopsis || '') + '</textarea>'
    + '<label for="beatAct">' + esc(PT('actLabel')) + '</label><input id="beatAct" value="' + esc(b.act || 'Act I') + '" placeholder="' + esc(PT('beatActPlaceholder')) + '">'
    + '<label for="beatColor">' + esc(PT('colorLabel')) + '</label><input type="color" id="beatColor" value="' + esc(/^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#f07818') + '">'
    + ((b.links || []).length ? '<label>' + esc(PT('linksTo')) + '</label><div>' + b.links.map(tid => {
        const t = beatById(tid);
        return '<span class="chip">' + esc(t ? t.title : tid)
          + ' <a href="#" data-unlink="' + esc(tid) + '" title="' + esc(PT('removeLink')) + '" aria-label="' + esc(PT('removeLink')) + '">x</a></span>'; }).join('') + '</div>' : '')
    + '<div class="docBtns"><button id="beatSave" class="primary">' + esc(PT('saveBeat')) + '</button>'
    + '<button id="beatConvert">' + esc(PT('convertScene')) + '</button>'
    + '<button id="beatDelete">' + esc(PT('deleteBeat')) + '</button>'
    + '<button id="beatCancel">' + esc(PT('cancelWord')) + '</button></div>');
  const saveFields = () => {
    b.title = $('#beatTitle').value.trim() || PT('untitledBeat');
    b.synopsis = $('#beatSyn').value;
    b.act = $('#beatAct').value.trim() || 'Act I';
    b.color = $('#beatColor').value;
  };
  $('#beatCancel').addEventListener('click', closeDocModal);
  $('#beatSave').addEventListener('click', () => {
    pushUndo(true); saveFields(); markDirty(); closeDocModal(); renderBeats(); toast(PT('beatSaved'));
  });
  $('#beatDelete').addEventListener('click', () => {
    pushUndo(true);
    state.beats = state.beats.filter(x => x.id !== b.id);
    state.beats.forEach(x => { if (x.links) x.links = x.links.filter(t => t !== b.id); });
    markDirty(); closeDocModal(); renderBeats(); toast(PT('beatDeleted'));
  });
  $('#beatConvert').addEventListener('click', () => {
    pushUndo(true); saveFields();
    const heading = L.block('sceneHeading', 'INT. NEW LOCATION - DAY');
    const action = L.block('action', b.synopsis || b.title || '');
    state.blocks.push(heading, action);
    Object.assign(sceneMetaEntry(heading.id), { synopsis: b.synopsis || b.title || '',
      color: b.color || '#f07818', status: 'Draft', threads: [], omitted: false });
    selSceneId = heading.id;
    markDirty(); closeDocModal(); renderBeats(); renderNavigator();
    toast(PT('beatSceneCreated', { scene: sceneLabelOf(heading.id), title: b.title }));
  });
  document.querySelectorAll('[data-unlink]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault(); pushUndo(true);
    saveFields(); // unlink reopens the modal: typed edits must survive
    b.links = (b.links || []).filter(t => t !== a.dataset.unlink);
    markDirty(); editBeat(b.id); renderBeats();
  }));
}

/* ================= P3: schedule / stripboard / DOOD ================= */
function stripClass(heading) {
  const h = String(heading || '').toUpperCase();
  const ext = /^\s*(EXT|INT\.\/EXT|EXT\.\/INT)/.test(h);
  const night = /-\s*(NIGHT|DUSK|EVENING)\b/.test(h);
  return (ext ? 'ext' : 'int') + (night ? 'Night' : 'Day');
}
function scheduleColumns() {
  ensureP3(state);
  const sc = scenes(); const byId = Object.create(null); sc.forEach(x => { byId[x.id] = x; });
  if (typeof L.stripboardData === 'function') {
    try {
      const r = L.stripboardData(state);
      if (r && Array.isArray(r.days)) {
        const toScenes = arr => (arr || []).map(x => {
          const id = (x && typeof x === 'object') ? (x.sceneId || x.id) : x;
          return byId[id];
        }).filter(Boolean);
        const cols = r.days.map(d => ({ id: d.id, label: d.label || 'Day', date: d.date || '',
          scenes: toScenes(d.strips || d.scenes || d.sceneIds) }));
        const known = new Set(state.schedule.days.map(d => d.id));
        if (cols.every(c => known.has(c.id))) {
          const assigned = new Set(cols.flatMap(c => c.scenes.map(x => x.id)));
          const un = r.unassigned ? toScenes(r.unassigned) : sc.filter(x => !assigned.has(x.id));
          return { days: cols, unassigned: un };
        }
      }
    } catch (e) { /* manual fallback */ }
  }
  const assigned = new Set();
  const days = state.schedule.days.map(d => {
    const list = (d.sceneIds || []).map(id => byId[id]).filter(Boolean);
    list.forEach(x => assigned.add(x.id));
    return { id: d.id, label: d.label || PT('dayLabelWord'), date: d.date || '', scenes: list };
  });
  return { days, unassigned: sc.filter(x => !assigned.has(x.id)) };
}
function moveStripUI(sceneId, dayId, index) {
  ensureP3(state); pushUndo(true);
  let done = false;
  if (typeof L.moveStrip === 'function') {
    try {
      const r = L.moveStrip(state.schedule, sceneId, dayId, index);
      if (r && Array.isArray(r.days)) state.schedule = r;
      const inTarget = dayId
        ? (state.schedule.days.find(d => d.id === dayId) || {}).sceneIds
        : null;
      done = dayId ? !!(inTarget && inTarget.includes(sceneId))
        : !state.schedule.days.some(d => (d.sceneIds || []).includes(sceneId));
    } catch (e) { done = false; }
  }
  if (!done) {
    state.schedule.days.forEach(d => { d.sceneIds = (d.sceneIds || []).filter(id => id !== sceneId); });
    if (dayId) {
      const day = state.schedule.days.find(d => d.id === dayId);
      if (day) day.sceneIds.splice(Math.max(0, Math.min(index, day.sceneIds.length)), 0, sceneId);
    }
  }
  markDirty(); renderSchedule();
}
function renderSchedule() {
  const el = $('#schedule'); if (!el) return;
  ensureP3(state);
  const { days, unassigned } = scheduleColumns();
  const shotTotals = L.shotTotals(state);
  const stripHTML = x => '<div class="strip ' + stripClass(x.heading) + '" draggable="true" tabindex="0" role="button" aria-label="'
    + esc(sceneLabelOf(x.id)) + '. ' + esc(x.heading) + '" data-strip="'
    + esc(x.id) + '"><b>' + esc(sceneLabelOf(x.id)) + '. ' + esc(x.heading) + '</b><small>'
    + L.formatEighths(x.eighths) + ' · ' + esc(x.characters.join(', ') || PT('noCharacters'))
    + ((shotTotals.byScene[x.id] && shotTotals.byScene[x.id].totalMin)
        ? ' · ' + esc(PT('shotSceneMinutes', { minutes: shotTotals.byScene[x.id].totalMin })) : '')
    + '</small></div>';
  const colHTML = (id, title, list, controls) => {
    const total = list.reduce((a, x) => a + x.eighths, 0);
    const dayShots = id ? (shotTotals.byDay[id] || {}) : shotTotals.unassigned;
    return '<div class="stripCol" data-day="' + esc(id || '') + '">' + controls
      + '<div class="dayMeta">' + esc(PT('scenesPagesMeta', { count: list.length, pages: L.formatEighths(total) }))
      + (dayShots.totalMin ? ' · ' + esc(PT('shotDayMinutes', { minutes: dayShots.totalMin })) : '')
      + '</div>'
      + (list.map(stripHTML).join('') || emptyHTML('emptyScheduleDay'))
      + '</div>';
  };
  el.innerHTML = '<h2 style="margin:0 0 6px">' + esc(PT('scheduleTitle')) + '</h2>'
    + '<p style="color:var(--muted);margin:0 0 14px">' + esc(PT('scheduleNote')) + '</p>'
    + '<div class="inspBtnRow" style="margin-bottom:14px"><button id="schedAddDay" class="primary">' + esc(PT('addShootingDay')) + '</button>'
    + foldHTML(PT('foldExports'),
        '<button id="schedCsv">' + esc(PT('exportScheduleCsvLabel')) + '</button><button id="schedPrint">' + esc(PT('printScheduleLabel')) + '</button>'
        + '<button id="schedPdf">' + esc(PT('exportSchedulePdf')) + '</button>', 'foldInline')
    + '</div>'
    + (scenes().length ? '' : emptyHTML('emptyScheduleScenes'))
    + '<div class="stripCols">'
    + colHTML(null, PT('unassignedLabel'), unassigned, '<h4>' + esc(PT('unassignedLabel')) + '</h4>')
    + days.map(d => colHTML(d.id, d.label, d.scenes,
        '<input data-day-label="' + esc(d.id) + '" value="' + esc(d.label) + '" aria-label="' + esc(PT('dayLabelAria')) + '">'
        + '<input type="date" data-day-date="' + esc(d.id) + '" value="' + esc(d.date || '') + '" aria-label="' + esc(PT('shootDateAria')) + '">'
        + '<button class="del" data-day-del="' + esc(d.id) + '">' + esc(PT('removeDay')) + '</button>')).join('')
    + '</div>'
    + '<h3 style="margin-top:20px">' + esc(PT('doodTitle')) + '</h3>' + doodHTML(days);
  $('#schedAddDay').addEventListener('click', () => {
    pushUndo(true);
    state.schedule.days.push({ id: L.uid(),
      label: PT('dayLabelWord') + ' ' + (state.schedule.days.length + 1), date: '', sceneIds: [] });
    markDirty(); renderSchedule();
  });
  $('#schedCsv').addEventListener('click', exportScheduleCsv);
  $('#schedPrint').addEventListener('click', printSchedule);
  $('#schedPdf').addEventListener('click', () =>
    exportHtmlPdf(scheduleDocHTML(), L.sanitizeFilename(state.title, 'screenplay') + '-schedule.pdf'));
  document.querySelectorAll('[data-day-label]').forEach(inp => inp.addEventListener('change', () => {
    const d = state.schedule.days.find(x => x.id === inp.dataset.dayLabel);
    if (d && d.label !== inp.value) { pushUndo(true); d.label = inp.value; markDirty(); }
  }));
  document.querySelectorAll('[data-day-date]').forEach(inp => inp.addEventListener('change', () => {
    const d = state.schedule.days.find(x => x.id === inp.dataset.dayDate);
    if (d && d.date !== inp.value) { pushUndo(true); d.date = inp.value; markDirty(); }
  }));
  document.querySelectorAll('[data-day-del]').forEach(b => b.addEventListener('click', () => {
    const d = state.schedule.days.find(x => x.id === b.dataset.dayDel); if (!d) return;
    if (!confirm(PT('removeDayConfirm', { label: d.label }))) return;
    pushUndo(true);
    state.schedule.days = state.schedule.days.filter(x => x.id !== d.id);
    markDirty(); renderSchedule();
  }));
  let dragScene = null;
  el.querySelectorAll('[data-strip]').forEach(strip => {
    strip.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault();
        selSceneId = strip.dataset.strip; switchView('editor');
        renderNavigator(); renderInspector(); focusEditorBlock(); return; }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const cols = [null, ...days.map(d => d.id)];
        const col = strip.closest('.stripCol');
        const cur = cols.indexOf(col && col.dataset.day ? col.dataset.day : null);
        const next = cols[cur + (e.key === 'ArrowRight' ? 1 : -1)];
        if (next !== undefined) {
          moveStripUI(strip.dataset.strip, next, 9999);
          const again = document.querySelector('[data-strip="' +
            selAttr(strip.dataset.strip) + '"]');
          if (again) again.focus();
        }
      }
    });
    strip.addEventListener('dragstart', () => { dragScene = strip.dataset.strip; });
    strip.addEventListener('dragend', () => { dragScene = null;
      el.querySelectorAll('.stripCol').forEach(c => c.classList.remove('dragOver')); });
  });
  el.querySelectorAll('.stripCol').forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('dragOver'); });
    col.addEventListener('dragleave', () => col.classList.remove('dragOver'));
    col.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('dragOver');
      if (!dragScene) return;
      const strips = [...col.querySelectorAll('[data-strip]')].filter(x => x.dataset.strip !== dragScene);
      let index = strips.length;
      for (let i = 0; i < strips.length; i++) {
        const r = strips[i].getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) { index = i; break; }
      }
      moveStripUI(dragScene, col.dataset.day || null, index);
      dragScene = null;
    });
  });
}
function doodHTML(days) {
  let characters = [], dayLabels = days.map(d => d.label), matrix = null;
  if (typeof L.doodData === 'function') {
    try {
      const r = L.doodData(state);
      if (r && Array.isArray(r.cast) && Array.isArray(r.grid)) {
        characters = r.cast;
        if (Array.isArray(r.days)) dayLabels = r.days.map(d =>
          (d && typeof d === 'object') ? (d.label || d.date || 'Day') : d);
        matrix = r.grid;
      } else if (r && Array.isArray(r.characters) && Array.isArray(r.matrix)) {
        characters = r.characters.map(c => (c && typeof c === 'object') ? (c.name || c.character) : c);
        if (Array.isArray(r.days)) dayLabels = r.days.map(d =>
          (d && typeof d === 'object') ? (d.label || d.date || 'Day') : d);
        matrix = r.matrix;
      } else if (r && Array.isArray(r.rows)) {
        characters = r.rows.map(x => x.character || x.name);
        matrix = r.rows.map(x => x.cells || x.days || []);
        if (Array.isArray(r.days)) dayLabels = r.days.map(d =>
          (d && typeof d === 'object') ? (d.label || 'Day') : d);
      }
    } catch (e) { matrix = null; }
  }
  if (!matrix) {
    characters = L.characterNames(state.blocks);
    matrix = characters.map(name => days.map(d =>
      d.scenes.some(x => x.characters.includes(name))));
  }
  if (!characters.length) return emptyHTML('emptyDoodChars');
  if (!days.length) return emptyHTML('emptyDoodDays');
  return '<div class="doodWrap"><table><tr><th>' + esc(PT('characterWord')) + '</th>'
    + dayLabels.map(l => '<th>' + esc(l) + '</th>').join('') + '<th>' + esc(PT('daysWord')) + '</th></tr>'
    + characters.map((name, ci) => '<tr><td>' + esc(name) + '</td>'
      + dayLabels.map((_, di) => {
          const v = matrix[ci] && matrix[ci][di];
          return '<td>' + (v ? '●' : '·') + '</td>'; }).join('')
      + '<td>' + dayLabels.filter((_, di) => matrix[ci] && matrix[ci][di]).length + '</td></tr>').join('')
    + '</table></div>';
}
function scheduleDocHTML() {
  if (typeof L.scheduleHTML === 'function') {
    try { const h = L.scheduleHTML(state); if (h) return h; } catch (e) { /* fallback */ }
  }
  const { days, unassigned } = scheduleColumns();
  const list = arr => arr.map(x => '<div>' + esc(sceneLabelOf(x.id)) + '. ' + esc(x.heading)
    + ' — ' + L.formatEighths(x.eighths) + '</div>').join('') || '<div>—</div>';
  return '<div class="stripboard"><h2>' + esc(state.title || 'Schedule') + '</h2>'
    + days.map(d => '<div class="stripDay"><h3>' + esc(d.label) + (d.date ? ' · ' + esc(d.date) : '')
        + '</h3>' + list(d.scenes) + '</div>').join('')
    + '<div class="stripDay"><h3>' + esc(PT('unassignedLabel')) + '</h3>' + list(unassigned) + '</div></div>';
}
function printSchedule() { printHTMLDoc(scheduleDocHTML()); }
function exportScheduleCsv() {
  const { days, unassigned } = scheduleColumns();
  const rows = [['Day', 'Date', 'Scene', 'Heading', 'Eighths', 'Characters']];
  days.forEach(d => d.scenes.forEach(x => rows.push(
    [d.label, d.date || '', sceneLabelOf(x.id), x.heading, L.formatEighths(x.eighths), x.characters.join(', ')])));
  unassigned.forEach(x => rows.push(
    ['Unassigned', '', sceneLabelOf(x.id), x.heading, L.formatEighths(x.eighths), x.characters.join(', ')]));
  saveText('schedule.csv', L.csv(rows));
}

/* ================= P3: storyboard + shot images ================= */
async function attachShotImage(shotId) {
  const sh = state.shots.find(x => x.id === shotId); if (!sh) return;
  if (!window.api || !window.api.pickImage) { toast(PT('attachDesktopOnly'), true); return; }
  try {
    const r = await window.api.pickImage();
    if (r && r.error) { toast(r.error, true); return; }
    if (!r || !r.dataUrl) return;
    const bytes = r.size || Math.round(r.dataUrl.length * 0.75);
    if (bytes > 3 * 1024 * 1024) {
      toast(PT('imageTooBig', { mb: (bytes / 1048576).toFixed(1) }), true);
      return;
    }
    if (bytes > 1.5 * 1024 * 1024
        && !confirm(PT('imageAttachConfirm', { mb: (bytes / 1048576).toFixed(1) })))
      return;
    pushUndo(true); sh.image = r.dataUrl;
    boardSyncLinked(); // linked board card + Write strip show the frame
    markDirty(); renderProduction(); renderWriteStrip(true);
    if (currentView === 'storyboard') renderStoryboard();
    toast(PT('imageAttached', { shot: shotNumber(sh) }));
  } catch (e) { toast(PT('imageAttachFailed', { msg: e.message }), true); }
}
/* ================= v1.7.0 storyboard whiteboard =================
   Frame cards (C1, C2, ...) on a pan/zoom board, directed labelled arrows
   dragged handle-to-card. Board ops integrate with the global undo stack
   (pushUndo snapshots whole state). Model: logic.js board* (core mirror). */
let boardPan = { x: 30, y: 30 }, boardZoom = 1;
let boardSel = new Set(), boardSelArrow = null;
let boardMode = 'frames'; // 'frames' | 'script' (build script from blocks)
let boardSnap = false;
try { boardSnap = localStorage.getItem('scenarist-board-snap') === '1'; } catch (e) {}
function ensureBoards(st) {
  if (!st.boards || !Array.isArray(st.boards.boards) || !st.boards.boards.length)
    st.boards = L.normalizeBoards(st.boards);
  return st.boards;
}
function curBoard() { return L.boardActive(ensureBoards(state)); }
function boardDims() { return L.boardCardDims(curBoard().cardSize); }
function boardCardById(id) { return curBoard().cards.find(c => c.id === id) || null; }
function boardSceneLabel(sceneId) {
  const s = scenes().find(x => x.id === sceneId);
  return s ? sceneLabelOf(s.id) + '. ' + s.heading : '';
}
function boardFreePos(board) {
  // first grid slot not overlapping an existing card
  for (let i = 0; i < 500; i++) {
    const d = boardDims();
    const x = 40 + (i % 4) * (d.w + 64);
    const y = 40 + Math.floor(i / 4) * (d.h + 56);
    if (!board.cards.some(c => Math.abs(c.x - x) < d.w &&
        Math.abs(c.y - y) < d.h)) return { x, y };
  }
  return { x: 40 + board.cards.length * 24, y: 40 + board.cards.length * 24 };
}
function boardSyncLinked() {
  // shot list -> cards (card edits already write through to shots)
  for (const b of ensureBoards(state).boards)
    for (const c of b.cards) if (c.shotId) {
      const sh = state.shots.find(x => x.id === c.shotId);
      if (sh) L.boardSyncShotToCard(sh, c);
    }
}
function sendShotToBoard(shotId) {
  const sh = state.shots.find(x => x.id === shotId); if (!sh) return;
  pushUndo(true);
  const board = curBoard();
  const pos = boardFreePos(board);
  const card = L.boardCardFromShot(board, sh, pos.x, pos.y);
  boardSel = new Set([card.id]); boardSelArrow = null;
  markDirty(); switchView('storyboard');
  toast(PT('boardCardAdded', { code: card.code }));
}
function boardAddFromShots() {
  if (!state.shots.length) { toast(PT('boardNoShots'), true); return; }
  pushUndo(true);
  const board = curBoard();
  const ordered = [];
  for (const sh of state.shots) {
    const pos = boardFreePos(board);
    ordered.push(L.boardCardFromShot(board, sh, pos.x, pos.y).id);
  }
  const added = L.boardLayoutChain(board, ordered, 4);
  markDirty(); renderStoryboard(); boardFit();
  toast(PT('boardFromShotsDone', { cards: ordered.length, arrows: added }));
}
function boardNewCardAt(x, y) {
  pushUndo(true);
  const board = curBoard();
  const card = L.boardAddCard(board, { x: Math.round(x), y: Math.round(y),
    sceneId: selSceneId || (scenes()[0] && scenes()[0].id) || '' });
  boardSel = new Set([card.id]); boardSelArrow = null;
  markDirty(); renderStoryboard();
  const el = document.querySelector('[data-board-desc-text="' + selAttr(card.id) + '"]');
  if (el) el.click();
  return card;
}
/* ================= v2.1.0 Write-tab storyboard strip =================
   Fredy, from the hybrid mockup: frames at the BOTTOM OF WRITE, not
   only in Produce. Live view over board cards + uncarded shots
   (logic.writeStripFrames); signature-guarded so editor re-renders
   and typing never rebuild it (no image flicker). */
let writeStripCollapsed = false, writeStripScope = 'all';
let writeStripHeight = 144, writeStripSelected = null, writeStripSig = '';
try {
  writeStripCollapsed = localStorage.getItem('scenarist-writestrip-collapsed') === '1';
  writeStripScope = localStorage.getItem('scenarist-writestrip-scope') === 'scene'
    ? 'scene' : 'all';
  const h = parseInt(localStorage.getItem('scenarist-writestrip-height') || '', 10);
  if (h >= 120 && h <= 380) writeStripHeight = h; // v2.4.0: compact default, frames scale up
} catch (e) {}
function toggleWriteStrip(force) {
  writeStripCollapsed = typeof force === 'boolean' ? force : !writeStripCollapsed;
  try { localStorage.setItem('scenarist-writestrip-collapsed',
    writeStripCollapsed ? '1' : '0'); } catch (e) {}
  if (currentView !== 'editor') switchView('editor');
  renderWriteStrip(true);
}
function writeStripAddFrame() {
  pushUndo(true);
  const board = curBoard();
  const pos = boardFreePos(board);
  const card = L.boardAddCard(board, { x: pos.x, y: pos.y,
    sceneId: selSceneId || (scenes()[0] && scenes()[0].id) || '' });
  boardSel = new Set([card.id]); boardSelArrow = null;
  writeStripSelected = card.id;
  if (writeStripCollapsed) toggleWriteStrip(false);
  markDirty(); renderWriteStrip(true);
  const row = document.querySelector('#writeStrip .wsRow');
  if (row) row.scrollLeft = row.scrollWidth;
  toast(PT('boardCardAdded', { code: card.code }));
  return card;
}
function writeStripOpenBoard(frame) {
  if (!frame) return;
  if (!frame.cardId && frame.shotId) { sendShotToBoard(frame.shotId); return; }
  if (!frame.cardId) return;
  boardSel = new Set([frame.cardId]); boardSelArrow = null;
  switchView('storyboard');
  requestAnimationFrame(() => {
    const card = boardCardById(frame.cardId), canvas = $('#boardCanvas');
    if (!card || !canvas) return;
    const d = boardDims(), r = canvas.getBoundingClientRect();
    boardPan.x = r.width / 2 - (card.x + d.w / 2) * boardZoom;
    boardPan.y = r.height / 2 - (card.y + d.h / 2) * boardZoom;
    applyBoardTransform();
    const el = document.querySelector('[data-board-card="' +
      selAttr(frame.cardId) + '"]');
    if (el) { el.classList.add('flash'); el.focus({ preventScroll: true });
      setTimeout(() => el.classList.remove('flash'), 1400); }
  });
}
let wsLastClick = { id: '', at: 0 };
function boardDismissCards(board, ids) {
  const gone = new Set(ids);
  const dismissed = new Set(board.dismissedSceneCards || []);
  (board.cards || []).forEach(c => {
    if (gone.has(c.id) && c.autoScene && c.sceneId) dismissed.add(c.sceneId);
  });
  board.dismissedSceneCards = [...dismissed];
}
function syncSceneCardsNow() {
  const r = L.syncSceneCards(state);
  // Deleted auto scene cards stay deleted (sync recreates per scene).
  let pruned = false;
  ((state.boards && state.boards.boards) || []).forEach(board => {
    const dismissed = new Set(board.dismissedSceneCards || []);
    if (!dismissed.size) return;
    const gone = new Set((board.cards || [])
      .filter(c => c.autoScene && dismissed.has(c.sceneId)).map(c => c.id));
    if (!gone.size) return;
    board.cards = board.cards.filter(c => !gone.has(c.id));
    board.arrows = (board.arrows || []).filter(a =>
      !gone.has(a.from) && !gone.has(a.to));
    pruned = true;
  });
  if (r.changed || pruned) persist();
  return r;
}
function renderWriteStrip(force) {
  const el = $('#writeStrip'); if (!el || !state) return;
  ensureBoards(state);
  const scene = currentScene();
  const sceneId = scene ? scene.id : (selSceneId || '');
  const frames = L.writeStripFrames(state, sceneId, writeStripScope);
  if (!frames.some(f => f.id === writeStripSelected))
    writeStripSelected = (frames.find(f => f.inCurrentScene) || frames[0] || {}).id || null;
  const sig = JSON.stringify([writeStripCollapsed, writeStripScope,
    writeStripHeight, writeStripSelected, sceneId, polishLang(),
    frames.map(f => [f.id, f.code, f.description, f.size, f.movement,
      f.lens, f.durationMin, f.inCurrentScene, f.orphan,
      f.image ? f.image.length + ':' + f.image.slice(-24) : ''])]);
  if (!force && sig === writeStripSig) return;
  writeStripSig = sig;
  el.classList.toggle('collapsed', writeStripCollapsed);
  el.setAttribute('aria-label', PT('storyboardLabel'));
  const htmlHead = '<div class="wsHead">'
    + '<span class="wsTitle">' + icon('storyboard', 15)
    + '<span class="btnLabel">' + esc(PT('storyboardLabel')) + '</span>'
    + (scene ? '<span class="wsScene" title="' + esc(scene.heading || '') + '">'
        + esc(sceneLabelOf(scene.id)) + '. ' + esc(scene.heading || '') + '</span>' : '')
    + '<span class="wsCount">' + esc(PT('writeStripFrames',
        { count: frames.length })) + '</span></span>'
    + '<span class="wsSpacer"></span>'
    + (writeStripCollapsed ? '' :
      '<span class="wsSeg" role="group" aria-label="' + esc(PT('storyboardLabel')) + '">'
      + ['scene', 'all'].map(s => '<button type="button" data-ws-scope="' + s + '"'
          + (writeStripScope === s ? ' class="sel" aria-pressed="true"'
            : ' aria-pressed="false"') + '>'
          + esc(PT(s === 'scene' ? 'writeStripScene' : 'writeStripAll'))
          + '</button>').join('') + '</span>'
      + '<button type="button" class="wsAdd" id="wsAdd">' + icon('plus', 14)
      + '<span class="btnLabel">' + esc(PT('writeStripAdd')) + '</span></button>')
    + '<button type="button" class="wsChevron" id="wsToggle" aria-expanded="'
    + String(!writeStripCollapsed) + '" title="'
    + esc(PT(writeStripCollapsed ? 'writeStripExpand' : 'writeStripCollapse'))
    + ' (Ctrl+Shift+J)" aria-label="'
    + esc(PT(writeStripCollapsed ? 'writeStripExpand' : 'writeStripCollapse'))
    + '">' + icon('chevronDown', 15) + '</button></div>';
  if (writeStripCollapsed) { el.innerHTML = htmlHead; wireWriteStrip(frames); return; }
  const htmlBody = frames.length
    ? '<div class="wsRow" role="listbox" aria-label="' + esc(PT('storyboardLabel')) + '">'
      + frames.map(f => {
          const meta = (f.orphan ? PT('boardOrphan') + ' · ' : '')
            + [f.size, f.lens,
              f.durationMin > 0 ? PT('writeStripMin',
                { minutes: f.durationMin }) : '']
              .filter(Boolean).join(' · ');
          return '<button type="button" role="option" class="wsFrame'
            + (f.id === writeStripSelected ? ' sel' : '')
            + (f.inCurrentScene ? ' current' : '')
            + '" data-ws-frame="' + esc(f.id) + '" aria-selected="'
            + String(f.id === writeStripSelected) + '" title="'
            + esc((f.code + ' ' + f.description).trim()) + ' — '
            + esc(PT('writeStripOpenBoard')) + '" aria-label="'
            + esc((f.code + ' ' + f.description + ' ' + meta).trim()) + '">'
            + (f.image
              ? '<img class="wsImg" src="' + esc(qaSafeImageSrc(f.image))
                + '" alt="" draggable="false">'
              : '<span class="wsGen" aria-hidden="true"><span>' + esc(f.code)
                + '</span><b>' + esc(f.size || '') + '</b></span>')
            + '<span class="wsOpen" aria-hidden="true">' +
              esc(PT('writeStripOpenShort')) + '</span>'
            + '<span class="wsMeta"><b>' + esc(f.code) + '</b><small>'
            + esc(meta) + '</small></span>'
            + ((scene && f.description && f.description.trim().toUpperCase() === (scene.heading||'').trim().toUpperCase()) ? '' : '<small class="wsDesc">' + esc(f.description) + '</small>') + '</button>';
        }).join('')
      + '<button type="button" class="wsFrame wsAddFrame" id="wsAddFrame" title="'
      + esc(PT('writeStripAdd')) + '" aria-label="' + esc(PT('writeStripAdd'))
      + '">' + icon('plus', 18) + '<small>' + esc(PT('writeStripAdd'))
      + '</small></button></div>'
    : '<div class="wsEmpty"><span>' + esc(PT(writeStripScope === 'scene'
        ? 'writeStripEmpty' : 'writeStripEmptyAll')) + '</span>'
      + '<button type="button" id="wsAddFrame">' + icon('plus', 14)
      + '<span class="btnLabel">' + esc(PT('writeStripAdd'))
      + '</span></button></div>';
  el.innerHTML = '<div class="wsResize" id="wsResize" aria-hidden="true"></div>'
    + htmlHead + htmlBody;
  el.style.setProperty('--ws-height', writeStripHeight + 'px');
  wireWriteStrip(frames);
}
function wireWriteStrip(frames) {
  const toggle = $('#wsToggle');
  if (toggle) toggle.addEventListener('click', () => toggleWriteStrip());
  document.querySelectorAll('[data-ws-scope]').forEach(b =>
    b.addEventListener('click', () => {
      writeStripScope = b.dataset.wsScope === 'scene' ? 'scene' : 'all';
      try { localStorage.setItem('scenarist-writestrip-scope',
        writeStripScope); } catch (e) {}
      renderWriteStrip(true);
    }));
  const add = $('#wsAdd'), addFrame = $('#wsAddFrame');
  if (add) add.addEventListener('click', writeStripAddFrame);
  if (addFrame) addFrame.addEventListener('click', writeStripAddFrame);
  document.querySelectorAll('[data-ws-frame]').forEach(btn => {
    const frame = frames.find(f => f.id === btn.dataset.wsFrame);
    if (!frame) return;
    btn.addEventListener('click', () => {
      /* Reliable double-click: the old handler re-rendered the strip
         and focused the editor on first click, replacing this button
         so the browser dblclick often never fired. Detect the second
         click ourselves; single click only selects in place. */
      const now = Date.now();
      if (wsLastClick.id === frame.id && now - wsLastClick.at < 500) {
        wsLastClick = { id: '', at: 0 };
        writeStripOpenBoard(frame); return;
      }
      wsLastClick = { id: frame.id, at: now };
      writeStripSelected = frame.id;
      if (frame.cardId) { boardSel = new Set([frame.cardId]); boardSelArrow = null; }
      document.querySelectorAll('[data-ws-frame]').forEach(b => {
        const on = b.dataset.wsFrame === frame.id;
        b.classList.toggle('sel', on);
        b.setAttribute('aria-selected', String(on));
      });
      if (frame.sceneId && scenes().some(s2 => s2.id === frame.sceneId)) {
        selSceneId = frame.sceneId;
        renderNavigator(); renderInspector();
        const ta = document.querySelector('textarea.blk[data-id="' +
          selAttr(frame.sceneId) + '"]');
        if (ta) ta.scrollIntoView({ block: 'center' });
      }
    });
    btn.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); writeStripOpenBoard(frame); }
    });
    btn.addEventListener('dblclick', () => writeStripOpenBoard(frame));
  });
  const rz = $('#wsResize');
  if (rz) rz.addEventListener('pointerdown', e => {
    e.preventDefault();
    const startY = e.clientY, startH = writeStripHeight;
    const move = ev => {
      writeStripHeight = Math.max(120, Math.min(380,
        startH + (startY - ev.clientY)));
      const el = $('#writeStrip');
      if (el) el.style.setProperty('--ws-height', writeStripHeight + 'px');
      positionToast();
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      try { localStorage.setItem('scenarist-writestrip-height',
        String(writeStripHeight)); } catch (err) {}
      writeStripSig = ''; renderWriteStrip(true);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
}
async function boardDownscaleImage(file) {
  // -> data URL (png/jpeg/webp in; jpeg out unless png with alpha kept small)
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type || ''))
    throw new Error(PT('boardImageType'));
  try {
    const img = await createImageBitmap(file);
    const maxW = 960, scale = Math.min(1, maxW / (img.width || maxW));
    const w = Math.max(1, Math.round((img.width || maxW) * scale));
    const h = Math.max(1, Math.round((img.height || 540) * scale));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    let out = cv.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
    if (out.length > L.BOARD_IMAGE_MAX_CHARS)
      out = cv.toDataURL('image/jpeg', 0.7);
    if (!L.isBoardImage(out)) throw new Error(PT('boardImageTooBig'));
    return out;
  } catch (e) { if (e && e.message === PT('boardImageTooBig')) throw e;
    throw new Error(PT('boardImageType')); }
}
async function boardAttachImage(cardId, file) {
  const card = boardCardById(cardId); if (!card || !file) return;
  try {
    const dataUrl = await boardDownscaleImage(file);
    pushUndo(true); card.image = dataUrl;
    if (card.shotId) {
      const sh = state.shots.find(x => x.id === card.shotId);
      if (sh) L.boardSyncCardToShot(card, sh);
    }
    markDirty(); renderStoryboard(); renderWriteStrip(true);
    toast(PT('boardImageAdded', { code: card.code }));
  } catch (e) { toast(PT('imageAttachFailed', { msg: e.message }), true); }
}
function boardPickImage(cardId) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp';
  input.addEventListener('change', () => {
    if (input.files && input.files[0]) boardAttachImage(cardId, input.files[0]);
  });
  input.click();
}
async function boardPngBytes() {
  const board = curBoard();
  const svg = L.boardSVG(board, { title: state.title + ' — ' + board.name,
    dark: document.body.dataset.theme === 'dark' });
  // createImageBitmap rejects SVG blobs in Chromium: load via <img>.
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((res, rej) => {
      const i = document.createElement('img');
      i.onload = () => res(i); i.onerror = rej;
      i.setAttribute('src', url);
    });
    const scale = Math.min(2, 4096 / Math.max(img.naturalWidth || 800, 1),
      4096 / Math.max(img.naturalHeight || 600, 1),
      Math.sqrt(16777216 / Math.max(1,
        (img.naturalWidth || 800) * (img.naturalHeight || 600))));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    cv.height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
async function boardExportPng() {
  try {
    const bytes = await boardPngBytes();
    if (!bytes) { toast(PT('boardPngFailed'), true); return; }
    const name = L.sanitizeFilename(state.title, 'screenplay') + '-storyboard-' +
      L.sanitizeFilename(curBoard().name, 'board') + '.png';
    if (window.api && window.api.saveBinary) {
      const p = await window.api.saveBinary({ defaultName: name,
        base64: base64FromBytes(bytes),
        filters: [{ name: 'PNG image', extensions: ['png'] },
          { name: 'All Files', extensions: ['*'] }] });
      if (p) toast(PT('savedTo', { path: p }));
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  } catch (e) { toast(PT('boardPngFailed') + ' ' + e.message, true); }
}
function boardDocHTML() {
  return L.boardPrintHTML(curBoard(),
    (state.title || 'Scenarist') + ' — ' + curBoard().name);
}
function printStoryboard() { printHTMLDoc(boardDocHTML()); }
/* ================= v2.3.0 Export Storyboard =================
   One explicit flow (Fredy): format / scope / layout / include
   toggles, live frame+page summary, then save through the existing
   dialog IPC (pdf:export, dialog:save, dialog:saveBinary). Quick
   PNG / Print / PDF in the board menu stay as they were. */
function sbExportPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem('scenarist-sb-export') || '{}');
    return L.normalizeStoryboardExportOptions(raw);
  } catch (e) { return L.normalizeStoryboardExportOptions({}); }
}
function sbSceneLabels() {
  const out = {};
  for (const s of scenes()) out[s.id] = sceneLabelOf(s.id);
  return out;
}
function sbExportDataFor(opts) {
  ensureBoards(state); boardSyncLinked();
  return L.storyboardExportData(state, { ...opts,
    boardId: curBoard().id, title: state.title || 'Storyboard',
    lang: polishLang(), sceneLabels: sbSceneLabels() });
}
async function svgToPngBytes(svg, maxDim, maxScale) {
  // createImageBitmap rejects SVG blobs in Chromium: load via <img>.
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((res, rej) => {
      const i = document.createElement('img');
      i.onload = () => res(i); i.onerror = rej;
      i.setAttribute('src', url);
    });
    const w = img.naturalWidth || 800, h = img.naturalHeight || 600;
    const scale = Math.min(maxScale || 1, (maxDim || 8192) / Math.max(w, h, 1));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * scale));
    cv.height = Math.max(1, Math.round(h * scale));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
async function saveBytesFile(name, bytes, mime, filterName, ext) {
  if (window.api && window.api.saveBinary) {
    const p = await window.api.saveBinary({ defaultName: name,
      base64: base64FromBytes(bytes),
      filters: [{ name: filterName, extensions: [ext] },
        { name: 'All Files', extensions: ['*'] }] });
    if (p) toast(PT('savedTo', { path: p }));
    return p;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return name;
}
async function runStoryboardExport(opts) {
  const data = sbExportDataFor(opts);
  if (!data.frameCount) { toast(PT('sbExportEmpty'), true); return false; }
  const name = L.storyboardExportFilename(data);
  try {
    if (opts.format === 'pdf') {
      const html = L.storyboardExportPdfHTML(data);
      if (!window.api || !window.api.exportPdf) {
        toast(PT('pdfDesktopPrint'), true); printHTMLDoc(html); return true;
      }
      const p = await window.api.exportPdf({ defaultName: name, html,
        pageSize: opts.pageSize, landscape: opts.orientation === 'landscape',
        marginIn: 24 / 72, printBackground: true,
        headerText: '', pageNumStyle: 'none' });
      if (p) { toast(PT('pdfSavedTo', { path: p }));
        $('#savedNote').textContent = PT('pdfSavedTo', { path: p }); }
      return !!p;
    }
    if (opts.format === 'png') {
      const bytes = await svgToPngBytes(
        L.storyboardContactSheetSVG(data), 8192, 1);
      if (!bytes) { toast(PT('boardPngFailed'), true); return false; }
      return !!(await saveBytesFile(name, bytes, 'image/png', 'PNG image', 'png'));
    }
    if (opts.format === 'html')
      return !!(await saveText(name, L.storyboardExportHTML(data)));
    if (opts.format === 'csv')
      return !!(await saveText(name, L.storyboardExportCSV(data)));
    return !!(await saveText(name, L.storyboardExportJSON(data,
      { exportedAt: new Date().toISOString(), appVersion: APP_VERSION })));
  } catch (e) {
    toast(PT('sbExportFailed', { msg: e.message }), true); return false;
  }
}
function openStoryboardExport() {
  ensureBoards(state); syncSceneCardsNow(); boardSyncLinked();
  const prefs = sbExportPrefs();
  const board = curBoard();
  const sc = scenes();
  const fmtBtn = (fmt, label) =>
    '<label class="sbFmt"><input type="radio" name="sbFormat" value="' +
    fmt + '"' + (prefs.format === fmt ? ' checked' : '') + '><span>' +
    esc(label) + '</span></label>';
  const check = (id, label, on) =>
    '<label class="sbCheck"><input type="checkbox" id="' + id + '"' +
    (on ? ' checked' : '') + '> ' + esc(label) + '</label>';
  const opt = (v, label, cur) => '<option value="' + v + '"' +
    (String(cur) === String(v) ? ' selected' : '') + '>' +
    esc(label) + '</option>';
  openDocModal('<h2>' + esc(PT('sbExportTitle')) + '</h2>'
    + '<p class="sbNote">' + esc(PT('sbExportNote')) + '</p>'
    + '<label>' + esc(PT('sbFormat')) + '</label>'
    + '<div class="sbFmtRow" role="radiogroup" aria-label="' +
      esc(PT('sbFormat')) + '">'
    + fmtBtn('pdf', PT('sbFmtPdf')) + fmtBtn('png', PT('sbFmtPng'))
    + fmtBtn('html', 'HTML') + fmtBtn('csv', 'CSV')
    + fmtBtn('json', 'JSON') + '</div>'
    + '<label for="sbScope">' + esc(PT('sbScope')) + '</label>'
    + '<select id="sbScope">'
    + opt('current', PT('sbScopeCurrent', { name: board.name }), prefs.scope)
    + opt('all', PT('sbScopeAll'), prefs.scope)
    + opt('scenes', PT('sbScopeScenes'), prefs.scope) + '</select>'
    + '<div id="sbScenePick" hidden><label>' + esc(PT('sbPickScenes')) +
      '</label><div class="sbSceneList">'
    + (sc.length ? sc.map(s =>
        '<label class="sbCheck"><input type="checkbox" data-sb-scene="' +
        esc(s.id) + '"> ' + esc(sceneLabelOf(s.id)) + '. ' +
        esc(s.heading) + '</label>').join('')
      : '<span class="sbNote">' + esc(PT('noScenesShort')) + '</span>')
    + '</div></div>'
    + '<div class="sbLayoutRow">'
    + '<span><label for="sbPageSize">' + esc(PT('pageSizeLabel')) +
      '</label><select id="sbPageSize">'
    + opt('A4', 'A4', prefs.pageSize)
    + opt('Letter', PT('usLetter'), prefs.pageSize) + '</select></span>'
    + '<span><label for="sbOrientation">' + esc(PT('sbOrientation')) +
      '</label><select id="sbOrientation">'
    + opt('landscape', PT('sbLandscape'), prefs.orientation)
    + opt('portrait', PT('sbPortrait'), prefs.orientation)
    + '</select></span>'
    + '<span><label for="sbPerRow">' + esc(PT('sbPerRow')) +
      '</label><select id="sbPerRow">'
    + opt(2, '2', prefs.perRow) + opt(3, '3', prefs.perRow)
    + opt(4, '4', prefs.perRow) + '</select></span></div>'
    + '<label>' + esc(PT('sbInclude')) + '</label>'
    + '<div class="sbCheckGrid">'
    + check('sbIncCode', PT('sbIncCode'), prefs.includeCode)
    + check('sbIncDesc', PT('sbIncDesc'), prefs.includeDescription)
    + check('sbIncSize', PT('sbIncSize'), prefs.includeSize)
    + check('sbIncLens', PT('sbIncLens'), prefs.includeLens)
    + check('sbIncScene', PT('sbIncScene'), prefs.includeScene)
    + check('sbIncArrow', PT('sbIncArrow'), prefs.includeArrowOrder)
    + '</div>'
    + '<p id="sbSummary" class="sbSummary" aria-live="polite"></p>'
    + '<div class="docBtns"><button id="sbExportGo" class="primary">' +
      icon('download', 14) + '<span class="btnLabel">' +
      esc(PT('exportBtn')) + '</span></button>'
    + '<button id="sbExportCancel">' + esc(PT('cancelWord')) +
      '</button></div>');
  const readOpts = () => L.normalizeStoryboardExportOptions({
    format: (document.querySelector('input[name="sbFormat"]:checked') || {}).value,
    scope: $('#sbScope').value,
    sceneIds: [...document.querySelectorAll('[data-sb-scene]:checked')]
      .map(el => el.dataset.sbScene),
    pageSize: $('#sbPageSize').value,
    orientation: $('#sbOrientation').value,
    perRow: Number($('#sbPerRow').value),
    includeCode: $('#sbIncCode').checked,
    includeDescription: $('#sbIncDesc').checked,
    includeSize: $('#sbIncSize').checked,
    includeLens: $('#sbIncLens').checked,
    includeScene: $('#sbIncScene').checked,
    includeArrowOrder: $('#sbIncArrow').checked,
  });
  const refresh = () => {
    const opts = readOpts();
    $('#sbScenePick').hidden = opts.scope !== 'scenes';
    const data = sbExportDataFor(opts);
    let detail = '';
    if (opts.format === 'pdf' || opts.format === 'html')
      detail = ' · ' + PT('sbPagesCount',
        { count: L.storyboardExportPages(data).pages.length });
    else if (opts.format === 'png') {
      const lay = L.storyboardContactSheetLayout(data);
      detail = ' · ' + lay.width + '×' + lay.height + ' px';
    }
    $('#sbSummary').textContent = data.frameCount
      ? PT('sbFramesCount', { count: data.frameCount }) + detail +
        ' · ' + L.storyboardExportFilename(data)
      : PT('sbExportEmpty');
    $('#sbExportGo').disabled = !data.frameCount;
  };
  document.querySelectorAll('#docCard input, #docCard select')
    .forEach(el => el.addEventListener('change', refresh));
  refresh();
  $('#sbExportCancel').addEventListener('click', closeDocModal);
  $('#sbExportGo').addEventListener('click', async () => {
    const opts = readOpts();
    if (opts.scope === 'scenes' && !opts.sceneIds.length) {
      toast(PT('sbPickSceneFirst'), true); return;
    }
    try { localStorage.setItem('scenarist-sb-export',
      JSON.stringify({ ...opts, sceneIds: [] })); } catch (e) {}
    const btn = $('#sbExportGo'); btn.disabled = true;
    const done = await runStoryboardExport(opts);
    if (done) closeDocModal();
    else if (document.contains(btn)) { btn.disabled = false; refresh(); }
  });
}

function boardFit() {
  const canvas = $('#boardCanvas'); if (!canvas) return;
  const b = L.boardBounds(curBoard(), 30);
  const cw = canvas.clientWidth || 900, ch = canvas.clientHeight || 600;
  boardZoom = Math.max(0.15, Math.min(1.5, Math.min(cw / b.w, ch / b.h)));
  boardPan.x = (cw - b.w * boardZoom) / 2 - b.x * boardZoom;
  boardPan.y = (ch - b.h * boardZoom) / 2 - b.y * boardZoom;
  applyBoardTransform();
}
function applyBoardTransform() {
  const w = $('#boardWorld');
  if (w) w.style.transform = 'translate(' + boardPan.x + 'px,' + boardPan.y +
    'px) scale(' + boardZoom + ')';
  const lbl = $('#boardZoomLbl');
  if (lbl) lbl.textContent = Math.round(boardZoom * 100) + '%';
  const canvas = $('#boardCanvas');
  if (canvas) canvas.style.backgroundPosition =
    boardPan.x + 'px ' + boardPan.y + 'px';
  if (canvas) canvas.style.backgroundSize =
    (26 * boardZoom) + 'px ' + (26 * boardZoom) + 'px';
  drawBoardMinimap();
}
function drawBoardMinimap() {
  const mm = $('#boardMinimap'); if (!mm) return;
  const board = curBoard();
  const b = L.boardBounds(board, 60);
  const sx = (mm.clientWidth || 104) / b.w, sy = (mm.clientHeight || 68) / b.h, s = Math.min(sx, sy);
  mm.innerHTML = board.cards.map(c =>
    '<i style="left:' + ((c.x - b.x) * s) + 'px;top:' + ((c.y - b.y) * s) +
    'px;width:' + Math.max(3, boardDims().w * s) + 'px;height:' +
    Math.max(3, boardDims().h * s) + 'px"></i>').join('');
}
let boardHoverArrow = null;
function deleteBoardArrow(id) {
  const board = curBoard();
  const gone = board.arrows.find(a => a.id === id); if (!gone) return;
  pushUndo(true); // no confirmation: Ctrl+Z restores the arrow
  if (gone.transitionId)
    board.dismissedTransitions = [...new Set(
      [...(board.dismissedTransitions || []), gone.transitionId])];
  board.arrows = board.arrows.filter(a => a.id !== id);
  if (boardSelArrow === id) boardSelArrow = null;
  if (boardHoverArrow === id) boardHoverArrow = null;
  boardCommit();
}
function drawBoardArrows(temp) {
  const svg = $('#boardSvg'); if (!svg) return;
  const board = curBoard();
  const byId = new Map(board.cards.map(c => [c.id, c]));
  const dims = boardDims();
  let html = '<defs>' + L.ARROW_COLORS.map((c, i) =>
    '<marker id="bah' + i + '" markerWidth="6" markerHeight="6" refX="5.5" refY="2" ' +
    'orient="auto"><path d="M0,0 L6,2 L0,4 z" fill="' + c + '"/></marker>').join('') +
    '</defs>';
  /* Longest labels claim their spot first; shorter parallel labels
     stack beside them instead of pushing them off the board. */
  const placedPills = [], labelPos = new Map();
  for (const a of [...board.arrows].sort((x, y) =>
      String(y.label || '').length - String(x.label || '').length)) {
    const f = byId.get(a.from), t = byId.get(a.to);
    if (!f || !t) continue;
    const pos = L.boardArrowLabelPos(f, t, dims, a.label, board.cards, placedPills);
    labelPos.set(a.id, pos);
    if (a.label) placedPills.push({ x: pos.x - (a.label.length * 7.2 + 18) / 2,
      y: pos.y - 9, w: a.label.length * 7.2 + 18, h: 18 });
  }
  for (const a of board.arrows) {
    const f = byId.get(a.from), t = byId.get(a.to);
    if (!f || !t) continue;
    const sel = boardSelArrow === a.id;
    /* v2.4.5 elegant arrows: transition arrows muted gray by default,
       accent only on hover/selection; subtle label pill. The pill is
       placed by boardArrowLabelPos so it never sits on card text. */
    const color = a.transitionId && !sel && a.color === L.ARROW_COLORS[1] ? L.ARROW_COLORS[0] : a.color;
    const mi = Math.max(0, L.ARROW_COLORS.indexOf(color));
    const lw = a.label ? a.label.length * 7.2 + 18 : 0;
    const pos = labelPos.get(a.id) || L.boardArrowMid(f, t, dims);
    html += '<path class="boardArrowHit" data-board-arrow="' + esc(a.id) +
      '" d="' + L.boardArrowPath(f, t, dims) + '"/>' +
      '<path class="boardArrow' + (sel ? ' sel' : '') +
      (a.transitionId ? ' trans' : '') +
      '" d="' + L.boardArrowPath(f, t, dims) + '" stroke="' + esc(color) + '"' +
      (a.style === 'dashed' ? ' stroke-dasharray="7 6"' : '') +
      ' marker-end="url(#bah' + mi + ')"/>' +
      (a.label ? '<rect class="boardArrowPill" x="' + (pos.x - lw / 2) +
        '" y="' + (pos.y - 9) + '" width="' + lw +
        '" height="18" rx="9"/>' +
        '<text class="boardArrowLabel" x="' + pos.x + '" y="' +
        (pos.y + 4) + '">' + esc(a.label) + '</text>' : '');
  }
  if (temp) {
    const td = typeof temp === 'string' ? temp : temp.d;
    html += '<path class="boardArrow temp" d="' + td + '"/>' +
      (typeof temp === 'object'
        ? '<circle class="boardArrowTempDot' + (temp.snap ? ' snap' : '') +
          '" cx="' + temp.x + '" cy="' + temp.y + '" r="' + (temp.snap ? 6 : 4) + '"/>'
        : '');
  }
  svg.innerHTML = html;
  const tools = $('#boardArrowTools');
  if (tools) {
    tools.innerHTML = board.arrows.map(a => {
      const f = byId.get(a.from), t = byId.get(a.to); if (!f || !t) return '';
      const pos = labelPos.get(a.id) || L.boardArrowMid(f, t, dims);
      const shown = boardSelArrow === a.id || boardHoverArrow === a.id;
      return '<button type="button" class="boardArrowDelete' + (shown ? ' show' : '') +
        '" data-board-arrow-del="' + esc(a.id) + '" style="left:' + pos.x +
        'px;top:' + (pos.y + 12) + 'px" title="' + esc(PT('boardDeleteArrow')) +
        '" aria-label="' + esc(PT('boardDeleteArrow')) + '">' +
        icon('trash', 15) + '</button>';
    }).join('');
    tools.querySelectorAll('[data-board-arrow-del]').forEach(btn => {
      btn.addEventListener('mouseenter', () => {
        boardHoverArrow = btn.dataset.boardArrowDel; btn.classList.add('show');
      });
      btn.addEventListener('mouseleave', () => {
        if (boardHoverArrow === btn.dataset.boardArrowDel) boardHoverArrow = null;
        if (boardSelArrow !== btn.dataset.boardArrowDel) btn.classList.remove('show');
      });
      btn.addEventListener('mousedown', e => e.stopPropagation());
      btn.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        deleteBoardArrow(btn.dataset.boardArrowDel);
      });
    });
  }
  svg.querySelectorAll('[data-board-arrow]').forEach(p => {
    p.addEventListener('mouseenter', () => {
      boardHoverArrow = p.dataset.boardArrow;
      const btn = document.querySelector('[data-board-arrow-del="' +
        selAttr(boardHoverArrow) + '"]');
      if (btn) btn.classList.add('show');
    });
    p.addEventListener('mouseleave', () => {
      const id = p.dataset.boardArrow;
      if (boardHoverArrow === id) boardHoverArrow = null;
      const btn = document.querySelector('[data-board-arrow-del="' + selAttr(id) + '"]');
      if (btn && boardSelArrow !== id) btn.classList.remove('show');
    });
    p.addEventListener('mousedown', e => {
      e.preventDefault(); e.stopPropagation();
      boardSelArrow = p.dataset.boardArrow; boardSel.clear();
      renderStoryboard();
      const canvas = $('#boardCanvas'); if (canvas) canvas.focus();
    });
  });
}
const BOARD_SIZES = ['WS','MS','MCU','CU','ECU','OTS','POV','INSERT','AERIAL'];
const BOARD_MOVES = ['Static','Dolly','Handheld','Steadicam','Pan','Tilt','Crane','Tracking'];
function boardCardHTML(card) {
  const dup = L.boardDuplicateCodes(curBoard().cards)
    .includes(card.code.trim().toUpperCase());
  const img = L.isBoardImage(card.image)
    ? '<img class="boardImg" src="' + esc(qaSafeImageSrc(card.image)) + '" alt="" draggable="false">'
    : '<button type="button" class="boardImgEmpty" data-board-img="' + esc(card.id) +
      '">' + icon('storyboard', 18) + '<span>' + esc(PT('boardAddImage')) + '</span></button>';
  const opts = (list, val) => [...new Set([val, ...list])].filter(Boolean)
    .map(v => '<option' + (v === val ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
  return '<div class="boardCard' + (boardSel.has(card.id) ? ' sel' : '')
    + (card.orphan ? ' orphan' : '') +
    '" data-board-card="' + esc(card.id) + '" tabindex="0" role="group" aria-label="' +
    esc(card.code + ' ' + card.description) + '" style="left:' + (Number(card.x) || 0) + 'px;top:' +
    (Number(card.y) || 0) + 'px">'
    + '<div class="boardCardHead"><input class="boardCode' + (dup ? ' dup' : '') +
      '" data-board-code="' + esc(card.id) + '" value="' + esc(card.code) +
      '" aria-label="' + esc(PT('boardCodeLabel')) + '" title="' +
      esc(dup ? PT('boardDupCode') : PT('boardCodeLabel')) + '" spellcheck="false">'
    + '<span class="boardScene" title="' + esc(boardSceneLabel(card.sceneId)) + '">' +
      esc(boardSceneLabel(card.sceneId).split('. ')[0] || '') + '</span>'
    + (card.shotId ? '<span class="boardLinked" title="' + esc(PT('boardLinked')) +
        '">' + icon('link', 13) + '</span>' : '')
    + (card.orphan ? '<span class="boardOrphan" title="' + esc(PT('boardOrphan')) +
        '">' + esc(PT('boardOrphan')) + '</span>' : '')
    + '<button type="button" class="boardMini" data-board-dup="' + esc(card.id) +
      '" title="' + esc(PT('boardDuplicate')) + '" aria-label="' +
      esc(PT('boardDuplicate')) + '">' + icon('plus', 13) + '</button>'
    + '<button type="button" class="boardMini del" data-board-del="' + esc(card.id) +
      '" title="' + esc(PT('deleteLabel')) + '" aria-label="' + esc(PT('deleteLabel')) +
      '">x</button></div>'
    + '<div class="boardImgWrap" data-board-imgwrap="' + esc(card.id) + '">' + img +
      (L.isBoardImage(card.image)
        ? '<span class="boardImgBtns"><button type="button" data-board-img="' +
          esc(card.id) + '">' + esc(PT('replaceImage')) + '</button>' +
          '<button type="button" data-board-img-del="' + esc(card.id) + '">' +
          esc(PT('removeWordBtn')) + '</button></span>' : '') + '</div>'
    + '<div class="boardDescWrap"><div class="boardDescText" data-board-desc-text="' +
      esc(card.id) + '" tabindex="0" role="button" title="' + esc(card.description) +
      '" aria-label="' + esc(PT('descriptionWord')) + '">' +
      (card.description ? esc(card.description)
        : '<span class="boardDescEmpty">' + esc(PT('boardDescPlaceholder')) + '</span>') +
      '</div><textarea class="boardDesc" data-board-desc="' + esc(card.id) +
      '" rows="2" hidden placeholder="' + esc(PT('boardDescPlaceholder')) +
      '" aria-label="' + esc(PT('descriptionWord')) + '">' +
      esc(card.description) + '</textarea></div>'
    + '<div class="boardMeta"><select data-board-size="' + esc(card.id) +
      '" title="' + esc(card.size) +
      '" aria-label="' + esc(PT('sizeWord')) + '">' + opts(BOARD_SIZES, card.size) +
      '</select><select data-board-move="' + esc(card.id) + '" title="' +
      esc(card.movement) + '" aria-label="' +
      esc(PT('movementWord')) + '">' + opts(BOARD_MOVES, card.movement) +
      '</select><input data-board-lens="' + esc(card.id) + '" value="' + esc(card.lens) +
      '" placeholder="' + esc(PT('lensPlaceholder')) + '" aria-label="' +
      esc(PT('lensLabel')) + '"></div>'
    + '<button type="button" class="boardHandle" data-board-handle="' + esc(card.id) +
      '" title="' + esc(PT('boardDragArrow')) + '" aria-label="' +
      esc(PT('boardDragArrow')) + '"></button>'
    + '</div>';
}
function boardInspectorHTML() {
  const board = curBoard();
  if (boardSelArrow) {
    const a = board.arrows.find(x => x.id === boardSelArrow);
    if (!a) return '';
    const codeOf = id => (board.cards.find(c => c.id === id) || {}).code || '?';
    return '<div class="boardInsp"><b>' + esc(codeOf(a.from)) + ' → ' +
      esc(codeOf(a.to)) + '</b>'
      + '<input id="boardArrowLabel" value="' + esc(a.label) + '" placeholder="' +
        esc(PT('boardArrowLabelPlaceholder')) + '" aria-label="' +
        esc(PT('boardArrowLabel')) + '" list="boardArrowPresets">'
      + (a.transitionId ? '<span class="boardHint">' +
          esc(PT('boardTransitionHint')) + '</span>' : '')
      + '<datalist id="boardArrowPresets"><option value="CUT TO:"></option>' +
        '<option value="SMASH CUT TO:"></option><option value="MATCH CUT TO:"></option>' +
        '<option value="DISSOLVE TO:"></option><option value="FADE OUT."></option>' +
        '<option value="Cut"></option><option value="Match cut"></option>' +
        '<option value="Camera move"></option></datalist>'
      + '<select id="boardArrowStyle" aria-label="' + esc(PT('boardArrowStyle')) + '">'
      + '<option value="solid"' + (a.style === 'solid' ? ' selected' : '') + '>' +
        esc(PT('boardSolid')) + '</option>'
      + '<option value="dashed"' + (a.style === 'dashed' ? ' selected' : '') + '>' +
        esc(PT('boardDashed')) + '</option></select>'
      + L.ARROW_COLORS.map(c => '<button type="button" class="boardSwatch' +
          (a.color === c ? ' sel' : '') + '" data-board-color="' + esc(c) +
          '" style="background:' + safeColor(c) + '" aria-label="' + esc(c) + '"></button>').join('')
      + '<button type="button" id="boardArrowDel" class="del">' +
        esc(PT('boardDeleteArrow')) + '</button></div>';
  }
  if (boardSel.size === 1) {
    const card = boardCardById([...boardSel][0]);
    if (!card) return '';
    const sceneOpts = '<option value="">' + esc(PT('boardNoScene')) + '</option>' +
      scenes().map(s => '<option value="' + esc(s.id) + '"' +
        (card.sceneId === s.id ? ' selected' : '') + '>' +
        esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</option>').join('');
    return '<div class="boardInsp"><b>' + esc(card.code) + '</b>'
      + '<label>' + esc(PT('sceneLabel')) + ' <select id="boardCardScene">' +
        sceneOpts + '</select></label>'
      + (card.shotId
        ? '<span class="boardHint">' + esc(PT('boardLinkedHint')) + '</span>'
        : '<button type="button" id="boardMakeShot">' + icon('shot', 14) +
          '<span class="btnLabel">' + esc(PT('boardCreateShot')) + '</span></button>')
      + '<button type="button" id="boardCardDup">' + esc(PT('boardDuplicate')) + '</button>'
      + '<button type="button" id="boardCardDel" class="del">' +
        esc(PT('deleteLabel')) + '</button></div>';
  }
  if (boardSel.size > 1)
    return '<div class="boardInsp"><b>' + esc(PT('boardSelectedCount',
      { count: boardSel.size })) + '</b>'
      + '<button type="button" id="boardSelDel" class="del">' +
        esc(PT('deleteLabel')) + '</button></div>';
  return '';
}

/* ---- Script blocks mode: build the whole script from the board ----
   Blocks ARE state.blocks (same objects), so edits/reorder here sync to
   the Write editor and vice versa; chain order = script order. */
const SCRIPT_BLOCK_KINDS = ['sceneHeading','action','character','dialogue','parenthetical','transition','shot'];
const SCRIPT_BLOCK_DEFAULTS = { sceneHeading:'INT. LOCATION - DAY', action:'', character:'NAME',
  dialogue:'', parenthetical:'(beat)', transition:'CUT TO:', shot:'CLOSE UP - ' };
function scriptBlocksHTML() {
  const kinds = SCRIPT_BLOCK_KINDS.map(k =>
    '<button type="button" data-add-block="' + k + '">+ ' +
    esc(PT({sceneHeading:'boardBlockKind_sceneHeading',action:'boardBlockKind_action',character:'boardBlockKind_character',dialogue:'boardBlockKind_dialogue',parenthetical:'boardBlockKind_parenthetical',transition:'boardBlockKind_transition',shot:'boardBlockKind_shot'}[k])) + '</button>').join('');
  const cards = state.blocks.map((b, i) =>
    '<div class="scriptBlock kind-' + esc(b.kind) + '" data-script-block="' + esc(b.id) +
    '" draggable="true" tabindex="0" aria-label="' + esc(PT('boardBlockDelete')) + ' ' + (i + 1) + '">'
    + '<div class="scriptBlockHead"><span class="scriptBlockNum">' + (i + 1) + '</span>'
    + '<select data-block-kind="' + esc(b.id) + '" aria-label="' + esc(PT('boardAddBlock')) + '">'
    + SCRIPT_BLOCK_KINDS.concat(['general','centered','lyric','section','synopsis']
        .filter(k => k === b.kind))
        .map(k => '<option value="' + k + '"' + (b.kind === k ? ' selected' : '') + '>' +
          esc(PT({sceneHeading:'boardBlockKind_sceneHeading',action:'boardBlockKind_action',character:'boardBlockKind_character',dialogue:'boardBlockKind_dialogue',parenthetical:'boardBlockKind_parenthetical',transition:'boardBlockKind_transition',shot:'boardBlockKind_shot',section:'boardBlockKind_section',centered:'boardBlockKind_centered',general:'boardBlockKind_general',lyric:'boardBlockKind_lyric',synopsis:'boardBlockKind_synopsis'}[k] || 'boardBlockKind_action')) + '</option>').join('')
    + '</select>'
    + '<button type="button" data-block-move="' + esc(b.id) + ':-1" title="' +
      esc(PT('boardBlockMoveL')) + '" aria-label="' + esc(PT('boardBlockMoveL')) + '">←</button>'
    + '<button type="button" data-block-move="' + esc(b.id) + ':1" title="' +
      esc(PT('boardBlockMoveR')) + '" aria-label="' + esc(PT('boardBlockMoveR')) + '">→</button>'
    + '<button type="button" class="scriptBlockDelete" data-block-del="' + esc(b.id) +
      '" title="' + esc(PT('boardBlockDelete')) + '" aria-label="' +
      esc(PT('boardBlockDelete')) + ' ' + (i + 1) + '">' + icon('trash', 15) +
      '</button></div>'
    + '<textarea data-block-text="' + esc(b.id) + '" rows="3" aria-label="' +
      esc(PT('boardBlockText')) + '" placeholder="' +
      esc(SCRIPT_BLOCK_DEFAULTS[b.kind] || '') + '">' + esc(b.text) + '</textarea>'
    + (i < state.blocks.length - 1 ? '<span class="scriptBlockArrow" aria-hidden="true">→</span>' : '')
    + '</div>').join('');
  const preview = state.blocks.map(b =>
    '<div class="sbPrev kind-' + esc(b.kind) + '">' + esc(b.text || ' ') + '</div>').join('');
  return '<div class="scriptBlocksBar"><span class="boardHint">' + esc(PT('boardScriptHint')) +
    ' ' + esc(PT('boardKeysHint')) +
    '</span><span class="scriptBlocksAdd">' + kinds + '</span></div>'
    + '<div class="scriptBlocksWrap"><div id="scriptBlocks">' + (state.blocks.length ? cards
      : '<div class="boardEmpty">' + esc(PT('boardScriptEmpty')) + '</div>') + '</div>'
    + '<aside class="scriptPreview" aria-label="' + esc(PT('boardPreview')) +
      '"><h4>' + esc(PT('boardPreview')) + '</h4><div class="scriptPreviewPage">' +
      preview + '</div></aside></div>';
}
function scriptBlockCommit(focusId) {
  markDirty(); syncSceneCardsNow(); renderStoryboard(); renderWriteStrip(); renderStats();
  if (focusId) { const t = document.querySelector('[data-block-text="' + selAttr(focusId) + '"]');
    if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
}
function wireScriptBlocks() {
  document.querySelectorAll('[data-add-block]').forEach(btn =>
    btn.addEventListener('click', () => {
      pushUndo(true);
      const kind = btn.dataset.addBlock;
      const nb = L.block(kind, SCRIPT_BLOCK_DEFAULTS[kind] || '');
      // a lone empty placeholder action is replaced, not kept as noise
      if (state.blocks.length === 1 && !state.blocks[0].text.trim() &&
          state.blocks[0].kind === 'action') state.blocks = [nb];
      else state.blocks.push(nb);
      scriptBlockCommit(nb.id);
    }));
  document.querySelectorAll('[data-block-text]').forEach(t => {
    t.addEventListener('keydown', e => {
      const b = state.blocks.find(x => x.id === t.dataset.blockText); if (!b) return;
      const NEXT = { sceneHeading:'action', action:'action', character:'dialogue',
        dialogue:'action', parenthetical:'dialogue', transition:'sceneHeading', shot:'action' };
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault(); pushUndo(true); b.text = t.value;
        const kind = e.ctrlKey || e.metaKey ? 'sceneHeading' : (NEXT[b.kind] || 'action');
        const nb = L.block(kind, SCRIPT_BLOCK_DEFAULTS[kind] || '');
        state.blocks.splice(state.blocks.indexOf(b) + 1, 0, nb);
        qaNormalizeDual(state.blocks);
        scriptBlockCommit(nb.id);
      } else if (e.key === 'Tab') {
        e.preventDefault(); pushUndo(true); b.text = t.value;
        const i = SCRIPT_BLOCK_KINDS.indexOf(b.kind);
        b.kind = SCRIPT_BLOCK_KINDS[(i + (e.shiftKey ? -1 : 1) + SCRIPT_BLOCK_KINDS.length) % SCRIPT_BLOCK_KINDS.length];
        delete b.sub; qaNormalizeDual(state.blocks);
        scriptBlockCommit(b.id);
      }
    });
    t.addEventListener('input', () => { // live preview while typing
      const b = state.blocks.find(x => x.id === t.dataset.blockText); if (!b) return;
      // Snapshot BEFORE the first keystroke of this edit session mutates
      // the block (the old change-handler snapshot captured the NEW
      // text, so undo was a no-op) and mark dirty like the editor does.
      if (!t._sbSnapshotted) { pushUndo(true); t._sbSnapshotted = true; }
      b.text = t.value;
      markDirty();
      const idx = state.blocks.indexOf(b);
      const prev = document.querySelectorAll('.sbPrev')[idx];
      if (prev) { prev.textContent = t.value || ' '; prev.className = 'sbPrev kind-' + b.kind; }
    });
    t.addEventListener('change', () => {
      const b = state.blocks.find(x => x.id === t.dataset.blockText); if (!b) return;
      if (!t._sbSnapshotted) pushUndo(true); // e.g. autofill without input
      t._sbSnapshotted = false;
      b.text = t.value; scriptBlockCommit();
    });
  });
  document.querySelectorAll('[data-block-kind]').forEach(sel =>
    sel.addEventListener('change', () => {
      const b = state.blocks.find(x => x.id === sel.dataset.blockKind); if (!b) return;
      pushUndo(true); b.kind = sel.value; delete b.sub;
      qaNormalizeDual(state.blocks); scriptBlockCommit(b.id);
    }));
  const deleteScriptBlock = id => {
    const i = state.blocks.findIndex(x => x.id === id); if (i < 0) return;
    pushUndo(true); // no confirmation: Ctrl+Z restores the deleted block
    state.blocks.splice(i, 1);
    if (!state.blocks.length) state.blocks = [L.block('action', '')];
    const focus = state.blocks[Math.min(i, state.blocks.length - 1)];
    scriptBlockCommit(focus && focus.id);
  };
  document.querySelectorAll('[data-block-del]').forEach(btn =>
    btn.addEventListener('click', e => {
      e.stopPropagation(); deleteScriptBlock(btn.dataset.blockDel);
    }));
  document.querySelectorAll('[data-script-block]').forEach(card =>
    card.addEventListener('keydown', e => {
      if (e.key !== 'Delete' || e.altKey) return;
      const editing = e.target.closest('textarea,input,select,[contenteditable="true"]');
      // Plain Delete keeps deleting text while editing; Ctrl/Cmd+Delete
      // deletes the block from anywhere inside its card.
      if (editing && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      deleteScriptBlock(card.dataset.scriptBlock);
    }));
  document.querySelectorAll('[data-block-move]').forEach(btn =>
    btn.addEventListener('click', () => {
      const [id, d] = btn.dataset.blockMove.split(':');
      const i = state.blocks.findIndex(x => x.id === id);
      const j = i + Number(d);
      if (i < 0 || j < 0 || j >= state.blocks.length) return;
      pushUndo(true);
      [state.blocks[i], state.blocks[j]] = [state.blocks[j], state.blocks[i]];
      scriptBlockCommit(id);
    }));
  // drag to reorder: drop on a card moves the dragged block to its slot
  let dragId = null;
  document.querySelectorAll('[data-script-block]').forEach(card => {
    card.addEventListener('dragstart', e => {
      if (e.target.closest('textarea,select,button')) { e.preventDefault(); return; }
      dragId = card.dataset.scriptBlock;
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) {}
    });
    card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('dropHint'); });
    card.addEventListener('dragleave', () => card.classList.remove('dropHint'));
    card.addEventListener('drop', e => {
      e.preventDefault(); card.classList.remove('dropHint');
      const from = state.blocks.findIndex(x => x.id === dragId);
      const to = state.blocks.findIndex(x => x.id === card.dataset.scriptBlock);
      if (from < 0 || to < 0 || from === to) return;
      pushUndo(true);
      const [moved] = state.blocks.splice(from, 1);
      state.blocks.splice(to, 0, moved);
      scriptBlockCommit(moved.id);
    });
  });
}
function renderStoryboard() {
  const el = $('#storyboard'); if (!el) return;
  ensureBoards(state); syncSceneCardsNow(); boardSyncLinked();
  const boards = state.boards.boards, board = curBoard();
  boardSel = new Set([...boardSel].filter(id => board.cards.some(c => c.id === id)));
  if (boardSelArrow && !board.arrows.some(a => a.id === boardSelArrow))
    boardSelArrow = null;
  let hintOff = false;
  try { hintOff = localStorage.getItem('scenarist-board-hint-off') === '1'; } catch (e) {}
  // Minimalist chrome (Fredy): picker + Add frame + one overflow menu.
  // Everything else (rename/new/delete board, from shots, layout, snap,
  // export) lives in the menu; zoom floats quietly in the canvas corner.
  el.innerHTML =
    '<div class="boardTools">'
    + '<select id="boardPick" class="boardPickQuiet" aria-label="' + esc(PT('boardPick')) + '">'
    + boards.map(b => '<option value="' + esc(b.id) + '"' +
        (b.id === board.id ? ' selected' : '') + '>' + esc(b.name) +
        ' (' + b.cards.length + ')</option>').join('') + '</select>'
    + '<span class="boardModeToggle" role="group">'
    + '<button type="button" data-board-mode="frames"' + (boardMode === 'frames' ? ' class="sel" aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(PT('boardModeFrames')) + '</button>'
    + '<button type="button" data-board-mode="script"' + (boardMode === 'script' ? ' class="sel" aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(PT('boardModeScript')) + '</button></span>'
    + '<span class="boardSpacer"></span>'
    + (boardMode === 'frames' ? '<button type="button" id="boardAdd" class="primary">' : '<span hidden><button type="button" id="boardAdd" class="primary">') + icon('plus', 14) +
      '<span class="btnLabel">' + esc(PT('boardAddCard')) + '</span></button>' + (boardMode === 'frames' ? '' : '</span>')
    + '<button type="button" id="boardMore" aria-haspopup="true" aria-expanded="false" title="' +
      esc(PT('boardMore')) + '" aria-label="' + esc(PT('boardMore')) + '">' +
      icon('more', 16) + '</button>'
    + '<div id="boardMenu" class="boardMenu" hidden role="menu">'
    + '<input id="boardName" value="' + esc(board.name) + '" aria-label="' +
      esc(PT('boardNameLabel')) + '" spellcheck="false">'
    + '<button type="button" id="boardNew">' + icon('plus', 14) +
      '<span class="btnLabel">' + esc(PT('boardNew')) + '</span></button>'
    + (boards.length > 1 ? '<button type="button" id="boardDelete" class="del">' +
        esc(PT('boardDelete')) + '</button>' : '')
    + '<span class="boardMenuSep"></span>'
    + '<button type="button" id="boardFromShots">' + icon('shot', 14) +
      '<span class="btnLabel">' + esc(PT('boardFromShots')) + '</span></button>'
    + '<button type="button" id="boardGrid">' + esc(PT('boardGrid')) + '</button>'
    + '<button type="button" id="boardGrid2Rows">' + esc(PT('boardGrid2Rows')) + '</button>'
    + '<button type="button" id="boardChain">' + esc(PT('boardChain')) + '</button>'
    + '<button type="button" id="boardClearArrows">' + esc(PT('boardClearArrows')) + '</button>'
    + '<label class="boardSnap"><input type="checkbox" id="boardSnap"' +
      (boardSnap ? ' checked' : '') + '> ' + esc(PT('boardSnap')) + '</label>'
    + '<div class="boardSizeRow" role="group" aria-label="' + esc(PT('boardCardSize')) + '">'
    + '<span>' + esc(PT('boardCardSize')) + '</span>'
    + ['S','M','L'].map(sz => '<button type="button" data-board-cardsize="' + sz + '"' +
        ((board.cardSize || 'S') === sz ? ' class="sel" aria-pressed="true"' : ' aria-pressed="false"') +
        '>' + sz + '</button>').join('') + '</div>'
    + '<span class="boardMenuSep"></span>'
    + '<button type="button" id="boardExport">' + icon('download', 14) +
      '<span class="btnLabel">' + esc(PT('sbExportTitle')) + '…</span></button>'
    + '<button type="button" id="boardPng">' + icon('download', 14) +
      '<span class="btnLabel">PNG</span></button>'
    + '<button type="button" id="boardPrint">' + icon('print', 14) +
      '<span class="btnLabel">' + esc(PT('printStoryboardLabel')) + '</span></button>'
    + '<button type="button" id="boardPdf">' + icon('pdf', 14) +
      '<span class="btnLabel">' + esc(PT('exportStoryboardPdf')) + '</span></button>'
    + '</div></div>'
    + (boardMode === 'script' ? scriptBlocksHTML() : boardInspectorHTML()
    + '<div id="boardCanvas" class="boardCards' + (board.cardSize || 'S') +
    '" tabindex="0" aria-label="' + esc(PT('storyboardLabel')) + '">'
    + '<div id="boardWorld"><svg id="boardSvg"></svg>'
    + board.cards.map(boardCardHTML).join('')
    + '<div id="boardArrowTools"></div>'
    + (board.cards.length ? '' : '<div class="boardEmpty">' +
        emptyHTML('emptyBoard') + '</div>')
    + '</div>'
    + '<div class="boardZoomFloat">'
    + '<button type="button" id="boardZoomOut" aria-label="' + esc(PT('zoomOutLabel')) + '">-</button>'
    + '<span id="boardZoomLbl">' + Math.round(boardZoom * 100) + '%</span>'
    + '<button type="button" id="boardZoomIn" aria-label="' + esc(PT('zoomInLabel')) + '">+</button>'
    + '<button type="button" id="boardFit">' + esc(PT('boardFit')) + '</button></div>'
    + '<div id="boardMinimap" aria-hidden="true"></div></div>'
    + (hintOff ? '' : '<div class="boardHintBar"><span>' + esc(PT('boardHint')) +
        '</span><button type="button" id="boardHintOff" aria-label="' +
        esc(PT('closeLabel')) + '">x</button></div>'));
  if (boardMode === 'script') {
    document.querySelectorAll('[data-board-mode]').forEach(b =>
      b.addEventListener('click', () => { boardMode = b.dataset.boardMode; renderStoryboard(); }));
    const more = $('#boardMore'); if (more) more.hidden = true;
    wireScriptBlocks();
  } else {
    applyBoardTransform(); drawBoardArrows();
    wireBoard();
    document.querySelectorAll('[data-board-mode]').forEach(b =>
      b.addEventListener('click', () => { boardMode = b.dataset.boardMode; renderStoryboard(); }));
  }
  renderWriteStrip();
}
function boardCommit() { markDirty(); renderStoryboard(); }
function boardCardField(card, apply) {
  pushUndo(true); apply(card);
  if (card.shotId) {
    const sh = state.shots.find(x => x.id === card.shotId);
    if (sh) L.boardSyncCardToShot(card, sh);
  }
  markDirty();
}

function refreshBoardInspector() {
  const tools = $('.boardTools'); if (!tools) return;
  const old = $('.boardInsp');
  const html = boardInspectorHTML();
  if (old) { if (html) { old.insertAdjacentHTML('beforebegin', html); old.remove(); } else old.remove(); }
  else if (html) tools.insertAdjacentHTML('afterend', html);
  if (html) wireBoardInspector(curBoard());
}
function wireBoardInspector(board) {
  const on = (sel, ev, fn) => { const n = $(sel); if (n) n.addEventListener(ev, fn); };
  // inspector: arrow
  on('#boardArrowLabel', 'change', e => {
    const a = board.arrows.find(x => x.id === boardSelArrow); if (!a) return;
    pushUndo(true); a.label = e.target.value.slice(0, 80);
    if (a.transitionId) {
      const blk = state.blocks.find(b => b.id === a.transitionId);
      if (blk && blk.kind === 'transition') blk.text = a.label;
    }
    boardCommit();
  });
  on('#boardArrowStyle', 'change', e => {
    const a = board.arrows.find(x => x.id === boardSelArrow); if (!a) return;
    pushUndo(true); a.style = e.target.value === 'dashed' ? 'dashed' : 'solid'; boardCommit();
  });
  document.querySelectorAll('[data-board-color]').forEach(b =>
    b.addEventListener('click', () => {
      const a = board.arrows.find(x => x.id === boardSelArrow); if (!a) return;
      pushUndo(true); a.color = b.dataset.boardColor; boardCommit();
    }));
  on('#boardArrowDel', 'click', () => deleteBoardArrow(boardSelArrow));
  // inspector: card
  on('#boardCardScene', 'change', e => {
    const card = boardCardById([...boardSel][0]); if (!card) return;
    boardCardField(card, c => { c.sceneId = e.target.value; }); renderStoryboard();
  });
  on('#boardMakeShot', 'click', () => {
    const card = boardCardById([...boardSel][0]); if (!card) return;
    if (!scenes().length) { toast(PT('writeSceneFirst'), true); return; }
    pushUndo(true);
    const shot = L.normalizeShotFields(L.boardShotFromCard(card, scenes()[0].id));
    state.shots.push(shot); card.shotId = shot.id; card.sceneId = shot.sceneId;
    markDirty(); renderStoryboard();
    toast(PT('boardShotCreated', { code: card.code }));
  });
  const dupSel = () => {
    const card = boardCardById([...boardSel][0]); if (!card) return;
    pushUndo(true);
    const copy = L.boardDuplicateCard(board, card.id);
    if (copy) { if (card.sceneId) copy.sceneId = card.sceneId;
      boardSel = new Set([copy.id]); }
    boardCommit();
  };
  const delSel = () => {
    if (!boardSel.size) return;
    pushUndo(true); boardDismissCards(board, [...boardSel]); L.boardRemoveCards(board, [...boardSel]);
    boardSel.clear(); boardCommit();
  };
  on('#boardCardDup', 'click', dupSel);
  on('#boardCardDel', 'click', delSel);
  on('#boardSelDel', 'click', delSel);
}
function wireBoard() {
  const board = curBoard(), canvas = $('#boardCanvas');
  const on = (sel, ev, fn) => { const n = $(sel); if (n) n.addEventListener(ev, fn); };
  on('#boardMore', 'click', e => {
    e.stopPropagation();
    const m = $('#boardMenu'); if (!m) return;
    m.hidden = !m.hidden;
    $('#boardMore').setAttribute('aria-expanded', String(!m.hidden));
  });
  on('#boardMenu', 'click', e => {
    // action buttons close the menu; inputs/labels keep it open
    if (e.target.closest('button')) {
      const m = $('#boardMenu'); if (m) m.hidden = true;
      const b = $('#boardMore'); if (b) b.setAttribute('aria-expanded', 'false');
    }
  });
  if (!wireBoard._outsideWired) { wireBoard._outsideWired = true;
  document.addEventListener('click', function boardMenuOutside(e) {
    const m = $('#boardMenu');
    if (!m) { document.removeEventListener('click', boardMenuOutside); return; }
    if (!m.hidden && !e.target.closest('#boardMenu') &&
        !e.target.closest('#boardMore')) m.hidden = true;
  }); }
  on('#boardHintOff', 'click', () => {
    try { localStorage.setItem('scenarist-board-hint-off', '1'); } catch (err) {}
    renderStoryboard();
  });
  on('#boardPick', 'change', e => {
    state.boards.activeId = e.target.value;
    boardSel.clear(); boardSelArrow = null; markDirty(); renderStoryboard(); boardFit();
  });
  on('#boardName', 'change', e => {
    pushUndo(true); board.name = e.target.value.trim() || 'Storyboard'; boardCommit();
  });
  on('#boardNew', 'click', () => {
    pushUndo(true);
    let sizePref = 'S';
    try { sizePref = localStorage.getItem('scenarist-board-card-size') || 'S'; } catch (err) {}
    const b = { id: L.uid(), name: PT('boardNameDefault',
      { n: state.boards.boards.length + 1 }),
      cardSize: ['S','M','L'].includes(sizePref) ? sizePref : 'S',
      cards: [], arrows: [] };
    state.boards.boards.push(b); state.boards.activeId = b.id;
    boardSel.clear(); boardSelArrow = null; boardCommit();
  });
  on('#boardDelete', 'click', () => {
    if (!confirm(PT('boardDeleteConfirm', { name: board.name }))) return;
    pushUndo(true);
    state.boards.boards = state.boards.boards.filter(b => b.id !== board.id);
    state.boards.activeId = state.boards.boards[0].id;
    boardSel.clear(); boardSelArrow = null; boardCommit();
  });
  on('#boardAdd', 'click', () => {
    const pos = boardFreePos(board); boardNewCardAt(pos.x, pos.y);
  });
  on('#boardFromShots', 'click', boardAddFromShots);
  on('#boardGrid', 'click', () => { pushUndo(true); L.boardLayoutGrid(board, 4); boardCommit(); boardFit(); });
  on('#boardGrid2Rows', 'click', () => { pushUndo(true); L.boardLayoutGridRows(board, 2); boardCommit(); boardFit(); });
  on('#boardChain', 'click', () => {
    pushUndo(true);
    const shotOrder = state.shots.map(sh => sh.id);
    const ordered = board.cards.slice().sort((a, b) => {
      const ia = a.shotId ? shotOrder.indexOf(a.shotId) : 9999;
      const ib = b.shotId ? shotOrder.indexOf(b.shotId) : 9999;
      return ia - ib || a.code.localeCompare(b.code, undefined, { numeric: true });
    }).map(c => c.id);
    L.boardLayoutChain(board, ordered, 4); boardCommit(); boardFit();
  });
  on('#boardClearArrows', 'click', () => {
    if (!board.arrows.length) return;
    pushUndo(true);
    board.dismissedTransitions = [...new Set(
      [...(board.dismissedTransitions || []),
       ...board.arrows.filter(a => a.transitionId)
         .map(a => a.transitionId)])];
    board.arrows = []; boardSelArrow = null; boardCommit();
  });
  on('#boardSnap', 'change', e => {
    boardSnap = e.target.checked;
    try { localStorage.setItem('scenarist-board-snap', boardSnap ? '1' : '0'); } catch (err) {}
  });
  document.querySelectorAll('button[data-board-cardsize]').forEach(b =>
    b.addEventListener('click', () => {
      if (!['S','M','L'].includes(b.dataset.boardCardsize)) return;
      board.cardSize = b.dataset.boardCardsize;
      try { localStorage.setItem('scenarist-board-card-size', board.cardSize); } catch (err) {}
      markDirty(); renderStoryboard();
    }));
  const zoomBy = f => {
    const r = canvas.getBoundingClientRect();
    const mx = r.width / 2, my = r.height / 2;
    const next = Math.max(0.15, Math.min(2.5, boardZoom * f));
    boardPan.x = mx - (mx - boardPan.x) * (next / boardZoom);
    boardPan.y = my - (my - boardPan.y) * (next / boardZoom);
    boardZoom = next; applyBoardTransform();
  };
  on('#boardZoomIn', 'click', () => zoomBy(1.2));
  on('#boardZoomOut', 'click', () => zoomBy(1 / 1.2));
  on('#boardFit', 'click', boardFit);
  on('#boardExport', 'click', openStoryboardExport);
  on('#boardPng', 'click', boardExportPng);
  on('#boardPrint', 'click', printStoryboard);
  on('#boardPdf', 'click', () => exportHtmlPdf(boardDocHTML(),
    L.sanitizeFilename(state.title, 'screenplay') + '-storyboard.pdf'));
  wireBoardInspector(board);
  const dupSel = () => {
    const card = boardCardById([...boardSel][0]); if (!card) return;
    pushUndo(true);
    const copy = L.boardDuplicateCard(board, card.id);
    if (copy) { if (card.sceneId) copy.sceneId = card.sceneId;
      boardSel = new Set([copy.id]); }
    boardCommit();
  };
  const delSel = () => {
    if (!boardSel.size) return;
    pushUndo(true); boardDismissCards(board, [...boardSel]); L.boardRemoveCards(board, [...boardSel]);
    boardSel.clear(); boardCommit();
  };
  // card fields
  const field = (attr, apply, rerender) =>
    document.querySelectorAll('[data-board-' + attr + ']').forEach(n =>
      n.addEventListener('change', () => {
        const card = boardCardById(n.dataset['board' + attr[0].toUpperCase() + attr.slice(1)]);
        if (!card) return;
        boardCardField(card, c => apply(c, n.value));
        if (rerender) renderStoryboard(); else renderWriteStrip();
      }));
  field('code', (c, v) => { c.code = v.trim().slice(0, 24) || L.boardNextCode(board.cards); }, true);
  field('desc', (c, v) => { c.description = v; });
  document.querySelectorAll('[data-board-desc-text]').forEach(n => {
    const openEdit = () => {
      const ta = document.querySelector('[data-board-desc="' +
        selAttr(n.dataset.boardDescText) + '"]');
      if (!ta) return;
      n.hidden = true; ta.hidden = false; ta.focus(); ta.select();
    };
    n.addEventListener('click', openEdit);
    n.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEdit(); }
    });
  });
  document.querySelectorAll('[data-board-desc]').forEach(ta =>
    ta.addEventListener('blur', () => {
      const text = document.querySelector('[data-board-desc-text="' +
        selAttr(ta.dataset.boardDesc) + '"]');
      ta.hidden = true;
      if (text) { text.hidden = false;
        text.textContent = ta.value;
        text.title = ta.value; }
    }));
  field('size', (c, v) => { c.size = v; });
  field('move', (c, v) => { c.movement = v; });
  field('lens', (c, v) => { c.lens = v.trim(); });
  document.querySelectorAll('[data-board-img]').forEach(b =>
    b.addEventListener('click', e => { e.stopPropagation(); boardPickImage(b.dataset.boardImg); }));
  document.querySelectorAll('[data-board-img-del]').forEach(b =>
    b.addEventListener('click', e => {
      e.stopPropagation();
      const card = boardCardById(b.dataset.boardImgDel); if (!card) return;
      boardCardField(card, c => { delete c.image; }); renderStoryboard();
    }));
  document.querySelectorAll('[data-board-dup]').forEach(b =>
    b.addEventListener('click', e => {
      e.stopPropagation(); boardSel = new Set([b.dataset.boardDup]); dupSel();
    }));
  document.querySelectorAll('[data-board-del]').forEach(b =>
    b.addEventListener('click', e => {
      e.stopPropagation(); boardSel = new Set([b.dataset.boardDel]); delSel();
    }));
  document.querySelectorAll('[data-board-imgwrap]').forEach(w => {
    w.addEventListener('dragover', e => { e.preventDefault(); w.classList.add('dragOver'); });
    w.addEventListener('dragleave', () => w.classList.remove('dragOver'));
    w.addEventListener('drop', e => {
      e.preventDefault(); e.stopPropagation(); w.classList.remove('dragOver');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) boardAttachImage(w.dataset.boardImgwrap, f);
    });
  });
  wireBoardCanvas(canvas, board);
}
function boardToWorld(e) {
  const r = $('#boardCanvas').getBoundingClientRect();
  return { x: (e.clientX - r.left - boardPan.x) / boardZoom,
           y: (e.clientY - r.top - boardPan.y) / boardZoom };
}
function wireBoardCanvas(canvas, board) {
  if (!canvas) return;
  canvas.onwheel = e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const next = Math.max(0.15, Math.min(2.5,
      boardZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    boardPan.x = mx - (mx - boardPan.x) * (next / boardZoom);
    boardPan.y = my - (my - boardPan.y) * (next / boardZoom);
    boardZoom = next; applyBoardTransform();
  };
  canvas.ondblclick = e => {
    if (e.target.closest('.boardCard')) return;
    const p = boardToWorld(e);
    boardNewCardAt(p.x - boardDims().w / 2, p.y - 30);
  };
  canvas.ondragover = e => e.preventDefault();
  canvas.ondrop = e => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    const p = boardToWorld(e);
    const card = boardNewCardAt(p.x - boardDims().w / 2, p.y - 30);
    boardAttachImage(card.id, f);
  };
  canvas.onmousedown = e => {
    const handle = e.target.closest('[data-board-handle]');
    const cardEl = e.target.closest('.boardCard');
    const interactive = e.target.closest('input,textarea,select,button');
    if (handle) { startArrowDrag(e, handle.dataset.boardHandle); return; }
    if (cardEl && !interactive) { startCardDrag(e, cardEl.dataset.boardCard); return; }
    if (cardEl) { // clicking a field still selects the card
      if (!boardSel.has(cardEl.dataset.boardCard)) {
        boardSel = new Set([cardEl.dataset.boardCard]); boardSelArrow = null;
        document.querySelectorAll('.boardCard').forEach(n =>
          n.classList.toggle('sel', boardSel.has(n.dataset.boardCard)));
        refreshBoardInspector(); // in place: never rebuild the canvas under
        // an open native <select> dropdown (it would close instantly)
      }
      return;
    }
    // background: shift = rubber band, otherwise pan
    if (e.shiftKey && e.button === 0) { startRubberBand(e); return; }
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, px = boardPan.x, py = boardPan.y;
    let moved = false;
    canvas.classList.add('panning');
    const move = ev => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true;
      boardPan.x = px + ev.clientX - sx; boardPan.y = py + ev.clientY - sy;
      applyBoardTransform();
    };
    const up = () => {
      canvas.classList.remove('panning');
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (!moved && (boardSel.size || boardSelArrow)) {
        boardSel.clear(); boardSelArrow = null; renderStoryboard();
      }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  };
  canvas.onkeydown = e => {
    if (e.target.closest('input,textarea,select')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      if (boardSelArrow) {
        deleteBoardArrow(boardSelArrow);
      } else if (boardSel.size) {
        pushUndo(true); boardDismissCards(board, [...boardSel]); L.boardRemoveCards(board, [...boardSel]);
        boardSel.clear(); boardCommit();
      }
    }
    if (e.key === ' ' && !e.repeat) canvas.classList.add('spacePan');
  };
  canvas.onkeyup = e => { if (e.key === ' ') canvas.classList.remove('spacePan'); };
  function startCardDrag(e, cardId) {
    e.preventDefault();
    if (e.shiftKey) {
      boardSel.has(cardId) ? boardSel.delete(cardId) : boardSel.add(cardId);
    } else if (!boardSel.has(cardId)) boardSel = new Set([cardId]);
    boardSelArrow = null;
    const snapBefore = snapshotState();
    const starts = new Map([...boardSel].map(id => {
      const c = boardCardById(id); return [id, { x: c.x, y: c.y }];
    }));
    const sx = e.clientX, sy = e.clientY;
    let moved = false, dragRaf = 0, lastEv = null;
    const applyMove = () => {
      dragRaf = 0;
      const ev = lastEv; if (!ev) return;
      let dx = (ev.clientX - sx) / boardZoom, dy = (ev.clientY - sy) / boardZoom;
      if (boardSnap) { dx = Math.round(dx / 26) * 26; dy = Math.round(dy / 26) * 26; }
      for (const [id, o] of starts) {
        const c = boardCardById(id); if (!c) continue;
        c.x = Math.round(o.x + dx); c.y = Math.round(o.y + dy);
        const el = document.querySelector('[data-board-card="' + selAttr(id) + '"]');
        if (el) { el.style.left = c.x + 'px'; el.style.top = c.y + 'px'; }
      }
      // Arrows only, once per frame; minimap redraws on drop. Full
      // arrow rebuild per mousemove event was the drag jank.
      drawBoardArrows();
    };
    const move = ev => {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true;
      if (!moved) return;
      lastEv = ev;
      if (!dragRaf) dragRaf = requestAnimationFrame(applyMove);
    };
    const up = () => {
      if (dragRaf) cancelAnimationFrame(dragRaf);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (moved) {
        undoStack.push(snapBefore); qaCapStack(undoStack, 100);
        qaCapStackBytes(undoStack); redoStack.length = 0;
        markDirty();
      }
      renderStoryboard();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.querySelectorAll('.boardCard').forEach(n =>
      n.classList.toggle('sel', boardSel.has(n.dataset.boardCard)));
  }
  function startArrowDrag(e, fromId) {
    e.preventDefault(); e.stopPropagation();
    const from = boardCardById(fromId); if (!from) return;
    canvas.classList.add('boardDragging');
    const srcHandle = canvas.querySelector('[data-board-handle="' + selAttr(fromId) + '"]');
    if (srcHandle) srcHandle.classList.add('dragSrc');
    let arrowRaf = 0, lastEv = null, done = false, snapCard = null;
    const snapTarget = ev => {
      const p = boardToWorld(ev), d = boardDims();
      const pad = 64 / Math.max(boardZoom, .15);
      let best = null, bestDist = Infinity;
      for (const c of board.cards) {
        if (c.id === fromId) continue;
        const inside = p.x >= c.x - pad && p.x <= c.x + d.w + pad &&
          p.y >= c.y - pad && p.y <= c.y + d.h + pad;
        if (!inside) continue;
        const port = { x: c.x + d.w / 2 >= from.x + d.w / 2 ? c.x : c.x + d.w,
          y: c.y + d.h / 2 };
        const dist = Math.hypot(p.x - port.x, p.y - port.y);
        if (dist < bestDist) { bestDist = dist; best = { card: c, port }; }
      }
      return best;
    };
    const previewPath = ev => {
      const raw = boardToWorld(ev), d = boardDims();
      const snap = snapTarget(ev);
      snapCard = snap ? snap.card : null;
      canvas.querySelectorAll('.boardCard').forEach(n =>
        n.classList.toggle('snapTarget', !!snapCard && n.dataset.boardCard === snapCard.id));
      const p = snap ? snap.port : raw;
      const x1 = from.x + d.w, y1 = from.y + d.h / 2;
      const bend = Math.max(36, Math.min(96, Math.abs(p.x - x1) / 2));
      const r = n => Math.round(n * 10) / 10;
      const dpath = p.x < x1 + 24
        ? 'M ' + r(x1) + ' ' + r(y1) + ' C ' + r(x1 + 72) + ' ' + r(y1) +
          ', ' + r(x1 + 72) + ' ' + r(p.y) + ', ' + r(p.x) + ' ' + r(p.y)
        : 'M ' + r(x1) + ' ' + r(y1) + ' C ' + r(x1 + bend) + ' ' + r(y1) +
          ', ' + r(p.x - bend) + ' ' + r(p.y) + ', ' + r(p.x) + ' ' + r(p.y);
      return { d: dpath, x: r(p.x), y: r(p.y), snap: !!snap };
    };
    const move = ev => {
      if (done) return;
      if (ev.buttons !== undefined && (ev.buttons & 1) === 0) { cancel(); return; }
      lastEv = ev;
      if (arrowRaf) return;
      arrowRaf = requestAnimationFrame(() => {
        arrowRaf = 0;
        if (!done && lastEv && canvas.isConnected)
          drawBoardArrows(previewPath(lastEv));
      });
    };
    const cleanup = () => {
      if (done) return false; done = true;
      if (arrowRaf) cancelAnimationFrame(arrowRaf);
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseup', up, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', cancel, true);
      document.removeEventListener('keydown', escKey, true);
      document.removeEventListener('contextmenu', cancel, true);
      document.removeEventListener('visibilitychange', cancel);
      window.removeEventListener('blur', cancel);
      canvas.classList.remove('boardDragging');
      canvas.querySelectorAll('.boardCard.snapTarget').forEach(n => n.classList.remove('snapTarget'));
      if (srcHandle) srcHandle.classList.remove('dragSrc');
      const temp = document.querySelector('#boardSvg .boardArrow.temp');
      if (temp) temp.remove();
      return true;
    };
    const cancel = () => { if (cleanup()) drawBoardArrows(); };
    const escKey = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); cancel(); } };
    const up = ev => {
      if (!cleanup()) return;
      // Geometry hit-test: an existing arrow's fat hit-path can cover
      // the target card, so elementFromPoint alone misses the drop.
      const snapped = snapTarget(ev);
      const wp = boardToWorld(ev), dd = boardDims();
      const hit = snapped ? snapped.card : [...board.cards].reverse().find(c =>
        wp.x >= c.x && wp.x <= c.x + dd.w && wp.y >= c.y && wp.y <= c.y + dd.h);
      const cardEl = hit ? { dataset: { boardCard: hit.id } } : null;
      if (cardEl && cardEl.dataset.boardCard !== fromId) {
        pushUndo(true);
        const arrow = L.boardAddArrow(board, fromId, cardEl.dataset.boardCard,
          { label: 'Cut' });
        if (arrow) {
          boardSelArrow = arrow.id; boardSel.clear(); markDirty();
          toast(PT('boardArrowAdded',
            { from: from.code, to: boardCardById(cardEl.dataset.boardCard).code }));
        } else toast(PT('boardArrowExists'), true);
      }
      renderStoryboard();
    };
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mouseup', up, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', cancel, true);
    document.addEventListener('keydown', escKey, true);
    document.addEventListener('contextmenu', cancel, true);
    document.addEventListener('visibilitychange', cancel);
    window.addEventListener('blur', cancel);
    move(e);
  }
  function startRubberBand(e) {
    const start = boardToWorld(e);
    const band = document.createElement('div');
    band.className = 'boardBand'; canvas.appendChild(band);
    const r = canvas.getBoundingClientRect();
    const move = ev => {
      const x = Math.min(e.clientX, ev.clientX) - r.left;
      const y = Math.min(e.clientY, ev.clientY) - r.top;
      band.style.left = x + 'px'; band.style.top = y + 'px';
      band.style.width = Math.abs(ev.clientX - e.clientX) + 'px';
      band.style.height = Math.abs(ev.clientY - e.clientY) + 'px';
    };
    const up = ev => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      band.remove();
      const end = boardToWorld(ev);
      const x1 = Math.min(start.x, end.x), x2 = Math.max(start.x, end.x);
      const y1 = Math.min(start.y, end.y), y2 = Math.max(start.y, end.y);
      boardSel = new Set(board.cards
        .filter(c => c.x + boardDims().w > x1 && c.x < x2 &&
          c.y + boardDims().h > y1 && c.y < y2).map(c => c.id));
      boardSelArrow = null; renderStoryboard();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }
}
document.addEventListener('paste', e => {
  if (currentView !== 'storyboard') return;
  if (e.target && e.target.closest && e.target.closest('input,textarea')) return;
  const item = [...((e.clipboardData && e.clipboardData.items) || [])]
    .find(i => /^image\/(png|jpeg|webp)$/.test(i.type || ''));
  if (!item) return;
  const file = item.getAsFile(); if (!file) return;
  e.preventDefault();
  const sel = boardSel.size === 1 ? [...boardSel][0] : null;
  if (sel) boardAttachImage(sel, file);
  else {
    const pos = boardFreePos(curBoard());
    const card = boardNewCardAt(pos.x, pos.y);
    boardAttachImage(card.id, file);
  }
});

/* ================= P3: auto-tag suggestions ================= */
let autoTagCache = null;
function refreshAutoTags() {
  autoTagCache = [];
  if (typeof L.autoTagSuggestions === 'function') {
    try { autoTagCache = L.autoTagSuggestions(state) || []; } catch (e) { autoTagCache = []; }
  }
  return autoTagCache;
}
function acceptSuggestion(sug) {
  const exists = state.tags.some(t => t.sceneId === sug.sceneId
    && t.category === sug.category && t.label.toLowerCase() === String(sug.label).toLowerCase());
  if (!exists) state.tags.push({ id: L.uid(), sceneId: sug.sceneId,
    category: sug.category, label: sug.label });
}
function renderAutoTags() {
  const el = $('#autoTagPanel'); if (!el) return;
  if (autoTagCache === null) refreshAutoTags();
  const sc = scenes();
  el.innerHTML = foldHTML(PT('autoTagTitle') +
      (autoTagCache.length ? ' · ' + autoTagCache.length : ''),
    '<p style="color:var(--muted);margin:0 0 10px">' + esc(PT('autoTagNote')) + '</p>'
    + '<div class="inspBtnRow" style="margin-bottom:10px"><button id="autoTagRefresh">' + esc(PT('refreshSuggestions')) + '</button>'
    + (autoTagCache.length ? '<button id="autoTagAcceptAll" class="primary">' + esc(PT('acceptAllCount', { count: autoTagCache.length })) + '</button>' : '')
    + '</div>'
    + (autoTagCache.length
      ? autoTagCache.map((sug, i) => {
          const scene = sc.find(x => x.id === sug.sceneId);
          return '<div class="suggestRow"><div class="grow"><b>' + esc(sug.label) + '</b> · '
            + esc(sug.category) + ' · ' + esc(PT('sceneColon')) + ' ' + esc(scene ? sceneLabelOf(scene.id) : (sug.sceneIndex || '?'))
            + (sug.evidence ? '<small>“' + esc(String(sug.evidence).slice(0, 110)) + '”</small>' : '')
            + '</div><button data-sug-accept="' + esc(i) + '">' + esc(PT('acceptWord')) + '</button>'
            + '<button data-sug-reject="' + esc(i) + '">' + esc(PT('rejectWord')) + '</button></div>';
        }).join('')
      : emptyHTML('emptyAutoTags')));
  $('#autoTagRefresh').addEventListener('click', () => { refreshAutoTags(); renderAutoTags(); });
  const all = $('#autoTagAcceptAll');
  if (all) all.addEventListener('click', () => {
    pushUndo(true);
    autoTagCache.forEach(acceptSuggestion);
    const n = autoTagCache.length; autoTagCache = [];
    markDirty(); renderProduction(); toast(PT('tagsAccepted', { count: n }));
  });
  el.querySelectorAll('[data-sug-accept]').forEach(b => b.addEventListener('click', () => {
    const sug = autoTagCache[+b.dataset.sugAccept]; if (!sug) return;
    pushUndo(true); acceptSuggestion(sug);
    autoTagCache = autoTagCache.filter(x => x !== sug);
    markDirty(); renderProduction(); toast(PT('taggedToast', { label: sug.label, category: sug.category }));
  }));
  el.querySelectorAll('[data-sug-reject]').forEach(b => b.addEventListener('click', () => {
    const sug = autoTagCache[+b.dataset.sugReject]; if (!sug) return;
    ensureP3(state);
    if (sug.key && !state.dismissedTags.includes(sug.key)) {
      pushUndo(true); state.dismissedTags.push(sug.key);
    }
    autoTagCache = autoTagCache.filter(x => x !== sug);
    markDirty(); renderAutoTags();
  }));
}

/* ================= P3: scene report ================= */
let reportFilters = { location: '', intExt: '', dayNight: '', character: '', thread: '', status: '' };
let reportRows = [];
function computeSceneReport() {
  if (typeof L.sceneReport === 'function') {
    try {
      const r = L.sceneReport(state, { ...reportFilters });
      if (Array.isArray(r)) return r;
      if (r && Array.isArray(r.rows)) return r.rows;
    } catch (e) { /* manual fallback */ }
  }
  return scenes().filter(x => {
    const m = sceneMetaOf(x.id);
    const h = x.heading.toUpperCase();
    if (reportFilters.location && !h.includes(reportFilters.location.toUpperCase())) return false;
    if (reportFilters.intExt && !h.startsWith(reportFilters.intExt)) return false;
    if (reportFilters.dayNight && !h.includes('- ' + reportFilters.dayNight)) return false;
    if (reportFilters.character && !x.characters.includes(reportFilters.character)) return false;
    if (reportFilters.thread && !sceneThreadIds(x.id).includes(reportFilters.thread)) return false;
    if (reportFilters.status && (m.status || 'Draft') !== reportFilters.status) return false;
    return true;
  }).map(x => ({ scene: sceneLabelOf(x.id), heading: x.heading,
    location: typeof L.locationName === 'function' ? L.locationName(x.heading) : '',
    eighths: x.eighths, characters: x.characters,
    status: sceneMetaOf(x.id).status || 'Draft' }));
}
function reportKeys(rows) {
  const keys = [];
  rows.forEach(r => Object.keys(r || {}).forEach(k => {
    if (!['id', 'sceneId', 'blockId', 'threadIds'].includes(k) && !keys.includes(k)) keys.push(k); }));
  if (keys.includes('formatEighths')) return keys.filter(k => k !== 'eighths');
  return keys;
}
function reportCell(key, v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (/eighth/i.test(key) && typeof v === 'number') return L.formatEighths(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function renderSceneReport() {
  const el = $('#sceneReportPanel'); if (!el) return;
  ensureP3(state);
  reportRows = computeSceneReport();
  const keys = reportKeys(reportRows);
  const sel = (id, label, options, val) => '<label>' + esc(label) + ' <select id="' + esc(id) + '">'
    + options.map(([v, n]) => '<option value="' + esc(v) + '"' + (val === v ? ' selected' : '') + '>'
        + esc(n) + '</option>').join('') + '</select></label>';
  const activeFilters = Object.values(reportFilters).filter(Boolean).length;
  const filtersOpen = !!(el.querySelector('details.fold') &&
    el.querySelector('details.fold').open);
  el.innerHTML = '<h2>' + esc(PT('sceneReportTitle')) + '</h2>'
    + foldHTML(PT('foldFilters') + (activeFilters ? ' · ' + activeFilters : ''),
    '<div class="filterRow">'
    + '<label>' + esc(PT('locationLabel')) + ' <input id="repLocation" value="' + esc(reportFilters.location) + '" placeholder="' + esc(PT('containsPlaceholder')) + '"></label>'
    + sel('repIntExt', 'INT/EXT', [['', PT('anyWord')], ['INT', 'INT'], ['EXT', 'EXT']], reportFilters.intExt)
    + sel('repDayNight', 'Day/Night', [['', PT('anyWord')], ['DAY', 'DAY'], ['NIGHT', 'NIGHT'],
        ['DAWN', 'DAWN'], ['DUSK', 'DUSK']], reportFilters.dayNight)
    + sel('repCharacter', PT('characterWord'), [['', PT('anyWord')],
        ...L.characterNames(state.blocks).map(c => [c, c])], reportFilters.character)
    + sel('repThread', PT('threadWord'), [['', PT('anyWord')],
        ...state.threads.map(t => [t.id, t.name])], reportFilters.thread)
    + sel('repStatus', PT('statusWord'), [['', PT('anyWord')], ['Draft', PT('statusDraft')],
        ['Revised', PT('statusRevised')], ['Locked', PT('statusLocked')]], reportFilters.status)
    + '</div>', '', filtersOpen || activeFilters > 0)
    + '<div style="color:var(--muted);font-size:12px;margin-bottom:8px">' + esc(PT('scenesMatch', { count: reportRows.length })) + '</div>'
    + (reportRows.length
      ? '<div class="reportWrap"><table><tr>' + keys.map(k => '<th>' + esc(k) + '</th>').join('') + '</tr>'
        + reportRows.map(r => '<tr>' + keys.map(k => '<td>' + esc(reportCell(k, r[k])) + '</td>').join('')
            + '</tr>').join('') + '</table></div>'
      : emptyHTML('emptySceneReport'))
    + '<div class="inspBtnRow"><button id="repCsv" class="quiet">' + esc(PT('exportCsvLabel')) + '</button>'
    + '<button id="repTxt" class="quiet">' + esc(PT('exportTxtLabel')) + '</button><button id="repPdf" class="quiet">' + esc(PT('exportPdfLabel')) + '</button></div>';
  let locTimer = null;
  $('#repLocation').addEventListener('input', e => {
    clearTimeout(locTimer);
    locTimer = setTimeout(() => {
      reportFilters.location = e.target.value; renderSceneReport();
      const inp = $('#repLocation'); if (inp) { inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length); }
    }, 450);
  });
  [['repIntExt', 'intExt'], ['repDayNight', 'dayNight'], ['repCharacter', 'character'],
   ['repThread', 'thread'], ['repStatus', 'status']].forEach(([id, key]) =>
    $('#' + id).addEventListener('change', e => { reportFilters[key] = e.target.value; renderSceneReport(); }));
  $('#repCsv').addEventListener('click', () => saveText('scene-report.csv',
    L.csv([keys, ...reportRows.map(r => keys.map(k => reportCell(k, r[k])))])));
  $('#repTxt').addEventListener('click', () => saveText('scene-report.txt',
    reportRows.map(r => keys.map(k => k + ': ' + reportCell(k, r[k])).join(' · ')).join('\n') + '\n'));
  $('#repPdf').addEventListener('click', () => {
    let html = null;
    if (typeof L.sceneReportHTML === 'function') {
      try { html = L.sceneReportHTML(reportRows); } catch (e) { html = null; }
    }
    if (!html) html = '<h2>' + esc(PT('sceneReportTitle')) + '</h2><table><tr>' + keys.map(k => '<th>' + esc(k) + '</th>').join('')
      + '</tr>' + reportRows.map(r => '<tr>' + keys.map(k => '<td>' + esc(reportCell(k, r[k]))
        + '</td>').join('') + '</tr>').join('') + '</table>';
    exportHtmlPdf(html, L.sanitizeFilename(state.title, 'screenplay') + '-scene-report.pdf');
  });
}

/* ================= P3: analytics — arc, readability, Bechdel ================= */
function arcData() {
  const sc = scenes();
  if (typeof L.arcMatrix === 'function') {
    try {
      const r = L.arcMatrix(state);
      if (r && Array.isArray(r.threads) && Array.isArray(r.matrix))
        return { threads: r.threads, scenes: (r.scenes && r.scenes.length ? r.scenes : sc), matrix: r.matrix };
      if (r && Array.isArray(r.rows))
        return { threads: r.rows.map(x => x.thread || x), scenes: sc,
          matrix: r.rows.map(x => x.cells || x.scenes || []) };
    } catch (e) { /* manual fallback */ }
  }
  return { threads: state.threads || [], scenes: sc,
    matrix: (state.threads || []).map(t => sc.map(x => sceneThreadIds(x.id).includes(t.id))) };
}
function arcHTML() {
  const { threads, scenes: sc, matrix } = arcData();
  if (!threads.length)
    return '<p style="color:var(--muted)">' + esc(PT('noThreadsArc')) + '</p>';
  if (!sc.length) return '<p style="color:var(--muted)">' + esc(PT('noScenesShort')) + '</p>';
  return '<div class="arcWrap"><table><tr><th>' + esc(PT('threadWordCap')) + '</th>'
    + sc.map(x => '<th title="' + esc(x.heading) + '">' + esc(sceneLabelOf(x.id)) + '</th>').join('')
    + '<th>' + esc(PT('scenesWord')) + '</th></tr>'
    + threads.map((t, ti) => '<tr><td><span class="threadDots"><i style="background:'
        + safeColor(t.color) + '"></i></span> ' + esc(t.name) + '</td>'
        + sc.map((x, si) => {
            const on = !!(matrix[ti] && matrix[ti][si]);
            return '<td class="arcCell' + (on ? ' on' : '') + '" tabindex="0" role="button" aria-pressed="' + on +
              '" aria-label="' + esc(t.name) + ' · ' + esc(sceneLabelOf(x.id)) + '" data-arc-thread="' + esc(t.id)
              + '" data-arc-scene="' + esc(x.id) + '" title="' + esc(PT(on ? 'clickRemoveFrom' : 'clickAddTo', { name: t.name })) + '" style="color:' + (on ? safeColor(t.color) : 'var(--muted)')
              + '">' + (on ? '●' : '·') + '</td>'; }).join('')
        + '<td>' + sc.filter((x, si) => matrix[ti] && matrix[ti][si]).length + '</td></tr>').join('')
    + '</table></div>';
}
function jumpToBlock(blockId) {
  if (!blockId || !state.blocks.some(b => b.id === blockId)) return;
  switchView('editor'); renderEditor(blockId);
  const ta = document.querySelector('textarea.blk[data-id="' + selAttr(blockId) + '"]');
  if (ta) ta.scrollIntoView({ block: 'center' });
}
function readabilityHTML() {
  if (typeof L.readabilityReport !== 'function')
    return '<p style="color:var(--muted)">' + esc(PT('readabilityUnavailable')) + '</p>';
  let r;
  try { r = L.readabilityReport(state.blocks); } catch (e) {
    return '<p style="color:var(--muted)">' + esc(PT('readabilityFailed', { msg: e.message })) + '</p>'; }
  if (!r || typeof r !== 'object') return '<p style="color:var(--muted)">' + esc(PT('nothingAnalyse')) + '</p>';
  const pretty = k => k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
  let html = '';
  const nums = Object.entries(r).filter(([, v]) => typeof v === 'number');
  if (nums.length) html += '<div class="statRow">' + nums.slice(0, 8).map(([k, v]) =>
    '<div class="stat"><b>' + (/share|ratio/i.test(k) && v <= 1 ? Math.round(v * 100) + '%'
      : (Number.isInteger(v) ? v : Math.round(v * 100) / 100))
    + '</b><span>' + esc(pretty(k)) + '</span></div>').join('') + '</div>';
  if (r.adverbs && typeof r.adverbs === 'object') {
    html += '<h4 style="margin:16px 0 6px">' + esc(PT('adverbsLabel')) + ' (' + (r.adverbs.count || 0)
      + (r.adverbs.per1000 != null ? ' · ' + r.adverbs.per1000 + ' ' + esc(PT('per1000')) : '') + ')</h4>'
      + ((r.adverbs.examples || []).slice(0, 30).map(x =>
          '<span class="chip">' + esc(typeof x === 'object' ? (x.word + (x.count ? ' ×' + x.count : '')) : x)
          + '</span>').join('') || '<span style="color:var(--muted)">' + esc(PT('noneFlagged')) + '</span>');
  }
  Object.entries(r).forEach(([k, v]) => {
    if (!Array.isArray(v) || !v.length) return;
    html += '<h4 style="margin:16px 0 6px">' + esc(pretty(k)) + ' (' + v.length + ')</h4>';
    html += v.slice(0, 30).map(item => {
      if (item && typeof item === 'object') {
        const blockId = item.blockId || item.id;
        const label = item.speaker || item.character || item.word || item.phrase || item.text || '';
        const detail = [item.words != null ? PT('wordsCount', { count: item.words }) : '',
          item.count != null ? '×' + item.count : '',
          item.text && item.speaker ? String(item.text).slice(0, 120) : '']
          .filter(Boolean).join(' · ');
        return '<div class="readRow"><span class="grow"><b>' + esc(String(label).slice(0, 90)) + '</b>'
          + (detail ? ' <span style="color:var(--muted)">' + esc(detail) + '</span>' : '') + '</span>'
          + (blockId && state.blocks.some(b => b.id === blockId)
              ? '<button data-jump="' + esc(blockId) + '">' + esc(PT('jumpTo')) + '</button>' : '') + '</div>';
      }
      return '<span class="chip">' + esc(String(item)) + '</span>';
    }).join('');
  });
  return html || '<p style="color:var(--muted)">' + esc(PT('nothingFlaggedClean')) + '</p>';
}
function bechdelRows() {
  const sc = scenes();
  let rows = null;
  if (typeof L.bechdelReport === 'function') {
    try {
      const r = L.bechdelReport(state);
      rows = Array.isArray(r) ? r : (r && Array.isArray(r.scenes) ? r.scenes : null);
    } catch (e) { rows = null; }
  }
  const bible = ensureBible();
  return sc.map(x => {
    const fromLogic = rows ? rows.find(r => (r.sceneId || r.id) === x.id) : null;
    const women = (fromLogic && Array.isArray(fromLogic.women)) ? fromLogic.women
      : x.characters.filter(name => /woman|female/i.test((bible.characters[name] || {}).gender || ''));
    const saved = (state.bechdel || {})[x.id] || {};
    const pick = (key, dflt) => saved[key] != null ? !!saved[key]
      : (fromLogic && fromLogic.manual && fromLogic.manual[key] != null ? !!fromLogic.manual[key]
      : (fromLogic && fromLogic.suggested && fromLogic.suggested[key] != null ? !!fromLogic.suggested[key]
      : (fromLogic && fromLogic[key] != null ? !!fromLogic[key] : dflt)));
    return { scene: x, women,
      twoWomen: pick('twoWomen', women.length >= 2),
      talk: pick('talk', false),
      notAboutMan: pick('notAboutMan', false) };
  });
}
function bechdelHTML() {
  const rows = bechdelRows();
  if (!rows.length) return '<p style="color:var(--muted)">' + esc(PT('noScenesShort')) + '</p>';
  const passed = rows.filter(r => r.twoWomen && r.talk && r.notAboutMan).length;
  return '<p style="color:var(--muted);margin:0 0 8px">' + esc(PT('bechdelNote')) + ' '
    + '<button id="bechdelBible">' + esc(PT('openBible')) + '</button> '
    + '<b>' + esc(PT('scenesPass', { passed, total: rows.length })) + '</b></p>'
    + rows.map(r => {
        const pass = r.twoWomen && r.talk && r.notAboutMan;
        const box = (key, label) => '<label><input type="checkbox" data-bechdel="' + esc(r.scene.id)
          + '" data-bechdel-key="' + esc(key) + '"' + (r[key] ? ' checked' : '') + '> ' + esc(label) + '</label>';
        return '<div class="bechRow"><span class="grow"><b>' + esc(sceneLabelOf(r.scene.id)) + '. '
          + esc(r.scene.heading) + '</b><small>' + esc(PT('womenInScene')) + ' '
          + esc(r.women.join(', ') || PT('noneDetected')) + '</small></span>'
          + box('twoWomen', PT('twoWomen')) + box('talk', PT('theyTalk'))
          + box('notAboutMan', PT('notAboutMan'))
          + '<span class="passTag ' + (pass ? 'yes' : 'no') + '">' + (pass ? esc(PT('passWord')) : '—') + '</span></div>';
      }).join('');
}
function renderAnalyticsP3() {
  const el = $('#analyticsP3'); if (!el) return;
  ensureP3(state);
  el.innerHTML = '<h3 style="margin-top:26px">' + esc(PT('arcTitle')) + '</h3>' + arcHTML()
    + '<h3 id="anchor-readability" style="margin-top:26px">' + esc(PT('readabilityTitle')) + '</h3>' + readabilityHTML()
    + '<h3 id="anchor-bechdel" style="margin-top:26px">' + esc(PT('bechdelTitle')) + '</h3>' + bechdelHTML();
  el.querySelectorAll('[data-arc-thread]').forEach(cell => {
    cell.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cell.click(); } });
    cell.addEventListener('click', () => {
    const sceneId = cell.dataset.arcScene, threadId = cell.dataset.arcThread;
    pushUndo(true);
    const m = sceneMetaEntry(sceneId);
    if (!Array.isArray(m.threads)) m.threads = [];
    m.threads = m.threads.includes(threadId)
      ? m.threads.filter(id => id !== threadId) : [...m.threads, threadId];
    markDirty(); renderAnalyticsP3(); renderNavigator();
    });
  });
  el.querySelectorAll('[data-jump]').forEach(b =>
    b.addEventListener('click', () => jumpToBlock(b.dataset.jump)));
  const bb = $('#bechdelBible');
  if (bb) bb.addEventListener('click', () => switchView('bible'));
  el.querySelectorAll('[data-bechdel]').forEach(cb => cb.addEventListener('change', () => {
    pushUndo(true);
    const sceneId = cb.dataset.bechdel;
    // Save ONLY the toggled key: freezing all three suggested values
    // stopped the other two tracking bible/dialogue changes forever.
    const cur = Object.assign({}, state.bechdel[sceneId] || {});
    cur[cb.dataset.bechdelKey] = cb.checked;
    state.bechdel[sceneId] = cur;
    markDirty(); renderAnalyticsP3();
  }));
}

/* ================= P3: thesaurus ================= */
let thesaurusTarget = null;
function openThesaurus() {
  const ta = document.activeElement;
  if (!ta || !ta.classList || !ta.classList.contains('blk')) {
    toast(PT('thesaurusSelectFirst'), true);
    return;
  }
  const block = state.blocks.find(b => b.id === ta.dataset.id);
  if (!block) return;
  let start = ta.selectionStart || 0, end = ta.selectionEnd || 0;
  if (start === end) { // expand to the word at the caret
    const v = ta.value;
    while (start > 0 && /[\w'-]/.test(v[start - 1])) start--;
    while (end < v.length && /[\w'-]/.test(v[end])) end++;
  }
  const word = ta.value.slice(start, end).trim();
  if (!word || /\s/.test(word)) { toast(PT('thesaurusSingleWord'), true); return; }
  const segStart = +ta.dataset.start || 0;
  thesaurusTarget = { blockId: block.id, start: segStart + start, end: segStart + end, word };
  let syns = [];
  if (typeof L.thesaurusLookup === 'function') {
    try {
      const r = L.thesaurusLookup(word.toLowerCase());
      syns = Array.isArray(r) ? r : (r && Array.isArray(r.synonyms) ? r.synonyms : []);
    } catch (e) { syns = []; }
  }
  syns = syns.map(x => (x && typeof x === 'object') ? (x.word || x.synonym || '') : String(x)).filter(Boolean);
  const note = L.THESAURUS_NOTE
    || 'Built-in mini-thesaurus: coverage is limited to common screenwriting vocabulary, not a full dictionary.';
  openDocModal('<h2>' + esc(PT('thesaurusTitle', { word })) + '</h2>'
    + '<p style="color:var(--muted)">' + esc(note) + '</p>'
    + (syns.length
      ? '<div class="synList">' + syns.map(syn =>
          '<button data-syn="' + esc(syn) + '">' + esc(syn) + '</button>').join('') + '</div>'
        + '<p style="color:var(--muted);font-size:12px">' + esc(PT('clickSynonym')) + '</p>'
      : '<p>' + esc(PT('noSynonyms', { word })) + '</p>')
    + '<div class="docBtns"><button id="thesClose">' + esc(PT('closeLabel')) + '</button></div>');
  $('#thesClose').addEventListener('click', closeDocModal);
  document.querySelectorAll('button[data-syn]').forEach(b => b.addEventListener('click', () => {
    const t = thesaurusTarget; if (!t) return;
    const blk = state.blocks.find(x => x.id === t.blockId); if (!blk) return;
    let syn = b.dataset.syn;
    if (/^[A-Z][a-z]/.test(t.word)) syn = syn.charAt(0).toUpperCase() + syn.slice(1);
    if (/^[A-Z]{2,}$/.test(t.word)) syn = syn.toUpperCase();
    pushUndo(true);
    blk.text = blk.text.slice(0, t.start) + syn + blk.text.slice(t.end);
    markDirty(); closeDocModal(); renderEditor(blk.id, t.start + syn.length);
    toast(PT('thesaurusReplaced', { word: t.word, syn }));
  }));
}

/* ================= P3: export DOCX / RTF / all formats ================= */
function bytesFromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function base64FromBytes(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK)
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}
async function exportDocx(src, sceneNums) {
  if (typeof L.toDOCX !== 'function') { toast(PT('docxUnavailable'), true); return; }
  try {
    const bytes = L.toDOCX(src || state, { sceneNumbers: sceneNums == null ? showSceneNumbers : sceneNums, sceneLabels: sceneLabelsMap(),
      watermark: src && src.settings && src.settings.watermarkOn
        ? src.settings.watermarkText : '',
      pageSize: src && src.settings ? src.settings.pageSize : settings().pageSize,
      includeComments: !!settings().includeCommentsPdf, showChanges: !!settings().showChangesPdf });
    const name = L.sanitizeFilename(state.title, 'screenplay') + '.docx';
    if (window.api && window.api.saveBinary) {
      const p = await window.api.saveBinary({ defaultName: name,
        base64: base64FromBytes(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
        filters: [{ name: 'Word document', extensions: ['docx'] }, { name: 'All Files', extensions: ['*'] }] });
      if (p) { toast(PT('docxSaved', { path: p })); $('#savedNote').textContent = PT('docxSaved', { path: p }); }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes],
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { toast(PT('errGeneric', { what: 'DOCX', msg: e.message }), true); }
}
function exportRtf(src, sceneNums) {
  if (typeof L.toRTF !== 'function') { toast(PT('rtfUnavailable'), true); return; }
  try { saveText(L.sanitizeFilename(state.title, 'screenplay') + '.rtf', L.toRTF(src || state, { sceneNumbers: sceneNums == null ? showSceneNumbers : sceneNums,
      sceneLabels: sceneLabelsMap(),
      watermark: src && src.settings && src.settings.watermarkOn
        ? src.settings.watermarkText : '',
      pageSize: src && src.settings ? src.settings.pageSize : settings().pageSize,
      includeComments: !!settings().includeCommentsPdf,
      showChanges: !!settings().showChangesPdf })); }
  catch (e) { toast(PT('errGeneric', { what: 'RTF', msg: e.message }), true); }
}
/* v2.4.0 custom Export dialog: title page editing + format + options */
let exportChoice = { format: 'pdf', titlePage: true };
function exportStateClone(includeTitle, opts) {
  // Always a clone: export options (page size, revision, watermark)
  // must never mutate the live project.
  const c = JSON.parse(JSON.stringify(state));
  if (!includeTitle) {
    c.title = ''; c.author = '';
    c.titlePage = { contact: '', draftDate: '', copyright: '' };
  }
  opts = opts || {};
  if (!c.settings) c.settings = {};
  if (opts.pageSize) c.settings.pageSize = opts.pageSize;
  if (opts.watermark != null) {
    c.settings.watermarkOn = !!opts.watermark;
    if (opts.watermark) c.settings.watermarkText = opts.watermark;
  }
  if (opts.revision != null) {
    if (!c.revision) c.revision = {};
    c.revision.enabled = !!opts.revision;
  }
  return c;
}
async function shareScenaristProject(src) {
  ensureProjectId(state);
  // Shared bundle: strip machine state (sync folder, collab identity,
  // writer snippets, update feed, language) like the sync payload.
  const shared = qaSyncPayload(src || state);
  const bundle = L.createScenaristBundle(shared, { appVersion: APP_VERSION });
  const name = L.sanitizeFilename(state.title, 'screenplay') + '.scenarist';
  if (window.api && window.api.saveBinary) {
    const p = await window.api.saveBinary({ defaultName: name,
      base64: base64FromBytes(bundle.bytes),
      filters: [{ name: 'Scenarist project', extensions: ['scenarist'] }] });
    if (p) toast(PT('scenaristShared', { path: p }));
    return p;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bundle.bytes],
    { type: 'application/vnd.scenarist.project+zip' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return name;
}
function openExportModal() {
  const tp = state.titlePage || {};
  const st = settings();
  const formats = [
    ['pdf', 'PDF', 'pdf'], ['fountain', 'Fountain', 'fountain'],
    ['fdx', 'Final Draft (.fdx)', 'fdx'], ['docx', 'Word (.docx)', 'docx'],
    ['rtf', 'RTF', 'rtf'], ['txt', PT('plainTextLabel'), 'txt'],
    ['html', PT('htmlLabel'), 'html'],
    ['json', PT('projectBackupLabel'), 'json'],
    ['scenarist', PT('scenaristProjectLabel'), 'scenarist']];
  const field = (id, label, val, ph) => '<label for="' + id + '">' + esc(label) +
    '</label><input id="' + id + '" value="' + esc(val || '') + '"' +
    (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>';
  openDocModal('<h2>' + esc(PT('exportTitle',
      { title: state.title || STR('untitled') })) + '</h2>'
    + '<div class="exportGrid"><div class="exportCol"><h3>' +
      esc(PT('titlePageLabel')) + '</h3>'
    + field('exTitle', PT('titleWord'), state.title)
    + field('exAuthor', PT('writtenByLabel'), state.author,
        PT('yourNamePlaceholder'))
    + field('exContact', PT('contactLabel'), tp.contact,
        PT('contactPlaceholder'))
    + field('exDate', PT('draftDateLabel'), tp.draftDate,
        PT('draftDatePlaceholder'))
    + field('exCopy', PT('copyrightLabel'), tp.copyright,
        PT('copyrightPlaceholder'))
    + '<label class="exportCheck"><input type="checkbox" id="exTitlePage"' +
      (exportChoice.titlePage ? ' checked' : '') + '> ' +
      esc(PT('includeTitlePageLabel')) + '</label></div>'
    + '<div class="exportCol"><h3>' + esc(PT('exportFormatLabel')) + '</h3>'
    + '<div class="exportFormats" role="radiogroup" aria-label="' +
      esc(PT('exportFormatLabel')) + '">'
    + formats.map(f => '<button type="button" role="radio" aria-checked="' +
        (exportChoice.format === f[0]) + '" data-export-format="' + f[0] +
        '" class="' + (exportChoice.format === f[0] ? 'sel' : '') + '">' +
        esc(f[1]) + '</button>').join('')
    + '</div>'
    + '<label class="exportCheck"><input type="checkbox" id="exSceneNums"' +
      (showSceneNumbers ? ' checked' : '') + '> ' +
      esc(PT('showSceneNumbersLabel')) + '</label>'
    + '<label class="exportCheck"><input type="checkbox" id="exWatermark"' +
      (st.watermarkOn ? ' checked' : '') + '> ' +
      esc(PT('watermarkOnLabel')) + '</label>'
    + field('exWatermarkText', PT('watermarkTextLabel'),
        st.watermarkText || 'CONFIDENTIAL')
    + '<label class="exportCheck"><input type="checkbox" id="exRevision"' +
      (state.revision && state.revision.enabled ? ' checked' : '') + '> ' +
      esc(PT('revisionModeLabel')) +
      (state.revision && state.revision.color
        ? ' (' + esc(state.revision.color) + ')' : '') + '</label>'
    + '<label for="exPageSize">' + esc(PT('pageSizeLabel')) +
      '</label><select id="exPageSize"><option value="Letter"' +
      (st.pageSize !== 'A4' ? ' selected' : '') +
      '>US Letter</option><option value="A4"' +
      (st.pageSize === 'A4' ? ' selected' : '') + '>A4</option></select>'
    + '<p class="exportSummary" id="exSummary"></p>'
    + '</div></div>'
    + '<div class="docBtns"><button id="exportGo" class="primary">' +
      esc(PT('exportNowLabel')) + '</button>'
    + '<button id="exportClose">' + esc(PT('closeLabel')) + '</button></div>');
  const extOf = () => (formats.find(f => f[0] === exportChoice.format) ||
    formats[0])[2];
  const summary = () => {
    const base = L.sanitizeFilename($('#exTitle').value || state.title,
      'screenplay');
    $('#exSummary').textContent = PT('exportSummaryLabel') + ': ' +
      PT('exportPagesScenes', {
        pages: pagination ? pagination.pageCount
          : L.totalPages(state.blocks),
        scenes: scenes().length, file: base + '.' + extOf() });
  };
  document.querySelectorAll('[data-export-format]').forEach(b =>
    b.addEventListener('click', () => {
      exportChoice.format = b.dataset.exportFormat;
      document.querySelectorAll('[data-export-format]').forEach(x => {
        x.classList.toggle('sel', x === b);
        x.setAttribute('aria-checked', String(x === b)); });
      summary();
    }));
  ['exTitle', 'exAuthor', 'exContact', 'exDate', 'exCopy']
    .forEach(id => $('#' + id).addEventListener('input', summary));
  summary();
  $('#exportClose').addEventListener('click', closeDocModal);
  $('#exportGo').addEventListener('click', () => {
    // Title page edits are real project edits, saved before exporting.
    state.title = $('#exTitle').value;
    state.author = $('#exAuthor').value;
    state.titlePage = Object.assign({}, state.titlePage, {
      contact: $('#exContact').value, draftDate: $('#exDate').value,
      copyright: $('#exCopy').value });
    exportChoice.titlePage = $('#exTitlePage').checked;
    const sceneNums = $('#exSceneNums').checked;
    const watermark = $('#exWatermark').checked
      ? ($('#exWatermarkText').value || 'CONFIDENTIAL') : '';
    const pageSize = $('#exPageSize').value;
    const revisionOn = $('#exRevision').checked;
    markDirty(); renderStats(); syncDocState();
    const kind = exportChoice.format;
    const base = L.sanitizeFilename(state.title, 'screenplay');
    const src = exportStateClone(exportChoice.titlePage,
      { pageSize, watermark, revision: revisionOn });
    closeDocModal();
    if (kind === 'pdf') exportPdf({ pageSize, print: {
      titlePage: exportChoice.titlePage, sceneNumbers: sceneNums,
      watermark, pageSize } });
    else if (kind === 'fountain') saveText(base + '.fountain',
      L.toFountain(src, { sceneNumbers: sceneNums,
        sceneLabels: sceneLabelsMap(), watermark }));
    else if (kind === 'fdx') saveText(base + '.fdx',
      L.toFDX(src, { sceneNumbers: sceneNums,
        sceneLabels: sceneLabelsMap(), watermark, pageSize }));
    else if (kind === 'docx') exportDocx(src, sceneNums);
    else if (kind === 'rtf') exportRtf(src, sceneNums);
    else if (kind === 'txt') saveText(base + '.txt',
      L.toFountain(src, { sceneNumbers: sceneNums,
        sceneLabels: sceneLabelsMap() }));
    else if (kind === 'html') saveText(base + '.html',
      '<!DOCTYPE html><html lang="' + lang() + '"><head><meta charset="utf-8">'
      + '<title>' + esc(state.title || 'Screenplay') + '</title></head><body>'
      + printBody({ titlePage: exportChoice.titlePage,
          sceneNumbers: sceneNums, watermark, pageSize })
      + '</body></html>');
    else if (kind === 'json')
      saveText(base + '.json', JSON.stringify(src, null, 2));
    else if (kind === 'scenarist') shareScenaristProject(src);
  });
}

syncTrackBtn();
/* Drag-and-drop a project file anywhere onto the window (.scenarist bundle,
   Fountain, FDX, JSON...). Board-card image drops stopPropagation locally. */
window.addEventListener('dragover', e => { if (e.dataTransfer &&
  [...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', async e => {
  const files = e.dataTransfer && e.dataTransfer.files
    ? [...e.dataTransfer.files] : [];
  const f = files[0];
  if (!f || !/\.(scenarist|fountain|fdx|txt|json|highland|celtx|fadein|html)$/i.test(f.name)) return;
  e.preventDefault();
  if (files.length > 1)
    toast(lang() === 'ro'
      ? 'Se deschide doar primul fișier; celelalte ' + (files.length - 1) + ' sunt ignorate.'
      : 'Only the first file opens; the other ' + (files.length - 1) + ' are ignored.', true);
  if (f.size > 64 * 1024 * 1024) {
    toast(lang() === 'ro' ? 'Fișier prea mare pentru import (max 64 MB).'
      : 'File too large to import (max 64 MB).', true);
    return;
  }
  if (!(await confirmDiscard())) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  const binary = /\.(scenarist|highland|celtx|fadein|html)$/i.test(f.name);
  openFrom({ path: f.name, fromDrop: true,
    content: binary ? '' : qaDecodeTextBytes(buf),
    base64: binary ? base64FromBytes(buf) : '' });
});

renderEditor(); setZoom(zoom); syncDocState(); syncTypewriterBtn();
/* Icon-only dynamic buttons (× / x deletes) get an accessible name. */
(function labelIconButtons() {
  const label = root => {
    const btns = root.tagName === 'BUTTON' ? [root] : [...root.querySelectorAll('button')];
    btns.forEach(b => {
      if (b.getAttribute('aria-label')) return;
      const t = b.textContent.trim();
      if (t === '×' || t === 'x') b.setAttribute('aria-label', PT('deleteLabel'));
      else if (t === '+') b.setAttribute('aria-label', PT('zoomInLabel'));
      else if (t === '-') b.setAttribute('aria-label', PT('zoomOutLabel'));
    });
  };
  label(document.body);
  new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType === 1) label(n.querySelectorAll ? n : document.body);
  }))).observe(document.body, { childList: true, subtree: true });
})();
if (window.api && window.api.addDictionaryWord)
  (state.dictionary || []).forEach(w => window.api.addDictionaryWord(w));
if (recoveredFromBackup) toast(PT('recoveredBackup'), true);
else if (dirty) toast(PT('recovered'));

/* ================= P4 v1.3.0: templates, i18n, budget, call sheets,
   sync folder, LAN collaboration, auto-update ================= */
const p4Ensured = new WeakSet();
function ensureP4(st) {
  ensureP3(st);
  ensureProjectId(st);
  if (p4Ensured.has(st) && st.budget && st.callSheets && st.director &&
      st.sync && st.collab && st.settings &&
      ['en','ro'].includes(st.settings.language)) return st;
  const n = L.normalizeState(st);
  st.projectId = n.projectId; // identity survives the field merge below
  st.templateId = n.templateId; st.budget = n.budget; st.callSheets = n.callSheets;
  st.director = n.director;
  st.sync = n.sync; st.collab = n.collab;
  st.settings = Object.assign({}, st.settings || {}, n.settings); // normalized wins over raw
  if (!['en','ro'].includes(st.settings.language)) st.settings.language = 'en';
  p4Ensured.add(st);
  return st;
}
ensureP4(state);
const lang = () => (settings().language === 'ro' ? 'ro' : 'en');
const T = (key, vars) => L.t(lang(), key, vars);
const moneyFmt = (n, cur) => (Number(n) || 0).toLocaleString(lang() === 'ro' ? 'ro-RO' : 'en-US',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' +
  (/^[A-Z]{3}$/.test(cur || state.budget.currency || '') ? (cur || state.budget.currency) : 'RON');

/* ---- i18n: static shell via data-i18n keys, applied in BOTH languages ----
   No substring replacement: switching back to English restores every string,
   and user text (Profiles, "Day out of days", instead…) is never rewritten. */
function applyI18nToDom(root) {
  if (!root) return;
  const scope = root.querySelectorAll ? root : document;
  const all = sel => {
    const list = [...scope.querySelectorAll(sel)];
    if (scope.matches && scope.matches(sel)) list.unshift(scope);
    return list;
  };
  all('[data-i18n]').forEach(el => { el.textContent = STR(el.dataset.i18n); });
  all('[data-i18n-html]').forEach(el => { el.innerHTML = STR(el.dataset.i18nHtml); });
  all('[data-i18n-placeholder]').forEach(el => { el.placeholder = STR(el.dataset.i18nPlaceholder); });
  all('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', STR(el.dataset.i18nAria)); });
  all('[data-i18n-title]').forEach(el => { el.title = STR(el.dataset.i18nTitle); });
  const navT = document.querySelector('#navToggle');
  if (navT) { const collapsed = document.body.classList.contains('nav-collapsed');
    const label = PT(collapsed ? 'expandNavigator' : 'collapseNavigator');
    navT.setAttribute('aria-label', label); navT.title = label + ' (Ctrl+B)'; }
}
function applyLanguage() {
  const l = lang(); document.documentElement.lang = l;
  document.querySelectorAll('#modes button').forEach(b => {
    const def = L.UI_MODES.find(m => m.id === b.dataset.mode);
    const lbl = b.querySelector('.btnLabel');
    if (def && lbl) lbl.textContent = T(def.labelKey);
  });
  applyI18nToDom(document.body);
  const sub = $('#subnav'); if (sub) sub.setAttribute('aria-label', PT('sectionLabel'));
  const add = $('#addScene');
  if (add) { const lbl = add.querySelector('.btnLabel');
    if (lbl) lbl.textContent = PT('newSceneLabel'); else add.textContent = PT('newSceneLabel'); }
  const navT = $('#navToggle');
  if (navT) { const collapsed = document.body.classList.contains('nav-collapsed');
    navT.setAttribute('aria-label', PT(collapsed ? 'expandNavigator' : 'collapseNavigator'));
    navT.title = PT(collapsed ? 'expandNavigator' : 'collapseNavigator') + ' (Ctrl+B)'; }
  document.querySelectorAll('textarea.blk').forEach(ta => {
    const b = state.blocks.find(x => x.id === ta.dataset.id);
    if (b) ta.setAttribute('aria-label', elementLabel(b.kind));
  });
  updateModeUI(); renderStats(); updatePageNote();
  renderNavigator(); renderInspector();
  if (currentView !== 'editor') switchView(currentView, currentAnchor);
  if ($('#welcomeCard')) renderWelcome();
  if ($('#startScreen') && !$('#startScreen').hidden) renderStartScreen();
  if (typeof renderWorkflow === 'function') renderWorkflow(true);
  if (!$('#overflowMenu').hidden) renderOverflowMenu();
  if (!$('#settingsPop').hidden) renderSettingsPop();
  if (!$('#elementPicker').hidden) renderElementPicker();
  if (!$('#snippetPicker').hidden) renderSnippetPicker();
}
function setLanguage(l) {
  // Preserve uncommitted drafts across the rerender applyLanguage does:
  // call-sheet form into state (budget drafts are live-synced on input),
  // plus a shot field being edited when the language flips.
  try { if (harvestCallSheetForm()) markDirty(); } catch (e) {}
  try {
    const ae = document.activeElement;
    if (ae && ae.dataset && ae.dataset.shotField && ae.dataset.shotId) {
      const sh = state.shots.find(x => x.id === ae.dataset.shotId);
      if (sh && String(sh[ae.dataset.shotField] == null ? '' : sh[ae.dataset.shotField]) !== ae.value) {
        pushUndo(true); L.updateShotField(sh, ae.dataset.shotField, ae.value);
        boardSyncLinked(); markDirty();
      }
    }
  } catch (e) {}
  const nextLang = l === 'ro' ? 'ro' : 'en';
  if (settings().language === nextLang && !dirty) { /* still re-apply */ }
  settings().language = nextLang;
  if (window.api && window.api.setLanguage) window.api.setLanguage(settings().language);
  try { localStorage.setItem('scenarist-lang', settings().language); } catch (e) {}
  // Language is a machine preference, not a project edit: no dirty flag,
  // no sync/share payload change. Autosave still records the mirror.
  persist(); applyLanguage();
  toast(settings().language === 'ro' ? 'Limba interfeței: română.' : 'UI language: English.');
}
try { const savedLang = localStorage.getItem('scenarist-lang');
  if (savedLang === 'ro' || savedLang === 'en')
    state.settings.language = savedLang; } catch (e) {}

/* ---- templates ---- */
async function newFromTemplate(id) {
  if (!(await confirmDiscard())) return;
  if (typeof preserveCurrentToLibrary === 'function' &&
      preserveCurrentToLibrary() === false) return; // library save failed
  clearUndoHistory();
  const keepLang = lang(), keepWriter = ensureWriter(state);
  state = L.templateState(id, { author: '' }); // blank: Your Name placeholder
  stateRev++; // replacement: preserve/memo caches must not leak across
  state.writer = keepWriter;
  state.settings.language = keepLang; ensureP4(state); ensureWriter(state);
  applyMachineLanguageToState();
  currentPath = null; selSceneId = null; dirty = false;
  setCurrentLibraryId(null);
  $('#titleInput').value = state.title;
  switchView('editor'); renderEditor(); renderNavigator(); renderInspector(); syncDocState(); persistNow(); applyLanguage();
  toast(T('newFromTemplate') + ': ' + T('tpl_' + id.replace('-','_')));
}
function openTemplatesModal() {
  const cards = L.TEMPLATES.map(tpl =>
    '<div class="p4Card"><h3>' + esc(T('tpl_' + tpl.id.replace('-','_'))) + '</h3><p>' +
    esc(T('tpl_' + tpl.id.replace('-','_') + '_desc')) + '</p><p class="tplMeta">' +
    esc(tpl.pageSize) + ' · ' + tpl.linesPerPage + ' lines/page · dialogue ' + tpl.widths.dialogue +
    'ch · ' + esc(tpl.acts.join(' → ')) + '</p><button class="primary" data-tpl="' + esc(tpl.id) + '">' +
    esc(T('newFromTemplate')) + '</button></div>').join('');
  openDocModal('<h2>' + esc(T('chooseTemplate')) + '</h2><div class="p4Grid">' + cards + '</div>' +
    '<div class="docBtns"><button id="tplClose">' + esc(T('close')) + '</button></div>');
  $('#tplClose').addEventListener('click', closeDocModal);
  document.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => {
    closeDocModal(); newFromTemplate(b.dataset.tpl); }));
}

/* ---- budget ---- */
/* Typed-but-unsubmitted budget forms survive rerenders (delete item,
   language switch, currency apply) instead of being wiped. */
let budgetDraft = null, budgetSettingsDraft = null;
function renderBudget() {
  ensureP4(state);
  const b = state.budget, totals = L.budgetTotals(b);
  const draft = budgetDraft || { account: '', category: 'crew', name: '',
    qty: '1', rate: '0', unit: 'flat', notes: '' };
  const sDraft = budgetSettingsDraft || { currency: b.currency,
    EUR: b.rates.EUR, USD: b.rates.USD };
  const catOpts = sel => L.BUDGET_CATEGORIES.map(c =>
    '<option value="' + esc(c.id) + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('');
  const rows = b.items.map(it =>
    '<tr><td>' + esc(it.account) + '</td><td>' + esc((L.BUDGET_CATEGORIES.find(c => c.id === it.category) || {}).label || it.category) +
    '</td><td>' + esc(it.name) + '</td><td>' + esc(it.qty) + '</td><td>' + esc(moneyFmt(it.rate)) + '</td><td>' +
    esc(it.unit) + '</td><td><b>' + esc(moneyFmt(it.qty * it.rate)) + '</b></td><td>' +
    (it.aboveLine ? T('aboveLine') : T('belowLine')) +
    '</td><td><button class="del" data-budget-del="' + esc(it.id) + '" aria-label="' + esc(PT('deleteLabel')) + '">×</button></td></tr>').join('');
  $('#budget').innerHTML =
    '<h2>' + esc(T('budget')) + ' — ' + esc(state.title || T('untitled')) + '</h2>' +
    '<div class="p4Row"><span class="p4Total">' + esc(moneyFmt(totals.total)) + '</span>' +
    '<span>' + esc(T('aboveLine')) + ': <b>' + esc(moneyFmt(totals.aboveLine)) + '</b></span>' +
    '<span>' + esc(T('belowLine')) + ': <b>' + esc(moneyFmt(totals.belowLine)) + '</b></span>' +
    '<span>' + esc(T('convertedTotal')) + ': ' +
    Object.entries(totals.converted).map(([c, v]) => esc(moneyFmt(v, c))).join(' · ') + '</span></div>' +
    foldHTML(PT('foldCurrency'), '<form id="budgetSettings" class="p4Form">' +
    '<label for="bgCurrency">' + esc(T('currency')) + '<select id="bgCurrency">' +
    ['RON','EUR','USD'].map(c => '<option' + (c === sDraft.currency ? ' selected' : '') + '>' + c + '</option>').join('') + '</select></label>' +
    ['EUR','USD'].map(c => '<label>1 ' + esc(c) + ' = ? RON<input id="bgRate' + esc(c) + '" type="number" step="0.01" min="0" value="' + esc(sDraft[c]) + '"></label>').join('') +
    '<button>' + esc(T('apply')) + '</button></form>', '', false, 'budget-currency') +
    foldHTML(T('addBudgetItem'), '<form id="budgetForm" class="p4Form">' +
    '<label for="bgAccount">' + esc(T('account')) + '<input id="bgAccount" placeholder="1000" value="' + esc(draft.account) + '"></label>' +
    '<label for="bgCategory">' + esc(T('category')) + '<select id="bgCategory">' + catOpts(draft.category) + '</select></label>' +
    '<label for="bgName">' + esc(T('name')) + '<input id="bgName" required placeholder="' + esc(PT('cameraRentalPlaceholder')) + '" value="' + esc(draft.name) + '"></label>' +
    '<label for="bgQty">' + esc(T('quantity')) + '<input id="bgQty" type="number" step="any" min="0" value="' + esc(draft.qty) + '"></label>' +
    '<label for="bgRate">' + esc(T('rate')) + '<input id="bgRate" type="number" step="any" min="0" value="' + esc(draft.rate) + '"></label>' +
    '<label for="bgUnit">' + esc(T('unit')) + '<input id="bgUnit" value="' + esc(draft.unit) + '"></label>' +
    '<label for="bgNotes">' + esc(T('notes')) + '<input id="bgNotes" value="' + esc(draft.notes) + '"></label>' +
    '<button class="primary">' + esc(T('addBudgetItem')) + '</button></form>', '', false, 'budget-add') +
    '<div class="p4Row"><button id="bgSuggest" class="quiet">' + esc(T('suggestBudget')) + '</button>' +
    '<button id="bgCsv" class="quiet">' + esc(T('exportCsv')) + '</button>' +
    '<button id="bgPdf" class="quiet">' + esc(T('printBudget')) + ' (PDF)</button></div>' +
    '<table><thead><tr><th>' + esc(T('account')) + '</th><th>' + esc(T('category')) + '</th><th>' +
    esc(T('name')) + '</th><th>' + esc(T('quantity')) + '</th><th>' + esc(T('rate')) + '</th><th>' +
    esc(T('unit')) + '</th><th>' + esc(T('amount')) + '</th><th></th><th></th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="9">' + emptyHTML('emptyBudget') + '</td></tr>') + '</tbody></table>';
  wireFoldState($('#budget'));
  const syncBudgetDraft = () => {
    budgetDraft = { account: $('#bgAccount').value, category: $('#bgCategory').value,
      name: $('#bgName').value, qty: $('#bgQty').value, rate: $('#bgRate').value,
      unit: $('#bgUnit').value, notes: $('#bgNotes').value };
  };
  const syncBudgetSettingsDraft = () => {
    budgetSettingsDraft = { currency: $('#bgCurrency').value,
      EUR: $('#bgRateEUR').value, USD: $('#bgRateUSD').value };
  };
  $('#budgetForm').addEventListener('input', syncBudgetDraft);
  $('#budgetForm').addEventListener('change', syncBudgetDraft);
  $('#budgetSettings').addEventListener('input', syncBudgetSettingsDraft);
  $('#budgetSettings').addEventListener('change', syncBudgetSettingsDraft);
  $('#budgetSettings').addEventListener('submit', e => { e.preventDefault();
    pushUndo(true);
    b.currency = $('#bgCurrency').value;
    b.rates.EUR = parseFloat($('#bgRateEUR').value) || b.rates.EUR;
    b.rates.USD = parseFloat($('#bgRateUSD').value) || b.rates.USD;
    budgetSettingsDraft = null;
    markDirty(); renderBudget(); });
  $('#budgetForm').addEventListener('submit', e => { e.preventDefault();
    pushUndo(true);
    const cat = L.BUDGET_CATEGORIES.find(c => c.id === $('#bgCategory').value);
    b.items.push({ id: L.uid(), account: $('#bgAccount').value, category: $('#bgCategory').value,
      name: $('#bgName').value, qty: parseFloat($('#bgQty').value) || 0,
      rate: parseFloat($('#bgRate').value) || 0, unit: $('#bgUnit').value || 'flat',
      notes: $('#bgNotes').value, aboveLine: !!(cat && cat.aboveLine) });
    budgetDraft = null; // submitted: do not resurrect the item as a draft
    markDirty(); renderBudget(); });
  document.querySelectorAll('[data-budget-del]').forEach(btn => btn.addEventListener('click', () => {
    pushUndo(true);
    b.items = b.items.filter(x => x.id !== btn.dataset.budgetDel); markDirty(); renderBudget(); }));
  $('#bgSuggest').addEventListener('click', () => {
    const sug = L.budgetSuggestions(state);
    const existing = new Set(b.items.map(x => x.name.toLowerCase()));
    const fresh = sug.filter(x => !existing.has(x.name.toLowerCase()));
    if (fresh.length) pushUndo(true);
    for (let off = 0; off < fresh.length; off += 8192)
      b.items.push(...fresh.slice(off, off + 8192));
    markDirty(); renderBudget();
    toast(T('added') + ': ' + fresh.length); });
  $('#bgCsv').addEventListener('click', () => saveText('budget.csv', L.budgetCSV(b)));
  $('#bgPdf').addEventListener('click', () => exportHtmlPdf(L.budgetHTML(state),
    L.sanitizeFilename(state.title, 'screenplay') + '-budget.pdf'));
}

/* ---- call sheets ---- */
let callSheetDayId = null;
/* Fold the typed call-sheet form (details, cast calls, crew rows) back
   into state. Every rerender/export path must harvest first or the
   typed values vanish: day switch, crew add/delete, PDF/print,
   language switch, leaving the view. The form carries its day id so a
   stale form from a previous project/day is never harvested. */
function harvestCallSheetForm() {
  const form = $('#csForm');
  if (!form || !callSheetDayId || form.dataset.csDay !== callSheetDayId)
    return false;
  ensureP4(state);
  const over = state.callSheets[callSheetDayId];
  if (!over) return false;
  const set = (key, id) => { const el = $('#' + id); if (el) over[key] = el.value; };
  set('callTime', 'csCall');
  // Location shows the derived scene location when unset; harvesting
  // that display value froze it against later scene/schedule changes.
  let derived = null;
  try { derived = L.callSheetData(state, callSheetDayId); } catch (e) {}
  const locEl = $('#csLocation');
  if (locEl) {
    if (!over.location && derived && locEl.value === (derived.location || ''))
      over.location = '';
    else over.location = locEl.value;
  }
  set('weather', 'csWeather'); set('hospital', 'csHospital');
  set('emergency', 'csEmergency'); set('notes', 'csNotes');
  if (!over.castCalls) over.castCalls = {};
  document.querySelectorAll('[data-cast-call]').forEach(inp => {
    const name = inp.dataset.castCall;
    const derivedCall = derived && Array.isArray(derived.cast)
      ? ((derived.cast.find(c => c.name === name) || {}).call || '') : null;
    // Same freeze for cast defaults: untouched derived call stays derived.
    if (!inp.value) delete over.castCalls[name];
    else if (!(name in over.castCalls) && derivedCall !== null &&
        inp.value === derivedCall) { /* keep derived */ }
    else over.castCalls[name] = inp.value;
  });
  if (Array.isArray(over.crew)) over.crew = over.crew.map((c, i) => {
    const role = document.querySelector('[data-crew-role="' + i + '"]');
    const name = document.querySelector('[data-crew-name="' + i + '"]');
    const call = document.querySelector('[data-crew-call="' + i + '"]');
    // Present-but-emptied fields stay empty (old `|| c.role` resurrected them).
    return { role: role ? role.value : c.role,
      name: name ? name.value : c.name, call: call ? call.value : c.call };
  });
  return true;
}
function renderCallSheets() {
  ensureP4(state);
  const days = (state.schedule && state.schedule.days) || [];
  if (!days.length) {
    $('#callsheets').innerHTML = '<h2>' + esc(T('callsheets')) + '</h2><p style="color:var(--muted)">' +
      (lang() === 'ro' ? 'Adaugă mai întâi zile de filmare în Programul de filmare.' :
        'Add shooting days in Schedule first, then build call sheets per day.') + '</p>';
    return;
  }
  if (!days.find(d => d.id === callSheetDayId)) callSheetDayId = days[0].id;
  const d = L.callSheetData(state, callSheetDayId);
  const over = state.callSheets[callSheetDayId] || (state.callSheets[callSheetDayId] =
    { callTime:'', location:'', weather:'', notes:'', hospital:'', emergency:'', crew:[], castCalls:{} });
  const field = (id, label, val, ph) => '<label for="' + esc(id) + '">' + esc(label) + '<input id="' + esc(id) + '" value="' +
    esc(val || '') + '" placeholder="' + esc(ph || '') + '"></label>';
  $('#callsheets').innerHTML =
    '<h2>' + esc(T('callSheet')) + ' — ' + esc(state.title || T('untitled')) + '</h2>' +
    '<div class="p4Row"><label>' + esc(T('shootDay')) + ' <select id="csDay">' +
    days.map((day, i) => '<option value="' + esc(day.id) + '"' + (day.id === callSheetDayId ? ' selected' : '') + '>' +
      esc(day.label || (T('dayLabel') + ' ' + (i + 1))) + (day.date ? ' · ' + esc(day.date) : '') + '</option>').join('') +
    '</select></label><span>' + esc(T('totalPagesEighths')) + ': <b>' + esc(d.formatEighths) + '</b></span>' +
    '<button id="csPdf" class="primary">' + esc(T('printCallSheet')) + ' (PDF)</button>' +
    '<button id="csPrint" class="quiet">' + esc(T('print')) + '</button></div>' +
    foldHTML(PT('foldCallDetails'), '<form id="csForm" class="p4Form" data-cs-day="' + esc(callSheetDayId) + '">' +
    field('csCall', T('generalCall'), over.callTime, '07:00') +
    field('csLocation', T('location'), over.location || d.location) +
    field('csWeather', T('weather'), over.weather, 'Sunny, 24°C') +
    field('csHospital', T('hospital'), over.hospital, 'Name + address') +
    field('csEmergency', T('emergency'), over.emergency, '112 / production phone') +
    '<label for="csNotes">' + esc(T('notes')) + '<textarea id="csNotes">' + esc(over.notes || '') + '</textarea></label>' +
    '<button class="primary">' + esc(T('save')) + '</button></form>', '', false, 'call-details') +
    '<h3>' + esc(T('scenesToday')) + '</h3><table><thead><tr><th>' + esc(T('scene')) + '</th><th></th><th>' +
    esc(T('pages')) + '</th><th>' + esc(T('cast')) + '</th></tr></thead><tbody>' +
    d.scenes.map(s => '<tr><td>' + esc(s.label) + '</td><td>' + esc(s.heading) + '</td><td>' +
      esc(s.formatEighths) + '</td><td>' + esc(s.characters.join(', ')) + '</td></tr>').join('') +
    '</tbody></table>' +
    '<h3>' + esc(T('castCall')) + '</h3>' +
    (d.cast.map(c => '<div class="p4Row"><span style="min-width:180px"><b>' + esc(c.name) +
      '</b></span><input data-cast-call="' + esc(c.name) + '" value="' + esc(c.call) +
      '" placeholder="07:30" style="width:110px" aria-label="' + esc(T('castCall')) + ' ' + esc(c.name) + '"></div>').join('') || emptyHTML('emptyCast')) +
    '<h3>' + esc(T('crewCall')) + '</h3><div id="csCrew">' +
    over.crew.map((c, i) => '<div class="p4Row"><input data-crew-role="' + esc(i) + '" value="' + esc(c.role) +
      '" placeholder="' + esc(PT('directorPlaceholder')) + '" aria-label="' + esc(T('role')) + '"><input data-crew-name="' + esc(i) + '" value="' + esc(c.name) +
      '" placeholder="' + esc(T('name')) + '" aria-label="' + esc(T('name')) + '"><input data-crew-call="' + esc(i) + '" value="' + esc(c.call) +
      '" placeholder="06:30" style="width:110px" aria-label="' + esc(T('callTime')) + '"><button data-crew-del="' + esc(i) + '" aria-label="' + esc(PT('deleteLabel')) + '">×</button></div>').join('') +
    '</div>' + (over.crew.length ? '' : emptyHTML('emptyCrew'))
    + '<button id="csCrewAdd" class="quiet">+ ' + esc(T('crew')) + '</button>';
  wireFoldState($('#callsheets'));
  $('#csDay').addEventListener('change', e => {
    if (harvestCallSheetForm()) markDirty(); // typed form of the old day
    callSheetDayId = e.target.value; renderCallSheets(); });
  $('#csForm').addEventListener('submit', e => { e.preventDefault();
    pushUndo(true); // before harvest folds typed values into state
    harvestCallSheetForm();
    markDirty(); renderCallSheets(); toast(T('saved')); });
  $('#csCrewAdd').addEventListener('click', () => {
    pushUndo(true);
    harvestCallSheetForm();
    over.crew.push({ role:'', name:'', call: over.callTime || '' });
    markDirty(); renderCallSheets(); });
  document.querySelectorAll('[data-crew-del]').forEach(btn => btn.addEventListener('click', () => {
    pushUndo(true);
    harvestCallSheetForm();
    over.crew.splice(+btn.dataset.crewDel, 1); markDirty(); renderCallSheets(); }));
  $('#csPdf').addEventListener('click', () => {
    if (harvestCallSheetForm()) markDirty(); // export what is typed, not last save
    exportHtmlPdf(L.callSheetHTML(state, callSheetDayId),
      L.sanitizeFilename(state.title, 'screenplay') + '-callsheet.pdf'); });
  $('#csPrint').addEventListener('click', () => {
    if (harvestCallSheetForm()) markDirty();
    printHTMLDoc(L.callSheetHTML(state, callSheetDayId)); });
}

/* ---- sync folder ---- */
let syncTimer = null;
/* Stable sync filename from the project identity carried in the state
   itself (state.projectId, minted once by normalizeState and present in
   autosave / library / project JSON / sync payload), so every machine
   syncs the same project to the same file and renaming the title never
   orphans it. currentLibraryId is deliberately NOT used: it is a
   machine-local library entry id, so it forked the file per machine
   and let same-title projects adopt each other's file. Compat: a
   pre-existing title-named (legacy) file is migrated only when it is
   provably this project's — see the identity check in syncNowInner. */
function syncProjectId() { return ensureProjectId(state); }
const syncLegacyFileName = () =>
  L.sanitizeFilename(state.title, 'screenplay') + '.scenarist.json';
const syncFileName = () => {
  // isValidProjectId's charset is filename-safe on every platform.
  const safeId = syncProjectId();
  return 'scenarist-' + safeId + '.scenarist.json';
};
function syncPayloadJSON() {
  ensureProjectId(state);
  return JSON.stringify(qaSyncPayload(state), null, 2);
}
function syncStatus(msg) { const el = $('#syncNote'); if (el) el.innerHTML = msg ? icon('sync', 13) + '<span>' + esc(msg) + '</span>' : ''; }
let syncInFlight = false;
async function syncNow(manual) {
  if (syncInFlight) return; syncInFlight = true;
  try { return await syncNowInner(manual); } finally { syncInFlight = false; }
}
async function syncNowInner(manual) {
  ensureP4(state);
  if (!window.api || !window.api.syncWrite) { if (manual) toast(PT('syncDesktopOnly'), true); return; }
  if (!state.sync.folder) { if (manual) openSyncModal(); return; }
  // Snapshot everything the awaits below must not see change under them:
  // editing (stateRev) or switching projects (state identity) mid-sync
  // aborts instead of pulling over new work or stamping another project.
  const stateAtStart = state, revAtStart = stateRev;
  const folder = state.sync.folder, intervalMin = state.sync.intervalMin;
  const lastHash = state.sync.lastHash;
  const localId = syncProjectId();
  const changedDuringSync = () => state !== stateAtStart || stateRev !== revAtStart;
  const abortChanged = () => {
    syncStatus(T('conflict'));
    if (manual) toast(lang() === 'ro'
      ? 'Sincronizare anulată: proiectul s-a schimbat între timp. Ruleaz-o din nou.'
      : 'Sync aborted: the project changed meanwhile. Run it again.', true);
  };
  const conflictToast = (ro, en) => {
    syncStatus(T('conflict'));
    if (manual) toast(lang() === 'ro' ? ro : en, true);
  };
  try {
    const content = syncPayloadJSON();
    const localHash = L.hashString(qaSyncHashInput(state));
    const writeName = syncFileName(), legacyName = syncLegacyFileName();
    const folderBase = folder.replace(/[\\/]+$/, '');
    let remoteName = writeName, migrating = false;
    let stat = await window.api.syncStat(folderBase + '/' + remoteName)
      .catch(() => null);
    if (changedDuringSync()) { abortChanged(); return; }
    if (!stat) { // stat error is not "missing": never guess deleted/no-remote
      syncStatus(T('error'));
      if (manual) toast(PT('errGeneric', { what: 'Sync', msg: 'stat failed' }), true);
      return;
    }
    if (!stat.exists && legacyName !== writeName) {
      // Compat candidate: project synced before stable names
      // (title-named file). Adoption is decided by identity below;
      // a same-title file belonging to another project is ignored
      // (first sync) or surfaced as a conflict, never adopted.
      const legacyStat = await window.api.syncStat(folderBase + '/' + legacyName)
        .catch(() => null);
      if (changedDuringSync()) { abortChanged(); return; }
      if (legacyStat && legacyStat.exists) {
        stat = legacyStat; remoteName = legacyName; migrating = true;
      }
    }
    if (stat && stat.tooLarge) {
      if (migrating && !lastHash) {
        // An oversized legacy file we cannot identify must not block
        // this project's first sync to its own stable file.
        stat = { exists: false }; remoteName = writeName; migrating = false;
      } else {
        syncStatus(PT('syncTooLarge')); if (manual) toast(PT('syncTooLarge'), true); return;
      }
    }
    let remoteHash = '', remoteParsed = null;
    if (stat && stat.exists) {
      const remote = await window.api.syncRead(folderBase + '/' + remoteName)
        .catch(() => null);
      if (changedDuringSync()) { abortChanged(); return; }
      if (!remote || typeof remote.content !== 'string') {
        // Existed at stat, unreadable/gone at read: do not treat as
        // deleted-remote and silently resurrect/overwrite it.
        conflictToast(
          'Fișierul de sincronizare nu a putut fi citit; nu suprascriu nimic.',
          'Sync file could not be read; overwriting nothing.');
        return;
      }
      // Validate before any decision/pull: a corrupt or non-project remote
      // is a conflict to surface, never something to pull or clobber.
      try { remoteParsed = JSON.parse(remote.content); } catch (e) { remoteParsed = null; }
      if (!remoteParsed || typeof remoteParsed !== 'object' ||
          Array.isArray(remoteParsed) || !Array.isArray(remoteParsed.blocks)) {
        if (migrating && !lastHash) {
          // Corrupt legacy file, never synced here: leave it untouched
          // and sync this project to its own stable file instead.
          remoteParsed = null; remoteName = writeName; migrating = false;
        } else {
          conflictToast(
            'Fișierul din dosarul de sincronizare nu este un proiect Scenarist valid; nu îl încarc și nu îl suprascriu.',
            'The file in the sync folder is not a valid Scenarist project; not loading or overwriting it.');
          return;
        }
      } else {
        remoteHash = L.hashString(qaSyncHashInput(remoteParsed));
      }
    }
    /* Identity check. A remote file is adoptable only when it is
       provably this project:
       - it carries our projectId (stable name: any decision; legacy
         name: only in-sync/push continuity, below), or
       - it carries no id (pre-projectId file) but its content hash is
         identical to local, or identical to the hash at our last
         successful sync (continuity: it is exactly what we synced).
       Anything else is another project's file (same title, copied or
       planted file) and is never pulled or overwritten. A legacy
       foreign file on a first sync is simply ignored — this project
       syncs to its own stable file beside it. */
    const remoteId = remoteParsed && L.isValidProjectId(remoteParsed.projectId)
      ? remoteParsed.projectId : '';
    const continuity = !!remoteParsed &&
      (remoteHash === localHash || (!!lastHash && remoteHash === lastHash));
    if (remoteParsed && remoteId && remoteId !== localId) {
      if (migrating && !lastHash) {
        remoteParsed = null; remoteHash = '';
        remoteName = writeName; migrating = false;
      } else {
        conflictToast(
          'Fișierul din dosarul de sincronizare aparține altui proiect; nu îl încarc și nu îl suprascriu.',
          'The file in the sync folder belongs to a different project; not loading or overwriting it.');
        return;
      }
    } else if (remoteParsed && !remoteId && !continuity) {
      if (migrating && !lastHash) {
        remoteParsed = null; remoteHash = '';
        remoteName = writeName; migrating = false;
      } else {
        conflictToast(
          'Fișierul de sincronizare nu poate fi identificat ca acest proiect; deschide-l direct dacă este al tău. Nu îl încarc și nu îl suprascriu.',
          'The sync file cannot be identified as this project; open it directly if it is yours. Not loading or overwriting it.');
        return;
      }
    } else if (remoteParsed && migrating && !continuity) {
      // Our id under the legacy title name, but changed since the last
      // sync baseline: a stale migration copy or a pre-fix machine's
      // edit. Pulling it could revert newer work, pushing over it
      // could destroy the other machine's edit — surface it instead.
      // (Post-fix machines write the stable name, never the legacy one.)
      conflictToast(
        'Fișierul vechi de sincronizare (după titlu) s-a schimbat față de ultima sincronizare; deschide-l direct dacă vrei versiunea aceea. Nu îl încarc și nu îl suprascriu.',
        'The legacy title-named sync file changed since the last sync; open it directly if you want that version. Not loading or overwriting it.');
      return;
    }
    const stampSynced = () => {
      if (state === stateAtStart) {
        state.sync.lastHash = localHash;
        state.sync.lastSyncAt = new Date().toISOString();
        persist();
      }
    };
    /* Write the stable file; on migration also update the legacy file
       once with the same payload (now carrying projectId, so other
       machines identify it and same-title projects ignore it), then
       the stable name is authoritative and legacy is never read again
       while the stable file exists. No delete IPC exists, so the
       updated legacy copy is left in place, identified and inert. */
    const writeSyncContent = async () => {
      const res = await window.api.syncWrite(folder, writeName, content);
      if (migrating) {
        try { await window.api.syncWrite(folder, legacyName, content); }
        catch (e) { /* stable name claimed; stale legacy stays ignored */ }
      }
      return res;
    };
    const decision = L.syncDecision(localHash, remoteHash, lastHash);
    if (decision === 'deleted-remote' || decision === 'deleted-local') {
      // Explicit no-op: a deleted side is never silently resurrected by
      // the next interval sync. The user decides (restore / re-sync).
      conflictToast(
        decision === 'deleted-remote'
          ? 'Fișierul de sincronizare a fost șters din dosar; nu îl recreez automat.'
          : 'Proiectul local lipsește față de ultima sincronizare; nu îl restaurez automat.',
        decision === 'deleted-remote'
          ? 'The sync file was deleted from the folder; not recreating it automatically.'
          : 'The local project is missing against the last sync; not restoring it automatically.');
      return;
    }
    if (decision === 'in-sync') {
      if (migrating || (remoteParsed && !remoteId)) {
        // Claim the stable name (and stamp the identity into a
        // pre-projectId file) so renames/machines keep working.
        if (changedDuringSync()) { abortChanged(); return; }
        await writeSyncContent();
        stampSynced();
      }
      syncStatus(T('inSync')); if (manual) toast(T('inSync')); return;
    }
    if (decision === 'pull') {
      if (!remoteParsed || !Array.isArray(remoteParsed.blocks)) return; // validated above
      if (changedDuringSync()) { abortChanged(); return; }
      if (confirm(lang() === 'ro' ? 'Există o versiune mai nouă în dosarul de sincronizare. O încarc?' :
          'A newer version exists in the sync folder. Load it?')) {
        if (changedDuringSync()) { abortChanged(); return; }
        if (typeof preserveBeforeReplace === 'function' &&
            !preserveBeforeReplace()) return;
        pushUndo(true);
        const keepCollab = state.collab;
        const keepWriter = state.writer;
        const keepFeed = { updateFeedUrl: settings().updateFeedUrl,
          checkUpdatesOnStart: settings().checkUpdatesOnStart,
          authorName: settings().authorName,
          showChangesPdf: settings().showChangesPdf,
          includeCommentsPdf: settings().includeCommentsPdf };
        state = ensureP4(L.normalizeState(remoteParsed));
        state.projectId = localId; // identity is ours, whatever rode along
        stateRev++; // replacement: preserve/memo caches must not leak across
        state.sync.folder = folder; state.sync.intervalMin = intervalMin;
        state.collab = keepCollab;
        if (keepWriter) state.writer = keepWriter;
        // A synced project must not redirect this machine's update feed
        // or adopt its author/PDF preferences.
        state.settings.updateFeedUrl = keepFeed.updateFeedUrl;
        state.settings.checkUpdatesOnStart = keepFeed.checkUpdatesOnStart;
        state.settings.authorName = keepFeed.authorName;
        state.settings.showChangesPdf = keepFeed.showChangesPdf;
        state.settings.includeCommentsPdf = keepFeed.includeCommentsPdf;
        state.sync.lastHash = remoteHash; state.sync.lastSyncAt = new Date().toISOString();
        dirty = false; renderEditor(); renderNavigator(); renderInspector(); syncDocState();
        if (typeof applyMachineLanguageToState === 'function')
          applyMachineLanguageToState();
        if (typeof persistNow === 'function') persistNow(); else persist();
        applyLanguage();
        syncStatus(T('inSync')); toast(T('syncComplete')); return;
      }
      return;
    }
    if (decision === 'conflict' && manual) {
      const keepMine = confirm(lang() === 'ro' ?
        'Conflict de sincronizare: ambele versiuni s-au schimbat. OK = păstrez versiunea mea (suprascriu), Cancel = salvez o copie separată.' :
        'Sync conflict: both versions changed. OK = keep mine (overwrite), Cancel = save a separate copy.');
      if (!keepMine) {
        if (changedDuringSync()) { abortChanged(); return; }
        const copyName = writeName.replace('.scenarist.json',
          '-conflict-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.scenarist.json');
        await window.api.syncWrite(folder, copyName, content);
        toast(T('saved') + ': ' + copyName); return;
      }
    } else if (decision === 'conflict') { syncStatus(T('conflict')); return; }
    // push / no-remote: write the snapshot only if it is still current.
    if (changedDuringSync()) { abortChanged(); return; }
    const res = await writeSyncContent();
    // Even if edited during the write, lastHash correctly baselines the
    // snapshot that landed remotely; the newer local edit pushes next.
    stampSynced();
    syncStatus(T('inSync') + ' ' + new Date().toLocaleTimeString('en-GB'));
    if (manual) toast(T('syncComplete') + ': ' + res.path);
  } catch (e) { syncStatus(T('error')); if (manual) toast(PT('errGeneric', { what: 'Sync', msg: e.message }), true); }
}
function scheduleSync() {
  clearInterval(syncTimer);
  // Clamp: an interval from the input/project file past ~35791 minutes
  // overflows setInterval's 32-bit delay and fires every millisecond.
  const mins = Math.max(0, Math.min(1440,
    Math.floor(Number(state.sync && state.sync.intervalMin) || 0)));
  if (mins > 0) syncTimer = setInterval(() => syncNow(false), mins * 60000);
}
function openSyncModal() {
  ensureP4(state);
  openDocModal('<h2>' + esc(T('sync')) + '</h2><p style="color:var(--muted)">' +
    (lang() === 'ro' ?
      'Alege dosarul local al Google Drive / Dropbox / OneDrive. Scenarist salvează acolo proiectul; clientul lor îl urcă în cloud. Fără conturi sau parole în aplicație.' :
      'Pick your Google Drive / Dropbox / OneDrive local folder. Scenarist saves the project there; their desktop client uploads it. No accounts or passwords inside the app.') +
    '</p><label for="syncFolderInput">' + esc(T('syncFolder')) + '</label><input id="syncFolderInput" value="' + esc(state.sync.folder) + '" readonly>' +
    '<label for="syncIntervalInput">' + esc(T('syncInterval')) + '</label><input id="syncIntervalInput" type="number" min="0" max="1440" value="' + esc(state.sync.intervalMin) + '">' +
    '<p class="tplMeta">' + esc(T('lastSync')) + ': ' + esc(state.sync.lastSyncAt || T('neverSynced')) + '</p>' +
    '<div class="docBtns"><button id="syncPick">' + esc(T('open')) + '…</button>' +
    '<button id="syncNowBtn" class="primary">' + esc(T('syncNow')) + '</button>' +
    '<button id="syncPkgExport">' + esc(T('export')) + ' .zip</button>' +
    '<button id="syncPkgImport">' + esc(T('import')) + ' .zip</button>' +
    '<button id="syncClose">' + esc(T('close')) + '</button></div>');
  $('#syncClose').addEventListener('click', closeDocModal);
  $('#syncPick').addEventListener('click', async () => {
    if (!window.api || !window.api.pickFolder) { toast(PT('desktopOnly'), true); return; }
    const folder = await window.api.pickFolder();
    if (folder) { state.sync.folder = folder; $('#syncFolderInput').value = folder;
      markDirty(); scheduleSync(); syncNow(true); } });
  $('#syncNowBtn').addEventListener('click', () => {
    state.sync.intervalMin = Math.max(0, Math.min(1440, parseInt($('#syncIntervalInput').value, 10) || 0));
    markDirty(); scheduleSync(); syncNow(true); });
  $('#syncPkgExport').addEventListener('click', exportSyncPackage);
  $('#syncPkgImport').addEventListener('click', importSyncPackage);
}
async function exportSyncPackage() {
  try {
    const files = [
      { name: 'project.json', data: new TextEncoder().encode(syncPayloadJSON()) },
      { name: 'screenplay.fountain', data: new TextEncoder().encode(L.toFountain(state)) },
      { name: 'README.txt', data: new TextEncoder().encode('Scenarist sync package\nImport via Production > Import Sync Package, or open project.json.\n') },
    ];
    const zip = L.zipStore(files);
    const name = L.sanitizeFilename(state.title, 'screenplay') + '-sync.zip';
    if (window.api && window.api.saveBinary) {
      const p = await window.api.saveBinary({ defaultName: name, base64: base64FromBytes(zip),
        filters: [{ name: 'Zip', extensions: ['zip'] }] });
      if (p) toast(T('exported') + ': ' + p);
    } else toast(PT('desktopOnly'), true);
  } catch (e) { toast(PT('syncPackageFailed', { msg: e.message }), true); }
}
async function importSyncPackage() {
  if (!window.api || !window.api.openFile) { toast(PT('desktopOnly'), true); return; }
  if (!(await confirmDiscard())) return;
  try {
    const result = await window.api.openFile(); if (!result) return;
    if (!result.base64) throw new Error('could not read package');
    const zipResult = await L.readZipEntriesAsync(bytesFromBase64(result.base64));
    const entries = zipResult.entries || zipResult;
    const proj = entries.find(e => /(^|\/)project\.json$/i.test(e.name));
    if (!proj) throw new Error('project.json not found in package');
    const text = qaDecodeTextBytes(proj.data || proj.bytes || proj.content);
    const parsedPkg = JSON.parse(text);
    if (!parsedPkg || typeof parsedPkg !== 'object' ||
        !Array.isArray(parsedPkg.blocks) || !parsedPkg.blocks.length ||
        !parsedPkg.blocks.some(b => b && String(b.text || '').trim()))
      throw new Error('not a Scenarist project file');
    if (!preserveBeforeReplace()) return;
    clearUndoHistory(); // imported package replaces the open project
    state = ensureP4(L.normalizeState(parsedPkg));
    stateRev++; // replacement: preserve/memo caches must not leak across
    currentPath = null; dirty = true; closeDocModal();
    if (typeof setCurrentLibraryId === 'function') setCurrentLibraryId(null);
    switchView('editor'); renderEditor(); renderNavigator(); renderInspector(); syncDocState();
    finishProjectSwitch();
    toast(T('syncComplete'));
  } catch (e) { toast(PT('errOpen', { msg: e.message }), true); }
}

/* ---- LAN collaboration ---- */
function collabStatus(msg) { const el = $('#collabNote'); if (el) el.innerHTML = msg ? icon('collab', 13) + '<span>' + esc(msg) + '</span>' : ''; }
function collabName() { return (state.collab && state.collab.name) || settings().authorName || state.author || 'Writer'; }
let collabSendErrorAt = 0;
function collabSendMsg(obj) {
  const noteFailure = () => {
    // A dropped state/ops payload (e.g. >5 MB frame cap) silently
    // desyncs peers; surface it, throttled so typing cannot toast-spam.
    const now = Date.now();
    if (now - collabSendErrorAt < 10000) return;
    collabSendErrorAt = now;
    toast(PT('errGeneric', { what: 'Collab', msg: 'send failed / too large' }), true);
  };
  if (collab.mode === 'host' && window.api && window.api.collabSend) {
    const r = window.api.collabSend(obj);
    if (r && r.then) r.then(res => {
      if (res && res.ok === false) {
        noteFailure();
        if (obj.kind === 'ops') queueOfflineOps(obj.ops);
      }
    }, () => { noteFailure(); if (obj.kind === 'ops') queueOfflineOps(obj.ops); });
    return true;
  } else if (collab.mode === 'client' && collab.ws && collab.ws.readyState === 1) {
    const text = JSON.stringify(obj);
    if (text.length > 5 * 1024 * 1024) { noteFailure(); return false; }
    collab.ws.send(text);
    return true;
  }
  return false; // dropped: caller queues instead of advancing prevBlocks
}
function queueOfflineOps(ops) {
  if (!ops || !ops.length) return false;
  if (collab.offlineQueue.length + ops.length > 10000) return false;
  collab.offlineQueue.push(...ops);
  collab.offline = true;
  return true;
}
function collabBroadcastOps(ops) {
  if (!ops.length) return 'sent';
  if (collabSendMsg({ kind: 'ops', from: collab.clientId, ops })) return 'sent';
  return queueOfflineOps(ops) ? 'queued' : false;
}
function p4OnDirty() {
  if ((!collab.mode && !collab.offline) || collab.applying) return;
  const prev = collab.prevBlocks || [];
  const prevById = Object.create(null); prev.forEach(b => { prevById[b.id] = b; });
  const nowIds = new Set(state.blocks.map(b => b.id));
  const ops = [];
  state.blocks.forEach((b, i) => {
    const old = prevById[b.id];
    if (!old) ops.push(L.makeCollabOp(collab.clientId, ++collab.lamport, 'insert',
      { block: b, afterId: i > 0 ? state.blocks[i - 1].id : null, index: i }));
    else if (old.text !== b.text || old.kind !== b.kind
        || (old.sub || null) !== (b.sub || null)
        || (old.sceneNumber || null) !== (b.sceneNumber || null)
        || (old.dual || null) !== (b.dual || null) || (old.rev || null) !== (b.rev || null)
        || !!old.autoContd !== !!b.autoContd || !!old.contdOptOut !== !!b.contdOptOut)
      // Full block payload carries dual/rev/contd for the receiver,
      // with explicit null/false for removed fields: absence means
      // "unchanged" in a patch, so a deleted rev/contd flag would
      // otherwise survive on every peer (and in pending ops).
      ops.push(L.makeCollabOp(collab.clientId, ++collab.lamport, 'update',
        { blockId: b.id, text: b.text, kind: b.kind,
          block: Object.assign({}, b, { dual: b.dual || null,
            sub: b.sub || null, sceneNumber: b.sceneNumber || null,
            rev: b.rev || null, autoContd: !!b.autoContd,
            contdOptOut: !!b.contdOptOut }) }));
  });
  // Reorder: if the relative order of surviving blocks changed, emit moves in
  // target order (each lands after its already-placed predecessor).
  const prevOrder = prev.filter(b => nowIds.has(b.id)).map(b => b.id);
  const nowOrder = state.blocks.filter(b => prevById[b.id]).map(b => b.id);
  if (prevOrder.join('\n') !== nowOrder.join('\n')) {
    state.blocks.forEach((b, i) => {
      if (!prevById[b.id]) return;
      ops.push(L.makeCollabOp(collab.clientId, ++collab.lamport, 'move',
        { blockId: b.id, afterId: i > 0 ? state.blocks[i - 1].id : null, index: i }));
    });
  }
  prev.forEach(b => { if (!nowIds.has(b.id))
    ops.push(L.makeCollabOp(collab.clientId, ++collab.lamport, 'delete', { blockId: b.id })); });
  /* Self-apply our own ops so local origins/stamps are recorded:
     otherwise the canonical reorder on the next remote batch can
     revert a purely local insert/move position on this machine
     while peers keep it (order divergence). */
  if (ops.length) { try { L.applyCollabOps(state, ops); } catch (e) {} }
  const delivered = collabBroadcastOps(ops);
  // Advance the diff baseline only when ops were sent or queued; a
  // dropped payload with an advanced baseline loses the edit forever.
  if (delivered) collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
}
function collabApplyRemote(msg) {
  if (!msg || msg.from === collab.clientId) return;
  if (msg.kind === 'hello') {
    collab.peers[msg.from] = { name: msg.name || 'Writer', color: msg.color || '#38bdf8', lastSeen: Date.now() };
    collabStatus(Object.keys(collab.peers).length + ' ' + T('collaborators'));
    if (collab.mode === 'host') {
      // qaSyncPayload strips collab entirely (sync/shared bundles must
      // not carry it), but a joiner needs the convergence meta —
      // tombstones/stamps/origins/shadow/seen — or deleted blocks
      // resurrect and its clock seeds behind every existing stamp.
      const co = state.collab || {};
      const collabMeta = {};
      for (const k of ['seenOps','tombstones','stamps','moveStamps',
          'shadow','pending','origins'])
        if (co[k] != null) collabMeta[k] = co[k];
      const reply = { kind: 'state', from: collab.clientId,
        lamport: collab.lamport, state: qaSyncPayload(state), collabMeta };
      if (window.api && window.api.collabSend && msg.peerId) {
        const r = window.api.collabSend({ to: msg.peerId, data: reply });
        if (r && r.then) r.then(res => {
          if (res && res.ok === false)
            toast(PT('errGeneric', { what: 'Collab',
              msg: 'document too large to share' }), true);
        }, () => {});
      }
      else collabSendMsg(reply);
    }
    return;
  }
  if (msg.kind === 'state' && collab.mode === 'client') {
    if (!msg.state || typeof msg.state !== 'object' ||
        !Array.isArray(msg.state.blocks)) {
      collabStatus(T('error')); return; // malformed host state: keep local doc
    }
    if (!preserveBeforeReplace()) { collabStatus(T('error')); return; }
    collab.applying = true;
    try {
    const keepName = state.collab;
    const keepProjectId = state.projectId;
    const keepSync = state.sync; // host sync folder is not ours to adopt
    const keepFeed = { updateFeedUrl: settings().updateFeedUrl,
      checkUpdatesOnStart: settings().checkUpdatesOnStart,
      authorName: settings().authorName,
      showChangesPdf: settings().showChangesPdf,
      includeCommentsPdf: settings().includeCommentsPdf };
    const keepWriter = state.writer;
    state = ensureP4(L.normalizeState(msg.state));
    // Adopt host convergence meta (validated through normalizeState),
    // keeping only our local collab identity (name/color).
    const hostMeta = (msg.collabMeta && typeof msg.collabMeta === 'object')
      ? msg.collabMeta
      : (msg.state.collab && typeof msg.state.collab === 'object'
        ? msg.state.collab : null);
    state.collab = hostMeta
      ? L.normalizeState({ blocks: state.blocks,
          collab: Object.assign({}, hostMeta,
            { name: keepName && keepName.name,
              color: keepName && keepName.color }) }).collab
      : keepName;
    if (keepWriter) state.writer = keepWriter;
    state.sync = keepSync;
    // The host document keeps its own project identity; our sync
    // baseline was for the previous project, so it must not gate the
    // adopted project's first sync as deleted/conflict.
    if (state.projectId !== keepProjectId) {
      state.sync.lastHash = ''; state.sync.lastSyncAt = '';
    }
    // Sensitive app-level settings stay local: a host project must not
    // redirect this machine's update feed or auto-check behaviour.
    state.settings.updateFeedUrl = keepFeed.updateFeedUrl;
    state.settings.checkUpdatesOnStart = keepFeed.checkUpdatesOnStart;
    state.settings.authorName = keepFeed.authorName;
    state.settings.showChangesPdf = keepFeed.showChangesPdf;
    state.settings.includeCommentsPdf = keepFeed.includeCommentsPdf;
    // Adopted document is a different project: it must not save over the
    // file / library entry that was open before joining.
    currentPath = null;
    if (typeof setCurrentLibraryId === 'function') setCurrentLibraryId(null);
    clearUndoHistory();
    // Seed past host stamps (state.collab is the adopted host meta
    // now, not our local identity), clamped below the poison cap: a
    // host clock at/above 1e12 must not lock every future op.
    collab.lamport = Math.min(1e12 - 1, Math.max(collab.lamport,
      qaLamportSeed(state.collab),
      (typeof msg.lamport === 'number' && Number.isFinite(msg.lamport)
        && msg.lamport < 1e12) ? Math.trunc(msg.lamport) : 0));
    collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
    dirty = true; stateRev++; renderEditor(); renderNavigator(); renderInspector();
    applyMachineLanguageToState(); persistNow(); applyLanguage();
    syncDocState();
    // Offline edits queued while disconnected: replay onto the adopted
    // document and broadcast, instead of vanishing on rejoin.
    if (collab.offlineQueue.length) {
      const queued = collab.offlineQueue.splice(0);
      collab.offline = false;
      try { L.applyCollabOps(state, queued); } catch (e) {}
      collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
      stateRev++; renderEditor(); persistNow();
      collabBroadcastOps(queued);
    }
    } finally { collab.applying = false; }
    toast(T('collab') + ': ' + T('online')); return;
  }
  if (msg.kind === 'ops' && Array.isArray(msg.ops)) {
    const ops = msg.ops.filter(o => o && typeof o === 'object' && typeof o.type === 'string');
    if (!ops.length) return;
    // Adopt the peer clock clamped (finite, <=1e12, <=local+100000,
    // capped once for the whole batch): a far-future stamp must not
    // poison our clock so every later op wins/loses forever.
    collab.lamport = qaAdoptLamport(collab.lamport, ops);
    collab.applying = true;
    try {
    const ae = document.activeElement;
    const caret = ae && ae.classList && ae.classList.contains('blk')
      ? { id: ae.dataset.id, start: ae.selectionStart, end: ae.selectionEnd,
          seg: +ae.dataset.start || 0 } : null;
    L.applyCollabOps(state, ops); // state form persists collab meta (tombstones/seen)
    collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
    dirty = true; stateRev++; renderEditor(focusId); renderNavigator(); persist();
    syncDocState(); // remote edits count as unsaved work for the close prompt
    if (caret) { const ta = document.querySelector('textarea.blk[data-id="' + selAttr(caret.id) + '"]');
      if (ta) { ta.focus(); const len = ta.value.length;
        try { ta.setSelectionRange(Math.min(caret.start, len), Math.min(caret.end, len)); } catch (e) {} } }
    } finally { collab.applying = false; }
    const peer = collab.peers[msg.from];
    if (peer) collabStatus(T('editingNow', { name: peer.name }));
  }
  if (msg.kind === 'presence') {
    collab.peers[msg.from] = { name: msg.name, color: msg.color, lastSeen: Date.now() };
    collabStatus(Object.keys(L.prunePresence(collab.peers, Date.now(), 60000)).length + ' ' + T('collaborators'));
  }
}
async function collabHostStart() {
  if (!window.api || !window.api.collabHost) { toast(PT('desktopOnly'), true); return null; }
  if (collab.mode === 'client') await collabLeave(true); // no dual sessions
  const res = await window.api.collabHost({ name: collabName() });
  if (!res || res.error) { toast(PT('collabHostFailed', { msg: (res && res.error) || 'unknown' }), true); return null; }
  collab.mode = 'host'; collab.code = res.joinCode || res.code;
  collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
  collabStatus(T('online') + ' · ' + collab.code);
  return res;
}
async function collabJoinStart(code) {
  const clean = String(code || '').trim().replace(/^ws:\/\//, '');
  const m = clean.match(/^([\w.-]+):(\d+)(?:#([A-Za-z0-9_-]+))?$/);
  const port = m ? Number(m[2]) : 0;
  if (!m || port < 1 || port > 65535) { toast(PT('collabCodeFormat'), true); return; }
  // Joining replaces the open document with the host's: confirm and
  // preserve first (also on rejoin with offline/dirty edits).
  if (dirty || collab.offlineQueue.length) {
    const okJoin = confirm(lang() === 'ro'
      ? 'Alăturarea înlocuiește documentul deschis cu cel al gazdei. Proiectul curent va fi păstrat în bibliotecă. Continui?'
      : 'Joining replaces the open document with the host document. Your current project will be preserved in the library. Continue?');
    if (!okJoin) return;
  }
  if (!preserveBeforeReplace()) return;
  // Replacing a session must end the old one: a still-open previous
  // socket kept applying its ops, and its close handler nulled the
  // new session's mode.
  const queuedBeforeLeave = collab.offlineQueue;
  if (collab.mode) await collabLeave(true);
  collab.offlineQueue = queuedBeforeLeave;
  collab.offline = queuedBeforeLeave.length > 0;
  let ws;
  try {
    ws = new WebSocket('ws://' + m[1] + ':' + port +
      (m[3] ? '/?token=' + encodeURIComponent(m[3]) : ''));
  } catch (e) { toast(PT('collabCodeFormat'), true); return; }
  collab.ws = ws; collab.mode = 'client'; collab.code = clean;
  ws.addEventListener('open', () => {
    if (collab.ws !== ws) return;
    collab.prevBlocks = JSON.parse(JSON.stringify(state.blocks));
    ws.send(JSON.stringify({ kind: 'hello', from: collab.clientId, name: collabName(),
      color: state.collab.color, token: m[3] || undefined }));
    collabStatus(T('online') + ' · ' + clean); });
  ws.addEventListener('message', e => {
    if (collab.ws !== ws) return;
    if (typeof e.data !== 'string' || e.data.length > 5 * 1024 * 1024) return;
    try { collabApplyRemote(JSON.parse(e.data)); } catch (err) {} });
  ws.addEventListener('close', () => {
    if (collab.ws === ws && collab.mode === 'client') {
      collab.mode = null; collab.ws = null;
      collab.offline = true; // edits keep diffing into the offline queue
      collabStatus(T('offline')); } });
  ws.addEventListener('error', () => {
    if (collab.ws === ws) toast(PT('collabJoinFailed', { code: clean }), true); });
}
async function collabLeave(quiet) {
  if (window.api && window.api.collabStop) try { await window.api.collabStop(); } catch (e) {}
  if (collab.ws) try { collab.ws.close(); } catch (e) {}
  collab.mode = null; collab.ws = null; collab.peers = Object.create(null);
  collab.offline = false; collab.offlineQueue = []; collabStatus('');
  if (!quiet) toast(T('leaveSession'));
}
if (window.api && window.api.onCollab) window.api.onCollab(ev => {
  if (!ev) return;
  if (ev.type === 'message') {
    const data = ev.data || {};
    if (data && data.kind === 'hello' && ev.peerId) data.peerId = ev.peerId;
    try { collabApplyRemote(data); } catch (err) {}
    // host relays client ops to other clients
    if (collab.mode === 'host' && data && (data.kind === 'ops' || data.kind === 'presence'))
      window.api.collabSend(data);
  } else if (ev.type === 'peer-join') collabStatus(T('online') + ' · ' + collab.code);
  else if (ev.type === 'peer-leave') collabStatus(T('online') + ' · ' + collab.code);
  else if (ev.type === 'error') toast(PT('errGeneric', { what: 'Collab', msg: ev.error || ev.data || 'error' }), true);
});
setInterval(() => { if (collab.mode) collabSendMsg({ kind: 'presence', from: collab.clientId,
  name: collabName(), color: state.collab.color }); }, 15000);
function openCollabModal(mode) {
  ensureP4(state);
  openDocModal('<h2>' + esc(T('collab')) + ' (LAN)</h2><p style="color:var(--muted)">' +
    (lang() === 'ro' ?
      'Colaborare în timp real pe aceeași rețea locală. Gazda pornește sesiunea și dă codul (IP:port) celorlalți. Fără server pe internet, fără conturi — nu expune portul public.' :
      'Real-time collaboration on the same local network. The host starts a session and shares the code (IP:port). No internet relay, no accounts — do not expose the port publicly.') +
    '</p><label for="collabNameInput">' + esc(T('yourName')) + '</label><input id="collabNameInput" value="' + esc(collabName()) + '">' +
    '<label for="collabColorInput">' + esc(T('yourColor')) + '</label><input id="collabColorInput" type="color" value="' + safeColor(state.collab.color) + '">' +
    '<div id="collabCodeBox" class="p4Row">' + (collab.code ? '<b>' + esc(collab.code) + '</b>' : '') + '</div>' +
    '<label for="collabJoinInput">' + esc(T('joinSession')) + ' — code</label><input id="collabJoinInput" placeholder="192.168.1.10:47821#code">' +
    '<div class="docBtns"><button id="collabHostBtn" class="primary">' + esc(PT('hostBtn')) + '</button>' +
    '<button id="collabJoinBtn">' + esc(T('joinSession')) + '</button>' +
    '<button id="collabLeaveBtn">' + esc(T('leaveSession')) + '</button>' +
    '<button id="collabClose">' + esc(T('close')) + '</button></div>');
  const saveIdentity = () => { state.collab.name = $('#collabNameInput').value.trim();
    state.collab.color = $('#collabColorInput').value; markDirty(); };
  $('#collabClose').addEventListener('click', closeDocModal);
  $('#collabHostBtn').addEventListener('click', async () => { saveIdentity();
    const res = await collabHostStart();
    if (res) $('#collabCodeBox').innerHTML = '<b>' + esc(res.joinCode || res.code) + '</b> — ' +
      (lang() === 'ro' ? 'dă codul acesta colaboratorilor din aceeași rețea.' : 'share this code with collaborators on your network.'); });
  $('#collabJoinBtn').addEventListener('click', () => { saveIdentity();
    collabJoinStart($('#collabJoinInput').value); closeDocModal(); });
  $('#collabLeaveBtn').addEventListener('click', () => { collabLeave(); closeDocModal(); });
  if (mode === 'join') $('#collabJoinInput').focus();
}

/* ---- auto-update ---- */
const APP_VERSION = '2.4.13';
const GITHUB_UPDATE_FEED =
  'https://github.com/FredyIBBI/scenarist/releases/latest/download/update.json';
/* The update feed is app-level trust, not project data: a project file
   (opened, synced or received via collab) carrying settings.updateFeedUrl
   must never trigger a check by itself. Auto-check on start uses only
   the feed the user typed into the update dialog on this machine
   (localStorage); a manual check may fall back to the project value. */
const appUpdateFeed = () => {
  try { return localStorage.getItem('scenarist-update-feed-url') ||
    GITHUB_UPDATE_FEED; }
  catch (e) { return GITHUB_UPDATE_FEED; }
};
// Default ON (GitHub Releases); user can turn it off in Settings/update
// dialog — only an explicit '0' disables the launch check.
const appCheckUpdatesOnStart = () => {
  try { return localStorage.getItem('scenarist-update-check-on-start') !== '0'; }
  catch (e) { return true; }
};
let updateCheckBusy = false, lastUpdateCheckAt = 0;
async function checkForUpdates(manual) {
  if (updateCheckBusy) return;
  const feed = manual
    ? (appUpdateFeed() || settings().updateFeedUrl || '')
    : appUpdateFeed();
  if (!window.api || !window.api.checkUpdate) { if (manual) toast(PT('desktopOnly'), true); return; }
  if (!feed) {
    if (manual) openUpdateModal(null);
    return;
  }
  updateCheckBusy = true; lastUpdateCheckAt = Date.now();
  try {
    const res = await window.api.checkUpdate(feed);
    if (!res || !res.ok) {
      if (manual) toast(T('checkForUpdates') + ': ' + ((res && res.error) || 'failed'), true);
      return;
    }
    if (L.isNewerVersion(res.latest, res.current || APP_VERSION)) {
      // Don't nag: same version dismissed within 24h stays quiet on
      // automatic checks (manual check always shows).
      let dismissed = null;
      try { dismissed = JSON.parse(
        localStorage.getItem('scenarist-update-dismissed') || 'null'); } catch (e) {}
      let attempted = null;
      try { attempted = JSON.parse(
        localStorage.getItem('scenarist-update-attempted') || 'null'); } catch (e) {}
      const quiet = !manual && ((dismissed && dismissed.version === res.latest &&
        Date.now() - (dismissed.at || 0) < 24 * 3600 * 1000) ||
        // Never loop: a silent attempt for this version that did not
        // take stays quiet on automatic checks for 7 days; manual
        // check still shows diagnostics + wizard/manual options.
        (attempted && attempted.version === res.latest &&
        Date.now() - (attempted.at || 0) < 7 * 24 * 3600 * 1000));
      // Defer while tutorial or another dialog is open; focus/periodic
      // re-check will surface it after.
      const tut = document.querySelector('#tutorial');
      const busyUi = (tut && !tut.hidden) || !$('#docModal').hidden;
      if (!quiet && !busyUi) openUpdateModal(res);
      else if (manual && busyUi && !$('#docModal').hidden &&
          !document.querySelector('#updFeed'))
        toast(lang() === 'ro'
          ? 'Închide mai întâi dialogul curent, apoi verifică actualizările.'
          : 'Close the current dialog first, then check for updates.', true);
    }
    else if (manual) toast(T('upToDate') + ' (' + (res.current || APP_VERSION) + ')');
  } catch (e) { if (manual) toast(PT('updateCheckFailed', { msg: e.message }), true); }
  finally { updateCheckBusy = false; }
}
/* v2.4.3: update check is not launch-only. Fredy's app was already
   open when 2.4.1 shipped, so nothing ever re-checked. Re-check every
   30 min and on window focus (throttled to 5 min), respecting the
   same on-start toggle. */
function maybeAutoCheckUpdates() {
  if (!appCheckUpdatesOnStart()) return;
  if (Date.now() - lastUpdateCheckAt < 5 * 60 * 1000) return;
  checkForUpdates(false);
}
window.__scenaristUpdateHooks = { check: checkForUpdates,
  maybe: maybeAutoCheckUpdates };
function openUpdateModal(res) {
  const st = settings();
  const modalGen = ++updateModalGeneration;
  updateModalVersion = res && res.latest ? res.latest : null;
  openDocModal('<h2>' + esc(T('updates')) + '</h2>' +
    '<p>' + esc(T('currentVersion')) + ': <b>' + APP_VERSION + '</b>' +
    (res ? '<br>' + esc(T('latestVersion')) + ': <b>' + esc(res.latest) + '</b>' : '') + '</p>' +
    (res && res.notes ? '<p style="color:var(--muted)">' + esc(res.notes) + '</p>' : '') +
    (res && (() => { try { const a = JSON.parse(localStorage.getItem('scenarist-update-attempted') || 'null');
      return a && a.version === res.latest; } catch (e) { return false; } })()
      ? '<p style="color:var(--muted)">' + esc(PT('updAttemptedNote')) + '</p>' : '') +
    (!res ? '<p style="color:var(--muted)">' + (lang() === 'ro' ?
      'Actualizările vin din GitHub Releases (FredyIBBI/scenarist), cu verificare sha256 a installerului.' :
      'Updates come from GitHub Releases (FredyIBBI/scenarist), with sha256 verification of the installer.') + '</p>' : '') +
    (res && res.url && !/^[0-9a-fA-F]{64}$/.test(res.sha256 || '')
      ? '<p style="color:var(--muted)">' + (lang() === 'ro' ?
        'Fluxul nu oferă sha256 pentru installer, deci descărcarea este blocată.' :
        'The feed provides no sha256 for the installer, so download is blocked.') + '</p>' : '') +
    '<label for="updFeed">' + esc(T('updateFeedUrl')) + '</label><input id="updFeed" value="' + esc(appUpdateFeed() || st.updateFeedUrl || '') +
    '" placeholder="https://example.com/scenarist-update.json">' +
    '<label><input type="checkbox" id="updOnStart"' + (appCheckUpdatesOnStart() ? ' checked' : '') + '> ' +
    esc(T('checkOnStart')) + '</label>' +
    '<div id="updDiag" style="color:var(--muted);font-size:12px;white-space:pre-wrap;word-break:break-all"></div>' +
    '<div id="updProgress" hidden><p id="updPhase" style="color:var(--muted)"></p>' +
    '<div style="height:10px;background:var(--panel2);border:1px solid var(--line);border-radius:6px;overflow:hidden">' +
    '<div id="updBar" style="height:100%;width:0%;background:var(--accent);transition:width .15s"></div></div>' +
    '<p id="updPct" style="color:var(--muted);margin:6px 0 0">0%</p></div>' +
    '<div class="docBtns">' +
    (res && res.url && /^[0-9a-fA-F]{64}$/.test(res.sha256 || '')
      ? '<button id="updDownload" class="primary">' + esc(T('updInstallRestart')) + '</button>' : '') +
    (res ? '<button id="updManual">' + esc(PT('updManualDownload')) + '</button>' : '') +
    (res ? '<button id="updWizard">' + esc(lang() === 'ro' ? 'Deschide installerul' : 'Open installer wizard') + '</button>' : '') +
    '<button id="updCancel" hidden>' + esc(T('updCancel')) + '</button>' +
    '<button id="updCheck">' + esc(T('checkForUpdates')) + '</button>' +
    '<button id="updClose">' + esc(res ? T('updPostpone') : T('close')) + '</button></div>');
  const initialFeed = appUpdateFeed() || '';
  const initialOnStart = appCheckUpdatesOnStart();
  const saveUpd = () => {
    const feedEl = $('#updFeed'), onEl = $('#updOnStart');
    if (!feedEl || !onEl) return;
    let feed = feedEl.value.trim();
    if (feed && !/^https:\/\//i.test(feed)) {
      toast(lang() === 'ro' ? 'Fluxul de actualizare trebuie să fie https.'
        : 'The update feed must be https.', true);
      feed = initialFeed;
    }
    // Machine trust preferences: localStorage only, never project dirty.
    st.updateFeedUrl = feed;
    st.checkUpdatesOnStart = onEl.checked;
    try {
      if (feed !== initialFeed) {
        if (feed) localStorage.setItem('scenarist-update-feed-url', feed);
        else localStorage.removeItem('scenarist-update-feed-url');
      }
      if (onEl.checked !== initialOnStart)
        localStorage.setItem('scenarist-update-check-on-start',
          onEl.checked ? '1' : '0');
    } catch (e) {}
  };
  $('#updClose').addEventListener('click', () => { saveUpd();
    if (res && res.latest) { try { localStorage.setItem(
      'scenarist-update-dismissed',
      JSON.stringify({ version: res.latest, at: Date.now() })); } catch (e) {} }
    closeDocModal(); });
  $('#updCheck').addEventListener('click', () => { saveUpd(); closeDocModal(); checkForUpdates(true); });
  const manualBtn = $('#updManual');
  if (manualBtn) manualBtn.addEventListener('click', () => {
    const url = 'https://github.com/FredyIBBI/scenarist/releases/tag/v' + (res.latest || '');
    if (window.api && window.api.openExternal) window.api.openExternal(url);
    else window.open(url, '_blank');
  });
  if (window.api && window.api.updateDiagnostics) {
    window.api.updateDiagnostics().then(d => {
      const el = $('#updDiag'); if (!el || !d) return;
      el.textContent = (lang() === 'ro' ? 'Jurnal update: ' : 'Update log: ') +
        d.logPath + '\n' + (lang() === 'ro' ? 'Program curent: ' : 'Current program: ') +
        d.exe + ' (v' + d.version + ')' +
        (d.tail ? '\n' + d.tail.trim().split('\n').slice(-4).join('\n') : '');
    }).catch(() => {});
  }
  const wizBtn = $('#updWizard');
  if (wizBtn) wizBtn.addEventListener('click', async () => {
    wizBtn.disabled = true;
    const r = await window.api.downloadUpdate(res.url, res.sha256);
    if (modalGen !== updateModalGeneration) return;
    if (r && r.path) { const lr = await window.api.launchUpdate(r.path);
      if (lr && lr.error) toast(PT('downloadFailed', { msg: lr.error }), true); }
    else toast(PT('downloadFailed', { msg: (r && r.error) || 'unknown' }), true);
    wizBtn.disabled = false;
  });
  const dl = $('#updDownload');
  if (dl) dl.addEventListener('click', async () => {
    saveUpd();
    const phase = (key, pct) => {
      if (modalGen !== updateModalGeneration) return;
      const prog = $('#updProgress'), ph = $('#updPhase');
      const bar = $('#updBar'), pctEl = $('#updPct');
      if (!prog || !ph) return; // modal replaced/closed mid-download
      prog.hidden = false;
      ph.textContent = T(key);
      if (pct != null && bar && pctEl) { bar.style.width = pct + '%';
        pctEl.textContent = pct + '%'; }
    };
    const setBtn = (id, prop, val) => { const el = $(id);
      if (el) el[prop] = val; };
    dl.disabled = true; setBtn('#updCheck', 'disabled', true);
    setBtn('#updClose', 'disabled', true); setBtn('#updCancel', 'hidden', false);
    phase('updDownloading', 0);
    if (window.api.onUpdateProgress && !window.__updProgressWired) {
      window.__updProgressWired = true;
      window.api.onUpdateProgress(d => {
        if (!document.querySelector('#updProgress')) return;
        if (d.phase === 'verifying') phase('updVerifying', 100);
        else if (d.percent != null) phase('updDownloading', d.percent);
      });
    }
    const cancelBtn = $('#updCancel');
    if (cancelBtn) cancelBtn.onclick = async () => {
      if (window.api.cancelUpdate) await window.api.cancelUpdate(); };
    const r = await window.api.downloadUpdate(res.url, res.sha256);
    if (r && r.path) {
      phase('updInstalling', 100);
      setBtn('#updCancel', 'hidden', true);
      // Dirty-safe: flush autosave/session before silent install+restart.
      try { persistNow(); } catch (e) {}
      phase('updRestarting', 100);
      try { localStorage.setItem('scenarist-update-attempted',
        JSON.stringify({ version: res.latest, at: Date.now() })); } catch (e) {}
      const ir = window.api.installUpdateSilent
        ? await window.api.installUpdateSilent(r.path)
        : await window.api.launchUpdate(r.path);
      if (ir && ir.error) {
        toast(PT('downloadFailed', { msg: ir.error }), true);
        const el = $('#updDiag');
        if (el) el.textContent = 'Update failed: ' + ir.error +
          (ir.logPath ? '\nLog: ' + ir.logPath : '') +
          '\n' + (lang() === 'ro'
            ? 'Folosește „Deschide installerul" sau descărcarea manuală.'
            : 'Use "Open installer wizard" or the manual download.');
        dl.disabled = false; setBtn('#updClose', 'disabled', false);
        setBtn('#updCheck', 'disabled', false);
      }
      // On success main quits and relaunches the new version silently.
    } else if (r && r.error === 'cancelled') {
      toast(T('updCancelled'));
      setBtn('#updProgress', 'hidden', true);
      dl.disabled = false; setBtn('#updCheck', 'disabled', false);
      setBtn('#updClose', 'disabled', false); setBtn('#updCancel', 'hidden', true);
    } else {
      toast(PT('downloadFailed', { msg: (r && r.error) || 'unknown' }), true);
      dl.disabled = false; setBtn('#updCheck', 'disabled', false);
      setBtn('#updClose', 'disabled', false); setBtn('#updCancel', 'hidden', true);
    }
  });
}

/* ---- P4 init ---- */
if (window.api && window.api.setLanguage) window.api.setLanguage(lang());
applyLanguage();
scheduleSync();
if (state.sync && state.sync.folder) syncStatus(T('sync'));
/* "Check for updates on start" is checked BY DEFAULT: persist the
   explicit default on first run so Settings/update dialog show it
   checked and the launch check runs (only user unchecking turns
   it off). */
try { if (localStorage.getItem('scenarist-update-check-on-start') == null)
  localStorage.setItem('scenarist-update-check-on-start', '1'); } catch (e) {}
if (appCheckUpdatesOnStart())
  setTimeout(() => checkForUpdates(false), 2500);
setInterval(maybeAutoCheckUpdates, 30 * 60 * 1000);
window.addEventListener('focus', maybeAutoCheckUpdates);

/* ================= v1.3.2 declutter: palette, overflow, settings,
   inspector/navigator toggles, element picker =================
   Progressive disclosure only — every feature stays reachable via
   Ctrl+K, the overflow menu, mode sub-nav, or native menus. */
function toggleInspector(force) {
  const show = force != null ? force : document.body.classList.contains('inspector-hidden');
  document.body.classList.toggle('inspector-hidden', !show);
  const b = $('#inspectorBtn'); if (b) b.setAttribute('aria-expanded', show ? 'true' : 'false');
  if (show) renderInspector();
}
function toggleNavigator(force) {
  const collapsed = force != null ? force : !document.body.classList.contains('nav-collapsed');
  document.body.classList.toggle('nav-collapsed', collapsed);
  if (!collapsed && typeof applyNavWidth === 'function' && navWidth < 150) applyNavWidth(244, true);
  try { localStorage.setItem('scenarist-nav-collapsed', collapsed ? '1' : '0'); } catch (e) {}
  const b = $('#navToggle');
  if (b) { b.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    b.innerHTML = icon(collapsed ? 'chevronRight' : 'chevronLeft', 16);
    const label = PT(collapsed ? 'expandNavigator' : 'collapseNavigator');
    b.setAttribute('aria-label', label); b.title = label + ' (Ctrl+B)'; }
}
/* v2.4.1 navigator drag-resize: 196-360px full, snap to 46px rail
   below 150px. Rail hides ALL text incl. empty state (Fredy bug:
   empty-state text was not hidden in rail, clipped letter by letter). */
let navWidth = 244;
function applyNavWidth(w, persist) {
  const rail = w < 150;
  navWidth = rail ? 46 : Math.max(196, Math.min(360, Math.round(w)));
  document.body.classList.toggle('nav-rail', rail);
  const nav = $('#navigator');
  if (nav) nav.style.width = navWidth + 'px';
  const rz = $('#navResize');
  if (rz) { rz.setAttribute('aria-valuenow', String(navWidth));
    rz.setAttribute('aria-valuemin', '46');
    rz.setAttribute('aria-valuemax', '360'); }
  if (persist) { try { localStorage.setItem('scenarist-nav-width',
    String(rail ? 46 : navWidth)); } catch (e) {} }
  return navWidth;
}
function initNavResize() {
  try { const saved = parseInt(localStorage.getItem('scenarist-nav-width'), 10);
    if (saved >= 40 && saved <= 360) applyNavWidth(saved, false);
    else applyNavWidth(244, false); } catch (e) { applyNavWidth(244, false); }
  const rz = $('#navResize'); if (!rz) return;
  rz.addEventListener('pointerdown', e => {
    e.preventDefault();
    const startX = e.clientX, startW = $('#navigator').getBoundingClientRect().width;
    document.body.classList.add('nav-resizing');
    const move = ev => applyNavWidth(startW + (ev.clientX - startX), false);
    const up = () => { document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.body.classList.remove('nav-resizing');
      applyNavWidth(navWidth, true); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });
  rz.addEventListener('dblclick', () => applyNavWidth(244, true));
  rz.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault();
      applyNavWidth(navWidth <= 46 ? 46 : navWidth - 16, true); }
    else if (e.key === 'ArrowRight') { e.preventDefault();
      applyNavWidth(navWidth <= 46 ? 196 : navWidth + 16, true); }
    else if (e.key === 'Home') { e.preventDefault(); applyNavWidth(46, true); }
    else if (e.key === 'End') { e.preventDefault(); applyNavWidth(360, true); }
  });
}
let popoverReturnFocus = null;
function closePopovers(restoreFocus) {
  const wasOpen = !$('#overflowMenu').hidden || !$('#settingsPop').hidden;
  $('#overflowMenu').hidden = true; $('#settingsPop').hidden = true;
  const mb = $('#menuBtn'); if (mb) mb.setAttribute('aria-expanded', 'false');
  if (restoreFocus && wasOpen && popoverReturnFocus && popoverReturnFocus.focus
      && document.contains(popoverReturnFocus)) popoverReturnFocus.focus();
}
const OVERFLOW_ITEMS = [
  ['home',''],null,
  ['new','Ctrl+N'],['open','Ctrl+O'],['templates',''],['save','Ctrl+S'],['saveAs','Ctrl+Shift+S'],null,
  ['export',''],['titlePage',''],['snapshots',''],['find','Ctrl+F'],null,
  ['thesaurus','Ctrl+Shift+T'],['trackChanges',''],['view:tableread',''],['view:package',''],['sync',''],['collabHost',''],['collabJoin',''],null,
  ['settings',''],['help','F1'],['tutorial',''],['checkUpdates',''],
];
function commandLabel(def) {
  if (def.id.startsWith('lang:')) return T('language') + ': ' + (def.id === 'lang:ro' ? 'Română' : 'English');
  if (def.id === 'zoomIn') return T('zoom') + ' +';
  if (def.id === 'zoomOut') return T('zoom') + ' −';
  if (def.id === 'zoomReset') return T('zoom') + ' 100%';
  return T(def.labelKey);
}
function renderOverflowMenu() {
  const menu = $('#overflowMenu');
  menu.innerHTML = OVERFLOW_ITEMS.map(id => {
    if (!id) return '<div class="menuSep"></div>';
    const def = L.COMMAND_DEFS.find(d => d.id === id[0]);
    const label = id[0] === 'home' ? PT('homeLabel') : id[0] === 'tutorial' ? PT('tutorialReplay') : def ? commandLabel(def) : id[0];
    const hint = id[1] || (def && def.shortcut) || '';
    return '<button role="menuitem" data-cmd="' + esc(id[0]) + '"><span class="menuMain">' +
      icon(commandIconName(def || id[0]), 15) + '<span class="btnLabel">' + esc(label) + '</span></span>' +
      (hint ? '<span class="menuHint">' + esc(hint) + '</span>' : '') + '</button>';
  }).join('');
  menu.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    popoverReturnFocus = $('#menuBtn');
    closePopovers();
    if (b.dataset.cmd === 'home') openStartScreen(); else runCommand(b.dataset.cmd);
  }));
}
function toggleOverflowMenu() {
  const menu = $('#overflowMenu');
  if (!menu.hidden) { closePopovers(true); return; }
  if ($('#settingsPop').hidden) popoverReturnFocus = document.activeElement;
  closePopovers(); renderOverflowMenu(); menu.hidden = false;
  $('#menuBtn').setAttribute('aria-expanded', 'true');
  const first = menu.querySelector('button'); if (first) first.focus();
}
function renderSettingsPop() {
  const pop = $('#settingsPop'), st = settings();
  const active = document.activeElement;
  const focusKey = active && pop.contains(active)
    ? (active.id ? '#' + active.id
      : active.dataset.settheme ? '[data-settheme="' + selAttr(active.dataset.settheme) + '"]'
      : active.dataset.setlang ? '[data-setlang="' + selAttr(active.dataset.setlang) + '"]' : null)
    : null;
  const theme = document.body.dataset.theme;
  const seg = (attr, opts, cur) => '<div class="seg" role="group">' + opts.map(([v, label]) =>
    '<button type="button" data-' + attr + '="' + esc(v) + '" aria-pressed="' + (v === cur) + '"' +
    (v === cur ? ' class="active"' : '') + '>' +
    esc(label) + '</button>').join('') + '</div>';
  const setLabel = (ic, txt) => '<span class="setLabel">' + icon(ic, 15) +
    '<span>' + esc(txt) + '</span></span>';
  const checkRow = (id, ic, txt, on) => '<label class="check"><input type="checkbox" id="' + esc(id) + '"' +
    (on ? ' checked' : '') + '>' + icon(ic, 15) + '<span>' + esc(txt) + '</span></label>';
  pop.innerHTML = '<h3>' + icon('settings', 15) + '<span>' + esc(T('settingsTitle')) + '</span></h3>'
    + '<div class="setRow">' + setLabel('theme', T('theme')) +
      seg('settheme', [['dark',T('themeDark')],['light',T('themeLight')],['sepia',T('themeSepia')]], theme) + '</div>'
    + '<div class="setRow">' + setLabel('theme', PT('accentLabel')) +
      '<span class="accentSwatches">' + Object.entries(ACCENTS).map(([name, hex]) =>
        '<button type="button" data-accent="' + hex + '" title="' + name +
        '" aria-label="' + name + '" aria-pressed="' + (currentAccent() === hex) +
        '" class="accentSwatch' + (currentAccent() === hex ? ' sel' : '') +
        '" style="background:' + safeColor(hex) + '"></button>').join('') +
      '<input type="color" id="accentCustom" value="' + currentAccent() +
      '" title="' + esc(PT('accentCustom')) + '" aria-label="' + esc(PT('accentCustom')) + '">' +
      '<input type="text" id="accentHex" value="' + currentAccent() +
      '" maxlength="7" spellcheck="false" aria-label="' + esc(PT('accentCustom')) + '"></span></div>'
    + '<div class="setRow">' + setLabel('language', T('language')) +
      seg('setlang', [['en','English'],['ro','Română']], lang()) + '</div>'
    + '<div class="setRow">' + setLabel('zoom', T('zoom')) + '<div class="zoomCtl">' +
      '<button id="setZoomOut" aria-label="' + esc(PT('zoomOutLabel')) + '">' + icon('zoomOut', 15) + '</button><span>' + Math.round(zoom * 100) + '%</span>' +
      '<button id="setZoomIn" aria-label="' + esc(PT('zoomInLabel')) + '">' + icon('zoomIn', 15) + '</button></div></div>'
    + checkRow('setFocus', 'focus', T('focus'), document.body.classList.contains('focusMode'))
    + checkRow('setTypewriter', 'typewriter', T('typewriter'), !!st.typewriter)
    + checkRow('setSceneNums', 'sceneNumbers', T('sceneNumbers'), showSceneNumbers)
    + checkRow('setRevision', 'revision', T('revisionMode') + ' (' + state.revision.color + ')',
        !!state.revision.enabled)
    + checkRow('setAutoSceneCards', 'storyboard', PT('autoSceneCards'),
        st.autoSceneCards !== false)
    + '<div class="setRow setDoctor"><span class="setLabel">' + icon('doctor', 15) +
      '<span>' + esc(PT('doctorThresholdsNote')) + '</span></span></div>'
    + [['setDocExpo','doctorThExposition','expositionRatio',L.DOCTOR_THRESHOLDS.expositionRatio],
       ['setDocLong','doctorThLongLine','longLineWords',L.DOCTOR_THRESHOLDS.longLineWords],
       ['setDocLoc','doctorThLocationRun','locationRun',L.DOCTOR_THRESHOLDS.locationRun],
       ['setDocAbs','doctorThAbsence','absenceScenes','']]
      .map(([id, labelKey, thKey, dflt]) => {
        const cur = ensureDirector(state).doctorThresholds[thKey];
        return '<label class="setRow"><span class="setLabel"><span>' +
          esc(PT(labelKey)) + '</span></span><input type="number" step="any" min="0" id="' +
          esc(id) + '" data-doctor-th="' + esc(thKey) + '" value="' +
          esc(cur != null ? cur : '') + '" placeholder="' + esc(dflt) +
          '" style="width:76px" aria-label="' + esc(PT(labelKey)) + '"></label>';
      }).join('')
    + '<div class="setRow">' + setLabel('zen', T('zen')) +
      '<button id="setZen">Ctrl+Shift+F</button></div>'
    + checkRow('setUpdateCheck', 'updates', T('checkOnStart'),
        appCheckUpdatesOnStart())
    + '<div class="setRow">' + setLabel('updates', T('checkForUpdates')) +
      '<button id="setCheckUpdates">' + icon('updates', 13) +
      '<span class="btnLabel">' + esc(T('checkForUpdates')) +
      '</span></button></div>'
    + (exampleHidden()
      ? '<div class="setRow">' + setLabel('example', PT('exampleRestore')) +
        '<button id="setExampleRestore">' + icon('example', 13) +
        '<span class="btnLabel">' + esc(PT('exampleRestore')) +
        '</span></button></div>' : '')
    + '<div class="setRow">' + setLabel('help', PT('tutorialReplay')) +
      '<button id="setTutorial">' + icon('play', 13) + '<span class="btnLabel">' +
      esc(PT('tutorialReplay')) + '</span></button></div>';
  pop.querySelectorAll('[data-settheme]').forEach(b =>
    b.addEventListener('click', () => setTheme(b.dataset.settheme)));
  pop.querySelectorAll('[data-accent]').forEach(b =>
    b.addEventListener('click', () => { applyAccent(b.dataset.accent); renderSettingsPop(); }));
  const acCustom = $('#accentCustom');
  if (acCustom) acCustom.addEventListener('input', e => applyAccent(e.target.value));
  const acHex = $('#accentHex');
  if (acHex) {
    /* Live-apply as soon as the hex is valid (Enter alone never fired
       'change' on a formless input, so a typed hex looked ignored);
       re-render only on commit so typing keeps focus/selection. */
    acHex.addEventListener('input', e => {
      let v = e.target.value.trim(); if (v && v[0] !== '#') v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) applyAccent(v);
    });
    acHex.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); acHex.blur(); }
    });
    acHex.addEventListener('change', e => {
      let v = e.target.value.trim(); if (v && v[0] !== '#') v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) { applyAccent(v); renderSettingsPop(); }
      else e.target.value = currentAccent();
    });
  }
  pop.querySelectorAll('[data-setlang]').forEach(b =>
    b.addEventListener('click', () => { setLanguage(b.dataset.setlang); renderSettingsPop(); }));
  $('#setZoomIn').addEventListener('click', () => setZoom(zoom + .1));
  $('#setZoomOut').addEventListener('click', () => setZoom(zoom - .1));
  $('#setFocus').addEventListener('change', e =>
    document.body.classList.toggle('focusMode', e.target.checked));
  $('#setTypewriter').addEventListener('change', () => toggleTypewriter());
  $('#setSceneNums').addEventListener('change', e => {
    showSceneNumbers = e.target.checked;
    try { localStorage.setItem('scenarist-scenenums', showSceneNumbers ? '1' : '0'); } catch (err) {}
    renderEditor(focusId);
  });
  $('#setRevision').addEventListener('change', e => {
    state.revision.enabled = e.target.checked; markDirty(); renderEditor(focusId);
  });
  $('#setAutoSceneCards').addEventListener('change', e => {
    settings().autoSceneCards = e.target.checked; markDirty();
    if (e.target.checked) { syncSceneCardsNow(); renderWriteStrip(true);
      if (currentView === 'storyboard') renderStoryboard(); }
  });
  $('#setZen').addEventListener('click', () => { closePopovers(true); toggleZen(); });
  $('#setUpdateCheck').addEventListener('change', e => {
    try { localStorage.setItem('scenarist-update-check-on-start',
      e.target.checked ? '1' : '0'); } catch (err) {}
  });
  $('#setCheckUpdates').addEventListener('click', () => {
    closePopovers(); checkForUpdates(true); });
  const exRestore = $('#setExampleRestore');
  if (exRestore) exRestore.addEventListener('click', () => {
    setExampleHidden(false); toast(PT('exampleRestored'));
    renderSettingsPop();
  });
  $('#setTutorial').addEventListener('click', () => {
    try { localStorage.removeItem('scenarist-tutorial-seen'); } catch (e) {}
    closePopovers(); startTutorial();
  });
  pop.querySelectorAll('[data-doctor-th]').forEach(inp =>
    inp.addEventListener('change', () => {
      const d = ensureDirector(state);
      pushUndo(true);
      const v = parseFloat(inp.value);
      // Clamp to sane ranges: 0/negative/huge thresholds made the
      // doctor flag everything or nothing with no way to see why.
      const RANGES = { expositionRatio: [0.1, 100], longLineWords: [1, 500],
        locationRun: [1, 200], absenceScenes: [1, 500] };
      const range = RANGES[inp.dataset.doctorTh] || [0.01, 10000];
      if (Number.isFinite(v) && v > 0) {
        const clamped = Math.max(range[0], Math.min(range[1], v));
        d.doctorThresholds[inp.dataset.doctorTh] = clamped;
        inp.value = clamped;
      } else delete d.doctorThresholds[inp.dataset.doctorTh];
      markDirty();
      if (currentView === 'doctor') renderDoctor();
    }));
  if (focusKey && !pop.hidden) { const again = pop.querySelector(focusKey); if (again) again.focus(); }
}
function toggleSettingsPop() {
  const pop = $('#settingsPop');
  if (!pop.hidden) { closePopovers(true); return; }
  if ($('#overflowMenu').hidden &&
      (!popoverReturnFocus || !document.contains(popoverReturnFocus) ||
       popoverReturnFocus === document.body ||
       popoverReturnFocus.closest('#overflowMenu,#settingsPop')))
    popoverReturnFocus = document.activeElement;
  closePopovers(); pop.hidden = false; renderSettingsPop();
  const first = pop.querySelector('button,input'); if (first) first.focus();
}
/* ---- command execution: one handler per COMMAND_DEFS id ---- */
let elementsMenuCaret = null;
function setElementKind(kind) {
  const b = state.blocks.find(x => x.id === focusId) || state.blocks[0];
  if (!b) return;
  const entry = L.elementMenuEntry(kind);
  // Preserve the caret (menu focus stole it): stored on menu open, else
  // read from the live textarea for picker/palette paths.
  let caret = elementsMenuCaret;
  if (caret == null) {
    const ta = document.querySelector('textarea.blk[data-id="' +
      selAttr(b.id) + '"]');
    if (ta && document.activeElement === ta) caret = fullCaret(ta);
  }
  elementsMenuCaret = null;
  if (entry && entry.dual && !b.dual) {
    // Validate BEFORE mutating/undo: dual needs a following character
    // group; failing after the kind change left a broken half-pair.
    const i = state.blocks.findIndex(x => x.id === b.id);
    const [s1, e1] = groupRange(i);
    const next = state.blocks[e1 + 1];
    if (!next || next.kind !== 'character') {
      toast(PT('dualNeedSecond'), true);
      switchView('editor'); renderEditor(b.id, caret);
      return;
    }
    void s1;
  }
  pushUndo(true); // exactly one undo for kind change + dual pairing
  if (entry) L.applyElementChoice(b, kind);
  else { b.kind = kind; delete b.sub; }
  markDirty();
  switchView('editor');
  if (entry && entry.dual) toggleDual(b, { skipUndo: true, caret });
  else { qaNormalizeDual(state.blocks); renderEditor(b.id, caret); }
  updateElementNote();
}
/* ---- v2.4.0 Elements menu (Final Draft-style, double-Space) ---- */
let elementsMenuIndex = 0, elementsMenuBlockId = null;
function elementsMenuLabel(e) { return TT(e.id); }
function openElementsMenu(b, ta) {
  b = b || state.blocks.find(x => x.id === focusId);
  if (!b) return;
  hideAc(); hideElementPicker();
  elementsMenuBlockId = b.id; focusId = b.id;
  elementsMenuCaret = ta && document.contains(ta) ? fullCaret(ta) : null;
  const curId = L.currentElementId(b);
  elementsMenuIndex = Math.max(0,
    L.ELEMENT_MENU.findIndex(e => e.id === curId));
  const menu = $('#elementsMenu');
  menu.innerHTML = '<div class="emHead">' + esc(TT('elements')) + '</div>'
    + L.ELEMENT_MENU.map((e, i) =>
      '<button type="button" role="menuitem" class="emItem'
      + (i === elementsMenuIndex ? ' sel' : '')
      + (e.id === curId ? ' current' : '')
      + '" data-em="' + esc(e.id) + '" data-i="' + i
      + '" aria-current="' + (e.id === curId) + '">'
      + '<span class="emKey">[' + esc(e.key) + ']</span>'
      + '<span class="btnLabel">' + esc(elementsMenuLabel(e)) + '</span>'
      + (e.id === curId ? '<span class="emDot" aria-hidden="true"></span>' : '')
      + '</button>').join('');
  menu.hidden = false;
  // Anchor at caret, flip/clamp inside viewport.
  const anchor = ta && document.contains(ta) ? ta
    : document.querySelector('textarea.blk[data-id="' + selAttr(b.id) + '"]');
  const r = anchor ? anchor.getBoundingClientRect()
    : { left: 120, top: 120, bottom: 140 };
  const caretCol = anchor ? (anchor.selectionStart || 0) : 0;
  const mw = menu.offsetWidth || 248, mh = menu.offsetHeight || 420;
  let x = r.left + Math.min(caretCol * 7.2, 180);
  let y = r.bottom + 4;
  if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 4);
  x = Math.max(8, Math.min(x, window.innerWidth - mw - 8));
  menu.style.left = x + 'px'; menu.style.top = y + 'px';
  menu.querySelectorAll('[data-em]').forEach(btn => {
    btn.addEventListener('mousedown', ev => {
      ev.preventDefault(); chooseElement(btn.dataset.em); });
    btn.addEventListener('mousemove', () =>
      setElementsMenuIndex(+btn.dataset.i));
  });
  menu.focus();
  setElementsMenuIndex(elementsMenuIndex);
}
function setElementsMenuIndex(i) {
  const items = [...$('#elementsMenu').querySelectorAll('[data-em]')];
  if (!items.length) return;
  elementsMenuIndex = (i + items.length) % items.length;
  items.forEach((el, j) => el.classList.toggle('sel', j === elementsMenuIndex));
  const sel = items[elementsMenuIndex];
  if (sel) sel.scrollIntoView({ block:'nearest' });
}
function closeElementsMenu(restoreFocus) {
  const menu = $('#elementsMenu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  if (restoreFocus) focusEditorBlock();
}
function chooseElement(id) {
  const b = state.blocks.find(x => x.id === elementsMenuBlockId)
    || state.blocks.find(x => x.id === focusId);
  closeElementsMenu(false);
  if (!b) return;
  focusId = b.id;
  if (!b.text.trim()) { b.text = ''; elementsMenuCaret = 0; } // drop trigger spaces
  setElementKind(id);
  focusEditorBlock();
}
function formatSelection(marker) {
  // From the keyboard-focused element picker, the editor textarea keeps its
  // selection but is no longer document.activeElement.
  const ta = (document.activeElement && document.activeElement.classList
      && document.activeElement.classList.contains('blk'))
    ? document.activeElement
    : document.querySelector('textarea.blk[data-id="' + selAttr(focusId || '') + '"]');
  if (!ta || !ta.classList || !ta.classList.contains('blk')) {
    toast(PT('selectTextFirst'), true); return;
  }
  const b = state.blocks.find(x => x.id === ta.dataset.id); if (!b) return;
  const start = (+ta.dataset.start || 0) + ta.selectionStart;
  const end = (+ta.dataset.start || 0) + ta.selectionEnd;
  if (end <= start) { toast(PT('selectTextFirst'), true); return; }
  pushUndo(true);
  b.text = b.text.slice(0, start) + marker + b.text.slice(start, end) + marker + b.text.slice(end);
  markDirty(); renderEditor(b.id, end + marker.length * 2);
}
function runCommand(id) {
  if (id.startsWith('view:')) return switchView(id.slice(5));
  if (id.startsWith('anchor:')) {
    const anchor = id.slice(7);
    const def = L.UI_MODES.flatMap(m => m.sub).find(x => x.anchor === anchor);
    return switchView(def ? def.view : 'analytics', anchor);
  }
  if (id.startsWith('element:')) return setElementKind(id.slice(8));
  if (id.startsWith('format:')) return formatSelection(
    { bold:'**', italic:'*', underline:'_' }[id.slice(7)] || '**');
  if (id.startsWith('theme:')) return setTheme(id.slice(6));
  if (id.startsWith('lang:')) return setLanguage(id.slice(5));
  const handlers = {
    new: () => menuAction('new'), templates: openTemplatesModal,
    open: openProject, save: () => saveProject(false), saveAs: () => saveProject(true),
    saveBackup, export: openExportModal, exportPdf, print: doPrint,
    titlePage: openTitlePage, snapshots: renderSnapshots,
    undo: doUndo, redo: doRedo, find: openFind, thesaurus: openThesaurus,
    trackChanges: () => setTrackChanges(!trackOn()),
    addScene: () => $('#addScene').click(),
    moveToScratchpad: () => { const b = state.blocks.find(x => x.id === focusId);
      if (b) moveBlockToScratchpad(b); },
    zen: toggleZen, focusMode: toggleFocusMode, typewriter: toggleTypewriter,
    toggleInspector: () => toggleInspector(), toggleNavigator: () => toggleNavigator(),
    zoomIn: () => setZoom(zoom + .1), zoomOut: () => setZoom(zoom - .1),
    zoomReset: () => setZoom(1),
    sceneNumbers: () => { showSceneNumbers = !showSceneNumbers;
      try { localStorage.setItem('scenarist-scenenums', showSceneNumbers ? '1' : '0'); } catch (e) {}
      renderEditor(focusId); },
    revisionMode: () => { state.revision.enabled = !state.revision.enabled;
      markDirty(); renderEditor(focusId); },
    settings: toggleSettingsPop,
    lockPages: toggleLockPages, lockScenes: toggleLockScenes,
    printCards, printStoryboard, printSchedule,
    sync: openSyncModal, collabHost: () => openCollabModal('host'),
    collabJoin: () => openCollabModal('join'),
    checkUpdates: () => checkForUpdates(true), help: openHelpModal,
    tutorial: () => startTutorial(),
    coverageAcceptAll: () => { switchView('coverage');
      const b = $('#covAcceptAll'); if (b) b.click(); },
    doctorThresholds: () => toggleSettingsPop(),
    tableReadPlay: () => { switchView('tableread'); playTableRead(0); },
    tableReadExport: exportReadingScript,
    packageExportZip: () => { switchView('package'); exportPackageZip(); },
    packageExportIndex: () => { switchView('package'); exportPackageIndex('md'); },
    boardAddCard: () => { switchView('storyboard');
      const pos = boardFreePos(curBoard()); boardNewCardAt(pos.x, pos.y); },
    boardFromShots: () => { switchView('storyboard'); boardAddFromShots(); },
    boardExportPng: () => { switchView('storyboard'); boardExportPng(); },
    boardPrint: () => { switchView('storyboard'); printStoryboard(); },
    exportStoryboard: () => openStoryboardExport(),
    writingStarter: () => openSnippetPicker(),
    sluglineBuilder: () => { snippetTarget = captureSnippetTarget(); openSluglineBuilder(); },
    shotTemplates: () => { switchView('production');
      const sel = $('#shotTplSelect'); if (sel) sel.focus(); },
    exampleProject: () => openExampleProject(),
    resetExampleProject: () => resetExampleProject(),
    writeStrip: () => toggleWriteStrip(),
    elementsMenu: () => { switchView('editor'); openElementsMenu(); },
  };
  if (handlers[id]) handlers[id]();
}
/* ---- command palette ---- */
let paletteIndex = 0, paletteResults = [], paletteReturnFocus = null;
function openPalette() {
  closePopovers(); hideElementPicker();
  const input0 = $('#paletteInput');
  input0.setAttribute('role', 'combobox');
  input0.setAttribute('aria-expanded', 'true');
  input0.setAttribute('aria-controls', 'paletteList');
  input0.setAttribute('aria-autocomplete', 'list');
  paletteReturnFocus = document.activeElement;
  $('#palette').hidden = false;
  const input = $('#paletteInput'); input.value = '';
  renderPaletteResults('');
  input.focus();
}
function closePalette() {
  $('#palette').hidden = true;
  const input = $('#paletteInput');
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  if (paletteReturnFocus && paletteReturnFocus.focus && document.contains(paletteReturnFocus))
    paletteReturnFocus.focus();
}
function renderPaletteResults(query) {
  paletteResults = L.filterCommands(L.COMMAND_DEFS, query, commandLabel).slice(0, 40);
  paletteIndex = 0;
  const list = $('#paletteList');
  list.innerHTML = paletteResults.length ? paletteResults.map((d, i) =>
    '<button type="button" class="palItem' + (i === 0 ? ' sel' : '') + '" role="option" id="palItem' + i +
    '" tabindex="-1" data-i="' + esc(i) +
    '" aria-selected="' + (i === 0) + '"><span class="palMain">' +
    icon(commandIconName(d), 15) + '<span class="btnLabel">' + esc(commandLabel(d)) + '</span></span>' +
    '<span>' + (d.shortcut ? '<span class="palHint">' + esc(d.shortcut) + '</span> ' : '') +
    '<span class="palGroup">' + esc(d.group) + '</span></span></button>').join('')
    : '<div class="palEmpty">' + icon('find', 15) + '<span>' + esc(T('paletteEmpty')) + '</span></div>';
  list.querySelectorAll('.palItem').forEach(el => {
    el.addEventListener('click', () => runPaletteItem(+el.dataset.i));
    el.addEventListener('mousemove', () => setPaletteIndex(+el.dataset.i));
  });
  setPaletteIndex(0);
}
function setPaletteIndex(i) {
  paletteIndex = Math.max(0, Math.min(paletteResults.length - 1, i));
  [...$('#paletteList').children].forEach((el, j) => {
    el.classList.toggle('sel', j === paletteIndex);
    el.setAttribute('aria-selected', j === paletteIndex ? 'true' : 'false');
    if (j === paletteIndex) el.scrollIntoView({ block: 'nearest' });
  });
  const input = $('#paletteInput');
  if (paletteResults.length) input.setAttribute('aria-activedescendant', 'palItem' + paletteIndex);
  else input.removeAttribute('aria-activedescendant');
}
function runPaletteItem(i) {
  const def = paletteResults[i]; if (!def) return;
  closePalette(); runCommand(def.id);
}
/* ---- floating element picker ---- */
function renderElementPicker() {
  const picker = $('#elementPicker');
  const cur = (state.blocks.find(x => x.id === focusId) || {}).kind;
  const kinds = ['sceneHeading','action','character','parenthetical','dialogue','transition','shot','centered','section'];
  picker.innerHTML = kinds.map(k =>
    '<button type="button" role="menuitem" data-kind="' + esc(k) + '" aria-pressed="' + (k === cur) + '"' +
    (k === cur ? ' class="active"' : '') + '>' + icon(ELEMENT_ICONS[k] || 'type', 14) +
    '<span class="btnLabel">' + esc(elementLabel(k)) + '</span></button>').join('')
    + '<span class="pickSep"></span>'
    + '<button type="button" role="menuitem" class="fmt" data-fmt="**" title="' + esc(T('bold')) + '" aria-label="' + esc(T('bold')) + '"><b>B</b></button>'
    + '<button type="button" role="menuitem" class="fmt" data-fmt="*" title="' + esc(T('italic')) + '" aria-label="' + esc(T('italic')) + '"><i>I</i></button>'
    + '<button type="button" role="menuitem" class="fmt" data-fmt="_" title="' + esc(T('underline')) + '" aria-label="' + esc(T('underline')) + '"><u>U</u></button>'
    + (cur === 'character'
      ? '<span class="pickSep"></span><span class="pickLbl">' + esc(PT('cueExtensionLabel')) + '</span>'
        + L.CUE_EXTENSIONS.map(ext => {
            const b = state.blocks.find(x => x.id === focusId);
            const on = b && L.splitCueExtension(b.text).ext === ext;
            return '<button type="button" role="menuitem" data-cue-ext="' + esc(ext) +
              '" aria-pressed="' + !!on + '"' + (on ? ' class="active"' : '') + '>' +
              esc(ext) + '</button>';
          }).join('')
      : '');
  picker.querySelectorAll('[data-kind]').forEach(b => {
    b.addEventListener('mousedown', e => {
      e.preventDefault(); setElementKind(b.dataset.kind); renderElementPicker();
    });
    b.addEventListener('click', e => { // keyboard activation (detail 0)
      if (e.detail !== 0) return;
      setElementKind(b.dataset.kind); hideElementPicker(); focusEditorBlock();
    });
  });
  picker.querySelectorAll('[data-cue-ext]').forEach(b => {
    b.addEventListener('mousedown', e => {
      e.preventDefault(); toggleCueExt(b.dataset.cueExt);
    });
    b.addEventListener('click', e => {
      if (e.detail !== 0) return;
      toggleCueExt(b.dataset.cueExt);
    });
  });
  picker.querySelectorAll('[data-fmt]').forEach(b => {
    b.addEventListener('mousedown', e => {
      e.preventDefault(); formatSelection(b.dataset.fmt);
    });
    b.addEventListener('click', e => {
      if (e.detail !== 0) return;
      formatSelection(b.dataset.fmt); hideElementPicker(); focusEditorBlock();
    });
  });
}
function showElementPicker(force) {
  const ta = document.activeElement;
  const picker = $('#elementPicker');
  if (!ta || !ta.classList || !ta.classList.contains('blk')) {
    if (force) toast(PT('cursorBlockFirst'), true);
    return;
  }
  if (!force && ta.selectionStart === ta.selectionEnd) { hideElementPicker(); return; }
  renderElementPicker();
  const r = ta.getBoundingClientRect();
  picker.hidden = false;
  const pw = picker.offsetWidth || 520;
  picker.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8)) + 'px';
  picker.style.top = Math.max(56, r.top - (picker.offsetHeight || 40) - 8) + 'px';
  if (force) { // keyboard-opened: move focus in so arrows/Tab/Enter work
    const cur = picker.querySelector('button.active') || picker.querySelector('button');
    if (cur) cur.focus();
  }
}
function hideElementPicker(restoreFocus) {
  const wasOpen = !$('#elementPicker').hidden;
  $('#elementPicker').hidden = true;
  if (restoreFocus && wasOpen) focusEditorBlock();
}
/* ================= v1.5.0 director workflow UI =================
   Coverage / Script Doctor / Table Read / Continuity / Production Package.
   All analysis in logic.js (core port); this layer renders + persists. */
function ensureDirector(st) {
  st = st || state;
  if (!st.director || typeof st.director !== 'object')
    st.director = L.normalizeState(st).director;
  const d = st.director;
  if (!Array.isArray(d.dismissedCoverage)) d.dismissedCoverage = [];
  if (!Array.isArray(d.continuityAnnotations)) d.continuityAnnotations = [];
  if (!d.voices || typeof d.voices !== 'object') d.voices = {};
  if (!d.package || typeof d.package !== 'object')
    d.package = L.normalizeState({}).director.package;
  if (!d.doctorThresholds || typeof d.doctorThresholds !== 'object')
    d.doctorThresholds = {};
  return d;
}
function jumpToBlock(blockId, sceneId) {
  const target = blockId && state.blocks.some(b => b.id === blockId) ? blockId : sceneId;
  if (!target) return;
  selSceneId = sceneId || selSceneId;
  switchView('editor');
  renderEditor(target);
  renderNavigator(); renderInspector();
  const ta = document.querySelector('textarea.blk[data-id="' + selAttr(target) + '"]');
  if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); }
}
const sevBadge = sev => '<span class="sev sev-' + esc(sev) + '">' +
  esc(PT('sev_' + sev)) + '</span>';

/* ---- Coverage (Produce) ---- */
const coverageMemo = qaMakeRevMemo();
function coverageReportNow() {
  return coverageMemo(stateRev, state.blocks, () => L.analyzeCoverage(state));
}
function renderCoverage() {
  const d = ensureDirector(state);
  const report = coverageReportNow();
  const dismissed = new Set(d.dismissedCoverage);
  const visibleGaps = report.gaps.filter(g => !dismissed.has(g.key));
  const el = $('#coverage'); if (!el) return;
  el.innerHTML = '<div class="dirHead"><h2>' + icon('coverage', 18) + '<span>' +
      esc(TT('coverage')) + '</span></h2>'
    + '<div class="dirScore"><b>' + esc(report.filmScore) + '</b><span>/100 · ' +
      esc(PT('coverageFilmScore')) + '</span></div>'
    + '<span class="dirMeta">' + esc(PT('coverageGaps', { count: visibleGaps.length,
        high: visibleGaps.filter(g => g.severity === 'high').length,
        medium: visibleGaps.filter(g => g.severity === 'medium').length,
        low: visibleGaps.filter(g => g.severity === 'low').length })) + '</span>'
    + (visibleGaps.length ? '<button id="covAcceptAll" class="primary">' + icon('check', 15) +
        '<span class="btnLabel">' + esc(PT('coverageAcceptAll')) + '</span></button>' : '')
    + (dismissed.size ? '<button id="covRestore" class="quiet">' +
        esc(PT('coverageRestoreDismissed', { count: dismissed.size })) + '</button>' : '')
    + '</div><p class="dirNote">' + esc(PT('coverageNote')) + '</p>'
    + (report.scenes.length ? report.scenes.map(s => {
        const gaps = s.gaps.filter(g => !dismissed.has(g.key));
        return '<section class="dirCard"><div class="dirCardHead">'
          + '<button class="quiet dirSceneLink" data-cov-jump="' + esc(s.sceneId) + '">'
          + esc(PT('sceneWord')) + ' ' + esc(sceneLabelOf(s.sceneId)) + ' · ' +
            esc(s.slugline) + '</button>'
          + '<span class="dirSceneScore">' + esc(s.score) + '/100</span></div>'
          + '<div class="scoreBar" role="img" aria-label="' + esc(s.score + '/100') +
            '"><i style="width:' + Math.max(0, Math.min(100, s.score)) + '%"></i></div>'
          + '<p class="dirMeta">' + esc(PT('coverageSceneMeta', {
              speakers: s.speakingCharacters.join(', ') || '—',
              beats: s.actionBeats, props: s.props.join(', ') || '—',
              shots: s.shots.length })) +
            (s.isNewLocation ? ' · ' + esc(PT('coverageNewLocation')) : '') + '</p>'
          + (s.omitted ? '<p class="dirMeta">' + esc(PT('coverageOmitted')) + '</p>'
            : s.empty ? '<p class="dirMeta">' + esc(PT('coverageEmpty')) + '</p>'
            : gaps.length ? gaps.map(g =>
              '<div class="dirGap">' + sevBadge(g.severity)
              + '<div class="dirGapBody"><p>' + esc(g.message) + '</p>'
              + '<p class="dirSuggest">' + esc(PT('coverageSuggested')) + ': <b>' +
                esc(g.suggestion.size) + ' ' + esc(g.suggestion.movement) + '</b> — ' +
                esc(g.suggestion.description) + '</p></div>'
              + '<div class="dirGapBtns"><button class="primary" data-cov-accept="' +
                esc(g.key) + '">' + icon('check', 14) + '<span class="btnLabel">' +
                esc(PT('acceptLabel')) + '</span></button>'
              + '<button class="quiet" data-cov-dismiss="' + esc(g.key) + '">' +
                esc(PT('dismissLabel')) + '</button></div></div>').join('')
            : '<p class="dirOk">' + icon('check', 14) + '<span>' +
              esc(PT('coverageFull')) + '</span></p>')
          + '</section>';
      }).join('')
      : emptyHTML('emptyOutline'));
  const acceptGap = gap => {
    state.shots.push(L.normalizeShotFields(Object.assign({ id: L.uid() }, L.coverageSuggestionShot(gap))));
    stateRev++; // coverage memo must see the new shot (accept-all loop)
  };
  el.querySelectorAll('[data-cov-accept]').forEach(b =>
    b.addEventListener('click', () => {
      const gap = report.gaps.find(g => g.key === b.dataset.covAccept);
      if (!gap) return;
      pushUndo(true); acceptGap(gap); markDirty(); renderCoverage();
      toast(PT('coverageShotAdded', { shot: shotNumber(state.shots[state.shots.length - 1]) }));
    }));
  el.querySelectorAll('[data-cov-dismiss]').forEach(b =>
    b.addEventListener('click', () => {
      pushUndo(true);
      if (!d.dismissedCoverage.includes(b.dataset.covDismiss))
        d.dismissedCoverage.push(b.dataset.covDismiss);
      markDirty(); renderCoverage();
    }));
  el.querySelectorAll('[data-cov-jump]').forEach(b =>
    b.addEventListener('click', () => jumpToBlock(b.dataset.covJump, b.dataset.covJump)));
  const all = $('#covAcceptAll');
  if (all) all.addEventListener('click', () => {
    pushUndo(true);
    // One report, one pass: re-analyzing coverage after every accepted
    // gap (and bumping stateRev per gap) froze large scripts.
    const CAP = 500;
    const candidates = visibleGaps;
    let added = 0;
    for (const gap of candidates.slice(0, CAP)) { acceptGap(gap); added++; }
    markDirty(); renderCoverage();
    if (candidates.length > CAP)
      toast((lang() === 'ro'
        ? 'Adăugate primele ' + added + ' din ' + candidates.length +
          ' sugestii (limită ' + CAP + '); restul rămân în listă.'
        : 'Added the first ' + added + ' of ' + candidates.length +
          ' suggestions (cap ' + CAP + '); the rest remain listed.'), true);
    else toast(PT('coverageAllAdded'));
  });
  const restore = $('#covRestore');
  if (restore) restore.addEventListener('click', () => {
    pushUndo(true); d.dismissedCoverage = []; markDirty(); renderCoverage();
  });
}

/* ---- Script Doctor (Analyze) ---- */
const doctorMemo = qaMakeRevMemo();
function doctorReportNow() {
  const d = ensureDirector(state);
  // thresholds/template are part of the memo identity via a cheap key object
  const key = state.blocks;
  const thKey = JSON.stringify(d.doctorThresholds || {}) + '|' +
    (state.templateId || 'feature');
  if (doctorMemo._thKey !== thKey) { doctorMemo._thKey = thKey; stateRev++; }
  return doctorMemo(stateRev, key, () => L.analyzeScript(state,
    { templateId: state.templateId || 'feature', thresholds: d.doctorThresholds }));
}
function renderDoctor() {
  const el = $('#doctor'); if (!el) return;
  const report = doctorReportNow();
  const p = report.protagonist;
  el.innerHTML = '<div class="dirHead"><h2>' + icon('doctor', 18) + '<span>' +
      esc(TT('doctor')) + '</span></h2>'
    + '<span class="dirMeta">' + esc(PT('doctorFindings', {
        count: report.summary.total, high: report.summary.bySeverity.high,
        medium: report.summary.bySeverity.medium,
        low: report.summary.bySeverity.low })) + '</span>'
    + '<button id="docThresholds" class="quiet">' + icon('settings', 14) +
      '<span class="btnLabel">' + esc(PT('doctorThresholds')) + '</span></button></div>'
    + '<p class="dirNote">' + esc(PT('doctorMethod')) + '</p>'
    + '<p class="dirMeta">' + esc(PT('doctorStats', {
        scenes: report.stats.sceneCount, lines: report.stats.dialogueLines,
        dialogue: report.stats.dialogueWords, action: report.stats.actionWords })) + '</p>'
    + (p ? '<p class="dirMeta">' + esc(PT('doctorProtagonist', { name: p.name,
        share: p.dialogueSharePct, present: p.scenesPresent, scenes: p.sceneCount,
        questions: p.questionLines, statements: p.statementLines })) + '</p>' : '')
    + (report.findings.length
      ? ['high', 'medium', 'low'].map(sev => {
          const list = report.findings.filter(f => f.severity === sev);
          if (!list.length) return '';
          return '<h3 class="dirGroup">' + sevBadge(sev) + '<span>' +
            esc(PT('sev_' + sev)) + ' (' + list.length + ')</span></h3>'
            + list.map(f => '<button type="button" class="dirFinding" data-doc-jump="' +
                esc(f.blockId || f.sceneId || '') + '" data-doc-scene="' +
                esc(f.sceneId || '') + '">'
              + '<span class="dirFindingTitle">' + esc(f.title) + '</span>'
              + '<span class="dirMeta">' + esc(f.category) +
                (f.sceneNumber ? ' · ' + esc(PT('sceneWord')) + ' ' +
                  esc(sceneLabelOf(f.sceneId)) : '') + '</span>'
              + '<blockquote>' + esc(f.evidence) + '</blockquote>'
              + '<span class="dirSuggest">' + esc(f.suggestion) + '</span></button>').join('');
        }).join('')
      : '<p class="dirOk">' + icon('check', 15) + '<span>' +
        esc(PT('doctorNoFindings')) + '</span></p>');
  el.querySelectorAll('[data-doc-jump]').forEach(b =>
    b.addEventListener('click', () =>
      jumpToBlock(b.dataset.docJump || null, b.dataset.docScene || null)));
  const th = $('#docThresholds');
  if (th) th.addEventListener('click', () => { toggleSettingsPop(); });
}

/* ---- Table Read (Analyze; palette from anywhere) ---- */
const tablePlayer = { playing: false, paused: false, index: -1, timer: null,
  queue: [], simulated: false, generation: 0 };
function tableReadNow() {
  const d = ensureDirector(state);
  const voiceNames = (window.speechSynthesis && speechSynthesis.getVoices)
    ? speechSynthesis.getVoices().map(v => v.name) : [];
  return L.buildTableRead(state, d.voices, { voiceNames: [] });
}
function stopTableRead(silent) {
  tablePlayer.generation++; // stale utterance callbacks must not advance
  if (window.speechSynthesis) try { speechSynthesis.cancel(); } catch (e) {}
  clearTimeout(tablePlayer.timer); tablePlayer.timer = null;
  tablePlayer.playing = false; tablePlayer.paused = false; tablePlayer.index = -1;
  if (!silent && currentView === 'tableread') renderTableRead();
  else highlightCue(-1);
}
function highlightCue(index) {
  document.querySelectorAll('.cueRow').forEach(row => {
    const on = +row.dataset.cue === index;
    row.classList.toggle('playing', on);
    if (on) row.scrollIntoView({ block: 'nearest' });
  });
  const now = $('#cueNow');
  if (now) {
    const cue = tablePlayer.queue[index];
    now.textContent = cue ? cue.speaker + ': ' + cue.text : '';
  }
}
function speakCue(index, generation) {
  const gen = generation == null ? tablePlayer.generation : generation;
  if (gen !== tablePlayer.generation) return;
  const cue = tablePlayer.queue[index];
  if (!cue) { stopTableRead(); toast(PT('tableReadDone')); return; }
  tablePlayer.index = index; highlightCue(index);
  const advance = () => {
    if (gen !== tablePlayer.generation) return;
    if (!tablePlayer.playing || tablePlayer.paused) return;
    if (tablePlayer.index !== index) return;
    tablePlayer.timer = setTimeout(() => speakCue(index + 1, gen),
      Math.max(0, cue.pauseAfterSec * 1000));
  };
  if (tablePlayer.simulated || !window.speechSynthesis ||
      typeof SpeechSynthesisUtterance === 'undefined') {
    tablePlayer.timer = setTimeout(advance, Math.max(300, cue.estSec * 1000));
    return;
  }
  const u = new SpeechSynthesisUtterance(cue.text);
  u.pitch = cue.voice.pitch; u.rate = cue.voice.rate;
  if (cue.voice.volume != null) u.volume = cue.voice.volume;
  u.lang = polishLang() === 'ro' ? 'ro-RO' : 'en-US';
  if (cue.voice.voiceName) {
    const v = speechSynthesis.getVoices().find(x => x.name === cue.voice.voiceName);
    if (v) { u.voice = v; u.lang = v.lang; }
  }
  u.onend = advance;
  u.onerror = advance;
  speechSynthesis.speak(u);
}
function playTableRead(fromIndex) {
  const read = tableReadNow();
  tablePlayer.queue = read.queue;
  if (!read.queue.length) { toast(PT('tableReadEmpty'), true); return; }
  stopTableRead(true);
  tablePlayer.queue = read.queue;
  tablePlayer.simulated = !(window.speechSynthesis &&
    typeof SpeechSynthesisUtterance !== 'undefined');
  tablePlayer.generation++;
  tablePlayer.playing = true; tablePlayer.paused = false;
  if (currentView === 'tableread') renderTableRead();
  speakCue(fromIndex || 0, tablePlayer.generation);
}
function pauseTableRead() {
  if (!tablePlayer.playing) return;
  if (tablePlayer.paused) {
    tablePlayer.paused = false;
    tablePlayer.generation++;
    if (!tablePlayer.simulated && window.speechSynthesis) speechSynthesis.resume();
    else speakCue(Math.max(0, tablePlayer.index), tablePlayer.generation);
  } else {
    tablePlayer.generation++; // in-flight utterance chain is stale now
    tablePlayer.paused = true;
    clearTimeout(tablePlayer.timer);
    if (!tablePlayer.simulated && window.speechSynthesis) speechSynthesis.pause();
  }
  if (currentView === 'tableread') renderTableRead();
}
function exportReadingScript() {
  const read = tableReadNow();
  saveText(L.sanitizeFilename(state.title, 'screenplay') + '-table-read.txt',
    L.renderReadingScript(read.queue, state.title));
}
function renderTableRead() {
  const el = $('#tableread'); if (!el) return;
  const d = ensureDirector(state);
  const read = tableReadNow();
  if (!tablePlayer.playing) tablePlayer.queue = read.queue;
  const voices = (window.speechSynthesis && speechSynthesis.getVoices)
    ? speechSynthesis.getVoices() : [];
  const hasTts = !!(window.speechSynthesis &&
    typeof SpeechSynthesisUtterance !== 'undefined');
  const voiceOpts = current => '<option value="">' + esc(PT('tableReadDefaultVoice')) +
    '</option>' + voices.map(v => '<option value="' + esc(v.name) + '"' +
      (v.name === current ? ' selected' : '') + '>' + esc(v.name) +
      (v.lang ? ' (' + esc(v.lang) + ')' : '') + '</option>').join('');
  el.innerHTML = '<div class="dirHead"><h2>' + icon('tableread', 18) + '<span>' +
      esc(TT('tableread')) + '</span></h2>'
    + '<span class="dirMeta">' + esc(PT('tableReadMeta', {
        cues: read.queue.length, time: L.formatTimestamp(read.totalSec) })) + '</span>'
    + '<button id="trPlay" class="primary">' +
      icon(tablePlayer.playing && !tablePlayer.paused ? 'pause' : 'play', 15) +
      '<span class="btnLabel">' + esc(PT(tablePlayer.playing
        ? (tablePlayer.paused ? 'tableReadResume' : 'tableReadPause')
        : 'tableReadPlay')) + '</span></button>'
    + (tablePlayer.playing ? '<button id="trStop" class="quiet">' + icon('stop', 14) +
        '<span class="btnLabel">' + esc(PT('tableReadStop')) + '</span></button>' : '')
    + '<button id="trExport" class="quiet">' + icon('download', 14) +
      '<span class="btnLabel">' + esc(PT('tableReadExport')) + '</span></button></div>'
    + '<p class="dirNote">' + esc(PT(hasTts ? 'tableReadNote' : 'tableReadNoTts')) + '</p>'
    + '<p id="cueNow" class="cueNow" aria-live="polite"></p>'
    + foldHTML(PT('tableReadVoices'), '<div class="voiceGrid">'
    + read.assignments.map(a => {
        const key = a.character;
        return '<div class="voiceCard"><b>' + esc(a.character === 'NARRATOR'
            ? PT('narratorLabel') : a.character) + '</b>'
          + '<span class="dirMeta">' + esc(PT('tableReadSpeaking', {
              time: L.formatTimestamp(read.perCharacterSec[a.character] || 0) })) + '</span>'
          + '<label>' + esc(PT('tableReadVoice')) +
            '<select data-voice-name="' + esc(key) + '" aria-label="' +
            esc(PT('tableReadVoice')) + ' ' + esc(key) + '">' +
            voiceOpts(a.voiceName || '') + '</select></label>'
          + '<label>' + esc(PT('tableReadPitch')) + ' <span>' + a.pitch.toFixed(2) +
            '</span><input type="range" min="0.5" max="2" step="0.01" value="' +
            a.pitch + '" data-voice-pitch="' + esc(key) + '" aria-label="' +
            esc(PT('tableReadPitch')) + ' ' + esc(key) + '"></label>'
          + '<label>' + esc(PT('tableReadRate')) + ' <span>' + a.rate.toFixed(2) +
            '</span><input type="range" min="0.5" max="2" step="0.01" value="' +
            a.rate + '" data-voice-rate="' + esc(key) + '" aria-label="' +
            esc(PT('tableReadRate')) + ' ' + esc(key) + '"></label></div>';
      }).join('')
    + '</div>') + '<h3>' + esc(PT('tableReadCues')) + '</h3><div class="cueList">'
    + (read.queue.length ? read.queue.map(cue =>
        '<button type="button" class="cueRow' +
          (tablePlayer.index === cue.index && tablePlayer.playing ? ' playing' : '') +
          '" data-cue="' + cue.index + '"><span class="cueScene">' +
          esc(cue.sceneNumber ? PT('sceneWord') + ' ' + cue.sceneNumber : '—') +
          '</span><span class="cueSpeaker">' + esc(cue.speaker) + '</span>' +
          '<span class="cueText">' + esc(cue.kind === 'direction'
            ? '(' + cue.text + ')' : cue.text) + '</span>' +
          '<span class="cueTime">' + cue.estSec.toFixed(1) + 's</span></button>').join('')
      : emptyHTML('emptyDialogue'))
    + '</div>';
  const setVoice = (name, patch) => {
    pushUndo(false); // coalesced: slider drags = one undo step
    if (patch.pitch != null) patch.pitch =
      Math.max(0.5, Math.min(2, Number(patch.pitch) || 1));
    if (patch.rate != null) patch.rate =
      Math.max(0.5, Math.min(2, Number(patch.rate) || 1));
    const cur = read.assignments.find(a => a.character === name) || {};
    d.voices[name] = Object.assign({ voiceName: cur.voiceName || '',
      pitch: cur.pitch, rate: cur.rate }, d.voices[name] || {}, patch);
    if (!d.voices[name].voiceName) delete d.voices[name].voiceName;
    markDirty();
  };
  el.querySelectorAll('[data-voice-name]').forEach(sel =>
    sel.addEventListener('change', () => {
      setVoice(sel.dataset.voiceName, { voiceName: sel.value }); renderTableRead();
    }));
  el.querySelectorAll('[data-voice-pitch]').forEach(inp =>
    inp.addEventListener('change', () => {
      setVoice(inp.dataset.voicePitch, { pitch: parseFloat(inp.value) });
      renderTableRead();
    }));
  el.querySelectorAll('[data-voice-rate]').forEach(inp =>
    inp.addEventListener('change', () => {
      setVoice(inp.dataset.voiceRate, { rate: parseFloat(inp.value) });
      renderTableRead();
    }));
  $('#trPlay').addEventListener('click', () => {
    if (tablePlayer.playing) pauseTableRead(); else playTableRead(0);
  });
  const stop = $('#trStop');
  if (stop) stop.addEventListener('click', () => stopTableRead());
  $('#trExport').addEventListener('click', exportReadingScript);
  el.querySelectorAll('[data-cue]').forEach(row =>
    row.addEventListener('click', () => playTableRead(+row.dataset.cue)));
  if (tablePlayer.playing) highlightCue(tablePlayer.index);
}
if (window.speechSynthesis && speechSynthesis.addEventListener)
  speechSynthesis.addEventListener('voiceschanged', () => {
    if (currentView === 'tableread' && !tablePlayer.playing) renderTableRead();
  });

/* ---- Continuity (Produce) ---- */
function renderContinuity() {
  const el = $('#continuity'); if (!el) return;
  const d = ensureDirector(state);
  const report = L.trackContinuity(state, d.continuityAnnotations);
  const sceneOpts = scenes().map(s => '<option value="' + esc(s.id) + '">' +
    esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</option>').join('');
  const subjects = [...new Set([
    ...state.tags.filter(t => ['Props','Wardrobe','Makeup/Hair'].includes(t.category))
      .map(t => t.label),
    ...L.speakingCharacters(state)])];
  el.innerHTML = '<div class="dirHead"><h2>' + icon('continuity', 18) + '<span>' +
      esc(TT('continuity')) + '</span></h2>'
    + '<span class="dirMeta">' + esc(PT('continuityMeta', {
        warnings: report.totalWarnings, subjects: report.timelines.length })) +
      '</span></div>'
    + '<p class="dirNote">' + esc(PT('continuityNote')) + '</p>'
    + foldHTML(PT('continuityAdd'), '<form id="contForm" class="dirForm">'
    + '<label>' + esc(PT('sceneWord')) + '<select id="contScene">' + sceneOpts + '</select></label>'
    + '<label>' + esc(PT('continuityKind')) + '<select id="contKind">'
    + ['prop','wardrobe','character','makeup'].map(k =>
        '<option value="' + k + '">' + esc(PT('contKind_' + k)) + '</option>').join('')
    + '</select></label>'
    + '<label>' + esc(PT('continuitySubject')) +
      '<input id="contSubject" list="contSubjects" required placeholder="' +
      esc(PT('continuitySubjectPlaceholder')) + '"><datalist id="contSubjects">' +
      subjects.map(s => '<option value="' + esc(s) + '">').join('') + '</datalist></label>'
    + '<label>' + esc(PT('continuityState')) +
      '<input id="contState" required placeholder="' +
      esc(PT('continuityStatePlaceholder')) + '"></label>'
    + '<label>' + esc(PT('notesWord')) + '<input id="contNote" placeholder="' +
      esc(PT('continuityNotePlaceholder')) + '"></label>'
    + '<button class="primary">' + icon('plus', 14) + '<span class="btnLabel">' +
      esc(PT('continuityAdd')) + '</span></button></form>')
    + '<h3>' + esc(PT('continuityWarnings')) + '</h3>'
    + (report.warnings.length ? report.warnings.map(w =>
        '<button type="button" class="dirFinding" data-cont-jump="' + esc(w.sceneId) + '">'
        + '<span>' + sevBadge(w.severity) + ' <span class="dirFindingTitle">' +
          esc(w.kind) + ' · ' + esc(PT('sceneWord')) + ' ' +
          esc(sceneLabelOf(w.sceneId)) + '</span></span>'
        + '<span class="dirSuggest">' + esc(w.message) + '</span></button>').join('')
      : '<p class="dirOk">' + icon('check', 15) + '<span>' +
        esc(PT('continuityClean')) + '</span></p>')
    + '<h3>' + esc(PT('continuityTimelines')) + '</h3>'
    + (report.timelines.length ? report.timelines.map(t =>
        '<section class="dirCard"><div class="dirCardHead"><b>' + esc(t.subject) +
        '</b><span class="dirMeta">' + esc(PT('contKind_' + t.kind)) + ' · ' +
        esc(PT('sceneWord')) + ' ' + esc(t.firstSceneNumber) + '–' +
        esc(t.lastSceneNumber) + '</span></div>'
        + t.appearances.map(a => '<div class="contRow"><button class="quiet" ' +
            'data-cont-jump="' + esc(a.sceneId) + '">' + esc(PT('sceneWord')) + ' ' +
            esc(sceneLabelOf(a.sceneId)) + '</button><span>' +
            esc(a.state || PT('continuityPresentNoState')) +
            (a.note ? ' — ' + esc(a.note) : '') + '</span>' +
            '<span class="dirMeta">' + esc(a.source) + '</span></div>').join('')
        + (t.absentSceneNumbers.length ? '<p class="dirMeta">' +
            esc(PT('continuityAbsent', { scenes: t.absentSceneNumbers.join(', ') })) +
            '</p>' : '')
        + '</section>').join('')
      : '<p class="dirMeta">' + esc(PT('continuityEmpty')) + '</p>')
    + (d.continuityAnnotations.length
      ? '<h3>' + esc(PT('continuityAnnotations')) + '</h3>' +
        d.continuityAnnotations.map(a => '<div class="contRow"><span>' +
          esc(PT('sceneWord')) + ' ' + esc(sceneLabelOf(a.sceneId)) + ' · ' +
          esc(a.subject) + ': ' + esc(a.state) +
          (a.note ? ' — ' + esc(a.note) : '') + '</span>' +
          '<button class="del" data-cont-del="' + esc(a.id) + '" aria-label="' +
          esc(PT('deleteLabel')) + '">×</button></div>').join('')
      : '');
  $('#contForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!scenes().length) { toast(PT('writeSceneFirst'), true); return; }
    pushUndo(true);
    d.continuityAnnotations.push({ id: L.uid(), sceneId: $('#contScene').value,
      subjectKind: $('#contKind').value, subject: $('#contSubject').value.trim(),
      state: $('#contState').value.trim(), note: $('#contNote').value.trim() });
    markDirty(); renderContinuity(); toast(PT('continuityAdded'));
  });
  el.querySelectorAll('[data-cont-jump]').forEach(b =>
    b.addEventListener('click', () => jumpToBlock(b.dataset.contJump, b.dataset.contJump)));
  el.querySelectorAll('[data-cont-del]').forEach(b =>
    b.addEventListener('click', () => {
      pushUndo(true);
      d.continuityAnnotations = d.continuityAnnotations
        .filter(a => a.id !== b.dataset.contDel);
      markDirty(); renderContinuity();
    }));
}

/* ---- Production Package (Produce) ---- */
function harvestPackageForm() {
  const form = $('#pkgForm');
  if (!form) return false;
  const f = ensureDirector(state).package;
  const before = JSON.stringify(f);
  const val = id => { const el = $('#' + id);
    return el ? el.value.trim() : null; };
  const set = (key, id) => { const v = val(id); if (v !== null) f[key] = v; };
  set('director', 'pkgDirector'); set('contactEmail', 'pkgContact');
  set('language', 'pkgLanguage'); set('country', 'pkgCountry');
  set('logline', 'pkgLogline'); set('synopsis', 'pkgSynopsis');
  set('treatment', 'pkgTreatment'); set('directorStatement', 'pkgStatement');
  if ($('#pkgRuntime')) f.runtimeMin = Math.max(0, Math.min(10000,
    parseFloat($('#pkgRuntime').value) || 0));
  if ($('#pkgStills')) f.stillsCount = Math.max(0, Math.min(1000,
    Math.trunc(parseFloat($('#pkgStills').value) || 0)));
  if ($('#pkgSubtitles')) f.subtitles = $('#pkgSubtitles').value
    .split(',').map(x => x.trim()).filter(Boolean).slice(0, 50);
  if ($('#pkgPoster')) f.posterReady = !!$('#pkgPoster').checked;
  const changed = JSON.stringify(f) !== before;
  if (changed) markDirty();
  return changed;
}
function packageInputNow() {
  harvestPackageForm(); // unsaved typed fields count, exports stay fresh
  const d = ensureDirector(state);
  const f = d.package;
  const cast = [...new Set([...L.speakingCharacters(state),
    ...state.tags.filter(t => t.category === 'Cast').map(t => t.label)])];
  const locations = [...new Set(L.directorScenes(state)
    .map(s => s.location).filter(Boolean))];
  const budgetTotal = state.budget && state.budget.items.length
    ? L.budgetTotals(state.budget).total : undefined;
  return { title: state.title, author: state.author, director: f.director,
    logline: f.logline, synopsis: f.synopsis, treatment: f.treatment,
    directorStatement: f.directorStatement,
    // Completeness reflects reality: PDF only when this build can
    // render one; tags/days pointing at deleted scenes do not count.
    scriptFormats: (window.api && window.api.renderPdf)
      ? ['pdf', 'fountain', 'fdx'] : ['fountain', 'fdx'],
    hasBreakdown: state.tags.some(t =>
      scenes().some(sc => sc.id === t.sceneId)),
    hasSchedule: (state.schedule.days || []).some(day =>
      (day.sceneIds || []).some(id => scenes().some(sc => sc.id === id))),
    hasBudget: !!(state.budget && state.budget.items.length),
    budgetTotal, currency: state.budget && state.budget.currency,
    cast, locations,
    runtimeMin: f.runtimeMin > 0 ? f.runtimeMin
      : Math.max(1, Math.round(L.totalPages(state.blocks))),
    language: f.language, country: f.country, contactEmail: f.contactEmail,
    stillsCount: f.stillsCount, posterReady: f.posterReady,
    subtitles: f.subtitles };
}
function packageReportNow() {
  const d = ensureDirector(state);
  const input = packageInputNow();
  return { input, pkg: L.buildProductionPackage(input, d.package.profile) };
}
function breakdownCsvText() {
  return L.csv([['Scene','Eighths','Category','Element'],
    ...state.tags.map(t => { const s = scenes().find(x => x.id === t.sceneId);
      return [s ? sceneLabelOf(s.id) + '. ' + s.heading : '(deleted scene)',
        s ? L.formatEighths(s.eighths) : '', t.category, t.label]; })]);
}
function scheduleCsvText() {
  const rows = [['Day','Date','Scene','Heading','Eighths','Characters']];
  const placed = new Set();
  (state.schedule.days || []).forEach(day => {
    day.sceneIds.forEach(id => {
      placed.add(id);
      const s = scenes().find(x => x.id === id);
      if (s) rows.push([day.label, day.date || '', sceneLabelOf(s.id), s.heading,
        L.formatEighths(s.eighths), s.characters.join(', ')]);
    });
  });
  scenes().filter(s => !placed.has(s.id)).forEach(s =>
    rows.push(['Unassigned', '', sceneLabelOf(s.id), s.heading,
      L.formatEighths(s.eighths), s.characters.join(', ')]));
  return L.csv(rows);
}
function shotListCsvText() {
  ensureBoards(state);
  return L.shotListCSV(state);
}
async function exportPackageIndex(kind) {
  const { input, pkg } = packageReportNow();
  const base = L.sanitizeFilename(state.title, 'screenplay') + '-' + pkg.profile + '-package';
  if (kind === 'html')
    await saveText(base + '.html', L.renderPackageIndexHtml(pkg, input));
  else
    await saveText(base + '.md', L.renderPackageIndexMarkdown(pkg, input));
}
async function exportPackageZip() {
  const { input, pkg } = packageReportNow();
  const base = L.sanitizeFilename(state.title, 'screenplay');
  const entries = [
    { name: 'package-index.md', data: L.renderPackageIndexMarkdown(pkg, input) },
    { name: 'package-index.html', data: L.renderPackageIndexHtml(pkg, input) },
    { name: base + '.fountain', data: L.toFountain(state) },
    { name: base + '.fdx', data: L.toFDX(state) },
  ];
  if (state.tags.length) entries.push({ name: 'breakdown.csv', data: breakdownCsvText() });
  if (state.shots.length) entries.push({ name: 'shot-list.csv', data: shotListCsvText() });
  if ((state.schedule.days || []).length)
    entries.push({ name: 'schedule.csv', data: scheduleCsvText() });
  if (state.budget && state.budget.items.length)
    entries.push({ name: 'budget.csv', data: L.budgetCSV(state.budget) });
  // Real PDF inside the bundle when the desktop bridge can render bytes.
  let pdfNote = '';
  if (window.api && window.api.renderPdf) {
    try {
      const st = settings();
      const b64 = await window.api.renderPdf({ html: printBody(),
        pageSize: st.pageSize, headerText: '', pageNumStyle: 'none',
        printBackground: true });
      if (b64) entries.splice(2, 0,
        { name: base + '.pdf', data: bytesFromBase64(b64) });
      else pdfNote = PT('packagePdfSkipped');
    } catch (e) { pdfNote = PT('packagePdfSkipped'); }
  } else pdfNote = PT('packagePdfSkipped');
  if (curBoard().cards.length) {
    try {
      const png = await boardPngBytes();
      if (png) entries.push({ name: 'storyboard-' +
        L.sanitizeFilename(curBoard().name, 'board') + '.png', data: png });
    } catch (e) { /* board PNG is a bonus in the bundle */ }
  }
  try {
    const bytes = L.zipStore(entries);
    const name = base + '-' + pkg.profile + '-package.zip';
    if (window.api && window.api.saveBinary) {
      const p = await window.api.saveBinary({ defaultName: name,
        base64: base64FromBytes(bytes),
        filters: [{ name: 'Zip archive', extensions: ['zip'] },
          { name: 'All Files', extensions: ['*'] }] });
      if (p) toast(PT('packageZipSaved', { path: p }) +
        (pdfNote ? ' ' + pdfNote : ''));
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      if (pdfNote) toast(pdfNote, true);
    }
  } catch (e) { toast(PT('errGeneric', { what: 'ZIP', msg: e.message }), true); }
}
function renderPackage() {
  const el = $('#package'); if (!el) return;
  const d = ensureDirector(state);
  const f = d.package;
  const { pkg } = packageReportNow();
  const field = (id, label, value, area, ph) => '<label>' + esc(label) +
    (area ? '<textarea id="' + esc(id) + '" rows="' + esc(area) + '" placeholder="' +
        esc(ph || '') + '">' + esc(value || '') + '</textarea>'
      : '<input id="' + esc(id) + '" value="' + esc(value || '') +
        '" placeholder="' + esc(ph || '') + '">') + '</label>';
  el.innerHTML = '<div class="dirHead"><h2>' + icon('package', 18) + '<span>' +
      esc(TT('package')) + '</span></h2>'
    + '<div class="dirScore"><b>' + esc(pkg.completenessPct) + '%</b><span>' +
      esc(PT('packageComplete')) + ' · ' + esc(pkg.overallCompletenessPct) + '% ' +
      esc(PT('packageOverall')) + '</span></div>'
    + '<button id="pkgZip" class="primary">' + icon('package', 15) +
      '<span class="btnLabel">' + esc(PT('packageExportZip')) + '</span></button>'
    + foldHTML(PT('foldExports'),
        '<button id="pkgMd" class="quiet">' + icon('download', 14) +
        '<span class="btnLabel">' + esc(PT('packageIndexMd')) + '</span></button>'
        + '<button id="pkgHtml" class="quiet">' + icon('download', 14) +
        '<span class="btnLabel">' + esc(PT('packageIndexHtml')) + '</span></button>'
        + '<button id="pkgPdf" class="quiet">' + icon('pdf', 14) +
        '<span class="btnLabel">' + esc(TT('exportPdf')) + '</span></button>',
        'foldInline') + '</div>'
    + '<div class="scoreBar" role="img" aria-label="' + esc(pkg.completenessPct) +
      '%"><i style="width:' + Math.max(0, Math.min(100, Number(pkg.completenessPct) || 0)) + '%"></i></div>'
    + '<div class="seg" role="group" aria-label="' + esc(PT('packageProfile')) + '">'
    + L.PACKAGE_PROFILES.map(pr => '<button type="button" data-pkg-profile="' + esc(pr) +
        '" aria-pressed="' + (f.profile === pr) + '"' +
        (f.profile === pr ? ' class="active"' : '') + '>' +
        esc(PT('packageProfile_' + pr)) + '</button>').join('') + '</div>'
    + '<p class="dirNote">' + esc(PT('packageNote')) + '</p>'
    + foldHTML(PT('foldPackageFields'), '<form id="pkgForm" class="dirForm pkgForm">'
    + field('pkgDirector', PT('packageDirector'), f.director)
    + field('pkgContact', PT('packageContact'), f.contactEmail, 0, 'name@example.com')
    + field('pkgLanguage', PT('packageLanguage'), f.language, 0, 'Romanian')
    + field('pkgCountry', PT('packageCountry'), f.country, 0, 'Romania')
    + field('pkgLogline', PT('packageLogline'), f.logline, 2)
    + field('pkgSynopsis', PT('packageSynopsis'), f.synopsis, 5)
    + field('pkgTreatment', PT('packageTreatment'), f.treatment, 5)
    + field('pkgStatement', PT('packageStatement'), f.directorStatement, 4)
    + '<label>' + esc(PT('packageRuntime')) +
      '<input id="pkgRuntime" type="number" min="0" step="1" value="' +
      (f.runtimeMin || '') + '" placeholder="' + L.totalPages(state.blocks) + '"></label>'
    + '<label>' + esc(PT('packageStills')) +
      '<input id="pkgStills" type="number" min="0" step="1" value="' +
      (f.stillsCount || 0) + '"></label>'
    + '<label>' + esc(PT('packageSubtitles')) +
      '<input id="pkgSubtitles" value="' + esc(f.subtitles.join(', ')) +
      '" placeholder="en, fr"></label>'
    + '<label class="check"><input type="checkbox" id="pkgPoster"' +
      (f.posterReady ? ' checked' : '') + '><span>' +
      esc(PT('packagePoster')) + '</span></label>'
    + '<button class="primary">' + icon('check', 14) + '<span class="btnLabel">' +
      esc(PT('packageSaveFields')) + '</span></button></form>')
    + (pkg.warnings.length ? '<h3>' + esc(PT('packageWarnings')) + '</h3>' +
        pkg.warnings.map(w => '<p class="dirWarn">' + esc(w) + '</p>').join('') : '')
    + '<h3>' + esc(PT('packageChecklist')) + '</h3><table class="dirTable"><thead><tr>' +
      '<th></th><th>' + esc(PT('packageItem')) + '</th><th>' +
      esc(PT('packageRequired')) + '</th><th>' + esc(PT('packageDetail')) +
      '</th></tr></thead><tbody>'
    + pkg.items.map(item => '<tr class="' + (item.present ? '' : 'missing') +
        '"><td>' + (item.present ? icon('check', 14) : icon('close', 14)) +
        '</td><td>' + esc(item.label) + '</td><td>' +
        esc(item.required ? PT('yesWord') : PT('noWord')) + '</td><td>' +
        esc(item.detail) + '</td></tr>').join('')
    + '</tbody></table>';
  el.querySelectorAll('[data-pkg-profile]').forEach(b =>
    b.addEventListener('click', () => {
      pushUndo(true);
      harvestPackageForm(); // profile switch must not drop typed text
      f.profile = b.dataset.pkgProfile; markDirty(); renderPackage();
    }));
  $('#pkgForm').addEventListener('submit', e => {
    e.preventDefault(); pushUndo(true);
    harvestPackageForm();
    markDirty(); renderPackage(); toast(PT('packageFieldsSaved'));
  });
  $('#pkgZip').addEventListener('click', exportPackageZip);
  $('#pkgMd').addEventListener('click', () => exportPackageIndex('md'));
  $('#pkgHtml').addEventListener('click', () => exportPackageIndex('html'));
  $('#pkgPdf').addEventListener('click', exportPdf);
}

/* ---- workflow bar: stage purpose + progress + one quiet next step ---- */
function workflowProgressNow(withFlags, stage) {
  let flags = 0, coverageScore = null, doctorFindings = null;
  // Write stage shows scenes/pages only: running coverage+doctor on
  // every typing-driven chrome refresh was pure waste.
  if (stage !== 'write' && stage !== 'plan') {
    try { coverageScore = coverageReportNow().filmScore; } catch (e) {}
  }
  if (stage === 'analyze' || stage == null) {
    try { doctorFindings = doctorReportNow().summary.total; } catch (e) {}
  }
  if (withFlags) try {
    const r = L.readabilityReport(state.blocks);
    flags = ((r.longDialogue || []).length) + ((r.repeatedWords || []).length) +
      ((r.repeatedPhrases || []).length);
  } catch (e) { flags = 0; }
  return qaWorkflowProgress(state, {
    pages: pagination ? pagination.pageCount : L.totalPages(state.blocks),
    readabilityFlags: flags, coverageScore, doctorFindings });
}
function renderWorkflow(force) {
  const bar = $('#stageBar'); if (!bar) return;
  const stage = L.modeOfView(currentView);
  const def = STAGE_DEFS.find(d => d.id === stage) || STAGE_DEFS[0];
  const purpose = $('#stagePurpose');
  if (purpose) { purpose.textContent = PT(def.purposeKey); purpose.title = PT(def.purposeKey); }
  const p = workflowProgressNow(stage === 'analyze', stage);
  const prog = $('#stageProgress');
  if (prog) {
    const budget = p.budgetItems
      ? p.budgetTotal.toLocaleString(polishLang() === 'ro' ? 'ro-RO' : 'en-US',
          { minimumFractionDigits: Number.isInteger(p.budgetTotal) ? 0 : 2,
            maximumFractionDigits: 2 }) + ' ' + p.budgetCurrency
      : '—';
    const pl = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const ro = polishLang() === 'ro';
    prog.textContent = stage === 'write'
      ? pl(p.scenes, ro ? 'scenă' : 'scene', ro ? 'scene' : 'scenes') + ' · ' +
        pl(p.pages, ro ? 'pagină' : 'page', ro ? 'pagini' : 'pages')
      : stage === 'plan' ? PT('progPlan', p)
      : stage === 'produce'
        ? pl(p.shots, ro ? 'cadru' : 'shot', ro ? 'cadre' : 'shots') + ' · ' +
          pl(p.tags, ro ? 'etichetă' : 'tag', ro ? 'etichete' : 'tags') + ' · ' +
          pl(p.days, ro ? 'zi' : 'day', ro ? 'zile' : 'days') + ' · ' + budget +
          (p.coverageScore != null ? ' · ' +
            PT('progProduceCoverage', { score: p.coverageScore }) : '')
      : PT('progAnalyze', { share: p.dialogueShare, flags: p.readabilityFlags }) +
          (p.doctorFindings != null ? ' · ' +
            PT('progAnalyzeDoctor', { count: p.doctorFindings }) : '');
    prog.title = prog.textContent; // full stats always accessible
  }
  const holder = $('#nextStep'); if (!holder) return;
  const step = qaNextStep(p, stage);
  const sigBase = qaNextStepSig(p, step.id);
  let dismissed = '';
  try { dismissed = localStorage.getItem('scenarist-next-dismissed') || ''; } catch (e) {}
  if (dismissed === sigBase) { holder.hidden = true; holder.innerHTML = ''; lastNextSig = ''; return; }
  const sig = sigBase + '|' + stage + '|' + polishLang();
  if (!force && sig === lastNextSig && !holder.hidden) return;
  lastNextSig = sig;
  holder.hidden = false;
  holder.innerHTML = '<button id="nextStepBtn" class="quiet">' + icon('arrowRight', 14) +
    '<span class="btnLabel">' + esc(PT('nextStepLabel')) + ': ' +
    esc(PT('next_' + step.id)) + '</span></button>' +
    '<button id="nextStepDismiss" class="quiet" aria-label="' + esc(PT('nextDismiss')) +
    '" title="' + esc(PT('nextDismiss')) + '">' + icon('close', 12) + '</button>';
  $('#nextStepBtn').addEventListener('click', () => {
    if (step.action === 'exportPdf') { exportPdf(); return; }
    switchView(step.view, step.anchor || null);
    if (step.view === 'editor') focusEditorBlock();
  });
  $('#nextStepDismiss').addEventListener('click', () => {
    try { localStorage.setItem('scenarist-next-dismissed', sigBase); } catch (e) {}
    holder.hidden = true; holder.innerHTML = ''; lastNextSig = '';
    const active = document.querySelector('#modes button.active');
    if (active) active.focus();
  });
}
/* ---- project launcher: Resolve-style pre-project library (v1.9.0) ----
   The app opens here. Original layout/branding; in-app chrome unchanged.
   Library model lives in logic.js; this layer owns localStorage + DOM.
   Dirty-safe: the current project is preserved into the library before
   any switch, so returning home / opening another project never loses
   unsaved work. */
let startReturnFocus = null;
let projectLibrary = null;
let currentLibraryId = null;
try { currentLibraryId = localStorage.getItem('scenarist-current-library-id') || null; }
catch (e) { currentLibraryId = null; }
// The session envelope binds the recovered project to its library
// entry; it wins over the separately stored id after a crash switch.
if (window.__scenaristSessionLibraryId)
  currentLibraryId = window.__scenaristSessionLibraryId;
let launcherQuery = '', launcherSort = 'recent', launcherView = 'grid';
let launcherShowTemplates = false, launcherInfoId = null, launcherSelectedId = null;
try {
  launcherSort = localStorage.getItem('scenarist-launcher-sort') === 'name' ? 'name' : 'recent';
  launcherView = localStorage.getItem('scenarist-launcher-view') === 'list' ? 'list' : 'grid';
} catch (e) {}
let exampleCardCache = null;

function recentProjects() {
  try {
    const list = JSON.parse(localStorage.getItem('scenarist-recents') || '[]');
    return Array.isArray(list) ? list.filter(r => r && typeof r.path === 'string') : [];
  } catch (e) { return []; }
}
function loadLibrary() {
  if (projectLibrary) return projectLibrary;
  let list = [], identityMinted = false;
  const rawLibrary = localStorage.getItem('scenarist-library');
  try {
    const raw = JSON.parse(rawLibrary || '[]');
    // Normalization mints a projectId for pre-identity entries and
    // reidentifies duplicate identities: persist those decisions now,
    // or the next launch mints/derives again and sync files fork.
    const rawList = Array.isArray(raw) ? raw
      : (raw && Array.isArray(raw.projects) ? raw.projects : []);
    const seenIds = new Set();
    for (const item of rawList) {
      const st = item && item.state;
      if (!st || typeof st !== 'object') continue;
      if (!L.isValidProjectId(st.projectId) || seenIds.has(st.projectId))
        identityMinted = true;
      if (L.isValidProjectId(st.projectId)) seenIds.add(st.projectId);
    }
    list = L.normalizeLibrary(raw);
  }
  catch (e) {
    list = []; // corrupt library repairs to empty, never bricks launch
    // Quarantine the corrupt raw value before any save overwrites it,
    // so the library stays recoverable by hand/support.
    try {
      if (rawLibrary &&
          localStorage.getItem('scenarist-library-corrupt') !== rawLibrary) {
        localStorage.setItem('scenarist-library-corrupt', rawLibrary);
        toast(lang() === 'ro'
          ? 'Biblioteca era coruptă; copia originală a fost păstrată separat pentru recuperare.'
          : 'The project library was corrupt; the original copy was quarantined for recovery.', true);
      }
    } catch (e2) {}
  }
  // Migrate legacy recents (path-only) into the library once.
  let migrated = false;
  for (const r of recentProjects()) {
    if (!list.some(e => e.filePath && e.filePath === r.path)) {
      list.push(L.normalizeLibraryEntry({ name: r.title || '', filePath: r.path,
        modifiedAt: r.at || 0, createdAt: r.at || 0 }));
      migrated = true;
    }
  }
  projectLibrary = L.normalizeLibrary(list);
  if (currentLibraryId && !projectLibrary.some(e => e.id === currentLibraryId))
    currentLibraryId = null;
  if ((migrated || identityMinted) && !saveLibrary())
    librarySaveFailedToast();
  return projectLibrary;
}
function saveLibrary() {
  if (!projectLibrary) return true;
  try {
    localStorage.setItem('scenarist-library', JSON.stringify(projectLibrary));
    return true;
  } catch (e) {
    // Quota: retry with slimmed states (snapshots/frame images dropped,
    // script + card metadata kept) rather than losing the library.
    try {
      const slim = projectLibrary.map(en => en.state
        ? Object.assign({}, en, { thumbnail: '',
            state: qaSlimStateForAutosave(en.state) })
        : Object.assign({}, en, { thumbnail: '' }));
      localStorage.setItem('scenarist-library', JSON.stringify(slim));
      const now = Date.now();
      if (now - slimWarnedAt > 60000) { slimWarnedAt = now;
        toast(lang() === 'ro'
          ? 'Biblioteca a fost salvată redusă din lipsă de spațiu: snapshot-urile și imaginile cadrelor NU sunt în copiile din bibliotecă.'
          : 'Library saved slimmed for space: snapshots and frame images are NOT in the library copies.', true); }
      return true;
    } catch (e2) { return false; }
  }
}
/* Library persistence failures must be visible: a silent quota failure
   used to let project switches proceed and lose the preserved copy on
   restart. Throttled because render/search paths retry preservation. */
let lastLibrarySaveErrorAt = 0;
function librarySaveFailedToast() {
  const now = Date.now();
  if (now - lastLibrarySaveErrorAt < 15000) return;
  lastLibrarySaveErrorAt = now;
  toast(lang() === 'ro'
    ? 'Biblioteca de proiecte nu a putut fi salvată (spațiu local plin?). Proiectul curent nu a fost înlocuit.'
    : 'Project library could not be saved (local storage full?). The current project was not switched away.',
    true);
}
function setCurrentLibraryId(id) {
  currentLibraryId = id || null;
  try {
    if (currentLibraryId)
      localStorage.setItem('scenarist-current-library-id', currentLibraryId);
    else localStorage.removeItem('scenarist-current-library-id');
  } catch (e) {}
}
/* Preserve the open project into the library (dirty-safe switching).
   The pristine example and the untouched sample stay out; an edited
   example becomes a regular library project so work is never lost. */
let lastPreservedRev = -1, preserveTombstoneRev = -1;
let lastPreserveFailRev = -1, lastPreserveFailAt = 0;
/* Preserve caches are keyed by (state identity, stateRev, library id,
   path), never by stateRev alone: replacing the project (open /
   library switch / sync pull) without an edit kept the same rev, so
   the new project inherited the old one's "already preserved" /
   "just deleted" / "save just failed" verdict and was silently never
   written to the library. */
let lastPreservedKey = null, preserveTombstoneKey = null;
let lastPreserveFailKey = null;
const preserveCacheKey = () => ({ state, rev: stateRev,
  libraryId: currentLibraryId || null, path: currentPath || null });
const preserveCacheHit = key => !!key && key.state === state &&
  key.rev === stateRev && key.libraryId === (currentLibraryId || null) &&
  key.path === (currentPath || null);
function preserveCurrentToLibrary(force) {
  if (!state) return null;
  ensureProjectId(state);
  // A failed save is retried on render/search paths; throttle the retry
  // (still reporting failure, so switches stay blocked) instead of
  // re-serializing the whole library on every keystroke.
  if (!force && preserveCacheHit(lastPreserveFailKey) &&
      Date.now() - lastPreserveFailAt < 5000) return false;
  if (!force && preserveCacheHit(preserveTombstoneKey)) return null; // just deleted: stay deleted
  if (!force) {
    // Persisted tombstone: deleting the current entry must survive a
    // restart, or the recovered project resurrects it on first render.
    try {
      const tomb = JSON.parse(localStorage.getItem(
        'scenarist-library-tombstone') || 'null');
      if (tomb && tomb.projectId === state.projectId &&
          tomb.hash === qaSyncHashInput(state)) return null;
    } catch (e) {}
  }
  if (!force && preserveCacheHit(lastPreservedKey) && currentLibraryId) return null; // render/search: no rewrite
  if (state.exampleProject && !dirty) return null;
  if (!force && !currentLibraryId && !currentPath && !dirty) return null;
  const list = loadLibrary();
  const existing = list.find(e => e.id === currentLibraryId) ||
    (currentPath ? list.find(e => e.filePath === currentPath) : null);
  const entry = L.makeLibraryEntry(state, {
    id: existing ? existing.id : undefined,
    createdAt: existing ? existing.createdAt : undefined,
    filePath: currentPath || (existing ? existing.filePath : ''),
    dirty,
  });
  if (entry.state) entry.state.exampleProject = false;
  const idsBefore = new Set(list.map(e => e.id));
  projectLibrary = L.libraryUpsert(list, entry);
  const evicted = list.filter(e => idsBefore.has(e.id) &&
    !projectLibrary.some(x => x.id === e.id) && e.id !== entry.id);
  if (evicted.length)
    toast((lang() === 'ro'
      ? 'Biblioteca e plină: proiectul vechi „' + evicted[0].name +
        '” a fost scos din bibliotecă (fișierul salvat, dacă există, rămâne).'
      : 'Library full: oldest project "' + evicted[0].name +
        '" was evicted from the library (its saved file, if any, remains).'), true);
  setCurrentLibraryId(entry.id);
  // Upsert reidentifies a distinct entry that carried another entry's
  // projectId (same project file imported twice): adopt that identity
  // into the live state, or the next preserve would write the original
  // id back over the copy and the two entries would share a sync file.
  const stored = projectLibrary.find(e => e.id === entry.id);
  if (stored && stored.state &&
      stored.state.projectId !== state.projectId) {
    state.projectId = stored.state.projectId;
    (state.snapshots || []).forEach(snap => {
      if (snap && snap.data) snap.data.projectId = state.projectId;
    });
    if (state.sync) { state.sync.lastHash = ''; state.sync.lastSyncAt = ''; }
    if (entry.state) entry.state.projectId = state.projectId;
    persist();
  }
  if (!saveLibrary()) {
    // Keep the in-memory entry for a later retry, but do not mark this
    // revision preserved and signal failure (false, vs null = nothing to
    // preserve) so switch callers can block instead of losing work.
    lastPreserveFailRev = stateRev; lastPreserveFailAt = Date.now();
    lastPreserveFailKey = preserveCacheKey();
    librarySaveFailedToast();
    return false;
  }
  lastPreserveFailRev = -1;
  lastPreserveFailKey = null;
  lastPreservedRev = stateRev;
  lastPreservedKey = preserveCacheKey();
  return entry;
}
let lastRecentKey = '';
function recordRecent() {
  if (!currentPath) return;
  const key = currentPath + '|' + (state.title || '') + '|' +
    (state.projectId || '');
  if (key === lastRecentKey) return;
  lastRecentKey = key;
  try {
    const list = [{ path: currentPath, title: state.title || '', at: Date.now() }]
      .concat(recentProjects().filter(r => r.path !== currentPath)).slice(0, 6);
    localStorage.setItem('scenarist-recents', JSON.stringify(list));
  } catch (e) {}
  // Keep the library card's file path / name / date in step.
  try {
    const lib = loadLibrary();
    const existing = lib.find(e => e.id === currentLibraryId) ||
      lib.find(e => e.filePath === currentPath);
    if (existing) {
      existing.filePath = currentPath;
      existing.name = state.title || existing.name;
      existing.modifiedAt = Date.now();
      setCurrentLibraryId(existing.id);
      if (!saveLibrary()) librarySaveFailedToast();
    } else if (!state.exampleProject) {
      preserveCurrentToLibrary();
    }
  } catch (e) {}
}
function exampleHidden() {
  try { return localStorage.getItem('scenarist-example-hidden') === '1'; }
  catch (e) { return false; }
}
function setExampleHidden(on) {
  try { if (on) localStorage.setItem('scenarist-example-hidden', '1');
    else localStorage.removeItem('scenarist-example-hidden'); } catch (e) {}
}
function exampleLibraryCard() {
  if (!exampleCardCache) {
    const st = L.exampleProjectState({});
    exampleCardCache = L.makeLibraryEntry(st, { id: 'example-project',
      name: st.title || 'The Last Reel', pinned: true, example: true,
      createdAt: 0, modifiedAt: 0 });
    exampleCardCache.modifiedAt = 0;
    exampleCardCache.createdAt = 0;
  }
  return exampleCardCache;
}
function launcherDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString(
      polishLang() === 'ro' ? 'ro-RO' : 'en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) { return ''; }
}
function launcherTemplateName(id) {
  const key = 'tpl_' + String(id || 'feature').replace('-', '_');
  const name = T(key);
  return name && name !== key ? name : (L.templateById(id) || {}).name || id;
}
function launcherPoster(entry) {
  if (entry.thumbnail)
    return '<div class="projPoster"><img src="' + esc(qaSafeImageSrc(entry.thumbnail)) +
      '" alt="" draggable="false"></div>';
  return '<div class="projPoster projPosterTitle" aria-hidden="true">' +
    '<img src="assets/logo.svg" alt="" width="34" height="34" draggable="false">' +
    '<span>' + esc(entry.name) + '</span></div>';
}
function launcherCard(entry) {
  const isCurrent = entry.id === currentLibraryId && !entry.example;
  const stats = entry.stats || {};
  const meta = PT('launcherStats', { scenes: stats.scenes || 0,
      pages: stats.pages || 0, shots: stats.shots || 0 })
    + ' · ' + (stats.coverage != null
      ? PT('launcherCoverage', { score: stats.coverage })
      : PT('launcherNoCoverage'));
  const badges = '<span class="projBadge">' +
      esc(launcherTemplateName(entry.templateId)) + '</span>'
    + (entry.example ? '<span class="projBadge projBadgePin">' +
        icon('star', 12) + esc(PT('launcherExampleBadge')) + '</span>' : '')
    + (isCurrent ? '<span class="projBadge projBadgePin">' +
        esc(PT('launcherCurrent')) + '</span>' : '')
    + (entry.dirty ? '<span class="projBadge" title="' +
        esc(PT('launcherUnsaved')) + '">●</span>' : '');
  const info = launcherInfoId === entry.id
    ? '<div class="projInfo">'
      + (entry.createdAt ? '<span>' + esc(PT('launcherInfoCreated',
          { date: launcherDate(entry.createdAt) })) + '</span>' : '')
      + '<span>' + esc(PT('launcherInfoTemplate',
          { template: launcherTemplateName(entry.templateId) })) + '</span>'
      + '<span>' + esc(entry.filePath
          ? PT('launcherInfoFile', { path: entry.filePath })
          : PT('launcherInfoLibraryOnly')) + '</span></div>'
    : '';
  const actions = entry.example
    ? '<button data-act="open" class="primary">' + icon('example', 14) +
        '<span class="btnLabel">' + esc(PT('launcherOpenCard')) + '</span></button>'
      + '<button data-act="info" aria-label="' + esc(PT('launcherInfo')) + '">' +
        icon('info', 14) + '</button>'
      + '<button data-act="delete" title="' + esc(PT('launcherDelete')) +
        '" aria-label="' + esc(PT('launcherDelete')) + '">' +
        icon('trash', 14) + '</button>'
    : '<button data-act="open" class="primary">' + icon('open', 14) +
        '<span class="btnLabel">' + esc(PT('launcherOpenCard')) + '</span></button>'
      + '<button data-act="duplicate" title="' + esc(PT('launcherDuplicate')) +
        '" aria-label="' + esc(PT('launcherDuplicate')) + '">' + icon('copy', 14) + '</button>'
      + '<button data-act="rename" title="' + esc(PT('launcherRename')) +
        '" aria-label="' + esc(PT('launcherRename')) + '">' + icon('write', 14) + '</button>'
      + '<button data-act="info" title="' + esc(PT('launcherInfo')) +
        '" aria-label="' + esc(PT('launcherInfo')) + '">' + icon('info', 14) + '</button>'
      + '<button data-act="delete" title="' + esc(PT('launcherDelete')) +
        '" aria-label="' + esc(PT('launcherDelete')) + '">' + icon('trash', 14) + '</button>';
  return '<article class="projCard' + (launcherSelectedId === entry.id ? ' sel' : '') +
    '" tabindex="0" data-proj="' + esc(entry.id) + '" aria-label="' + esc(entry.name) + '">'
    + launcherPoster(entry)
    + '<div class="projBody"><div class="projName" title="' + esc(entry.name) + '">' +
      esc(entry.name) + '</div>'
    + '<div class="projBadges">' + badges + '</div>'
    + '<div class="projMeta">' + esc(meta) + '</div>'
    + (entry.modifiedAt ? '<div class="projMeta">' +
        esc(PT('launcherModified', { date: launcherDate(entry.modifiedAt) })) + '</div>' : '')
    + info
    + '<div class="projActions">' + actions + '</div></div></article>';
}
function renderStartScreen() {
  const el = $('#startScreen'); if (!el) return;
  preserveCurrentToLibrary();
  const lib = loadLibrary();
  const example = exampleLibraryCard();
  const searched = L.libraryFilterSort(lib,
    { query: launcherQuery, sort: launcherSort });
  const showExample = !exampleHidden() && (!launcherQuery ||
    L.librarySearch([example], launcherQuery).length > 0);
  const cards = (showExample ? [example] : []).concat(searched);
  const p = workflowProgressNow();
  const tplCards = launcherShowTemplates
    ? '<section class="launcherTemplates" aria-label="' +
        esc(PT('launcherChooseTemplate')) + '"><h3>' +
        esc(PT('launcherChooseTemplate')) + '</h3><div class="tplGrid">'
      + '<button class="tplCard" data-newtpl="blank">' + icon('new', 18) +
        '<b>' + esc(PT('launcherBlank')) + '</b><small>' +
        esc(PT('launcherBlankDesc')) + '</small></button>'
      + L.TEMPLATES.map(tpl =>
          '<button class="tplCard" data-newtpl="' + esc(tpl.id) + '">' +
          icon('templates', 18) + '<b>' +
          esc(launcherTemplateName(tpl.id)) + '</b><small>' +
          esc(T('tpl_' + tpl.id.replace('-', '_') + '_desc')) + '</small></button>').join('')
      + (exampleHidden() ? '' :
        '<button class="tplCard" data-newtpl="example">' + icon('example', 18) +
        '<b>' + esc(PT('exampleOpen')) + '</b><small>' +
        esc(PT('exampleMeta')) + '</small></button>')
      + '</div></section>'
    : '';
  const empty = !cards.length
    ? '<div class="launcherEmpty">' + icon('folder', 28) + '<p><b>' +
        esc(launcherQuery ? PT('launcherNoResults', { query: launcherQuery })
          : PT('launcherEmpty')) + '</b></p><p>' +
        esc(PT('launcherEmptyHint')) + '</p></div>'
    : '';
  el.innerHTML = '<div class="launcher">'
    + '<header class="launcherHead">'
    + '<div class="launcherBrand"><span class="startMark" aria-hidden="true">' +
      '<img src="assets/logo.svg" alt="" width="46" height="46" draggable="false"></span>'
    + '<div><h2>' + esc(PT('startTitle')) + '</h2><p>' +
      esc(PT('launcherSubtitle')) + '</p></div></div>'
    + '<div class="launcherHeadActions">'
    + '<button id="startContinue" class="primary">' + icon('editor', 15) +
      '<span class="btnLabel">' + esc(PT('launcherContinue')) + ' — ' +
      esc(state.title || STR('untitled')) + '</span><small>' +
      esc(PT('startContinueMeta', { scenes: p.scenes, pages: p.pages })) +
      '</small></button>'
    + '<button id="startClose" aria-label="' + esc(PT('launcherBack')) +
      '" title="' + esc(PT('launcherBack')) + '">' + icon('close', 15) + '</button>'
    + '</div></header>'
    + '<div class="launcherBar">'
    + '<button id="launcherNew" class="primary">' + icon('plus', 15) +
      '<span class="btnLabel">' + esc(PT('launcherNew')) + '</span></button>'
    + '<button id="launcherOpen">' + icon('open', 15) +
      '<span class="btnLabel">' + esc(PT('launcherOpen')) + '</span></button>'
    + '<button id="launcherImport">' + icon('import', 15) +
      '<span class="btnLabel">' + esc(PT('launcherImport')) + '</span></button>'
    + '<label class="launcherSearch">' + icon('find', 15) +
      '<input id="launcherSearchInput" type="search" value="' + esc(launcherQuery) +
      '" placeholder="' + esc(PT('launcherSearch')) + '" aria-label="' +
      esc(PT('launcherSearch')) + '"></label>'
    + '<select id="launcherSort" aria-label="' + esc(PT('launcherSortRecent')) + '">'
    + '<option value="recent"' + (launcherSort === 'recent' ? ' selected' : '') + '>' +
      esc(PT('launcherSortRecent')) + '</option>'
    + '<option value="name"' + (launcherSort === 'name' ? ' selected' : '') + '>' +
      esc(PT('launcherSortName')) + '</option></select>'
    + '<button id="launcherViewBtn" title="' +
      esc(PT(launcherView === 'grid' ? 'launcherList' : 'launcherGrid')) +
      '" aria-label="' +
      esc(PT(launcherView === 'grid' ? 'launcherList' : 'launcherGrid')) +
      '" aria-pressed="' + (launcherView === 'list') + '">' +
      icon(launcherView === 'grid' ? 'list' : 'grid', 15) + '</button></div>'
    + tplCards
    + '<main class="launcherMain"><div class="projGrid' +
      (launcherView === 'list' ? ' projList' : '') + '">'
    + cards.map(launcherCard).join('') + '</div>' + empty + '</main>'
    + '<footer class="launcherFoot"><span>' + esc(PT('startHint')) + '</span></footer>'
    + '</div>';
  bindLauncher(el);
}
function bindLauncher(el) {
  $('#startClose').addEventListener('click', () => closeStartScreen(true));
  $('#startContinue').addEventListener('click', () => {
    closeStartScreen(false); switchView('editor'); focusEditorBlock(); });
  $('#launcherNew').addEventListener('click', () => {
    launcherShowTemplates = !launcherShowTemplates; renderStartScreen();
    const first = el.querySelector('[data-newtpl]');
    if (first) first.focus();
  });
  $('#launcherOpen').addEventListener('click', () => launcherOpenFile());
  $('#launcherImport').addEventListener('click', () => launcherOpenFile());
  const search = $('#launcherSearchInput');
  search.addEventListener('input', () => {
    launcherQuery = search.value;
    const pos = search.selectionStart;
    renderStartScreen();
    const again = $('#launcherSearchInput');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  });
  $('#launcherSort').addEventListener('change', e => {
    launcherSort = e.target.value === 'name' ? 'name' : 'recent';
    try { localStorage.setItem('scenarist-launcher-sort', launcherSort); } catch (err) {}
    renderStartScreen();
  });
  const setView = v => {
    launcherView = v;
    try { localStorage.setItem('scenarist-launcher-view', v); } catch (err) {}
    renderStartScreen();
  };
  $('#launcherViewBtn').addEventListener('click', () =>
    setView(launcherView === 'grid' ? 'list' : 'grid'));
  el.querySelectorAll('[data-newtpl]').forEach(b =>
    b.addEventListener('click', () => launcherNewProject(b.dataset.newtpl)));
  el.querySelectorAll('.projCard').forEach(card => {
    const id = card.dataset.proj;
    card.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      launcherSelectedId = id;
      el.querySelectorAll('.projCard').forEach(c =>
        c.classList.toggle('sel', c.dataset.proj === id));
    });
    card.addEventListener('dblclick', e => {
      if (!e.target.closest('button')) openLibraryProject(id);
    });
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target === card) {
        e.preventDefault(); openLibraryProject(id);
      }
    });
    card.querySelectorAll('[data-act]').forEach(btn =>
      btn.addEventListener('click', e => {
        e.stopPropagation();
        launcherCardAction(id, btn.dataset.act);
      }));
  });
}
function launcherEntryById(id) {
  if (id === 'example-project') return exampleLibraryCard();
  return loadLibrary().find(e => e.id === id) || null;
}
function activateLibraryState(entry) {
  clearUndoHistory(); // library switch: no undo into the previous project
  state = L.normalizeState(JSON.parse(JSON.stringify(entry.state)));
  stateRev++; // replacement: preserve/memo caches must not leak across
  ensureP3(state); ensureWriter(state);
  if (typeof ensureP4 === 'function') ensureP4(state);
  currentPath = entry.filePath || null;
  setCurrentLibraryId(entry.id);
  selSceneId = null;
  dirty = !!entry.dirty;
  const ti = $('#titleInput'); if (ti) ti.value = state.title;
  closeStartScreen(false);
  switchView('editor');
  renderEditor(state.blocks[0] && state.blocks[0].id, 0);
  renderProduction(); renderSchedule(); renderCorkboard(); renderBeats();
  applyMachineLanguageToState();
  syncDocState(); persistNow(); applyLanguage();
}
async function openLibraryProject(id) {
  const entry = launcherEntryById(id);
  if (!entry) return;
  if (entry.example) { await launcherNewProject('example'); return; }
  if (entry.id === currentLibraryId) {
    closeStartScreen(false); switchView('editor'); focusEditorBlock(); return;
  }
  if (preserveCurrentToLibrary() === false) return; // stay: preserve failed
  const fresh = launcherEntryById(id);
  if (fresh && fresh.state) { activateLibraryState(fresh); return; }
  if (fresh && fresh.filePath) {
    const wasDirty = dirty;
    dirty = false; // current work is preserved in the library above
    const ok = await openRecent(fresh.filePath);
    if (ok) {
      setCurrentLibraryId(fresh.id);
      preserveCurrentToLibrary();
      closeStartScreen(false);
    } else {
      dirty = wasDirty; syncDocState(); renderStartScreen();
    }
  }
}
async function launcherOpenFile() {
  if (preserveCurrentToLibrary() === false) return; // stay: preserve failed
  const wasDirty = dirty;
  dirty = false; // preserved above; a cancelled dialog restores the flag
  const ok = await openProject();
  if (ok) {
    preserveCurrentToLibrary();
    closeStartScreen(false);
    toast(PT('launcherImported'));
  } else {
    dirty = wasDirty; syncDocState(); renderStartScreen();
  }
}
async function launcherNewProject(kind) {
  if (preserveCurrentToLibrary() === false) return; // stay: preserve failed
  const wasDirty = dirty;
  dirty = false; // preserved above; template/example flows skip discard prompt
  launcherShowTemplates = false;
  if (kind === 'example') {
    await openExampleProject();
    setCurrentLibraryId(null);
    return;
  }
  if (kind === 'blank') {
    clearUndoHistory();
    const keepWriter = ensureWriter(state);
    state = L.normalizeState({ title: '', author: state.author, writer: keepWriter,
      blocks: [L.block('sceneHeading', 'INT. '), L.block('action', '')] });
    stateRev++; // replacement: preserve/memo caches must not leak across
    ensureP3(state); ensureWriter(state);
    if (typeof ensureP4 === 'function') ensureP4(state);
    currentPath = null; selSceneId = null; dirty = false;
    setCurrentLibraryId(null);
    const ti = $('#titleInput'); if (ti) ti.value = state.title;
    closeStartScreen(false);
    applyMachineLanguageToState();
    switchView('editor'); renderEditor(state.blocks[0].id);
    syncDocState(); persistNow();
    preserveCurrentToLibrary(true);
    return;
  }
  await newFromTemplate(kind);
  setCurrentLibraryId(null);
  preserveCurrentToLibrary(true);
  closeStartScreen(false);
}
function launcherCardAction(id, act) {
  const entry = launcherEntryById(id);
  if (!entry) return;
  if (act === 'open') { openLibraryProject(id); return; }
  if (act === 'info') {
    launcherInfoId = launcherInfoId === id ? null : id;
    renderStartScreen(); return;
  }
  if (entry.example && act === 'delete') {
    setExampleHidden(true);
    toast(PT('exampleDeleted'));
    renderStartScreen(); return;
  }
  if (entry.example) return;
  if (act === 'duplicate') {
    if (!entry.state) {
      // File-only entry: duplicating would alias the same filePath.
      toast(lang() === 'ro'
        ? 'Deschide mai întâi proiectul, apoi duplică-l (intrarea din bibliotecă nu are conținut salvat).'
        : 'Open the project first, then duplicate it (this library entry has no saved content).', true);
      return;
    }
    const beforeDup = projectLibrary;
    const idsBeforeDup = new Set(loadLibrary().map(e => e.id));
    projectLibrary = L.libraryDuplicate(loadLibrary(), id,
      { suffix: PT('launcherCopySuffix') });
    if (!saveLibrary()) { projectLibrary = beforeDup;
      librarySaveFailedToast(); renderStartScreen(); return; }
    const evictedDup = [...idsBeforeDup].filter(x =>
      !projectLibrary.some(e => e.id === x));
    if (evictedDup.length)
      toast(lang() === 'ro'
        ? 'Biblioteca e plină: un proiect vechi a fost scos din bibliotecă.'
        : 'Library full: an old project was evicted from the library.', true);
    const copy = projectLibrary[0];
    toast(PT('launcherDuplicated', { name: copy ? copy.name : entry.name }));
    renderStartScreen(); return;
  }
  if (act === 'rename') {
    openDocModal('<h2>' + esc(PT('launcherRenameTitle')) + '</h2>'
      + '<label for="launcherRenameInput">' + esc(PT('launcherNameLabel')) +
        '</label><input id="launcherRenameInput" value="' + esc(entry.name) + '">'
      + '<div class="docBtns"><button id="launcherRenameSave" class="primary">' +
        esc(PT('launcherRename')) + '</button>'
      + '<button id="launcherRenameCancel">' + esc(PT('cancelWord')) + '</button></div>');
    const input = $('#launcherRenameInput');
    if (input) { input.focus(); input.select(); }
    $('#launcherRenameCancel').addEventListener('click', closeDocModal);
    const save = () => {
      const name = input ? input.value.trim() : '';
      if (!name) return;
      const beforeRename = projectLibrary;
      projectLibrary = L.libraryRename(loadLibrary(), id, name);
      if (!saveLibrary()) { projectLibrary = beforeRename;
        librarySaveFailedToast(); return; } // modal stays open for retry
      if (id === currentLibraryId) {
        state.title = name;
        const ti = $('#titleInput'); if (ti) ti.value = name;
        markDirty();
      }
      closeDocModal();
      toast(PT('launcherRenamed', { name }));
      renderStartScreen();
    };
    $('#launcherRenameSave').addEventListener('click', save);
    if (input) input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
    });
    return;
  }
  if (act === 'delete') {
    if (!confirm(PT('launcherDeleteConfirm', { name: entry.name }))) return;
    const beforeDelete = projectLibrary;
    projectLibrary = L.libraryRemove(loadLibrary(), id);
    if (!saveLibrary()) { projectLibrary = beforeDelete;
      librarySaveFailedToast(); renderStartScreen(); return; }
    if (id === currentLibraryId) { setCurrentLibraryId(null);
      preserveTombstoneRev = stateRev;
      preserveTombstoneKey = preserveCacheKey();
      try { localStorage.setItem('scenarist-library-tombstone',
        JSON.stringify({ projectId: state.projectId,
          hash: qaSyncHashInput(state) })); } catch (e) {} }
    toast(PT('launcherDeleted'));
    renderStartScreen();
  }
}
function openStartScreen() {
  const el = $('#startScreen'); if (!el || !el.hidden) return;
  // Launcher must not stack over modal/palette/snippet/elements layers.
  if (typeof closeDocModal === 'function') closeDocModal();
  if (typeof closeHelpModal === 'function') closeHelpModal();
  if (typeof closePalette === 'function') closePalette();
  if (typeof closeSnippetPicker === 'function') closeSnippetPicker(false);
  const em = $('#elementsMenu'); if (em) em.hidden = true;
  closePopovers();
  startReturnFocus = document.activeElement;
  renderStartScreen();
  el.hidden = false;
  const btn = $('#startContinue'); if (btn) btn.focus();
}
function closeStartScreen(restoreFocus) {
  const el = $('#startScreen'); if (!el || el.hidden) return;
  el.hidden = true;
  try { localStorage.setItem('scenarist-welcome-dismissed', '1'); } catch (e) {}
  const welcome = $('#welcomeCard'); if (welcome) welcome.remove();
  if (restoreFocus) {
    if (startReturnFocus && startReturnFocus.focus && document.contains(startReturnFocus))
      startReturnFocus.focus();
    else focusEditorBlock();
  }
}

/* ================= v1.8.0 writing starter UI =================
   Snippet picker + custom snippets, slugline builder, cue extensions,
   shot templates, example project, advanced shot list. Logic in
   logic.js; this layer owns DOM, undo snapshots and persistence. */
function ensureWriter(st) {
  st = st || state;
  st.writer = L.normalizeWriter(st.writer);
  if (!st.writer.customSnippets.length && !st.writer.shotTemplates.length) {
    try {
      const saved = L.normalizeWriter(JSON.parse(
        localStorage.getItem('scenarist-writer') || 'null'));
      if (saved.customSnippets.length || saved.shotTemplates.length)
        st.writer = saved;
    } catch (e) { /* corrupt storage repairs to empty */ }
  }
  return st.writer;
}
function saveWriterLocal() {
  try { localStorage.setItem('scenarist-writer', JSON.stringify(state.writer)); }
  catch (e) {}
}
ensureWriter(state);

/* ---- snippet picker ---- */
let snippetTarget = null, snippetCat = 'all', snippetIndex = 0,
  snippetResults = [], snippetReturnFocus = null;
function captureSnippetTarget() {
  const ta = document.activeElement;
  if (ta && ta.classList && ta.classList.contains('blk')) {
    const b = state.blocks.find(x => x.id === ta.dataset.id);
    if (b) { syncSegment(b, ta);
      return { blockId: b.id, start: fullCaret(ta),
        end: (+ta.dataset.start || 0) + (ta.selectionEnd || 0) }; }
  }
  const b = state.blocks.find(x => x.id === focusId) || state.blocks[0];
  return b ? { blockId: b.id, start: b.text.length, end: b.text.length } : null;
}
function openSnippetPicker(target) {
  ensureWriter(state);
  snippetTarget = target || captureSnippetTarget();
  snippetReturnFocus = document.activeElement;
  closePopovers(); hideElementPicker();
  const picker = $('#snippetPicker'); picker.hidden = false;
  const input = $('#snippetInput'); input.value = '';
  input.setAttribute('aria-expanded', 'true');
  renderSnippetPicker();
  input.focus();
}
function closeSnippetPicker(restoreFocus) {
  const picker = $('#snippetPicker'); if (!picker || picker.hidden) return;
  picker.hidden = true;
  $('#snippetInput').setAttribute('aria-expanded', 'false');
  $('#snippetInput').removeAttribute('aria-activedescendant');
  if (restoreFocus) {
    if (snippetReturnFocus && snippetReturnFocus.focus &&
        document.contains(snippetReturnFocus)) snippetReturnFocus.focus();
    else focusEditorBlock();
  }
}
function snippetPreview(sn) {
  return (sn.blocks || []).map(x => Array.isArray(x) ? x[1] : x.text)
    .filter(Boolean).join(' · ').slice(0, 90);
}
function renderSnippetPicker() {
  const input = $('#snippetInput'); if (!input) return;
  const cats = ['all', ...L.SNIPPET_CATEGORIES];
  $('#snippetCats').innerHTML = cats.map(c =>
    '<button type="button" data-snippet-cat="' + esc(c) + '"' +
    (snippetCat === c ? ' class="sel" aria-pressed="true"' : ' aria-pressed="false"') +
    '>' + esc(c === 'all' ? PT('snippetAll') : PT('snippetCat_' + c)) +
    '</button>').join('');
  $('#snippetCats').querySelectorAll('[data-snippet-cat]').forEach(b =>
    b.addEventListener('click', () => { snippetCat = b.dataset.snippetCat;
      renderSnippetPicker(); input.focus(); }));
  snippetResults = L.filterSnippets(L.allSnippets(state.writer),
    input.value, lang(), snippetCat === 'all' ? '' : snippetCat).slice(0, 60);
  snippetIndex = Math.max(0, Math.min(snippetIndex, snippetResults.length - 1));
  $('#snippetList').innerHTML = snippetResults.length ? snippetResults.map((sn, i) =>
      '<div class="snipItem' + (i === snippetIndex ? ' sel' : '') +
      '" role="option" id="snipItem' + i + '" data-i="' + i +
      '" aria-selected="' + (i === snippetIndex) + '">' +
      icon('snippet', 14) + '<span class="snipMain"><b>' +
      esc(L.snippetLabel(sn, lang())) + '</b><small>' +
      esc(snippetPreview(sn)) + '</small></span>' +
      '<span class="snipCat">' + esc(PT('snippetCat_' + sn.cat)) + '</span>' +
      (sn.custom
        ? '<button type="button" data-snip-edit="' + esc(sn.id) + '">' +
          esc(PT('snippetEditCustom')) + '</button>' +
          '<button type="button" class="del" data-snip-del="' + esc(sn.id) +
          '" aria-label="' + esc(PT('snippetDeleteCustom')) + '">x</button>'
        : '') + '</div>').join('')
    : '<div class="palEmpty">' + icon('find', 15) + '<span>' +
      esc(PT('snippetEmpty')) + '</span></div>';
  $('#snippetList').querySelectorAll('.snipItem').forEach(el => {
    el.addEventListener('click', e => {
      if (e.target.closest('[data-snip-edit],[data-snip-del]')) return;
      insertSnippet(snippetResults[+el.dataset.i]);
    });
    el.addEventListener('mousemove', () => setSnippetIndex(+el.dataset.i));
  });
  $('#snippetList').querySelectorAll('[data-snip-edit]').forEach(b =>
    b.addEventListener('click', () => openCustomSnippetEditor(b.dataset.snipEdit)));
  $('#snippetList').querySelectorAll('[data-snip-del]').forEach(b =>
    b.addEventListener('click', () => {
      pushUndo(true);
      state.writer.customSnippets = state.writer.customSnippets
        .filter(x => x.id !== b.dataset.snipDel);
      saveWriterLocal(); markDirty(); renderSnippetPicker();
      toast(PT('snippetCustomDeleted'));
    }));
  $('#snippetFoot').innerHTML =
    '<span class="snipHint">' + esc(PT('snippetHint')) + '</span>' +
    '<button type="button" id="snipSlugline">' + icon('slugline', 14) +
    '<span class="btnLabel">' + esc(PT('snippetSluglineBtn')) + '</span></button>' +
    '<button type="button" id="snipNewCustom">' + icon('plus', 14) +
    '<span class="btnLabel">' + esc(PT('snippetNewCustom')) + '</span></button>';
  $('#snipSlugline').addEventListener('click', () => {
    closeSnippetPicker(false); openSluglineBuilder(); });
  $('#snipNewCustom').addEventListener('click', () => openCustomSnippetEditor(null));
  setSnippetIndex(snippetIndex);
}
function setSnippetIndex(i) {
  if (!snippetResults.length) { snippetIndex = 0; return; }
  snippetIndex = Math.max(0, Math.min(snippetResults.length - 1, i));
  [...$('#snippetList').children].forEach((el, j) => {
    el.classList.toggle('sel', j === snippetIndex);
    el.setAttribute('aria-selected', j === snippetIndex ? 'true' : 'false');
    if (j === snippetIndex) el.scrollIntoView({ block: 'nearest' });
  });
  $('#snippetInput').setAttribute('aria-activedescendant', 'snipItem' + snippetIndex);
}
function focusBlockSelection(blockId, selStart, selEnd) {
  renderEditor(blockId, selStart);
  const tas = [...document.querySelectorAll(
    'textarea.blk[data-id="' + selAttr(blockId) + '"]')];
  const ta = tas.find(t => selStart >= +t.dataset.start &&
    selStart <= +t.dataset.end) || tas[tas.length - 1];
  if (ta) {
    const base = +ta.dataset.start || 0;
    ta.focus();
    ta.setSelectionRange(Math.max(0, selStart - base),
      Math.max(0, Math.min(selEnd - base, ta.value.length)));
  }
}
function insertSnippet(sn) {
  if (!sn) return;
  const target = snippetTarget || captureSnippetTarget();
  if (!target) return;
  const idx = state.blocks.findIndex(x => x.id === target.blockId);
  if (idx < 0) return;
  const plan = L.planSnippetInsert(state.blocks, idx, target.start, target.end, sn);
  if (!plan) return;
  pushUndo(true); // exactly one undo step for the whole snippet
  state.blocks = plan.blocks;
  closeSnippetPicker(false);
  markDirty(); switchView('editor');
  const focusBlock = state.blocks[plan.focusIndex];
  focusId = focusBlock.id;
  focusBlockSelection(focusBlock.id, plan.selStart, plan.selEnd);
  toast(PT('snippetInserted', { name: L.snippetLabel(sn, lang()) }));
}
/* ---- custom snippet editor ---- */
function customSnippetLines(sn) {
  if (!sn) return 'action: [Describe the action.]';
  return sn.blocks.map(x => {
    const kind = Array.isArray(x) ? x[0] : x.kind;
    const text = Array.isArray(x) ? x[1] : x.text;
    const ph = Array.isArray(x) ? x[2] : x.placeholder;
    return kind + ': ' + (ph && text.includes(ph)
      ? text.replace(ph, '[' + ph + ']') : text);
  }).join('\n');
}
function parseCustomSnippetLines(raw) {
  const kinds = ['sceneHeading','action','character','parenthetical','dialogue',
    'transition','shot','centered','section','lyric'];
  const blocks = [];
  for (const line of String(raw || '').split('\n')) {
    const m = line.match(/^\s*([A-Za-z]+)\s*:\s?(.*)$/);
    if (!m) continue;
    const kind = kinds.includes(m[1]) ? m[1] : 'action';
    let text = m[2]; let ph = '';
    const pm = text.match(/\[([^\]]+)\]/);
    if (pm) { ph = pm[1]; text = text.replace(pm[0], ph); }
    blocks.push(ph ? [kind, text, ph] : [kind, text]);
  }
  return blocks;
}
function openCustomSnippetEditor(id) {
  ensureWriter(state);
  const existing = id ? state.writer.customSnippets.find(x => x.id === id) : null;
  closeSnippetPicker(false);
  const catOpts = L.SNIPPET_CATEGORIES.map(c =>
    '<option value="' + esc(c) + '"' +
    ((existing ? existing.cat : 'custom') === c ? ' selected' : '') + '>' +
    esc(PT('snippetCat_' + c)) + '</option>').join('');
  openDocModal('<h2>' + icon('snippet', 17) + ' ' +
    esc(existing ? PT('snippetEditCustom') : PT('snippetNewCustom')) + '</h2>' +
    '<label for="csName">' + esc(PT('snippetCustomName')) + '</label>' +
    '<input id="csName" value="' + esc(existing ? L.snippetLabel(existing, lang()) : '') + '">' +
    '<label for="csCat">' + esc(PT('snippetCustomCat')) + '</label>' +
    '<select id="csCat">' + catOpts + '</select>' +
    '<label for="csBlocks">' + esc(PT('snippetCustomBlocks')) + '</label>' +
    '<textarea id="csBlocks" rows="7" spellcheck="false">' +
    esc(customSnippetLines(existing)) + '</textarea>' +
    '<p class="dirNote">' + esc(PT('snippetCustomBlocksHint')) + '</p>' +
    '<div class="docBtns"><button id="csSave" class="primary">' +
    esc(PT('snippetCustomSave')) + '</button>' +
    '<button id="csCancel">' + esc(PT('cancelWord')) + '</button></div>');
  $('#csCancel').addEventListener('click', closeDocModal);
  $('#csSave').addEventListener('click', () => {
    const name = $('#csName').value.trim();
    if (!name) { toast(PT('snippetNameFirst'), true); return; }
    const blocks = parseCustomSnippetLines($('#csBlocks').value);
    if (!blocks.length) { toast(PT('snippetBlocksFirst'), true); return; }
    pushUndo(true);
    const sn = { id: existing ? existing.id : 'custom-' + L.uid(),
      cat: $('#csCat').value, name, en: name, ro: name, kw: name.toLowerCase(),
      blocks, custom: true };
    state.writer.customSnippets = L.normalizeCustomSnippets(
      existing ? state.writer.customSnippets.map(x => x.id === sn.id ? sn : x)
        : [...state.writer.customSnippets, sn]);
    saveWriterLocal(); markDirty(); closeDocModal();
    toast(PT('snippetCustomSaved'));
    openSnippetPicker(snippetTarget);
  });
}
/* ---- slugline builder ---- */
function openSluglineBuilder() {
  const target = snippetTarget || captureSnippetTarget();
  const locations = L.sluglineLocations(state.blocks);
  openDocModal('<h2>' + icon('slugline', 17) + ' ' + esc(PT('sluglineTitle')) + '</h2>' +
    '<label for="slIntExt">' + esc(PT('sluglineIntExt')) + '</label>' +
    '<select id="slIntExt">' + ['INT.','EXT.','INT./EXT.'].map(x =>
      '<option>' + x + '</option>').join('') + '</select>' +
    '<label for="slLocation">' + esc(PT('sluglineLocation')) + '</label>' +
    '<input id="slLocation" list="slLocations" autocomplete="off">' +
    '<datalist id="slLocations">' + locations.map(x =>
      '<option value="' + esc(x) + '">').join('') + '</datalist>' +
    '<label for="slSub">' + esc(PT('sluglineSublocation')) + '</label>' +
    '<input id="slSub" autocomplete="off">' +
    '<label for="slTime">' + esc(PT('sluglineTime')) + '</label>' +
    '<input id="slTime" list="slTimes" value="DAY" autocomplete="off">' +
    '<datalist id="slTimes">' + L.SLUGLINE_TIMES.map(x =>
      '<option value="' + esc(x) + '">').join('') + '</datalist>' +
    '<p class="dirNote">' + esc(PT('sluglineTimeHint')) + '</p>' +
    '<label>' + esc(PT('sluglinePreview')) + '</label>' +
    '<div id="slPreview" class="slugPreview"></div>' +
    '<div class="docBtns"><button id="slInsert" class="primary">' +
    esc(PT('sluglineInsert')) + '</button>' +
    '<button id="slCancel">' + esc(PT('cancelWord')) + '</button></div>');
  const build = () => L.buildSlugline({ intExt: $('#slIntExt').value,
    location: $('#slLocation').value, sublocation: $('#slSub').value,
    time: $('#slTime').value });
  const preview = () => { $('#slPreview').textContent = build(); };
  ['slIntExt','slLocation','slSub','slTime'].forEach(id =>
    $('#' + id).addEventListener('input', preview));
  preview();
  $('#slCancel').addEventListener('click', closeDocModal);
  $('#slInsert').addEventListener('click', () => {
    const slug = build();
    snippetTarget = target;
    closeDocModal();
    insertSnippet({ id: 'slugline-builder', cat: 'structures',
      en: slug, ro: slug,
      blocks: [['sceneHeading', slug, slug.split(' - ')[0].replace(/^(INT\.|EXT\.|INT\.\/EXT\.)\s*/, '') || slug],
        ['action', '']] });
  });
}
/* ---- cue extension toggle ---- */
function toggleCueExt(ext) {
  const b = state.blocks.find(x => x.id === focusId);
  if (!b || b.kind !== 'character') return;
  pushUndo(true);
  b.text = L.toggleCueExtension(b.text, ext);
  markDirty(); hideElementPicker();
  const at = b.text.indexOf(ext);
  if (at >= 0) focusBlockSelection(b.id, at, at + ext.length);
  else focusBlockSelection(b.id, 0, b.text.length);
}
/* ---- example project ---- */
async function openExampleProject() {
  if (!(await confirmDiscard())) return;
  if (typeof preserveCurrentToLibrary === 'function' &&
      preserveCurrentToLibrary() === false) return; // library save failed
  ensureWriter(state);
  clearUndoHistory();
  const keepLang = lang(), keepWriter = state.writer;
  state = L.exampleProjectState({ language: keepLang, author: '',
    writer: keepWriter });
  stateRev++; // replacement: preserve/memo caches must not leak across
  ensureP3(state); ensureP4(state); ensureWriter(state);
  currentPath = null;
  selSceneId = (scenes()[0] || {}).id || null;
  dirty = false;
  setCurrentLibraryId(null);
  const ti = $('#titleInput'); if (ti) ti.value = state.title;
  closeStartScreen(false);
  switchView('editor'); renderEditor(state.blocks[0] && state.blocks[0].id, 0);
  renderProduction(); renderSchedule(); renderCorkboard(); renderBeats();
  applyMachineLanguageToState();
  syncDocState(); persistNow(); applyLanguage();
  toast(PT('exampleOpened'));
}
async function resetExampleProject() {
  if (!state.exampleProject) {
    // A real project is open: Reset used to replace it with no prompt
    // at all. Same protection as New/Open/Example: confirm unsaved
    // work and preserve it to the library before replacing.
    if (!(await confirmDiscard())) return;
    if (typeof preserveCurrentToLibrary === 'function' &&
        preserveCurrentToLibrary() === false) return; // library save failed
    clearUndoHistory(); // no undo back into the replaced project
  } else if (dirty && !confirm(PT('exampleResetConfirm'))) return;
  try { if (tablePlayer.playing) stopTableRead(true); } catch (e) {}
  ensureWriter(state);
  if (state.exampleProject) pushUndo(true); // undo restores example edits
  const keepLang = lang(), keepWriter = state.writer;
  state = L.exampleProjectState({ language: keepLang, author: '',
    writer: keepWriter });
  stateRev++; // replacement: preserve/memo caches must not leak across
  ensureP3(state); ensureP4(state); ensureWriter(state);
  currentPath = null;
  selSceneId = (scenes()[0] || {}).id || null;
  dirty = false;
  setCurrentLibraryId(null); // never write the example over the preserved entry
  const ti = $('#titleInput'); if (ti) ti.value = state.title;
  closeStartScreen(false);
  switchView('editor'); renderEditor(state.blocks[0] && state.blocks[0].id, 0);
  renderProduction(); renderSchedule(); renderCorkboard(); renderBeats();
  applyMachineLanguageToState();
  syncDocState(); persistNow(); applyLanguage();
  toast(PT('exampleResetDone'));
}
/* ---- advanced shot list + templates ---- */
let shotFilterStatus = 'all', shotFilterScene = 'all';
const shotSelected = new Set(), shotDetailsOpen = new Set();
function shotStatusIcon(status) {
  return icon({ planned: 'statusPlanned', shot: 'statusShot',
    approved: 'statusApproved', omit: 'statusOmit' }[status] || 'statusPlanned', 14);
}
function shotTemplateOptions(selectedId) {
  ensureWriter(state);
  const presets = L.SHOT_TEMPLATES.map(t =>
    '<option value="' + esc(t.id) + '"' + (t.id === selectedId ? ' selected' : '') +
    '>' + esc(lang() === 'ro' ? t.ro : t.en) + ' (' + t.shots.length + ')</option>');
  const customs = state.writer.shotTemplates.map(t =>
    '<option value="' + esc(t.id) + '"' + (t.id === selectedId ? ' selected' : '') +
    '>' + esc(t.name) + ' (' + t.shots.length + ') · ' +
    esc(PT('shotTplCustomSuffix')) + '</option>');
  return presets.concat(customs).join('');
}
function renderShotTools() {
  const el = $('#shotTools'); if (!el) return;
  ensureWriter(state);
  const totals = L.shotTotals(state).grand;
  const prevTpl = ($('#shotTplSelect') || {}).value || 'dialogue-coverage';
  const prevBoard = $('#shotTplBoard') ? $('#shotTplBoard').checked : true;
  el.innerHTML = foldHTML(PT('shotTplTitle'),
    '<div class="shotToolsRow">' +
    '<select id="shotTplSelect" aria-label="' + esc(PT('shotTplTitle')) + '">' +
    shotTemplateOptions(prevTpl) + '</select>' +
    '<label class="shotCheck"><input type="checkbox" id="shotTplBoard"' +
    (prevBoard ? ' checked' : '') + '> ' + esc(PT('shotTplBoard')) + '</label>' +
    '<button type="button" id="shotTplApply" class="primary">' +
    esc(PT('shotTplApply')) + '</button>' +
    '<button type="button" id="shotTplSave">' + esc(PT('shotTplSaveSelected')) + '</button>' +
    '<button type="button" id="shotTplDelete" class="del">' +
    esc(PT('shotTplDelete')) + '</button></div>') +
    '<div class="shotToolsRow">' +
    '<label>' + esc(PT('shotFilterStatus')) +
    ' <select id="shotFilterStatus"><option value="all">' + esc(PT('shotFilterAll')) +
    '</option>' + L.SHOT_STATUSES.map(s => '<option value="' + s + '"' +
      (shotFilterStatus === s ? ' selected' : '') + '>' +
      esc(PT('shotStatus_' + s)) + '</option>').join('') + '</select></label>' +
    '<label>' + esc(PT('shotFilterScene')) +
    ' <select id="shotFilterScene"><option value="all">' + esc(PT('shotFilterAll')) +
    '</option>' + scenes().map(s => '<option value="' + esc(s.id) + '"' +
      (shotFilterScene === s.id ? ' selected' : '') + '>' +
      esc(sceneLabelOf(s.id)) + '. ' + esc(s.heading) + '</option>').join('') +
    '</select></label>' +
    '<span class="shotTotals">' + esc(PT('shotTotalsLine', {
      shots: totals.shots, minutes: totals.totalMin, setup: totals.setupMin, shoot: totals.shootMin,
      total: totals.totalMin, takes: totals.takes })) + '</span></div>';
  const isCustom = () => state.writer.shotTemplates
    .some(t => t.id === $('#shotTplSelect').value);
  const syncDelete = () => { $('#shotTplDelete').hidden = !isCustom(); };
  syncDelete();
  $('#shotTplSelect').addEventListener('change', syncDelete);
  $('#shotTplApply').addEventListener('click', applyShotTemplateUI);
  $('#shotTplSave').addEventListener('click', saveShotTemplateUI);
  $('#shotTplDelete').addEventListener('click', () => {
    const id = $('#shotTplSelect').value;
    if (!isCustom()) return;
    pushUndo(true);
    state.writer.shotTemplates = state.writer.shotTemplates.filter(t => t.id !== id);
    saveWriterLocal(); markDirty(); renderProduction();
    toast(PT('shotTplDeleted'));
  });
  $('#shotFilterStatus').addEventListener('change', e => {
    shotFilterStatus = e.target.value; renderProduction(); });
  $('#shotFilterScene').addEventListener('change', e => {
    shotFilterScene = e.target.value; renderProduction(); });
}
function applyShotTemplateUI() {
  ensureWriter(state);
  const sceneId = ($('#shotScene') || {}).value || selSceneId ||
    (scenes()[0] && scenes()[0].id);
  if (!sceneId) { toast(PT('writeSceneFirst'), true); return; }
  const tpl = L.shotTemplateById($('#shotTplSelect').value, state.writer);
  if (!tpl) return;
  const scene = scenes().find(s => s.id === sceneId);
  const propTag = state.tags.find(t => t.sceneId === sceneId &&
    /prop/i.test(t.category));
  pushUndo(true);
  const result = L.applyShotTemplate(state, tpl, sceneId, {
    speakers: scene ? scene.characters : [],
    location: scene ? L.locationName(scene.heading) : '',
    prop: propTag ? propTag.label : '',
    board: $('#shotTplBoard').checked ? curBoard() : null,
  });
  if (!result) return;
  markDirty(); renderProduction();
  if (currentView === 'storyboard') renderStoryboard();
  toast(PT('shotTplApplied', { count: result.shots.length,
    name: lang() === 'ro' && tpl.ro ? tpl.ro : (tpl.en || tpl.name) }));
}
function saveShotTemplateUI() {
  ensureWriter(state);
  const chosen = state.shots.filter(sh => shotSelected.has(sh.id));
  if (!chosen.length) { toast(PT('shotTplSelectFirst'), true); return; }
  openDocModal('<h2>' + icon('shotTemplate', 17) + ' ' +
    esc(PT('shotTplSaveSelected')) + '</h2>' +
    '<label for="tplName">' + esc(PT('shotTplNamePrompt')) + '</label>' +
    '<input id="tplName">' +
    '<div class="docBtns"><button id="tplSaveBtn" class="primary">' +
    esc(PT('snippetCustomSave')) + '</button>' +
    '<button id="tplCancelBtn">' + esc(PT('cancelWord')) + '</button></div>');
  $('#tplCancelBtn').addEventListener('click', closeDocModal);
  $('#tplSaveBtn').addEventListener('click', () => {
    const name = $('#tplName').value.trim();
    if (!name) { toast(PT('snippetNameFirst'), true); return; }
    pushUndo(true);
    const tpl = L.templateFromShots(name, chosen);
    state.writer.shotTemplates = L.normalizeShotTemplates(
      [...state.writer.shotTemplates, tpl]);
    saveWriterLocal(); markDirty(); closeDocModal(); renderProduction();
    toast(PT('shotTplSaved', { name }));
  });
}
function shotFieldInput(sh, field, label, type, extra) {
  return '<label class="shotField"><span>' + esc(label) + '</span>' +
    '<input type="' + (type || 'text') + '" data-shot-field="' + esc(field) +
    '" data-shot-id="' + esc(sh.id) + '" value="' + esc(sh[field] == null ? '' : sh[field]) +
    '" aria-label="' + esc(label) + '"' + (extra || '') + '></label>';
}
function shotLinkOptions(sh, field) {
  // Lazy: building every shot as an option in every row is O(n^2) DOM.
  // Render only the current link; wireShotRows fills the full list on
  // focus/mousedown.
  const cur = state.shots.find(x => x.id === sh[field]);
  return '<option value="">—</option>' + (cur
    ? '<option value="' + esc(cur.id) + '" selected>' +
      esc(shotNumber(cur)) + ' ' + esc(cur.desc.slice(0, 28)) + '</option>'
    : '');
}
function fillShotLinkOptions(sel) {
  if (sel.dataset.lazyFilled) return;
  sel.dataset.lazyFilled = '1';
  const sh = state.shots.find(x => x.id === sel.dataset.shotId);
  if (!sh) return;
  const field = sel.dataset.shotField;
  const numbers = shotNumberMap();
  sel.innerHTML = '<option value="">—</option>' + state.shots
    .filter(x => x.id !== sh.id).map(x =>
      '<option value="' + esc(x.id) + '"' + (sh[field] === x.id ? ' selected' : '') +
      '>' + esc(numbers.get(x.id) || '?') + ' ' + esc(x.desc.slice(0, 28)) + '</option>').join('');
  sel.value = sh[field] || '';
}
function fillShotSceneOptions(sel) {
  if (sel.dataset.lazyFilled) return;
  sel.dataset.lazyFilled = '1';
  const sh = state.shots.find(x => x.id === sel.dataset.shotScene);
  const cur = sh ? sh.sceneId : sel.value;
  sel.innerHTML = scenes().map(x => '<option value="' + esc(x.id) + '"' +
    (x.id === cur ? ' selected' : '') + '>' +
    esc(sceneLabelOf(x.id)) + '. ' + esc(x.heading) + '</option>').join('');
  if (cur) sel.value = cur;
}
function shotRowHTML(sh, codes) {
  const statusOpts = L.SHOT_STATUSES.map(s =>
    '<option value="' + s + '"' + (sh.status === s ? ' selected' : '') + '>' +
    esc(PT('shotStatus_' + s)) + '</option>').join('');
  return '<tr class="shotRow shotStatus-' + esc(sh.status) + '">' +
    '<td><input type="checkbox" data-shot-select="' + esc(sh.id) + '"' +
    (shotSelected.has(sh.id) ? ' checked' : '') + ' aria-label="' +
    esc(PT('shotSelectLabel')) + '"></td>' +
    '<td><b>' + esc(shotNumber(sh)) + '</b>' +
    (codes[sh.id] ? '<br><span class="shotBoardCode">' + esc(codes[sh.id]) + '</span>' : '') +
    '</td><td class="shotImgCell"><span class="shotThumbWrap">' +
    (sh.image ? '<img class="shotThumb" src="' + esc(qaSafeImageSrc(sh.image)) + '" alt="">'
      : '<span class="shotThumbGen" aria-hidden="true"><span>' +
        esc(codes[sh.id] || shotNumber(sh)) + '</span><b>' +
        esc(sh.size || 'CU') + '</b></span>') +
    '<button class="shotImgBtn" data-shot-img="' + esc(sh.id) +
    '" title="' + esc(sh.image ? PT('replaceWord') : PT('attachImage')) +
    '" aria-label="' + esc(sh.image ? PT('replaceWord') : PT('attachImage')) +
    '">+</button>' +
    (sh.image ? '<button class="del shotImgDel" data-shot-img-del="' + esc(sh.id) +
      '" title="' + esc(PT('removeImage')) + '" aria-label="' +
      esc(PT('removeImage')) + '">x</button>' : '') + '</span></td>' +
    '<td class="shotDescCell"><span class="shotDescLine"><b>' + esc(sh.desc) +
    '</b><small>' +
    esc([sh.size, sh.movement, sh.lens].filter(Boolean).join(' \u00b7 ')) +
    (sh.setup ? ' \u00b7 ' + esc(sh.setup) : '') + '</small></span>' +
    '<details class="shotDetails" data-shot-details="' + esc(sh.id) + '"' +
    (shotDetailsOpen.has(sh.id) ? ' open' : '') + '><summary>' +
    esc(PT('shotDetailsLabel')) + '</summary><div class="shotDetailsGrid">' +
    shotFieldInput(sh, 'desc', PT('descriptionWord')) +
    shotFieldInput(sh, 'size', PT('sizeWord')) +
    shotFieldInput(sh, 'movement', PT('movementWord')) +
    shotFieldInput(sh, 'lens', PT('lensLabel')) +
    shotFieldInput(sh, 'notes', PT('notesWord')) +
    shotFieldInput(sh, 'circledTake', PT('shotCircledLabel'), 'number', ' min="0" max="999"') +
    shotFieldInput(sh, 'takeNotes', PT('shotTakeNotesLabel')) +
    shotFieldInput(sh, 'continuityNote', PT('shotContinuityLabel')) +
    shotFieldInput(sh, 'setup', PT('shotSetupLabel')) +
    shotFieldInput(sh, 'estSetupMin', PT('shotEstSetupLabel'), 'number', ' min="0" max="1440"') +
    shotFieldInput(sh, 'estShootMin', PT('shotEstShootLabel'), 'number', ' min="0" max="1440"') +
    '<label class="shotField"><span>' + esc(PT('sceneWord')) + '</span>' +
    '<select data-shot-scene="' + esc(sh.id) + '" aria-label="' +
    esc(PT('sceneWord')) + '">' +
    (() => { const sc = scenes().some(x => x.id === sh.sceneId)
        ? scenes().find(x => x.id === sh.sceneId) : null;
      return sc ? '<option value="' + esc(sc.id) + '" selected>' +
          esc(sceneLabelOf(sc.id)) + '. ' + esc(sc.heading) + '</option>'
        : '<option value="" selected>—</option>'; })() +
    '</select></label>' +
    '<label class="shotField"><span>' + esc(PT('shotPrevLabel')) + '</span>' +
    '<select data-shot-field="prevShotId" data-shot-id="' + esc(sh.id) + '">' +
    shotLinkOptions(sh, 'prevShotId') + '</select></label>' +
    '<label class="shotField"><span>' + esc(PT('shotNextLabel')) + '</span>' +
    '<select data-shot-field="nextShotId" data-shot-id="' + esc(sh.id) + '">' +
    shotLinkOptions(sh, 'nextShotId') + '</select></label>' +
    '</div></details></td>' +
    '<td><span class="shotStatusIcon">' + shotStatusIcon(sh.status) + '</span>' +
    '<select data-shot-field="status" data-shot-id="' + esc(sh.id) +
    '" aria-label="' + esc(PT('shotStatusLabel')) + '">' + statusOpts + '</select></td>' +
    '<td><input type="number" min="0" max="999" class="shotTakes" ' +
    'data-shot-field="takes" data-shot-id="' + esc(sh.id) + '" value="' +
    esc(sh.takes) + '" aria-label="' + esc(PT('shotTakesLabel')) + '"></td>' +
    '<td class="shotActions"><button data-shot-board="' + esc(sh.id) + '" title="' +
    esc(PT('boardSendShot')) + '">' + esc(PT('boardSendShotShort')) + '</button> ' +
    '<button class="del" data-shot="' + esc(sh.id) + '" title="' +
    esc(PT('deleteLabel')) + '" aria-label="' + esc(PT('deleteLabel')) +
    '">x</button></td></tr>';
}
function shotTableHTML() {
  if (!state.shots.length) return emptyHTML('emptyShots');
  const codes = L.boardCodesByShot(ensureBoards(state));
  const visible = L.filterShots(state.shots,
    { status: shotFilterStatus, sceneId: shotFilterScene });
  if (!visible.length) return '<p class="shotNone">' + esc(PT('shotNoneFiltered')) + '</p>';
  const strip = '<div class="shotStrip" role="group" aria-label="' +
    esc(PT('storyboardLabel') || 'Storyboard') + '">' +
    visible.slice(0, 24).map(sh =>
      '<button class="stripFrame" data-strip-shot="' + esc(sh.id) +
      '" title="' + esc(sh.desc) + '" aria-label="' +
      esc((codes[sh.id] || shotNumber(sh)) + ' ' + sh.desc) + '">' +
      (sh.image ? '<img class="stripImg" src="' + esc(qaSafeImageSrc(sh.image)) + '" alt="">'
        : '<span class="stripGen" aria-hidden="true"><span>' +
          esc(codes[sh.id] || shotNumber(sh)) + '</span><b>' +
          esc(sh.size || 'CU') + '</b></span>') +
      '<small>' + esc(sh.desc) + '</small></button>').join('') + '</div>';
  return strip + '<table class="shotTable"><tr><th></th><th>' + esc(PT('shotWord')) +
    '</th><th>' + esc(PT('imageWord')) + '</th><th>' + esc(PT('descriptionWord')) +
    '</th><th>' + esc(PT('shotStatusLabel')) + '</th><th>' +
    esc(PT('shotTakesLabel')) + '</th><th></th></tr>' +
    visible.map(sh => shotRowHTML(sh, codes)).join('') + '</table>';
}
/* Rebuild the shot table without dropping keyboard focus: remember the
   focused shot field (and caret), restore it on the rebuilt row. */
function renderProductionPreservingFocus() {
  const ae = document.activeElement;
  const key = (ae && ae.dataset && (ae.dataset.shotId || ae.dataset.shotScene))
    ? { id: ae.dataset.shotId || ae.dataset.shotScene,
        field: ae.dataset.shotField || '', scene: !!ae.dataset.shotScene,
        start: ae.selectionStart, end: ae.selectionEnd } : null;
  renderProduction();
  if (!key) return;
  const el = document.querySelector(key.scene
    ? '[data-shot-scene="' + selAttr(key.id) + '"]'
    : '[data-shot-field="' + selAttr(key.field) + '"][data-shot-id="' +
      selAttr(key.id) + '"]');
  if (!el) return;
  el.focus();
  if (key.start != null && el.setSelectionRange) {
    try { el.setSelectionRange(key.start, key.end); } catch (e) {}
  }
}
function wireShotRows() {
  document.querySelectorAll('select[data-shot-field="prevShotId"],' +
    'select[data-shot-field="nextShotId"]').forEach(sel => {
    sel.addEventListener('focus', () => fillShotLinkOptions(sel));
    sel.addEventListener('mousedown', () => fillShotLinkOptions(sel));
  });
  document.querySelectorAll('select[data-shot-scene]').forEach(sel => {
    sel.addEventListener('focus', () => fillShotSceneOptions(sel));
    sel.addEventListener('mousedown', () => fillShotSceneOptions(sel));
  });
  document.querySelectorAll('[data-shot-select]').forEach(cb =>
    cb.addEventListener('change', () => {
      if (cb.checked) shotSelected.add(cb.dataset.shotSelect);
      else shotSelected.delete(cb.dataset.shotSelect);
    }));
  document.querySelectorAll('[data-shot-details]').forEach(d =>
    d.addEventListener('toggle', () => {
      if (d.open) shotDetailsOpen.add(d.dataset.shotDetails);
      else shotDetailsOpen.delete(d.dataset.shotDetails);
    }));
  document.querySelectorAll('[data-shot-field]').forEach(el =>
    el.addEventListener('change', () => {
      const sh = state.shots.find(x => x.id === el.dataset.shotId);
      if (!sh) return;
      pushUndo(true);
      L.updateShotField(sh, el.dataset.shotField, el.value);
      boardSyncLinked(); // board cards follow shot edits
      markDirty();
      // change fires on blur: rebuilding synchronously destroys the
      // element being clicked (eaten click) and the next focus target.
      // Defer one tick so the click lands, then restore focus.
      setTimeout(() => {
        renderProductionPreservingFocus();
        if (currentView === 'schedule') renderSchedule();
      }, 0);
    }));
  document.querySelectorAll('[data-shot-scene]').forEach(sel =>
    sel.addEventListener('change', () => {
      const sh = state.shots.find(x => x.id === sel.dataset.shotScene);
      if (!sh || !sel.value || sh.sceneId === sel.value) return;
      pushUndo(true);
      sh.sceneId = sel.value; // reassign (orphan shots included)
      for (const bd of ensureBoards(state).boards)
        for (const c of bd.cards) if (c.shotId === sh.id) c.sceneId = sel.value;
      markDirty();
      setTimeout(renderProductionPreservingFocus, 0);
    }));
  document.querySelectorAll('[data-strip-shot]').forEach(b =>
    b.addEventListener('click', () => switchView('storyboard')));
  document.querySelectorAll('[data-shot-board]').forEach(b =>
    b.addEventListener('click', () => sendShotToBoard(b.dataset.shotBoard)));
  document.querySelectorAll('[data-shot]').forEach(b => b.addEventListener('click', () => {
    pushUndo(true);
    const deadId = b.dataset.shot;
    state.shots = state.shots.filter(x => x.id !== deadId);
    shotSelected.delete(deadId); shotDetailsOpen.delete(deadId);
    // No phantom links: board cards keep their frame but lose the
    // deleted shot, and prev/next shot chains drop the reference.
    for (const bd of ensureBoards(state).boards)
      for (const c of bd.cards) if (c.shotId === deadId) c.shotId = '';
    state.shots.forEach(x => {
      if (x.prevShotId === deadId) x.prevShotId = '';
      if (x.nextShotId === deadId) x.nextShotId = '';
    });
    markDirty(); renderProduction(); }));
  document.querySelectorAll('[data-shot-img]').forEach(b =>
    b.addEventListener('click', () => attachShotImage(b.dataset.shotImg)));
  document.querySelectorAll('[data-shot-img-del]').forEach(b =>
    b.addEventListener('click', () => {
      const sh = state.shots.find(x => x.id === b.dataset.shotImgDel); if (!sh) return;
      pushUndo(true); delete sh.image; boardSyncLinked();
      markDirty(); renderProduction(); renderWriteStrip(true);
      if (currentView === 'storyboard') renderStoryboard(); }));
}
/* snippet picker wiring */
(function initSnippetPicker() {
  const picker = $('#snippetPicker'); if (!picker) return;
  const input = $('#snippetInput');
  input.addEventListener('input', () => { snippetIndex = 0; renderSnippetPicker(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSnippetIndex(snippetIndex + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSnippetIndex(snippetIndex - 1); }
    else if (e.key === 'Home') { e.preventDefault(); setSnippetIndex(0); }
    else if (e.key === 'End') { e.preventDefault(); setSnippetIndex(snippetResults.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); insertSnippet(snippetResults[snippetIndex]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSnippetPicker(true); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const btns = [...picker.querySelectorAll('#snippetCats button, #snippetFoot button')];
      const i = btns.indexOf(document.activeElement);
      // Focus is on the input (not in btns): Shift+Tab goes to the LAST
      // button, Tab to the first — index -1 arithmetic skipped one.
      const next = i < 0 ? (e.shiftKey ? btns[btns.length - 1] : btns[0])
        : btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length];
      (next || input).focus();
    }
  });
  picker.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSnippetPicker(true); }
    else if (e.key === 'Tab' && document.activeElement !== input) {
      const focusables = [input, ...picker.querySelectorAll(
        '#snippetCats button, #snippetFoot button')];
      const i = focusables.indexOf(document.activeElement);
      e.preventDefault();
      focusables[(i + (e.shiftKey ? -1 : 1) + focusables.length) %
        focusables.length].focus();
    }
  });
  picker.addEventListener('click', e => {
    if (e.target.id === 'snippetPicker') closeSnippetPicker(true);
  });
})();

/* ---- v1.9.1 first-open tutorial: 7 steps, spotlight on real UI ----
   Auto-shows once on a truly fresh profile (no tutorial flag and no
   welcome dismissal); replay from overflow/palette/settings anytime. */
const TUTORIAL_STEPS = [
  { icon: 'home', target: '.launcherBar',
    before: () => openStartScreen() },
  { icon: 'action', target: '#page .sheet',
    before: () => { closeStartScreen(false); switchView('editor'); } },
  { icon: 'snippet', target: '#paletteHint',
    before: () => switchView('editor') },
  { icon: 'beats', target: '#modes',
    before: () => switchView('editor') },
  { icon: 'storyboard', target: '#boardCanvas',
    before: () => { closeStartScreen(false); switchView('storyboard'); } },
  { icon: 'coverage', target: '#coverage .dirHead',
    before: () => switchView('coverage') },
  { icon: 'pdf', target: '#pdfBtn',
    before: () => switchView('editor') },
];
let tutIndex = -1, tutReturn = null;
function tutorialSeen() {
  try { return localStorage.getItem('scenarist-tutorial-seen') === '1'; }
  catch (e) { return false; }
}
function markTutorialSeen() {
  try { localStorage.setItem('scenarist-tutorial-seen', '1'); } catch (e) {}
}
function startTutorial() {
  closePopovers();
  const help = $('#helpModal'); if (help) help.hidden = true;
  tutReturn = { view: currentView,
    launcherOpen: !($('#startScreen') && $('#startScreen').hidden) };
  tutIndex = 0;
  showTutorialStep();
}
function endTutorial() {
  markTutorialSeen();
  const el = $('#tutorial'); if (el) el.hidden = true;
  tutIndex = -1;
  if (tutReturn && tutReturn.launcherOpen) openStartScreen();
  else if (tutReturn) {
    closeStartScreen(false);
    switchView(tutReturn.view || 'editor');
    if (tutReturn.view === 'editor') focusEditorBlock();
  }
  tutReturn = null;
}
function showTutorialStep() {
  const step = TUTORIAL_STEPS[tutIndex];
  if (!step) { endTutorial(); return; }
  if (step.before) step.before();
  let el = $('#tutorial');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tutorial';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el);
  }
  const n = tutIndex + 1, total = TUTORIAL_STEPS.length;
  el.setAttribute('aria-label', PT('tut' + n + 'Title'));
  el.innerHTML = '<div id="tutRing" aria-hidden="true"></div>'
    + '<div id="tutCard"><div class="tutIcon">' + icon(step.icon, 22) + '</div>'
    + '<h2>' + esc(PT('tut' + n + 'Title')) + '</h2>'
    + '<p>' + esc(PT('tut' + n + 'Body')) + '</p>'
    + '<div class="tutStepNote">' + esc(PT('tutorialStepOf', { n, total })) + '</div>'
    + '<div class="tutFoot"><span class="tutDots" aria-hidden="true">'
    + TUTORIAL_STEPS.map((_, i) =>
        '<i class="' + (i === tutIndex ? 'on' : '') + '"></i>').join('')
    + '</span>'
    + '<button id="tutSkip" class="quiet">' + esc(PT('tutorialSkip')) + '</button>'
    + (tutIndex > 0
        ? '<button id="tutBack" class="quiet">' + esc(PT('tutorialBack')) + '</button>'
        : '')
    + '<button id="tutNext" class="primary">' +
      esc(PT(tutIndex === total - 1 ? 'tutorialDone' : 'tutorialNext')) +
      '</button></div></div>';
  el.hidden = false;
  $('#tutSkip').addEventListener('click', endTutorial);
  const back = $('#tutBack');
  if (back) back.addEventListener('click', () => {
    tutIndex = Math.max(0, tutIndex - 1); showTutorialStep(); });
  $('#tutNext').addEventListener('click', () => {
    tutIndex++; showTutorialStep(); });
  el.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTutorial(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); tutIndex++; showTutorialStep(); }
    else if (e.key === 'ArrowLeft' && tutIndex > 0) {
      e.preventDefault(); tutIndex--; showTutorialStep(); }
    else if (e.key === 'Tab') trapTab(el, e);
  };
  requestAnimationFrame(() => positionTutorial(step));
  const next = $('#tutNext'); if (next) next.focus();
}
function positionTutorial(step) {
  const ring = $('#tutRing'), card = $('#tutCard');
  if (!ring || !card) return;
  const target = document.querySelector(step.target);
  const vw = window.innerWidth, vh = window.innerHeight;
  if (!target) {
    ring.style.display = 'none';
    card.style.left = Math.max(12, (vw - card.offsetWidth) / 2) + 'px';
    card.style.top = Math.max(12, (vh - card.offsetHeight) / 2) + 'px';
    return;
  }
  ring.style.display = '';
  const r = target.getBoundingClientRect(), pad = 8;
  ring.style.left = (r.left - pad) + 'px';
  ring.style.top = (r.top - pad) + 'px';
  ring.style.width = (r.width + pad * 2) + 'px';
  ring.style.height = (r.height + pad * 2) + 'px';
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let left = Math.min(Math.max(12, r.left), vw - cw - 12);
  let top = r.bottom + pad + 14;
  if (top + ch > vh - 12) top = r.top - pad - 14 - ch;
  if (top < 12) { top = Math.max(12, (vh - ch) / 2); left = Math.max(12, (vw - cw) / 2); }
  card.style.left = left + 'px';
  card.style.top = top + 'px';
}
window.addEventListener('resize', () => {
  if (tutIndex >= 0) positionTutorial(TUTORIAL_STEPS[tutIndex]);
});
function maybeStartTutorial() {
  if (tutorialSeen()) return;
  let welcomed = false;
  try { welcomed = localStorage.getItem('scenarist-welcome-dismissed') === '1'; }
  catch (e) {}
  if (welcomed) { markTutorialSeen(); return; }
  startTutorial();
}

/* ---- declutter init ---- */
(function initDeclutter() {
  try { const pref = localStorage.getItem('scenarist-nav-collapsed');
    if (pref === null || pref === '1') toggleNavigator(true); } catch (e) {}
  const homeBtn = $('#homeBtn');
  if (homeBtn) { homeBtn.addEventListener('click', openStartScreen);
    homeBtn.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStartScreen(); } }); }
  const startEl = $('#startScreen');
  if (startEl) startEl.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!$('#docModal').hidden || !$('#helpModal').hidden) return; // modal is topmost
      e.preventDefault(); e.stopPropagation(); closeStartScreen(true); }
    else if (e.key === 'Tab') {
      if (!$('#docModal').hidden || !$('#helpModal').hidden) return;
      const btns = [...startEl.querySelectorAll('button,input,select,.projCard')]
        .filter(el => !el.disabled && el.offsetParent !== null);
      if (!btns.length) return;
      const i = btns.indexOf(document.activeElement);
      e.preventDefault();
      btns[i < 0 ? (e.shiftKey ? btns.length - 1 : 0)
        : (i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
    }
  });
  // Splash (exact logo, brief, no fake progress) -> project launcher.
  // The app opens at the library; Continue is the fast path back in.
  const splash = $('#splash');
  openStartScreen();
  if (splash) setTimeout(() => { splash.classList.add('splashDone');
    setTimeout(() => { splash.remove(); maybeStartTutorial(); }, 260); }, 650);
  else { if (startEl) startEl.hidden = false; maybeStartTutorial(); }
  $('#menuBtn').addEventListener('click', toggleOverflowMenu);
  const menuArrows = containerSel => {
    const container = $(containerSel);
    container.addEventListener('keydown', e => {
      if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
      const items = [...container.querySelectorAll('button:not([disabled]),input:not([disabled])')]
        .filter(el => el.offsetParent !== null || el === document.activeElement);
      const i = items.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault();
      const next = e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1]
        : items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
    });
  };
  menuArrows('#overflowMenu'); menuArrows('#settingsPop');
  $('#overflowMenu').addEventListener('keydown', e => trapTab($('#overflowMenu'), e));
  $('#settingsPop').addEventListener('keydown', e => trapTab($('#settingsPop'), e));
  $('#inspectorBtn').addEventListener('click', () => toggleInspector());
  $('#inspClose').addEventListener('click', () => toggleInspector(false));
  $('#navToggle').addEventListener('click', () => toggleNavigator());
  initNavResize();
  $('#paletteHint').addEventListener('click', openPalette);
  $('#paletteHint').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPalette(); } });
  $('#paletteInput').addEventListener('input', e => renderPaletteResults(e.target.value));
  $('#paletteInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex(paletteIndex + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex(paletteIndex - 1); }
    else if (e.key === 'Home') { e.preventDefault(); setPaletteIndex(0); }
    else if (e.key === 'End') { e.preventDefault(); setPaletteIndex(paletteResults.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); runPaletteItem(paletteIndex); }
    else if (e.key === 'Tab') { e.preventDefault(); } // modal trap: stay in the combobox
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  $('#palette').addEventListener('keydown', e => {
    if (e.key === 'Tab') { e.preventDefault(); $('#paletteInput').focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  $('#palette').addEventListener('click', e => { if (e.target.id === 'palette') closePalette(); });
  document.addEventListener('mousedown', e => {
    if (!e.target.closest('#overflowMenu,#settingsPop,#menuBtn')) closePopovers();
    if (!e.target.closest('#elementPicker,textarea.blk')) hideElementPicker();
  });
  $('#elementsMenu').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation();
      closeElementsMenu(true); return; }
    if (e.key === 'ArrowDown') { e.preventDefault();
      setElementsMenuIndex(elementsMenuIndex + 1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault();
      setElementsMenuIndex(elementsMenuIndex - 1); return; }
    if (e.key === 'Home') { e.preventDefault(); setElementsMenuIndex(0); return; }
    if (e.key === 'End') { e.preventDefault();
      setElementsMenuIndex(L.ELEMENT_MENU.length - 1); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault();
      const e2 = L.ELEMENT_MENU[elementsMenuIndex];
      if (e2) chooseElement(e2.id); return; }
    if (e.key === 'Tab') { e.preventDefault();
      setElementsMenuIndex(elementsMenuIndex + (e.shiftKey ? -1 : 1)); return; }
    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const hit = L.ELEMENT_MENU.find(x =>
        x.key.toLowerCase() === e.key.toLowerCase());
      if (hit) { e.preventDefault(); chooseElement(hit.id); }
    }
  });
  document.addEventListener('mousedown', e => {
    const menu = $('#elementsMenu');
    if (menu && !menu.hidden && !menu.contains(e.target))
      closeElementsMenu(false);
  });
  $('#elementPicker').addEventListener('keydown', e => {
    if (e.key === 'Tab') { trapTab($('#elementPicker'), e); return; }
    const btns = [...$('#elementPicker').querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideElementPicker(true); return; }
    if (!['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'].includes(e.key)) return;
    if (i < 0) return;
    e.preventDefault();
    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const next = e.key === 'Home' ? btns[0] : e.key === 'End' ? btns[btns.length - 1]
      : btns[(i + (fwd ? 1 : -1) + btns.length) % btns.length];
    if (next) next.focus();
  });
  document.addEventListener('selectionchange', () => {
    const ta = document.activeElement;
    if (ta && ta.classList && ta.classList.contains('blk') &&
        ta.selectionStart !== ta.selectionEnd) showElementPicker(false);
  });
  document.addEventListener('focusin', e => {
    if (e.target.classList && e.target.classList.contains('blk')) updateElementNote();
  });
  if (!focusId && state.blocks[0]) focusId = state.blocks[0].id;
  updateModeUI(); renderStats();
})();
