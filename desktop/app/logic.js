// Pure logic shared by renderer + node tests. No DOM, no deps.
(function (root, factory) { const api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; root.ScriptLogic = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KINDS = ['sceneHeading','action','character','parenthetical','dialogue','transition','shot','centered','section'];
  const ON_ENTER = { sceneHeading:'action', action:'action', character:'dialogue', parenthetical:'dialogue', dialogue:'action', transition:'sceneHeading', shot:'action', centered:'action', section:'sceneHeading' };
  const ON_TAB = { sceneHeading:'transition', action:'character', character:'parenthetical', parenthetical:'dialogue', dialogue:'parenthetical', transition:'sceneHeading', shot:'character', centered:'action', section:'sceneHeading' };
  const ON_SHIFT_TAB = { sceneHeading:'shot', action:'sceneHeading', character:'transition', parenthetical:'character', dialogue:'character', transition:'action', shot:'sceneHeading', centered:'action', section:'action' };
  const SHORTCUTS = { '1':'sceneHeading','2':'action','3':'character','4':'parenthetical','5':'dialogue','6':'transition','7':'shot' };
  /* v2.4.0 Final Draft-style Elements menu (double-Space at block start).
     FD element names map onto our kinds; FD-only elements keep their
     identity in block.sub so Fountain/FDX/project round-trips preserve
     them (FDX Type + CustomSub; Fountain depth/synopsis/lyric markers
     or a [[scenarist:sub]] note where Fountain has no native form). */
  const ELEMENT_MENU = [
    { key:'G', id:'general', kind:'action', sub:'general' },
    { key:'S', id:'sceneHeading', kind:'sceneHeading' },
    { key:'A', id:'action', kind:'action' },
    { key:'C', id:'character', kind:'character' },
    { key:'P', id:'parenthetical', kind:'parenthetical' },
    { key:'D', id:'dialogue', kind:'dialogue' },
    { key:'T', id:'transition', kind:'transition' },
    { key:'H', id:'shot', kind:'shot' },
    { key:'L', id:'castList', kind:'action', sub:'castList' },
    { key:'N', id:'newAct', kind:'centered', sub:'newAct' },
    { key:'Q', id:'sequence', kind:'section', sub:'sequence' },
    { key:'O', id:'endOfAct', kind:'centered', sub:'endOfAct' },
    { key:'0', id:'summary', kind:'section', sub:'summary' },
    { key:'1', id:'outline1', kind:'section', sub:'outline1' },
    { key:'2', id:'outline2', kind:'section', sub:'outline2' },
    { key:'E', id:'section', kind:'section' },
    { key:'Y', id:'synopsis', kind:'section', sub:'synopsis' },
    { key:'M', id:'centered', kind:'centered' },
    { key:'R', id:'lyric', kind:'dialogue', sub:'lyric' },
    { key:'U', id:'dualDialogue', kind:'character', dual:true },
  ];
  const ELEMENT_SUBS = { general:'action', castList:'action',
    pageBreak:'action', boneyard:'action', newAct:'centered',
    endOfAct:'centered', sequence:'section', summary:'section',
    outline1:'section', outline2:'section', outline3:'section', synopsis:'section',
    lyric:'dialogue' };
  const validSub = (kind, sub) =>
    (typeof sub === 'string' && ELEMENT_SUBS[sub] === kind) ? sub : null;
  const elementMenuEntry = id => ELEMENT_MENU.find(e => e.id === id) || null;
  // Apply a menu choice to a block (pure; renderer handles dual pairing).
  function applyElementChoice(b, id) {
    const e = elementMenuEntry(id); if (!b || !e) return null;
    b.kind = e.kind;
    if (e.sub) b.sub = e.sub; else delete b.sub;
    return e;
  }
  const currentElementId = b => {
    if (!b) return 'action';
    if (b.sub && validSub(b.kind, b.sub)) return b.sub;
    return b.kind;
  };
  const SLUG_RE = /^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.|EXT\.|EST\.|INT(?=\s+[A-ZĂÂÎȘȚÀ-Þ0-9])|EXT(?=\s+[A-ZĂÂÎȘȚÀ-Þ0-9])|EST(?=\s+[A-ZĂÂÎȘȚÀ-Þ0-9]))(?=[\s]|$)/i;
  const isSlugline = t => SLUG_RE.test(String(t||'').trim());
  // FD/WGA revision cycle incl. Tan + second cycle (fidelity/COMPARISON.md).
  const REVISION_COLORS = ['White','Blue','Pink','Yellow','Green','Goldenrod','Buff','Salmon','Cherry','Tan',
    '2nd White','2nd Blue','2nd Pink','2nd Yellow','2nd Green','2nd Goldenrod','2nd Buff','2nd Salmon','2nd Cherry','2nd Tan'];
  // Canonical revision colour from any spelling ('2nd blue', 'BLUE', 'Blue Rev.').
  const revisionColorName = name => {
    const m = String(name || '').trim().toLowerCase()
      .match(/^(2nd\s+)?(white|blue|pink|yellow|green|goldenrod|buff|salmon|cherry|tan)\b/);
    if (!m) return null;
    const base = m[2].charAt(0).toUpperCase() + m[2].slice(1);
    return m[1] ? '2nd ' + base : base;
  };
  /* FD default geometry (P5 fidelity; evidence fidelity/SPEC-SOURCES.md §2a,
     mirrored from core src/pagination.ts + src/pdf.ts FD_GEOMETRY).
     leftIn/rightIn are absolute inches from the left paper edge; Courier
     12pt = 10 chars/inch. A4 keeps the same absolute edges / fixed 60ch
     action measure (58 lines) — the right margin absorbs the narrower page.
     Exported for renderer + tests; pagination, printHTML, DOCX, RTF and FDX
     ElementSettings all derive from this one table. */
  const GEOMETRY = {
    charsPerInch: 10,
    page: { Letter: { widthIn: 8.5, heightIn: 11, linesPerPage: 54 },
            A4: { widthIn: 8.27, heightIn: 11.69, linesPerPage: 58 } },
    elements: {
      sceneHeading:  { leftIn: 1.50, rightIn: 7.50, widthCh: 60, spaceBeforeLines: 2, spaceBeforePt: 24 },
      action:        { leftIn: 1.50, rightIn: 7.50, widthCh: 60, spaceBeforeLines: 1, spaceBeforePt: 12 },
      character:     { leftIn: 3.50, rightIn: 7.25, widthCh: 37, spaceBeforeLines: 1, spaceBeforePt: 12 },
      parenthetical: { leftIn: 3.00, rightIn: 5.50, firstLeftIn: 2.90, firstIndentIn: -0.10,
                       widthCh: 25, firstWidthCh: 26, spaceBeforeLines: 0, spaceBeforePt: 0 },
      dialogue:      { leftIn: 2.50, rightIn: 6.00, widthCh: 35, spaceBeforeLines: 0, spaceBeforePt: 0 },
      transition:    { leftIn: 5.50, rightIn: 7.10, widthCh: 56, spaceBeforeLines: 1, spaceBeforePt: 12 },
      shot:          { leftIn: 1.50, rightIn: 7.50, widthCh: 60, spaceBeforeLines: 2, spaceBeforePt: 24 },
      centered:      { leftIn: 1.50, rightIn: 7.50, widthCh: 60, spaceBeforeLines: 1, spaceBeforePt: 12 },
      section:       { leftIn: 1.50, rightIn: 7.50, widthCh: 60, spaceBeforeLines: 2, spaceBeforePt: 24 },
    },
    dual: { characterWidthCh: 22, parentheticalWidthCh: 20, dialogueWidthCh: 25 },
    sceneNumberLeftIn: 0.75, sceneNumberRightIn: 7.38,
    revisionAsteriskIn: 7.75, pageNumberRightIn: 7.25, headerMarginIn: 0.50,
  };
  const CAPS_KINDS = ['sceneHeading','character','transition','shot'];
  let seq = 0; const uid = () => 'b' + Date.now().toString(36) + (++seq).toString(36) + Math.random().toString(36).slice(2,6);
  const block = (kind, text, sub) => ({ id: uid(),
    kind: KINDS.includes(kind) ? kind : 'action', text: String(text || ''),
    ...(validSub(KINDS.includes(kind) ? kind : 'action', sub) ? { sub } : {}) });


  // --- shared validation helpers (normalize / security) ---
  const txt = (v, d) => (typeof v === 'string' ? v
    : (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean'
      ? String(v) : (d || ''));
  const blockText = v => typeof v === 'string' ? v
    : (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean'
      ? String(v) : ''; // objects/arrays -> '', never '[object Object]'
  /* Canonical text for identity comparisons: NFC (precomposed vs
     combining sequences are the same name) + Romanian legacy cedilla
     forms (ŞşŢţ) folded to the correct comma-below forms (ȘșȚț). */
  const canonText = v => String(v == null ? '' : v).normalize('NFC')
    .replace(/\u015E/g, '\u0218').replace(/\u015F/g, '\u0219')
    .replace(/\u0162/g, '\u021A').replace(/\u0163/g, '\u021B');
  /* Diacritic-insensitive fold for search/name keys: NFD + strip marks
     (comma-below and cedilla both vanish), lower-case. */
  const foldText = v => canonText(v).normalize('NFD')
    .replace(/\p{M}/gu, '').toLowerCase();
  const safeIdRaw = v => {
    if (typeof v !== 'string' && typeof v !== 'number') return null;
    const cleaned = String(v).replace(/[^A-Za-z0-9._:-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '').slice(0, 128).replace(/[^A-Za-z0-9]+$/, '');
    return cleaned || null;
  };
  const safeId = v => safeIdRaw(v) || uid();
  const NAMED_COLORS = new Set(('black white gray grey silver maroon red purple fuchsia green lime olive yellow navy blue teal aqua orange pink brown gold coral crimson indigo ivory khaki lavender magenta salmon tan turquoise violet').split(' '));
  const safeColor = (v, def) => {
    const c = txt(v).trim();
    if (/^#[0-9a-fA-F]{3}$/.test(c) || /^#[0-9a-fA-F]{6}$/.test(c) ||
        /^#[0-9a-fA-F]{8}$/.test(c)) return c;
    if (NAMED_COLORS.has(c.toLowerCase())) return c.toLowerCase();
    return def || '#f07818';
  };
  const safeShotImage = v => (typeof v === 'string' && v.length <= 3000000 &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)) ? v : '';
  const dedupeIds = arr => { const seen = new Set();
    for (const x of arr) { if (seen.has(x.id)) x.id = uid(); seen.add(x.id); } return arr; };
  const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  /* Final-id assignment: sanitized ids that collide ('a b' vs 'a-b') get a
     deterministic '-2'/'-3' suffix for the later entry, so a raw->final map
     recorded at claim time points every reference at the right entry
     (previously dedupeIds renamed the loser to a uid AFTER refs were
     resolved against the pre-dedupe id, silently retargeting them). */
  const makeIdAllocator = () => { const used = new Set(); return { used,
    claim(raw) { const base = safeId(raw); let id = base;
      if (used.has(id)) { let n = 2;
        while (used.has(base + '-' + n)) n++;
        id = base + '-' + n; }
      used.add(id); return id; } }; };
  const clampNum = (v, lo, hi, d) => { const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  /* Project identity: minted once, then carried in the state itself
     (autosave, library entry, project JSON, sync payload) so the sync
     filename is the same on every machine. The old filename derived
     from the machine-local library entry id, so the same project synced
     to a different file per machine and same-title projects could adopt
     each other's file. Only a strict filename-safe shape is accepted
     from foreign state; anything else is replaced, never sanitized into
     a possibly-colliding id. */
  const PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
  const isValidProjectId = v =>
    typeof v === 'string' && PROJECT_ID_RE.test(v);
  function newProjectId() {
    try {
      const c = (typeof globalThis !== 'undefined') && globalThis.crypto;
      if (c && typeof c.randomUUID === 'function')
        return 'p-' + c.randomUUID();
    } catch (e) { /* fall through to the manual mint below */ }
    const rand = () => Math.random().toString(36).slice(2, 10);
    return 'p-' + Date.now().toString(36) + '-' + (++seq).toString(36) +
      '-' + rand() + rand();
  }

  // Validate/repair any imported or stored state. Never throws.
  function normalizeState(raw) {
    const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const out = { projectId: isValidProjectId(s.projectId)
        ? s.projectId : newProjectId(),
      title: txt(s.title), author: txt(s.author),
      blocks: [], sceneMeta: {}, shots: [], tags: [] };
    const blockIdMap = new Map();
    const blockIds = makeIdAllocator();
    if (Array.isArray(s.blocks)) for (const b of s.blocks.slice(0, 200000)) {
      if (!b || typeof b !== 'object') continue;
      const id = blockIds.claim(b.id);
      if ((typeof b.id === 'string' || typeof b.id === 'number') &&
          !blockIdMap.has(String(b.id))) blockIdMap.set(String(b.id), id);
      const rev = b.rev ? revisionColorName(txt(b.rev)) : null;
      out.blocks.push({ id,
        kind: KINDS.includes(b.kind) ? b.kind : 'action',
        text: blockText(b.text).slice(0, 2000000),
        ...(b.dual === 'left' || b.dual === 'right' ? { dual: b.dual } : {}),
        ...(validSub(KINDS.includes(b.kind) ? b.kind : 'action', b.sub)
          ? { sub: b.sub } : {}),
        ...(rev ? { rev } : {}),
        ...(b.autoContd ? { autoContd: true } : {}),
        ...(b.contdOptOut ? { contdOptOut: true } : {}),
        ...((b.kind === 'sceneHeading' && txt(b.sceneNumber).trim())
          ? { sceneNumber: txt(b.sceneNumber).trim().replace(/#/g, '').slice(0, 32) } : {}) });
    }
    if (!out.blocks.length) out.blocks = [block('action', '')];
    const refId = v => {
      if (v == null || v === '') return '';
      if (blockIdMap.has(String(v))) return blockIdMap.get(String(v));
      return safeIdRaw(v) || '';
    };
    const rawThreads = Array.isArray(s.threads)
      ? s.threads.filter(x => x && typeof x === 'object').slice(0, 1000) : [];
    const threadAlloc = makeIdAllocator();
    const threadIdMap = new Map();
    const threadFinalIds = rawThreads.map(x => {
      const id = threadAlloc.claim(x.id);
      if ((typeof x.id === 'string' || typeof x.id === 'number') &&
          !threadIdMap.has(String(x.id))) threadIdMap.set(String(x.id), id);
      return id; });
    const threadRef = v => (v != null && threadIdMap.has(String(v)))
      ? threadIdMap.get(String(v)) : (safeIdRaw(v) || '');
    if (s.sceneMeta && typeof s.sceneMeta === 'object')
      for (const [k, v] of Object.entries(s.sceneMeta).slice(0, 10000))
        if (v && typeof v === 'object') out.sceneMeta[refId(k) || safeId(k)] = {
          synopsis: txt(v.synopsis), color: safeColor(v.color),
          status: ['Draft','Revised','Locked'].includes(v.status) ? v.status
            : ({ 'Revizuit':'Revised', 'Blocat':'Locked' }[v.status] || 'Draft'),
          threads: Array.isArray(v.threads)
            ? [...new Set(v.threads.slice(0, 100).map(x => threadRef(x)).filter(Boolean))] : [],
          omitted: !!v.omitted };
    const CAT = {'Recuzită':'Props','Distribuție':'Cast','Figuranți':'Extras','Costume':'Wardrobe','Machiaj/Păr':'Makeup/Hair',
      'Sunet/Muzică':'Sound/Music','Vehicule':'Vehicles','Animale':'Animals','Locație':'Location'};
    const shotIdMap = new Map();
    const rawShots = Array.isArray(s.shots)
      ? s.shots.filter(sh => sh && typeof sh === 'object').slice(0, 5000) : [];
    const shotAlloc = makeIdAllocator();
    const shotFinalIds = rawShots.map(sh => {
      const id = shotAlloc.claim(sh.id);
      if ((typeof sh.id === 'string' || typeof sh.id === 'number') &&
          !shotIdMap.has(String(sh.id))) shotIdMap.set(String(sh.id), id);
      return id; });
    const shotRef = v => (v != null && shotIdMap.has(String(v)))
      ? shotIdMap.get(String(v)) : (safeIdRaw(v) || '');
    rawShots.forEach((sh, shi) =>
        out.shots.push(normalizeShotFields({ id: shotFinalIds[shi],
          sceneId: refId(sh.sceneId),
          desc: txt(sh.desc), size: txt(sh.size, 'MS') || 'MS',
          movement: txt(sh.movement, 'Static') || 'Static', lens: txt(sh.lens),
          notes: txt(sh.notes), image: safeShotImage(sh.image),
          status: sh.status, takes: sh.takes, circledTake: sh.circledTake,
          takeNotes: txt(sh.takeNotes), continuityNote: txt(sh.continuityNote),
          prevShotId: shotRef(sh.prevShotId), nextShotId: shotRef(sh.nextShotId),
          setup: txt(sh.setup), estSetupMin: sh.estSetupMin,
          estShootMin: sh.estShootMin })));
    { const shotIds = new Set(out.shots.map(x => x.id));
      for (const sh of out.shots) {
        if (!shotIds.has(sh.prevShotId) || sh.prevShotId === sh.id) sh.prevShotId = '';
        if (!shotIds.has(sh.nextShotId) || sh.nextShotId === sh.id) sh.nextShotId = '';
      } }
    const tagAlloc = makeIdAllocator();
    if (Array.isArray(s.tags)) for (const t of s.tags.slice(0, 10000))
      if (t && typeof t === 'object')
        out.tags.push({ id: tagAlloc.claim(t.id), sceneId: refId(t.sceneId),
          category: CAT[txt(t.category)] || txt(t.category, 'Props') || 'Props',
          label: txt(t.label) });
    const tp = (s.titlePage && typeof s.titlePage === 'object') ? s.titlePage : {};
    out.titlePage = { contact: txt(tp.contact), draftDate: txt(tp.draftDate),
      copyright: txt(tp.copyright),
      ...(tp.credit ? { credit: txt(tp.credit) } : {}),
      ...(tp.extra && typeof tp.extra === 'object' && !Array.isArray(tp.extra)
        ? { extra: Object.fromEntries(Object.entries(tp.extra).slice(0, 50)
            .map(([k, v]) => [String(k).slice(0, 60), txt(v)])) } : {}) };
    const rv = (s.revision && typeof s.revision === 'object') ? s.revision : {};
    out.revision = { enabled: !!rv.enabled, color: revisionColorName(rv.color) || 'White' };
    out.snapshots = [];
    const snapshotAlloc = makeIdAllocator();
    if (Array.isArray(s.snapshots)) for (const x of s.snapshots.slice(0, 20)) {
      if (!x || typeof x !== 'object' || !x.data || typeof x.data !== 'object' ||
          Array.isArray(x.data)) continue; // corrupt snapshot dropped
      let data;
      try {
        const inner = Object.assign({}, x.data); delete inner.snapshots;
        // A snapshot is the same project at an earlier time: it inherits
        // the outer identity, so restoring it can never fork the sync
        // file (a pre-projectId snapshot would otherwise mint its own).
        inner.projectId = out.projectId;
        data = normalizeState(inner); data.snapshots = [];
      } catch (e) { continue; }
      out.snapshots.push({ id: snapshotAlloc.claim(x.id), label: txt(x.label, 'Snapshot') || 'Snapshot',
        at: txt(x.at), data });
    }
    const st = (s.settings && typeof s.settings === 'object') ? s.settings : {};
    out.settings = { pageSize: st.pageSize === 'A4' ? 'A4' : 'Letter',
      autoContd: st.autoContd !== false, typewriter: !!st.typewriter,
      autoSceneCards: st.autoSceneCards !== false,
      watermarkOn: !!st.watermarkOn, watermarkText: txt(st.watermarkText, 'CONFIDENTIAL') || 'CONFIDENTIAL',
      headerText: txt(st.headerText),
      pageNumStyle: ['number-dot','number','none'].includes(st.pageNumStyle) ? st.pageNumStyle : 'number-dot',
      authorName: txt(st.authorName), trackChanges: !!st.trackChanges,
      includeCommentsPdf: !!st.includeCommentsPdf,
      coloredRevisionPages: !!st.coloredRevisionPages,
      templateId: txt(st.templateId || s.templateId, 'feature') || 'feature',
      language: st.language === 'ro' ? 'ro' : 'en',
      updateFeedUrl: txt(st.updateFeedUrl),
      checkUpdatesOnStart: !!st.checkUpdatesOnStart };
    const bib = (s.bible && typeof s.bible === 'object') ? s.bible : {};
    out.bible = { characters: {}, locations: {} };
    if (bib.characters && typeof bib.characters === 'object')
      for (const [k, v] of Object.entries(bib.characters).slice(0, 5000))
        if (k !== '__proto__' && v && typeof v === 'object') out.bible.characters[String(k)] =
          { age: txt(v.age), bio: txt(v.bio), objective: txt(v.objective),
            flaw: txt(v.flaw), actor: txt(v.actor), notes: txt(v.notes),
            gender: txt(v.gender), pronouns: txt(v.pronouns) };
    if (bib.locations && typeof bib.locations === 'object')
      for (const [k, v] of Object.entries(bib.locations).slice(0, 5000))
        if (k !== '__proto__' && v && typeof v === 'object') out.bible.locations[String(k)] =
          { description: txt(v.description), technical: txt(v.technical),
            notes: txt(v.notes) };
    const scratchAlloc = makeIdAllocator();
    out.scratchpad = Array.isArray(s.scratchpad)
      ? s.scratchpad.filter(x => x && typeof x === 'object').slice(0, 500)
          .map(x => ({ id: scratchAlloc.claim(x.id), kind: KINDS.includes(x.kind) ? x.kind : 'action',
            text: txt(x.text), at: txt(x.at) })) : [];
    out.dictionary = Array.isArray(s.dictionary)
      ? [...new Set(s.dictionary.slice(0, 50000)
          .map(w => txt(w).trim().toLowerCase()).filter(Boolean))].sort() : [];
    const strArr = (a, cap) => Array.isArray(a)
      ? [...new Set(a.slice(0, cap || 10000).map(x => txt(x)).filter(Boolean))] : [];
    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v)) ? v : d;
    out.threads = rawThreads.map((x, i) => ({ id: threadFinalIds[i],
      name: txt(x.name, 'Thread') || 'Thread', color: safeColor(x.color) }));
    const rawBeats = Array.isArray(s.beats)
      ? s.beats.filter(x => x && typeof x === 'object').slice(0, 2000) : [];
    const beatAlloc = makeIdAllocator();
    const beatIdMap = new Map();
    const beatFinalIds = rawBeats.map(x => {
      const id = beatAlloc.claim(x.id);
      if ((typeof x.id === 'string' || typeof x.id === 'number') &&
          !beatIdMap.has(String(x.id))) beatIdMap.set(String(x.id), id);
      return id; });
    const beatRef = v => (v != null && beatIdMap.has(String(v)))
      ? beatIdMap.get(String(v)) : (safeIdRaw(v) || '');
    out.beats = rawBeats.map((x, i) => ({ id: beatFinalIds[i], title: txt(x.title),
      synopsis: txt(x.synopsis), color: safeColor(x.color), act: txt(x.act),
      x: clampNum(x.x, -1e6, 1e6, 0), y: clampNum(x.y, -1e6, 1e6, 0),
      links: Array.isArray(x.links)
        ? [...new Set(x.links.slice(0, 100).map(l => beatRef(l)).filter(Boolean))] : [] }));
    out.schedule = { days: [] };
    const dayIdMap = new Map();
    if (s.schedule && typeof s.schedule === 'object' && Array.isArray(s.schedule.days)) {
      const placed = new Set();
      const dayAlloc = makeIdAllocator();
      for (const d of s.schedule.days.slice(0, 1000)) if (d && typeof d === 'object') {
        const sceneIds = [];
        for (const id of (Array.isArray(d.sceneIds) ? d.sceneIds.slice(0, 10000) : [])) {
          const sid = refId(id);
          if (sid && !placed.has(sid)) { placed.add(sid); sceneIds.push(sid); }
        }
        const day = { id: dayAlloc.claim(d.id), label: txt(d.label), date: txt(d.date), sceneIds };
        if ((typeof d.id === 'string' || typeof d.id === 'number') &&
            !dayIdMap.has(String(d.id))) dayIdMap.set(String(d.id), day.id);
        out.schedule.days.push(day);
      }
    }
    const commentAlloc = makeIdAllocator();
    out.comments = Array.isArray(s.comments)
      ? s.comments.filter(x => x && typeof x === 'object').slice(0, 5000)
          .map(x => ({ id: commentAlloc.claim(x.id), blockId: refId(x.blockId),
            author: txt(x.author), text: txt(x.text), at: txt(x.at),
            resolved: !!x.resolved,
            replies: Array.isArray(x.replies)
              ? x.replies.filter(r => r && typeof r === 'object').slice(0, 500)
                  .map(r => ({ author: txt(r.author), text: txt(r.text), at: txt(r.at) }))
              : [] })) : [];
    out.changes = [];
    if (Array.isArray(s.changes)) {
      const seenChange = new Set();
      const changeAlloc = makeIdAllocator();
      for (const x of s.changes.slice(0, 5000)) {
        if (!x || typeof x !== 'object' ||
            !['insert','delete','modify'].includes(x.type)) continue;
        const rawKey = (typeof x.id === 'string' || typeof x.id === 'number')
          ? String(x.id) : null;
        if (rawKey != null && seenChange.has(rawKey)) continue; // exact dupe: first wins
        if (rawKey != null) seenChange.add(rawKey);
        const id = changeAlloc.claim(x.id);
        const rev = x.rev ? revisionColorName(txt(x.rev)) : null;
        out.changes.push({ id, blockId: refId(x.blockId), type: x.type,
          kind: KINDS.includes(x.kind) ? x.kind : 'action',
          ...(KINDS.includes(x.oldKind) ? { oldKind: x.oldKind } : {}),
          oldText: txt(x.oldText), newText: txt(x.newText),
          author: txt(x.author), at: txt(x.at),
          afterBlockId: refId(x.afterBlockId),
          index: (typeof x.index === 'number' && Number.isFinite(x.index))
            ? Math.max(-1, Math.min(200000, Math.trunc(x.index))) : -1,
          ...(typeof x.seq === 'number' && Number.isFinite(x.seq)
            ? { seq: Math.max(0, Math.trunc(x.seq)) } : {}),
          ...(x.dual === 'left' || x.dual === 'right' ? { dual: x.dual } : {}),
          ...(x.oldDual === 'left' || x.oldDual === 'right' ? { oldDual: x.oldDual } : {}),
          ...(validSub(KINDS.includes(x.kind) ? x.kind : 'action', x.sub)
            ? { sub: x.sub } : {}),
          // oldSub:null is meaningful (old block had no sub; reject
          // must remove a newly-added one), absence means unknown.
          ...(hasOwn(x, 'oldSub')
            ? { oldSub: validSub(KINDS.includes(x.oldKind) ? x.oldKind
                : (KINDS.includes(x.kind) ? x.kind : 'action'), x.oldSub) }
            : {}),
          ...(rev ? { rev } : {}),
          ...(x.oldRev && revisionColorName(txt(x.oldRev)) ? { oldRev: revisionColorName(txt(x.oldRev)) } : {}) });
      }
    }
    out.bechdel = {};
    if (s.bechdel && typeof s.bechdel === 'object')
      for (const [k, v] of Object.entries(s.bechdel).slice(0, 10000))
        if (v && typeof v === 'object') {
          const tri = x => x === true ? true : (x === false ? false : null);
          out.bechdel[refId(k) || safeId(k)] =
            { twoWomen: tri(v.twoWomen), talk: tri(v.talk), notAboutMan: tri(v.notAboutMan) };
        }
    const lk = (s.lock && typeof s.lock === 'object') ? s.lock : {};
    const lp = (lk.pages && typeof lk.pages === 'object') ? lk.pages : {};
    const lockMap = src => {
      const o = {};
      if (src && typeof src === 'object')
        for (const [k, v] of Object.entries(src).slice(0, 20000)) {
          const n = Math.trunc(Number(v));
          if (Number.isFinite(n) && n >= 1) o[refId(k) || safeId(k)] = Math.min(10000, n);
        }
      return o;
    };
    const blockPage = lockMap(lp.blockPage);
    const ls = (lk.scenes && typeof lk.scenes === 'object') ? lk.scenes : {};
    const numbers = lockMap(ls.numbers);
    const actualScenes = out.blocks.filter(b => b.kind === 'sceneHeading').length;
    let actualPages = 1;
    // Only paginate when a page lock actually needs the real count
    // (lockTotal ignores it otherwise) — normalize runs on every load.
    if (Math.trunc(num(lp.total, 0)) > 0 || Object.keys(blockPage).length)
      try { actualPages = Math.max(1, totalPages(out.blocks, out.settings)); } catch (e) { /* keep 1 */ }
    const lockTotal = (rawTotal, actual, map) => {
      const given = Math.trunc(num(rawTotal, 0));
      const mapMax = Object.values(map).reduce((a, n) => Math.max(a, n), 0);
      if (given <= 0 && !mapMax) return 0;
      return Math.min(10000, Math.max(given, Math.min(actual, 10000), mapMax));
    };
    out.lock = {
      pages: { locked: !!lp.locked, at: txt(lp.at),
        total: lockTotal(lp.total, actualPages, blockPage), blockPage,
        anchors: Array.isArray(lp.anchors)
          ? lp.anchors.slice(0, 10000).map(x => refId(x)) : [] },
      scenes: { locked: !!ls.locked, at: txt(ls.at),
        total: lockTotal(ls.total, actualScenes, numbers), numbers } };
    out.dismissedTags = strArr(s.dismissedTags);
    out.templateId = txt(s.templateId || out.settings.templateId, 'feature') || 'feature';
    out.settings.templateId = out.templateId;
    const nonNeg = (v, d) => { const n = Number(v); return (Number.isFinite(n) && n >= 0) ? n : d; };
    const bg = (s.budget && typeof s.budget === 'object') ? s.budget : {};
    const budgetWarnings = [];
    let currency = txt(bg.currency, 'RON').trim().toUpperCase() || 'RON';
    if (!/^[A-Z]{3}$/.test(currency)) {
      budgetWarnings.push('Unknown currency "' + txt(bg.currency) + '"; using RON.');
      currency = 'RON';
    }
    const hasRates = bg.rates && typeof bg.rates === 'object';
    const bgRates = hasRates ? bg.rates : {};
    const rates = {};
    for (const [k, v] of Object.entries(bgRates).slice(0, 50)) {
      const code = String(k).trim().toUpperCase();
      const n = Number(v);
      if (/^[A-Z]{3}$/.test(code) && Number.isFinite(n) && n > 0)
        rates[code] = Math.min(1e9, n);
    }
    const RATE_DEFAULTS = { RON: 1, EUR: 5, USD: 4.6 };
    for (const code of ['RON', 'EUR', 'USD']) if (!(code in rates)) {
      rates[code] = RATE_DEFAULTS[code];
      if (hasRates || (code === currency && code !== 'RON'))
        budgetWarnings.push('Missing/invalid ' + code +
          ' exchange rate; using default ' + RATE_DEFAULTS[code] + '.');
    }
    if (!(currency in rates))
      budgetWarnings.push('Missing exchange rate for ' + currency +
        '; conversions involving ' + currency + ' are unavailable.');
    const signed = (v, d) => { const n = Number(v);
      return Number.isFinite(n) ? Math.max(-1e9, Math.min(1e9, n)) : d; };
    const budgetAlloc = makeIdAllocator();
    out.budget = { currency, rates,
      items: Array.isArray(bg.items)
        ? bg.items.filter(x => x && typeof x === 'object').slice(0, 5000)
            .map(x => { const cat = txt(x.category, 'other') || 'other';
              const known = BUDGET_CATEGORIES.find(c => c.id === cat);
              return { id: budgetAlloc.claim(x.id), account: txt(x.account), category: cat,
                name: txt(x.name), qty: signed(x.qty == null ? 1 : x.qty, 1),
                rate: signed(x.rate == null ? 0 : x.rate, 0),
                unit: txt(x.unit, 'flat') || 'flat', notes: txt(x.notes),
                aboveLine: typeof x.aboveLine === 'boolean' ? x.aboveLine
                  : !!(known && known.aboveLine) }; }) : [] };
    /* budgetWarnings are derived from currency/rates on every
       normalize; storing them in state made them ride the sync
       payload/hash, so a stale derived list could fork the hash
       against a peer that re-derived it. Derived data is not state:
       budgetTotals() recomputes warnings on demand. */
    void budgetWarnings;
    out.callSheets = {};
    if (s.callSheets && typeof s.callSheets === 'object')
      for (const [dayId, v] of Object.entries(s.callSheets).slice(0, 1000))
        if (v && typeof v === 'object') {
          const castCalls = {};
          if (v.castCalls && typeof v.castCalls === 'object')
            for (const [n, tm] of Object.entries(v.castCalls).slice(0, 1000))
              if (n !== '__proto__') castCalls[String(n)] = txt(tm);
          const key = dayIdMap.get(String(dayId)) || safeIdRaw(dayId) || safeId(dayId);
          out.callSheets[key] = {
            callTime: txt(v.callTime), location: txt(v.location),
            weather: txt(v.weather), notes: txt(v.notes),
            hospital: txt(v.hospital), emergency: txt(v.emergency),
            crew: Array.isArray(v.crew)
              ? v.crew.filter(c => c && typeof c === 'object').slice(0, 500)
                  .map(c => ({ role: txt(c.role), name: txt(c.name),
                    call: txt(c.call),
                    ...(Object.prototype.hasOwnProperty.call(c, 'call')
                      ? { callSet: true } : {}) })) : [],
            castCalls };
        }
    const sy = (s.sync && typeof s.sync === 'object') ? s.sync : {};
    out.sync = { folder: txt(sy.folder), lastHash: txt(sy.lastHash),
      lastSyncAt: txt(sy.lastSyncAt),
      intervalMin: Math.max(0, Math.min(1440, Math.trunc(nonNeg(sy.intervalMin, 5)))) };
    const co = (s.collab && typeof s.collab === 'object') ? s.collab : {};
    out.collab = { name: txt(co.name),
      color: /^#[0-9a-fA-F]{6}$/.test(txt(co.color)) ? txt(co.color) : '#f07818' };
    // Collab convergence state (seen ops / tombstones / shadow / pending),
    // preserved only when present so default state shape is unchanged.
    // A stamp at/above the lamport cap (1e12) can only be poisoned
    // stored state: kept, it wins every future conflict for its block
    // forever and no legitimate op can ever outrank it. Drop it (and
    // non-numeric stamp lamports) at normalize, not just in apply.
    const stampOk = v => Array.isArray(v) && v.length >= 1 &&
      (typeof v[0] === 'number' || typeof v[0] === 'string') &&
      Number.isFinite(Number(v[0])) && Number(v[0]) < 1e12;
    const cleanStampMap = src => {
      const o = {};
      if (src && typeof src === 'object')
        for (const [k, v] of Object.entries(src).slice(0, 10000))
          if (stampOk(v)) o[refId(k) || safeId(k)] =
            [Math.max(0, Math.trunc(Number(v[0]))), txt(v[1]), txt(v[2])];
      return o;
    };
    if (Array.isArray(co.seenOps) && co.seenOps.length)
      out.collab.seenOps = [...new Set(co.seenOps.slice(-10000).map(x => txt(x)).filter(Boolean))];
    const tombs = cleanStampMap(co.tombstones);
    if (Object.keys(tombs).length) out.collab.tombstones = tombs;
    const stamps = cleanStampMap(co.stamps);
    if (Object.keys(stamps).length) out.collab.stamps = stamps;
    const moveStamps = cleanStampMap(co.moveStamps);
    if (Object.keys(moveStamps).length) out.collab.moveStamps = moveStamps;
    if (co.origins && typeof co.origins === 'object') {
      const origins = {};
      for (const [k, v] of Object.entries(co.origins).slice(0, 10000))
        if (v && typeof v === 'object' && stampOk(v.stamp))
          origins[refId(k) || safeId(k)] = {
            // afterId null = append-anchored (no anchor given); ''
            // = head-anchored. The distinction must survive storage.
            afterId: v.afterId === null ? null : refId(v.afterId),
            stamp: [Math.max(0, Math.trunc(Number(v.stamp[0]))),
              txt(v.stamp[1]), txt(v.stamp[2])] };
      if (Object.keys(origins).length) out.collab.origins = origins;
    }
    if (co.shadow && typeof co.shadow === 'object') {
      const shadow = {};
      for (const [k, v] of Object.entries(co.shadow).slice(0, 10000))
        if (v && typeof v === 'object')
          shadow[refId(k) || safeId(k)] = { id: refId(k) || safeId(k),
            kind: KINDS.includes(v.kind) ? v.kind : 'action', text: blockText(v.text),
            ...(validSub(KINDS.includes(v.kind) ? v.kind : 'action', v.sub)
              ? { sub: v.sub } : {}),
            ...(v.dual === 'left' || v.dual === 'right' ? { dual: v.dual } : {}),
            ...(v.rev && revisionColorName(txt(v.rev))
              ? { rev: revisionColorName(txt(v.rev)) } : {}),
            ...(v.kind === 'sceneHeading' && txt(v.sceneNumber).trim()
              ? { sceneNumber: txt(v.sceneNumber).trim()
                  .replace(/#/g, '').slice(0, 32) } : {}),
            ...(v.autoContd ? { autoContd: true } : {}),
            ...(v.contdOptOut ? { contdOptOut: true } : {}) };
      if (Object.keys(shadow).length) out.collab.shadow = shadow;
    }
    if (Array.isArray(co.pending) && co.pending.length)
      out.collab.pending = co.pending.filter(x => x && typeof x === 'object' &&
          // Far-future pending ops are poison, not a backlog: kept at
          // 1e15 they would stamp their block beyond every legit op
          // when the insert lands. Same cap as stamps/apply. (A
          // missing/non-numeric lamport keeps the op at clock 0.)
          !(typeof x.lamport === 'number' && x.lamport >= 1e12))
        .slice(0, 1000).map(x => ({ // whitelist: no __proto__/extra keys ride along
          id: txt(x.id), clientId: txt(x.clientId),
          lamport: (typeof x.lamport === 'number' &&
            Number.isFinite(x.lamport))
            ? Math.max(0, Math.trunc(x.lamport)) : 0,
          type: ['insert','update','delete','move'].includes(x.type) ? x.type : 'update',
          blockId: refId(x.blockId) || txt(x.blockId),
          block: (x.block && typeof x.block === 'object') ? {
            id: refId(x.block.id) || txt(x.block.id),
            kind: KINDS.includes(x.block.kind) ? x.block.kind : 'action',
            text: blockText(x.block.text),
            ...(x.block.dual === 'left' || x.block.dual === 'right'
              ? { dual: x.block.dual }
              : (x.block.dual === null ? { dual: null } : {})),
            ...(hasOwn(x.block, 'sub')
              ? { sub: validSub(KINDS.includes(x.block.kind)
                  ? x.block.kind : 'action', x.block.sub) } : {}),
            // Explicit deletions survive the whitelist: rev:null and
            // autoContd/contdOptOut:false mean "field removed" in an
            // update patch (absence means unchanged), so dropping them
            // here resurrected the field when the pending op applied.
            ...(hasOwn(x.block, 'rev')
              ? { rev: revisionColorName(txt(x.block.rev)) || null } : {}),
            ...(hasOwn(x.block, 'sceneNumber')
              ? { sceneNumber: txt(x.block.sceneNumber).trim()
                  .replace(/#/g, '').slice(0, 32) || null } : {}),
            ...(hasOwn(x.block, 'autoContd')
              ? { autoContd: !!x.block.autoContd } : {}),
            ...(hasOwn(x.block, 'contdOptOut')
              ? { contdOptOut: !!x.block.contdOptOut } : {}) } : null,
          text: x.text != null ? txt(x.text) : null,
          kind: KINDS.includes(x.kind) ? x.kind : null,
          ...(hasOwn(x, 'sub')
            ? { sub: (typeof x.sub === 'string' && ELEMENT_SUBS[x.sub])
                ? x.sub : null } : {}),
          afterId: x.afterId != null ? txt(x.afterId) : null,
          index: (typeof x.index === 'number' && Number.isFinite(x.index))
            ? Math.trunc(x.index) : null }));
    out.boards = normalizeBoards(s.boards, { sceneRef: refId, shotRef });
    out.writer = normalizeWriter(s.writer);
    out.exampleProject = s.exampleProject === true;
    const dr = (s.director && typeof s.director === 'object') ? s.director : {};
    const dpk = (dr.package && typeof dr.package === 'object') ? dr.package : {};
    const dth = (dr.doctorThresholds && typeof dr.doctorThresholds === 'object')
      ? dr.doctorThresholds : {};
    const thNum = (v, lo, hi) => { const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.max(lo, Math.min(hi, n)) : undefined; };
    const voices = {};
    if (dr.voices && typeof dr.voices === 'object')
      for (const [k, v] of Object.entries(dr.voices).slice(0, 500))
        if (k !== '__proto__' && v && typeof v === 'object') voices[String(k).slice(0, 120)] = {
          ...(txt(v.voiceName) ? { voiceName: txt(v.voiceName) } : {}),
          pitch: clampNum(v.pitch, 0.5, 2, 1), rate: clampNum(v.rate, 0.5, 2, 1),
          ...(v.volume != null ? { volume: clampNum(v.volume, 0, 1, 1) } : {}) };
    out.director = {
      dismissedCoverage: strArr(dr.dismissedCoverage, 5000),
      continuityAnnotations: Array.isArray(dr.continuityAnnotations)
        ? (() => { const annAlloc = makeIdAllocator();
            return dr.continuityAnnotations.filter(x => x && typeof x === 'object')
            .slice(0, 5000).map(x => ({ id: annAlloc.claim(x.id), sceneId: refId(x.sceneId),
              subjectKind: ['prop','wardrobe','character','makeup'].includes(x.subjectKind)
                ? x.subjectKind : 'prop',
              subject: txt(x.subject), state: txt(x.state), note: txt(x.note) })); })() : [],
      voices,
      package: { profile: ['festival','cnc','sales'].includes(dpk.profile)
          ? dpk.profile : 'festival',
        logline: txt(dpk.logline), synopsis: txt(dpk.synopsis),
        treatment: txt(dpk.treatment), directorStatement: txt(dpk.directorStatement),
        director: txt(dpk.director), contactEmail: txt(dpk.contactEmail),
        language: txt(dpk.language), country: txt(dpk.country),
        runtimeMin: nonNeg(dpk.runtimeMin, 0), stillsCount: Math.trunc(nonNeg(dpk.stillsCount, 0)),
        posterReady: !!dpk.posterReady,
        subtitles: Array.isArray(dpk.subtitles)
          ? dpk.subtitles.slice(0, 50).map(x => txt(x).trim()).filter(Boolean) : [] },
      doctorThresholds: Object.fromEntries(Object.entries({
        expositionRatio: thNum(dth.expositionRatio, 0.5, 20),
        longLineWords: thNum(dth.longLineWords, 5, 500),
        locationRun: thNum(dth.locationRun, 2, 100),
        absenceScenes: thNum(dth.absenceScenes, 1, 500),
      }).filter(([, v]) => v !== undefined)),
    };
    return out;
  }

  /* Structural section (act/sequence/outline, not summary/synopsis):
     it introduces the FOLLOWING scene, so it (and anything between it
     and the next heading) is that scene's prefix. Previously it was
     appended to the previous scene, so scene reorder (which moves
     s.blocks groups) dragged 'ACT TWO' along with the previous scene
     or stranded it behind. Trailing prefix with no following scene
     stays on the last scene so reorder never drops blocks. */
  const isStructuralSection = b => !!b && b.kind === 'section' &&
    b.sub !== 'summary' && b.sub !== 'synopsis';
  /* Speaking = cue followed by non-empty dialogue/lyric (a
     parenthetical may intervene). A cue alone is not a speaker —
     coverage singles, Bechdel, table read and presence all use
     this one definition. */
  function speakersInBlocks(blocks) {
    const out = []; const seen = new Set(); let pending = '';
    for (const b of blocks || []) {
      if (b.kind === 'character') pending = baseSpeaker(b.text);
      else if ((b.kind === 'dialogue' || b.sub === 'lyric') && pending) {
        if (extractNotes(b.text).clean.trim() && !seen.has(pending)) {
          seen.add(pending); out.push(pending);
        }
      } else if (b.kind !== 'parenthetical') pending = '';
    }
    return out;
  }
  function scenesOf(blocks, opts) {
    const scenes = []; let cur = null; let prefix = [];
    (blocks || []).forEach((b, i) => {
      if (b.kind === 'sceneHeading') {
        cur = { id: b.id, index: scenes.length + 1, heading: b.text,
          start: prefix.length ? prefix[0].at : i, end: i,
          prefix: prefix.map(x => x.b), blocks: [...prefix.map(x => x.b), b] };
        prefix = []; scenes.push(cur);
      } else if (isStructuralSection(b)) {
        prefix.push({ b, at: i }); cur = null;
      } else if (prefix.length) prefix.push({ b, at: i });
      else if (cur) { cur.blocks.push(b); cur.end = i; }
    });
    if (prefix.length && scenes.length) {
      const last = scenes[scenes.length - 1];
      last.blocks.push(...prefix.map(x => x.b));
      last.end = prefix[prefix.length - 1].at;
    }
    scenes.forEach(s => { s.eighths = sceneEighths(s.blocks, opts);
      s.characters = speakersInBlocks(s.blocks); });
    return scenes;
  }
  const WIDTH = {}; const FIRST_WIDTH = {}; const SPACE_BEFORE = {};
  for (const [kind, g] of Object.entries(GEOMETRY.elements)) {
    WIDTH[kind] = g.widthCh; FIRST_WIDTH[kind] = g.firstWidthCh || g.widthCh;
    SPACE_BEFORE[kind] = g.spaceBeforeLines;
  }
  // opts may be {pageSize}, a bare 'A4'/'Letter', or a state/settings object.
  const pageSizeOf = opts => {
    const v = typeof opts === 'string' ? opts
      : (opts && (opts.pageSize ||
          (opts.settings && opts.settings.pageSize))) || 'Letter';
    return v === 'A4' ? 'A4' : 'Letter';
  };
  const printableText = text => extractNotes(text).clean;
  function lineCount(b) {
    // Word-wrapped lines (same wrapLines paginate uses; parenthetical
    // first line is 26ch, dual columns use their narrower measure) +
    // FD space-before. Private [[notes]] never print, so they never
    // count; a note-only/empty block takes no printed lines at all.
    if (b && (b.sub === 'pageBreak' || b.sub === 'boneyard')) return 0;
    const text = printableText(b && b.text);
    if (!text.trim()) return 0;
    const dualW = b.dual ? GEOMETRY.dual[b.kind + 'WidthCh'] : null;
    const lines = wrapLines(text, dualW || WIDTH[b.kind] || 60,
      dualW ? null : FIRST_WIDTH[b.kind]).length;
    return lines + (SPACE_BEFORE[b.kind] != null ? SPACE_BEFORE[b.kind] : 1);
  }
  function sceneEighths(blocks, opts) {
    const list = blocks || [];
    let lines = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.dual === 'left' || b.dual === 'right') {
        // Dual columns print side by side: height is the taller column
        // (+1 space-before for the group), not the sum of both.
        const left = [], right = [];
        while (i < list.length && list[i].dual === 'left') left.push(list[i++]);
        while (i < list.length && list[i].dual === 'right') right.push(list[i++]);
        i--;
        const colLines = arr => arr.reduce((a, x) => a +
          (printableText(x.text).trim()
            ? wrapLines(printableText(x.text),
                GEOMETRY.dual[x.kind + 'WidthCh'] || 60).length : 0), 0);
        const h = Math.max(colLines(left), colLines(right));
        if (h) lines += h + 1;
        continue;
      }
      lines += lineCount(b);
    }
    const capacity = GEOMETRY.page[pageSizeOf(opts)].linesPerPage;
    return Math.max(1, Math.round(lines / capacity * 8));
  }
  function formatEighths(e) { const whole = Math.floor(e/8), rem = e%8; if (!rem) return whole + ' pg'; return (whole ? whole + ' ' : '') + rem + '/8'; }
  function totalPages(blocks, opts) {
    // The real pagination engine (orphan control, dialogue splits,
    // A4 capacity), with private notes stripped before paginating.
    return paginate(blocks || [],
      { pageSize: pageSizeOf(opts), stripNotes: true }).pageCount;
  }
  function wordCount(blocks) { return blocks.reduce((a,b)=>a+(b.text.trim()?b.text.trim().split(/\s+/).length:0),0); }
  // 1A..1Z, 1AA, 1AB ... (production shot numbering)
  function shotLabel(sceneIndex, i) { let s=''; i = Math.max(0, i|0);
    do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i/26) - 1; } while (i >= 0);
    return sceneIndex + s; }
  function sanitizeFilename(name, fallback) {
    const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i;
    // Cap by UTF-8 bytes (not chars) so emoji/CJK names stay well under
    // the 255-byte filesystem limit once an extension is appended.
    const capBytes = (str, max) => {
      let out = '', bytes = 0;
      for (const ch of str) {
        const cp = ch.codePointAt(0);
        const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
        if (bytes + n > max) break;
        out += ch; bytes += n;
      }
      return out;
    };
    const cleanOne = v => capBytes(String(v == null ? '' : v)
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ')
      .replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').slice(0, 120)
      .replace(/[.\s]+$/, ''), 200).replace(/[.\s]+$/, '');
    let clean = cleanOne(name) || cleanOne(fallback) || 'screenplay';
    if (RESERVED.test(clean)) clean = '_' + clean;
    return clean;
  }


  // Linear [[note]] scanner (nested notes by depth; unclosed note runs to
  // end of text). Replaces the quadratic /\[\[[\s\S]*?\]\]/ regex (2, 23).
  function extractNotes(text) {
    const src = String(text == null ? '' : text);
    let clean = ''; const notes = []; let i = 0;
    while (i < src.length) {
      const open = src.indexOf('[[', i);
      if (open < 0) { clean += src.slice(i); break; }
      clean += src.slice(i, open);
      let depth = 1, j = open + 2;
      while (j < src.length && depth > 0) {
        if (src.startsWith('[[', j)) { depth++; j += 2; }
        else if (src.startsWith(']]', j)) { depth--; j += 2; }
        else j++;
      }
      const noteEnd = depth === 0 ? j - 2 : src.length;
      notes.push(src.slice(open + 2, noteEnd));
      i = depth === 0 ? j : src.length;
    }
    return { clean, notes };
  }
  // Fountain emphasis: **bold** *italic* _underline_ ***both***, \* \_ escapes.
  function parseEmphasis(text) {
    const src = String(text == null ? '' : text);
    const runs = [];
    const push = (t, style) => {
      if (!t) return;
      const last = runs[runs.length - 1];
      if (last && !!last.bold === !!style.bold && !!last.italic === !!style.italic &&
          !!last.underline === !!style.underline) last.text += t;
      else runs.push(Object.assign({ text: t }, style));
    };
    const walk = (str, style) => {
      let i = 0, buf = '';
      const flush = () => { push(buf, style); buf = ''; };
      while (i < str.length) {
        const ch = str[i];
        if (ch === '\\' && (str[i + 1] === '*' || str[i + 1] === '_')) {
          buf += str[i + 1]; i += 2; continue;
        }
        let delim = null, add = null;
        if (str.startsWith('***', i)) { delim = '***'; add = { bold: true, italic: true }; }
        else if (str.startsWith('**', i)) { delim = '**'; add = { bold: true }; }
        else if (ch === '*') { delim = '*'; add = { italic: true }; }
        else if (ch === '_' && (i === 0 || !/[\p{L}\p{N}]/u.test(str[i - 1]))) {
          delim = '_'; add = { underline: true };
        }
        if (delim) {
          const close = str.indexOf(delim, i + delim.length);
          if (close > i + delim.length) {
            const inner = str.slice(i + delim.length, close);
            const after = str[close + delim.length] || '';
            const okInner = !/^\s/.test(inner) && !/\s$/.test(inner) &&
              (delim !== '_' || !/[\p{L}\p{N}]/u.test(after));
            if (okInner) {
              flush();
              walk(inner, Object.assign({}, style, add));
              i = close + delim.length; continue;
            }
          }
        }
        buf += ch; i++;
      }
      flush();
    };
    walk(src, {});
    return runs.length ? runs : [{ text: '' }];
  }

  function toFountain(state) {
    const out = [];
    const tp = (state && state.titlePage) || {};
    // Title values: non-empty lines become indented continuations; blank
    // lines are dropped so a value cannot break out of the title page and
    // inject script blocks. Extra keys are sanitized to one header line.
    const titleLine = (k, v) => {
      const lines = String(v == null ? '' : v).split(/\r\n?|\n/)
        .map(x => x.trim()).filter(Boolean);
      if (lines.length) out.push(k + ': ' + lines.join('\n   '));
    };
    const extraKey = k => {
      const clean = String(k).replace(/[^A-Za-z ]+/g, ' ')
        .replace(/\s+/g, ' ').trim().slice(0, 31).trim();
      return /^[A-Za-z]/.test(clean) ? clean : '';
    };
    titleLine('Title', state.title);
    titleLine('Credit', tp.credit);
    titleLine('Author', state.author);
    titleLine('Draft date', tp.draftDate);
    titleLine('Contact', tp.contact);
    titleLine('Copyright', tp.copyright);
    if (tp.extra && typeof tp.extra === 'object')
      for (const [k, v] of Object.entries(tp.extra)) {
        const key = extraKey(k);
        // Reserved keys would duplicate (and on re-parse override)
        // the real Title/Credit/Author/Draft date/Contact/Copyright
        // lines above; extra may only carry non-reserved keys.
        if (key && !/^(title|credit|author|draft ?date|contact|copyright)$/i
            .test(key)) titleLine(key, v);
      }
    if (out.length) out.push('');
    const blocks = state.blocks || [];
    const isCaps = t => t === t.toUpperCase() && /[A-ZĂÂÎȘȚÀ-Þ]/.test(t);
    // With no title header emitted, a first body line shaped like a
    // known title key ('Title: …') would be eaten as the title page.
    const headerEmitted = out.length > 0;
    const TITLE_LIKE = /^(title|credit|author|draft date|draftdate|contact|copyright|source|notes|revision):/i;
    // Speech-internal lines stay tight (no blank separator): a blank
    // line ends the speech on re-parse, so a mid-speech parenthetical
    // (dialogue -> parenthetical -> dialogue) or a lyric under its cue
    // was lost/misparsed when separated.
    const tightNext = (b, next) => !!next && (
      (b.kind === 'character' &&
        (next.kind === 'dialogue' || next.kind === 'parenthetical')) ||
      (b.kind === 'parenthetical' &&
        (next.kind === 'dialogue' || next.kind === 'parenthetical')) ||
      (b.kind === 'dialogue' &&
        (next.kind === 'parenthetical' ||
          (next.kind === 'dialogue' && next.sub === 'lyric'))));
    /* Literal trailing [[scenarist:x]] in user text must not be eaten
       as our sub marker on re-parse: backslash-escape it (parser
       restores it) on the element kinds parsed through the marker
       strip (action/centered/section). */
    const escapeMarker = t => t.replace(/\[\[(scenarist:\w+)\]\](\s*)$/,
      '\\[[$1]]$2');
    blocks.forEach((b, i) => {
      // One block = one Fountain paragraph: embedded newlines are joined
      // so a later line can never re-parse as a slugline/cue/section.
      const t = String(b.text || '').split(/\r\n?|\n/)
        .map(x => x.trim()).filter(Boolean).join(' ');
      const next = blocks[i + 1];
      if (!t) {
        // Empty blocks are real blocks (core parity): dropping an empty
        // dialogue let the following action/cue be swallowed as the
        // speech, and empty action/section/heading vanished. Emit the
        // marker form the parser reads back as the same empty kind.
        if (b.sub === 'pageBreak') out.push('===');
        else if (b.sub === 'boneyard') out.push('/* */');
        else if (b.sub === 'summary') out.push('= [[scenarist:summary]]');
        else if (b.sub === 'synopsis') out.push('=');
        else if (b.kind === 'section')
          out.push({ sequence:'##', outline1:'###', outline2:'####', outline3:'#####' }[b.sub] || '#');
        else if (b.kind === 'sceneHeading') out.push('.');
        else if (b.kind === 'character')
          out.push('@' + (b.dual === 'right' ? ' ^'
            : b.dual === 'left' ? ' <' : ''));
        else if (b.kind === 'parenthetical') {
          const prev = blocks[i - 1];
          const inSpeech = prev && (prev.kind === 'character' ||
            prev.kind === 'parenthetical' || prev.kind === 'dialogue');
          out.push(inSpeech ? '()' : '\\()');
        } else if (b.kind === 'dialogue') {
          const prev = blocks[i - 1];
          const inSpeech = prev && (prev.kind === 'character' ||
            prev.kind === 'parenthetical');
          // Two-space line = explicit blank dialogue line (core
          // encoding); orphan empty dialogue uses our \> extension.
          // An empty lyric keeps its '~' marker (and sub) instead.
          out.push(b.sub === 'lyric' ? '~' : inSpeech ? '  ' : '\\>');
        } else if (b.kind === 'transition') out.push('>');
        else if (b.kind === 'centered')
          out.push('> <' + (b.sub ? ' [[scenarist:' + b.sub + ']]' : ''));
        else if (b.kind === 'shot') out.push('!!');
        else out.push('!' + (b.sub ? ' [[scenarist:' + b.sub + ']]' : '')); // empty action
        if (!tightNext(b, next)) out.push('');
        return;
      }
      if (b.sub === 'pageBreak') {
        out.push('===');
      } else if (b.sub === 'boneyard') {
        out.push('/* ' + t.replace(/\*\//g, '* /') + ' */');
      } else if (b.sub === 'summary' || b.sub === 'synopsis') {
        // Fountain '=' is a synopsis; FD Summary keeps its identity
        // via the scenarist marker so the two never collapse.
        out.push('= ' + escapeMarker(t) +
          (b.sub === 'summary' ? ' [[scenarist:summary]]' : ''));
      } else if (b.kind === 'section') {
        const depth = { sequence:'##', outline1:'###', outline2:'####', outline3:'#####' }[b.sub];
        // Sub sections: marker comes from the sub, text is marker-free
        // (legacy text still carrying '## ' is stripped, not doubled).
        // Plain sections keep their literal text after '# ' so a
        // plain '## Act' text round-trips as plain, not as a sequence.
        out.push(depth ? depth + ' ' + escapeMarker(t.replace(/^#+\s*/, ''))
          : '# ' + escapeMarker(t));
      } else if (b.kind === 'centered') {
        out.push('> ' + escapeMarker(t) + ' <'
          + (b.sub ? ' [[scenarist:' + b.sub + ']]' : ''));
      } else if (b.kind === 'transition') {
        out.push('> ' + t.replace(/<$/, '\\<'));
      } else if (b.kind === 'sceneHeading') {
        const num = txt(b.sceneNumber).trim().replace(/#/g, '');
        out.push((isSlugline(extractNotes(t).clean.trim()) ? t
          : '.' + (t.startsWith('.') ? ' ' : '') + t) +
          (num ? ' #' + num + '#' : ''));
      } else if (b.kind === 'character') {
        let dual = b.dual === 'right' ? ' ^' : '';
        if (b.dual === 'left') {
          let hasRight = false;
          for (let j = i + 1; j < blocks.length && blocks[j].dual; j++)
            if (blocks[j].dual === 'right') { hasRight = true; break; }
          if (!hasRight) dual = ' <'; // orphan left marker (our extension)
        }
        const plain = extractNotes(t).clean.trim();
        const nextIsSpeech = next && (next.kind === 'dialogue' ||
          next.kind === 'parenthetical');
        const needsForce = !isCaps(plain) || plain.length > 40 || !nextIsSpeech ||
          dual === ' <' ||
          // A transition-shaped cue ('CUT TO:', 'FADE IN:') re-parses
          // as a transition unless @-forced.
          (/^(FADE IN:|FADE OUT\.?|.*\bTO:)$/.test(plain) && isCaps(plain)) ||
          // A slugline-shaped dialogue line defeats unforced cue
          // detection (caps line + slugline reads as action + heading),
          // so force the cue; dialogue context then keeps the line.
          (next && next.kind === 'dialogue' &&
            isSlugline(extractNotes(String(next.text || '')).clean.trim())) ||
          // Marker prefixes re-parse as another element (or, for '@',
          // are eaten as the forcing marker): '@JOHN' needs '@@JOHN',
          // '!JOHN'/'.JOHN'/'>JOHN'/'# JOHN'/'/*JOHN' likewise.
          /^[#=~.!@>(\\]/.test(plain) || plain.startsWith('[[') ||
          plain.startsWith('/*') ||
          (!headerEmitted && i === 0 && TITLE_LIKE.test(plain)) ||
          /[.!?]$/.test(plain.replace(/\s*\([^)]*\)\s*$/, '')) || /\^$/.test(t) ||
          /<$/.test(t);
        const cueText = t.replace(/\^$/, '\\^').replace(/<$/, '\\<');
        out.push(needsForce ? '@' + cueText + dual : t + dual);
      } else if (b.kind === 'shot') {
        out.push(SHOT_RE.test(t) && isCaps(t) ? t : '!! ' + t);
      } else if (b.kind === 'parenthetical') {
        const prev = blocks[i - 1];
        const inSpeech = prev && (prev.kind === 'character' ||
          prev.kind === 'parenthetical' || prev.kind === 'dialogue');
        const wrapped = t.startsWith('(') ? t : '(' + t + (t.endsWith(')') ? '' : ')');
        out.push(inSpeech ? wrapped : '\\' + wrapped);
      } else if (b.kind === 'dialogue') {
        const prev = blocks[i - 1];
        const inSpeech = prev && (prev.kind === 'character' ||
          prev.kind === 'parenthetical');
        if (b.sub === 'lyric') out.push('~ ' + t);
        else if (!inSpeech) out.push('\\> ' + t); // orphan dialogue extension
        // Parenthetical-looking dialogue is escaped so it re-parses as
        // dialogue; a literal '\(beat)' is double-escaped so the
        // parser's single unescape restores the backslash. A literal
        // '~ …' line is escaped too: tight under a cue, '~' is the
        // lyric marker, not dialogue text.
        else out.push(/^\(.*\)$/.test(t) || t.startsWith('\\(') ||
            /^~(\s|$)/.test(t) || t.startsWith('\\~')
          ? '\\' + t : t);
      } else { // action: force with ! when it would re-parse as another kind
        const plain = extractNotes(t).clean.trim();
        // Backslash first: '\(beat)' alone re-parses as an orphan
        // parenthetical and '\> …' as orphan dialogue; !-force both.
        const wouldMisparse = /^[#>=.@!~(\\]/.test(t) || t.startsWith('/*') ||
          t.startsWith('[[') ||
          (!headerEmitted && i === 0 && TITLE_LIKE.test(t)) ||
          isSlugline(plain) || (SHOT_RE.test(t) && isCaps(t)) ||
          (/^(FADE IN:|FADE OUT\.?|.*\bTO:)$/.test(t) && isCaps(t)) ||
          (isCaps(plain) && plain.length <= 40 && next && String(next.text || '').trim() &&
            !isSlugline(extractNotes(String(next.text)).clean.trim()));
        const at = escapeMarker(t);
        out.push((wouldMisparse ? (at.startsWith('! ') || at.startsWith('!! ')
          ? '! ' + at : '!' + at) : at)
          + (b.sub ? ' [[scenarist:' + b.sub + ']]' : ''));
      }
      if (!tightNext(b, next)) out.push('');
    });
    // Strip blank separator lines only: trim() would also eat a
    // trailing two-space empty-dialogue marker at EOF.
    const body = out.join('\n').replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+/, '').replace(/\n+$/, '\n');
    return body.endsWith('\n') ? body : body + '\n';
  }
  const SHOT_RE = /^(CLOSE UP|EXTREME CLOSE UP|WIDE SHOT|MEDIUM SHOT|POV|ANGLE ON|TRACKING SHOT|INSERT|OTS|ECU)\b/i;
  function parseFountain(text) {
    const state = { title:'', author:'', blocks:[], sceneMeta:{}, shots:[], tags:[] };
    const src = String(text || '').replace(/\r\n?/g, '\n');
    const lines = src.split('\n'); let i = 0;
    // Title page: only when the first line is a known key; unknown keys and
    // indented continuation lines then belong to the header, not the script.
    const KNOWN_KEYS = ['title','credit','author','draft date','draftdate','contact',
      'copyright','source','notes','revision'];
    const keyOf = line => {
      const m = String(line).match(/^([A-Za-z][A-Za-z ]{0,30}):\s?(.*)$/);
      return m ? { key: m[1].trim().toLowerCase(), value: m[2] } : null;
    };
    if (lines.length && keyOf(lines[0]) && KNOWN_KEYS.includes(keyOf(lines[0]).key)) {
      const tp = {}; const extra = {}; let lastKey = null;
      while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i++; break; }
        if (/^(?:\t| {2,}| \t)\s*\S/.test(line) && lastKey) { // continuation (spaces or tab)
          const add = '\n' + line.trim();
          if (lastKey === 'title') state.title += add;
          else if (lastKey === 'author') state.author += add;
          else if (tp[lastKey] != null) tp[lastKey] += add;
          else extra[lastKey] = (extra[lastKey] || '') + add;
          i++; continue;
        }
        const kv = keyOf(line);
        if (!kv) break;
        lastKey = kv.key; i++;
        const v = kv.value.trim();
        if (kv.key === 'title') state.title = v;
        else if (kv.key === 'author') state.author = v;
        else if (kv.key === 'credit') tp.credit = v;
        else if (kv.key === 'draft date' || kv.key === 'draftdate') tp.draftDate = v;
        else if (kv.key === 'contact') tp.contact = v;
        else if (kv.key === 'copyright') tp.copyright = v;
        else extra[kv.key.replace(/\b\w/g, c => c.toUpperCase())] = v;
      }
      if (!state.author && tp.credit && !/^written by$/i.test(tp.credit))
        state.author = tp.credit;
      state.titlePage = { contact: tp.contact || '', draftDate: tp.draftDate || '',
        copyright: tp.copyright || '',
        ...(tp.credit ? { credit: tp.credit } : {}),
        ...(Object.keys(extra).length ? { extra } : {}) };
    }
    const markDualRight = ch => {
      ch.dual = 'right';
      for (let j = state.blocks.length - 1; j >= 0; j--) {
        const pb = state.blocks[j];
        if (pb.kind === 'character') { pb.dual = 'left'; break; }
        if (pb.kind === 'dialogue' || pb.kind === 'parenthetical') pb.dual = 'left';
        else break;
      }
    };
    let expectDialogue = false, inBoneyard = false, boneyardText = '';
    while (i < lines.length) {
      const raw = lines[i]; i++;
      const tFull = raw.trim();
      if (inBoneyard) {
        const closeAt = tFull.indexOf('*/');
        if (closeAt < 0) { boneyardText += (boneyardText ? ' ' : '') + tFull; continue; }
        boneyardText += (boneyardText ? ' ' : '') + tFull.slice(0, closeAt).trim();
        inBoneyard = false;
        state.blocks.push(block('action', boneyardText.trim(), 'boneyard'));
        boneyardText = '';
        const rest = tFull.slice(closeAt + 2).trim();
        if (rest) lines.splice(i, 0, rest); // trailing content is script
        continue;
      }
      // Inside a speech, '/* …' is dialogue text, not a boneyard
      // (dialogue context wins, core parity); only a standalone
      // boneyard outside dialogue is a boneyard block (preserved,
      // non-printing — never silently dropped).
      if (tFull.startsWith('/*') && !expectDialogue) {
        const closeAt = tFull.indexOf('*/', 2);
        if (closeAt < 0) { inBoneyard = true;
          boneyardText = tFull.slice(2).trim(); continue; }
        state.blocks.push(block('action',
          tFull.slice(2, closeAt).trim(), 'boneyard'));
        const rest = tFull.slice(closeAt + 2).trim();
        if (rest) lines.splice(i, 0, rest);
        expectDialogue = false;
        continue;
      }
      const subMarkRaw = tFull.match(/\[\[scenarist:(\w+)\]\]\s*$/);
      const subMark = subMarkRaw &&
        tFull[subMarkRaw.index - 1] !== '\\' ? subMarkRaw : null;
      const pendingSub = subMark && ELEMENT_SUBS[subMark[1]] ? subMark[1] : null;
      const tFullClean = (pendingSub
        ? tFull.replace(/\s*\[\[scenarist:\w+\]\]\s*$/, '') : tFull)
        .replace(/\\(\[\[scenarist:\w+\]\])(\s*)$/, '$1$2');
      const t = extractNotes(tFullClean).clean.replace(/[ \t]{2,}/g, ' ').trim();
      const pushSub = blk => { if (pendingSub && validSub(blk.kind, pendingSub))
        blk.sub = pendingSub; state.blocks.push(blk); return blk; };
      if (!tFull) {
        // A two-space line inside a speech is an explicit empty
        // dialogue line, not a paragraph break: without it the next
        // block was swallowed as this cue's dialogue.
        if (expectDialogue && /^ {2,}$/.test(raw)) {
          const db = block('dialogue', '');
          const lc = [...state.blocks].reverse()
            .find(x => x.kind === 'character');
          if (lc && lc.dual) db.dual = lc.dual;
          state.blocks.push(db);
          // Speech may continue tight after the empty line (a
          // mid-speech parenthetical / lyric); a following blank
          // line still ends it below.
          expectDialogue = true;
          continue;
        }
        expectDialogue = false; continue;
      }
      // Dialogue context wins over every element marker: a speech line
      // starting '@', '!', '>', '#', '.', '=', '/*', '[[', '!!', '\>' or
      // shaped like a slugline is dialogue, not a cue/action/transition/
      // section/heading/synopsis/boneyard/note/shot (core parity: core
      // gathers the whole speech block). Only a parenthetical-shaped
      // line still splits out as a parenthetical. Non-speech blocks are
      // blank-separated in Fountain, so no marker block can legitimately
      // sit tight under a cue/parenthetical/dialogue.
      if (expectDialogue && /^\(.*\)$/.test(t)) {
        const pb = block('parenthetical', tFull);
        const lc = [...state.blocks].reverse().find(x => x.kind === 'character');
        if (lc && lc.dual) pb.dual = lc.dual;
        state.blocks.push(pb); continue;
      }
      // A lyric line tight under its cue (or mid-speech) is a lyric,
      // not plain dialogue text starting with '~'.
      if (expectDialogue && (/^~\s/.test(tFullClean) || tFullClean === '~')) {
        const lb = block('dialogue',
          tFullClean.replace(/^~\s*/, ''), 'lyric');
        const lc = [...state.blocks].reverse().find(x => x.kind === 'character');
        if (lc && lc.dual) lb.dual = lc.dual;
        state.blocks.push(lb); continue;
      }
      if (expectDialogue) {
        let txt = tFull.replace(/^\\(?=\\*\()/, '')
          .replace(/^\\(?=\\*~)/, '');
        while (i < lines.length && lines[i].trim() &&
               !/^\(.*\)$/.test(extractNotes(lines[i].trim()).clean.trim()) &&
               !/^~(\s|$)/.test(lines[i].trim())) {
          txt += ' ' + lines[i].trim(); i++;
        }
        const db = block('dialogue', txt);
        const lc2 = [...state.blocks].reverse().find(x => x.kind === 'character');
        if (lc2 && lc2.dual) db.dual = lc2.dual;
        state.blocks.push(db); continue;
      }
      if (!t && tFull.startsWith('[[')) { // note-only line: keep as action note
        state.blocks.push(block('action', tFull)); expectDialogue = false; continue;
      }
      if (/^#{1,6}\s/.test(tFullClean) || /^#{1,6}$/.test(tFullClean)) {
        const depth = (tFullClean.match(/^#+/) || ['#'])[0].length;
        const sub = { 2:'sequence', 3:'outline1', 4:'outline2', 5:'outline3', 6:'outline3' }[depth];
        state.blocks.push(block('section',
          tFullClean.replace(/^#+\s*/, ''), sub));
        expectDialogue = false; continue;
      }
      if (/^~\s/.test(tFullClean) || tFullClean === '~') {
        state.blocks.push(block('dialogue',
          tFullClean.replace(/^~\s*/, ''), 'lyric'));
        expectDialogue = false; continue;
      }
      if (/^!!(\s|$)/.test(tFull)) { // our shot extension (generic shots)
        state.blocks.push(block('shot', tFull.replace(/^!!\s*/, '')));
        expectDialogue = false; continue;
      }
      if (/^\\>(\s|$)/.test(tFull)) {
        state.blocks.push(block('dialogue', tFull.replace(/^\\>\s*/, '')));
        expectDialogue = true; continue;
      }
      if (/^\\\(.*\)$/.test(tFull) && !expectDialogue) {
        state.blocks.push(block('parenthetical', tFull.slice(1)));
        expectDialogue = true; continue;
      }
      if (/^={3,}$/.test(tFullClean)) { // Fountain page break
        state.blocks.push(block('action', '', 'pageBreak'));
        expectDialogue = false; continue;
      }
      if (/^=\s/.test(tFullClean) || tFullClean === '=') {
        // Fountain '=' is a synopsis; only our marker makes it an FD
        // Summary (the two used to collapse into summary on import).
        state.blocks.push(block('section',
          tFullClean.replace(/^=\s*/, ''),
          pendingSub === 'summary' ? 'summary' : 'synopsis'));
        expectDialogue = false; continue;
      }
      if (/^>.*<$/.test(tFullClean) && !/^>.*\\<$/.test(tFullClean)) {
        pushSub(block('centered',
          tFullClean.replace(/^>\s*/, '').replace(/\s*<$/, '')));
        expectDialogue = false; continue;
      }
      if (/^>/.test(tFull)) {
        state.blocks.push(block('transition',
          tFull.replace(/^>\s*/, '').replace(/\\<$/, '<')));
        expectDialogue = false; continue;
      }
      if (/^\./.test(tFull) && !/^\.\./.test(tFull)) {
        const rawText = tFull.slice(1).trim();
        const nm = rawText.match(/^(.*?)\s*#([^#]+)#\s*$/);
        const hb = block('sceneHeading', (nm ? nm[1] : rawText).trim());
        if (nm && nm[2].trim()) hb.sceneNumber = nm[2].trim();
        state.blocks.push(hb);
        expectDialogue = false; continue;
      }
      if (/^@/.test(tFull)) {
        const dualRight = /\s\^\s*$/.test(tFull) || /^@\S+\s\^$/.test(tFull);
        const dualLeft = /\s<\s*$/.test(tFull) && !/\\<\s*$/.test(tFull);
        const name = tFull.slice(1).trim()
          .replace(/\s\^$/, '').replace(/\s<$/, '')
          .replace(/\\\^$/, '^').replace(/\\<$/, '<').trim();
        const ch = block('character', name);
        if (dualRight) markDualRight(ch);
        else if (dualLeft) ch.dual = 'left';
        state.blocks.push(ch); expectDialogue = true; continue;
      }
      if (/^!/.test(tFullClean)) {
        pushSub(block('action', tFullClean.slice(1).trim()));
        expectDialogue = false; continue;
      }
      if (isSlugline(t)) {
        const nm = tFull.match(/^(.*?)\s*#([^#]+)#\s*$/);
        const hb = block('sceneHeading', (nm ? nm[1] : tFull).trim());
        if (nm && nm[2].trim()) hb.sceneNumber = nm[2].trim();
        state.blocks.push(hb);
        expectDialogue = false; continue;
      }
      if (/^(FADE IN:|FADE OUT\.?|.*\bTO:)$/.test(t) && t === t.toUpperCase()) {
        state.blocks.push(block('transition', tFull)); continue;
      }
      if (SHOT_RE.test(t) && t === t.toUpperCase()) {
        state.blocks.push(block('shot', tFull)); continue;
      }
      // A two-space next line is an explicit empty dialogue line, so
      // the cue above it is still a cue (not action).
      const next = (lines[i] || '').trim() ||
        (/^ {2,}$/.test(lines[i] || '') ? 'x' : '');
      const nextClean = extractNotes(next).clean.trim();
      if (t === t.toUpperCase() && /[A-ZĂÂÎȘȚÀ-Þ]/.test(t) && t.length <= 40 &&
          next && !isSlugline(nextClean) &&
          !/[.!?]$/.test(t.replace(/\s*\([^)]*\)\s*$/, ''))) {
        const dualRight = /\^\s*$/.test(t);
        const ch = block('character', tFull.replace(/\s*\^$/, ''));
        if (dualRight) markDualRight(ch);
        state.blocks.push(ch); expectDialogue = true; continue;
      }
      let txt = tFullClean;
      while (i < lines.length && lines[i].trim() &&
             !isSlugline(extractNotes(lines[i].trim()).clean.trim()) &&
             !lines[i].trim().startsWith('/*')) {
        txt += ' ' + lines[i].trim(); i++;
      }
      pushSub(block('action', txt));
    }
    return normalizeState(state);
  }
  // Strip XML-1.0-invalid chars: controls, U+FFFE/U+FFFF, lone surrogates.
  const esc = s => {
    const src = String(s || '');
    let clean = '';
    for (let i = 0; i < src.length; i++) {
      const c = src.charCodeAt(i);
      if (c < 0x20 && c !== 0x09 && c !== 0x0A && c !== 0x0D) continue;
      if (c === 0xFFFE || c === 0xFFFF) continue;
      if (c >= 0xD800 && c <= 0xDBFF) {
        const next = src.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) { clean += src[i] + src[i + 1]; i++; }
        continue; // lone high surrogate dropped
      }
      if (c >= 0xDC00 && c <= 0xDFFF) continue; // lone low surrogate
      clean += src[i];
    }
    return clean.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  };
  /* Non-printing kinds must not export as printing 'General':
     sections are FD Outline elements, synopsis/summary are Summary,
     boneyard is Note — FD hides outline paragraphs on print/PDF.
     Centered genuinely prints, so it stays General+Center. */
  const FDX_TYPE = { sceneHeading:'Scene Heading', action:'Action', character:'Character', parenthetical:'Parenthetical', dialogue:'Dialogue', transition:'Transition', shot:'Shot', centered:'General', section:'Outline 1' };
  // FD revision set colours (16-bit-per-channel hex on export, as genuine FD
  // writes them; page tints from the rsdoiel samples). 2nd cycle repeats.
  const REV_HEX = { White:'#FFFFFF', Blue:'#7FB2E5', Pink:'#F2A7C3', Yellow:'#F5E98A',
    Green:'#8FD694', Goldenrod:'#E3C878', Buff:'#D9C29A', Salmon:'#F2A18F',
    Cherry:'#E88CA0', Tan:'#D8B98A' };
  const REV_PAGE_HEX16 = { White:'#FFFFFFFFFFFF', Blue:'#C6C6EDEDFEFE', Pink:'#FDFDCCCCD4D4',
    Yellow:'#FDFDFFFFABAB', Green:'#D1D1FEFED0D0', Goldenrod:'#FAFACDCD3939',
    Buff:'#FCFCEDED9D9D', Salmon:'#F8F8AEAE8E8E', Cherry:'#FBFBA4A4B4B4', Tan:'#FDFDF1F1C7C7' };
  const revBase = c => String(c || '').replace(/^2nd\s+/, '');
  const hex16 = hex => { const m = String(hex).match(/^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/);
    return m ? ('#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase() : hex; };
  const fdxTextAttrs = (revId, revColor, style) =>
    ' AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="' +
    (revId ? hex16(REV_HEX[revBase(revColor)] || '#000000') : '#000000000000') +
    '" Font="Courier Final Draft" RevisionID="' + (revId || '0') +
    '" Size="12" Style="' + (style || '') + '"';
  function fdxParagraph(b, revId, revColor) {
    // A block's own revision mark is preserved even when the global
    // revision mode is off / White, and at its own colour's set ID
    // when it differs from the active set. White has no FD set, so
    // it rides in a CustomRev attribute (ignored by foreign tools).
    const ownRev = b.rev ? revisionColorName(txt(b.rev)) : null;
    const ownRevId = ownRev && ownRev !== 'White'
      ? String(REVISION_COLORS.slice(1).indexOf(ownRev) + 1) : null;
    const marked = !!ownRevId;
    revId = ownRevId; revColor = ownRev || revColor;
    const align = b.kind === 'centered' ? ' Alignment="Center"' : '';
    const custom = (b.kind === 'centered' || b.kind === 'section')
      ? ' CustomKind="' + b.kind + '"' : '';
    const sub = validSub(b.kind, b.sub);
    const customSub = sub ? ' CustomSub="' + sub + '"' : '';
    const FDX_SUB_TYPE = { general:'General', castList:'Cast List',
      newAct:'New Act', endOfAct:'End of Act', sequence:'Sequence',
      summary:'Summary', outline1:'Outline 1', outline2:'Outline 2',
      outline3:'Outline 3', synopsis:'Summary', lyric:'Lyric',
      boneyard:'Note' };
    const fdxType = (sub && FDX_SUB_TYPE[sub]) || FDX_TYPE[b.kind];
    const rev = (marked ? ' RevisionID="' + revId + '"' : '') +
      (ownRev === 'White' ? ' CustomRev="White"' : '');
    const raw = CAPS_KINDS.includes(b.kind) ? b.text.trim().toUpperCase() : b.text.trim();
    const { clean: noNotes, notes: noteTexts } = extractNotes(raw);
    const notes = noteTexts.map(n =>
      '<ScriptNote Category="General"><Paragraph Type="General"><Text' +
      fdxTextAttrs(null) + '>' + esc(n.trim()) + '</Text></Paragraph></ScriptNote>').join('');
    const clean = noNotes.replace(/[ \t]{2,}/g, ' ').trim();
    const styleOf = r => [r.bold ? 'Bold' : '', r.italic ? 'Italic' : '',
      r.underline ? 'Underline' : ''].filter(Boolean).join('+');
    const texts = parseEmphasis(clean).map(r => '<Text' +
      fdxTextAttrs(marked ? revId : null, revColor, styleOf(r)) + '>' +
      esc(r.text) + '</Text>').join('');
    const numAttr = b.kind === 'sceneHeading' && txt(b.sceneNumber).trim()
      ? ' Number="' + esc(txt(b.sceneNumber).trim()) + '"' : '';
    return '<Paragraph Type="' + fdxType + '"' + align + custom + customSub + rev + numAttr + '>' +
      texts + notes + '</Paragraph>';
  }
  /* FD-shaped export (P5, mirroring core src/fdx.ts): body <Content> FIRST,
     then HeaderAndFooter, full PageLayout, one <ElementSettings Type="…">
     per element (FontSpec/ParagraphSpec/Behavior/Outline), <TitlePage>
     later, SmartType, MoresAndContinueds, LockedPages, Revisions
     Location="7.75", SceneNumberOptions 0.75/7.38, Version="3".
     No custom wrapper elements. */
  function toFDX(state, opts) {
    const pageSize = (state.settings && state.settings.pageSize) || 'Letter';
    const revColor = revisionColorName(state.revision && state.revision.color) || 'White';
    const revOn = !!(state.revision && state.revision.enabled && revColor !== 'White');
    // Revision sets Blue…2nd Tan (IDs 1..19); ActiveSet points at the colour.
    const sets = REVISION_COLORS.slice(1);
    const activeIdx = Math.max(0, sets.indexOf(revColor));
    const revId = revOn ? String(activeIdx + 1) : null;
    const parts = []; const blocks = state.blocks || [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.sub === 'pageBreak') {
        parts.push('<Paragraph Type="Action"><Text></Text><PageBreak/></Paragraph>');
        continue;
      }
      if (b.dual === 'left' || b.dual === 'right') {
        const left = [], right = [];
        while (i < blocks.length && blocks[i].dual === 'left') left.push(blocks[i++]);
        while (i < blocks.length && blocks[i].dual === 'right') right.push(blocks[i++]);
        i--;
        // Empty blocks are real blocks: keep them (typed empty
        // Paragraph), in dual columns too.
        const side = arr => arr.map(x => fdxParagraph(x, revId, revColor)).join('');
        // Orphan right column: an empty left cue keeps it on the right
        // when re-parsed instead of silently becoming a left speech.
        // Marked as a pad so the parser can tell it from a genuine
        // empty left cue (which must round-trip as a block).
        const orphanPad = !left.length && right.length
          ? '<Paragraph Type="Character" ScenaristPad="1"><Text' + fdxTextAttrs(null) +
            '></Text></Paragraph>' : '';
        // FD form: untyped outer Paragraph wrapping <DualDialogue> (v1 sample).
        parts.push('<Paragraph><DualDialogue>' + orphanPad + side(left) + side(right) + '</DualDialogue></Paragraph>');
        continue;
      }
      parts.push(fdxParagraph(b, revId, revColor));
    }
    const body = '<Content>' + parts.join('') + '</Content>';
    const headerText = String((state.settings && state.settings.headerText) || '');
    const hfSide = (tag, inner) => '<' + tag + '><Paragraph Alignment="Right" FirstIndent="0.00" ' +
      'Leading="Regular" LeftIndent="1.25" RightIndent="-1.00" SpaceBefore="0" Spacing="1" ' +
      'StartsNewPage="No">' + inner +
      '<Tabstops><Tabstop Position="4.50" Type="Center"/>' +
      '<Tabstop Position="' + GEOMETRY.pageNumberRightIn.toFixed(2) + '" Type="Right"/></Tabstops>' +
      '</Paragraph></' + tag + '>';
    const hf = '<HeaderAndFooter FooterFirstPage="Yes" FooterVisible="No" HeaderFirstPage="No" ' +
      'HeaderVisible="Yes" StartingPage="1">' +
      hfSide('Header', headerText
        ? '<Text' + fdxTextAttrs(null) + '>' + esc(headerText) + '</Text>'
        : '<DynamicLabel Type="Page #"/><Text' + fdxTextAttrs(null) + '>.</Text>') +
      hfSide('Footer', '<Text' + fdxTextAttrs(null) + '></Text>') +
      '</HeaderAndFooter>';
    const pageLayout = '<PageLayout BackgroundColor="#FFFFFFFFFFFF" BottomMargin="72" ' +
      'BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal" FooterMargin="36" ' +
      'ForegroundColor="#000000000000" HeaderMargin="36" InvisiblesColor="#808080808080" ' +
      'TopMargin="72" UsesSmartQuotes="No">' +
      (pageSize === 'A4' ? '<PageSize Height="11.69" Width="8.27"/>'
                         : '<PageSize Height="11.00" Width="8.50"/>') +
      '<AutoCastList AddParentheses="Yes" AutomaticallyGenerate="Yes" CastListElement="Cast List"/>' +
      '</PageLayout>';
    const f2 = n => Number(n).toFixed(2);
    const BEHAVIOR = { General:['General','General',0], 'Scene Heading':['Scene Heading','Action',1],
      Action:['Action','Action',2], Character:['Character','Dialogue',3],
      Parenthetical:['Parenthetical','Dialogue',4], Dialogue:['Dialogue','Action',5],
      Transition:['Transition','Scene Heading',6], Shot:['Scene Heading','Action',7],
      'Cast List':['Action','Action',8] };
    const settingBlock = (type, g, style, align) => {
      const [paginateAs, returnKey, shortcut] = BEHAVIOR[type] || [type, 'Action', 0];
      return '<ElementSettings Type="' + type + '">' +
        '<FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" ' +
        'Font="Courier Final Draft" RevisionID="0" Size="12" Style="' + (style || '') + '"/>' +
        '<ParagraphSpec Alignment="' + (align || 'Left') + '" FirstIndent="' +
        f2(g.firstIndentIn || 0) + '" Leading="Regular" LeftIndent="' + f2(g.leftIn) +
        '" RightIndent="' + f2(g.rightIn) + '" SpaceBefore="' + g.spaceBeforePt +
        '" Spacing="1" StartsNewPage="No"/>' +
        '<Behavior PaginateAs="' + paginateAs + '" ReturnKey="' + returnKey +
        '" Shortcut="' + shortcut + '"/><Outline/></ElementSettings>';
    };
    const E = GEOMETRY.elements;
    const settingsXml =
      settingBlock('General', { ...E.action, spaceBeforePt: 0 }) +
      settingBlock('Scene Heading', E.sceneHeading, 'AllCaps') +
      settingBlock('Action', E.action) +
      settingBlock('Character', E.character, 'AllCaps') +
      settingBlock('Parenthetical', E.parenthetical) +
      settingBlock('Dialogue', E.dialogue) +
      settingBlock('Transition', E.transition, 'AllCaps', 'Right') +
      settingBlock('Shot', E.shot, 'AllCaps') +
      settingBlock('Cast List', { ...E.action, spaceBeforePt: 0 }, 'AllCaps');
    const tp = state.titlePage || {};
    const titleField = (field, value, align) => value
      ? '<Paragraph Alignment="' + (align || 'Center') + '" TitleField="' + field + '"><Text' +
        fdxTextAttrs(null) + '>' + esc(value) + '</Text></Paragraph>' : '';
    const titleParas = titleField('title', state.title) +
      // Preserve a custom credit ('a film by'); only default to
      // 'written by' when an author exists and no credit was set.
      titleField('credit', tp.credit || (state.author ? 'written by' : '')) +
      titleField('author', state.author) +
      titleField('draftDate', tp.draftDate) +
      titleField('contact', tp.contact, 'Left') +
      titleField('copyright', tp.copyright, 'Left');
    const title = titleParas ? '<TitlePage><Content>' + titleParas + '</Content></TitlePage>' : '';
    const smartList = (tag, item, values) =>
      '<' + tag + '>' + values.map(v => '<' + item + '>' + esc(v) + '</' + item + '>').join('') + '</' + tag + '>';
    const smart = '<SmartType>' +
      smartList('Characters', 'Character',
        [...new Set(blocks.filter(b => b.kind === 'character')
          .map(b => b.text.replace(/\s*\(.*\)\s*$/, '').trim()).filter(Boolean))]) +
      smartList('Extensions', 'Extension', ['(V.O.)', '(O.S.)', '(O.C.)']) +
      '<SceneIntros Separator="">' +
        ['INT.', 'EXT.', 'INT./EXT.'].map(v => '<SceneIntro>' + v + '</SceneIntro>').join('') +
      '</SceneIntros>' +
      smartList('Locations', 'Location',
        [...new Set(blocks.filter(b => b.kind === 'sceneHeading')
          .map(b => b.text.replace(/^(INT\.?\/EXT\.?|INT\.|EXT\.|I\/E\.)\s*/i, '')
            .split(/\s+-\s+/)[0].trim()).filter(Boolean))]) +
      smartList('TimesOfDay', 'TimeOfDay', ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER']) +
      smartList('Transitions', 'Transition', ['CUT TO:', 'FADE IN:', 'FADE OUT', 'DISSOLVE TO:', 'MATCH CUT TO:']) +
      '</SmartType>';
    const autoContd = !state.settings || state.settings.autoContd !== false;
    const mores = '<MoresAndContinueds>' +
      '<FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" ' +
      'Font="Courier Final Draft" RevisionID="0" Size="12" Style=""/>' +
      '<DialogueBreaks AutomaticCharacterContinueds="' + (autoContd ? 'Yes' : 'No') +
      '" BottomOfPage="Yes" DialogueBottom="(MORE)" DialogueTop="(CONT\'D)" TopOfNext="Yes"/>' +
      '<SceneBreaks ContinuedNumber="No" SceneBottom="(CONTINUED)" SceneBottomOfPage="No" ' +
      'SceneTop="CONTINUED:" SceneTopOfNext="No"/></MoresAndContinueds>';
    let locked = '<LockedPages/>';
    if (state.lock && state.lock.pages && state.lock.pages.locked) {
      try {
        const labels = lockedPagination(blocks, state.lock.pages, { pageSize }).labels;
        if (labels && labels.length)
          locked = '<LockedPages Labels="' + esc(labels.join(',')) + '"/>';
      } catch (e) { /* locked labels are advisory; never block export */ }
    }
    const revisions = '<Revisions ActiveSet="' + (activeIdx + 1) +
      '" Location="' + GEOMETRY.revisionAsteriskIn.toFixed(2) +
      '" RevisionMode="' + (revOn ? 'Yes' : 'No') +
      '" RevisionsShown="All" ShowAllMarks="No" ShowAllSets="No" ShowPageColor="No">' +
      sets.map((c, i) => '<Revision Color="' + hex16(REV_HEX[revBase(c)]) +
        '" FullRevision="No" ID="' + (i + 1) + '" Mark="*" Name="' + esc(c) +
        '" PageColor="' + REV_PAGE_HEX16[revBase(c)] + '" Style=""/>').join('') +
      '</Revisions>';
    const sceneNumsOn = !(opts && opts.sceneNumbers === false) &&
      !(state.settings && (state.settings.sceneNumbers === false ||
        state.settings.sceneNumbersInExport === false));
    const sceneNums = '<SceneNumberOptions LeftLocation="' +
      GEOMETRY.sceneNumberLeftIn.toFixed(2) + '" NumberScheme="1A" RightLocation="' +
      GEOMETRY.sceneNumberRightIn.toFixed(2) +
      '" ShowNumbersOnLeft="' + (sceneNumsOn ? 'Yes' : 'No') +
      '" ShowNumbersOnRight="' + (sceneNumsOn ? 'Yes' : 'No') + '"/>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n' +
      '<FinalDraft DocumentType="Script" Template="No" Version="3">' +
      body + hf + pageLayout + settingsXml + title + smart + mores + locked +
      revisions + sceneNums + '</FinalDraft>\n';
  }
  function characterNames(blocks) {
    const seen = new Map();
    for (const b of blocks || []) {
      if (b.kind !== 'character') continue;
      const name = canonText(b.text).trim().toUpperCase();
      if (name && !seen.has(foldText(name))) seen.set(foldText(name), name);
    }
    return [...seen.values()];
  }
  function locations(blocks) { return [...new Set(blocks.filter(b=>b.kind==='sceneHeading').map(b=>b.text.trim().toUpperCase()).filter(Boolean))]; }
  function csv(rows) { // quote everything; neutralize spreadsheet formula injection
    const cell = c => {
      if (typeof c === 'number' && Number.isFinite(c)) return '"' + c + '"';
      let v = String(c == null ? '' : c);
      const isNumber = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v);
      if (!isNumber && /^[\ufeff\u200b-\u200d\u2060\s]*[=+\-@|]/.test(v))
        v = "'" + v;
      else if (/^[\t\r]/.test(v)) v = "'" + v;
      return '"' + v.replace(/"/g, '""') + '"';
    };
    return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'; }
  const stripNotes = t => extractNotes(t).clean.replace(/[ \t]{2,}/g, ' ').trim();
  // Escape first, then apply emphasis markup on the escaped runs (10).
  const emphHTML = text => parseEmphasis(text).map(r => {
    let h = esc(r.text);
    if (r.underline) h = '<u>' + h + '</u>';
    if (r.italic) h = '<em>' + h + '</em>';
    if (r.bold) h = '<strong>' + h + '</strong>';
    return h;
  }).join('');
  function characterReport(blocks) { const map = {};
    let speaker = '(unknown)';
    for (const b of blocks || []) {
      if (b.kind === 'sceneHeading') { speaker = '(unknown)'; continue; }
      if (b.kind === 'character') { speaker = baseSpeaker(b.text) || '(unknown)'; continue; }
      if (b.kind !== 'dialogue' || !extractNotes(b.text).clean.trim()) continue;
      const name = speaker;
      const r = map[name] ||= { name, lines:0, words:0, scenes:new Set() };
      r.lines++; r.words += b.text.trim()?b.text.trim().split(/\s+/).length:0; }
    scenesOf(blocks).forEach(s=>s.characters.forEach(c=>{ if(map[c]) map[c].scenes.add(s.index); }));
    return Object.values(map).map(r=>({ name:r.name, lines:r.lines, words:r.words, scenes:[...r.scenes].sort((a,b)=>a-b) }))
      .sort((a,b)=>b.words-a.words); }
  function locationReport(blocks) { const map = {};
    scenesOf(blocks).forEach(s=>{ const m = s.heading.toUpperCase().match(/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.|EXT\.)\s*(.*)$/);
      const io = m ? m[1] : '?'; const rest = m ? m[2] : s.heading.toUpperCase();
      const loc = rest.split(/\s+-\s+/)[0].trim() || '(unknown)';
      const tod = (rest.split(/\s+-\s+/)[1]||'').trim();
      const r = map[loc] ||= { location:loc, scenes:[], intExt:new Set(), dayNight:new Set(), eighths:0 };
      r.scenes.push(s.index); r.intExt.add(io); if(tod) r.dayNight.add(tod); r.eighths += s.eighths; });
    return Object.values(map).map(r=>({ location:r.location, scenes:r.scenes, intExt:[...r.intExt],
      dayNight:[...r.dayNight], eighths:r.eighths })).sort((a,b)=>b.scenes.length-a.scenes.length); }
  /* FDX importer (P5, mirroring core src/fdx.ts). Genuine FD files put the
     body <Content> FIRST and <TitlePage> (with its own <Content>) later, so
     TitlePage and HeaderAndFooter are extracted by scope and the first
     remaining <Content> is the body. Tolerates namespace prefixes, CDATA,
     single-quoted attributes, self-closing tags, hex entities and untyped
     <Paragraph><DualDialogue> wrappers (FD v1 form). Title/author come from
     the TitlePage scope only — never from body text. */
  function parseFDX(xml) {
    const state = { title:'', author:'', blocks:[], sceneMeta:{}, shots:[], tags:[] };
    const TYPE = { 'Scene Heading':'sceneHeading','Action':'action','Character':'character',
      'Parenthetical':'parenthetical','Dialogue':'dialogue','Transition':'transition',
      'Shot':'shot','General':'action','Cast List':'action',
      'New Act':'centered','End of Act':'centered','Sequence':'section',
      'Summary':'section','Outline 1':'section','Outline 2':'section',
      'Outline 3':'section','Note':'action',
      'Lyric':'dialogue','Lyrics':'dialogue' };
    const FDX_TYPE_SUB = { 'General':'general', 'Cast List':'castList',
      'New Act':'newAct', 'End of Act':'endOfAct', 'Sequence':'sequence',
      'Summary':'summary', 'Outline 2':'outline2',
      'Outline 3':'outline3', 'Note':'boneyard',
      'Lyric':'lyric', 'Lyrics':'lyric' };
    const safeCp = n => (Number.isFinite(n) && n >= 0 && n <= 0x10FFFF &&
      !(n >= 0xD800 && n <= 0xDFFF)) ? String.fromCodePoint(n) : '\uFFFD';
    const unesc = t => String(t).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
      .replace(/&apos;/g,"'")
      .replace(/&#x([0-9a-fA-F]+);/g,(m,n)=>safeCp(parseInt(n,16)))
      .replace(/&#(\d+);/g,(m,n)=>safeCp(+n))
      .replace(/&amp;/g,'&');
    const attrMap = s => { const o = {};
      for (const m of String(s || '').matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        o[m[1]] = unesc(m[2] != null ? m[2] : (m[3] || ''));
      return o; };
    // Tolerate namespace prefixes (<fd:Paragraph>) from some converters.
    let src = String(xml || '').replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1');

    // Tokenise Paragraph elements, honouring DualDialogue/ScriptNote nesting.
    function parseParagraphs(fragment) {
      const out = [], stack = [], noteStack = [];
      const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(Paragraph|DualDialogue|Text|PageBreak|ScriptNote|SceneProperties)\b([^>]*)>|([^<]+)/g;
      let m, inText = false, textStyle = '';
      while ((m = re.exec(fragment))) {
        const cdata = m[1], close = m[2], tag = m[3], attrStr = m[4], textChunk = m[5];
        const styled = chunk => {
          if (!chunk || !chunk.trim() || !textStyle) return chunk;
          let out = chunk;
          if (/Underline/i.test(textStyle)) out = '_' + out + '_';
          if (/Italic/i.test(textStyle)) out = '*' + out + '*';
          if (/Bold/i.test(textStyle)) out = '**' + out + '**';
          return out;
        };
        if (cdata !== undefined) { if (inText && stack.length) stack[stack.length - 1].text += styled(cdata); continue; }
        if (textChunk !== undefined) {
          if (inText && stack.length) stack[stack.length - 1].text += styled(unesc(textChunk));
          continue;
        }
        const selfClosing = !close && /\/\s*$/.test(attrStr);
        if (tag === 'Text') {
          if (selfClosing) continue;
          inText = !close;
          if (!close) {
            const a = attrMap(attrStr);
            textStyle = a.Style || '';
            if (stack.length && a.RevisionID && a.RevisionID !== '0' &&
                !stack[stack.length - 1].revisionId)
              stack[stack.length - 1].revisionId = a.RevisionID;
          } else textStyle = '';
          continue;
        }
        if (tag === 'PageBreak') {
          if (stack.length) stack[stack.length - 1].pageBreak = true;
          continue;
        }
        if (tag === 'SceneProperties') {
          if (stack.length && !close) {
            const a = attrMap(attrStr);
            if (a.Number) stack[stack.length - 1].sceneNumber = a.Number;
          }
          continue;
        }
        if (tag === 'ScriptNote') {
          if (!close && !selfClosing) noteStack.push([]);
          else if (close) {
            const texts = noteStack.pop();
            if (texts && stack.length) stack[stack.length - 1].notes.push(texts.join('\n'));
          }
          continue;
        }
        if (tag === 'DualDialogue') {
          if (!close && !selfClosing) {
            if (stack.length) stack[stack.length - 1].type = 'Dual Dialogue';
            else stack.push({ type:'Dual Dialogue', attrs:{ __synthetic:'1' },
              text:'', children:[], notes:[] });
          } else if (close && stack.length && stack[stack.length - 1].attrs.__synthetic) {
            out.push(stack.pop()); // DualDialogue directly under Content
          }
          continue;
        }
        // Paragraph
        if (!close) {
          const a = attrMap(attrStr);
          const para = { type: a.Type || '', attrs: a, text: '', children: [], notes: [],
            revisionId: (a.RevisionID && a.RevisionID !== '0') ? a.RevisionID : undefined };
          if (selfClosing) {
            if (noteStack.length) noteStack[noteStack.length - 1].push('');
            else if (stack.length) stack[stack.length - 1].children.push(para);
            else out.push(para);
          } else stack.push(para);
        } else {
          const done = stack.pop(); if (!done) continue;
          if (noteStack.length && stack.length) noteStack[noteStack.length - 1].push(done.text);
          else if (stack.length) stack[stack.length - 1].children.push(done);
          else out.push(done);
        }
      }
      while (stack.length) { // truncated file: surface what we have
        const done = stack.shift();
        if (done.text || (done.children && done.children.length)) out.push(done);
      }
      return out;
    }

    // --- TitlePage: extract by scope (its <Content> is NOT the body) ---
    const tpBlock = src.match(/<TitlePage\b[^>]*>([\s\S]*?)<\/TitlePage>/);
    if (tpBlock) {
      src = src.replace(tpBlock[0], '');
      const tpInner = tpBlock[1].replace(
        /<HeaderAndFooter\b[^>]*>[\s\S]*?<\/HeaderAndFooter>/g, '');
      const contentM = tpInner.match(/<Content\b[^>]*>([\s\S]*?)<\/Content>/);
      const paras = parseParagraphs(contentM ? contentM[1] : tpInner);
      let tagged = false;
      const tp = {};
      for (const p of paras) {
        const f = p.attrs.TitleField;
        if (f && ['title','credit','author','source','draftDate','contact','copyright'].includes(f)) {
          tp[f] = p.text.trim(); tagged = true;
        }
      }
      if (tagged) {
        state.title = tp.title || ''; state.author = tp.author || '';
        state.titlePage = { contact: tp.contact || '', draftDate: tp.draftDate || '',
          copyright: tp.copyright || '',
          ...(tp.credit ? { credit: tp.credit } : {}),
          ...(tp.source ? { extra: { Source: tp.source } } : {}) };
      } else {
        // Foreign FD title page: untyped paragraphs, many blank spacers.
        const lines = paras.map(p => p.text.trim()).filter(Boolean);
        if (lines.length) {
          state.title = lines[0];
          let i = 1;
          if (lines[i] && /^(written by|scris de|by)$/i.test(lines[i])) {
            i++; state.author = lines[i++] || '';
          } else if (lines[i]) state.author = lines[i++];
          const rest = { contact:'', draftDate:'', copyright:'' };
          for (; i < lines.length; i++) {
            const line = lines[i];
            if (/copyright|©/i.test(line) && !rest.copyright) rest.copyright = line;
            else if (/^\d{4}(-\d{2}-\d{2})?$/.test(line) && !rest.draftDate) rest.draftDate = line;
            else rest.contact = rest.contact ? rest.contact + '\n' + line : line;
          }
          state.titlePage = rest;
        }
      }
    }

    // --- HeaderAndFooter: remove by scope; keep real header text only ---
    const hfBlock = src.match(/<HeaderAndFooter\b[^>]*>([\s\S]*?)<\/HeaderAndFooter>/);
    if (hfBlock) {
      src = src.replace(hfBlock[0], '');
      const headerSec = (hfBlock[1].match(/<Header>([\s\S]*?)<\/Header>/) || [])[1] || '';
      const headerText = [...headerSec.matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)]
        .map(x => unesc(x[1])).join('').trim();
      // A lone "." is FD's page-number label suffix, not header text.
      if (headerText && headerText !== '.') state.settings = { headerText };
      src = src.replace(/<HeaderAndFooter\b[^>]*>[\s\S]*?<\/HeaderAndFooter>/g, '');
    }

    // --- Revisions: FD sets (Name="2nd Blue", hex Color) + pre-P5 shape ---
    const revSets = [...src.matchAll(/<Revision\b([^>]*?)\/>/g)].map(m => {
      const a = attrMap(m[1]);
      return { id: a.ID || '', color: revisionColorName(a.Name) ||
        revisionColorName(a.Color) || null };
    }).filter(r => r.id);
    const revById = {}; revSets.forEach(r => { if (r.color) revById[r.id] = r.color; });
    const revBlockAttrs = attrMap((src.match(/<Revisions\b([^>]*)>/) || [])[1] || '');
    let activeColor = null;
    if (revSets.length && revBlockAttrs.RevisionMode === 'Yes') {
      const idx = parseInt(revBlockAttrs.ActiveSet || '1', 10) - 1;
      activeColor = (revSets[idx] && revSets[idx].color) || null;
    } else if (revSets.length && !revBlockAttrs.RevisionMode) {
      activeColor = revSets[0].color; // pre-P5 single-set export
    }
    if (activeColor) state.revision = { enabled: true, color: activeColor };

    // --- Body: first <Content> left after TitlePage/HF extraction ---
    const bodyM = src.match(/<Content\b[^>]*>([\s\S]*?)<\/Content>/);
    const paras = parseParagraphs(bodyM ? bodyM[1] : src);
    const emit = (p, dual) => {
      const notes = (p.notes || []).map(n => n.trim()).filter(Boolean);
      let text = p.text.trim();
      if (notes.length) text = (text ? text + ' ' : '') + notes.map(n => '[[' + n + ']]').join(' ');
      let kind = KINDS.includes(p.attrs.CustomKind) ? p.attrs.CustomKind
        : (TYPE[p.type] || 'action');
      if (!p.attrs.CustomKind && p.type === 'General' && p.attrs.Alignment === 'Center')
        kind = 'centered';
      const sub = validSub(kind, p.attrs.CustomSub)
        || (p.type === 'Summary' && p.attrs.CustomSub === 'synopsis'
          ? 'synopsis' : null)
        || validSub(kind, FDX_TYPE_SUB[p.type]);
      if (p.pageBreak && !text) {
        state.blocks.push(block('action', '', 'pageBreak')); return;
      }
      const b = block(kind, text, sub);
      if (kind === 'sceneHeading' &&
          (p.attrs.Number || p.sceneNumber))
        b.sceneNumber = String(p.attrs.Number || p.sceneNumber);
      if (dual) b.dual = dual;
      const revColor = revisionColorName(p.attrs.CustomRev) ||
        (p.revisionId && revById[p.revisionId]) ||
        (p.revisionId && activeColor) || null;
      if (revColor) b.rev = revColor;
      state.blocks.push(b);
      if (p.pageBreak) state.blocks.push(block('action', '', 'pageBreak'));
    };
    // Iterative preorder flatten with a depth cap: hostile FDX can nest
    // <Paragraph> 60k deep inside DualDialogue (recursive flatten blew
    // the stack). Subtrees past the cap are dropped, never crash.
    const flatten = list => {
      const out = [];
      const stack = (list || []).map(p => [p, 0]).reverse();
      while (stack.length) {
        const [p, depth] = stack.pop();
        out.push(p);
        if (depth < 100 && p.children && p.children.length)
          for (let k = p.children.length - 1; k >= 0; k--)
            stack.push([p.children[k], depth + 1]);
      }
      return out;
    };
    for (const p of paras) {
      if (p.type === 'Dual Dialogue' && p.children && p.children.length) {
        let side = null, speeches = 0;
        for (const sub of flatten(p.children)) {
          if (sub.type === 'Character') {
            speeches++;
            side = speeches === 1 ? 'left' : (speeches === 2 ? 'right' : null);
          }
          if (sub.attrs.ScenaristPad) continue; // orphan-right pad, not a block
          if (!sub.type && !sub.text.trim() && !(sub.notes || []).length) continue;
          emit(sub, side); // 3rd+ speech: normal block after the pair; typed empties kept
        }
        continue;
      }
      if (!p.type && !p.text.trim() && !(p.children && p.children.length)) continue; // blank spacer
      emit(p, null); // typed paragraphs keep even when empty (FD trailing General)
    }
    if (!state.blocks.length) throw new Error('No screenplay paragraphs found in .fdx file');
    return normalizeState(state);
  }
  // Printable body HTML (shared by Print and real PDF export). Notes excluded
  // unless opts.includeComments. P3 opts: sceneLabels {sceneId:label},
  // includeComments (marginComment divs), showChanges (ins/del markup),
  // paginated (pageSheet divs via lockedPagination, omitted sheets,
  // coloredRevisionPages tint).
  function printHTML(state, opts) {
    opts = opts || {};
    if (opts.includeComments == null && state.settings && state.settings.includeCommentsPdf)
      opts = Object.assign({}, opts, { includeComments:true });
    const tp = state.titlePage || {}; const sc = scenesOf(state.blocks);
    const labels = opts.sceneLabels || labelMapFor(state);
    const numOf = id => labels[id] != null ? labels[id]
      : (() => { const x = sc.find(y => y.id === id); return x ? x.index : ''; })();
    const commentsByBlock = Object.create(null);
    if (opts.includeComments) (state.comments || []).forEach(c => {
      (commentsByBlock[c.blockId] = commentsByBlock[c.blockId] || []).push(c); });
    const commentHTML = blockId => (commentsByBlock[blockId] || []).map(c =>
      '<div class="marginComment' + (c.resolved ? ' resolved' : '') +
      '" data-block-id="' + esc(blockId) + '"><span class="commentAuthor">' +
      esc(c.author || 'Comment') + '</span> ' + esc(c.text) +
      (c.replies || []).map(r => '<div class="commentReply"><span class="commentAuthor">' +
        esc(r.author || 'Reply') + '</span> ' + esc(r.text) + '</div>').join('') +
      '</div>').join('');
    const changeByBlock = Object.create(null);
    if (opts.showChanges) (state.changes || []).forEach(c => { changeByBlock[c.blockId] = c; });
    const changedText = (b, text) => {
      const c = changeByBlock[b.id];
      if (!c) return emphHTML(text);
      if (c.type === 'insert') return '<ins class="changeIns">' + emphHTML(text) + '</ins>';
      if (c.type === 'modify') return '<del class="changeDel">' + emphHTML(stripNotes(c.oldText)) +
        '</del> <ins class="changeIns">' + emphHTML(text) + '</ins>';
      return emphHTML(text);
    };
    const kindClass = k => KINDS.includes(k) ? k : 'action';
    const deletedHTML = c => '<div class="p ' + kindClass(c.kind) +
      '"><del class="changeDel">' + emphHTML(stripNotes(c.oldText)) + '</del></div>';
    let html = '';
    // FD geometry for print/PDF, derived from GEOMETRY (offsets relative to
    // the 1.50in text column; scene numbers / revision asterisk / page
    // number are absolute inches from the paper edge inside .pageSheet).
    const G = GEOMETRY.elements, rel = kind => (G[kind].leftIn - 1.5).toFixed(2) + 'in';
    const wid = kind => (G[kind].rightIn - G[kind].leftIn).toFixed(2) + 'in';
    html += '<style>' +
      '.pageSheet{position:relative}' +
      '.p{margin:0}' +
      '.p.sceneHeading,.p.shot,.p.section{margin-top:2em}' +
      '.p.action,.p.character,.p.transition,.p.centered{margin-top:1em}' +
      '.p.parenthetical,.p.dialogue,.p.contdCue,.p.more{margin-top:0}' +
      '.p.character,.p.contdCue,.p.more{margin-left:' + rel('character') +
        ';width:' + wid('character') + '}' +
      '.p.parenthetical{margin-left:' + rel('parenthetical') + ';width:' + wid('parenthetical') +
        ';text-indent:' + G.parenthetical.firstIndentIn.toFixed(2) + 'in}' +
      '.p.dialogue{margin-left:' + rel('dialogue') + ';width:' + wid('dialogue') + '}' +
      '.p.transition{text-align:right;margin-right:' +
        (7.5 - G.transition.rightIn).toFixed(2) + 'in}' +
      '.p.centered{text-align:center}' +
      '.dualWrap{margin-top:1em}.dualCol .p{margin-top:0;margin-left:0;width:auto}' +
      '.pageSheet .sceneNumL{position:absolute;left:' +
        GEOMETRY.sceneNumberLeftIn.toFixed(2) + 'in}' +
      '.pageSheet .sceneNumR{position:absolute;left:' +
        GEOMETRY.sceneNumberRightIn.toFixed(2) + 'in}' +
      '.pageSheet .revMark{position:absolute;left:' +
        GEOMETRY.revisionAsteriskIn.toFixed(2) + 'in}' +
      '.pageLabel{text-align:right;margin-right:' +
        (7.5 - GEOMETRY.pageNumberRightIn).toFixed(2) + 'in}' +
      '</style>';
    if (opts.watermark) html += '<div class="watermark">' + esc(opts.watermark) + '</div>';
    if (opts.headerText) html += '<div class="printHeaderLeft">' + esc(opts.headerText) + '</div>';
    if (state.revision && state.revision.enabled && state.revision.color !== 'White')
      html += '<div class="printHeader">' + esc(state.revision.color) + ' revision \u00B7 ' +
        esc(tp.draftDate || opts.date || '') + '</div>';
    if (opts.titlePage !== false && (state.title || state.author))
      html += '<div class="p centered" style="margin-top:3in;font-weight:bold">' + esc((state.title || 'UNTITLED').toUpperCase()) + '</div>'
        + (state.author ? '<div class="p centered">written by</div><div class="p centered">' + esc(state.author) + '</div>' : '')
        + (tp.draftDate ? '<div class="p centered">' + esc(tp.draftDate).replace(/\n/g, '<br>') + '</div>' : '')
        + (tp.contact ? '<div class="p" style="margin-top:2.2in">' + esc(tp.contact).replace(/\n/g, '<br>') + '</div>' : '')
        + (tp.copyright ? '<div class="p">' + esc(tp.copyright).replace(/\n/g, '<br>') + '</div>' : '')
        + '<div style="page-break-after:always"></div>';
    if (opts.paginated) {
      const pageSize = opts.pageSize || (state.settings && state.settings.pageSize) || 'Letter';
      // Strip private [[notes]] BEFORE paginating: wrapping first and
      // stripping per segment leaked note continuations that landed
      // in later segments/pages, and notes inflated the page count.
      const lp = lockedPagination(state.blocks,
        state.lock && state.lock.pages, { pageSize, stripNotes: true });
      const blockById = Object.create(null); state.blocks.forEach(b => { blockById[b.id] = b; });
      const tintOn = opts.coloredRevisionPages != null ? opts.coloredRevisionPages
        : !!(state.settings && state.settings.coloredRevisionPages);
      const omittedAfter = {};
      lp.omitted.forEach(o => {
        (omittedAfter[o.afterPageIndex] = omittedAfter[o.afterPageIndex] || []).push(o); });
      const omittedSheet = o => '<div class="pageSheet omittedSheet" data-label="' +
        esc(o.label) + '"><div class="omittedLabel">' + esc(o.label) + ' OMITTED</div></div>';
      const segHTML = seg => {
        if (seg.kind === 'contdCue')
          return '<div class="p contdCue">' + esc(seg.text) + '</div>';
        if (seg.kind === 'dualGroup') {
          const col = arr => '<div class="dualCol">' + arr.filter(x => stripNotes(x.text))
            .map(x => { const bb = blockById[x.blockId] || x;
              const revMark = (state.revision && state.revision.enabled && bb.rev)
                ? '<span class="revMark">*</span>' : '';
              return '<div class="p ' + (x.kind === 'more' ? 'more' : kindClass(x.kind)) + '">' +
                (x.kind === 'more' ? '(MORE)' : changedText(bb, stripNotes(x.text))) + revMark + '</div>'; }).join('') + '</div>';
          return '<div class="dualWrap">' + col(seg.left || []) + col(seg.right || []) + '</div>' +
            [...(seg.left || []), ...(seg.right || [])].map(x => commentHTML(x.blockId)).join('');
        }
        const b = blockById[seg.blockId] || seg;
        const text = stripNotes(seg.text);
        if (!text && !seg.more) return commentHTML(seg.blockId);
        let prefix = '', suffix = '';
        if (opts.sceneNumbers && seg.kind === 'sceneHeading' && seg.part !== 'last' && seg.part !== 'middle') {
          prefix = '<span class="sceneNumL">' + esc(numOf(seg.blockId)) + '</span>';
          suffix = '<span class="sceneNumR">' + esc(numOf(seg.blockId)) + '</span>';
        }
        if (state.revision && state.revision.enabled && b.rev) suffix += '<span class="revMark">*</span>';
        let inner;
        const c = changeByBlock[seg.blockId];
        if (c && c.type === 'modify' && (seg.part === 'full' || seg.part === 'first'))
          inner = '<del class="changeDel">' + emphHTML(stripNotes(c.oldText)) + '</del> ' +
            '<ins class="changeIns">' + emphHTML(text) + '</ins>';
        else if (c && c.type === 'insert')
          inner = '<ins class="changeIns">' + emphHTML(text) + '</ins>';
        else inner = emphHTML(text);
        let out = '<div class="p ' + kindClass(seg.kind) + '">' + prefix +
          inner.replace(/\n/g, '<br>') + suffix + '</div>';
        if (seg.more) out += '<div class="p more">(MORE)</div>';
        if (seg.part === 'full' || seg.part === 'last') out += commentHTML(seg.blockId);
        return out;
      };
      // deleted-change blocks: shown at end of the page holding their anchor
      const deletedByPage = {};
      if (opts.showChanges) (state.changes || []).filter(c => c.type === 'delete')
        .forEach(c => {
          const pi = c.afterBlockId && lp.pageOfBlock[c.afterBlockId]
            ? lp.pageOfBlock[c.afterBlockId] - 1 : 0;
          (deletedByPage[pi] = deletedByPage[pi] || []).push(c);
        });
      html += (omittedAfter[-1] || []).map(omittedSheet).join('');
      lp.pages.forEach((items, pi) => {
        let tint = '';
        if (tintOn) {
          const revSeg = items.find(it => {
            if (it.kind === 'dualGroup')
              return [...(it.left || []), ...(it.right || [])]
                .some(s => blockById[s.blockId] && blockById[s.blockId].rev);
            return blockById[it.blockId] && blockById[it.blockId].rev;
          });
          if (revSeg) {
            const revBlock = revSeg.kind === 'dualGroup'
              ? [...(revSeg.left || []), ...(revSeg.right || [])]
                  .map(s => blockById[s.blockId]).find(b => b && b.rev)
              : blockById[revSeg.blockId];
            const color = (revBlock && revBlock.rev) ||
              (state.revision && state.revision.color);
            tint = REVISION_TINTS[revisionColorName(color) || color] || '';
          }
        }
        html += '<div class="pageSheet' + (tint ? ' revTint' : '') + '" data-label="' +
          esc(lp.labels[pi]) + '"' + (tint ? ' style="background:' + tint + '"' : '') + '>' +
          '<div class="pageLabel">' + esc(lp.labels[pi]) + '.</div>' +
          items.map(segHTML).join('') +
          (deletedByPage[pi] || []).map(deletedHTML).join('') +
          '</div>';
        html += (omittedAfter[pi] || []).map(omittedSheet).join('');
      });
      return html;
    }
    const deletedAfter = Object.create(null); const deletedFirst = [];
    if (opts.showChanges) (state.changes || []).filter(c => c.type === 'delete').forEach(c => {
      if (c.afterBlockId) (deletedAfter[c.afterBlockId] = deletedAfter[c.afterBlockId] || []).push(c);
      else deletedFirst.push(c);
    });
    html += deletedFirst.map(deletedHTML).join('');
    let i = 0;
    while (i < state.blocks.length) {
      const b = state.blocks[i];
      if (b.dual === 'left' || b.dual === 'right') {
        const left = [], right = [];
        while (i < state.blocks.length && state.blocks[i].dual === 'left') left.push(state.blocks[i++]);
        while (i < state.blocks.length && state.blocks[i].dual === 'right') right.push(state.blocks[i++]);
        const col = arr => '<div class="dualCol">' + arr.filter(x => stripNotes(x.text))
          .map(x => '<div class="p ' + kindClass(x.kind) + '">' + changedText(x, stripNotes(x.text)) +
            ((state.revision && state.revision.enabled && x.rev)
              ? '<span class="revMark">*</span>' : '') + '</div>').join('') + '</div>';
        html += '<div class="dualWrap">' + col(left) + col(right) + '</div>';
        html += [...left, ...right].map(x => commentHTML(x.blockId || x.id)).join('');
        [...left, ...right].forEach(x => {
          if (deletedAfter[x.id]) html += deletedAfter[x.id].map(deletedHTML).join(''); });
        continue;
      }
      i++;
      const text = stripNotes(b.text);
      if (text) {
        let prefix = '', suffix = '';
        if (opts.sceneNumbers && b.kind === 'sceneHeading') {
          prefix = '<span class="sceneNumL">' + esc(numOf(b.id)) + '</span>';
          suffix = '<span class="sceneNumR">' + esc(numOf(b.id)) + '</span>';
        }
        if (state.revision && state.revision.enabled && b.rev) suffix += '<span class="revMark">*</span>';
        html += '<div class="p ' + kindClass(b.kind) + '">' + prefix + changedText(b, text) + suffix + '</div>';
      }
      html += commentHTML(b.id);
      if (deletedAfter[b.id]) html += deletedAfter[b.id].map(deletedHTML).join('');
    }
    return html;
  }
  /* ================= P2: pagination engine ================= */
  const PAGE_LINES = { Letter: GEOMETRY.page.Letter.linesPerPage,
    A4: GEOMETRY.page.A4.linesPerPage }; // A4: 58 lines, same 60ch measure
  const DUAL_WIDTH = { character: GEOMETRY.dual.characterWidthCh,
    parenthetical: GEOMETRY.dual.parentheticalWidthCh,
    dialogue: GEOMETRY.dual.dialogueWidthCh };
  // firstWidth = measure of the very first line (FD parenthetical FirstIndent
  // -0.10in: first line 26ch at 2.90in, rest 25ch at 3.00in).
  /* Display width in Courier cells: East-Asian wide/fullwidth and
     emoji graphemes take 2 cells, combining marks / ZWJ / variation
     selectors take 0, everything else 1. UTF-16 length is NOT width:
     a surrogate pair is one grapheme, a CJK char is two cells, and
     'e' + combining acute is one cell. Fountain emphasis delimiters
     (**bold**, *italic*, _underline_) print as styling, not glyphs,
     so they are zero-width too. */
  const graphemeSeg = (typeof Intl !== 'undefined' && Intl.Segmenter)
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const graphemesOf = text => graphemeSeg
    ? [...graphemeSeg.segment(text)].map(x => ({ g: x.segment, at: x.index }))
    : [...String(text)].map((g, i, arr) => ({ g,
        at: arr.slice(0, i).join('').length }));
  const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u;
  const graphemeWidth = g => {
    if (!g) return 0;
    if (/^[\p{M}\u200D\uFE0E\uFE0F]+$/u.test(g)) return 0;
    if (g.includes('\u200D') || g.includes('\uFE0F')) return 2;
    let w = 0;
    for (const ch of g) {
      if (/[\p{M}\u200D\uFE0E\uFE0F]/u.test(ch)) continue;
      w += WIDE_RE.test(ch) ? 2 : 1;
    }
    return Math.max(1, w);
  };
  /* Zero-width UTF-16 indices: emphasis delimiters + escape backslash. */
  const emphasisZeroIdx = para => {
    const zero = new Set();
    const re = /\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\s][^*]*?\*|(?<![\p{L}\p{N}])_[^_\s][^_]*?_(?![\p{L}\p{N}])/gu;
    let m;
    while ((m = re.exec(para))) {
      const delim = m[0].startsWith('***') ? 3
        : m[0].startsWith('**') ? 2 : 1;
      for (let k = 0; k < delim; k++) {
        zero.add(m.index + k);
        zero.add(m.index + m[0].length - delim + k);
      }
    }
    for (let i = 0; i + 1 < para.length; i++)
      if (para[i] === '\\' && (para[i + 1] === '*' || para[i + 1] === '_'))
        zero.add(i);
    return zero;
  };
  function wrapLines(text, width, firstWidth) {
    const clampW = (v, d) => Number.isFinite(Number(v))
      ? Math.max(1, Math.floor(Number(v))) : d;
    width = clampW(width, 60);
    firstWidth = firstWidth == null ? null : clampW(firstWidth, width);
    const widthOf = () => (out.length === 0 && firstWidth) ? firstWidth : width;
    const src = String(text == null ? '' : text); const out = []; let offset = 0;
    for (const para of src.split('\n')) {
      if (!para.trim()) { out.push({ text: '', start: offset, end: offset }); }
      else {
        /* Fast path: plain ASCII without emphasis markers wraps by
           character count — grapheme segmentation per paragraph
           blew the paginate budget on feature-length scripts. */
        const simple = /^[\x00-\x7F]*$/.test(para) && !/[*_\\]/.test(para);
        let graphemes = null, widthBetween;
        if (simple) widthBetween = (a, b) => b - a;
        else {
          const zero = emphasisZeroIdx(para);
          graphemes = graphemesOf(para).map(({ g, at }) => ({
            g, s: offset + at, e: offset + at + g.length,
            w: zero.has(at) ? 0 : graphemeWidth(g) }));
          const prefixW = [0];
          graphemes.forEach((x, i) => { x.i = i;
            prefixW.push(prefixW[i] + x.w); });
          const idxByStart = new Map(graphemes.map(x => [x.s, x.i]));
          const idxByEnd = new Map(graphemes.map(x => [x.e, x.i + 1]));
          widthBetween = (a, b) =>
            prefixW[idxByEnd.get(b) || 0] - prefixW[idxByStart.get(a) || 0];
        }
        const words = []; const re = /\S+/g; let m;
        while ((m = re.exec(para))) {
          const s0 = offset + m.index, e0 = s0 + m[0].length;
          words.push({ s: s0, e: e0, w: widthBetween(s0, e0) });
        }
        let line = null;
        const flush = () => { if (line) { out.push({ text: src.slice(line.s, line.e), start: line.s, end: line.e }); line = null; } };
        for (const wd of words) {
          if (wd.w > widthOf()) { // hard-split overlong word by grapheme
            flush();
            let chunk = null;
            const flushChunk = () => { if (chunk) {
              out.push({ text: src.slice(chunk.s, chunk.e),
                start: chunk.s, end: chunk.e }); chunk = null; } };
            const pieces = graphemes || Array.from(
              { length: wd.e - wd.s }, (_, k) =>
                ({ s: wd.s + k, e: wd.s + k + 1, w: 1 }));
            for (const gr of pieces) {
              if (gr.s < wd.s || gr.e > wd.e) continue;
              if (chunk && chunk.w + gr.w > widthOf() && chunk.w > 0)
                flushChunk();
              if (!chunk) chunk = { s: gr.s, e: gr.e, w: gr.w };
              else { chunk.e = gr.e; chunk.w += gr.w; }
            }
            flushChunk();
            continue;
          }
          if (!line) line = { s: wd.s, e: wd.e };
          else if (widthBetween(line.s, wd.e) <= widthOf()) line.e = wd.e;
          else { flush(); line = { s: wd.s, e: wd.e }; }
        }
        flush();
      }
      offset += para.length + 1;
    }
    return out.length ? out : [{ text: '', start: 0, end: 0 }];
  }
  // FD SpaceBefore in lines (scene/shot 2, action/character/transition 1,
  // parenthetical/dialogue 0), dropped at the top of a page.
  const spacingBefore = kind => SPACE_BEFORE[kind] != null ? SPACE_BEFORE[kind] : 1;
  /* Sentence end for dialogue MORE splits: abbreviations and initials
     ('Mr.', 'Dr.', 'V.O.', 'e.g.', 'A.') are not sentence ends, so a
     split never lands right after them when a real boundary fits. */
  const isSentenceEndLine = text => {
    const t = String(text || '').trim().replace(/["'”’)]+$/, '');
    if (/[!?…]$/.test(t)) return true;
    if (!/\.$/.test(t)) return false;
    if (/\.{3}$/.test(t)) return true; // ellipsis
    const last = (t.match(/([\p{L}]+(?:\.[\p{L}]+)*)\.$/u) || [])[1] || '';
    const folded = foldText(last).replace(/\./g, '');
    if (folded.length <= 1) return false; // initial
    return !['mr','mrs','ms','dr','st','prof','sr','jr','vs','eg','ie',
      'vo','os','oc','approx','dept','fig','no','vol','pp','etc']
      .includes(folded);
  };
  function paginate(blocks, opts) {
    opts = opts || {};
    const capacity = PAGE_LINES[opts.pageSize] || PAGE_LINES.Letter;
    const pages = [[]]; let used = 0;
    const remaining = () => capacity - used;
    const newPage = () => { pages.push([]); used = 0; };
    const seg = (b, lines, part, extra) => Object.assign({ blockId: b.id, kind: b.kind,
      text: lines.map(l => l.text).join('\n'), lines: lines.length,
      start: lines[0].start, end: lines[lines.length - 1].end, part: part || 'full' }, extra || {});
    function placeLines(b, lines, speaker) {
      // Place a (possibly long) block, splitting across pages. Dialogue splits
      // prefer sentence boundaries and get (MORE) / NAME (CONT'D) markers.
      if (!lines.length) {
        // stripNotes note-only/empty block: zero printed lines, but
        // keep a seg so pageOfBlock/comments still anchor to a page.
        pages[pages.length - 1].push({ blockId: b.id, kind: b.kind,
          text: '', lines: 0, start: 0, end: 0, part: 'full' });
        return;
      }
      let rest = lines, first = true;
      while (rest.length) {
        const sp = (first && used > 0) ? spacingBefore(b.kind) : 0;
        const need = rest.length + sp;
        if (need <= remaining()) {
          pages[pages.length - 1].push(seg(b, rest, first ? 'full' : 'last'));
          used += need; return;
        }
        if (b.kind === 'dialogue') {
          const fit = remaining() - sp - 1; // reserve (MORE) line
          if (fit < 1) { newPage(); continue; }
          let take = Math.min(fit, rest.length - 1);
          for (let k = take; k >= 1; k--) // largest sentence-ending split that fits
            if (isSentenceEndLine(rest[k - 1].text)) { take = k; break; }
          if (rest.length - take === 1 && take > 2) take--; // widow control
          pages[pages.length - 1].push(seg(b, rest.slice(0, take), first ? 'first' : 'middle', { more: true }));
          used += sp + take + 1; // incl. (MORE) line; newPage resets below
          rest = rest.slice(take); first = false; newPage();
          const cue = (speaker || 'SPEAKER') + " (CONT'D)";
          pages[pages.length - 1].push({ blockId: b.id + ':contd', kind: 'contdCue', text: cue,
            lines: 1, start: rest[0].start, end: rest[0].start, part: 'cue', forBlock: b.id });
          used += 1;
          continue;
        }
        let take = remaining() - sp;
        if (take < 1) { newPage(); continue; }
        if (rest.length - take === 1 && take > 2) take--; // widow control
        take = Math.min(take, rest.length);
        pages[pages.length - 1].push(seg(b, rest.slice(0, take), first ? 'first' : 'middle'));
        rest = rest.slice(take); first = false; newPage();
      }
    }
    // Cache wrapped lines per block: orphan/keep-with-next checks re-ask for
    // the same blocks, and a 360-scene script must repaginate in <50ms.
    const linesCache = new Map();
    const linesOf = b => {
      let lines = linesCache.get(b);
      if (!lines) {
        // opts.stripNotes (print/PDF/page counts): private [[notes]]
        // are removed before wrapping so they can neither leak into
        // a later segment nor inflate pagination. The editor path
        // (no stripNotes) keeps full text + original offsets.
        const text = opts.stripNotes ? printableText(b.text) : b.text;
        if (opts.stripNotes && !String(text || '').trim()) lines = [];
        else lines = b.dual ? wrapLines(text, DUAL_WIDTH[b.kind] || 60)
          : wrapLines(text, WIDTH[b.kind] || 60, FIRST_WIDTH[b.kind]);
        linesCache.set(b, lines);
      }
      return lines;
    };
    let lastSpeaker = null;
    blocks = blocks || [];
    /* Speaker for (CONT'D) cues keeps a voice extension: a split
       'ANA (V.O.)' speech continues as "ANA (V.O.) (CONT'D)", not
       plain ANA. A trailing (CONT'D) itself is not doubled. */
    const speakerOf = b => {
      const raw = canonText(opts.stripNotes
        ? printableText(b.text) : (b.text || '')).trim();
      const exts = [...raw.matchAll(/\(([^)]*)\)\s*(?=(?:\([^)]*\)\s*)*$)/g)]
        .map(m => m[1].trim().toUpperCase());
      const voiceExt = exts.find(e =>
        ['V.O.','O.S.','O.C.','PRE-LAP','ON SCREEN'].includes(e));
      const name = raw.replace(/(\s*\([^)]*\))+\s*$/, '')
        .trim().toUpperCase();
      return voiceExt ? name + ' (' + voiceExt + ')' : name;
    };
    // Place a dual group, chunking across pages when taller than a page.
    // Orphan right-only groups render as a right column (never dropped).
    const placeDual = (left, right) => {
      const mkSide = arr => {
        let speaker = null;
        return arr.map(b => {
          if (b.kind === 'character') speaker = speakerOf(b);
          return { b, lines: linesOf(b), at: 0, speaker, emitted: false };
        });
      };
      const sides = [mkSide(left), mkSide(right)];
      const sideLeft = side => side.reduce((a, x) => a + (x.lines.length - x.at), 0);
      const emptySeg = b => ({ blockId: b.id, kind: b.kind, text: '',
        lines: 0, start: 0, end: 0, part: 'full' });
      if (!sides.some(side => sideLeft(side) > 0)) {
        // All note-only/empty (stripNotes): zero height, segs kept
        // for pageOfBlock/comment anchoring.
        pages[pages.length - 1].push({
          blockId: (left[0] || right[0]).id, kind: 'dualGroup', text: '',
          lines: 0, start: 0, end: 0, part: 'full',
          left: left.map(emptySeg), right: right.map(emptySeg) });
        const lastChar0 = [...left, ...right]
          .filter(b => b.kind === 'character').pop();
        if (lastChar0) lastSpeaker = speakerOf(lastChar0);
        return;
      }
      let firstChunk = true;
      while (sides.some(side => sideLeft(side) > 0)) {
        const sp = used > 0 ? 1 : 0;
        let avail = remaining() - sp;
        if (avail < 1) { newPage(); continue; }
        const cols = sides.map(side => {
          const segs = []; let budget = avail;
          // Continuation cue when a speech carries over a page break.
          const head = side.find(x => x.at < x.lines.length);
          if (!firstChunk && head && head.b.kind === 'dialogue' && head.speaker &&
              budget > 1) {
            segs.push({ blockId: head.b.id + ':contd', kind: 'character',
              text: head.speaker + " (CONT'D)", lines: 1,
              start: head.lines[head.at].start, end: head.lines[head.at].start,
              part: 'cue', forBlock: head.b.id });
            budget -= 1;
          }
          for (const item of side) {
            if (firstChunk && !item.lines.length) {
              segs.push(emptySeg(item.b)); continue;
            }
            if (budget <= 0) break;
            if (item.at >= item.lines.length) continue;
            const leftLines = item.lines.length - item.at;
            // Don't strand a cue/parenthetical at the chunk bottom.
            if ((item.b.kind === 'character' || item.b.kind === 'parenthetical') &&
                leftLines <= budget && budget - leftLines === 0 &&
                sideLeft(side) > leftLines && segs.length) break;
            const take = Math.min(budget, leftLines);
            const part = item.at === 0
              ? (take === leftLines ? 'full' : 'first')
              : (take === leftLines ? 'last' : 'middle');
            segs.push(seg(item.b, item.lines.slice(item.at, item.at + take), part));
            item.at += take; item.emitted = true; budget -= take;
          }
          return segs;
        });
        /* Dual (MORE): a column whose dialogue continues on the next
           page gets a (MORE) line at the chunk bottom (reserving the
           line by handing one dialogue line back when the column is
           full), pairing with the (CONT'D) cue on the next chunk. */
        sides.forEach((side, si) => {
          const continuing = side.find(x => x.b.kind === 'dialogue' &&
            x.at < x.lines.length && x.emitted);
          if (!continuing) return;
          const col = cols[si];
          let colH = col.reduce((a, x) => a + x.lines, 0);
          if (colH >= avail) {
            for (let k = col.length - 1; k >= 0; k--) {
              const sg = col[k];
              if (sg.kind !== 'dialogue' || sg.lines < 1) continue;
              const item = side.find(x => x.b.id === sg.blockId);
              if (!item || sg.lines < 2 && colH <= 1) break;
              sg.lines -= 1; colH -= 1; item.at -= 1;
              sg.text = sg.text.split('\n').slice(0, sg.lines).join('\n');
              sg.part = sg.part === 'full' ? 'first' : sg.part;
              if (!sg.lines) col.splice(k, 1);
              break;
            }
          }
          if (colH < avail || col.some(x => x.kind === 'dialogue'))
            col.push({ blockId: continuing.b.id + ':more', kind: 'more',
              text: '(MORE)', lines: 1, start: 0, end: 0, part: 'more',
              forBlock: continuing.b.id });
        });
        const height = Math.max(1,
          cols[0].reduce((a, x) => a + x.lines, 0),
          cols[1].reduce((a, x) => a + x.lines, 0));
        if (!cols[0].length && !cols[1].length) { newPage(); continue; }
        const firstId = (left[0] || right[0]).id;
        pages[pages.length - 1].push({ blockId: firstId, kind: 'dualGroup',
          text: '', lines: height, start: 0, end: 0,
          part: firstChunk ? 'full' : 'last', left: cols[0], right: cols[1] });
        used += sp + height;
        firstChunk = false;
        if (sides.some(side => sideLeft(side) > 0)) newPage();
      }
      const lastChar = [...left, ...right].filter(b => b.kind === 'character').pop();
      if (lastChar) lastSpeaker = speakerOf(lastChar);
    };
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.sub === 'boneyard') continue; // non-printing
      if (b.sub === 'pageBreak') {
        pages[pages.length - 1].push({ blockId: b.id, kind: 'pageBreak',
          text: '', lines: 0, start: 0, end: 0, part: 'full' });
        newPage(); lastSpeaker = null; continue;
      }
      if (b.dual === 'left' || b.dual === 'right') {
        const left = [], right = [];
        while (i < blocks.length && blocks[i].dual === 'left') left.push(blocks[i++]);
        while (i < blocks.length && blocks[i].dual === 'right') right.push(blocks[i++]);
        i--;
        const sideH = arr => arr.reduce((a, x) => a + linesOf(x).length, 0);
        const height = Math.max(sideH(left), sideH(right), 1);
        // Keep the whole group together when it fits on one page.
        if (used > 0 && height + 1 > remaining() && height <= capacity) newPage();
        placeDual(left, right);
        continue;
      }
      const lines = linesOf(b);
      if (b.kind === 'sceneHeading' || b.kind === 'section') {
        // Reserve heading + cue (+parenthetical) + >=1 dialogue line (5),
        // or heading + 2 lines of whatever follows.
        let need = spacingBefore(b.kind) + lines.length;
        let j = i + 1;
        if (blocks[j] && (blocks[j].kind === 'character' || blocks[j].dual)) {
          while (blocks[j] && (blocks[j].kind === 'character' ||
                 blocks[j].kind === 'parenthetical')) {
            need += spacingBefore(blocks[j].kind) + linesOf(blocks[j]).length; j++;
          }
          if (blocks[j] && blocks[j].kind === 'dialogue') need += 1;
        } else if (blocks[j]) {
          need += spacingBefore(blocks[j].kind) + Math.min(2, linesOf(blocks[j]).length);
        }
        if (used > 0 && need > remaining()) newPage();
        placeLines(b, lines); lastSpeaker = null; continue;
      }
      if (b.kind === 'character') {
        lastSpeaker = speakerOf(b);
        let need = spacingBefore(b.kind) + lines.length;
        let j = i + 1;
        if (blocks[j] && blocks[j].kind === 'parenthetical') { need += linesOf(blocks[j]).length; j++; }
        if (blocks[j] && blocks[j].kind === 'dialogue') need += 1;
        if (used > 0 && need > remaining()) newPage();
        placeLines(b, lines); continue;
      }
      placeLines(b, lines, lastSpeaker);
    }
    const pageOfBlock = Object.create(null);
    pages.forEach((items, pi) => items.forEach(it => {
      if (it.kind === 'dualGroup') [...it.left, ...it.right].forEach(s => { if (!Object.prototype.hasOwnProperty.call(pageOfBlock, s.blockId)) pageOfBlock[s.blockId] = pi + 1; });
      else if (it.kind !== 'contdCue' && !Object.prototype.hasOwnProperty.call(pageOfBlock, it.blockId)) pageOfBlock[it.blockId] = pi + 1;
    }));
    return { pages, pageCount: pages.length, capacity, pageOfBlock };
  }

  /* ================= P2: auto (CONT'D) ================= */
  const baseSpeaker = t => canonText(t)
    .replace(/(\s*\([^)]*\))+\s*$/, '').trim().toUpperCase();
  function applyAutoContd(blocks, enabled) {
    const changed = [];
    let lastSpeaker = null, gap = [];
    for (const b of blocks) {
      if (b.kind === 'character') {
        const name = baseSpeaker(b.text);
        const gapLines = gap.reduce((a, x) => a + wrapLines(x.text, WIDTH[x.kind] || 60).length, 0);
        const qualifies = enabled && name && lastSpeaker === name && gap.length >= 1 && gapLines <= 4 && !b.contdOptOut;
        const has = /\(CONT'D\)\s*$/i.test(b.text.trim());
        const hasExtension = /\([^)]*\)\s*$/.test(b.text.trim());
        if (qualifies && !has && !hasExtension) { b.text = b.text.trim() + " (CONT'D)"; b.autoContd = true; changed.push(b.id); }
        else if (b.autoContd && (!qualifies || !enabled) && has) {
          b.text = b.text.replace(/\s*\(CONT'D\)\s*$/i, ''); delete b.autoContd; changed.push(b.id);
        }
        lastSpeaker = name; gap = [];
      } else if (b.kind === 'dialogue' || b.kind === 'parenthetical') { /* same speech */ }
      else if (b.kind === 'sceneHeading' || b.kind === 'transition' || b.kind === 'section') { lastSpeaker = null; gap = []; }
      else gap.push(b);
    }
    return changed;
  }

  /* ================= P2: find & replace (regex / case) ================= */
  function makeSearchRegex(query, opts) {
    opts = opts || {};
    const src = opts.regex ? String(query) : String(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return new RegExp(src, 'g' + (opts.caseSensitive ? '' : 'i')); }
    catch (e) { throw new Error('Invalid regular expression: ' + e.message); }
  }
  /* Folded literal search: query 'stefan' / 'ȘTEFAN' (NFC, NFD or
     cedilla spelling) all match 'Ștefan' in the text. The fold drops
     combining marks, so match indices are mapped back through a
     per-folded-char index table to original UTF-16 offsets. Regex
     mode is untouched (the pattern is the user's own). */
  const foldWithMap = text => {
    let folded = ''; const map = [];
    let at = 0;
    for (const ch of String(text == null ? '' : text)) {
      const f = foldText(ch);
      // One map entry per UTF-16 code unit of folded text: indexOf
      // reports UTF-16 offsets, so an astral char (emoji, 2 units)
      // pushing a single entry shifted every later match and
      // replace corrupted the text around it.
      for (let i = 0; i < f.length; i++) map.push(at);
      folded += f;
      at += ch.length;
    }
    map.push(at);
    return { folded, map };
  };
  function findMatches(blocks, query, opts) {
    if (!query) return [];
    opts = opts || {};
    const out = [];
    if (!opts.regex) {
      const needle = opts.caseSensitive
        ? canonText(query).normalize('NFD').replace(/\p{M}/gu, '')
        : foldText(query);
      if (!needle) return [];
      (blocks || []).forEach((b, bi) => {
        const { folded, map } = foldWithMap(b.text);
        // Case-sensitive mode still folds diacritics for locating,
        // then verifies case on the original slice below.
        let from = 0;
        for (;;) {
          const at = folded.indexOf(needle.toLowerCase(), from);
          if (at < 0) break;
          const start = map[at];
          let end = map[at + needle.length] != null
            ? map[at + needle.length] : String(b.text).length;
          // Extend over trailing combining marks of the last grapheme.
          while (end < String(b.text).length &&
              /\p{M}/u.test(String(b.text)[end])) end++;
          const text = String(b.text).slice(start, end);
          if (!opts.caseSensitive ||
              foldText(text) === foldText(query) &&
              text.replace(/\p{M}/gu, '') ===
                canonText(query).replace(/\p{M}/gu, ''))
            out.push({ blockIndex: bi, blockId: b.id, start, end, text });
          from = at + Math.max(1, needle.length);
        }
      });
      return out;
    }
    const re = makeSearchRegex(query, opts);
    (blocks || []).forEach((b, bi) => { let m; re.lastIndex = 0;
      while ((m = re.exec(b.text))) { out.push({ blockIndex: bi, blockId: b.id, start: m.index, end: m.index + m[0].length, text: m[0] });
        if (m[0].length === 0) re.lastIndex++; } });
    return out;
  }
  function replaceInBlocks(blocks, query, replacement, opts) {
    if (!query) return { count: 0, blocks };
    opts = opts || {};
    if (!opts.regex) {
      const matches = findMatches(blocks, query, opts);
      if (!matches.length) return { count: 0, blocks };
      const byBlock = new Map();
      for (const m of matches) {
        if (!byBlock.has(m.blockIndex)) byBlock.set(m.blockIndex, []);
        byBlock.get(m.blockIndex).push(m);
      }
      const out = blocks.map((b, bi) => {
        const ms = byBlock.get(bi);
        if (!ms) return b;
        let text = '', at = 0;
        for (const m of ms) {
          text += String(b.text).slice(at, m.start) + String(replacement);
          at = m.end;
        }
        return Object.assign({}, b, { text: text + String(b.text).slice(at) });
      });
      return { count: matches.length, blocks: out };
    }
    const re = makeSearchRegex(query, opts); let count = 0;
    const out = blocks.map(b => { re.lastIndex = 0;
      const hits = b.text.match(re); if (!hits) return b;
      count += hits.length; re.lastIndex = 0;
      return Object.assign({}, b, { text: b.text.replace(re, String(replacement)) }); });
    return { count, blocks: out };
  }

  /* ================= P2: visual diff ================= */
  function wordDiff(a, b) {
    const A = String(a || '').split(/(\s+)/).filter(x => x !== '');
    const B = String(b || '').split(/(\s+)/).filter(x => x !== '');
    if (A.length > 400 || B.length > 400) return [{ type: 'removed', text: a }, { type: 'added', text: b }];
    const dp = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    const push = (type, text) => { const last = out[out.length - 1];
      if (last && last.type === type) last.text += text; else out.push({ type, text }); };
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) { push('same', A[i]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { push('removed', A[i]); i++; }
      else { push('added', B[j]); j++; }
    }
    while (i < A.length) push('removed', A[i++]);
    while (j < B.length) push('added', B[j++]);
    return out;
  }
  function diffBlocks(oldBlocks, newBlocks) {
    // Sub/dual/sceneNumber are identity: summary->synopsis (same
    // text) is a modification, not 'same'.
    const key = b => b.kind + '\u0000' + (b.sub || '') + '\u0000' +
      (b.dual || '') + '\u0000' + (b.sceneNumber || '') + '\u0000' +
      b.text.trim();
    const A = oldBlocks, B = newBlocks;
    // Precompute keys once: the DP inner loop compared key(A[i])===key(B[j])
    // by rebuilding both strings (incl. trim of long text) per cell.
    const keysA = A.map(key), keysB = B.map(key);
    if (A.length * B.length > 4000000) { // huge scripts: set-based fallback, still honest
      const inB = new Set(keysB), inA = new Set(keysA);
      return [...A.filter((b, i) => !inB.has(keysA[i])).map(b => ({ type: 'removed', oldBlock: b })),
              ...B.filter((b, i) => !inA.has(keysB[i])).map(b => ({ type: 'added', newBlock: b }))];
    }
    const dp = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = keysA[i] === keysB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const raw = []; let i = 0, j = 0;
    while (i < A.length && j < B.length) {
      if (keysA[i] === keysB[j]) { raw.push({ type: 'same', oldBlock: A[i], newBlock: B[j] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { raw.push({ type: 'removed', oldBlock: A[i] }); i++; }
      else { raw.push({ type: 'added', newBlock: B[j] }); j++; }
    }
    while (i < A.length) raw.push({ type: 'removed', oldBlock: A[i++] });
    while (j < B.length) raw.push({ type: 'added', newBlock: B[j++] });
    const out = [];
    for (let k = 0; k < raw.length; k++) {
      const cur = raw[k], nxt = raw[k + 1];
      if (cur.type === 'removed' && nxt && nxt.type === 'added' && cur.oldBlock.kind === nxt.newBlock.kind) {
        out.push({ type: 'modified', oldBlock: cur.oldBlock, newBlock: nxt.newBlock,
          wordDiff: wordDiff(cur.oldBlock.text, nxt.newBlock.text) }); k++;
      } else out.push(cur);
    }
    return out;
  }

  /* ================= P2: bible, presence, dictionary ================= */
  const CHAR_PROFILE = () => ({ age: '', bio: '', objective: '', flaw: '', actor: '', notes: '', gender: '', pronouns: '' });
  const LOC_PROFILE = () => ({ description: '', technical: '', notes: '' });
  function locationName(heading) {
    const m = String(heading || '').toUpperCase().match(/^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.|EXT\.)\s*(.*)$/);
    return ((m ? m[1] : String(heading || '').toUpperCase()).split(/\s+-\s+/)[0] || '').trim();
  }
  function extractBible(blocks, existing) {
    const bible = { characters: {}, locations: {} };
    const ex = existing || {};
    const copyProfile = (make, v) => { const out = make();
      if (v && typeof v === 'object')
        for (const f of Object.keys(out)) if (typeof v[f] === 'string') out[f] = v[f];
      return out; };
    for (const [k, v] of Object.entries(ex.characters || {}))
      if (k !== '__proto__') bible.characters[k] = copyProfile(CHAR_PROFILE, v);
    for (const [k, v] of Object.entries(ex.locations || {}))
      if (k !== '__proto__') bible.locations[k] = copyProfile(LOC_PROFILE, v);
    const scriptChars = [], scriptLocs = [];
    for (const b of blocks || []) {
      if (b.kind === 'character') { const n = baseSpeaker(b.text);
        if (n && !scriptChars.includes(n)) scriptChars.push(n); }
      if (b.kind === 'sceneHeading') { const n = canonText(locationName(b.text));
        if (n && !scriptLocs.includes(n)) scriptLocs.push(n); }
    }
    /* Rename migration: a profile keyed by a name no longer in the
       script (orphan) must follow the character when the cue is
       renamed, instead of stranding the filled profile under the old
       name and minting a blank one. Folded-equal keys (NFC/cedilla
       respelling) always migrate. Otherwise migrate only the
       unambiguous case: exactly one filled orphan and exactly one
       new name, and the names are recognisably related (shared token,
       prefix, or small edit distance) — an unrelated new character
       must not inherit a deleted character's biography. */
    const migrate = (store, scriptNames) => {
      const byFold = new Map();
      for (const k of Object.keys(store)) byFold.set(foldText(k), k);
      for (const name of scriptNames) {
        const old = byFold.get(foldText(name));
        if (old && old !== name && !store[name]) {
          store[name] = store[old]; delete store[old];
          byFold.set(foldText(name), name);
        }
      }
      const orphans = Object.keys(store).filter(k =>
        !scriptNames.some(n => foldText(n) === foldText(k)) &&
        Object.values(store[k]).some(v => String(v || '').trim()));
      const fresh = scriptNames.filter(n => !store[n]);
      if (orphans.length === 1 && fresh.length === 1) {
        const a = foldText(orphans[0]), b = foldText(fresh[0]);
        const tokensA = new Set(a.split(/\s+/)), tokensB = b.split(/\s+/);
        let related = tokensB.some(t => tokensA.has(t)) ||
          a.startsWith(b) || b.startsWith(a);
        if (!related && Math.abs(a.length - b.length) <= 2) {
          // bounded Levenshtein (names are short)
          const dp = Array.from({ length: a.length + 1 },
            (_, i) => [i, ...Array(b.length).fill(0)]);
          for (let j = 1; j <= b.length; j++) dp[0][j] = j;
          for (let i = 1; i <= a.length; i++)
            for (let j = 1; j <= b.length; j++)
              dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
          related = dp[a.length][b.length] <= 2;
        }
        if (related) {
          store[fresh[0]] = store[orphans[0]];
          delete store[orphans[0]];
        }
      }
    };
    migrate(bible.characters, scriptChars);
    migrate(bible.locations, scriptLocs);
    for (const n of scriptChars)
      if (!bible.characters[n]) bible.characters[n] = CHAR_PROFILE();
    for (const n of scriptLocs)
      if (!bible.locations[n]) bible.locations[n] = LOC_PROFILE();
    return bible;
  }
  function characterDialogue(blocks, name) {
    const target = baseSpeaker(name); const out = []; let scene = null, speaker = null;
    for (const b of blocks) {
      if (b.kind === 'sceneHeading') { scene = b.text; speaker = null; }
      else if (b.kind === 'character') speaker = baseSpeaker(b.text);
      else if (b.kind === 'dialogue' && speaker === target) out.push({ scene: scene || '', text: b.text });
    }
    return out;
  }
  function presenceGrid(blocks) {
    const sc = scenesOf(blocks);
    const counts = new Map();
    const sceneSets = sc.map(s => new Set(s.characters));
    for (const set of sceneSets)
      for (const c of set) counts.set(c, (counts.get(c) || 0) + 1);
    const chars = [...counts.keys()]
      .sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
    return { characters: chars, scenes: sc.map(s => ({ index: s.index, heading: s.heading, id: s.id })),
      matrix: chars.map(c => sceneSets.map(set => set.has(c))) };
  }
  const normalizeWord = w => String(w || '').trim().toLowerCase();
  function addDictionaryWord(dict, word) {
    const w = normalizeWord(word); const out = [...new Set((dict || []).map(normalizeWord).filter(Boolean))];
    if (w && !out.includes(w)) out.push(w);
    return out.sort();
  }

  /* ================= P3: page / scene locking ================= */
  const REVISION_TINTS = { White:'#ffffff', Blue:'#dbeafe', Pink:'#fce7f3', Yellow:'#fef9c3',
    Green:'#dcfce7', Goldenrod:'#fde68a', Buff:'#f3e5c3', Salmon:'#ffe0d6', Cherry:'#ffd9e2',
    Tan:'#f1e3c8',
    '2nd White':'#ffffff', '2nd Blue':'#dbeafe', '2nd Pink':'#fce7f3', '2nd Yellow':'#fef9c3',
    '2nd Green':'#dcfce7', '2nd Goldenrod':'#fde68a', '2nd Buff':'#f3e5c3',
    '2nd Salmon':'#ffe0d6', '2nd Cherry':'#ffd9e2', '2nd Tan':'#f1e3c8' };
  // 0->A ... 25->Z, 26->AA, 27->AB (same scheme as shotLabel suffixes)
  function alphaSuffix(i) { let s = ''; i = Math.max(0, i | 0);
    do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
    return s; }
  const nowISO = () => new Date().toISOString();
  const authorOf = state => String((state && state.settings && state.settings.authorName) ||
    (state && state.author) || '');
  const metaOf = (state, id) => (state && state.sceneMeta &&
      hasOwn(state.sceneMeta, id) && state.sceneMeta[id]) ||
    { synopsis:'', color:'#f07818', status:'Draft', threads:[], omitted:false };
  function cloneState(state) {
    try { return JSON.parse(JSON.stringify(state || {})); }
    catch (e) { const c = Object.assign({}, state);
      c.blocks = (state.blocks || []).map(b => Object.assign({}, b));
      c.changes = (state.changes || []).map(x => Object.assign({}, x));
      c.comments = (state.comments || []).map(x => Object.assign({}, x)); return c; }
  }
  const TOD_WORDS = ['DAY','NIGHT','MORNING','EVENING','AFTERNOON','DUSK','DAWN','CONTINUOUS',
    'LATER','SAME','ZI','NOAPTE','DIMINEAȚĂ','DIMINEATA','SEARĂ','SEARA','AMIAZĂ','AMIAZA'];
  function parseSlug(heading) {
    const h = String(heading || '').trim();
    const m = h.match(/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.|EXT\.)\s*(.*)$/i);
    let intExt = '';
    if (m) { const p = m[1].toUpperCase().replace(/\./g, '');
      intExt = (p === 'INT/EXT' || p === 'EXT/INT' || p === 'I/E') ? 'INT/EXT' : p; }
    const rest = m ? m[2] : h;
    const parts = rest.split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
    let dayNight = '', location = rest.trim();
    if (parts.length > 1 && TOD_WORDS.includes(parts[parts.length - 1].toUpperCase())) {
      dayNight = parts[parts.length - 1].toUpperCase();
      location = parts.slice(0, -1).join(' - ');
    }
    return { intExt, location: location.toUpperCase(), dayNight };
  }
  function lockPages(blocks, opts) {
    opts = opts || {};
    const p = paginate(blocks || [], opts);
    const anchors = p.pages.map(items => {
      for (const it of items) if (it.kind !== 'contdCue' && it.blockId) return it.blockId;
      return '';
    });
    return { locked:true, at: opts.at || nowISO(), total:p.pageCount,
      blockPage:Object.assign({}, p.pageOfBlock), anchors };
  }
  function lockedPagination(blocks, pageLock, opts) {
    opts = opts || {};
    const lock = (pageLock && pageLock.pages && typeof pageLock.pages === 'object')
      ? pageLock.pages : (pageLock || {});
    const p = paginate(blocks || [], opts);
    const pageBlockIds = p.pages.map(items => {
      const ids = [];
      for (const it of items) {
        if (it.kind === 'dualGroup') [...(it.left || []), ...(it.right || [])].forEach(s => ids.push(s.blockId));
        else if (it.kind !== 'contdCue') ids.push(it.blockId);
      }
      return ids;
    });
    let labels, omitted = [];
    const lockTotal = Math.min(10000, Math.max(0, Math.trunc(Number(lock.total) || 0)));
    if (!lock.locked || !lockTotal) {
      labels = p.pages.map((_, i) => String(i + 1));
    } else {
      const blockPage = lock.blockPage || {}, anchors = lock.anchors || [];
      const lockedPageOf = id => {
        if (!hasOwn(blockPage, id)) return 0;
        const n = Math.trunc(Number(blockPage[id]) || 0);
        return n >= 1 && n <= 10000 ? n : 0;
      };
      const anchorPageOf = Object.create(null); // blockId -> locked page k
      anchors.forEach((id, i) => { if (id) anchorPageOf[id] = i + 1; });
      // base number each page is associated with (anchor k, else earliest locked block's k, else null)
      const pageBase = pageBlockIds.map(ids => {
        for (const id of ids) if (anchorPageOf[id]) return { base:anchorPageOf[id], anchor:true };
        for (const id of ids) if (lockedPageOf(id)) return { base:lockedPageOf(id), anchor:false };
        return { base:null, anchor:false };
      });
      const counters = Object.create(null); // base -> next suffix index
      const nextSuffix = base => { const i = counters[base] || 0; counters[base] = i + 1; return alphaSuffix(i); };
      labels = new Array(p.pages.length).fill(null);
      const bases = new Array(p.pages.length).fill(null);
      let prevBase = null;
      for (let i = 0; i < p.pages.length; i++) {
        const pb = pageBase[i];
        if (pb.anchor && labels.indexOf(String(pb.base)) === -1) {
          labels[i] = String(pb.base); bases[i] = pb.base;
        } else if (pb.base != null) {
          labels[i] = pb.base + nextSuffix(pb.base); bases[i] = pb.base;
        } else {
          // page of only-new blocks: suffix of previous base, else of next base
          let base = prevBase;
          if (base == null) for (let j = i + 1; j < p.pages.length; j++)
            if (pageBase[j].base != null) { base = pageBase[j].base; break; }
          if (base == null) base = 1;
          labels[i] = base + nextSuffix(base); bases[i] = base;
        }
        prevBase = bases[i];
      }
      // Guarantee unique page labels even with corrupt/duplicate lock data.
      const seenLabels = new Set();
      labels = labels.map(l => {
        if (!seenLabels.has(l)) { seenLabels.add(l); return l; }
        let n = 0, cand;
        do { cand = l + alphaSuffix(n++); } while (seenLabels.has(cand));
        seenLabels.add(cand); return cand;
      });
      const surviving = new Set();
      (blocks || []).forEach(b => { if (lockedPageOf(b.id)) surviving.add(lockedPageOf(b.id)); });
      anchors.forEach((id, i) => {
        if (id && (blocks || []).some(b => b.id === id)) surviving.add(i + 1);
      });
      for (let k = 1; k <= lockTotal; k++) if (!surviving.has(k)) {
        let afterPageIndex = -1;
        bases.forEach((base, i) => { if (base != null && base < k) afterPageIndex = i; });
        omitted.push({ label:String(k), afterPageIndex });
      }
    }
    const labelOfBlock = Object.create(null);
    pageBlockIds.forEach((ids, i) => ids.forEach(id => { if (!Object.prototype.hasOwnProperty.call(labelOfBlock, id)) labelOfBlock[id] = labels[i]; }));
    return { pages:p.pages, labels, omitted, pageCount:p.pageCount, capacity:p.capacity,
      pageOfBlock:p.pageOfBlock, labelOfBlock };
  }
  function lockScenes(blocks, opts) {
    opts = opts || {};
    const sc = scenesOf(blocks || []); const numbers = {};
    sc.forEach(s => { numbers[s.id] = s.index; });
    return { locked:true, at: opts.at || nowISO(), total:sc.length, numbers };
  }
  function sceneLabels(blocks, sceneLock) {
    const lock = (sceneLock && sceneLock.scenes && typeof sceneLock.scenes === 'object')
      ? sceneLock.scenes : (sceneLock || {});
    const sc = scenesOf(blocks || []);
    const labels = Object.create(null); let omitted = [];
    const lockTotal = Math.min(10000, Math.max(0, Math.trunc(Number(lock.total) || 0)));
    if (!lock.locked || !lockTotal) {
      sc.forEach(s => { labels[s.id] = String(s.index); });
    } else {
      const numbers = lock.numbers || {};
      const counters = Object.create(null);
      const nextSuffix = base => { const i = counters[base] || 0;
        counters[base] = i + 1; return alphaSuffix(i); };
      const usedLabels = new Set();
      const claim = label => {
        if (!usedLabels.has(label)) { usedLabels.add(label); return label; }
        let n = 0, cand;
        do { cand = label + alphaSuffix(n++); } while (usedLabels.has(cand));
        usedLabels.add(cand); return cand;
      };
      let prevKnown = null;
      sc.forEach((s, i) => {
        const known = hasOwn(numbers, s.id)
          ? Math.trunc(Number(numbers[s.id]) || 0) : 0;
        if (known >= 1 && known <= 10000) {
          labels[s.id] = claim(String(known)); prevKnown = known;
        } else {
          let base = prevKnown;
          if (base == null) for (let j = i + 1; j < sc.length; j++) {
            const n = hasOwn(numbers, sc[j].id)
              ? Math.trunc(Number(numbers[sc[j].id]) || 0) : 0;
            if (n >= 1) { base = n; break; }
          }
          // All locked scenes deleted + new material: suffix the last locked
          // number so new labels never duplicate the OMITTED labels.
          if (base == null) base = lockTotal;
          labels[s.id] = claim(base + nextSuffix(base));
        }
      });
      const present = new Set(sc.map(s => hasOwn(numbers, s.id)
          ? Math.trunc(Number(numbers[s.id]) || 0) : 0)
        .filter(n => n >= 1));
      for (let k = 1; k <= lockTotal; k++) if (!present.has(k)) {
        let afterSceneId = null;
        sc.forEach(s => { const base = parseInt(labels[s.id], 10);
          if (Number.isFinite(base) && base < k) afterSceneId = s.id; });
        omitted.push({ label: String(k), afterSceneId });
      }
    }
    return { labels, omitted, list: sc.map(s => ({ sceneId: s.id, label: labels[s.id] })) };
  }
  const labelMapFor = state => sceneLabels(state.blocks || [],
    state.lock && state.lock.scenes).labels;

  /* ================= P3: threads / arc ================= */
  function arcMatrix(state) {
    const threads = (state.threads || []).map(t => ({ id:t.id, name:t.name, color:t.color }));
    const labels = labelMapFor(state);
    const scenes = scenesOf(state.blocks || []).map(s => ({ id:s.id, index:s.index,
      heading:s.heading, label:labels[s.id] || String(s.index) }));
    const matrix = threads.map(t => scenes.map(s =>
      (metaOf(state, s.id).threads || []).includes(t.id)));
    return { threads, scenes, matrix };
  }
  function filterScenesByThread(state, threadId) {
    const sc = scenesOf(state.blocks || []);
    if (threadId == null || threadId === '') return sc.map(s => s.id);
    return sc.filter(s => (metaOf(state, s.id).threads || []).includes(threadId)).map(s => s.id);
  }

  /* ================= P3: stripboard / DOOD ================= */
  function stripColorClass(intExt, dayNight) {
    const day = ['DAY','ZI'].includes(dayNight), night = ['NIGHT','NOAPTE'].includes(dayNight);
    if (intExt === 'INT' && day) return 'int-day';
    if (intExt === 'EXT' && day) return 'ext-day';
    if (intExt === 'INT' && night) return 'int-night';
    if (intExt === 'EXT' && night) return 'ext-night';
    return 'other';
  }
  function stripOf(state, s, labels) {
    const slug = parseSlug(s.heading);
    return { sceneId:s.id, label:labels[s.id] || String(s.index), heading:s.heading,
      eighths:s.eighths, formatEighths:formatEighths(s.eighths),
      intExt:slug.intExt, dayNight:slug.dayNight, location:slug.location,
      characters:s.characters.slice(),
      colorClass:stripColorClass(slug.intExt, slug.dayNight) };
  }
  function stripboardData(state) {
    const sc = scenesOf(state.blocks || []); const labels = labelMapFor(state);
    const byId = Object.create(null); sc.forEach(s => { byId[s.id] = s; });
    const placed = new Set();
    const days = ((state.schedule && state.schedule.days) || []).map(d => {
      const strips = (d.sceneIds || []).filter(id => byId[id] && !placed.has(id))
        .map(id => { placed.add(id); return stripOf(state, byId[id], labels); });
      return { id:d.id, label:d.label || '', date:d.date || '', strips,
        totalEighths: strips.reduce((a, x) => a + x.eighths, 0) };
    });
    const unassigned = sc.filter(s => !placed.has(s.id)).map(s => stripOf(state, s, labels));
    return { days, unassigned };
  }
  function moveStrip(schedule, sceneId, toDayId, index) {
    const days = ((schedule && schedule.days) || []).map(d =>
      ({ id:d.id, label:d.label || '', date:d.date || '', sceneIds:(d.sceneIds || []).slice() }));
    if (toDayId != null && !days.some(d => d.id === toDayId))
      return { days }; // unknown day: leave schedule unchanged, never lose the strip
    days.forEach(d => { d.sceneIds = d.sceneIds.filter(id => id !== sceneId); });
    if (toDayId != null) {
      const day = days.find(d => d.id === toDayId);
      let at = (typeof index === 'number' && Number.isFinite(index)) ? Math.trunc(index) : day.sceneIds.length;
      at = Math.max(0, Math.min(day.sceneIds.length, at));
      day.sceneIds.splice(at, 0, sceneId);
    }
    return { days };
  }
  function doodData(state) {
    const board = stripboardData(state);
    const sc = scenesOf(state.blocks || []);
    const countsMap = {};
    sc.forEach(s => s.characters.forEach(c => { countsMap[c] = (countsMap[c] || 0) + 1; }));
    const cast = Object.keys(countsMap).sort((a, b) =>
      countsMap[b] - countsMap[a] || a.localeCompare(b));
    const days = board.days.map((d, i) => d.label || d.date || ('Day ' + (i + 1)));
    const grid = cast.map(c => board.days.map(d =>
      d.strips.some(st => st.characters.includes(c))));
    // Standard DOOD codes: W=work, H=hold (between first/last work day),
    // T=travel (day before first / after last work day), O=off.
    const codes = grid.map(row => {
      const first = row.indexOf(true), last = row.lastIndexOf(true);
      return row.map((work, i) => work ? 'W'
        : (first >= 0 && i > first && i < last) ? 'H'
        : (first >= 0 && (i === first - 1 || i === last + 1)) ? 'T' : 'O');
    });
    const counts = cast.map(c => grid[cast.indexOf(c)].filter(Boolean).length);
    const byName = {}; cast.forEach((c, i) => { byName[c] = counts[i]; });
    const codesByName = {}; cast.forEach((c, i) => { codesByName[c] = codes[i]; });
    return { cast, days, grid, codes, codesByName, counts, byName };
  }

  /* ================= P3: scene report ================= */
  function sceneReport(state, filters) {
    filters = filters || {};
    const labels = labelMapFor(state);
    const threadName = Object.create(null); (state.threads || []).forEach(t => { threadName[t.id] = t.name; });
    const rows = scenesOf(state.blocks || []).map(s => {
      const slug = parseSlug(s.heading); const meta = metaOf(state, s.id);
      return { sceneId:s.id, label:labels[s.id] || String(s.index), heading:s.heading,
        location:slug.location, intExt:slug.intExt, dayNight:slug.dayNight,
        characters:s.characters.slice(),
        threads:(meta.threads || []).map(id => threadName[id] || id),
        threadIds:(meta.threads || []).slice(),
        status:meta.status || 'Draft', eighths:s.eighths,
        formatEighths:formatEighths(s.eighths), synopsis:meta.synopsis || '' };
    });
    const sub = (v, q) => String(v || '').toLowerCase().includes(String(q).toLowerCase());
    return rows.filter(r => {
      if (filters.location && !sub(r.location, filters.location)) return false;
      if (filters.intExt && r.intExt !== String(filters.intExt).toUpperCase().replace(/\./g, '')) return false;
      if (filters.dayNight && !sub(r.dayNight, filters.dayNight)) return false;
      if (filters.character && !r.characters.some(c => c === String(filters.character).toUpperCase())) return false;
      if (filters.threadId && !r.threadIds.includes(filters.threadId)) return false;
      if (filters.status && r.status !== filters.status) return false;
      return true;
    });
  }

  /* ================= P3: readability ================= */
  const STOPWORDS = new Set(('the a an and or but if then else of to in on at for with by from as is are was were be been ' +
    'it its this that these those i you he she we they me him her us them my your his our their mine yours ' +
    'not no yes do does did have has had will would can could should may might must shall ' +
    'şi și cel cea cei cele un o în din la pe cu de să se nu mai este sunt fost era erau eu tu el ea noi voi ei ele ' +
    'meu mea lui lor care ce cum când cand unde pentru prin spre sub peste între intre după dupa înainte inainte').split(/\s+/));
  // Adverb heuristic ONLY: words ending in -ly minus a list of common non-adverbs.
  // It over/under-counts (e.g. "fast", "well" missed); treat as a smell test, not grammar.
  const NON_ADVERBS_LY = new Set(('family only early likely lovely lonely silly ugly holy july italy fly apply reply ' +
    'supply imply ally belly jelly folly assembly anomaly monopoly reply comply rely multiply ally rally tally ' +
    'butterfly dragonfly firefly friendly deadly lively costly orderly scholarly cowardly manly womanly earthly ' +
    'heavenly timely weekly daily monthly yearly hourly').split(/\s+/));
  const wordsOf = t => String(t || '').toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu) || [];
  function readabilityReport(blocks) {
    blocks = blocks || [];
    const longDialogue = []; let speaker = null;
    let actionWords = 0, dialogueWords = 0;
    const wordCounts = Object.create(null), phraseCounts = Object.create(null), adverbExamples = [];
    let adverbCount = 0, proseWords = 0;
    const proseKinds = ['action','dialogue','centered','shot'];
    blocks.forEach(b => {
      if (b.kind === 'character') speaker = baseSpeaker(b.text);
      if (b.kind === 'sceneHeading') speaker = null;
      const clean = stripNotes(b.text);
      if (b.kind === 'action') actionWords += wordsOf(clean).length;
      if (b.kind === 'dialogue') {
        const n = clean.trim() ? clean.trim().split(/\s+/).length : 0;
        dialogueWords += n;
        if (n > 40) longDialogue.push({ blockId:b.id, speaker:speaker || '(unknown)',
          words:n, text:clean });
      }
      if (!proseKinds.includes(b.kind)) return;
      const ws = wordsOf(clean); proseWords += ws.length;
      ws.forEach(w => {
        if (w.length >= 4 && !STOPWORDS.has(w)) wordCounts[w] = (wordCounts[w] || 0) + 1;
        if (w.length > 3 && w.endsWith('ly') && !NON_ADVERBS_LY.has(w)) {
          adverbCount++;
          if (adverbExamples.length < 20) adverbExamples.push({ blockId:b.id, word:w });
        }
      });
      for (let i = 0; i + 2 < ws.length; i++) {
        const ph = ws.slice(i, i + 3);
        if (ph.every(w => STOPWORDS.has(w))) continue;
        const key = ph.join(' ');
        phraseCounts[key] = (phraseCounts[key] || 0) + 1;
      }
    });
    longDialogue.sort((a, b) => b.words - a.words);
    const repeatedWords = Object.entries(wordCounts).filter(([, n]) => n >= 3)
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word)).slice(0, 20);
    const repeatedPhrases = Object.entries(phraseCounts).filter(([, n]) => n >= 2)
      .map(([phrase, count]) => ({ phrase, count }))
      .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase)).slice(0, 20);
    const sc = scenesOf(blocks);
    const sceneWords = sc.map(s => s.blocks.reduce((a, b) => a + wordsOf(stripNotes(b.text)).length, 0));
    const avg = arr => arr.length ? arr.reduce((a, x) => a + x, 0) / arr.length : 0;
    return { longDialogue, repeatedWords, repeatedPhrases,
      adverbs:{ count:adverbCount,
        per1000: proseWords ? Math.round(adverbCount / proseWords * 1000 * 10) / 10 : 0,
        examples:adverbExamples },
      actionWords, dialogueWords,
      dialogueShare: (actionWords + dialogueWords)
        ? Math.round(dialogueWords / (actionWords + dialogueWords) * 1000) / 1000 : 0,
      avgSceneEighths: Math.round(avg(sc.map(s => s.eighths)) * 10) / 10,
      avgSceneWords: Math.round(avg(sceneWords) * 10) / 10,
      sceneCount: sc.length };
  }

  /* ================= P3: Bechdel ================= */
  function bechdelReport(state) {
    const labels = labelMapFor(state);
    const bibleChars = (state.bible && state.bible.characters) || {};
    const genderOf = Object.create(null); let anyGender = false;
    Object.entries(bibleChars).forEach(([k, v]) => {
      // Whole-word tokens only: 'her' must not match the male 'he' prefix,
      // 'female' must not match 'male'. Pronouns field counts too.
      const g = [v && v.gender, v && v.pronouns]
        .map(x => String(x || '').trim()).filter(Boolean).join(' ');
      if (g) anyGender = true;
      genderOf[k.toUpperCase()] = new Set(
        g.toLowerCase().match(/[a-z]+/g) || []);
    });
    const WOMAN_WORDS = ['f', 'female', 'woman', 'she', 'her', 'hers'];
    const MAN_WORDS = ['m', 'male', 'man', 'he', 'him', 'his'];
    const isWoman = name => !!genderOf[name] &&
      WOMAN_WORDS.some(w => genderOf[name].has(w));
    const isMan = name => !!genderOf[name] &&
      MAN_WORDS.some(w => genderOf[name].has(w));
    const maleNames = Object.keys(genderOf).filter(isMan);
    // Short cue -> long bible name (core parity): 'ANA' resolves to
    // bible 'ANA MARIA' when that is the only bible name it prefixes
    // (and a long cue to a short bible name likewise); an ambiguous
    // short cue ('ANA' for both 'ANA MARIA' and 'ANA ELENA') resolves
    // to neither. Exact bible names always win.
    const resolveName = cue => {
      const name = String(cue || '').toUpperCase().replace(/\s+/g, ' ').trim();
      if (!name || genderOf[name]) return name;
      const longer = Object.keys(genderOf)
        .filter(k => k.startsWith(name + ' '));
      if (longer.length === 1) return longer[0];
      if (longer.length > 1) return name;
      const shorter = Object.keys(genderOf)
        .filter(k => name.startsWith(k + ' '));
      if (shorter.length) {
        shorter.sort((a, b) => b.length - a.length);
        if (shorter.length === 1 || shorter[0].length > shorter[1].length)
          return shorter[0];
      }
      return name;
    };
    const bechdelMeta = state.sceneMeta || {};
    const scenes = scenesOf(state.blocks || []).map(s => {
      const omitted = !!(bechdelMeta[s.id] && bechdelMeta[s.id].omitted);
      const women = [...new Set(s.characters.map(resolveName))]
        .filter(isWoman);
      // women who actually speak in this scene (empty dialogue is
      // not speech)
      const speakers = new Set(); let cur = null;
      const womenDialogue = [];
      s.blocks.forEach(b => {
        if (b.kind === 'character') cur = resolveName(baseSpeaker(b.text));
        else if (b.kind === 'dialogue' && cur &&
            stripNotes(b.text).trim()) {
          speakers.add(cur);
          if (isWoman(cur)) womenDialogue.push(stripNotes(b.text));
        }
      });
      const womenSpeakers = women.filter(w => speakers.has(w));
      const mentionsMan = womenDialogue.some(t => maleNames.some(mn => {
        const first = mn.split(/\s+/)[0];
        const re = new RegExp('(?<![\\p{L}\\p{N}])(' +
          mn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '|' +
          first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![\\p{L}\\p{N}])', 'iu');
        return re.test(t);
      }));
      const suggested = { twoWomen: women.length >= 2,
        talk: womenSpeakers.length >= 2,
        notAboutMan: womenSpeakers.length >= 2 && !mentionsMan };
      const rawManual = (state.bechdel && state.bechdel[s.id]) || {};
      const tri = x => x === true ? true : (x === false ? false : null);
      const manual = { twoWomen:tri(rawManual.twoWomen), talk:tri(rawManual.talk),
        notAboutMan:tri(rawManual.notAboutMan) };
      const eff = k => manual[k] != null ? manual[k] : suggested[k];
      const manualComplete = ['twoWomen','talk','notAboutMan'].every(k => manual[k] != null);
      let pass;
      if (omitted) pass = null; // omitted scenes never pass the film
      else if (!anyGender && !manualComplete) pass = null;
      else pass = eff('twoWomen') && eff('talk') && eff('notAboutMan');
      return { sceneId:s.id, label:labels[s.id] || String(s.index), heading:s.heading,
        women, suggested, manual, pass, omitted };
    });
    const passedScenes = scenes.filter(s => s.pass === true).length;
    const verdict = passedScenes > 0 ? 'pass'
      : (!anyGender && !scenes.some(s => !s.omitted && s.pass !== null)
          ? 'incomplete' : 'fail');
    return { scenes, verdict, passedScenes };
  }

  /* ================= P3: auto-tag suggestions (never auto-applied) ================= */
  const AUTO_TAG_LEXICON = {
    'Props': ('gun pistol rifle shotgun knife sword dagger phone mobile phone cell phone telephone laptop computer ' +
      'camera letter envelope key keys book notebook map photograph photo watch pocket watch clock ring necklace ' +
      'bag backpack suitcase briefcase box flashlight torch candle matches lighter cigarette cigar glass bottle ' +
      'cup mug plate chair table desk mirror umbrella glasses sunglasses rope chain hammer axe shovel bucket ' +
      'basket toy doll ball wallet purse money cash coin document paper pen pencil painting statue cross bible ' +
      'rosary syringe medicine pills bandage crutch wheelchair ladder telescope binoculars radio television tv ' +
      'typewriter helmet shield bow arrow spear grenade bomb dynamite safe vault jewel crown medal trophy ' +
      'cuțit telefon cheie chei scrisoare ceas geantă valiză carte hartă fotografie inel lanternă lumânare ' +
      'chibrituri brichetă țigară sticlă pahar oglindă umbrelă ochelari frânghie lanț ciocan topor portofel ' +
      'bani monedă hârtie creion tablou siringă medicament scară binoclu televizor pușcă sabie').split(/\s+/),
    'Vehicles': ('car taxi bus train tram subway metro bicycle bike motorcycle truck van boat ship ferry airplane ' +
      'plane helicopter carriage wagon scooter ambulance police car fire truck tractor limousine convertible ' +
      'pickup yacht canoe kayak sled maşină mașină autobuz tren tramvai metrou bicicletă motocicletă camion ' +
      'furgonetă barcă navă avion elicopter trăsură ambulanță tractor').split(/\s+/),
    'Animals': ('dog cat horse bird crow raven pigeon owl fox wolf bear deer rabbit mouse rat snake frog fish ' +
      'shark bee butterfly spider ant cow pig sheep goat chicken duck goose donkey monkey elephant lion tiger ' +
      'câine pisică cal pasăre cioară porumbel bufniță vulpe lup urs cerb iepure șoarece șobolan șarpe broască ' +
      'pește albină fluture păianjen vacă porc oaie capră găină rață măgar').split(/\s+/),
    'Wardrobe': ('dress suit coat jacket shirt t-shirt jeans trousers pants skirt uniform hat cap scarf gloves ' +
      'boots shoes sneakers heels wedding dress tuxedo robe pajamas pyjamas swimsuit bikini apron helmet mask ' +
      'veil tie bow tie belt sweater hoodie raincoat overcoat vest shorts socks stockings fur coat leather jacket ' +
      'rochie costum palton jachetă cămașă tricou blugi pantaloni fustă uniformă pălărie șapcă eșarfă mănuși ' +
      'cizme pantofi adidași pijama șorț cască mască voal cravată curea pulover hanorac').split(/\s+/),
    'VFX': ('cgi green screen blue screen visual effect creature monster ghost alien spaceship portal hologram ' +
      'invisibility transformation morph clone supernatural levitation teleport force field laser dragon zombie ' +
      'vampire werewolf ecran verde efect vizual fantomă extraterestru navă spațială portal hologramă ' +
      'transformare clonă levitație teleportare laser monstru').split(/\s+/),
    'SFX': ('explosion fire flames smoke fog rain snow blood squib gunshot wreck crash collapse shattering glass ' +
      'breakaway pyrotechnics firework fireworks earthquake flood storm lightning thunder wave splash dust ' +
      'explozie foc flăcări fum ceață ploaie zăpadă sânge accident prăbușire furtună cutremur inundație artificii').split(/\s+/),
    'Sound/Music': ('music song piano guitar violin trumpet drums orchestra choir singing siren alarm bell ' +
      'doorbell record player vinyl headphones microphone speaker concert band melody lullaby hymn radio plays ' +
      'muzică cântec pian chitară vioară trompetă tobe orchestră cor sirenă alarmă clopot concert melodie').split(/\s+/),
    'Makeup/Hair': ('makeup lipstick mascara eyeliner foundation blush wig beard moustache mustache bald cap scar ' +
      'tattoo freckles wrinkles aging makeup prosthetic braid ponytail bun shaved head dyed hair grey hair ' +
      'gray hair curly hair bruise black eye machiaj ruj rimel fond de ten perucă barbă mustață cicatrice tatuaj ' +
      'riduri împletitură coc păr vopsit păr cărunt vânătaie').split(/\s+/),
  };
  // multiword entries above were split for compactness where single-word; restore phrases:
  AUTO_TAG_LEXICON['Props'].push('mobile phone','cell phone','pocket watch');
  AUTO_TAG_LEXICON['Vehicles'].push('police car','fire truck');
  AUTO_TAG_LEXICON['Wardrobe'].push('wedding dress','bow tie','fur coat','leather jacket');
  AUTO_TAG_LEXICON['VFX'].push('green screen','blue screen','visual effect','force field','ecran verde','efect vizual','navă spațială');
  AUTO_TAG_LEXICON['SFX'].push('shattering glass');
  AUTO_TAG_LEXICON['Sound/Music'].push('record player','radio plays');
  AUTO_TAG_LEXICON['Makeup/Hair'].push('bald cap','aging makeup','shaved head','dyed hair','grey hair','gray hair','curly hair','black eye','fond de ten','păr vopsit','păr cărunt');
  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function autoTagSuggestions(state) {
    const dismissed = new Set(state.dismissedTags || []);
    const existing = new Set((state.tags || []).map(t =>
      t.sceneId + '|' + t.category + '|' + String(t.label || '').toLowerCase()));
    const charNames = new Set();
    (state.blocks || []).filter(b => b.kind === 'character')
      .forEach(b => { const n = baseSpeaker(b.text); if (n) { charNames.add(n.toLowerCase());
        n.split(/\s+/).forEach(w => charNames.add(w.toLowerCase())); } });
    Object.keys((state.bible && state.bible.characters) || {}).forEach(n => {
      charNames.add(n.toLowerCase()); n.split(/\s+/).forEach(w => charNames.add(w.toLowerCase())); });
    const catRes = Object.entries(AUTO_TAG_LEXICON).map(([category, terms]) => {
      const alt = [...new Set(terms)].sort((a, b) => b.length - a.length)
        .map(t => escRe(t).replace(/\s+/g, '\\s+')).join('|');
      return { category, re:new RegExp('(?<![\\p{L}\\p{N}])(' + alt + ')(?:e?s)?(?![\\p{L}\\p{N}])', 'giu') };
    });
    const out = []; const seenLabel = new Set();
    const push = (scene, category, label, evidence, pos) => {
      const key = scene.id + '|' + category + '|' + label.toLowerCase();
      const dedupe = scene.id + '|' + label.toLowerCase();
      if (existing.has(key) || dismissed.has(key) || seenLabel.has(dedupe)) return;
      seenLabel.add(dedupe);
      out.push({ key, sceneId:scene.id, sceneIndex:scene.index, category, label,
        evidence, _pos:pos });
    };
    const sentenceAt = (text, pos) => {
      const start = Math.max(text.lastIndexOf('.', pos), text.lastIndexOf('!', pos),
        text.lastIndexOf('?', pos), text.lastIndexOf('\n', pos)) + 1;
      let end = text.length;
      for (const ch of ['.', '!', '?', '\n']) { const i = text.indexOf(ch, pos);
        if (i !== -1 && i < end) end = i + 1; }
      return text.slice(start, end).trim().slice(0, 160);
    };
    for (const scene of scenesOf(state.blocks || [])) {
      for (const b of scene.blocks) {
        if (b.kind !== 'action') continue;
        const text = stripNotes(b.text);
        for (const { category, re } of catRes) {
          re.lastIndex = 0; let m;
          while ((m = re.exec(text))) {
            const label = m[1].toLowerCase().replace(/\s+/g, ' ');
            if (m[0].length === 0) re.lastIndex++;
            push(scene, category, label, sentenceAt(text, m.index), m.index);
          }
        }
        // Capitalized phrases: 2+ Title-Case words anywhere, or a single
        // Title-Case word that is not sentence-initial. Character names excluded.
        const capRe = /(?<![\p{L}\p{N}])(\p{Lu}[\p{Ll}'’-]+(?:\s+\p{Lu}[\p{Ll}'’-]+)+|\p{Lu}[\p{Ll}'’-]+)(?![\p{L}\p{N}])/gu;
        let cm;
        while ((cm = capRe.exec(text))) {
          const phrase = cm[1].replace(/\s+/g, ' ');
          const words = phrase.split(' ');
          const before = text.slice(0, cm.index).trimEnd();
          const sentenceInitial = before === '' || /[.!?…]["'”’)]?$/.test(before);
          if (words.length === 1 && sentenceInitial) continue;
          if (charNames.has(phrase.toLowerCase())) continue;
          if (words.every(w => charNames.has(w.toLowerCase()))) continue;
          if (words.length === 1 && STOPWORDS.has(words[0].toLowerCase())) continue;
          if (['INT','EXT','I'].includes(words[0])) continue;
          push(scene, 'Props', phrase, sentenceAt(text, cm.index), cm.index);
        }
      }
    }
    out.sort((a, b) => a.sceneIndex - b.sceneIndex || a._pos - b._pos ||
      a.category.localeCompare(b.category));
    out.forEach(x => delete x._pos);
    return out;
  }

  /* ================= P3: thesaurus (authored mini-dataset) ================= */
  // Synonym clusters focused on screenwriting verbs / adjectives / emotions /
  // movement / speech. Each word in a cluster maps to the rest of its cluster.
  const THESAURUS_CLUSTERS = [
    'walk stroll stride pace amble trudge march saunter shuffle wander trek',
    'run sprint dash race bolt flee charge hurry rush scamper dart',
    'look gaze stare glance peer watch observe scan glimpse eye regard',
    'say whisper murmur mutter declare announce exclaim reply utter state remark',
    'shout yell scream bellow roar shriek holler cry-out',
    'ask question inquire demand plead beg request implore query',
    'laugh chuckle giggle snicker grin beam smirk',
    'cry weep sob wail tear-up whimper blubber',
    'smile grin beam smirk simper',
    'frown scowl glare grimace pout',
    'angry furious livid enraged irate incensed seething',
    'sad sorrowful gloomy melancholy downcast miserable dejected',
    'happy joyful delighted elated thrilled cheerful content glad',
    'afraid scared terrified frightened panicked anxious uneasy',
    'brave bold fearless daring courageous heroic valiant',
    'tired exhausted weary drained fatigued worn-out sleepy',
    'hungry starving famished ravenous peckish',
    'beautiful gorgeous stunning lovely handsome pretty radiant',
    'ugly hideous grotesque unsightly repulsive monstrous',
    'big huge enormous massive vast immense gigantic colossal',
    'small tiny little miniature microscopic slight minuscule',
    'fast quick rapid swift speedy brisk hasty',
    'slow sluggish leisurely gradual unhurried plodding',
    'dark dim shadowy murky gloomy pitch-black dusky',
    'bright brilliant radiant glowing vivid luminous dazzling',
    'quiet silent hushed still muted noiseless soundless',
    'loud deafening thunderous booming piercing clamorous noisy',
    'hit strike punch slap smack whack thump bash',
    'grab seize snatch clutch grasp grip catch',
    'push shove thrust nudge prod jostle',
    'pull drag tug yank haul tow wrench',
    'open unlock unseal uncover unwrap unfold',
    'close shut slam seal lock bolt fasten',
    'enter arrive appear emerge step-in walk-in burst-in',
    'leave exit depart flee escape withdraw retreat vanish',
    'sit settle perch slump collapse recline',
    'stand rise arise get-up straighten tower',
    'fall drop tumble plummet collapse topple plunge',
    'turn spin rotate swivel pivot whirl twist',
    'move shift stir budge slide glide drift',
    'stop halt freeze pause cease end finish',
    'start begin commence initiate launch embark',
    'wait linger pause hesitate stall delay remain',
    'hide conceal cover mask bury disguise shelter',
    'search seek hunt scan scour probe rummage',
    'find discover spot locate uncover detect unearth',
    'lose misplace forfeit drop surrender abandon',
    'give hand offer present deliver grant pass',
    'take seize steal snatch claim accept receive',
    'make create build craft forge shape produce',
    'break shatter smash crack snap fracture splinter',
    'destroy ruin wreck demolish devastate raze annihilate',
    'love adore cherish worship treasure idolize',
    'hate detest loathe despise abhor resent',
    'want desire crave wish long yearn covet',
    'need require demand lack miss necessitate',
    'think ponder consider reflect muse contemplate deliberate',
    'know realize understand recognize grasp comprehend perceive',
    'remember recall recollect reminisce retain',
    'forget overlook neglect disregard ignore omit',
    'hope wish expect anticipate dream aspire',
    'danger peril hazard risk threat menace jeopardy',
    'safe secure protected sheltered guarded unharmed',
    'strange odd weird eerie uncanny bizarre peculiar',
    'old ancient aged antique elderly archaic weathered',
    'young youthful juvenile adolescent immature fresh',
    'new fresh novel recent modern brand-new original',
    'good excellent fine superb splendid marvelous wonderful',
    'bad terrible awful dreadful horrible atrocious appalling',
    'strong powerful mighty sturdy robust muscular forceful',
    'weak frail feeble fragile delicate flimsy',
    'hard solid firm rigid stiff tough dense',
    'soft gentle tender smooth silky delicate plush',
    'hot burning scorching blazing fiery sweltering',
    'cold freezing icy chilly frosty frigid numb',
    'wet soaked drenched damp soggy saturated dripping',
    'dry parched arid dehydrated dusty crisp',
    'clean spotless pristine immaculate tidy neat',
    'dirty filthy grubby soiled grimy stained muddy',
    'rich wealthy affluent opulent prosperous loaded',
    'poor penniless destitute impoverished broke needy',
    'smart clever intelligent brilliant sharp witty astute',
    'stupid foolish idiotic senseless absurd dense',
    'kind gentle compassionate generous warm-hearted tender',
    'cruel brutal merciless ruthless vicious sadistic heartless',
    'honest truthful sincere candid frank genuine upright',
    'secret hidden concealed covert clandestine private',
    'sudden abrupt unexpected unforeseen instant swift',
    'careful cautious wary vigilant prudent attentive meticulous',
    'easy simple effortless straightforward painless smooth',
    'difficult hard tough challenging arduous grueling complex',
    'important significant crucial vital essential critical major',
    'empty vacant bare hollow deserted abandoned void',
    'full packed crowded brimming stuffed overflowing crammed',
    'alone solitary lonely isolated single unaccompanied',
    'together jointly collectively united combined alongside',
    'joy delight elation bliss euphoria ecstasy glee',
    'sorrow grief anguish misery despair heartache mourning',
    'fear terror dread panic horror fright alarm',
    'shame guilt embarrassment humiliation remorse regret',
    'pride dignity honor glory triumph vanity arrogance',
    'relief comfort ease reassurance solace release',
    'anxiety worry unease nervousness tension dread apprehension',
    'excitement thrill exhilaration enthusiasm eagerness anticipation',
    'boredom tedium monotony dullness weariness apathy',
    'loneliness isolation solitude desolation abandonment',
    'jump leap hop bound spring vault hurdle',
    'climb scale ascend mount scramble clamber',
    'swim dive plunge wade float paddle splash',
    'dance twirl sway spin waltz prance jig',
    'eat devour gobble munch chew bite feast',
    'drink sip gulp swallow drain guzzle chug',
    'sleep doze nap slumber snooze rest dream',
    'wake awaken arise rouse stir revive',
    'kill murder slay assassinate execute slaughter eliminate',
    'die perish expire pass-away succumb fall',
    'fight battle struggle clash combat brawl wrestle',
    'chase pursue hunt follow stalk track tail',
    'escape flee elude evade slip-away break-out',
    'kiss embrace hug cuddle caress stroke nuzzle',
    'touch feel stroke brush graze tap pat',
    'listen hear overhear eavesdrop attend heed',
    'speak talk chat converse discuss debate argue',
    'sing hum chant croon belt-out serenade',
    'write scribble jot compose draft pen inscribe',
    'read scan skim peruse study pore-over',
    'drive steer race cruise speed motor',
    'fly soar glide hover swoop flutter flap',
    'shake tremble shiver quiver vibrate shudder',
    'nod bow dip bob incline acknowledge',
    'point gesture indicate signal motion wave beckon',
    'smile grin beam smirk simper chuckle',
    'sigh gasp pant wheeze groan moan',
    'bleed drip ooze seep trickle gush',
    'burn blaze smolder ignite scorch char',
    'freeze chill frost ice-over congeal harden',
    'melt thaw dissolve liquefy soften thaw-out',
    'grow expand swell increase multiply flourish bloom',
    'shrink contract dwindle wither shrivel diminish',
    'shine glow gleam sparkle glisten shimmer flicker',
    'smell stink reek scent sniff whiff',
    'taste savor sample nibble relish flavor',
    'rough coarse jagged rugged uneven harsh',
    'smooth sleek polished glossy silky even',
    'sharp pointed keen acute piercing razor-sharp',
    'heavy weighty massive dense burdensome hefty',
    'light weightless airy feathery buoyant delicate',
    'deep profound bottomless abyssal intense thorough',
    'shallow superficial slight surface trivial petty',
    'wide broad vast expansive spacious sweeping',
    'narrow tight cramped confined slim slender',
    'long lengthy extended prolonged elongated drawn-out',
    'short brief concise compact fleeting momentary',
    'high tall towering lofty elevated soaring',
    'low sunken depressed lowered humble subdued',
    'near close nearby adjacent neighboring approaching',
    'far distant remote faraway far-off removed',
    'early premature untimely advance ahead beforehand',
    'late delayed overdue tardy belated behind',
    'true genuine authentic real actual factual',
    'false fake bogus counterfeit sham phony',
    'certain sure confident positive convinced assured',
    'possible potential feasible plausible conceivable likely',
    'impossible hopeless unthinkable unattainable absurd',
    'necessary essential required vital indispensable needed',
    'free independent liberated unrestricted loose unbound',
    'busy occupied engaged active bustling hectic',
    'ready prepared set primed equipped poised',
    'calm peaceful serene tranquil composed placid',
    'wild savage feral untamed unruly fierce',
    'gentle mild tender soft delicate meek',
    'proud arrogant haughty conceited smug pompous',
    'humble modest meek unassuming lowly deferential',
    'jealous envious resentful covetous green-eyed possessive',
    'curious inquisitive intrigued interested nosy prying',
    'confused bewildered puzzled perplexed baffled disoriented',
    'surprised astonished amazed stunned shocked startled',
    'embarrassed ashamed humiliated mortified sheepish flustered',
    'relieved comforted reassured eased soothed calmed',
    'desperate frantic hopeless frantic urgent dire',
    'determined resolute steadfast unwavering persistent dogged',
    'reluctant unwilling hesitant resistant grudging averse',
    'eager keen enthusiastic avid zealous impatient',
    'suspicious wary distrustful skeptical doubtful leery',
    'trusting faithful loyal devoted steadfast true',
    'innocent pure naive blameless guiltless chaste',
    'guilty culpable blameworthy at-fault responsible liable',
    'sick ill unwell ailing nauseous feverish',
    'healthy fit robust vigorous sound hale',
    'dead deceased lifeless gone departed late',
    'alive living breathing animate vibrant lively',
    'real actual genuine authentic true tangible',
    'imaginary fictional invented illusory fantastical mythical',
    'ordinary common usual normal typical standard',
    'special unique exceptional extraordinary remarkable singular',
    'perfect flawless ideal impeccable faultless pristine',
    'broken shattered damaged ruined wrecked faulty',
    'whole complete entire intact total full',
    'part piece fragment portion segment section',
    'beginning start opening dawn birth origin',
    'ending finish close conclusion finale termination',
    'middle center heart core midpoint midst',
    'edge border rim fringe margin brink',
    'corner angle nook recess bend turn',
    'room chamber space hall cell compartment',
    'house home dwelling residence cottage mansion',
    'road street avenue lane path route',
    'city town village metropolis settlement hamlet',
    'forest woods jungle grove thicket woodland',
    'river stream creek brook torrent channel',
    'sea ocean waves tide surf deep',
    'mountain peak summit cliff ridge highland',
    'sky heavens clouds atmosphere firmament expanse',
    'night darkness midnight dusk evening twilight',
    'morning dawn sunrise daybreak daylight forenoon',
    'child kid youngster youth toddler infant',
    'man guy fellow gentleman male lad',
    'woman lady female girl dame heroine',
    'friend companion ally mate partner confidant',
    'enemy foe opponent adversary rival antagonist',
    'leader chief boss captain commander head',
    'king queen prince princess royal monarch',
    'soldier warrior fighter trooper guard sentry',
    'thief robber burglar crook bandit outlaw',
    'killer murderer assassin executioner slayer butcher',
    'ghost spirit phantom specter apparition wraith',
    'monster beast creature demon fiend brute',
    'angel saint guardian cherub seraph halo',
    'dream nightmare vision fantasy illusion reverie',
    'memory recollection remembrance reminiscence flashback',
    'story tale narrative legend myth saga',
    'secret mystery enigma puzzle riddle conundrum',
    'truth fact reality verity certainty gospel',
    'lie falsehood fib deception untruth fabrication',
    'promise vow pledge oath commitment guarantee',
    'choice decision option selection alternative pick',
    'chance luck fate fortune destiny opportunity',
    'power strength might force authority control',
    'weakness flaw vulnerability frailty defect shortcoming',
    'courage bravery valor heroism boldness nerve',
    'fear terror dread horror panic fright',
    'anger rage fury wrath outrage indignation',
    'love affection devotion adoration passion fondness',
    'hate hatred loathing detestation contempt disgust',
  ];
  const THESAURUS = {};
  for (const cluster of THESAURUS_CLUSTERS) {
    const words = cluster.split(/\s+/);
    for (const w of words) {
      const syns = words.filter(x => x !== w);
      THESAURUS[w] = [...new Set([...(THESAURUS[w] || []), ...syns])];
    }
  }
  const THESAURUS_NOTE = 'Built-in mini-thesaurus: ' + Object.keys(THESAURUS).length +
    ' entries focused on screenwriting verbs, adjectives, emotions, movement and speech. ' +
    'It is not a complete dictionary — words outside this set return found:false.';
  function thesaurusLookup(word) {
    const w = String(word || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, ' ').trim();
    const syns = (hasOwn(THESAURUS, w) && THESAURUS[w]) ||
      (hasOwn(THESAURUS, w.replace(/\s+/g, '-')) &&
        THESAURUS[w.replace(/\s+/g, '-')]);
    if (!syns) return { word:w, found:false, synonyms:[], note:THESAURUS_NOTE };
    return { word:w, found:true, synonyms:syns.slice(), note:THESAURUS_NOTE };
  }

  /* ================= P3: track changes ================= */
  // recordChange mutates state.changes (called while typing) and returns the
  // pending change, or null when the edit cancels an earlier pending change
  // (insert+delete, or modify back to the original text).
  // accept/reject are PURE: they return a new state, input untouched.
  // Delete flow: renderer removes the block, then records
  // {type:'delete', blockId, kind, oldText, afterBlockId} where afterBlockId is
  // the block that preceded it ('' if it was first). Accept = stays deleted;
  // reject = block reinserted after afterBlockId (or at stored index).
  function recordChange(state, input) {
    input = input || {};
    if (!Array.isArray(state.changes)) state.changes = [];
    const type = ['insert','delete','modify'].includes(input.type) ? input.type : 'modify';
    const blockId = String(input.blockId || '');
    const author = String(input.author || authorOf(state));
    const at = String(input.at || nowISO());
    const existing = state.changes.find(c => c.blockId === blockId);
    const idxInBlocks = (state.blocks || []).findIndex(b => b.id === blockId);
    const liveBlock = idxInBlocks >= 0 ? state.blocks[idxInBlocks] : null;
    const index = (typeof input.index === 'number' && Number.isFinite(input.index))
      ? Math.trunc(input.index) : idxInBlocks;
    const newKind = KINDS.includes(input.newKind) ? input.newKind
      : KINDS.includes(input.kind) ? input.kind
      : (liveBlock && type !== 'delete' ? liveBlock.kind : null);
    const oldKind = KINDS.includes(input.oldKind) ? input.oldKind : null;
    const dualOf = v => (v === 'left' || v === 'right') ? v : null;
    const newDual = dualOf(input.dual) || (liveBlock ? dualOf(liveBlock.dual) : null);
    const oldDual = dualOf(input.oldDual);
    const rev = input.rev ? revisionColorName(txt(input.rev))
      : (type === 'delete' && liveBlock && liveBlock.rev
          ? revisionColorName(txt(liveBlock.rev)) : null);
    // Element sub (lyric/sequence/…) rides along like dual/rev: for a
    // delete it is the deleted block's sub, for insert/modify the new
    // sub; oldSub (explicit null = had none) lets reject restore it.
    const subInput = hasOwn(input, 'newSub') ? input.newSub
      : hasOwn(input, 'sub') ? input.sub : undefined;
    const newSub = subInput !== undefined
      ? validSub(newKind || oldKind || 'action', subInput)
      : (liveBlock ? validSub(newKind || liveBlock.kind, liveBlock.sub) : null);
    const oldSubKnown = hasOwn(input, 'oldSub');
    const oldSub = oldSubKnown
      ? validSub(oldKind || newKind || 'action', input.oldSub) : null;
    if (existing) {
      if (type === 'delete' && existing.type === 'insert') {
        state.changes = state.changes.filter(c => c !== existing);
        /* Anchors pointing at the cancelled insert would dangle:
           rewrite them to the insert's own anchor so reject-all can
           still place those blocks (the insert change is gone, so
           its anchor would otherwise be unrecoverable). */
        for (const c of state.changes)
          if (c.afterBlockId === blockId)
            c.afterBlockId = existing.afterBlockId || '';
        return null;
      }
      if (type === 'insert' && existing.type === 'delete') {
        state.changes = state.changes.filter(c => c !== existing); return null;
      }
      if (type === 'delete' && existing.type === 'modify') {
        existing.type = 'delete';
        existing.seq = ++seq; // deletion order, not modify-slot order
        // Rejecting the delete restores the pre-modify original.
        existing.kind = existing.oldKind || existing.kind;
        if (existing.oldDual) existing.dual = existing.oldDual;
        if (hasOwn(existing, 'oldSub')) {
          if (existing.oldSub) existing.sub = existing.oldSub;
          else delete existing.sub;
        } else if (!validSub(existing.kind, existing.sub)) delete existing.sub;
        existing.newText = '';
        existing.afterBlockId = String(input.afterBlockId || '');
        if (index >= 0) existing.index = index;
        existing.author = author; existing.at = at; return existing;
      }
      if (type === 'modify' && existing.type === 'delete') {
        // A modify arriving after the delete must not corrupt the pending
        // delete's kind/text: rejecting it restores the original block.
        return existing;
      }
      if (type === 'modify' || type === 'insert') {
        existing.newText = String(input.newText == null ? '' : input.newText);
        if (newKind) existing.kind = newKind;
        if (newDual) existing.dual = newDual;
        if (subInput !== undefined || liveBlock) {
          if (newSub) existing.sub = newSub; else delete existing.sub;
        }
        if (oldSubKnown && !hasOwn(existing, 'oldSub'))
          existing.oldSub = oldSub;
        existing.author = author; existing.at = at;
        if (existing.type === 'modify' && existing.newText === existing.oldText &&
            (!existing.oldKind || existing.kind === existing.oldKind) &&
            (!hasOwn(existing, 'oldSub') ||
              (existing.sub || null) === (existing.oldSub || null))) {
          state.changes = state.changes.filter(c => c !== existing); return null;
        }
        return existing;
      }
      existing.author = author; existing.at = at; return existing;
    }
    const oldText = String(input.oldText || ''), newText = String(input.newText || '');
    const kindChanged = type === 'modify' && oldKind && newKind && oldKind !== newKind;
    const subChanged = type === 'modify' && oldSubKnown && newSub !== oldSub;
    if (type === 'modify' && oldText === newText && !kindChanged &&
        !subChanged) return null;
    const change = { id: uid(), blockId, type, seq: ++seq,
      kind: newKind || oldKind || 'action',
      ...(oldKind ? { oldKind } : {}),
      oldText, newText, author, at,
      afterBlockId: String(input.afterBlockId || ''), index,
      ...(newDual ? { dual: newDual } : {}),
      ...(oldDual ? { oldDual } : {}),
      ...(newSub ? { sub: newSub } : {}),
      ...(oldSubKnown ? { oldSub } : {}),
      ...(rev ? { rev } : {}) };
    state.changes.push(change);
    return change;
  }
  function acceptChange(state, id) {
    const next = cloneState(state);
    const at = (next.changes || []).findIndex(c => c.id === id);
    if (at >= 0) next.changes.splice(at, 1);
    return next;
  }
  function rejectChange(state, id) {
    const next = cloneState(state);
    const changeAt = (next.changes || []).findIndex(c => c.id === id);
    if (changeAt < 0) return next;
    const change = next.changes[changeAt];
    next.changes.splice(changeAt, 1);
    if (!Array.isArray(next.blocks)) next.blocks = [];
    const at = next.blocks.findIndex(b => b.id === change.blockId);
    const restoredExtras = (b, sub) => {
      if (change.dual) b.dual = change.dual;
      if (change.rev) b.rev = change.rev;
      const s = validSub(b.kind, sub === undefined ? change.sub : sub);
      if (s) b.sub = s;
      return b;
    };
    if (change.type === 'modify') {
      if (at >= 0) {
        next.blocks[at].text = change.oldText;
        if (change.oldKind) next.blocks[at].kind = change.oldKind;
        if (change.oldDual) next.blocks[at].dual = change.oldDual;
        else if (change.dual && !change.oldDual && change.oldKind) delete next.blocks[at].dual;
        if (hasOwn(change, 'oldSub')) {
          const s = validSub(next.blocks[at].kind, change.oldSub);
          if (s) next.blocks[at].sub = s; else delete next.blocks[at].sub;
        } else if (!validSub(next.blocks[at].kind, next.blocks[at].sub))
          delete next.blocks[at].sub;
        if (change.oldRev) next.blocks[at].rev = change.oldRev;
      } else next.blocks.splice(Math.max(0, Math.min(next.blocks.length,
        change.index >= 0 ? change.index : next.blocks.length)), 0,
        restoredExtras({ id: change.blockId,
          kind: change.oldKind || change.kind || 'action', text: change.oldText },
          hasOwn(change, 'oldSub') ? change.oldSub : change.sub));
    } else if (change.type === 'insert') {
      if (at >= 0) next.blocks.splice(at, 1);
    } else if (change.type === 'delete' && at < 0) {
      const restored = restoredExtras({ id: change.blockId,
        kind: change.kind || 'action', text: change.oldText });
      const after = change.afterBlockId
        ? next.blocks.findIndex(b => b.id === change.afterBlockId) : -1;
      if (after >= 0) next.blocks.splice(after + 1, 0, restored);
      else if (change.index >= 0)
        next.blocks.splice(Math.max(0, Math.min(next.blocks.length, change.index)), 0, restored);
      else next.blocks.unshift(restored);
    }
    return next;
  }
  function acceptAllChanges(state) {
    const next = cloneState(state); next.changes = []; return next;
  }
  function rejectAllChanges(state) {
    let next = cloneState(state);
    const changes = Array.isArray(next.changes) ? next.changes.slice() : [];
    if (!Array.isArray(next.blocks)) next.blocks = [];
    /* Phased reject: reversing the change list and rejecting one by
       one restored deleted blocks at stale positions — a delete's
       afterBlockId/index was recorded in a document that still
       contained inserted blocks, so once those inserts were rejected
       the restored block landed in the wrong place (content right,
       order wrong). Phase 1 rejects inserts/modifies in place.
       Phase 2 re-inserts deleted blocks as children of their anchor,
       resolving the anchor through rejected inserts (an inserted
       predecessor's own anchor) and through other deleted blocks,
       siblings in recorded order. */
    const deleteIds = new Set(changes.filter(c => c.type === 'delete')
      .map(c => c.blockId));
    for (const c of changes) {
      if (c.type === 'delete') continue;
      // A modify for a since-deleted block: applied to the restored
      // block in phase 2, not re-inserted here as a duplicate.
      if (c.type === 'modify' && deleteIds.has(c.blockId)) continue;
      next = rejectChange(next, c.id);
    }
    const insertAnchor = new Map();
    for (const c of changes) if (c.type === 'insert')
      insertAnchor.set(c.blockId, c.afterBlockId || '');
    const deletes = changes.filter(c => c.type === 'delete');
    const deleteByBlock = new Map(deletes.map(c => [c.blockId, c]));
    const surviving = new Set(next.blocks.map(b => b.id));
    const effectiveAnchor = c => {
      let anchor = c.afterBlockId || '';
      const seenIds = new Set();
      while (anchor && !surviving.has(anchor) &&
          !deleteByBlock.has(anchor) && insertAnchor.has(anchor) &&
          !seenIds.has(anchor)) {
        seenIds.add(anchor);
        anchor = insertAnchor.get(anchor) || '';
      }
      return (surviving.has(anchor) || deleteByBlock.has(anchor))
        ? anchor : '';
    };
    const restoredBlock = c => {
      const b = { id: c.blockId, kind: c.kind || 'action',
        text: c.oldText };
      if (c.dual) b.dual = c.dual;
      if (c.rev) b.rev = c.rev;
      if (validSub(b.kind, c.sub)) b.sub = c.sub;
      const mod = changes.find(x => x.type === 'modify' &&
        x.blockId === c.blockId);
      if (mod) {
        b.text = mod.oldText;
        if (mod.oldKind) b.kind = mod.oldKind;
        if (mod.oldDual) b.dual = mod.oldDual;
        if (mod.oldRev) b.rev = mod.oldRev;
        if (hasOwn(mod, 'oldSub')) {
          const s = validSub(b.kind, mod.oldSub);
          if (s) b.sub = s; else delete b.sub;
        } else if (!validSub(b.kind, b.sub)) delete b.sub;
      }
      return b;
    };
    const children = new Map();
    deletes.forEach((c, i) => {
      if (surviving.has(c.blockId)) return; // already present: no dupe
      const anchor = effectiveAnchor(c);
      if (!children.has(anchor)) children.set(anchor, []);
      children.get(anchor).push({ c, i });
    });
    // Siblings keep deletion order: deletion-time index shifts as
    // earlier siblings are removed, and a modify-converted delete
    // keeps its modify slot in the array, so neither index nor slot
    // reflects the original sequence; seq (then at) does.
    for (const arr of children.values()) arr.sort((x, y) => {
      if (typeof x.c.seq === 'number' && typeof y.c.seq === 'number' &&
          x.c.seq !== y.c.seq) return x.c.seq - y.c.seq;
      const atCmp = String(x.c.at || '').localeCompare(String(y.c.at || ''));
      return atCmp || x.i - y.i;
    });
    const out = []; const emitted = new Set();
    const emitChildren = anchor => {
      for (const { c } of children.get(anchor) || []) {
        if (emitted.has(c.blockId)) continue;
        emitted.add(c.blockId);
        out.push(restoredBlock(c));
        emitChildren(c.blockId);
      }
    };
    emitChildren('');
    for (const b of next.blocks) { out.push(b); emitChildren(b.id); }
    // Anchor cycles / unreachable deletes: append in recorded order.
    for (const c of deletes) if (!emitted.has(c.blockId) &&
        !surviving.has(c.blockId)) {
      emitted.add(c.blockId); out.push(restoredBlock(c));
      emitChildren(c.blockId);
    }
    next.blocks = out;
    next.changes = [];
    return next;
  }

  /* ================= P3: comments ================= */
  function addComment(state, input) {
    input = input || {};
    if (!Array.isArray(state.comments)) state.comments = [];
    const comment = { id:uid(), blockId:String(input.blockId || ''),
      author:String(input.author || authorOf(state)), text:String(input.text || ''),
      at:String(input.at || nowISO()), resolved:false, replies:[] };
    state.comments.push(comment);
    return comment;
  }
  function resolveComment(state, id, resolved) {
    const c = (state.comments || []).find(x => x.id === id);
    if (!c) return null;
    c.resolved = resolved !== false;
    return c;
  }
  function addCommentReply(state, id, input) {
    input = input || {};
    const c = (state.comments || []).find(x => x.id === id);
    if (!c) return null;
    if (!Array.isArray(c.replies)) c.replies = [];
    const reply = { author:String(input.author || authorOf(state)),
      text:String(input.text || ''), at:String(input.at || nowISO()) };
    c.replies.push(reply);
    return reply;
  }

  /* ================= P3: zip (stored write, stored/deflate read) ================= */
  const CRC_TABLE = (() => { const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0; }
    return t; })();
  const toBytes = data => {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return new TextEncoder().encode(String(data == null ? '' : data));
  };
  function crc32(data) {
    const bytes = toBytes(data); let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++)
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(entries) {
    if (Array.isArray(entries) && entries.length > 65535)
      throw new Error('Too many entries for a zip archive (max 65535).');
    const enc = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) |
      ((Math.floor(now.getSeconds() / 2)) & 31);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) |
      (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    const chunks = []; const central = []; let offset = 0;
    const u16 = v => new Uint8Array([v & 255, (v >>> 8) & 255]);
    const u32 = v => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);
    const push = (...parts) => { for (const p of parts) { chunks.push(p); offset += p.length; } };
    for (const entry of (entries || [])) {
      const nameBytes = enc.encode(String(entry.name || 'file'));
      if (nameBytes.length > 65535) throw new Error('Zip entry name too long.');
      const data = toBytes(entry.data);
      if (data.length > 0xFFFFFFFF) throw new Error('Zip entry too large.');
      const crc = crc32(data); const localOffset = offset;
      push(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(crc), u32(data.length), u32(data.length), u16(nameBytes.length), u16(0),
        nameBytes, data);
      central.push({ nameBytes, crc, size:data.length, localOffset });
    }
    const centralStart = offset;
    for (const c of central) {
      push(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(c.crc), u32(c.size), u32(c.size), u16(c.nameBytes.length),
        u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.localOffset), c.nameBytes);
    }
    const centralSize = offset - centralStart;
    push(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length),
      u32(centralSize), u32(centralStart), u16(0));
    const out = new Uint8Array(offset); let pos = 0;
    for (const ch of chunks) { out.set(ch, pos); pos += ch.length; }
    return out;
  }
  /* Zip-bomb caps, checked against the central directory BEFORE any
     inflate: entry count, per-entry uncompressed size (central +24) and
     cumulative uncompressed total. Overlapping payload ranges (many
     central entries pointing at one local payload) are rejected, and
     every accepted entry counts its declared uncompressed size toward
     the total even if its range duplicates another. */
  const ZIP_MAX_ENTRIES = 512;
  const ZIP_MAX_ENTRY_BYTES = 64 * 1024 * 1024;
  const ZIP_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
  function parseZipRaw(bytes) {
    const warnings = []; const raw = [];
    const data = toBytes(bytes);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const dec = new TextDecoder('utf-8');
    let eocd = -1;
    // A zip comment may itself contain the EOCD signature; accept a
    // candidate only when its comment length lands exactly at EOF
    // and its central directory ends where the record starts.
    for (let i = data.length - 22; i >= 0 && i >= data.length - 22 - 65536; i--) {
      if (dv.getUint32(i, true) !== 0x06054b50) continue;
      if (i + 22 + dv.getUint16(i + 20, true) !== data.length) continue;
      const cdSize = dv.getUint32(i + 12, true);
      const cdOff = dv.getUint32(i + 16, true);
      if (cdOff + cdSize > i) continue;
      eocd = i; break;
    }
    if (eocd < 0) { warnings.push('Not a zip file (no end-of-central-directory record).');
      return { raw, warnings }; }
    const declaredCount = dv.getUint16(eocd + 10, true);
    const count = Math.min(declaredCount, ZIP_MAX_ENTRIES);
    if (declaredCount > ZIP_MAX_ENTRIES)
      warnings.push('Zip declares ' + declaredCount + ' entries; only the first ' +
        ZIP_MAX_ENTRIES + ' were read.');
    let pos = dv.getUint32(eocd + 16, true);
    let totalUncomp = 0;
    const ranges = []; // accepted [start, end) payload ranges
    for (let n = 0; n < count; n++) {
      if (pos + 46 > data.length || dv.getUint32(pos, true) !== 0x02014b50) {
        warnings.push('Corrupt central directory at entry ' + n + '.'); break; }
      const method = dv.getUint16(pos + 10, true);
      const crc = dv.getUint32(pos + 16, true);
      const compSize = dv.getUint32(pos + 20, true);
      const uncompSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOffset = dv.getUint32(pos + 42, true);
      const name = dec.decode(data.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;
      if (uncompSize > ZIP_MAX_ENTRY_BYTES) {
        warnings.push('Skipped zip entry "' + name + '": uncompressed size ' +
          uncompSize + ' exceeds the ' + ZIP_MAX_ENTRY_BYTES + '-byte limit.');
        continue;
      }
      if (totalUncomp + uncompSize > ZIP_MAX_TOTAL_BYTES) {
        warnings.push('Skipped zip entry "' + name + '": cumulative uncompressed ' +
          'size would exceed the ' + ZIP_MAX_TOTAL_BYTES + '-byte limit.');
        continue;
      }
      // local header: name/extra lengths may differ from central
      if (localOffset + 30 <= data.length && dv.getUint32(localOffset, true) === 0x04034b50) {
        const lNameLen = dv.getUint16(localOffset + 26, true);
        const lExtraLen = dv.getUint16(localOffset + 28, true);
        const start = localOffset + 30 + lNameLen + lExtraLen;
        if (start + compSize > data.length) {
          warnings.push('Truncated zip entry "' + name + '"; skipped.');
          continue;
        }
        if (compSize > 0 && ranges.some(([a, b]) =>
            start < b && a < start + compSize)) {
          warnings.push('Skipped zip entry "' + name +
            '": payload range overlaps an earlier entry.');
          continue;
        }
        ranges.push([start, start + compSize]);
        totalUncomp += uncompSize;
        raw.push({ name, method, crc, uncompSize,
          data: data.slice(start, start + compSize) });
      } else warnings.push('Corrupt local header for entry "' + name + '"; skipped.');
    }
    return { raw, warnings };
  }
  // Sync read: stored entries always; deflated entries need a synchronous
  // inflateFn(compData)->Uint8Array (e.g. Node zlib.inflateRawSync in main).
  // Without one they are skipped with a warning — use readZipEntriesAsync in
  // the renderer, which inflates via DecompressionStream('deflate-raw').
  function readZipEntries(bytes, inflateFn) {
    try {
      const { raw, warnings } = parseZipRaw(bytes);
      const entries = [];
      let totalOut = 0;
      const checkCrc = (e, data) => {
        const ok = e.crc == null || crc32(data) === e.crc;
        if (!ok)
          warnings.push('CRC mismatch for zip entry "' + e.name +
            '"; data may be corrupt.');
        return ok;
      };
      const accept = (e, data, method) => {
        // Header may lie about uncompressed size: enforce caps on output too.
        if (data.length > ZIP_MAX_ENTRY_BYTES ||
            totalOut + data.length > ZIP_MAX_TOTAL_BYTES) {
          warnings.push('Skipped zip entry "' + e.name +
            '": inflated size exceeds the safety limit.');
          return;
        }
        totalOut += data.length;
        entries.push({ name: e.name, data, method, crcOk: checkCrc(e, data) });
      };
      for (const e of raw) {
        if (e.method === 0) accept(e, e.data, 0);
        else if (e.method === 8) {
          if (typeof inflateFn === 'function') {
            try {
              const cap = Math.min(ZIP_MAX_ENTRY_BYTES,
                ZIP_MAX_TOTAL_BYTES - totalOut);
              const data = toBytes(inflateFn(e.data,
                { maxOutputLength: Math.max(0, cap) }));
              accept(e, data, 8);
            } catch (err) { warnings.push('Could not inflate "' + e.name + '": ' + err.message); }
          } else warnings.push('Skipped deflated entry "' + e.name +
            '": no inflate function provided (use readZipEntriesAsync).');
        } else warnings.push('Skipped entry "' + e.name + '": unsupported compression method ' + e.method + '.');
      }
      return { entries, warnings };
    } catch (err) {
      return { entries:[], warnings:['Could not read zip: ' + err.message] };
    }
  }
  async function readZipEntriesAsync(bytes) {
    try {
      const { raw, warnings } = parseZipRaw(bytes);
      const entries = [];
      let totalOut = 0;
      const checkCrc = (e, data) => {
        const ok = e.crc == null || crc32(data) === e.crc;
        if (!ok)
          warnings.push('CRC mismatch for zip entry "' + e.name +
            '"; data may be corrupt.');
        return ok;
      };
      for (const e of raw) {
        const cap = Math.min(ZIP_MAX_ENTRY_BYTES, ZIP_MAX_TOTAL_BYTES - totalOut);
        if (cap < 0) {
          warnings.push('Skipped zip entry "' + e.name +
            '": cumulative uncompressed size limit reached.');
          continue;
        }
        if (e.method === 0) {
          if (e.data.length > cap) {
            warnings.push('Skipped zip entry "' + e.name +
              '": size exceeds the safety limit.');
            continue;
          }
          totalOut += e.data.length;
          entries.push({ name:e.name, data:e.data, method:0,
            crcOk: checkCrc(e, e.data) }); continue;
        }
        if (e.method !== 8) { warnings.push('Skipped entry "' + e.name +
          '": unsupported compression method ' + e.method + '.'); continue; }
        if (typeof DecompressionStream === 'undefined') {
          warnings.push('Skipped deflated entry "' + e.name + '": DecompressionStream unavailable.');
          continue;
        }
        try {
          const stream = new Blob([e.data]).stream()
            .pipeThrough(new DecompressionStream('deflate-raw'));
          // Stream with an abort past the cap instead of buffering a bomb.
          const reader = stream.getReader();
          const chunks = []; let size = 0, overCap = false;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > cap) { overCap = true; await reader.cancel(); break; }
            chunks.push(value);
          }
          if (overCap) {
            warnings.push('Skipped zip entry "' + e.name +
              '": inflated size exceeds the safety limit.');
            continue;
          }
          const data = new Uint8Array(size); let off = 0;
          for (const ch of chunks) { data.set(ch, off); off += ch.length; }
          totalOut += data.length;
          entries.push({ name:e.name, data, method:8,
            crcOk: checkCrc(e, data) });
        } catch (err) { warnings.push('Could not inflate "' + e.name + '": ' + err.message); }
      }
      return { entries, warnings };
    } catch (err) {
      return { entries:[], warnings:['Could not read zip: ' + err.message] };
    }
  }

/* ================= .scenarist project bundle =================
     Single shareable file: zip with manifest.json + project.json +
     assets/<hash>.<ext> for every embedded image (storyboard reference
     images, shot images). Data URLs in the state are extracted to asset
     files and referenced as "asset:<name>" in project.json, restored
     1:1 on open. Everything else (script, shots, breakdown, schedule,
     budget, bible, comments, snapshots, settings) rides in project.json. */
  const SCENARIST_FORMAT = 'scenarist-project';
  const SCENARIST_SCHEMA = 1;
  const BUNDLE_MIME_EXT = { 'image/png':'png', 'image/jpeg':'jpg',
    'image/gif':'gif', 'image/webp':'webp' };
  const BUNDLE_EXT_MIME = { png:'image/png', jpg:'image/jpeg',
    jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp' };
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function bytesToBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      out += B64[a >> 2] + B64[((a & 3) << 4) | ((b || 0) >> 4)] +
        (b === undefined ? '=' : B64[((b & 15) << 2) | ((c || 0) >> 6)]) +
        (c === undefined ? '=' : B64[c & 63]);
    }
    return out;
  }
  function base64ToBytes(s) {
    const clean = String(s).replace(/=+$/, '');
    const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let acc = 0, bits = 0, pos = 0;
    for (const ch of clean) {
      const v = B64.indexOf(ch);
      if (v < 0) throw new Error('Invalid base64 in image data.');
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out[pos++] = (acc >> bits) & 255; }
    }
    return out.subarray(0, pos);
  }
  const DATA_IMG_RE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
  /* Canonical base64 only: length % 4 == 1, bad padding or non-zero
     pad bits used to decode silently truncated/garbled. Re-encoding
     must reproduce the payload (padding aside). */
  const validBase64 = s => {
    if (!s || s.length % 4 === 1) return false;
    try {
      const bytes = base64ToBytes(s);
      return bytesToBase64(bytes).replace(/=+$/, '') ===
        s.replace(/=+$/, '');
    } catch { return false; }
  };
  /* Iterative deep clone / JSON stringify / string-field walk:
     JSON.parse(JSON.stringify()) and recursive walks overflow the
     stack on deeply nested project data. */
  const cloneIterative = root => {
    if (!root || typeof root !== 'object') return root;
    const seen = new WeakSet();
    const rootCopy = Array.isArray(root) ? [] : {};
    const stack = [[root, rootCopy]];
    while (stack.length) {
      const [src, dst] = stack.pop();
      if (seen.has(src)) throw new TypeError('Circular project data.');
      seen.add(src);
      for (const k of Object.keys(src)) {
        const v = src[k];
        if (v && typeof v === 'object') {
          const copy = Array.isArray(v) ? [] : {};
          dst[k] = copy; stack.push([v, copy]);
        } else if (v !== undefined && typeof v !== 'function' &&
            typeof v !== 'symbol') dst[k] = v;
        else if (Array.isArray(src)) dst[k] = null;
      }
    }
    return rootCopy;
  };
  const stringifyIterative = root => {
    const parts = [];
    const stack = [{ v: root }];
    while (stack.length) {
      const item = stack.pop();
      if (item.raw !== undefined) { parts.push(item.raw); continue; }
      const v = item.v;
      if (v === null || v === undefined ||
          typeof v === 'function' || typeof v === 'symbol') {
        parts.push('null'); continue;
      }
      if (typeof v === 'number')
        parts.push(Number.isFinite(v) ? String(v) : 'null');
      else if (typeof v === 'boolean') parts.push(String(v));
      else if (typeof v === 'string') parts.push(JSON.stringify(v));
      else if (Array.isArray(v)) {
        stack.push({ raw: ']' });
        for (let i = v.length - 1; i >= 0; i--) {
          stack.push({ v: v[i] });
          if (i > 0) stack.push({ raw: ',' });
        }
        stack.push({ raw: '[' });
      } else {
        const keys = Object.keys(v).filter(k => v[k] !== undefined &&
          typeof v[k] !== 'function' && typeof v[k] !== 'symbol');
        stack.push({ raw: '}' });
        for (let i = keys.length - 1; i >= 0; i--) {
          stack.push({ v: v[keys[i]] });
          stack.push({ raw: JSON.stringify(keys[i]) + ':' });
          if (i > 0) stack.push({ raw: ',' });
        }
        stack.push({ raw: '{' });
      }
    }
    // Stack LIFO reverses emission order per level; parts were
    // pushed in reverse document order at each nesting level, so
    // rebuild by reversing the whole sequence is wrong for nested
    // values — instead the pushes above are ordered so popping
    // yields document order. (Verified by round-trip tests.)
    return parts.join('');
  };
  const walkStringsIterative = (root, fn) => {
    const stack = [{ parent: null, key: null, value: root, ctx: '' }];
    while (stack.length) {
      const { parent, key, value, ctx } = stack.pop();
      if (typeof value === 'string') {
        const next = fn(value, ctx);
        if (parent && next !== value) parent[key] = next;
        continue;
      }
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--)
          stack.push({ parent: value, key: i, value: value[i], ctx });
      } else if (value && typeof value === 'object') {
        const keys = Object.keys(value);
        for (let i = keys.length - 1; i >= 0; i--)
          stack.push({ parent: value, key: keys[i],
            value: value[keys[i]], ctx: keys[i] });
      }
    }
    return root;
  };
  function createScenaristBundle(state, opts) {
    opts = opts || {};
    const clone = cloneIterative(state || {});
    const assets = new Map(); // name -> {mime, bytes}
    const byContent = new Map(); // mime+crc+len -> [names]
    // Only known image fields (shot/board-card `image`, incl. inside
    // snapshots) are extracted/restored. Literal 'asset:…' or data-URL
    // text in dialogue/action/title/etc. is user text, never a ref:
    // treating it as one broke opening such projects.
    const extractOne = (value, key) => {
      const m = key === 'image' ? DATA_IMG_RE.exec(value) : null;
      if (!m || !validBase64(m[2])) return value; // invalid: keep as-is
      const bytes = base64ToBytes(m[2]);
      /* Dedupe by mime + hash, verified byte-for-byte: identical
         bytes under PNG vs JPEG are different assets, and a CRC32
         collision must never alias two different images. */
      const contentKey = m[1] + '|' + crc32(bytes).toString(16) +
        '-' + bytes.length;
      const names = byContent.get(contentKey) || [];
      for (const name of names) {
        const a = assets.get(name);
        if (a && a.bytes.length === bytes.length &&
            a.bytes.every((b, i) => b === bytes[i]))
          return 'asset:' + name;
      }
      const base = 'assets/' + crc32(bytes).toString(16) + '-' +
        bytes.length;
      let name = base + '.' + BUNDLE_MIME_EXT[m[1]];
      let n = 2;
      while (assets.has(name)) name = base + '-' + (n++) + '.' +
        BUNDLE_MIME_EXT[m[1]];
      names.push(name); byContent.set(contentKey, names);
      assets.set(name, { mime: m[1], bytes });
      return 'asset:' + name;
    };
    const project = walkStringsIterative(clone, extractOne);
    const manifest = {
      format: SCENARIST_FORMAT, schema: SCENARIST_SCHEMA,
      app: 'Scenarist', appVersion: String(opts.appVersion || ''),
      title: String((state && state.title) || ''),
      createdAt: opts.createdAt || new Date().toISOString(),
      project: 'project.json',
      assets: [...assets.entries()].map(([name, a]) =>
        ({ name, mime: a.mime, bytes: a.bytes.length,
           crc32: crc32(a.bytes).toString(16) })),
    };
    const enc = new TextEncoder();
    const entries = [
      { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) },
      { name: 'project.json', data: enc.encode(stringifyIterative(project)) },
      ...[...assets.entries()].map(([name, a]) => ({ name, data: a.bytes })),
    ];
    return { bytes: zipStore(entries), manifest };
  }
  function bundleEntrySafe(name) {
    return typeof name === 'string' && name.length > 0 && name.length <= 200 &&
      !name.startsWith('/') && !name.includes('\\') &&
      !name.split('/').includes('..') && !/^[a-zA-Z]:/.test(name);
  }
  function parseScenaristEntries(entries, warnings) {
    warnings = warnings || [];
    const byName = new Map(); const entryByName = new Map();
    for (const e of entries || []) {
      if (!bundleEntrySafe(e.name))
        throw new Error('Unsafe path in .scenarist file: "' + e.name + '".');
      if (byName.has(e.name))
        throw new Error('Duplicate entry in .scenarist file: "' + e.name + '".');
      byName.set(e.name, e.data); entryByName.set(e.name, e);
    }
    const dec = new TextDecoder('utf-8');
    if (!byName.has('manifest.json'))
      throw new Error('Not a .scenarist project (manifest.json missing).');
    // A CRC-corrupt manifest/project.json must be rejected, not
    // silently opened with altered content (the zip reader only
    // warns, for generic zip/DOCX use). Entries built by hand
    // without crcOk are treated as unverified, not corrupt.
    const crcBad = name => entryByName.has(name) &&
      entryByName.get(name).crcOk === false;
    if (crcBad('manifest.json'))
      throw new Error('Corrupt .scenarist manifest (CRC mismatch).');
    let manifest;
    try { manifest = JSON.parse(dec.decode(byName.get('manifest.json'))); }
    catch { throw new Error('Corrupt .scenarist manifest.'); }
    if (!manifest || manifest.format !== SCENARIST_FORMAT)
      throw new Error('Not a Scenarist project file.');
    if (!Number.isInteger(manifest.schema) || manifest.schema < 1)
      throw new Error('Corrupt .scenarist schema version.');
    if (manifest.schema > SCENARIST_SCHEMA)
      throw new Error('This project was made with a newer Scenarist ' +
        '(format v' + manifest.schema + '). Update Scenarist to open it.');
    const projectName = manifest.project || 'project.json';
    if (!bundleEntrySafe(projectName) || !byName.has(projectName))
      throw new Error('Corrupt .scenarist file (project data missing).');
    if (crcBad(projectName))
      throw new Error('Corrupt .scenarist project data (CRC mismatch).');
    let project;
    try { project = JSON.parse(dec.decode(byName.get(projectName))); }
    catch { throw new Error('Corrupt .scenarist project data.'); }
    if (!project || typeof project !== 'object' || !Array.isArray(project.blocks))
      throw new Error('Corrupt .scenarist project data (no script blocks).');
    // Validate declared assets: present, size + crc match, image mime by ext.
    const assetData = new Map();
    for (const a of (Array.isArray(manifest.assets) ? manifest.assets : [])) {
      if (!a || !bundleEntrySafe(a.name) || !a.name.startsWith('assets/'))
        throw new Error('Unsafe asset path in .scenarist manifest.');
      const data = byName.get(a.name);
      if (!data) throw new Error('Missing image in .scenarist file: ' + a.name);
      if (a.bytes != null && data.length !== a.bytes)
        throw new Error('Corrupt image in .scenarist file: ' + a.name);
      if (a.crc32 != null && crc32(data).toString(16) !== String(a.crc32))
        throw new Error('Corrupt image in .scenarist file: ' + a.name);
      const ext = (a.name.split('.').pop() || '').toLowerCase();
      const mime = BUNDLE_EXT_MIME[ext];
      if (!mime || (a.mime && a.mime !== mime))
        throw new Error('Unsupported image type in .scenarist file: ' + a.name);
      assetData.set(a.name, 'data:' + mime + ';base64,' + bytesToBase64(data));
    }
    for (const name of byName.keys())
      if (name !== 'manifest.json' && name !== projectName && !assetData.has(name))
        warnings.push('Ignored unexpected entry in .scenarist file: ' + name);
    const restoreOne = (value, key) => {
      // Only an `image` field holding an asset: ref is restored (and
      // must name a declared asset); literal 'asset:…' elsewhere is
      // user text and passes through untouched.
      if (key === 'image' && value.startsWith('asset:')) {
        const ref = value.slice(6);
        if (!assetData.has(ref))
          throw new Error('Project references a missing image: ' + ref);
        return assetData.get(ref);
      }
      return value;
    };
    if (!project.blocks.length)
      throw new Error('Corrupt .scenarist project data (no script blocks).');
    return { state: walkStringsIterative(project, restoreOne),
      manifest, warnings };
  }
  function parseScenaristBundle(bytes, inflateFn) {
    const { entries, warnings } = readZipEntries(bytes, inflateFn);
    if (!entries.length)
      throw new Error('Not a .scenarist project file. ' + warnings.join(' '));
    return parseScenaristEntries(entries, warnings);
  }
  async function parseScenaristBundleAsync(bytes) {
    const { entries, warnings } = await readZipEntriesAsync(bytes);
    if (!entries.length)
      throw new Error('Not a .scenarist project file. ' + warnings.join(' '));
    return parseScenaristEntries(entries, warnings);
  }

  /* ================= P3: foreign format import ================= */
  function decodeText(bytes) {
    const data = toBytes(bytes);
    if (data.length >= 2 && data[0] === 0xFF && data[1] === 0xFE)
      return new TextDecoder('utf-16le').decode(data);
    if (data.length >= 2 && data[0] === 0xFE && data[1] === 0xFF)
      return new TextDecoder('utf-16be').decode(data);
    return new TextDecoder('utf-8').decode(data).replace(/^\uFEFF/, '');
  }
  const safeCodePoint = n => (Number.isFinite(n) && n >= 0 && n <= 0x10FFFF &&
    !(n >= 0xD800 && n <= 0xDFFF)) ? String.fromCodePoint(n) : '\uFFFD';
  const unescapeEntities = t => String(t)
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => safeCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (m, n) => safeCodePoint(+n))
    .replace(/&amp;/gi, '&');
  /* Linear tag stripper: the old /<[^>]+>/g rescanned from every
     '<' when no '>' followed (quadratic on hostile imports). */
  const stripTags = t => {
    const src = String(t);
    let out = '', i = 0;
    while (i < src.length) {
      const lt = src.indexOf('<', i);
      if (lt < 0) { out += src.slice(i); break; }
      out += src.slice(i, lt);
      const gt = src.indexOf('>', lt + 1);
      if (gt < 0) { out += src.slice(lt); break; }
      if (/^<br\s*\/?>$/i.test(src.slice(lt, gt + 1))) out += '\n';
      i = gt + 1;
    }
    return unescapeEntities(out);
  };
  const HTML_CLASS_KIND = { sceneheading:'sceneHeading', 'scene-heading':'sceneHeading',
    scene:'sceneHeading', slugline:'sceneHeading', action:'action', character:'character',
    dialogue:'dialogue', dialog:'dialogue', parenthetical:'parenthetical',
    transition:'transition', shot:'shot', centered:'centered', center:'centered',
    centre:'centered', section:'section' };
  function parseHTMLScript(html) {
    /* Single linear pass. The old version stripped comments/script/
       style with lazy whole-document regexes (quadratic on unclosed
       constructs) and rescanned the element stack for every text
       chunk and close tag (quadratic on deep nesting). */
    const state = { title:'', author:'', blocks:[], sceneMeta:{}, shots:[], tags:[] };
    const src = String(html || '');
    const lower = src.toLowerCase();
    const found = []; const stack = []; let seqNo = 0;
    let kindedTop = null;
    const tagStacks = new Map(); // tag -> stack indices, for O(1) close
    const appendText = chunk => { if (kindedTop) kindedTop.parts.push(chunk); };
    const popTo = k => {
      while (stack.length > k) {
        const e = stack.pop();
        const arr = tagStacks.get(e.tag);
        if (arr && arr[arr.length - 1] === stack.length) arr.pop();
      }
      kindedTop = stack.length ? stack[stack.length - 1].kinded : null;
    };
    let i = 0;
    while (i < src.length) {
      const lt = src.indexOf('<', i);
      if (lt < 0) { appendText(unescapeEntities(src.slice(i))); break; }
      if (lt > i) appendText(unescapeEntities(src.slice(i, lt)));
      if (lower.startsWith('<!--', lt)) {
        const end = src.indexOf('-->', lt + 4);
        i = end < 0 ? src.length : end + 3; continue;
      }
      const gt = src.indexOf('>', lt + 1);
      if (gt < 0) { appendText(unescapeEntities(src.slice(lt))); break; }
      const inner = src.slice(lt + 1, gt);
      const m = inner.match(/^(\/?)([a-zA-Z][\w-]*)\b([\s\S]*)$/);
      i = gt + 1;
      if (!m) continue;
      const close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3] || '';
      if (!close && (tag === 'script' || tag === 'style')) {
        const endTag = lower.indexOf('</' + tag, i);
        if (endTag < 0) break;
        const endGt = src.indexOf('>', endTag);
        i = endGt < 0 ? src.length : endGt + 1; continue;
      }
      if (!close && tag === 'title' && !state.title) {
        const endTag = lower.indexOf('</title', i);
        if (endTag >= 0) {
          state.title = stripTags(src.slice(i, endTag)).trim();
          const endGt = src.indexOf('>', endTag);
          i = endGt < 0 ? src.length : endGt + 1; continue;
        }
      }
      if (tag === 'br') { if (!close) appendText('\n'); continue; }
      if (close) {
        const arr = tagStacks.get(tag);
        if (arr && arr.length) popTo(arr[arr.length - 1]);
        continue;
      }
      if (/\/\s*$/.test(attrs)) continue; // self-closing
      const classM = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const classes = classM ? (classM[1] || classM[2] || '').toLowerCase().split(/\s+/) : [];
      const kind = classes.map(c => hasOwn(HTML_CLASS_KIND, c)
        ? HTML_CLASS_KIND[c] : null).find(Boolean) || null;
      const entry = { tag, kind, parts: [], seq: seqNo++, kinded: null };
      if (kind) found.push(entry);
      if (!['meta','link','img','input','hr'].includes(tag)) {
        entry.kinded = kind ? entry : kindedTop;
        if (!tagStacks.has(tag)) tagStacks.set(tag, []);
        tagStacks.get(tag).push(stack.length);
        stack.push(entry);
        kindedTop = entry.kinded;
      }
    }
    found.sort((a, b) => a.seq - b.seq);
    for (const e of found) {
      const text = e.parts.join('').replace(/[ \t]+/g, ' ')
        .replace(/ *\n */g, '\n').trim();
      if (text) state.blocks.push(block(e.kind, text));
    }
    return state;
  }
  function fadeInToFDX(xml) {
    // Fade In document.xml -> FDX. Handles the common shapes:
    // <paragraph type="Scene Heading"><text>..</text></paragraph>,
    // <Paragraph Type="..">, child <type>/<style> elements, <run><text>.
    // Linear indexOf scanning: the lazy paragraph regex rescanned
    // to EOF from every unclosed <paragraph> (quadratic).
    const TYPE = { 'scene heading':'Scene Heading', 'sceneheading':'Scene Heading',
      'action':'Action', 'character':'Character', 'dialogue':'Dialogue', 'dialog':'Dialogue',
      'parenthetical':'Parenthetical', 'transition':'Transition', 'shot':'Shot',
      'general':'General', 'centered':'General' };
    const src = String(xml || '');
    const lower = src.toLowerCase();
    let title = '';
    const tAt = lower.indexOf('<title');
    if (tAt >= 0) {
      const tGt = src.indexOf('>', tAt);
      const tEnd = tGt >= 0 ? lower.indexOf('</title', tGt) : -1;
      if (tEnd >= 0) title = stripTags(src.slice(tGt + 1, tEnd)).trim();
    }
    const parts = [];
    let i = 0;
    while (i < src.length) {
      const at = lower.indexOf('<paragraph', i);
      if (at < 0) break;
      const after = src[at + 10];
      if (after && /[\w-]/.test(after)) { i = at + 10; continue; }
      const gt = src.indexOf('>', at);
      if (gt < 0) break;
      const attrs = src.slice(at + 10, gt);
      if (/\/\s*$/.test(attrs)) { i = gt + 1; continue; }
      const closeAt = lower.indexOf('</paragraph', gt + 1);
      if (closeAt < 0) break; // unclosed: nothing well-formed follows
      const inner = src.slice(gt + 1, closeAt);
      const innerLower = lower.slice(gt + 1, closeAt);
      i = closeAt + 11;
      let type = (attrs.match(/\btype\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
      if (!type) {
        for (const child of ['type', 'style']) {
          const cAt = innerLower.indexOf('<' + child);
          if (cAt < 0) continue;
          const cGt = inner.indexOf('>', cAt);
          const cEnd = cGt >= 0 ? innerLower.indexOf('</' + child, cGt) : -1;
          if (cEnd >= 0) { type = stripTags(inner.slice(cGt + 1, cEnd)).trim(); break; }
        }
      }
      const fdxType = TYPE[type.toLowerCase()] || 'Action';
      const texts = [];
      let j = 0;
      while (j < inner.length) {
        const xAt = innerLower.indexOf('<text', j);
        if (xAt < 0) break;
        const xAfter = inner[xAt + 5];
        if (xAfter && /[\w-]/.test(xAfter)) { j = xAt + 5; continue; }
        const xGt = inner.indexOf('>', xAt);
        if (xGt < 0) break;
        const xEnd = innerLower.indexOf('</text', xGt + 1);
        if (xEnd < 0) break;
        texts.push(unescapeEntities(inner.slice(xGt + 1, xEnd)));
        j = xEnd + 6;
      }
      let text = texts.length ? texts.join('')
        : stripTags(inner.replace(/<(?:type|style)\b[^>]*>[\s\S]*?<\/(?:type|style)>/gi, ''));
      text = text.trim();
      if (text) parts.push('<Paragraph Type="' + fdxType + '"><Text>' + esc(text) + '</Text></Paragraph>');
    }
    if (!parts.length) return null;
    return '<?xml version="1.0" encoding="UTF-8"?>\n<FinalDraft DocumentType="Script" Version="3">\n' +
      '<Content>\n' + parts.join('\n') + '\n</Content>\n' +
      (title ? '<TitlePage><Content><Paragraph Alignment="Center"><Text>' + esc(title) +
        '</Text></Paragraph></Content></TitlePage>\n' : '') +
      '</FinalDraft>\n';
  }
  async function importForeign(name, bytes) {
    const warnings = [];
    const ext = (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    const data = toBytes(bytes);
    const isZip = data.length > 4 && data[0] === 0x50 && data[1] === 0x4B;
    try {
      if (ext === 'highland' || (isZip && ext === 'fountain')) {
        if (isZip) {
          const { entries, warnings:w } = await readZipEntriesAsync(data);
          warnings.push(...w);
          const entry = entries.find(e => /\.fountain$/i.test(e.name) &&
              !e.name.includes('__MACOSX')) ||
            entries.find(e => /\.(txt|md)$/i.test(e.name) && !e.name.includes('__MACOSX')) ||
            entries.find(e => !e.name.includes('__MACOSX') && !e.name.endsWith('/'));
          if (!entry) { warnings.push('No screenplay text found inside .highland file.');
            return { state:normalizeState(null), warnings, format:'highland' }; }
          return { state:parseFountain(decodeText(entry.data)), warnings, format:'highland' };
        }
        warnings.push('.highland file was not a zip; read as Fountain text.');
        return { state:parseFountain(decodeText(data)), warnings, format:'highland' };
      }
      if (ext === 'celtx') {
        if (!isZip) { warnings.push('.celtx file was not a zip archive.');
          return { state:normalizeState(null), warnings, format:'celtx' }; }
        const { entries, warnings:w } = await readZipEntriesAsync(data);
        warnings.push(...w);
        const entry = entries.find(e => /script\.html$/i.test(e.name)) ||
          entries.find(e => /\.html?$/i.test(e.name));
        if (!entry) { warnings.push('No script.html found inside .celtx file.');
          return { state:normalizeState(null), warnings, format:'celtx' }; }
        const parsed = parseHTMLScript(decodeText(entry.data));
        if (!parsed.blocks.length) warnings.push('No classed screenplay elements found in Celtx script.html.');
        return { state:normalizeState(parsed), warnings, format:'celtx' };
      }
      if (ext === 'fadein') {
        let xml = null;
        if (isZip) {
          const { entries, warnings:w } = await readZipEntriesAsync(data);
          warnings.push(...w);
          const entry = entries.find(e => /document\.xml$/i.test(e.name)) ||
            entries.find(e => /\.xml$/i.test(e.name));
          if (entry) xml = decodeText(entry.data);
          else warnings.push('No document.xml found inside .fadein file.');
        } else xml = decodeText(data);
        const fdx = xml && fadeInToFDX(xml);
        if (!fdx) { warnings.push('Could not convert Fade In document.xml to FDX.');
          return { state:normalizeState(null), warnings, format:'fadein' }; }
        return { state:parseFDX(fdx), warnings, format:'fadein' };
      }
      if (ext === 'html' || ext === 'htm') {
        const html = decodeText(data);
        const parsed = parseHTMLScript(html);
        if (parsed.blocks.length) return { state:normalizeState(parsed), warnings, format:'html' };
        warnings.push('No classed screenplay elements in HTML; fell back to plain text.');
        const text = stripTags(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''));
        return { state:parseFountain(text), warnings, format:'html' };
      }
      if (ext === 'txt' || ext === 'fountain' || ext === 'md' || !ext) {
        const text = decodeText(data);
        if (!text.trim()) warnings.push('File is empty; nothing to import.');
        else {
          const bad = (text.match(/[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
          if (bad > 0 && bad / text.length > 0.02)
            warnings.push('File does not look like plain text (binary/garbage data); imported as Fountain anyway.');
        }
        return { state:parseFountain(text), warnings,
          format: ext === 'fountain' ? 'fountain' : 'txt' };
      }
      if (isZip) {
        warnings.push('Unknown extension ".' + ext + '"; looked inside the zip archive.');
        const { entries, warnings:w } = await readZipEntriesAsync(data);
        warnings.push(...w);
        const fountain = entries.find(e => /\.fountain$/i.test(e.name));
        if (fountain) return { state:parseFountain(decodeText(fountain.data)), warnings, format:'unknown' };
        const html = entries.find(e => /\.html?$/i.test(e.name));
        if (html) return { state:normalizeState(parseHTMLScript(decodeText(html.data))), warnings, format:'unknown' };
        const xml = entries.find(e => /\.xml$/i.test(e.name));
        if (xml) { const fdx = fadeInToFDX(decodeText(xml.data));
          if (fdx) return { state:parseFDX(fdx), warnings, format:'unknown' }; }
        warnings.push('Nothing recognizable inside the archive.');
        return { state:normalizeState(null), warnings, format:'unknown' };
      }
      warnings.push('Unknown extension ".' + ext + '"; read as plain text.');
      return { state:parseFountain(decodeText(data)), warnings, format:'unknown' };
    } catch (err) {
      warnings.push('Import failed: ' + err.message);
      return { state:normalizeState(null), warnings, format:ext || 'unknown' };
    }
  }

  /* ================= P3: RTF / DOCX export ================= */
  // Shared render model: current blocks (clean), optionally with deleted
  // blocks re-inserted as struck items and modify oldText attached.
  function exportItems(state, opts) {
    opts = opts || {};
    const changes = state.changes || [];
    const byBlock = {}; changes.forEach(c => { byBlock[c.blockId] = c; });
    const commentsByBlock = {};
    if (opts.includeComments) (state.comments || []).forEach(c => {
      (commentsByBlock[c.blockId] = commentsByBlock[c.blockId] || []).push(c); });
    const items = [];
    const deletedAfter = {}; const deletedFirst = [];
    if (opts.showChanges) changes.filter(c => c.type === 'delete').forEach(c => {
      const item = { kind:c.kind || 'action', text:stripNotes(c.oldText), blockId:c.blockId,
        change:'delete', comments:[] };
      if (c.afterBlockId) (deletedAfter[c.afterBlockId] = deletedAfter[c.afterBlockId] || []).push(item);
      else deletedFirst.push(item);
    });
    items.push(...deletedFirst);
    for (const b of (state.blocks || [])) {
      if (b.sub === 'boneyard') continue; // non-printing
      const raw = String(b.text || '');
      const notes = extractNotes(raw).notes.map(n => n.trim()).filter(Boolean);
      const text = stripNotes(raw);
      const change = opts.showChanges ? byBlock[b.id] : null;
      if (text || b.sub === 'pageBreak' ||
          (change && change.type === 'modify')) {
        items.push({ kind:b.kind, text, blockId:b.id, dual:b.dual || null,
          sub: b.sub || null,
          change: change ? change.type : null,
          oldText: change && change.type === 'modify' ? stripNotes(change.oldText) : '',
          notes: opts.includeComments ? notes : [],
          comments: commentsByBlock[b.id] || [] });
      } else if (opts.includeComments && (notes.length || commentsByBlock[b.id])) {
        items.push({ kind:b.kind, text:'', blockId:b.id, change:null, oldText:'',
          notes, comments:commentsByBlock[b.id] || [] });
      }
      if (deletedAfter[b.id]) items.push(...deletedAfter[b.id]);
    }
    // deleted items whose anchor block no longer exists: append at end
    const placedIds = new Set((state.blocks || []).map(b => b.id));
    Object.entries(deletedAfter).forEach(([anchor, arr]) => {
      if (!placedIds.has(anchor)) items.push(...arr); });
    return items;
  }
  // Twips relative to the 1.5in left / 1in right page margins, derived from
  // GEOMETRY: character 3.50-7.25in, parenthetical 3.00-5.50in (first line
  // 2.90in via fi/hanging -0.10in), dialogue 2.50-6.00in, transition right
  // edge 7.10in. before = extra space-before twips beyond the previous
  // paragraph's 240 (scene/shot total 2 blank lines).
  const ELEMENT_INDENT = {};
  for (const kind of KINDS) {
    const g = GEOMETRY.elements[kind];
    ELEMENT_INDENT[kind] = {
      li: Math.round((g.leftIn - 1.5) * 1440),
      ri: Math.round((7.5 - g.rightIn) * 1440),
      fi: Math.round((g.firstIndentIn || 0) * 1440),
      before: Math.max(0, (g.spaceBeforeLines - 1)) * 240,
    };
  }
  ELEMENT_INDENT.transition.li = 0; // right-aligned to the 7.10in edge
  const displayText = (kind, text) => CAPS_KINDS.includes(kind)
    ? String(text || '').toUpperCase() : String(text || '');
  function rtfEscape(t) {
    let out = '';
    for (const ch of String(t || '')) {
      const cp = ch.codePointAt(0);
      if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
      else if (ch === '\n') out += '\\line ';
      else if (cp < 32) continue;
      else if (cp < 128) out += ch;
      else if (cp <= 0xFFFF) out += '\\u' + (cp > 32767 ? cp - 65536 : cp) + '?';
      else { const v = cp - 0x10000;
        const hi = 0xD800 + (v >> 10), lo = 0xDC00 + (v & 0x3FF);
        out += '\\u' + (hi - 65536) + '?\\u' + (lo - 65536) + '?'; }
    }
    return out;
  }
  function toRTF(state, opts) {
    opts = opts || {};
    if (opts.includeComments == null && state.settings && state.settings.includeCommentsPdf)
      opts = Object.assign({}, opts, { includeComments:true });
    const pageSize = opts.pageSize || (state.settings && state.settings.pageSize) || 'Letter';
    const paper = pageSize === 'A4' ? '\\paperw11906\\paperh16838' : '\\paperw12240\\paperh15840';
    // A4 keeps the fixed 60ch measure: right margin shrinks (1440 -> 1106).
    const margR = pageSize === 'A4' ? 1106 : 1440;
    const labels = opts.sceneLabels || labelMapFor(state);
    const tp = state.titlePage || {};
    const out = [];
    out.push('{\\rtf1\\ansi\\ansicpg1252\\deff0' +
      '{\\fonttbl{\\f0\\fmodern\\fcharset0 Courier New;}}' +
      '{\\colortbl;\\red192\\green0\\blue0;\\red0\\green128\\blue0;\\red0\\green0\\blue192;}' +
      paper + '\\margl2160\\margr' + margR + '\\margt1440\\margb1440' +
      '{\\footer \\pard\\qr\\plain\\f0\\fs24 {\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}.\\par}');
    const para = (kind, runs, extra) => {
      const ind = ELEMENT_INDENT[kind] || { li:0, ri:0 };
      const align = kind === 'centered' ? '\\qc' : (kind === 'transition' ? '\\qr' : '\\ql');
      const after = (kind === 'character' || kind === 'parenthetical') ? 0 : 240;
      const bold = (kind === 'sceneHeading' || kind === 'section') ? '\\b' : '';
      return '{\\pard\\plain\\f0\\fs24' + align + '\\li' + ind.li + '\\ri' + ind.ri +
        (ind.fi ? '\\fi' + ind.fi : '') + (ind.before ? '\\sb' + ind.before : '') +
        '\\sa' + after + '\\sl240\\slmult1' + bold + (extra || '') + ' ' + runs + '\\par}';
    };
    if (opts.titlePage !== false && (state.title || state.author)) {
      out.push('{\\pard\\plain\\f0\\fs24\\qc\\li0\\ri0\\sb4320\\sa240\\b ' +
        rtfEscape((state.title || 'UNTITLED').toUpperCase()) + '\\par}');
      if (state.author) {
        out.push(para('centered', rtfEscape('written by')));
        out.push(para('centered', rtfEscape(state.author)));
      }
      if (tp.draftDate) out.push(para('centered', rtfEscape(tp.draftDate)));
      if (tp.contact) out.push('{\\pard\\plain\\f0\\fs24\\ql\\sb3168\\sa0 ' + rtfEscape(tp.contact) + '\\par}');
      if (tp.copyright) out.push(para('action', rtfEscape(tp.copyright)));
      out.push('\\page');
    }
    const rtfRuns = text => parseEmphasis(text).map(r => {
      const style = (r.bold ? '\\b' : '') + (r.italic ? '\\i' : '') +
        (r.underline ? '\\ul' : '');
      return style ? '{' + style + ' ' + rtfEscape(r.text) + '}' : rtfEscape(r.text);
    }).join('');
    for (const item of exportItems(state, opts)) {
      let runs = '';
      if (opts.sceneNumbers && item.kind === 'sceneHeading' && labels[item.blockId])
        runs += rtfEscape(labels[item.blockId]) + '\\tab ';
      if (item.change === 'delete')
        runs += '{\\cf1\\strike ' + rtfRuns(displayText(item.kind, item.text)) + '}';
      else if (item.change === 'modify')
        runs += '{\\cf1\\strike ' + rtfRuns(displayText(item.kind, item.oldText)) + '} ' +
          '{\\cf2\\ul ' + rtfRuns(displayText(item.kind, item.text)) + '}';
      else if (item.change === 'insert')
        runs += '{\\cf2\\ul ' + rtfRuns(displayText(item.kind, item.text)) + '}';
      else runs += rtfRuns(displayText(item.kind, item.text));
      if (opts.sceneNumbers && item.kind === 'sceneHeading' && labels[item.blockId])
        runs += '\\tab ' + rtfEscape(labels[item.blockId]);
      if (item.text || item.change) out.push(para(item.kind, runs));
      if (opts.includeComments) {
        (item.notes || []).forEach(n => out.push(para('action',
          '{\\i\\cf3 ' + rtfEscape('[[' + n + ']]') + '}')));
        (item.comments || []).forEach(c => {
          out.push(para('action', '{\\i\\cf3 ' +
            rtfEscape('[' + (c.author || 'Comment') + ': ' + c.text + ']') + '}'));
          (c.replies || []).forEach(r => out.push(para('action',
            '{\\i\\cf3 ' + rtfEscape('[' + (r.author || 'Reply') + ': ' + r.text + ']') + '}')));
        });
      }
    }
    out.push('}');
    return out.join('\n') + '\n';
  }
  function toDOCX(state, opts) {
    opts = opts || {};
    if (opts.includeComments == null && state.settings && state.settings.includeCommentsPdf)
      opts = Object.assign({}, opts, { includeComments:true });
    const pageSize = opts.pageSize || (state.settings && state.settings.pageSize) || 'Letter';
    const pg = pageSize === 'A4' ? { w:11906, h:16838 } : { w:12240, h:15840 };
    const labels = opts.sceneLabels || labelMapFor(state);
    const tp = state.titlePage || {};
    const run = (text, o) => {
      o = o || {};
      const one = (chunk, style) => {
        const rPr = '<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' +
          (style.bold ? '<w:b/>' : '') + (style.italic ? '<w:i/>' : '') +
          (style.strike ? '<w:strike/>' : '') +
          (style.underline ? '<w:u w:val="single"/>' : '') +
          (style.color ? '<w:color w:val="' + esc(style.color) + '"/>' : '') +
          '<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>';
        const parts = String(chunk == null ? '' : chunk).split('\n');
        const body = parts.map((p, i) => (i ? '<w:br/>' : '') +
          '<w:t xml:space="preserve">' + esc(p) + '</w:t>').join('');
        return '<w:r>' + rPr + body + '</w:r>';
      };
      if (o.plain) return one(text, o);
      return parseEmphasis(String(text == null ? '' : text)).map(r => one(r.text, {
        bold: o.bold || r.bold, italic: o.italic || r.italic,
        underline: o.underline || r.underline, strike: o.strike, color: o.color,
      })).join('');
    };
    const para = (kind, runs, o) => {
      o = o || {};
      const ind = ELEMENT_INDENT[kind] || { li:0, ri:0 };
      const jc = kind === 'centered' ? 'center' : (kind === 'transition' ? 'right' : 'left');
      const after = o.after != null ? o.after
        : ((kind === 'character' || kind === 'parenthetical') ? 0 : 240);
      return '<w:p><w:pPr><w:spacing w:after="' + after + '"' +
        (ind.before ? ' w:before="' + ind.before + '"' : '') +
        ' w:line="240" w:lineRule="auto"/>' +
        '<w:ind w:left="' + (o.li != null ? o.li : ind.li) + '" w:right="' + ind.ri + '"' +
        (ind.fi ? ' w:hanging="' + (-ind.fi) + '"' : '') + '/>' +
        '<w:jc w:val="' + (o.jc || jc) + '"/></w:pPr>' + runs + '</w:p>';
    };
    const body = [];
    if (opts.titlePage !== false && (state.title || state.author)) {
      body.push(para('centered', run((state.title || 'UNTITLED').toUpperCase(), { bold:true }),
        { after:240 }));
      if (state.author) {
        body.push(para('centered', run('written by')));
        body.push(para('centered', run(state.author)));
      }
      if (tp.draftDate) body.push(para('centered', run(tp.draftDate)));
      if (tp.contact) body.push(para('action', run(tp.contact)));
      if (tp.copyright) body.push(para('action', run(tp.copyright)));
      body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    for (const item of exportItems(state, opts)) {
      const bold = item.kind === 'sceneHeading' || item.kind === 'section';
      let runs = '';
      if (opts.sceneNumbers && item.kind === 'sceneHeading' && labels[item.blockId])
        runs += run(labels[item.blockId] + '   ', { bold });
      if (item.change === 'delete')
        runs += run(displayText(item.kind, item.text), { bold, strike:true, color:'C00000' });
      else if (item.change === 'modify')
        runs += run(displayText(item.kind, item.oldText), { bold, strike:true, color:'C00000' }) +
          run(' ' + displayText(item.kind, item.text), { bold, underline:true, color:'008000' });
      else if (item.change === 'insert')
        runs += run(displayText(item.kind, item.text), { bold, underline:true, color:'008000' });
      else runs += run(displayText(item.kind, item.text), { bold });
      if (opts.sceneNumbers && item.kind === 'sceneHeading' && labels[item.blockId])
        runs += run('   ' + labels[item.blockId], { bold });
      if (item.text || item.change) body.push(para(item.kind, runs));
      if (opts.includeComments) {
        (item.notes || []).forEach(n => body.push(para('action',
          run('[[' + n + ']]', { italic:true, color:'0000C0' }))));
        (item.comments || []).forEach(c => {
          body.push(para('action', run('[' + (c.author || 'Comment') + ': ' + c.text + ']',
            { italic:true, color:'0000C0' })));
          (c.replies || []).forEach(r => body.push(para('action',
            run('[' + (r.author || 'Reply') + ': ' + r.text + ']',
              { italic:true, color:'0000C0' }))));
        });
      }
    }
    const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="' + pg.w + '" w:h="' + pg.h + '"/>' +
      '<w:pgMar w:top="1440" w:right="' + (pageSize === 'A4' ? 1106 : 1440) +
      '" w:bottom="1440" w:left="2160" ' +
      'w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '</Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '</Relationships>';
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<dc:title>' + esc(state.title || 'Untitled') + '</dc:title>' +
      '<dc:creator>' + esc(authorOf(state)) + '</dc:creator></cp:coreProperties>';
    return zipStore([
      { name:'[Content_Types].xml', data:contentTypes },
      { name:'_rels/.rels', data:rels },
      { name:'word/document.xml', data:documentXml },
      { name:'docProps/core.xml', data:core },
    ]);
  }

  /* ================= P3: printable HTML reports ================= */
  function indexCardsHTML(state, opts) {
    opts = opts || {};
    const labels = labelMapFor(state);
    const threadById = Object.create(null); (state.threads || []).forEach(t => { threadById[t.id] = t; });
    const cards = scenesOf(state.blocks || []).map(s => {
      const meta = metaOf(state, s.id);
      const threads = (meta.threads || []).map(id => threadById[id]).filter(Boolean)
        .map(t => '<span class="threadDot" style="background:' + esc(safeColor(t.color)) + '"></span>' +
          '<span class="threadName">' + esc(t.name) + '</span>').join(' ');
      return '<div class="indexCard"><div class="cardLabel">' +
        esc(labels[s.id] || String(s.index)) + '</div>' +
        '<div class="cardHeading">' + esc(s.heading) + '</div>' +
        (meta.synopsis ? '<div class="cardSynopsis">' + esc(meta.synopsis) + '</div>' : '') +
        '<div class="cardMeta">' + esc(s.characters.join(', ')) + '</div>' +
        '<div class="cardMeta">' + esc(formatEighths(s.eighths)) + ' · ' +
        esc(meta.status || 'Draft') + '</div>' +
        (threads ? '<div class="cardThreads">' + threads + '</div>' : '') + '</div>';
    });
    let html = '';
    for (let i = 0; i < cards.length; i += 4)
      html += '<div class="cardPage" style="display:grid;grid-template-columns:1fr 1fr;' +
        'gap:0.25in;page-break-after:always">' + cards.slice(i, i + 4).join('') + '</div>';
    return html;
  }
  function storyboardHTML(state) {
    const sc = scenesOf(state.blocks || []);
    const sceneById = Object.create(null); sc.forEach(s => { sceneById[s.id] = s; });
    const perSceneCount = Object.create(null);
    const shots = (state.shots || []).slice().sort((a, b) => {
      const sa = sceneById[a.sceneId], sb = sceneById[b.sceneId];
      return ((sa ? sa.index : 9999) - (sb ? sb.index : 9999));
    });
    const cells = shots.map(sh => {
      const scene = sceneById[sh.sceneId];
      const i = perSceneCount[sh.sceneId] = (perSceneCount[sh.sceneId] || 0) + 1;
      const num = scene ? shotLabel(scene.index, i - 1) : '?';
      const img = safeShotImage(sh.image)
        ? '<img class="shotImage" src="' + esc(sh.image) + '" alt="">'
        : '<div class="shotPlaceholder">No image</div>';
      return '<div class="storyboardCell">' + img +
        '<div class="shotNumber">' + esc(num) + '</div>' +
        (scene ? '<div class="shotScene">' + esc(scene.heading) + '</div>' : '') +
        '<div class="shotDesc">' + esc(sh.desc || '') + '</div>' +
        '<div class="shotMeta">' + esc([sh.size, sh.movement, sh.lens].filter(Boolean).join(' · ')) + '</div>' +
        (sh.notes ? '<div class="shotNotes">' + esc(sh.notes) + '</div>' : '') + '</div>';
    });
    return '<div class="storyboardGrid" style="display:grid;' +
      'grid-template-columns:repeat(auto-fill,minmax(2.4in,1fr));gap:0.2in">' +
      cells.join('') + '</div>';
  }
  function scheduleHTML(state) {
    const board = stripboardData(state);
    const stripRow = st => '<tr class="strip ' + esc(st.colorClass) + '"><td>' + esc(st.label) +
      '</td><td>' + esc(st.heading) + '</td><td>' + esc(st.formatEighths) + '</td><td>' +
      esc(st.characters.join(', ')) + '</td></tr>';
    let html = '<div class="stripboard">';
    board.days.forEach((d, i) => {
      html += '<h2>' + esc(d.label || ('Day ' + (i + 1))) +
        (d.date ? ' · ' + esc(d.date) : '') + ' · ' + esc(formatEighths(d.totalEighths)) + '</h2>' +
        '<table class="stripTable"><thead><tr><th>Scene</th><th>Heading</th><th>Pages</th>' +
        '<th>Cast</th></tr></thead><tbody>' + d.strips.map(stripRow).join('') + '</tbody></table>';
    });
    if (board.unassigned.length)
      html += '<h2>Unassigned</h2><table class="stripTable"><tbody>' +
        board.unassigned.map(stripRow).join('') + '</tbody></table>';
    html += '</div>';
    const dood = doodData(state);
    if (dood.cast.length && dood.days.length) {
      html += '<div class="dood"><h2>Day Out of Days</h2><table class="doodTable"><thead><tr><th>Cast</th>' +
        dood.days.map(d => '<th>' + esc(d) + '</th>').join('') + '<th>Days</th></tr></thead><tbody>' +
        dood.cast.map((c, i) => '<tr><td>' + esc(c) + '</td>' +
          dood.codes[i].map(v => '<td>' + (v === 'W' ? '● W' : esc(v)) + '</td>').join('') +
          '<td>' + dood.counts[i] + '</td></tr>').join('') +
        '</tbody></table></div>';
    }
    return html;
  }
  function sceneReportHTML(rows) {
    return '<table class="sceneReport"><thead><tr><th>Scene</th><th>Heading</th><th>Location</th>' +
      '<th>INT/EXT</th><th>Day/Night</th><th>Characters</th><th>Threads</th><th>Status</th>' +
      '<th>Pages</th><th>Synopsis</th></tr></thead><tbody>' +
      (rows || []).map(r => '<tr><td>' + esc(r.label) + '</td><td>' + esc(r.heading) +
        '</td><td>' + esc(r.location) + '</td><td>' + esc(r.intExt) + '</td><td>' +
        esc(r.dayNight) + '</td><td>' + esc((r.characters || []).join(', ')) + '</td><td>' +
        esc((r.threads || []).join(', ')) + '</td><td>' + esc(r.status) + '</td><td>' +
        esc(r.formatEighths) + '</td><td>' + esc(r.synopsis || '') + '</td></tr>').join('') +
      '</tbody></table>';
  }

  /* ================= P4: templates =================
     Widths are wrap widths in characters (Courier 12pt), linesPerPage the
     usable lines at that template's spacing. They differ by real convention:
     feature/short/TV drama use standard screenplay format (~54 lines);
     multi-cam sitcom is double-spaced with a wider dialogue column, so far
     fewer lines fit a page; stage plays centre the character cue above a
     wide dialogue block; comic scripts are panel-by-panel prose, so the
     "slugline" is a page/panel heading and captions sit centred. */
  const TEMPLATES = [
    { id:'feature', name:'Feature Film', pageSize:'Letter', linesPerPage:54,
      description:'Standard feature screenplay format: ~90–120 pages, one page ≈ one minute, three-act structure.',
      widths:{ action:60, dialogue:35, parenthetical:25, character:37 },
      acts:['Act One','Act Two','Act Three'],
      sampleKinds:['section','sceneHeading','action','character','dialogue'] },
    { id:'short', name:'Short Film', pageSize:'Letter', linesPerPage:54,
      description:'Short film in standard screenplay format: a single situation, escalation and a turn, usually under 15 pages.',
      widths:{ action:60, dialogue:35, parenthetical:25, character:37 },
      acts:['Opening','Escalation','Ending'],
      sampleKinds:['section','sceneHeading','action','character','dialogue'] },
    { id:'tv-hour', name:'TV Hour (Drama)', pageSize:'Letter', linesPerPage:54,
      description:'One-hour TV drama: teaser, four acts broken by commercial breaks, and a tag. ~52–60 pages.',
      widths:{ action:60, dialogue:35, parenthetical:25, character:37 },
      acts:['Teaser','Act One','Act Two','Act Three','Act Four','Tag'],
      sampleKinds:['section','sceneHeading','action','character','dialogue'] },
    { id:'tv-half', name:'TV Half-Hour', pageSize:'Letter', linesPerPage:54,
      description:'Half-hour TV (single-camera comedy/drama): cold open, two acts and a tag. ~30 pages.',
      widths:{ action:60, dialogue:35, parenthetical:25, character:37 },
      acts:['Cold Open','Act One','Act Two','Tag'],
      sampleKinds:['section','sceneHeading','action','character','dialogue'] },
    { id:'sitcom', name:'Sitcom (Multi-Cam)', pageSize:'Letter', linesPerPage:32,
      description:'Multi-camera sitcom: dialogue is double-spaced in a wider column, stage directions in caps, so a page holds far fewer lines (~32) and the script runs ~45–55 pages for 22 minutes.',
      widths:{ action:60, dialogue:45, parenthetical:35, character:40 },
      acts:['Cold Open','Act One','Act Two','Tag'],
      sampleKinds:['section','sceneHeading','action','character','dialogue'] },
    { id:'stage', name:'Stage Play', pageSize:'A4', linesPerPage:48,
      description:'Stage play: character cue centred above a wide dialogue block, stage directions as action. Roughly a minute a page at a slower, spoken pace.',
      widths:{ action:55, dialogue:50, parenthetical:35, character:30 },
      acts:['Act One','Act Two'],
      sampleKinds:['section','action','character','dialogue'] },
    { id:'comic', name:'Comic / Graphic Novel', pageSize:'Letter', linesPerPage:48,
      description:'Comic script: page and panel headings instead of sluglines, panel description as action, captions centred, dialogue kept short for lettering.',
      widths:{ action:60, dialogue:32, parenthetical:28, character:36 },
      acts:['Opening','Rising Action','Climax','Resolution'],
      sampleKinds:['section','sceneHeading','action','centered','character','dialogue'] },
  ];
  const templateById = id => TEMPLATES.find(t => t.id === id) || TEMPLATES[0];
  // Sample opening per template: [kind, text] pairs for the first act; the
  // remaining acts get a section + a placeholder scene/panel to fill in.
  const TEMPLATE_OPENINGS = {
    feature: [['sceneHeading','INT. APARTMENT - MORNING'],
      ['action','Sunlight cuts through the blinds. MARA (30s) stares at an unopened letter on the table.'],
      ['character','MARA'], ['dialogue','Not today.']],
    short: [['sceneHeading','EXT. BUS STOP - DAWN'],
      ['action','An empty road. ION (17) holds two tickets and watches the horizon.'],
      ['character','ION'], ['dialogue','One more minute.']],
    'tv-hour': [['sceneHeading','INT. POLICE STATION - NIGHT'],
      ['action','Fluorescent hum. DETECTIVE VERA pins a photograph to the board — the third one this week.'],
      ['character','VERA'], ['dialogue','Same street. Same hour.']],
    'tv-half': [['sceneHeading','INT. COFFEE SHOP - DAY'],
      ['action','LENA slides into the booth opposite her brother, already mid-argument.'],
      ['character','LENA'], ['dialogue','You told Mum WHAT?']],
    sitcom: [['sceneHeading','INT. LIVING ROOM - DAY'],
      ['action','DAD ENTERS WITH A TROPHY HE CLEARLY DID NOT WIN.'],
      ['character','DAD'], ['dialogue','Family, your champion has returned.']],
    stage: [['action','A bare stage. One chair, one window of light. ELENA stands at the window, back to us.'],
      ['character','ELENA'], ['dialogue','You came back to a house that no longer waits for you.']],
    comic: [['sceneHeading','PAGE 1, PANEL 1'],
      ['action','WIDE: a flooded city at dawn. A lone figure rows between rooftops.'],
      ['centered','CAPTION: The water took the streets first.'],
      ['character','NARRATOR'], ['dialogue','Then it took everything else.']],
  };
  function templateState(id, opts) {
    opts = opts || {};
    const tpl = templateById(id);
    const blocks = [];
    tpl.acts.forEach((act, i) => {
      blocks.push(block('section', act.toUpperCase()));
      if (i === 0) (TEMPLATE_OPENINGS[tpl.id] || TEMPLATE_OPENINGS.feature)
        .forEach(([kind, text]) => blocks.push(block(kind, text)));
      else if (tpl.id === 'stage') blocks.push(block('action', 'Lights up.'));
      else if (tpl.id === 'comic') blocks.push(block('sceneHeading', 'PAGE ' + (i * 5 + 1) + ', PANEL 1'),
        block('action', ''));
      else blocks.push(block('sceneHeading', 'INT. '), block('action', ''));
    });
    return normalizeState({
      title: String(opts.title || ''), author: String(opts.author || ''),
      blocks, templateId: tpl.id,
      titlePage: { contact:'', draftDate:'', copyright:'' },
      settings: { pageSize: tpl.pageSize, templateId: tpl.id, language:'en' },
      beats: tpl.acts.map((act, i) => ({ title: act, synopsis:'', act,
        color:'#f07818', x: i * 220, y: 0, links: [] })),
    });
  }

  /* ================= P4: i18n (EN / RO, identical key sets) ================= */
  const I18N = {
    en: {
      editor:'Editor', corkboard:'Corkboard', beats:'Beats', schedule:'Schedule',
      production:'Production', outline:'Outline', bible:'Bible', scratchpad:'Scratchpad',
      analytics:'Analytics', budget:'Budget', callsheets:'Call Sheets',
      coverage:'Coverage', continuity:'Continuity', doctor:'Script Doctor',
      tableread:'Table Read', package:'Production Package',
      focus:'Focus', typewriter:'Typewriter', theme:'Theme', zen:'Zen',
      titlePage:'Title Page', snapshots:'Snapshots', help:'Help',
      trackChanges:'Track Changes', thesaurus:'Thesaurus', export:'Export',
      exportPdf:'Export PDF', save:'Save', scenes:'Scenes', newScene:'New Scene',
      sceneInspector:'Scene Inspector',
      find:'Find', replace:'Replace', replaceAll:'Replace All', matchCase:'Match case',
      useRegex:'Use regex', findNext:'Find next', findPrevious:'Find previous',
      noMatches:'No matches', matchesCount:'{count} matches',
      shots:'Shots', shotList:'Shot List', addShot:'Add Shot', shotSize:'Shot size',
      movement:'Movement', lens:'Lens', breakdown:'Breakdown', addTag:'Add Tag',
      category:'Category', description:'Description', element:'Element',
      add:'Add', delete:'Delete', edit:'Edit', cancel:'Cancel', close:'Close',
      exportCsv:'Export CSV', total:'Total', notes:'Notes', name:'Name', date:'Date',
      location:'Location', cast:'Cast', crew:'Crew', weather:'Weather',
      callTime:'Call time', yes:'Yes', no:'No', ok:'OK', search:'Search',
      settings:'Settings', language:'Language', open:'Open', new:'New',
      untitled:'Untitled', author:'Author', title:'Title', page:'Page', pages:'Pages',
      scene:'Scene', character:'Character', dialogue:'Dialogue', action:'Action',
      transition:'Transition',
      addBudgetItem:'Add Budget Item', aboveLine:'Above the line',
      belowLine:'Below the line', subtotal:'Subtotal', grandTotal:'Grand total',
      currency:'Currency', exchangeRates:'Exchange rates', quantity:'Quantity',
      rate:'Rate', unit:'Unit', account:'Account', suggestBudget:'Suggest from script',
      convertedTotal:'Converted total', categoryTotal:'Category total',
      callSheet:'Call Sheet', generalCall:'General call', castCall:'Cast call',
      crewCall:'Crew call', hospital:'Nearest hospital', emergency:'Emergency',
      shootDay:'Shoot day', dayLabel:'Day', printCallSheet:'Print Call Sheet',
      scenesToday:'Scenes today', totalPagesEighths:'Total pages (eighths)',
      sync:'Sync', syncFolder:'Sync folder', syncNow:'Sync now', lastSync:'Last sync',
      neverSynced:'Never synced', inSync:'In sync', push:'Push', pull:'Pull',
      conflict:'Conflict', noRemote:'No remote copy', noLocal:'No local copy',
      syncInterval:'Sync interval (minutes)',
      collab:'Collaboration', collaborators:'Collaborators', presence:'Presence',
      online:'Online', offline:'Offline', yourName:'Your name', yourColor:'Your color',
      joinSession:'Join session', leaveSession:'Leave session',
      editingNow:'{name} is editing',
      updates:'Updates', checkForUpdates:'Check for updates', tutorialReplay:'Replay tutorial',
      writeStripToggle:'Toggle storyboard strip in Write',
      updateAvailable:'Update available: {version}', upToDate:'You are up to date',
      updateFeedUrl:'Update feed URL', checkOnStart:'Check for updates on start',
      currentVersion:'Current version', latestVersion:'Latest version',
      downloadUpdate:'Download update', updChecking:'Checking for updates…', updDownloading:'Downloading update…', updVerifying:'Verifying download (sha256)…', updInstalling:'Installing silently…', updRestarting:'Restarting into the new version…', updCancel:'Cancel', updPostpone:'Later', updInstallRestart:'Install and restart', updCancelled:'Update cancelled.',
      templates:'Templates', newFromTemplate:'New from template',
      tpl_feature:'Feature Film',
      tpl_feature_desc:'Standard feature screenplay, three acts, ~90–120 pages.',
      tpl_short:'Short Film',
      tpl_short_desc:'A single situation and a turn, usually under 15 pages.',
      tpl_tv_hour:'TV Hour (Drama)',
      tpl_tv_hour_desc:'Teaser, four acts and a tag, ~52–60 pages.',
      tpl_tv_half:'TV Half-Hour',
      tpl_tv_half_desc:'Cold open, two acts and a tag, ~30 pages.',
      tpl_sitcom:'Sitcom (Multi-Cam)',
      tpl_sitcom_desc:'Double-spaced dialogue, wider column, ~45–55 pages.',
      tpl_stage:'Stage Play',
      tpl_stage_desc:'Centred character cue above wide dialogue.',
      tpl_comic:'Comic / Graphic Novel',
      tpl_comic_desc:'Page and panel headings, captions, short dialogue.',
      saved:'Saved', exported:'Exported', error:'Something went wrong',
      deleted:'Deleted', added:'Added', syncComplete:'Sync complete',
      updateFound:'Update found',
      welcome:'Welcome', chooseTemplate:'Choose a template', apply:'Apply',
      print:'Print', import:'Import', backup:'Backup', restore:'Restore',
      role:'Role', amount:'Amount', printBudget:'Print Budget Topsheet',
      modeWrite:'Write', modePlan:'Plan', modeProduce:'Produce', modeAnalyze:'Analyze',
      threads:'Threads', storyboard:'Storyboard', reports:'Reports',
      readability:'Readability', bechdel:'Bechdel', compareVersions:'Compare versions',
      commandPalette:'Command palette', palettePlaceholder:'Type a command, view or setting…',
      paletteEmpty:'No matching command.', inspector:'Inspector',
      toggleInspector:'Toggle inspector', toggleNavigator:'Toggle scene navigator',
      moreActions:'More actions', unsaved:'Unsaved to file', savedState:'Saved',
      words:'words', elementType:'Element', settingsTitle:'Settings',
      themeDark:'Dark', themeLight:'Light', themeSepia:'Sepia', zoom:'Zoom',
      newScreenplay:'New screenplay', openScreenplay:'Open…', saveAs:'Save As…',
      exportAs:'Export as…', printAction:'Print', undo:'Undo', redo:'Redo',
      addScene:'Add scene', lockPages:'Lock pages', lockScenes:'Lock scene numbers',
      printCards:'Print index cards', printStoryboard:'Print storyboard',
      printSchedule:'Print schedule', hostCollab:'Host collaboration session',
      joinCollab:'Join collaboration session', sceneNumbers:'Scene numbers',
      revisionMode:'Revision mode', moveToScratchpad:'Move block to Scratchpad',
      shortcuts:'Keyboard shortcuts', bold:'Bold', italic:'Italic', underline:'Underline',
      slugline:'Slugline', parenthetical:'Parenthetical', shot:'Shot',
      centered:'Centered', section:'Section', backToEditor:'Back to editor',
      writingStarter:'Writing starter (snippets)', exampleProject:'Open example project',
      resetExampleProject:'Reset example project', shotTemplates:'Shot templates',
      sluglineBuilder:'Slugline builder',
      exportStoryboard:'Export storyboard…',
      elements:'Elements', elementsMenu:'Elements menu',
      general:'General', castList:'Cast List', newAct:'New Act',
      endOfAct:'End of Act', sequence:'Sequence', summary:'Summary',
      outline1:'Outline 1', outline2:'Outline 2', synopsis:'Synopsis',
      lyric:'Lyric', dualDialogue:'Dual Dialogue',
      sceneHeading:'Scene Heading',
    },
    ro: {
      editor:'Editor', corkboard:'Panou cu fișe', beats:'Momente-cheie',
      schedule:'Program de filmare', production:'Producție', outline:'Structură',
      bible:'Biblia scenariului', scratchpad:'Ciorne', analytics:'Analiză',
      budget:'Buget', callsheets:'Foi de chemare',
      coverage:'Acoperire', continuity:'Continuitate', doctor:'Doctor de scenariu',
      tableread:'Lectură la masă', package:'Pachet de producție',
      focus:'Concentrare', typewriter:'Mașină de scris', theme:'Temă', zen:'Zen',
      titlePage:'Pagină de titlu', snapshots:'Instantanee', help:'Ajutor',
      trackChanges:'Urmărire modificări', thesaurus:'Dicționar de sinonime',
      export:'Exportă', exportPdf:'Exportă PDF', save:'Salvează', scenes:'Scene',
      newScene:'Scenă nouă', sceneInspector:'Inspector de scenă',
      find:'Caută', replace:'Înlocuiește', replaceAll:'Înlocuiește tot',
      matchCase:'Respectă majusculele', useRegex:'Folosește regex',
      findNext:'Caută următorul', findPrevious:'Caută anteriorul',
      noMatches:'Niciun rezultat', matchesCount:'{count} rezultate',
      shots:'Cadre', shotList:'Listă de cadre', addShot:'Adaugă cadru',
      shotSize:'Plan', movement:'Mișcare', lens:'Obiectiv', breakdown:'Descompunere',
      addTag:'Adaugă etichetă', category:'Categorie', description:'Descriere',
      element:'Element',
      add:'Adaugă', delete:'Șterge', edit:'Editează', cancel:'Anulează',
      close:'Închide', exportCsv:'Exportă CSV', total:'Total', notes:'Note',
      name:'Nume', date:'Dată', location:'Locație', cast:'Distribuție', crew:'Echipă',
      weather:'Vreme', callTime:'Ora de chemare', yes:'Da', no:'Nu', ok:'OK',
      search:'Caută', settings:'Setări', language:'Limbă', open:'Deschide',
      new:'Nou', untitled:'Fără titlu', author:'Autor', title:'Titlu', page:'Pagină',
      pages:'Pagini', scene:'Scenă', character:'Personaj', dialogue:'Dialog',
      action:'Acțiune', transition:'Tranziție',
      addBudgetItem:'Adaugă element de buget', aboveLine:'Deasupra liniei',
      belowLine:'Sub linie', subtotal:'Subtotal', grandTotal:'Total general',
      currency:'Monedă', exchangeRates:'Cursuri de schimb', quantity:'Cantitate',
      rate:'Tarif', unit:'Unitate', account:'Cont',
      suggestBudget:'Sugerează din scenariu', convertedTotal:'Total convertit',
      categoryTotal:'Total pe categorie',
      callSheet:'Foaie de chemare', generalCall:'Chemare generală',
      castCall:'Chemare distribuție', crewCall:'Chemare echipă',
      hospital:'Cel mai apropiat spital', emergency:'Urgențe',
      shootDay:'Zi de filmare', dayLabel:'Ziua', printCallSheet:'Tipărește foaia de chemare',
      scenesToday:'Scenele de azi', totalPagesEighths:'Total pagini (optimi)',
      sync:'Sincronizare', syncFolder:'Dosar de sincronizare',
      syncNow:'Sincronizează acum', lastSync:'Ultima sincronizare',
      neverSynced:'Nesincronizat niciodată', inSync:'Sincronizat', push:'Trimite',
      pull:'Preia', conflict:'Conflict', noRemote:'Fără copie la distanță',
      noLocal:'Fără copie locală', syncInterval:'Interval de sincronizare (minute)',
      collab:'Colaborare', collaborators:'Colaboratori', presence:'Prezență',
      online:'Online', offline:'Offline', yourName:'Numele tău',
      yourColor:'Culoarea ta', joinSession:'Alătură-te sesiunii',
      leaveSession:'Părăsește sesiunea', editingNow:'{name} editează',
      updates:'Actualizări', checkForUpdates:'Verifică actualizări', tutorialReplay:'Reia tutorialul',
      writeStripToggle:'Arată/ascunde banda de cadre în Scrie',
      updateAvailable:'Actualizare disponibilă: {version}',
      upToDate:'Ești la zi', updateFeedUrl:'URL flux de actualizări',
      checkOnStart:'Verifică actualizări la pornire',
      currentVersion:'Versiunea curentă', latestVersion:'Ultima versiune',
      downloadUpdate:'Descarcă actualizarea', updChecking:'Se verifică actualizările…', updDownloading:'Se descarcă actualizarea…', updVerifying:'Se verifică descărcarea (sha256)…', updInstalling:'Se instalează silențios…', updRestarting:'Se repornește în versiunea nouă…', updCancel:'Anulează', updPostpone:'Mai târziu', updInstallRestart:'Instalează și repornește', updCancelled:'Actualizare anulată.',
      templates:'Șabloane', newFromTemplate:'Nou din șablon',
      tpl_feature:'Lungmetraj',
      tpl_feature_desc:'Scenariu standard de lungmetraj, trei acte, ~90–120 de pagini.',
      tpl_short:'Scurtmetraj',
      tpl_short_desc:'O singură situație și o răsturnare, de obicei sub 15 pagini.',
      tpl_tv_hour:'TV o oră (dramă)',
      tpl_tv_hour_desc:'Teaser, patru acte și final, ~52–60 de pagini.',
      tpl_tv_half:'TV jumătate de oră',
      tpl_tv_half_desc:'Deschidere la rece, două acte și final, ~30 de pagini.',
      tpl_sitcom:'Sitcom (multi-cameră)',
      tpl_sitcom_desc:'Dialog la două rânduri, coloană mai lată, ~45–55 de pagini.',
      tpl_stage:'Piesă de teatru',
      tpl_stage_desc:'Numele personajului centrat deasupra unui dialog lat.',
      tpl_comic:'Bandă desenată / roman grafic',
      tpl_comic_desc:'Titluri de pagină și panou, legende, dialog scurt.',
      saved:'Salvat', exported:'Exportat', error:'Ceva nu a mers bine',
      deleted:'Șters', added:'Adăugat', syncComplete:'Sincronizare încheiată',
      updateFound:'Actualizare găsită',
      welcome:'Bine ai venit', chooseTemplate:'Alege un șablon', apply:'Aplică',
      print:'Tipărește', import:'Importă', backup:'Copie de rezervă',
      restore:'Restaurează', role:'Rol', amount:'Sumă',
      printBudget:'Tipărește rezumatul bugetului',
      modeWrite:'Scrie', modePlan:'Planifică', modeProduce:'Producție', modeAnalyze:'Analizează',
      threads:'Fire narative', storyboard:'Storyboard', reports:'Rapoarte',
      readability:'Lizibilitate', bechdel:'Bechdel', compareVersions:'Compară versiuni',
      commandPalette:'Paletă de comenzi', palettePlaceholder:'Scrie o comandă, o vedere sau o setare…',
      paletteEmpty:'Nicio comandă potrivită.', inspector:'Inspector',
      toggleInspector:'Arată/ascunde inspectorul', toggleNavigator:'Arată/ascunde navigatorul de scene',
      moreActions:'Mai multe acțiuni', unsaved:'Nesalvat în fișier', savedState:'Salvat',
      words:'cuvinte', elementType:'Element', settingsTitle:'Setări',
      themeDark:'Întunecat', themeLight:'Luminos', themeSepia:'Sepia', zoom:'Zoom',
      newScreenplay:'Scenariu nou', openScreenplay:'Deschide…', saveAs:'Salvează ca…',
      exportAs:'Exportă ca…', printAction:'Tipărește', undo:'Anulează', redo:'Refă',
      addScene:'Adaugă scenă', lockPages:'Blochează paginile', lockScenes:'Blochează numerele scenelor',
      printCards:'Tipărește fișele', printStoryboard:'Tipărește storyboard-ul',
      printSchedule:'Tipărește programul', hostCollab:'Găzduiește sesiune de colaborare',
      joinCollab:'Alătură-te sesiunii de colaborare', sceneNumbers:'Numere de scenă',
      revisionMode:'Mod revizie', moveToScratchpad:'Mută blocul în Ciorne',
      shortcuts:'Scurtături de tastatură', bold:'Aldin', italic:'Cursiv', underline:'Subliniat',
      slugline:'Slugline', parenthetical:'Paranteză', shot:'Cadru',
      centered:'Centrat', section:'Secțiune', backToEditor:'Înapoi la editor',
      writingStarter:'Ajutor de scriere (fragmente)', exampleProject:'Deschide proiectul exemplu',
      resetExampleProject:'Resetează proiectul exemplu', shotTemplates:'Șabloane de cadre',
      sluglineBuilder:'Constructor de slugline',
      exportStoryboard:'Exportă storyboard…',
      elements:'Elemente', elementsMenu:'Meniu elemente',
      general:'General', castList:'Listă distribuție', newAct:'Act nou',
      endOfAct:'Sfârșit de act', sequence:'Secvență', summary:'Rezumat',
      outline1:'Schiță 1', outline2:'Schiță 2', synopsis:'Sinopsis',
      lyric:'Versuri', dualDialogue:'Dialog dual',
      sceneHeading:'Titlu de scenă',
    },
  };
  // Hyphenated template ids also resolve directly: t(lang, 'tpl_' + id).
  for (const lang of ['en','ro']) for (const id of ['tv-hour','tv-half']) {
    I18N[lang]['tpl_' + id] = I18N[lang]['tpl_' + id.replace('-','_')];
    I18N[lang]['tpl_' + id + '_desc'] = I18N[lang]['tpl_' + id.replace('-','_') + '_desc'];
  }
  const I18N_KEYS = Object.keys(I18N.en);
  function t(lang, key, vars) {
    const dict = I18N[lang] || I18N.en;
    let str = dict[key] != null ? dict[key] : (I18N.en[key] != null ? I18N.en[key] : key);
    if (vars) str = String(str).replace(/\{(\w+)\}/g,
      (m, k) => vars[k] != null ? String(vars[k]) : m);
    return str;
  }

  /* ================= P4: budget =================
     Currency conversion: budget.rates[c] is the value of 1 unit of currency
     c in RON (the base), e.g. rates = { RON:1, EUR:5, USD:4.6 } means
     1 EUR = 5 RON. So an amount A in budget.currency is worth
     A * rates[budget.currency] RON, and A * rates[budget.currency]/rates[c]
     in currency c. */
  const BUDGET_CATEGORIES = [
    { id:'story', label:'Story & Rights', aboveLine:true },
    { id:'producer', label:'Producer', aboveLine:true },
    { id:'director', label:'Director', aboveLine:true },
    { id:'cast', label:'Cast', aboveLine:true },
    { id:'crew', label:'Crew', aboveLine:false },
    { id:'locations', label:'Locations', aboveLine:false },
    { id:'equipment', label:'Equipment', aboveLine:false },
    { id:'art', label:'Art Department', aboveLine:false },
    { id:'wardrobe-makeup', label:'Wardrobe & Makeup', aboveLine:false },
    { id:'transport', label:'Transport', aboveLine:false },
    { id:'catering', label:'Catering', aboveLine:false },
    { id:'post', label:'Post-Production', aboveLine:false },
    { id:'music', label:'Music', aboveLine:false },
    { id:'insurance', label:'Insurance & Legal', aboveLine:false },
    { id:'contingency', label:'Contingency', aboveLine:false },
    { id:'other', label:'Other', aboveLine:false },
  ];
  const budgetOf = x => (x && typeof x === 'object' && x.budget) ? x.budget : (x || {});
  const money = n => { const v = Number(n) || 0;
    return Math.round(Math.max(-1e15, Math.min(1e15, v)) * 100) / 100; };
  function budgetTotals(budget) {
    const b = normalizeState({ budget: budgetOf(budget) }).budget;
    const warnings = (b.warnings || []).slice();
    const byCategory = Object.create(null);
    BUDGET_CATEGORIES.forEach(c => { byCategory[c.id] = 0; });
    let aboveLine = 0, belowLine = 0;
    for (const item of b.items) {
      const amount = money(item.qty * item.rate); // negative = credit, kept signed
      byCategory[item.category] = money((byCategory[item.category] || 0) + amount);
      if (item.aboveLine) aboveLine = money(aboveLine + amount);
      else belowLine = money(belowLine + amount);
    }
    const total = money(aboveLine + belowLine);
    const converted = {};
    const codes = [...new Set(['RON', 'EUR', 'USD', b.currency,
      ...Object.keys(b.rates)])];
    for (const c of codes) {
      if (c === b.currency) converted[c] = total;
      else if (b.rates[b.currency] > 0 && b.rates[c] > 0)
        converted[c] = money(total * b.rates[b.currency] / b.rates[c]);
      else {
        converted[c] = null;
        const msg = 'Missing exchange rate for ' +
          (!(b.rates[b.currency] > 0) ? b.currency : c) +
          '; conversion to ' + c + ' unavailable.';
        if (!warnings.includes(msg)) warnings.push(msg);
      }
    }
    const missingRates = codes.filter(c => c !== b.currency &&
      !(b.rates[c] > 0));
    if (!(b.rates[b.currency] > 0) && !missingRates.includes(b.currency))
      missingRates.push(b.currency);
    return { byCategory, aboveLine, belowLine, total, currency: b.currency,
      converted, warnings, missingRates };
  }
  function budgetSuggestions(state) {
    const st = state || {}; const blocks = st.blocks || [];
    const days = (st.schedule && Array.isArray(st.schedule.days))
      ? st.schedule.days.length : 0;
    const shootDays = Math.max(1, days);
    const dood = doodData(st);
    const cast = [...new Set(scenesOf(blocks).flatMap(s => s.characters))];
    const mk = (account, category, name, qty, unit, notes) => {
      const cat = BUDGET_CATEGORIES.find(c => c.id === category);
      return { id: uid(), account, category, name, qty, rate: 0, unit,
        notes: notes || '', aboveLine: !!(cat && cat.aboveLine) };
    };
    const items = [];
    cast.forEach(name => items.push(mk('1400', 'cast', name,
      dood.byName[name] || shootDays, 'day', 'Cast day rate')));
    locationReport(blocks).forEach(loc => items.push(mk('2100', 'locations',
      loc.location, loc.scenes.length, 'scene', 'Location fee')));
    items.push(mk('2000', 'crew', 'Crew (all departments)', shootDays, 'day',
      days ? 'Per shoot day' : 'No schedule yet — assumed 1 day'));
    items.push(mk('2200', 'equipment', 'Camera & lighting package', shootDays, 'day', ''));
    items.push(mk('2300', 'catering', 'Catering', shootDays, 'day', 'Per shoot day'));
    items.push(mk('2400', 'transport', 'Transport & fuel', shootDays, 'day', ''));
    items.push(mk('3000', 'post', 'Edit, grade & sound mix', 1, 'flat', ''));
    items.push(mk('3900', 'contingency', 'Contingency (10%)', 1, 'flat',
      'Set rate to 10% of the subtotal'));
    return items;
  }
  function budgetCSV(budget) {
    const b = normalizeState({ budget: budgetOf(budget) }).budget;
    const totals = budgetTotals(b);
    const rows = [['Account','Category','Name','Qty','Rate','Unit','Amount',
      'Above/Below','Notes']];
    b.items.forEach(item => rows.push([item.account, item.category, item.name,
      item.qty, item.rate, item.unit, money(item.qty * item.rate),
      item.aboveLine ? 'Above' : 'Below', item.notes]));
    rows.push(['', '', 'Above the line', '', '', '', totals.aboveLine, '', '']);
    rows.push(['', '', 'Below the line', '', '', '', totals.belowLine, '', '']);
    rows.push(['', '', 'TOTAL (' + totals.currency + ')', '', '', '', totals.total, '', '']);
    for (const c of Object.keys(totals.converted)) if (c !== totals.currency)
      rows.push(['', '', 'TOTAL (' + c + ')', '', '', '',
        totals.converted[c] == null ? '' : totals.converted[c], '',
        totals.converted[c] == null ? 'missing exchange rate' : '']);
    (totals.warnings || []).forEach(w =>
      rows.push(['', '', 'WARNING', '', '', '', '', '', w]));
    return csv(rows);
  }
  function budgetHTML(state) {
    const b = normalizeState({ budget: budgetOf(state) }).budget;
    const totals = budgetTotals(b);
    const fmt = n => money(n).toLocaleString('en-US',
      { minimumFractionDigits:2, maximumFractionDigits:2 });
    const knownIds = new Set(BUDGET_CATEGORIES.map(c => c.id));
    const catRows = BUDGET_CATEGORIES.filter(c => totals.byCategory[c.id])
      .map(c => '<tr class="budgetCategory"><td>' + esc(c.label) + '</td><td>' +
        (c.aboveLine ? 'Above' : 'Below') + '</td><td class="amount">' +
        fmt(totals.byCategory[c.id]) + '</td></tr>').join('') +
      Object.keys(totals.byCategory).filter(id => !knownIds.has(id) &&
        totals.byCategory[id])
        .map(id => '<tr class="budgetCategory budgetUnknownCategory"><td>' +
          esc(id) + '</td><td>' +
          (b.items.some(i => i.category === id && i.aboveLine) ? 'Above' : 'Below') +
          '</td><td class="amount">' + fmt(totals.byCategory[id]) +
          '</td></tr>').join('');
    const itemRows = b.items.map(item => '<tr class="budgetItem"><td>' +
      esc(item.account) + '</td><td>' + esc(item.name) + '</td><td>' +
      esc(item.qty) + ' × ' + fmt(item.rate) + ' / ' + esc(item.unit) +
      '</td><td class="amount">' + fmt(item.qty * item.rate) + '</td></tr>').join('');
    return '<div class="budgetTopsheet"><h1>' +
      esc((state && state.title) || 'Untitled') + ' — Budget Topsheet</h1>' +
      '<table class="budgetTable"><thead><tr><th>Category</th><th>Line</th>' +
      '<th>Amount (' + esc(totals.currency) + ')</th></tr></thead><tbody>' + catRows +
      '<tr class="budgetSubtotal"><td>Above the line</td><td></td><td class="amount">' +
      fmt(totals.aboveLine) + '</td></tr>' +
      '<tr class="budgetSubtotal"><td>Below the line</td><td></td><td class="amount">' +
      fmt(totals.belowLine) + '</td></tr>' +
      '<tr class="budgetTotal"><td>TOTAL</td><td></td><td class="amount">' +
      fmt(totals.total) + ' ' + esc(totals.currency) + '</td></tr>' +
      Object.keys(totals.converted).filter(c => c !== totals.currency).map(c =>
        '<tr class="budgetConverted"><td>TOTAL (' + esc(c) + ')</td><td></td>' +
        '<td class="amount">' + (totals.converted[c] == null
          ? '— (missing rate)' : fmt(totals.converted[c]) + ' ' + esc(c)) +
        '</td></tr>').join('') +
      ((totals.warnings || []).length
        ? '<tr class="budgetWarnings"><td colspan="3">' +
          totals.warnings.map(esc).join('<br>') + '</td></tr>' : '') +
      '</tbody></table>' +
      (itemRows ? '<h2>Items</h2><table class="budgetItems"><thead><tr><th>Account</th>' +
        '<th>Name</th><th>Qty × Rate</th><th>Amount</th></tr></thead><tbody>' +
        itemRows + '</tbody></table>' : '') + '</div>';
  }

  /* ================= P4: call sheets ================= */
  function callSheetData(state, dayId) {
    const st = state || {};
    const days = (st.schedule && Array.isArray(st.schedule.days)) ? st.schedule.days : [];
    const dayIndex = days.findIndex(d => d && d.id === dayId);
    if (dayIndex < 0) return null;
    const day = days[dayIndex];
    const labels = labelMapFor(st);
    const byId = Object.create(null);
    scenesOf(st.blocks || []).forEach(s => { byId[s.id] = s; });
    const scenes = (day.sceneIds || []).filter(id => byId[id]).map(id => {
      const s = byId[id];
      return { id: s.id, label: labels[s.id] || String(s.index), heading: s.heading,
        eighths: s.eighths, formatEighths: formatEighths(s.eighths),
        characters: s.characters.slice(), location: locationName(s.heading) };
    });
    const locationsList = [...new Set(scenes.map(s => s.location).filter(Boolean))];
    const over = (st.callSheets && typeof st.callSheets === 'object' &&
      st.callSheets[dayId] && typeof st.callSheets[dayId] === 'object')
      ? st.callSheets[dayId] : {};
    const callTime = String(over.callTime || '');
    const castCalls = (over.castCalls && typeof over.castCalls === 'object')
      ? over.castCalls : {};
    const castNames = [...new Set(scenes.flatMap(s => s.characters))];
    const totalEighths = scenes.reduce((a, s) => a + s.eighths, 0);
    return {
      dayId, dayLabel: day.label || ('Day ' + (dayIndex + 1)), date: day.date || '',
      callTime, location: String(over.location || '') || locationsList.join(', '),
      locations: locationsList, scenes,
      cast: castNames.map(name => ({ name,
        call: Object.prototype.hasOwnProperty.call(castCalls, name)
          ? String(castCalls[name] == null ? '' : castCalls[name])
          : String(callTime || '') })),
      crew: Array.isArray(over.crew) ? over.crew.filter(c => c && typeof c === 'object')
        .map(c => ({ role:String(c.role || ''), name:String(c.name || ''),
          call: (Object.prototype.hasOwnProperty.call(c, 'call') || c.callSet)
            ? String(c.call == null ? '' : c.call)
            : String(callTime || '') })) : [],
      weather: String(over.weather || ''), notes: String(over.notes || ''),
      hospital: String(over.hospital || ''), emergency: String(over.emergency || ''),
      totalEighths, formatEighths: formatEighths(totalEighths),
    };
  }
  function callSheetHTML(state, dayId) {
    const d = callSheetData(state, dayId);
    if (!d) return null;
    const row = cells => '<tr>' + cells.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>';
    return '<div class="callSheet"><h1>' + esc((state && state.title) || 'Untitled') +
      ' — Call Sheet</h1>' +
      '<div class="callSheetMeta"><div><strong>' + esc(d.dayLabel) + '</strong>' +
      (d.date ? ' · ' + esc(d.date) : '') + '</div>' +
      (d.callTime ? '<div>General call: ' + esc(d.callTime) + '</div>' : '') +
      (d.location ? '<div>Location: ' + esc(d.location) + '</div>' : '') +
      (d.weather ? '<div>Weather: ' + esc(d.weather) + '</div>' : '') +
      '<div>Total: ' + esc(d.formatEighths) + ' pages</div></div>' +
      '<h2>Scenes</h2><table class="callSheetScenes"><thead><tr><th>Scene</th>' +
      '<th>Heading</th><th>Pages</th><th>Cast</th></tr></thead><tbody>' +
      d.scenes.map(s => row([s.label, s.heading, s.formatEighths,
        s.characters.join(', ')])).join('') + '</tbody></table>' +
      '<h2>Cast</h2><table class="callSheetCast"><thead><tr><th>Name</th>' +
      '<th>Call</th></tr></thead><tbody>' +
      d.cast.map(c => row([c.name, c.call])).join('') + '</tbody></table>' +
      (d.crew.length ? '<h2>Crew</h2><table class="callSheetCrew"><thead><tr>' +
        '<th>Role</th><th>Name</th><th>Call</th></tr></thead><tbody>' +
        d.crew.map(c => row([c.role, c.name, c.call])).join('') + '</tbody></table>' : '') +
      (d.notes ? '<div class="callSheetNotes"><h2>Notes</h2><p>' + esc(d.notes) +
        '</p></div>' : '') +
      (d.hospital ? '<div class="callSheetHospital">Nearest hospital: ' +
        esc(d.hospital) + '</div>' : '') +
      (d.emergency ? '<div class="callSheetEmergency">Emergency: ' +
        esc(d.emergency) + '</div>' : '') + '</div>';
  }

  /* ================= P4: sync ================= */
  // FNV-1a 64-bit over the UTF-8 bytes; deterministic 16-char hex. Content
  // identity for sync only — not a security hash.
  function hashString(str) {
    const s = String(str == null ? '' : str);
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n, mask = 0xffffffffffffffffn;
    const bytes = [];
    for (let i = 0; i < s.length; i++) {
      let cp = s.codePointAt(i); if (cp > 0xffff) i++;
      if (cp < 0x80) bytes.push(cp);
      else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
    for (const byte of bytes) { hash ^= BigInt(byte); hash = (hash * prime) & mask; }
    return hash.toString(16).padStart(16, '0');
  }
  // Three-way decision against the hash at last successful sync (lastHash).
  function syncDecision(localHash, remoteHash, lastHash) {
    const local = String(localHash || ''), remote = String(remoteHash || ''),
      last = String(lastHash || '');
    if (!local && !remote) return 'in-sync';
    if (!remote) return last ? 'deleted-remote' : 'no-remote';
    if (!local) return last ? 'deleted-local' : 'no-local';
    if (local === remote) return 'in-sync';
    if (!last) return 'conflict';
    if (local === last) return 'pull';
    if (remote === last) return 'push';
    return 'conflict';
  }

  /* ================= P4: collaboration ops =================
     Lamport-clocked block ops. Deterministic total order (lamport,
     clientId, id) means every replica that has seen the same ops applies
     them in the same order and converges; for two clients editing the same
     block at the same lamport, the later clientId in sort order wins
     because its update is applied last. */
  const COLLAB_OP_TYPES = ['insert','update','delete','move'];
  function makeCollabOp(clientId, lamport, type, payload) {
    const p = (payload && typeof payload === 'object') ? payload : {};
    const cid = String(clientId || 'unknown');
    const lamp = Math.max(0, Math.trunc(Number(lamport) || 0));
    const opType = COLLAB_OP_TYPES.includes(type) ? type : 'update';
    const blk = (p.block && typeof p.block === 'object') ? p.block : null;
    const blockId = String(p.blockId || (blk && blk.id) || '');
    return { id: cid + '-' + lamp + '-' + (++seq).toString(36),
      clientId: cid, lamport: lamp, type: opType, blockId,
      block: blk ? Object.assign({}, blk, { id: String(blk.id || blockId) }) : null,
      text: p.text != null ? String(p.text) : null,
      kind: KINDS.includes(p.kind) ? p.kind : null,
      ...(hasOwn(p, 'sub')
        ? { sub: (typeof p.sub === 'string' && ELEMENT_SUBS[p.sub])
            ? p.sub : null } : {}),
      afterId: p.afterId != null ? String(p.afterId) : null,
      index: (typeof p.index === 'number' && Number.isFinite(p.index))
        ? Math.trunc(p.index) : null };
  }
  function sortCollabOps(ops) {
    return (Array.isArray(ops) ? ops.filter(o => o && typeof o === 'object') : [])
      .slice().sort((a, b) =>
        (Number(a.lamport) || 0) - (Number(b.lamport) || 0) ||
        String(a.clientId || '').localeCompare(String(b.clientId || '')) ||
        String(a.id || '').localeCompare(String(b.id || '')));
  }
  const collabStamp = op => [Math.max(0, Math.trunc(Number(op && op.lamport) || 0)),
    String((op && op.clientId) || ''), String((op && op.id) || '')];
  const cmpStamp = (a, b) => {
    if (!a) return -1; if (!b) return 1;
    return (a[0] - b[0]) || String(a[1]).localeCompare(String(b[1])) ||
      String(a[2]).localeCompare(String(b[2]));
  };
  function applyCollabOps(blocks, ops, metaOrState) {
    const stateArg = (blocks && !Array.isArray(blocks) &&
      Array.isArray(blocks.blocks)) ? blocks : null;
    const input = stateArg ? blocks.blocks : (Array.isArray(blocks) ? blocks : []);
    let meta = null, stateToUpdate = stateArg;
    if (metaOrState && typeof metaOrState === 'object') {
      if (metaOrState.collab && typeof metaOrState.collab === 'object') {
        meta = metaOrState.collab; stateToUpdate = metaOrState;
      } else meta = metaOrState;
    }
    if (!meta && input.collabMeta) meta = input.collabMeta;
    if (!meta && stateArg && stateArg.collab) meta = stateArg.collab;
    if (!meta) meta = {};
    // Clone so applying ops to a branched copy never mutates the source meta.
    meta = JSON.parse(JSON.stringify({
      seenOps: meta.seenOps || [], tombstones: meta.tombstones || {},
      stamps: meta.stamps || {}, moveStamps: meta.moveStamps || {},
      shadow: meta.shadow || {}, pending: meta.pending || [],
      origins: meta.origins || {} }));
    meta.seenOps = Array.isArray(meta.seenOps) ? meta.seenOps : [];
    // Null-prototype maps: a blockId of "constructor" must not resolve to
    // the inherited Object constructor (it silently dropped such ops).
    const nullMap = m => Object.assign(Object.create(null),
      (m && typeof m === 'object') ? m : {});
    meta.tombstones = nullMap(meta.tombstones);
    meta.stamps = nullMap(meta.stamps);
    meta.moveStamps = nullMap(meta.moveStamps);
    meta.shadow = nullMap(meta.shadow);
    meta.pending = Array.isArray(meta.pending) ? meta.pending : [];
    meta.origins = nullMap(meta.origins);
    /* Lamport spoof guard: a peer op stamped absurdly far ahead of the
       local clock would win every future conflict for its block forever.
       Reject ops at/above 1e12 outright and ops more than 100k ahead
       of the local clock at batch start. The cap is computed ONCE per
       batch (plus one per op from that client, so a long dense
       legitimate batch still applies): a sliding window let a
       stepping batch (100k, 200k, 300k, …) walk the clock arbitrarily
       far in a handful of ops. Poisoned stamps already in meta are
       dropped so they cannot lock a block permanently. */
    const COLLAB_MAX_LAMPORT = 1e12, COLLAB_LAMPORT_WINDOW = 100000;
    let localLamport = 0;
    const noteStamp = stamp => {
      const n = stamp && Number(stamp[0]);
      if (Number.isFinite(n) && n > localLamport && n <= COLLAB_MAX_LAMPORT)
        localLamport = Math.trunc(n);
    };
    for (const map of [meta.tombstones, meta.stamps, meta.moveStamps])
      for (const k of Object.keys(map)) {
        if (!(typeof (map[k] && map[k][0]) === 'number' &&
            map[k][0] < COLLAB_MAX_LAMPORT)) delete map[k];
        else noteStamp(map[k]);
      }
    for (const k of Object.keys(meta.origins)) {
      const st = meta.origins[k] && meta.origins[k].stamp;
      if (!(typeof (st && st[0]) === 'number' &&
          st[0] < COLLAB_MAX_LAMPORT)) delete meta.origins[k];
      else noteStamp(st);
    }
    meta.pending = meta.pending.filter(o =>
      typeof (o && o.lamport) === 'number' &&
      Number.isFinite(o.lamport) && o.lamport < COLLAB_MAX_LAMPORT);
    meta.pending.forEach(o => noteStamp([Number(o && o.lamport) || 0]));
    const seen = new Set(meta.seenOps.map(String));
    const list = input.slice();
    /* Anchor chain for blocks with no origin yet (the base document, or
       local blocks first seen by a remote batch): each block anchored
       to its current predecessor with a zero stamp. Without this, base
       blocks have no canonical position and order depends on arrival
       batching. Zero-stamp (chain) children sort after op-anchored
       siblings: an insert/move after P lands immediately after P,
       before P's original successor. */
    list.forEach((b, i) => {
      if (b && b.id && !meta.origins[b.id])
        meta.origins[b.id] = { afterId: i > 0 && list[i - 1] ? list[i - 1].id : '',
          stamp: [0, '', String(i).padStart(6, '0')] };
    });
    const findAt = id => list.findIndex(b => b && b.id === id);
    const insertPos = (op, stamp) => {
      if (op.afterId != null && op.afterId !== '') {
        const after = findAt(safeIdRaw(op.afterId) || String(op.afterId));
        if (after >= 0) {
          let pos = after + 1;
          // Keep same-anchor inserts in stamp order regardless of arrival.
          while (pos < list.length) {
            const origin = meta.origins[list[pos].id];
            if (origin && origin.afterId === list[after].id &&
                cmpStamp(origin.stamp, stamp) < 0) pos++;
            else break;
          }
          return pos;
        }
      }
      if (typeof op.index === 'number' && Number.isFinite(op.index))
        return Math.max(0, Math.min(list.length, Math.trunc(op.index)));
      return list.length;
    };
    const freshBlock = (op, blockId) => {
      const src = (op.block && typeof op.block === 'object') ? op.block : {};
      const kind = KINDS.includes(src.kind) ? src.kind
        : (KINDS.includes(op.kind) ? op.kind : 'action');
      const sub = validSub(kind, hasOwn(src, 'sub') ? src.sub : op.sub);
      return { id: blockId, kind,
        text: typeof src.text === 'string' ? src.text
          : (op.text != null ? String(op.text) : ''),
        ...(sub ? { sub } : {}),
        ...(src.dual === 'left' || src.dual === 'right' ? { dual: src.dual } : {}),
        ...(src.rev && revisionColorName(txt(src.rev))
          ? { rev: revisionColorName(txt(src.rev)) } : {}),
        ...(src.autoContd ? { autoContd: true } : {}),
        ...(kind === 'sceneHeading' && txt(src.sceneNumber).trim()
          ? { sceneNumber: txt(src.sceneNumber).trim().slice(0, 32) } : {}),
        ...(src.contdOptOut ? { contdOptOut: true } : {}) };
    };
    /* Update patch: rev/autoContd/contdOptOut ride along, and an explicit
       dual:null (or rev:null / autoContd:false) DELETES the field —
       absence means "unchanged", null/false means "removed". */
    const collabPatch = (op, blockId) => {
      const src = (op.block && typeof op.block === 'object') ? op.block : {};
      const patch = { id: blockId }; const deletes = [];
      const text = typeof src.text === 'string' ? src.text : op.text;
      const kind = src.kind != null ? src.kind : op.kind;
      if (text != null) patch.text = String(text);
      if (KINDS.includes(kind)) patch.kind = kind;
      const dual = hasOwn(src, 'dual') ? src.dual : op.dual;
      if (dual === 'left' || dual === 'right') patch.dual = dual;
      else if (dual === null) deletes.push('dual');
      // sub: explicit value sets it, explicit null/invalid removes it,
      // absence leaves it (applyPatch drops it if a kind change made
      // the surviving sub invalid for the new kind).
      if (hasOwn(src, 'sub') || hasOwn(op, 'sub')) {
        const sub = hasOwn(src, 'sub') ? src.sub : op.sub;
        if (typeof sub === 'string' && ELEMENT_SUBS[sub]) patch.sub = sub;
        else deletes.push('sub');
      }
      if (hasOwn(src, 'rev')) {
        const rev = src.rev && revisionColorName(txt(src.rev));
        if (rev) patch.rev = rev; else deletes.push('rev');
      }
      if (hasOwn(src, 'sceneNumber')) {
        const n = txt(src.sceneNumber).trim().slice(0, 32);
        if (n) patch.sceneNumber = n; else deletes.push('sceneNumber');
      }
      for (const f of ['autoContd', 'contdOptOut'])
        if (hasOwn(src, f)) {
          if (src[f]) patch[f] = true; else deletes.push(f);
        }
      return { patch, deletes };
    };
    const applyPatch = (target, patch, deletes) => {
      const out = Object.assign({}, target, patch);
      for (const f of deletes) delete out[f];
      if (out.sub && !validSub(out.kind, out.sub)) delete out.sub;
      return out;
    };
    /* Iterative pending flush: applyOne re-enters applyPending for
       the same block (resurrect chains); recursion depth grew with
       the pending chain. Queue block ids and drain flat instead. */
    const pendingQueue = [];
    let flushingPending = false;
    function applyPending(blockId) {
      pendingQueue.push(blockId);
      if (flushingPending) return;
      flushingPending = true;
      try {
        while (pendingQueue.length) {
          const id = pendingQueue.shift();
          const mine = meta.pending.filter(o =>
            (safeIdRaw(o.blockId || (o.block && o.block.id)) || '') === id);
          if (!mine.length) continue;
          meta.pending = meta.pending.filter(o => !mine.includes(o));
          for (const op of sortCollabOps(mine)) applyOne(op, true);
        }
      } finally { flushingPending = false; }
    }
    function applyOne(op, fromPending) {
      if (!op || typeof op !== 'object') return;
      const rawId = op.blockId || (op.block && op.block.id) || '';
      const blockId = safeIdRaw(rawId);
      if (!blockId) return;
      const stamp = collabStamp(op);
      const at = findAt(blockId);
      /* Origin (anchor) is a deterministic function of the op SET: the
         highest-stamp insert/move for a block defines where it sits,
         recorded even when the op itself is dropped (tombstoned,
         already present, move-before-insert). Previously origins were
         only written on the happy path, so replicas that received the
         same ops in different batch groupings kept different anchors
         and their block ORDER diverged permanently. */
      if (op.type === 'insert' ||
          (op.type === 'move' && op.afterId !== blockId)) {
        const cur = meta.origins[blockId];
        if (!cur || cmpStamp(stamp, cur.stamp) > 0) {
          let afterId;
          if (op.afterId != null) afterId = safeIdRaw(op.afterId) || '';
          else if (typeof op.index === 'number' &&
              Number.isFinite(op.index)) {
            // Index-only op: resolve to the anchor at that position
            // (index 0 = head). Renderer ops always carry afterId
            // except at index 0; index alone cannot converge across
            // replicas, so anchor it at first sight.
            const idx = Math.trunc(op.index);
            if (idx <= 0) afterId = '';
            else {
              const anchor = list[Math.min(idx, list.length) - 1];
              afterId = anchor && anchor.id !== blockId ? anchor.id : null;
            }
          } else afterId = null; // no anchor, no index: append
          meta.origins[blockId] = { afterId, stamp };
        }
      }
      if (op.type === 'insert') {
        const tomb = meta.tombstones[blockId];
        if (tomb && cmpStamp(stamp, tomb) <= 0) {
          // Replay after delete: block stays deleted, but keep its
          // content as shadow and flush pending ops — a later-stamp
          // update buffered before this insert must resurrect it just
          // as on a replica that saw insert -> delete -> update.
          if (!meta.shadow[blockId])
            meta.shadow[blockId] = freshBlock(op, blockId);
          applyPending(blockId);
          return;
        }
        if (at >= 0) {
          if (meta.stamps[blockId] && cmpStamp(stamp, meta.stamps[blockId]) <= 0) return;
          // Duplicate insert replaces the block wholesale: merging
          // kept stale sub/dual/rev/autoContd/sceneNumber fields the
          // newer insert no longer carries.
          list[at] = freshBlock(op, blockId);
        } else {
          list.splice(insertPos(op, stamp), 0, freshBlock(op, blockId));
        }
        delete meta.tombstones[blockId];
        meta.stamps[blockId] = stamp;
        meta.shadow[blockId] = Object.assign({}, list[findAt(blockId)]);
        applyPending(blockId);
        return;
      }
      if (op.type === 'update') {
        const { patch, deletes } = collabPatch(op, blockId);
        if (at >= 0) {
          if (meta.stamps[blockId] && cmpStamp(stamp, meta.stamps[blockId]) < 0) return;
          list[at] = applyPatch(list[at], patch, deletes);
          meta.stamps[blockId] = stamp;
          meta.shadow[blockId] = Object.assign({}, list[at]);
          return;
        }
        const tomb = meta.tombstones[blockId];
        if (tomb && cmpStamp(stamp, tomb) <= 0) return; // delete wins (later stamp)
        if (tomb && meta.shadow[blockId]) { // update wins: resurrect from shadow
          const revived = applyPatch(meta.shadow[blockId], patch, deletes);
          list.splice(insertPos(op, stamp), 0, revived);
          delete meta.tombstones[blockId];
          meta.stamps[blockId] = stamp;
          meta.shadow[blockId] = Object.assign({}, revived);
          applyPending(blockId);
          return;
        }
        // Update-before-insert: buffer. Also re-buffer a flushed
        // pending update that beats a tombstone but has no shadow yet
        // (its insert has not arrived to provide the content).
        if (!fromPending || (tomb && cmpStamp(stamp, tomb) > 0))
          meta.pending.push(op);
        return;
      }
      if (op.type === 'delete') {
        if (at >= 0 && meta.stamps[blockId] &&
            cmpStamp(stamp, meta.stamps[blockId]) < 0) return; // newer update wins
        if (at >= 0) {
          meta.shadow[blockId] = Object.assign({}, list[at]);
          list.splice(at, 1);
        }
        const tomb = meta.tombstones[blockId];
        if (!tomb || cmpStamp(stamp, tomb) > 0) meta.tombstones[blockId] = stamp;
        meta.stamps[blockId] = stamp;
        meta.pending = meta.pending.filter(o =>
          (safeIdRaw(o.blockId || (o.block && o.block.id)) || '') !== blockId ||
          cmpStamp(collabStamp(o), stamp) > 0);
        // A buffered later-stamp update resurrects from shadow now,
        // matching the replica that applied delete before update.
        applyPending(blockId);
        return;
      }
      if (op.type === 'move') {
        if (op.afterId === blockId) return;
        if (meta.moveStamps[blockId] &&
            cmpStamp(stamp, meta.moveStamps[blockId]) < 0) return;
        if (at < 0) {
          if (!meta.tombstones[blockId] && !fromPending) meta.pending.push(op);
          return;
        }
        const [moved] = list.splice(at, 1);
        list.splice(insertPos(op, stamp), 0, moved);
        meta.moveStamps[blockId] = stamp;
      }
    }
    const batchStartLamport = localLamport;
    const batchOpsPerClient = Object.create(null);
    for (const op of (Array.isArray(ops) ? ops : []))
      if (op && typeof op === 'object') {
        const cid = String(op.clientId || '');
        batchOpsPerClient[cid] = (batchOpsPerClient[cid] || 0) + 1;
      }
    for (const op of sortCollabOps(ops)) {
      // Strict lamport type: a string/bool lamport from the wire must
      // not coerce into a clock stamp.
      if (typeof op.lamport !== 'number' || !Number.isFinite(op.lamport) ||
          op.lamport < 0)
        continue;
      const lamp = Math.trunc(op.lamport);
      const batchCap = batchStartLamport + COLLAB_LAMPORT_WINDOW +
        (batchOpsPerClient[String(op.clientId || '')] || 0);
      if (lamp >= COLLAB_MAX_LAMPORT || lamp > batchCap)
        continue; // spoofed/far-future stamp: rejected, not marked seen
      const key = op.id != null && op.id !== '' ? String(op.id) : null;
      if (key) {
        if (seen.has(key)) continue; // dedupe across batches
        seen.add(key); meta.seenOps.push(key);
      }
      if (lamp > localLamport) localLamport = Math.trunc(lamp);
      applyOne(op, false);
    }
    /* Canonical order: DFS of the anchor tree. Children of an anchor
       sort by op stamp (same-anchor inserts keep stamp order on every
       replica); head-anchored blocks (afterId '') come first, latest
       stamp first, matching sequential head inserts; chain roots keep
       base order. Anchors pointing at deleted blocks resolve through
       the deleted block's own anchor. Cycles (concurrent moves
       A-after-B and B-after-A) fall back to stamp order. This makes
       final order a function of the op set, not arrival batching. */
    {
      const byId = new Map(list.filter(b => b && b.id).map(b => [b.id, b]));
      const parentOf = id => {
        let o = meta.origins[id];
        if (!o) return null;
        const seenIds = new Set([id]);
        while (o && o.afterId && !byId.has(o.afterId) &&
            meta.origins[o.afterId] && !seenIds.has(o.afterId)) {
          seenIds.add(o.afterId); o = meta.origins[o.afterId];
        }
        return (o && o.afterId && byId.has(o.afterId) && o.afterId !== id)
          ? o.afterId : null;
      };
      const stampOf = b => (meta.origins[b.id] || {}).stamp || [0, '', ''];
      const children = new Map(); const roots = [];
      for (const b of list) {
        if (!b || !b.id) { roots.push(b); continue; }
        const p = parentOf(b.id);
        if (p) {
          if (!children.has(p)) children.set(p, []);
          children.get(p).push(b);
        } else roots.push(b);
      }
      for (const arr of children.values()) arr.sort((x, y) =>
        ((stampOf(x)[0] === 0 ? 1 : 0) - (stampOf(y)[0] === 0 ? 1 : 0)) ||
        cmpStamp(stampOf(x), stampOf(y)));
      const afterOf = b => (meta.origins[b && b.id] || {}).afterId;
      const headRoots = roots.filter(b => b && stampOf(b)[0] > 0 &&
          afterOf(b) !== null)
        .sort((x, y) => cmpStamp(stampOf(y), stampOf(x)));
      const baseRoots = roots.filter(b => !b || stampOf(b)[0] === 0)
        .sort((x, y) => cmpStamp(stampOf(x || {}), stampOf(y || {})));
      const appendRoots = roots.filter(b => b && stampOf(b)[0] > 0 &&
          afterOf(b) === null)
        .sort((x, y) => cmpStamp(stampOf(x), stampOf(y)));
      const ordered = []; const emitted = new Set();
      // Iterative DFS: a long anchor chain (each block inserted
      // after the previous) recursed one frame per block and blew
      // the stack on feature-length scripts.
      const emit = root => {
        const stack = [root];
        while (stack.length) {
          const b = stack.pop();
          if (!b || emitted.has(b.id)) continue;
          emitted.add(b.id); ordered.push(b);
          const kids = children.get(b.id) || [];
          for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]);
        }
      };
      for (const r of headRoots) emit(r);
      for (const r of baseRoots) emit(r);
      for (const r of appendRoots) emit(r);
      const leftovers = list.filter(b => b && !emitted.has(b.id))
        .sort((x, y) => cmpStamp(stampOf(x), stampOf(y)));
      for (const b of leftovers) emit(b);
      if (ordered.length === list.length)
        list.splice(0, list.length, ...ordered);
    }
    if (meta.seenOps.length > 10000)
      meta.seenOps = meta.seenOps.slice(-10000);
    if (meta.pending.length > 1000) meta.pending = meta.pending.slice(-1000);
    /* Long-session growth bound: origins/shadow/stamps for deleted
       blocks accumulate forever (one entry per block ever created).
       Past the same 10k cap normalizeState applies on load, drop the
       oldest tombstoned metadata not in the live list. Tradeoff is
       the one seenOps already makes: an op older than the cap may
       re-apply, but memory stays bounded. */
    if (Object.keys(meta.origins).length > 10000 ||
        Object.keys(meta.shadow).length > 10000) {
      const live = new Set(list.map(b => b && b.id));
      const dead = Object.keys(meta.tombstones)
        .filter(id => !live.has(id))
        .sort((x, y) => cmpStamp(meta.tombstones[x], meta.tombstones[y]));
      for (const id of dead) {
        if (Object.keys(meta.origins).length <= 10000 &&
            Object.keys(meta.shadow).length <= 10000) break;
        delete meta.origins[id]; delete meta.shadow[id];
        delete meta.stamps[id]; delete meta.moveStamps[id];
        delete meta.tombstones[id];
      }
    }
    list.collabMeta = meta;
    if (stateToUpdate) {
      stateToUpdate.blocks = list;
      stateToUpdate.collab = Object.assign({}, stateToUpdate.collab || {}, {
        seenOps: meta.seenOps, tombstones: meta.tombstones,
        stamps: meta.stamps, moveStamps: meta.moveStamps, shadow: meta.shadow,
        pending: meta.pending, origins: meta.origins });
      return stateArg ? stateToUpdate : list;
    }
    return list;
  }
  function applyCollabOp(blocks, op) {
    return applyCollabOps(blocks, op ? [op] : []);
  }
  function prunePresence(peers, nowMs, ttlMs) {
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const ttl = (typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs >= 0)
      ? ttlMs : 30000;
    const alive = peer => {
      if (!peer || typeof peer !== 'object') return false;
      const raw = peer.lastSeen != null ? peer.lastSeen
        : peer.seenAt != null ? peer.seenAt
        : peer.at != null ? peer.at : peer.ts;
      const seen = typeof raw === 'number' ? raw : Date.parse(String(raw || ''));
      return Number.isFinite(seen) && now - seen <= ttl;
    };
    if (Array.isArray(peers)) return peers.filter(alive);
    if (peers && typeof peers === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(peers)) if (k !== '__proto__' && alive(v)) out[k] = v;
      return out;
    }
    return [];
  }

  /* ================= P4: version compare ================= */
  function parseVersion(v) {
    // Cap input/components: a hostile feed version with 100k dotted
    // components must not turn compare into an O(n) string walk with
    // unbounded allocations. Real versions fit easily in 256 chars /
    // 8 core components / 8 prerelease identifiers.
    const s = String(v == null ? '' : v).trim().slice(0, 256)
      .replace(/^v/i, '').split('+')[0];
    const dash = s.indexOf('-');
    const core = dash >= 0 ? s.slice(0, dash) : s;
    const pre = dash >= 0 ? s.slice(dash + 1) : '';
    const nums = core.split('.').slice(0, 8).map(x =>
      /^\d+$/.test(x) ? Math.min(Number(x), 1e9) : 0);
    while (nums.length < 3) nums.push(0);
    return { nums, pre: pre ? pre.split('.').slice(0, 8)
      .map(x => x.slice(0, 64)) : null };
  }
  function compareVersions(a, b) {
    const va = parseVersion(a), vb = parseVersion(b);
    for (let i = 0; i < Math.max(va.nums.length, vb.nums.length); i++) {
      const d = (va.nums[i] || 0) - (vb.nums[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    if (!va.pre && !vb.pre) return 0;
    if (!va.pre) return 1;
    if (!vb.pre) return -1;
    for (let i = 0; i < Math.max(va.pre.length, vb.pre.length); i++) {
      if (va.pre[i] == null) return -1;
      if (vb.pre[i] == null) return 1;
      const numA = /^\d+$/.test(va.pre[i]), numB = /^\d+$/.test(vb.pre[i]);
      let d;
      if (numA && numB) {
        // Numeric compare without float precision loss on huge ids.
        const x = va.pre[i].replace(/^0+/, '') || '0';
        const y = vb.pre[i].replace(/^0+/, '') || '0';
        d = x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
      } else if (numA !== numB) d = numA ? -1 : 1; // numeric < alphanumeric
      else d = String(va.pre[i]).localeCompare(String(vb.pre[i]));
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  const isNewerVersion = (latest, current) => compareVersions(latest, current) > 0;



  /* ================= v1.5.0 director differentiator =================
     Faithful desktop port of core src/coverage.ts, script-doctor.ts,
     continuity.ts, table-read.ts, production-package.ts (core 196/196).
     Desktop state differs from core nodes: blocks (dual dialogue = sequential
     left/right blocks, not one dualDialogue node), shots {desc,movement:
     'Static'}, tags {category:'Props'}, omitted in sceneMeta. Adapters below
     map those onto core semantics; scoring/findings/thresholds are the same.
     Divergences (also in FEATURE-PARITY.md): scene numbers are sequential
     (desktop has no stored explicit scene number), accepted coverage shots
     get their production label from list order (desktop shots store no
     number), bible has no character aliases for continuity canonicalisation,
     doctor template checkpoints use the desktop template ids mapped to core
     structure beats. */
  /* Linear scan for [[note]] and boneyard spans (first opener to first
     closer, same as the old lazy regexes). The regexes were quadratic on
     unclosed '[[[[...' input: every opener rescanned to end of text. */
  const stripDelimited = (src, open, close) => {
    let out = '', i = 0;
    for (;;) {
      const at = src.indexOf(open, i);
      if (at < 0) return out + src.slice(i);
      const end = src.indexOf(close, at + open.length);
      if (end < 0) return out + src.slice(i); // unclosed: kept verbatim
      out += src.slice(i, at) + ' ';
      i = end + close.length;
    }
  };
  const dirStripMarkup = text => {
    let src = String(text == null ? '' : text);
    src = stripDelimited(src, '[[', ']]');
    src = stripDelimited(src, '/*', '*/');
    return src.replace(/\*\*\*|\*\*|\*/g, '').replace(/~~/g, '')
      .replace(/_([^_]+)_/g, '$1').replace(/[ \t]+/g, ' ').trim();
  };
  const dirWords = text => dirStripMarkup(text)
    .match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || [];
  const dirNormalize = name => String(name == null ? '' : name)
    .normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
    .replace(/\s+/g, ' ').trim();
  const dirRound1 = n => Math.round(n * 10) / 10;
  const dirRound2 = n => Math.round(n * 100) / 100;
  const dirSplitCue = text => {
    const m = String(text || '').trim().match(/^(.*?)\s*(\([^)]*\))\s*$/);
    if (m && m[1]) return { name: m[1].trim().toUpperCase(), extension: m[2].toUpperCase() };
    return { name: String(text || '').trim().toUpperCase() };
  };
  const DIR_TIMES = ['DAY','NIGHT','DAWN','DUSK','CONTINUOUS','LATER','MOMENTS LATER',
    'ZI','NOAPTE','ZORI','AMURG','CONTINUU','MAI TÂRZIU','MAI TARZIU'];
  function dirParseSlugline(text) {
    const t = String(text || '').trim();
    if (!/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)(?=[\s.])/i.test(t))
      return null;
    const m = t.match(/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)(?:\.\s*|\s+)(.*)$/i);
    if (!m || !m[2].trim()) return null;
    const raw = m[1].toUpperCase();
    const intExt = raw.includes('/') ? 'INT/EXT' : raw.startsWith('INT') ? 'INT' : 'EXT';
    const rest = m[2].trim();
    const dash = rest.lastIndexOf(' - ');
    if (dash > 0) {
      const tail = rest.slice(dash + 3).trim().toUpperCase();
      if (DIR_TIMES.includes(tail))
        return { intExt, location: rest.slice(0, dash).trim(), timeOfDay: tail };
    }
    return { intExt, location: rest };
  }
  /* Scene slices mirroring core breakdown.scenesOf over desktop blocks. */
  function directorScenes(state) {
    const blocks = (state && state.blocks) || [];
    const meta = (state && state.sceneMeta) || {};
    const scenes = []; let n = 0; let prefix = [];
    for (const b of blocks) {
      if (b.kind === 'sceneHeading') {
        n++;
        const p = dirParseSlugline(b.text);
        scenes.push({ sceneId: b.id, number: String(n), slugline: b.text,
          intExt: p ? p.intExt : undefined, location: p ? p.location : undefined,
          timeOfDay: p ? p.timeOfDay : undefined,
          omitted: !!(meta[b.id] && meta[b.id].omitted),
          prefix, nodes: [...prefix, b], characters: [] });
        prefix = [];
        continue;
      }
      if (isStructuralSection(b)) { prefix.push(b); continue; }
      if (prefix.length) { prefix.push(b); continue; }
      const cur = scenes[scenes.length - 1]; if (!cur) continue;
      cur.nodes.push(b);
    }
    if (prefix.length && scenes.length)
      scenes[scenes.length - 1].nodes.push(...prefix);
    for (const scene of scenes)
      scene.characters = speakersInBlocks(scene.nodes);
    return scenes;
  }
  function dirDialogueLines(state) {
    const out = []; let sceneNumber = '', sceneId = '', idx = 0, speaker = '';
    let omitted = false;
    const meta = (state && state.sceneMeta) || {};
    for (const b of (state && state.blocks) || []) {
      if (b.kind === 'sceneHeading') { idx++; sceneId = b.id;
        sceneNumber = String(idx); speaker = '';
        omitted = !!(meta[b.id] && meta[b.id].omitted); }
      else if (omitted) continue;
      else if (b.kind === 'character') speaker = dirSplitCue(b.text).name;
      else if (b.kind === 'dialogue' && speaker &&
          dirStripMarkup(b.text).trim())
        out.push({ speaker, text: dirStripMarkup(b.text), sceneNumber, sceneId, blockId: b.id });
    }
    return out;
  }
  function dirActionText(state) {
    const out = []; let sceneNumber = '', sceneId = '', idx = 0;
    let omitted = false;
    const meta = (state && state.sceneMeta) || {};
    for (const b of (state && state.blocks) || []) {
      if (b.kind === 'sceneHeading') { idx++; sceneId = b.id;
        sceneNumber = String(idx);
        omitted = !!(meta[b.id] && meta[b.id].omitted); }
      else if (omitted) continue;
      else if (b.kind === 'action' && b.sub !== 'boneyard' &&
          b.sub !== 'pageBreak')
        out.push({ text: dirStripMarkup(b.text), sceneNumber, sceneId, blockId: b.id });
    }
    return out;
  }
  const DIR_TAG_CATEGORY = { 'Props':'props', 'Cast':'cast', 'Extras':'extras',
    'Wardrobe':'wardrobe', 'Makeup/Hair':'makeupHair', 'VFX':'vfx', 'SFX':'sfx',
    'Sound/Music':'soundMusic', 'Vehicles':'vehicles', 'Animals':'animals',
    'Location':'location' };
  const dirTags = state => ((state && state.tags) || []).map(t => ({
    id: t.id, sceneId: t.sceneId,
    category: DIR_TAG_CATEGORY[t.category] || String(t.category || '').toLowerCase(),
    label: t.label }));
  const dirShots = state => ((state && state.shots) || []).map(s => ({
    id: s.id, sceneId: s.sceneId, description: s.desc || '', size: s.size || 'MS',
    status: s.status || 'planned',
    movement: String(s.movement || 'Static').toLowerCase() }));

  /* ---- coverage (core src/coverage.ts) ---- */
  const COVERAGE_WEIGHTS = { master: 30, singles: 30, reaction: 15, inserts: 15, establishing: 10 };
  /* Coverage subject matching with Romanian definite/plural stemming.
     Exact-phrase matching missed the common case: prop tag "ceas de
     buzunar" vs shot "CLOSE UP - CEASUL" (definite article -ul), "cărți"
     vs "cartea", "telefoane" vs "telefonul". Both sides are diacritics-
     folded (dirNormalize), tokenised, stopwords dropped, and each token
     stemmed by stripping RO definite/plural/genitive suffixes (and plain
     English plurals). Short-word guard: a suffix is only stripped when at
     least 3 stem characters remain, so "ușă"/"uși" stay distinct rather
     than collapsing to "us". A subject matches when its head token (first
     content word, RO order: "ceas de buzunar") or its last content word
     (EN order: "pocket watch") appears stemmed in the description, or
     when every content token does. */
  const COVERAGE_STOPWORDS = new Set(('DE LA PE UN O AL A AI ALE DIN CU SI IN CEL CEA CEI CELE ' +
    'LUI EI LOR SAU CA PESTE SUB PRIN PENTRU ESTE SUNT THE AN OF ON AT TO AND OR').split(' '));
  const COVERAGE_SUFFIXES = ['ILOR','ELOR','ULUI','LOR','URI','EA','UL','LE',
    'EI','ES','A','E','I','U'];
  function coverageWordStem(word) {
    let w = dirNormalize(word).replace(/[^\p{L}\p{N}]/gu, '');
    let usedSingle = false; // one final-vowel strip max: MARIA->MARI, not MAR
    for (let pass = 0; pass < 3; pass++) {
      const suf = COVERAGE_SUFFIXES.find(x =>
        w.length - x.length >= 3 && w.endsWith(x) &&
        !(x.length === 1 && usedSingle) &&
        !(x === 'I' && w[w.length - 2] === 'E')); // CHEI stays CHEI
      if (!suf) break;
      if (suf.length === 1) usedSingle = true;
      w = w.slice(0, -suf.length);
      // Definite/genitive suffixes complete the stem: LICEUL->LICE (not LIC),
      // ANDREEA->ANDRE (distinct from ANDREI->ANDR).
      if (['ILOR','ELOR','ULUI','LOR','URI','EA','UL','EI'].includes(suf)) break;
    }
    // oa/o alternation in longer words: telefoane/telefon, scoala/scoli.
    if (w.length >= 5) w = w.replace(/OA/g, 'O');
    return w;
  }
  function coverageTokens(text) {
    return dirNormalize(text).split(/[^\p{L}\p{N}]+/u)
      .filter(t => t && !COVERAGE_STOPWORDS.has(t) && !/^\d+$/.test(t))
      .map(coverageWordStem)
      .filter(t => t.length >= 3 || /^\d+$/.test(t));
  }
  /* Token-stem sets are recomputed for every prop x shot pair otherwise;
     cache by text (bounded, cleared when full). */
  const coverageTokenCache = new Map();
  function coverageTokenSet(text) {
    const key = String(text == null ? '' : text);
    let hit = coverageTokenCache.get(key);
    if (!hit) {
      if (coverageTokenCache.size >= 2000) coverageTokenCache.clear();
      hit = new Set(coverageTokens(key));
      coverageTokenCache.set(key, hit);
    }
    return hit;
  }
  function shotMentions(description, subject) {
    const needle = coverageTokens(subject);
    if (!needle.length) return false;
    const hay = coverageTokenSet(description);
    if (needle.every(t => hay.has(t))) return true;
    return hay.has(needle[0]) || hay.has(needle[needle.length - 1]);
  }
  const dirDescHas = (shot, re) => re.test(dirNormalize(shot.description));
  const dirIsMaster = shot => ['WS','AERIAL'].includes(shot.size) ||
    dirDescHas(shot, /\b(MASTER|WIDE|ESTABLISHING)\b/);
  function dirIsEstablishing(shot, location) {
    if (dirDescHas(shot, /\bESTABLISHING\b/)) return true;
    if (!['WS','AERIAL'].includes(shot.size) || !location) return false;
    if (shotMentions(shot.description, location)) return true;
    return location.split(/\s+-\s+/).some(seg =>
      seg.trim().length >= 3 && shotMentions(shot.description, seg.trim()));
  }
  const coverageGapKey = gap => [gap.sceneId, gap.kind,
    dirNormalize(gap.subject || '')].join('|');
  function analyzeCoverage(state, opts) {
    opts = opts || {};
    const weights = Object.assign({}, COVERAGE_WEIGHTS);
    if (opts.weights && typeof opts.weights === 'object')
      for (const k of Object.keys(COVERAGE_WEIGHTS)) {
        const v = Number(opts.weights[k]);
        if (opts.weights[k] != null && Number.isFinite(v) && v >= 0)
          weights[k] = Math.min(v, 1000);
      }
    const reactionMin = opts.reactionMinSpeakers != null ? opts.reactionMinSpeakers : 2;
    const shots = dirShots(state), tags = dirTags(state);
    const lines = dirDialogueLines(state);
    const lineCounts = new Map();
    for (const l of lines) {
      const k = l.sceneId + '|' + dirNormalize(l.speaker);
      lineCounts.set(k, (lineCounts.get(k) || 0) + 1);
    }
    const seenLocations = new Set();
    // Group once: per-scene filter over all shots/tags was quadratic.
    const shotsByScene = new Map(), propsByScene = new Map();
    for (const sh of shots) {
      if (!shotsByScene.has(sh.sceneId)) shotsByScene.set(sh.sceneId, []);
      shotsByScene.get(sh.sceneId).push(sh);
    }
    for (const t of tags) {
      if (t.category !== 'props') continue;
      if (!propsByScene.has(t.sceneId))
        propsByScene.set(t.sceneId, { list: [], seen: new Set() });
      const rec = propsByScene.get(t.sceneId);
      const k = dirNormalize(t.label);
      if (!rec.seen.has(k)) { rec.seen.add(k); rec.list.push(t.label); }
    }
    const scenes = directorScenes(state).map(scene => {
      const omitted = !!scene.omitted;
      const content = scene.nodes.filter(b =>
        ['action','dialogue','character','lyric','centered'].includes(b.kind) &&
        String(b.text || '').trim());
      const empty = content.length === 0;
      const sceneShots = shotsByScene.get(scene.sceneId) || [];
      // Omitted shots cover nothing (core parity).
      const activeShots = sceneShots.filter(s => s.status !== 'omit');
      const props = (propsByScene.get(scene.sceneId) || {}).list || [];
      const locKey = dirNormalize(scene.location || scene.slugline);
      const isNewLocation = !omitted && !empty && !seenLocations.has(locKey);
      if (!omitted && !empty) seenLocations.add(locKey);
      const speakers = scene.characters;
      const lineCount = name => lineCounts.get(scene.sceneId + '|' +
        dirNormalize(name)) || 0;
      const master = activeShots.some(dirIsMaster);
      const singlesCovered = speakers.filter(name => activeShots.some(s =>
        ['CU','MCU','MS','OTS'].includes(s.size) && shotMentions(s.description, name)));
      const singlesCoveredSet = new Set(singlesCovered);
      const singlesMissing = speakers.filter(nm => !singlesCoveredSet.has(nm));
      const reaction = speakers.length >= reactionMin
        ? activeShots.some(s => ['CU','MCU','ECU','OTS'].includes(s.size) &&
            dirDescHas(s, /\b(REACT|REACTION|REACTS|LISTEN|LISTENING|LISTENS)\b/))
        : null;
      const insertsCovered = props.filter(p => activeShots.some(s =>
        (s.size === 'INSERT' && shotMentions(s.description, p)) ||
        shotMentions(s.description, p)));
      const insertsCoveredSet = new Set(insertsCovered);
      const insertsMissing = props.filter(p => !insertsCoveredSet.has(p));
      const establishing = isNewLocation
        ? activeShots.some(s => dirIsEstablishing(s, scene.location)) : null;
      const gaps = [];
      const gap = (kind, severity, subject, message, suggestion) =>
        gaps.push({ kind, severity, sceneId: scene.sceneId,
          sceneNumber: scene.number, subject, message, suggestion });
      if (!empty && !omitted) {
        const noShots = activeShots.length === 0;
        if (!master) gap('missing-master', 'high', undefined,
          'Scene ' + scene.number + ' has no master/wide' +
            (noShots ? ' (no shots planned at all)' : '') +
            ' — geography and blocking are uncovered.',
          { size: 'WS', movement: 'static',
            description: 'Master wide — ' + scene.slugline + ': full geography, all blocking in frame' });
        if (establishing === false) gap('missing-establishing',
          scene.intExt === 'EXT' ? 'medium' : 'low', scene.location,
          'Scene ' + scene.number + ' is the first at ' +
            (scene.location || 'this location') + ' with no establishing wide naming it.',
          { size: scene.intExt === 'EXT' ? 'AERIAL' : 'WS', movement: 'static',
            description: 'Establishing wide of ' + (scene.location || scene.slugline) +
              ' (' + (scene.intExt || 'INT') + ') before the action starts' });
        for (const name of singlesMissing) {
          const other = speakers.find(s => s !== name);
          gap('missing-single', lineCount(name) >= 2 ? 'high' : 'medium', name,
            name + ' speaks in scene ' + scene.number +
              ' but has no single (CU/MCU/MS/OTS naming them).',
            { size: 'MCU', movement: 'static',
              description: 'MCU single on ' + name +
                (other ? ' — eyeline to ' + other : '') +
                ', hold through the lines for reaction cutaways' });
        }
        if (reaction === false) {
          const listener = speakers[1] || speakers[0];
          gap('missing-reaction', 'medium', listener,
            'Scene ' + scene.number + ' has ' + speakers.length +
              ' speakers but no reaction/listening shot — dialogue will cut on the speaker every time.',
            { size: 'MCU', movement: 'static',
              description: 'MCU reaction — ' + listener + ' listening, silent, while the others speak' });
        }
        for (const prop of insertsMissing) gap('missing-insert', 'medium', prop,
          'Tagged prop "' + prop + '" in scene ' + scene.number +
            ' is never shown in an insert or named in a shot.',
          { size: 'INSERT', movement: 'static',
            description: 'Insert close-up of ' + prop + ' — the moment it matters, hands in frame' });
      }
      let earned = 0, applicable = 0;
      if (!empty && !omitted) {
        applicable += weights.master; if (master) earned += weights.master;
        if (speakers.length) {
          applicable += weights.singles;
          earned += weights.singles * singlesCovered.length / speakers.length;
        }
        if (reaction !== null) { applicable += weights.reaction; if (reaction) earned += weights.reaction; }
        if (props.length) {
          applicable += weights.inserts;
          earned += weights.inserts * insertsCovered.length / props.length;
        }
        if (establishing !== null) {
          applicable += weights.establishing; if (establishing) earned += weights.establishing;
        }
      }
      const score = applicable ? dirRound1(earned / applicable * 100) : 100;
      const weightWords = content
        .filter(b => b.kind === 'action' || b.kind === 'dialogue')
        .reduce((a, b) => a + dirWords(b.text).length, 0);
      return { sceneId: scene.sceneId, sceneNumber: scene.number,
        slugline: scene.slugline, location: scene.location, intExt: scene.intExt,
        isNewLocation, empty, omitted, speakingCharacters: speakers,
        actionBeats: scene.nodes.filter(b => b.kind === 'action' && String(b.text || '').trim()).length,
        props, shots: sceneShots,
        checks: { master,
          singles: { covered: singlesCovered, missing: singlesMissing },
          reaction, inserts: { covered: insertsCovered, missing: insertsMissing },
          establishing },
        gaps, score, weight: empty || omitted ? 0 : Math.max(1, weightWords) };
    });
    const gaps = scenes.flatMap(s => s.gaps);
    gaps.forEach(g => { g.key = coverageGapKey(g); });
    const gapsBySeverity = { high: 0, medium: 0, low: 0 };
    const gapsByKind = { 'missing-master': 0, 'missing-single': 0,
      'missing-reaction': 0, 'missing-insert': 0, 'missing-establishing': 0 };
    for (const g of gaps) { gapsBySeverity[g.severity]++; gapsByKind[g.kind]++; }
    const totalWeight = scenes.reduce((a, s) => a + s.weight, 0);
    const filmScore = totalWeight
      ? dirRound1(scenes.reduce((a, s) => a + s.score * s.weight, 0) / totalWeight) : 100;
    return { scenes, gaps, totalGaps: gaps.length, gapsBySeverity, gapsByKind, filmScore };
  }
  /* Desktop shot record for an accepted suggestion (label from list order). */
  function coverageSuggestionShot(gap) {
    const move = String(gap.suggestion.movement || 'static');
    return { sceneId: gap.sceneId, desc: gap.suggestion.description,
      size: gap.suggestion.size,
      movement: move.charAt(0).toUpperCase() + move.slice(1), lens: '', notes: '' };
  }

  /* ---- continuity (core src/continuity.ts) ---- */
  const DIR_CONTINUOUS = new Set(['CONTINUOUS', 'CONTINUU']);
  const DIR_MOMENTS = new Set(['MOMENTS LATER','LATER','PUȚIN MAI TÂRZIU',
    'PUTIN MAI TARZIU','MAI TÂRZIU','MAI TARZIU']);
  const DIR_DAY = new Set(['DAY', 'ZI']);
  const DIR_NIGHT = new Set(['NIGHT', 'NOAPTE']);
  const DIR_OTHER_TIME = new Set(['DAWN','DUSK','ZORI','AMURG','MORNING','EVENING',
    'AFTERNOON','DIMINEAȚĂ','DIMINEATA','SEARĂ','SEARA','DUPĂ-AMIAZĂ','DUPA-AMIAZA',
    'SAME TIME','ACELAȘI TIMP','ACELASI TIMP','FLASHBACK','FLASH FORWARD']);
  function parseSluglineTail(scene) {
    const body = String(scene.slugline || '').replace(
      /^\s*(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s+/i, '');
    let chain = null, dayNight = null;
    const locationParts = [];
    for (const seg of body.split(/\s+-\s+/)) {
      const key = dirNormalize(seg);
      if (DIR_CONTINUOUS.has(key)) chain = 'continuous';
      else if (DIR_MOMENTS.has(key)) { if (!chain) chain = 'moments-later'; }
      else if (DIR_DAY.has(key)) dayNight = 'day';
      else if (DIR_NIGHT.has(key)) dayNight = 'night';
      else if (DIR_OTHER_TIME.has(key)) { /* transition time */ }
      else if (seg.trim()) locationParts.push(seg.trim());
    }
    return { location: locationParts.join(' - ') || (scene.location || scene.slugline),
      chain, dayNight };
  }
  const DIR_TRAVEL_RE = /\b(driv\w*|walk\w*|run\w*|arriv\w*|enter\w*|travel\w*|ride\w*|rid\w*|ajunge|ajung\w*|intr\w*|merge|merg\w*|alearg\w*|conduc\w*|drum|pleac\w*)\b/i;
  const DIR_TAG_KIND = { props: 'prop', wardrobe: 'wardrobe', makeupHair: 'makeup' };
  const DIR_SEV_RANK = { high: 0, medium: 1, low: 2 };
  function trackContinuity(state, annotations) {
    annotations = annotations || [];
    const scenes = directorScenes(state);
    const tags = dirTags(state);
    const sceneIndex = new Map(scenes.map((s, i) => [s.sceneId, i]));
    const tails = scenes.map(parseSluglineTail);
    const presence = scenes.map(scene => {
      const present = [];
      const add = name => {
        if (!present.some(p => dirNormalize(p) === dirNormalize(name))) present.push(name);
      };
      scene.characters.forEach(add);
      for (const t of tags)
        if (t.sceneId === scene.sceneId && t.category === 'cast') add(t.label);
      return present;
    });
    const subjects = new Map();
    const acc = (kind, subject) => {
      const key = kind + '|' + dirNormalize(subject);
      let a = subjects.get(key);
      if (!a) { a = { kind, subject, byScene: new Map(), annotated: false };
        subjects.set(key, a); }
      return a;
    };
    for (const t of tags) {
      const kind = DIR_TAG_KIND[t.category];
      const idx = sceneIndex.get(t.sceneId);
      if (!kind || idx === undefined) continue;
      const a = acc(kind, t.label);
      if (!a.byScene.has(idx)) a.byScene.set(idx, { sceneId: t.sceneId,
        sceneNumber: scenes[idx].number, sceneIndex: idx, source: 'tag' });
    }
    for (const ann of annotations) {
      const idx = sceneIndex.get(ann.sceneId);
      if (idx === undefined) continue;
      const a = acc(ann.subjectKind, ann.subject);
      a.annotated = true;
      const prev = a.byScene.get(idx);
      a.byScene.set(idx, { sceneId: ann.sceneId, sceneNumber: scenes[idx].number,
        sceneIndex: idx, source: prev ? 'both' : 'annotation',
        state: ann.state, note: ann.note });
    }
    const timelines = [...subjects.values()].map(a => {
      const appearances = [...a.byScene.values()]
        .sort((x, y) => x.sceneIndex - y.sceneIndex);
      const first = appearances[0].sceneIndex;
      const last = appearances[appearances.length - 1].sceneIndex;
      const absent = [];
      for (let i = first; i <= last; i++)
        if (!a.byScene.has(i)) absent.push(scenes[i].number);
      return { kind: a.kind, subject: a.subject, appearances,
        firstSceneNumber: appearances[0].sceneNumber,
        lastSceneNumber: appearances[appearances.length - 1].sceneNumber,
        absentSceneNumbers: absent };
    }).sort((x, y) => x.appearances[0].sceneIndex - y.appearances[0].sceneIndex ||
      x.kind.localeCompare(y.kind) || x.subject.localeCompare(y.subject));
    const warnings = [];
    const bump = s => s === 'low' ? 'medium' : 'high';
    for (const a of subjects.values()) {
      const apps = [...a.byScene.values()].sort((x, y) => x.sceneIndex - y.sceneIndex);
      for (let i = 1; i < apps.length; i++) {
        const prev = apps[i - 1], cur = apps[i];
        const gapScenes = cur.sceneIndex - prev.sceneIndex - 1;
        const prevState = prev.state ? dirNormalize(prev.state) : null;
        const curState = cur.state ? dirNormalize(cur.state) : null;
        const stateChanged = !!(prevState && curState && prevState !== curState);
        if (gapScenes >= 1) {
          if (!a.annotated || cur.note) continue;
          if (curState && prevState && !stateChanged) continue;
          if (curState && !prevState) continue;
          let severity = gapScenes >= 4 ? 'high' : gapScenes >= 2 ? 'medium' : 'low';
          if (stateChanged) severity = bump(severity);
          warnings.push({ kind: 'reappearance-state', severity,
            sceneId: cur.sceneId, sceneNumber: cur.sceneNumber, subject: a.subject,
            relatedSceneNumber: prev.sceneNumber,
            message: stateChanged
              ? a.subject + ' (' + a.kind + ') reappears in scene ' + cur.sceneNumber +
                ' after ' + gapScenes + ' absent scene(s) with state "' + cur.state +
                '", was "' + prev.state + '" in scene ' + prev.sceneNumber +
                ', and no note explains the change.'
              : a.subject + ' (' + a.kind + ') reappears in scene ' + cur.sceneNumber +
                ' after ' + gapScenes + ' absent scene(s) with no state annotation' +
                (prev.state ? ' (last known: "' + prev.state + '" in scene ' +
                  prev.sceneNumber + ')' : '') + '.' });
        } else if (stateChanged && !cur.note) {
          const chained = tails[cur.sceneIndex].chain === 'continuous';
          warnings.push({ kind: 'unexplained-state-change',
            severity: chained ? 'high' : 'medium',
            sceneId: cur.sceneId, sceneNumber: cur.sceneNumber, subject: a.subject,
            relatedSceneNumber: prev.sceneNumber,
            message: a.subject + ' (' + a.kind + ') state changes "' + prev.state +
              '" (scene ' + prev.sceneNumber + ') -> "' + cur.state + '" (scene ' +
              cur.sceneNumber + ') with no note explaining it' +
              (chained ? ' — and the scenes are CONTINUOUS' : '') + '.' });
        }
      }
    }
    let effectiveDayNight = null;
    for (let i = 0; i < scenes.length; i++) {
      const tail = tails[i];
      if (i > 0 && tail.chain) {
        const prev = scenes[i - 1], cur = scenes[i];
        const prevLoc = dirNormalize(tails[i - 1].location);
        const curLoc = dirNormalize(tail.location);
        if (prevLoc !== curLoc) {
          const actionJoined = cur.nodes.filter(b => b.kind === 'action')
            .map(b => dirStripMarkup(b.text)).join(' ');
          for (const name of presence[i]) {
            if (!presence[i - 1].some(p => dirNormalize(p) === dirNormalize(name))) continue;
            const travelNoted = DIR_TRAVEL_RE.test(actionJoined) ||
              annotations.some(ann => ann.sceneId === cur.sceneId &&
                dirNormalize(ann.subject).startsWith(dirNormalize(name)) &&
                ann.note && DIR_TRAVEL_RE.test(ann.note));
            if (travelNoted) continue;
            warnings.push({ kind: 'continuous-location',
              severity: tail.chain === 'continuous' ? 'high' : 'medium',
              sceneId: cur.sceneId, sceneNumber: cur.number, subject: name,
              relatedSceneNumber: prev.number,
              message: name + ' is in ' + tails[i - 1].location + ' (scene ' +
                prev.number + ') and ' + tail.location + ' (scene ' + cur.number +
                ') under a ' + (tail.chain === 'continuous' ? 'CONTINUOUS' : 'MOMENTS LATER') +
                ' slugline, with no travel noted.' });
          }
        }
        if (tail.dayNight && effectiveDayNight && tail.dayNight !== effectiveDayNight)
          warnings.push({ kind: 'continuous-time-flip',
            severity: tail.chain === 'continuous' ? 'high' : 'medium',
            sceneId: scenes[i].sceneId, sceneNumber: scenes[i].number,
            relatedSceneNumber: scenes[i - 1].number,
            message: 'Scene ' + scenes[i].number + ' is ' + tail.dayNight.toUpperCase() +
              ' but continues ' + (tail.chain === 'continuous' ? 'CONTINUOUS' : 'MOMENTS LATER') +
              ' from a ' + effectiveDayNight.toUpperCase() + ' scene (' +
              scenes[i - 1].number + ') — day/night cannot flip inside the chain.' });
      }
      if (tail.dayNight) effectiveDayNight = tail.dayNight;
      else if (!tail.chain) effectiveDayNight = null;
    }
    if (annotations.length) {
      const wardrobeSubjects = annotations
        .filter(a => a.subjectKind === 'wardrobe')
        .map(a => dirNormalize(a.subject));
      const firstSpeaking = new Map();
      scenes.forEach((scene, i) => {
        for (const name of scene.characters)
          if (!firstSpeaking.has(dirNormalize(name)))
            firstSpeaking.set(dirNormalize(name), i);
      });
      for (const [key, idx] of firstSpeaking) {
        const covered = wardrobeSubjects.some(s => s === key ||
          s.startsWith(key + ' ') || s.startsWith(key + '—') ||
          s.startsWith(key + '-') || s.startsWith(key + '('));
        if (covered) continue;
        const display = presence[idx].find(p => dirNormalize(p) === key) || key;
        warnings.push({ kind: 'no-wardrobe-annotation', severity: 'low',
          sceneId: scenes[idx].sceneId, sceneNumber: scenes[idx].number,
          subject: display,
          message: display + ' speaks (first in scene ' + scenes[idx].number +
            ') but has no wardrobe annotation anywhere.' });
      }
    }
    warnings.sort((x, y) =>
      (sceneIndex.get(x.sceneId) || 0) - (sceneIndex.get(y.sceneId) || 0) ||
      DIR_SEV_RANK[x.severity] - DIR_SEV_RANK[y.severity] ||
      x.kind.localeCompare(y.kind) ||
      String(x.subject || '').localeCompare(String(y.subject || '')));
    const warningsBySeverity = { high: 0, medium: 0, low: 0 };
    const warningsByKind = { 'reappearance-state': 0, 'unexplained-state-change': 0,
      'continuous-location': 0, 'continuous-time-flip': 0, 'no-wardrobe-annotation': 0 };
    for (const w of warnings) { warningsBySeverity[w.severity]++; warningsByKind[w.kind]++; }
    return { timelines, warnings, totalWarnings: warnings.length,
      warningsBySeverity, warningsByKind };
  }

  /* ---- script doctor (core src/script-doctor.ts; local rule-based) ---- */
  const DOCTOR_METHOD_NOTE = 'Local rule-based heuristics — no external LLM. ' +
    'Each finding quotes its evidence; patterns can false-positive on ' +
    'deliberate choices. Writer decides.';
  const DOCTOR_THRESHOLDS = { expositionRatio: 3, expositionMinDialogueWords: 30,
    infoDumpWords: 20, longLineWords: 35, sceneLengthMultiple: 2, tinyCluster: 3,
    locationRun: 4, intOnlyRun: 8, structureMinScenes: 12,
    protagonistOwnSceneMinSharePct: 25, protagonistMinSharePct: 15 };
  const DOCTOR_TEMPLATES = {
    feature: { name: 'Feature Film', targetPages: [90, 120], beats: [
      ['Opening Image', 1], ['Inciting Incident', 12], ['Plot Point 1', 25],
      ['Midpoint', 55], ['Plot Point 2', 85], ['Climax', 105],
      ['Resolution', 112], ['Final Image', 115]] },
    short: { name: 'Short Film', targetPages: [5, 15], beats: [
      ['Hook', 1], ['Setup', 2], ['The Turn', 6], ['Climax', 10], ['Button', 12]] },
    'tv-hour': { name: 'TV Hour (Drama)', targetPages: [50, 62], beats: [
      ['Teaser', 1], ['Act One', 6], ['Act Two', 18], ['Act Three', 30],
      ['Act Four', 42], ['Tag', 54]] },
    'tv-half': { name: 'TV Half-Hour', targetPages: [28, 35], beats: [
      ['Cold Open', 1], ['Act One', 4], ['Act Two', 14], ['Act Three', 24], ['Tag', 30]] },
    sitcom: { name: 'Sitcom (Multi-Cam)', targetPages: [40, 55], beats: [
      ['Cold Open', 1], ['Act One', 6], ['Act Two', 24], ['Tag', 42]] },
    stage: { name: 'Stage Play', targetPages: [80, 120], beats: [
      ['Act I — Opening', 1], ['Act I — Inciting Incident', 15],
      ['Act I Curtain', 45], ['Act II — Complications', 60], ['Climax', 95],
      ['Resolution / Curtain', 105]] },
    comic: { name: 'Comic / Graphic Novel', targetPages: [20, 24], beats: [
      ['Page One Hook', 1], ['Setup', 3], ['Inciting Incident', 6],
      ['Midpoint Twist', 12], ['Climax', 19]] },
  };
  const dirFold = text => dirStripMarkup(text).normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();
  const DIR_TURN = [/\?/,
    /\b(no|not|never|don't|doesn't|can't|won't|isn't|aren't|nu|niciodata|nici|n-am)\b/,
    /\b(decide|decided|choose|chose|choice|promise|refuse|refused|agree|agreed|decid|aleg|ales|hotarasc|promit|refuz)\b/,
    /\b(enter|enters|entered|arrive|arrives|arrived|leave|leaves|left|exit|exits|return|returns|intra|intru|soseste|pleaca|plec|iese|revine)\b/,
    /\b(realize|realise|discover|discovered|truth|secret|reveal|reveals|lied|aflu|descopar|adevarul|secretul|mintit)\b/,
    /\b(stop|enough|shut up|fight|grab|grabs|push|pushes|slap|opreste|ajunge|taci|lupta)\b/];
  const DIR_EXPO = [/\bas you know\b/, /\bremember when\b/, /\byou know that\b/,
    /\byears ago\b/, /\bever since\b/, /\bthe reason (is|was)\b/,
    /\blet me explain\b/, /\bwhat you don't know\b/, /\bstii ca\b/, /\btii ca\b/,
    /\biti amintesti\b/, /\bdupa cum stii\b/, /\bacum (multi )?ani\b/,
    /\bde cand\b/, /\bmotivul este\b/, /\blasa-ma sa-ti explic\b/,
    /\btrebuie sa stii\b/];
  const DIR_SHOW = [
    /\bi (am|'m) (so |really |very )?(angry|afraid|scared|in love|sad|happy|furious|terrified|ashamed|jealous|lonely|nervous)\b/,
    /\bi feel (so |really )?(angry|afraid|scared|sad|happy|ashamed|alone|lost)\b/,
    /\bi love you\b/,
    /\bsunt (furios|furioasa|trist|trista|fericit|fericita|indragostit|indragostita|speriat|speriata|singur|singura)\b/,
    /\bmi-e (frica|rusine|dor)\b/, /\bte iubesc\b/,
    /\bma simt (trist|trista|singur|singura|pierdut|pierduta)\b/];
  const DIR_NOSE = [/\bi hate you because\b/, /\bthe truth is,? i\b/,
    /\bi('ve| have) always (loved|hated|wanted|feared)\b/,
    /\byou never (loved|wanted|understood) me\b/,
    /\bbecause i (love|hate|fear|need) you\b/, /\bwhat i really want is\b/,
    /\badevarul este ca (eu|te|nu)\b/, /\bte urasc pentru ca\b/,
    /\bintotdeauna te-am (iubit|urat)\b/, /\bce vreau cu adevarat este\b/,
    /\bpentru ca te (iubesc|urasc)\b/];
  const DIR_ACTIVE = /\b(grab|grabs|run|runs|open|opens|slam|slams|take|takes|give|gives|build|builds|break|breaks|chase|chases|hide|hides|steal|steals|fight|fights|kiss|kisses|call|calls|drive|drives|write|writes|sign|signs|choose|chooses|decide|decides|push|pushes|pull|pulls|throw|throws|catch|catches|climb|climbs|jump|jumps|apuca|fuge|deschide|construieste|rupe|ascunde|fura|lupta|suna|scrie|semneaza|alege|decide|impinge|arunca|prinde|sare|loveste|impusca)\b/;
  const DIR_PASSIVE = /\b(waits|waiting|watches|watching|listens|listening|shrugs|nods|sits|sitting|stands|standing|stares|is told|is given|is handed|asteapta|priveste|asculta|ridica din umeri|da din cap|se uita)\b/;
  const DOCTOR_CATEGORIES = ['scene-function','exposition','show-dont-tell',
    'on-the-nose','disappearance','scene-length','location-monotony',
    'structure','protagonist-agency','slugline'];
  function analyzeScript(state, opts) {
    opts = opts || {};
    const th = Object.assign({}, DOCTOR_THRESHOLDS, opts.thresholds || {});
    // Omitted scenes are out of the film: no findings, no stats,
    // no median/absence/structure weight (numbers stay original).
    const scenes = directorScenes(state).filter(s => !s.omitted);
    const lines = dirDialogueLines(state);
    const actions = dirActionText(state);
    const template = (opts.templateId && hasOwn(DOCTOR_TEMPLATES, opts.templateId))
      ? DOCTOR_TEMPLATES[opts.templateId] : undefined;
    // dialogue stats (core analytics.dialogueStats essentials)
    const bySpeaker = new Map();
    for (const l of lines) {
      const r = bySpeaker.get(l.speaker) || { speaker: l.speaker, lines: 0, words: 0 };
      r.lines++; r.words += dirWords(l.text).length; bySpeaker.set(l.speaker, r);
    }
    const perCharacter = [...bySpeaker.values()]
      .sort((a, b) => b.words - a.words || a.speaker.localeCompare(b.speaker));
    const totalDialogueWords = perCharacter.reduce((a, c) => a + c.words, 0);
    // scene lengths in eighths (desktop sceneEighths = core line model)
    const sceneEighthsList = scenes.map(s => ({ sceneId: s.sceneId,
      number: s.number, slugline: s.slugline, eighths: sceneEighths(s.nodes, state) }));
    const sortedEighths = sceneEighthsList.map(s => s.eighths).sort((a, b) => a - b);
    const medianEighths = !sortedEighths.length ? 0
      : sortedEighths.length % 2
        ? sortedEighths[Math.floor(sortedEighths.length / 2)]
        : (sortedEighths[sortedEighths.length / 2 - 1] +
           sortedEighths[sortedEighths.length / 2]) / 2;
    const drafts = []; const idCounters = new Map();
    const truncate = text => {
      const t = String(text || '').replace(/\s+/g, ' ').trim();
      return t.length <= 160 ? t : t.slice(0, 159) + '…';
    };
    const add = (category, severity, subkind, sceneIndex, title, evidence,
                 suggestion, blockId) => {
      const scene = scenes[sceneIndex];
      const base = category + ':' + (scene ? scene.number : 'global') + ':' + subkind;
      const n = (idCounters.get(base) || 0) + 1;
      idCounters.set(base, n);
      drafts.push({ sceneIndex, finding: Object.assign(
        { id: base + ':' + n, category, severity },
        scene ? { sceneId: scene.sceneId, sceneNumber: scene.number } : {},
        blockId ? { blockId } : {},
        { title, evidence: truncate(evidence), suggestion }) });
    };
    const sceneIndexById = new Map(scenes.map((s, i) => [s.sceneId, i]));
    const sceneIndexOf = sceneId => sceneIndexById.get(sceneId) || 0;
    // Group once instead of filtering all lines/actions per scene.
    const linesByScene = scenes.map(() => []);
    const actionsByScene = scenes.map(() => []);
    for (const l of lines) {
      const i = sceneIndexById.get(l.sceneId);
      if (i !== undefined) linesByScene[i].push(l);
    }
    for (const a of actions) {
      const i = sceneIndexById.get(a.sceneId);
      if (i !== undefined) actionsByScene[i].push(a);
    }
    const sceneText = i => dirFold([
      ...actionsByScene[i].map(a => a.text),
      ...linesByScene[i].map(l => l.text)].join(' '));
    if (scenes.length === 0)
      add('structure', 'high', 'no-scenes', -1, 'No scenes found',
        '(no scene headings in the script)',
        'Add sluglines (INT./EXT. LOCATION - DAY) so scenes can be shot, scheduled and analysed.');
    for (let i = 1; i < scenes.length; i++) {
      const cast = [...scenes[i].characters].sort().join('|');
      const prevCast = [...scenes[i - 1].characters].sort().join('|');
      if (cast !== prevCast) continue;
      const text = sceneText(i);
      if (!text.trim() || DIR_TURN.some(re => re.test(text))) continue;
      const first = linesByScene[i][0] || actionsByScene[i][0];
      add('scene-function', 'medium', 'no-turn', i,
        'Scene ' + scenes[i].number + ' may not turn',
        first ? first.text : scenes[i].slugline,
        'Give the scene a turn the camera can register: a decision, a refusal, an arrival/departure, or new information that changes what a character does next — or cut/merge it.',
        first && first.blockId);
    }
    scenes.forEach((scene, i) => {
      const dWords = linesByScene[i].reduce((a, l) => a + dirWords(l.text).length, 0);
      const aWords = actionsByScene[i].reduce((a, b) => a + dirWords(b.text).length, 0);
      if (dWords >= th.expositionMinDialogueWords &&
          dWords >= th.expositionRatio * Math.max(aWords, 1)) {
        const ratio = aWords ? dirRound2(dWords / aWords) : dWords;
        const first = linesByScene[i][0];
        add('exposition', ratio >= th.expositionRatio * 2 ? 'high' : 'medium',
          'dialogue-heavy', i,
          'Scene ' + scene.number + ' is dialogue-heavy (' + dWords +
            ' dialogue vs ' + aWords + ' action words)',
          first ? first.text : scene.slugline,
          'Move information into behaviour, props or a visual reveal; let characters do something while they talk, or split the scene around an action beat.',
          first && first.blockId);
      }
    });
    for (const line of lines) {
      const wc = dirWords(line.text).length;
      if (wc >= th.infoDumpWords && DIR_EXPO.some(re => re.test(dirFold(line.text))))
        add('exposition', wc > th.longLineWords ? 'high' : 'medium', 'info-dump',
          sceneIndexOf(line.sceneId),
          line.speaker + ' delivers an info dump (' + wc + ' words)', line.text,
          'Characters rarely explain what both already know. Cut to the one new fact, show the rest (photo, scar, empty chair), or let the other character force it out.',
          line.blockId);
    }
    for (const line of lines) {
      const folded = dirFold(line.text);
      if (DIR_SHOW.some(re => re.test(folded)))
        add('show-dont-tell', 'medium', 'stated-emotion', sceneIndexOf(line.sceneId),
          line.speaker + ' states an emotion the camera could show', line.text,
          'Externalise it: a gesture, a prop handled wrong, distance closed/opened, a look held a beat too long. If the line stays, it should cost the character something to say.',
          line.blockId);
      const wc = dirWords(line.text).length;
      const nose = DIR_NOSE.some(re => re.test(folded));
      if (nose || wc > th.longLineWords)
        add('on-the-nose', nose && wc > th.longLineWords ? 'high' : 'medium',
          nose ? 'named-subtext' : 'long-line', sceneIndexOf(line.sceneId),
          nose ? line.speaker + ' names the subtext directly'
               : line.speaker + ' speaks ' + wc + ' words without interruption',
          line.text,
          nose
            ? 'Let the audience infer it: talk about the object/errand, not the feeling; keep the true sentence for the one moment it breaks through.'
            : 'Break it with an interruption, a reaction shot, or business with a prop — or cut to the sentence the scene actually turns on.',
          line.blockId);
    }
    const protagonistName = opts.protagonist
      ? ((perCharacter.find(c =>
          dirNormalize(c.speaker) === dirNormalize(opts.protagonist)) || {}).speaker ||
         String(opts.protagonist).toUpperCase())
      : (perCharacter[0] && perCharacter[0].speaker);
    const absenceThreshold = (opts.thresholds && opts.thresholds.absenceScenes) ||
      Math.min(8, Math.max(1, Math.ceil(scenes.length * 0.25)));
    const speakers = [...new Set(lines.map(l => l.speaker))];
    const speakerScenes = new Map();
    linesByScene.forEach((ls, i) => {
      for (const l of ls) {
        if (!speakerScenes.has(l.speaker)) speakerScenes.set(l.speaker, new Set());
        speakerScenes.get(l.speaker).add(i);
      }
    });
    for (const speaker of speakers) {
      const presentSet = speakerScenes.get(speaker) || new Set();
      const present = scenes.map((s, i) => presentSet.has(i));
      const idx = present.map((p, i) => p ? i : -1).filter(i => i >= 0);
      if (idx.length < 2) continue;
      let runStart = -1;
      for (let i = idx[0]; i <= idx[idx.length - 1]; i++) {
        if (!present[i] && runStart < 0) runStart = i;
        if ((present[i] || i === idx[idx.length - 1]) && runStart >= 0) {
          const gapScenes = (present[i] ? i : i + 1) - runStart;
          if (gapScenes >= absenceThreshold) {
            const isProtagonist = protagonistName !== undefined &&
              dirNormalize(speaker) === dirNormalize(protagonistName);
            add('disappearance', isProtagonist ? 'high' : 'medium', 'absence-gap',
              runStart,
              speaker + ' disappears for ' + gapScenes + ' scenes (from scene ' +
                scenes[runStart].number + ')',
              scenes[runStart].slugline,
              isProtagonist
                ? 'The audience follows the protagonist; if they vanish, plant a reminder (their objective advancing off-screen, a consequence arriving) or shorten the detour.'
                : 'Either reintroduce them with a changed status, mention them so the return lands, or accept the exit and make the return a turn.',
              scenes[runStart].sceneId);
          }
          runStart = -1;
        }
      }
    }
    if (medianEighths > 0)
      for (const s of sceneEighthsList)
        if (s.eighths > th.sceneLengthMultiple * medianEighths && s.eighths >= 4)
          add('scene-length',
            s.eighths > th.sceneLengthMultiple * 1.5 * medianEighths ? 'high' : 'medium',
            'long-scene', sceneIndexOf(s.sceneId),
            'Scene ' + s.number + ' runs ' + formatEighths(s.eighths) +
              ' pages vs a ' + medianEighths + '/8-page median',
            s.slugline,
            'Long scenes sag unless they contain their own turns. Split at the reversal, move a beat to another location, or cut the throat-clearing first half-page.',
            s.sceneId);
    const contentLines = s => s.nodes
      .filter(b => b.kind !== 'sceneHeading' && dirStripMarkup(b.text).trim()).length;
    for (let i = 0; i < scenes.length;) {
      if (contentLines(scenes[i]) > 1) { i++; continue; }
      let j = i;
      while (j < scenes.length && contentLines(scenes[j]) <= 1) j++;
      if (j - i >= th.tinyCluster)
        add('scene-length', 'low', 'tiny-cluster', i,
          (j - i) + ' tiny scenes in a row (from scene ' + scenes[i].number + ')',
          scenes[i].slugline,
          'A run of one-line scenes reads as montage or fragmentation. If that is not the intent, merge beats or give one scene room to breathe.',
          scenes[i].sceneId);
      i = j;
    }
    const runs = key => {
      const out = [];
      for (let i = 0; i < scenes.length;) {
        const k = key(scenes[i]);
        if (k === null) { i++; continue; }
        let j = i + 1;
        while (j < scenes.length && key(scenes[j]) === k) j++;
        out.push({ start: i, length: j - i, key: k });
        i = j;
      }
      return out;
    };
    for (const run of runs(s => s.location ? dirNormalize(s.location) : null))
      if (run.length >= th.locationRun)
        add('location-monotony', run.length >= th.locationRun * 2 ? 'high' : 'medium',
          'same-location', run.start,
          run.length + ' consecutive scenes in ' + scenes[run.start].location,
          scenes[run.start].slugline,
          'Same walls, same light: vary the visual grammar (time of day, a corner never used, one scene moved outside) or consolidate so the return to this place means something.',
          scenes[run.start].sceneId);
    for (const run of runs(s => s.intExt === 'INT' ? 'INT' : null))
      if (run.length >= th.intOnlyRun)
        add('location-monotony', 'low', 'int-only', run.start,
          run.length + ' consecutive interior scenes (from scene ' +
            scenes[run.start].number + ')',
          scenes[run.start].slugline,
          'A long INT-only stretch can feel airless on screen. Consider one exterior beat, a window/threshold scene, or a deliberate reason the film never goes outside.',
          scenes[run.start].sceneId);
    if (scenes.length >= th.structureMinScenes) {
      const sectionFractions = []; let seen = 0;
      const activeIds = new Set(scenes.map(s => s.sceneId));
      for (const b of (state && state.blocks) || []) {
        if (b.kind === 'sceneHeading' && activeIds.has(b.id)) seen++;
        else if (b.kind === 'section' && b.sub !== 'summary' &&
            b.sub !== 'synopsis')
          sectionFractions.push(seen / scenes.length);
      }
      const midTarget = template
        ? (template.targetPages[0] + template.targetPages[1]) / 2 : 0;
      for (const fraction of [0.25, 0.75]) {
        if (sectionFractions.some(f => Math.abs(f - fraction) <= 0.12)) continue;
        const atScene = Math.min(scenes.length - 1, Math.floor(fraction * scenes.length));
        const beat = template && midTarget
          ? template.beats.reduce((best, b) =>
              Math.abs(b[1] / midTarget - fraction) <
              Math.abs(best[1] / midTarget - fraction) ? b : best, template.beats[0])
          : undefined;
        add('structure', 'medium', 'act-break-' + Math.round(fraction * 100), atScene,
          'No section heading near the ' + Math.round(fraction * 100) + '% mark' +
            (beat ? ' (' + template.name + ' checkpoint: ' + beat[0] + ')' : ''),
          scenes[atScene].slugline,
          'Mark the act break with a section heading (# ACT II) where the story commits/turns, so structure is visible in the outline — or confirm the turn really lands here.',
          scenes[atScene].sceneId);
      }
    }
    const hasVisual = i => scenes[i].nodes.some(b =>
      ['action','shot','centered'].includes(b.kind) && dirStripMarkup(b.text).trim());
    if (scenes.length && !hasVisual(0))
      add('structure', 'medium', 'opening-image', 0,
        'Opening scene has no action/visual element', scenes[0].slugline,
        'Open on an image, not a voice: one action line that states the world and tone before anyone speaks.',
        scenes[0].sceneId);
    if (scenes.length > 1 && !hasVisual(scenes.length - 1))
      add('structure', 'medium', 'closing-image', scenes.length - 1,
        'Closing scene has no action/visual element',
        scenes[scenes.length - 1].slugline,
        'End on a final image that answers the opening one; a last line of dialogue alone rarely holds the cut to black.',
        scenes[scenes.length - 1].sceneId);
    let protagonist;
    if (protagonistName) {
      const mine = lines.filter(l =>
        dirNormalize(l.speaker) === dirNormalize(protagonistName));
      const myWords = mine.reduce((a, l) => a + dirWords(l.text).length, 0);
      const scenesPresent = scenes.filter((s, i) =>
        linesByScene[i].some(l => dirNormalize(l.speaker) === dirNormalize(protagonistName))).length;
      const ownSceneWords = scenes.reduce((a, s, i) =>
        linesByScene[i].some(l => dirNormalize(l.speaker) === dirNormalize(protagonistName))
          ? a + linesByScene[i].reduce((x, l) => x + dirWords(l.text).length, 0) : a, 0);
      const nameKey = dirFold(protagonistName);
      const naming = actions.filter(a => dirFold(a.text).includes(nameKey));
      const activeBlocks = naming.filter(a => DIR_ACTIVE.test(dirFold(a.text))).length;
      const passiveBlocks = naming.filter(a => DIR_PASSIVE.test(dirFold(a.text))).length;
      const questions = mine.filter(l => l.text.includes('?')).length;
      protagonist = { name: protagonistName, dialogueWords: myWords,
        dialogueSharePct: totalDialogueWords
          ? dirRound2(myWords / totalDialogueWords * 100) : 0,
        lines: mine.length, questionLines: questions,
        statementLines: mine.length - questions, scenesPresent,
        sceneCount: scenes.length,
        shareInOwnScenesPct: ownSceneWords ? dirRound2(myWords / ownSceneWords * 100) : 0,
        actionBlocksNaming: naming.length, activeVerbBlocks: activeBlocks,
        passiveMarkerBlocks: passiveBlocks,
        activeVerbDensity: naming.length ? dirRound2(activeBlocks / naming.length) : 0 };
      const globalIndex = scenes.length;
      if (protagonist.scenesPresent >= 3 &&
          protagonist.shareInOwnScenesPct < th.protagonistOwnSceneMinSharePct)
        add('protagonist-agency', 'medium', 'low-own-scene-share', globalIndex,
          protagonistName + ' holds only ' + protagonist.shareInOwnScenesPct +
            '% of dialogue in their own scenes',
          protagonistName + ': ' + myWords + ' of ' + ownSceneWords +
            ' dialogue words in scenes where they speak',
          'Others explain the film to your protagonist. Give them the deciding line, the refusal, or the action that ends the scene.');
      if (questions >= 5 && questions > protagonist.statementLines) {
        const q = mine.find(l => l.text.includes('?'));
        add('protagonist-agency', 'medium', 'mostly-questions', globalIndex,
          protagonistName + ' asks ' + questions + ' questions vs ' +
            protagonist.statementLines + ' statements',
          q ? q.text : protagonistName,
          'A protagonist who mostly asks is being led. Convert some questions into accusations, offers or decisions other characters must react to.',
          q && q.blockId);
      }
      if (naming.length >= 3 &&
          (protagonist.activeVerbDensity < 0.34 || passiveBlocks > activeBlocks)) {
        const ev = naming.find(a => DIR_PASSIVE.test(dirFold(a.text))) || naming[0];
        add('protagonist-agency', 'medium', 'passive-in-action', globalIndex,
          protagonistName + ' is passive in action lines (' + activeBlocks +
            ' active vs ' + passiveBlocks + ' passive of ' + naming.length +
            ' naming blocks)',
          ev.text,
          'Put verbs in their hands: they grab, hide, sign, run, break — instead of watching, waiting and being told.',
          ev.blockId);
      }
      if (totalDialogueWords > 0 &&
          protagonist.dialogueSharePct < th.protagonistMinSharePct)
        add('protagonist-agency', 'low', 'low-dialogue-share', globalIndex,
          protagonistName + ' has only ' + protagonist.dialogueSharePct +
            '% of all dialogue',
          protagonistName + ': ' + myWords + ' of ' + totalDialogueWords + ' dialogue words',
          'Fine for an ensemble or a silent lead — otherwise check the film is still told through the person you named protagonist.');
    }
    scenes.forEach((scene, i) => {
      if (!scene.intExt)
        add('slugline', 'medium', 'missing-int-ext', i,
          'Scene ' + scene.number + ' slugline has no INT./EXT.', scene.slugline,
          'Start the slugline with INT., EXT. or INT./EXT. so scheduling, lighting and the breakdown can parse it.',
          scene.sceneId);
      else if (!scene.timeOfDay)
        add('slugline', 'low', 'missing-time-of-day', i,
          'Scene ' + scene.number + ' slugline has no time of day', scene.slugline,
          'End the slugline with - DAY / - NIGHT (ZI / NOAPTE) so the shooting schedule and lighting plan are unambiguous.',
          scene.sceneId);
    });
    drafts.sort((a, b) =>
      DIR_SEV_RANK[a.finding.severity] - DIR_SEV_RANK[b.finding.severity] ||
      a.sceneIndex - b.sceneIndex || a.finding.id.localeCompare(b.finding.id));
    const findings = drafts.map(d => d.finding);
    const bySeverity = { high: 0, medium: 0, low: 0 };
    const byCategory = {};
    DOCTOR_CATEGORIES.forEach(c => { byCategory[c] = 0; });
    for (const f of findings) { bySeverity[f.severity]++; byCategory[f.category]++; }
    return { methodNote: DOCTOR_METHOD_NOTE, findings,
      summary: { total: findings.length, bySeverity, byCategory },
      ...(protagonist ? { protagonist } : {}),
      stats: { sceneCount: scenes.length, dialogueLines: lines.length,
        dialogueWords: totalDialogueWords,
        actionWords: actions.reduce((a, b) => a + dirWords(b.text).length, 0),
        characterCount: speakers.length, medianSceneEighths: medianEighths,
        ...(opts.templateId ? { templateId: opts.templateId } : {}) } };
  }

  /* ---- table read (core src/table-read.ts) ---- */
  const NARRATOR = 'NARRATOR';
  const dirClamp = (n, lo, hi) => Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 1;
  function narratorAssignment(override) {
    override = override || {};
    return { character: NARRATOR, voiceName: override.voiceName,
      pitch: dirClamp(override.pitch != null ? override.pitch : 1, 0.5, 2),
      rate: dirClamp(override.rate != null ? override.rate : 1, 0.5, 2),
      volume: override.volume === undefined ? 1 : dirClamp(override.volume, 0, 1) };
  }
  const VOICE_PALETTE = [[0.85,1.0],[1.25,1.02],[0.65,0.92],[1.45,0.95],[1.0,1.12],
    [0.75,1.08],[1.35,1.1],[0.95,0.88],[1.15,0.9],[0.55,1.0],[1.65,1.0],
    [0.8,0.85],[1.2,1.15],[0.7,1.15],[1.55,1.08],[0.9,0.95],[1.1,1.05],
    [0.6,1.05],[1.8,0.92],[1.05,0.85]];
  const comboKey = (pitch, rate) => dirRound2(pitch) + '|' + dirRound2(rate);
  function nextVoiceCombo(used) {
    for (const [p, r] of VOICE_PALETTE) if (!used.has(comboKey(p, r))) return [p, r];
    for (let i = 0; i < 13 * 7; i++) {
      const pitch = dirRound2(0.6 + ((i * 5) % 13) * 0.1);
      const rate = dirRound2(0.85 + ((i * 3) % 7) * 0.05);
      if (!used.has(comboKey(pitch, rate))) return [pitch, rate];
    }
    for (let i = 0; ; i++) {
      const pitch = dirRound2(0.5 + (i % 151) * 0.01);
      const rate = dirRound2(0.5 + Math.floor(i / 151) * 0.01);
      if (!used.has(comboKey(pitch, rate))) return [pitch, rate];
    }
  }
  function voiceOverrideMap(overrides) {
    const map = new Map();
    if (!overrides) return map;
    if (Array.isArray(overrides)) {
      for (const o of overrides) if (o && o.character) map.set(dirNormalize(o.character), o);
    } else {
      for (const [name, o] of Object.entries(overrides))
        if (o && typeof o === 'object')
          map.set(dirNormalize(o.character || name), Object.assign({ character: name }, o));
    }
    return map;
  }
  function assignVoices(characters, opts) {
    opts = opts || {};
    const overrides = voiceOverrideMap(opts.overrides);
    const narrator = narratorAssignment(Object.assign({},
      overrides.get(dirNormalize(NARRATOR)) || {}, opts.narrator || {}));
    const used = new Set([comboKey(narrator.pitch, narrator.rate)]);
    for (const o of overrides.values())
      if (o.pitch !== undefined && o.rate !== undefined)
        used.add(comboKey(dirClamp(o.pitch, 0.5, 2), dirClamp(o.rate, 0.5, 2)));
    const seen = new Set([dirNormalize(NARRATOR)]);
    const out = [narrator];
    let voiceIdx = 0;
    for (const raw of characters || []) {
      const character = String(raw || '').trim();
      if (!character) continue;
      const key = dirNormalize(character);
      if (seen.has(key)) continue;
      seen.add(key);
      const o = overrides.get(key) || {};
      const [autoPitch, autoRate] = nextVoiceCombo(used);
      let pitch = dirClamp(o.pitch != null ? o.pitch : autoPitch, 0.5, 2);
      let rate = dirClamp(o.rate != null ? o.rate : autoRate, 0.5, 2);
      const fullySpecified = o.pitch !== undefined && o.rate !== undefined;
      if (!fullySpecified)
        for (let step = 0; used.has(comboKey(pitch, rate)) && step < 100; step++) {
          rate = dirRound2(rate + 0.03);
          if (rate > 2) { rate = 0.5; pitch = dirRound2(pitch + 0.05); }
          if (pitch > 2) pitch = 0.5;
        }
      used.add(comboKey(pitch, rate));
      out.push({ character,
        voiceName: o.voiceName != null ? o.voiceName
          : (opts.voiceNames && opts.voiceNames.length
              ? opts.voiceNames[voiceIdx++ % opts.voiceNames.length] : undefined),
        pitch, rate,
        volume: o.volume === undefined ? undefined : dirClamp(o.volume, 0, 1) });
    }
    return out;
  }
  function estimateCueSec(text, kind, voice, opts) {
    opts = opts || {};
    const wpm = (kind === 'dialogue' || kind === 'lyric')
      ? (opts.wpmDialogue != null ? opts.wpmDialogue : 150)
      : (opts.wpmAction != null ? opts.wpmAction : 160);
    if (!(wpm > 0)) throw new RangeError('wpm must be > 0, got ' + wpm);
    const rate = dirClamp(voice.rate, 0.5, 2);
    let sec = dirWords(text).length * 60 / (wpm * rate);
    if (opts.microPauses) {
      sec += (String(text).match(/[.!?…]+/g) || []).length *
          (opts.sentencePauseSec != null ? opts.sentencePauseSec : 0.25) +
        (String(text).match(/[,;:—]/g) || []).length *
          (opts.clausePauseSec != null ? opts.clausePauseSec : 0.12);
    }
    return sec;
  }
  function speakingCharacters(state) {
    const out = []; const seen = new Set(); let omitted = false;
    let pending = '';
    const meta = (state && state.sceneMeta) || {};
    for (const b of (state && state.blocks) || []) {
      if (b.kind === 'sceneHeading') {
        omitted = !!(meta[b.id] && meta[b.id].omitted); pending = '';
      }
      else if (omitted) continue;
      else if (b.kind === 'character') pending = dirSplitCue(b.text).name;
      else if ((b.kind === 'dialogue' || b.sub === 'lyric') && pending) {
        if (dirStripMarkup(b.text).trim()) {
          const key = dirNormalize(pending);
          if (!seen.has(key)) { seen.add(key); out.push(pending); }
        }
      } else if (b.kind !== 'parenthetical') pending = '';
    }
    return out;
  }
  function buildTableRead(state, assignments, opts) {
    opts = opts || {};
    const pauseBeat = Math.max(0, opts.pauseBeatSec != null ? opts.pauseBeatSec : 0.3);
    const pauseScene = Math.max(0, opts.pauseSceneSec != null ? opts.pauseSceneSec : 1.0);
    const cast = speakingCharacters(state);
    const meta = (state && state.sceneMeta) || {};
    let needsUnknown = false;
    {
      let hasSpeaker = false, inOmitted = false;
      for (const b of (state && state.blocks) || []) {
        if (b.kind === 'sceneHeading') {
          hasSpeaker = false;
          inOmitted = !!(meta[b.id] && meta[b.id].omitted);
        } else if (inOmitted) continue;
        else if (b.kind === 'character') hasSpeaker = true;
        else if (b.kind === 'dialogue' && !hasSpeaker) needsUnknown = true;
      }
    }
    const resolved = assignVoices(needsUnknown ? [...cast, 'UNKNOWN'] : cast,
      { overrides: assignments, voiceNames: opts.voiceNames });
    const byName = new Map(resolved.map(a => [dirNormalize(a.character), a]));
    const narrator = resolved[0];
    const voiceFor = speaker => byName.get(dirNormalize(speaker)) || narrator;
    const queue = [];
    const push = (sceneNumber, sceneId, speaker, kind, raw, blockId) => {
      const text = dirStripMarkup(raw);
      if (!text) return;
      const voice = voiceFor(speaker);
      queue.push({ index: queue.length, sceneNumber, sceneId, speaker, kind, text,
        blockId, voice: Object.assign({}, voice),
        estSec: estimateCueSec(text, kind, voice, opts), pauseAfterSec: pauseBeat });
    };
    let sceneNumber = '', sceneId = '', sceneIdx = 0, speaker = '', omitted = false;
    for (const b of (state && state.blocks) || []) {
      if (b.kind === 'sceneHeading') {
        sceneIdx++; sceneNumber = String(sceneIdx); sceneId = b.id; speaker = '';
        omitted = !!(meta[b.id] && meta[b.id].omitted);
        if (!omitted && opts.readSluglines !== false)
          push(sceneNumber, sceneId, NARRATOR, 'slugline', b.text, b.id);
        continue;
      }
      if (omitted) continue;
      if (b.kind === 'character') speaker = dirSplitCue(b.text).name;
      else if (b.kind === 'dialogue')
        push(sceneNumber, sceneId, speaker || 'UNKNOWN', 'dialogue', b.text, b.id);
      else if (b.kind === 'parenthetical') {
        if (opts.includeParentheticals !== false)
          push(sceneNumber, sceneId, NARRATOR, 'direction',
            String(b.text || '').trim().replace(/^\(([\s\S]*)\)$/, '$1'), b.id);
      }
      else if (b.kind === 'action') push(sceneNumber, sceneId, NARRATOR, 'action', b.text, b.id);
      else if (b.kind === 'transition') {
        if (opts.readTransitions !== false)
          push(sceneNumber, sceneId, NARRATOR, 'transition', b.text, b.id);
      }
      else if (b.kind === 'shot') push(sceneNumber, sceneId, NARRATOR, 'shot', b.text, b.id);
      else if (b.kind === 'centered') push(sceneNumber, sceneId, NARRATOR, 'centered', b.text, b.id);
    }
    queue.forEach((cue, i) => {
      const next = queue[i + 1];
      cue.pauseAfterSec = !next ? 0
        : next.sceneNumber !== cue.sceneNumber ? pauseScene : pauseBeat;
    });
    const perCharacterSec = {}; let totalSec = 0;
    for (const cue of queue) {
      totalSec += cue.estSec + cue.pauseAfterSec;
      perCharacterSec[cue.speaker] = (perCharacterSec[cue.speaker] || 0) + cue.estSec;
    }
    return { queue, totalSec, perCharacterSec, assignments: resolved };
  }
  function formatTimestamp(sec) {
    const s = Math.max(0, Math.floor(sec));
    const pad = n => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s % 60)
      : pad(m) + ':' + pad(s % 60);
  }
  function renderReadingScript(queue, title) {
    const lines = [];
    const total = queue.reduce((a, c) => a + c.estSec + c.pauseAfterSec, 0);
    if (title && title.trim()) lines.push(title.trim().toUpperCase());
    lines.push('Table read — estimated ' + formatTimestamp(total) + ', ' +
      queue.length + ' cue' + (queue.length === 1 ? '' : 's'));
    if (!queue.length) lines.push('', '(no cues)');
    let elapsed = 0, currentScene = null;
    for (const cue of queue) {
      const newScene = cue.sceneNumber !== currentScene;
      if (newScene && cue.sceneNumber) {
        lines.push('');
        lines.push(cue.kind === 'slugline'
          ? '[' + formatTimestamp(elapsed) + '] [SCENE ' + cue.sceneNumber + '] ' + cue.text
          : '[' + formatTimestamp(elapsed) + '] [SCENE ' + cue.sceneNumber + ']');
        currentScene = cue.sceneNumber;
        if (cue.kind === 'slugline') {
          elapsed += cue.estSec + cue.pauseAfterSec; continue;
        }
      } else if (newScene) currentScene = cue.sceneNumber;
      lines.push(cue.kind === 'direction' ? '(' + cue.text + ')'
        : cue.kind === 'lyric' ? cue.speaker + ' (lyric): ' + cue.text
        : cue.speaker + ': ' + cue.text);
      elapsed += cue.estSec + cue.pauseAfterSec;
    }
    return lines.join('\n') + '\n';
  }

  /* ---- production package (core src/production-package.ts) ---- */
  const PACKAGE_LIMITS = { loglineMaxWords: 50, loglineMinWords: 5,
    synopsisMinWords: 30, synopsisMaxWords: 500, festivalMinStills: 3,
    runtimeMaxMin: 300 };
  const PACKAGE_PROFILES = ['festival', 'cnc', 'sales'];
  const pkgClean = s => String(s == null ? '' : s).trim();
  const pkgWords = s => dirWords(s || '').length;
  const pkgUnique = xs => [...new Set((xs || []).map(x => String(x).trim()).filter(Boolean))];
  const isValidEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(pkgClean(s));
  const escapeHtmlText = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  function pkgResolve(input) {
    const rawFormats = input.scriptFormats || [];
    const known = ['pdf', 'fountain', 'fdx'];
    const breakdownCount = Array.isArray(input.breakdown)
      ? input.breakdown.length : (input.breakdown && input.breakdown.length) || 0;
    const scheduledScenes = ((input.schedule && input.schedule.days) || [])
      .reduce((a, d) => a + ((d.strips && d.strips.length) || 0), 0);
    return { formats: known.filter(f => rawFormats.includes(f)),
      unknownFormats: rawFormats.filter(f => !known.includes(f)),
      hasBreakdown: input.hasBreakdown === true || breakdownCount > 0,
      hasSchedule: input.hasSchedule === true || scheduledScenes > 0,
      hasBudget: input.hasBudget === true ||
        ((input.budget && input.budget.accounts && input.budget.accounts.length) || 0) > 0 ||
        (input.budget && input.budget.grandTotal !== undefined),
      budgetTotal: input.budgetTotal != null ? input.budgetTotal
        : (input.budget && input.budget.grandTotal),
      currency: pkgClean(input.currency) ||
        pkgClean(input.budget && input.budget.currency) ||
        pkgClean(input.budget && input.budget.baseCurrency) || undefined,
      cast: pkgUnique(input.cast), locations: pkgUnique(input.locations),
      subtitles: pkgUnique(input.subtitles) };
  }
  const pkgTextItem = (label, get) => ({ label, judge: input => {
    const n = pkgWords(get(input));
    return n > 0 ? { present: true, detail: n + ' word' + (n === 1 ? '' : 's') }
      : { present: false, detail: 'missing' }; } });
  const pkgNameItem = (label, get) => ({ label, judge: input =>
    pkgClean(get(input)) ? { present: true, detail: pkgClean(get(input)) }
      : { present: false, detail: 'missing' } });
  const pkgFormatLabel = f => f === 'pdf' ? 'PDF' : f === 'fdx' ? 'FDX' : 'Fountain';
  const PACKAGE_CATALOG = {
    title: pkgNameItem('Title', i => i.title),
    author: pkgNameItem('Author', i => i.author),
    director: pkgNameItem('Director', i => i.director),
    logline: pkgTextItem('Logline', i => i.logline),
    synopsis: pkgTextItem('Synopsis', i => i.synopsis),
    treatment: pkgTextItem('Treatment', i => i.treatment),
    'director-statement': pkgTextItem('Director statement', i => i.directorStatement),
    'script-pdf': { label: 'Script (PDF)', judge: (i, r) =>
      r.formats.includes('pdf')
        ? { present: true, detail: r.formats.map(pkgFormatLabel).join(', ') }
        : { present: false, detail: r.formats.length
            ? 'only ' + r.formats.map(pkgFormatLabel).join(', ') : 'missing' } },
    script: { label: 'Script', judge: (i, r) => r.formats.length
      ? { present: true, detail: r.formats.map(pkgFormatLabel).join(', ') }
      : { present: false, detail: 'missing' } },
    'script-source': { label: 'Script source (Fountain/FDX)', judge: (i, r) => {
      const src = r.formats.filter(f => f !== 'pdf');
      return src.length ? { present: true, detail: src.map(pkgFormatLabel).join(', ') }
        : { present: false, detail: 'missing' }; } },
    breakdown: { label: 'Breakdown', judge: (i, r) => ({ present: r.hasBreakdown,
      detail: r.hasBreakdown ? 'included' : 'missing' }) },
    schedule: { label: 'Shooting schedule', judge: (i, r) => ({ present: r.hasSchedule,
      detail: r.hasSchedule ? 'included' : 'missing' }) },
    budget: { label: 'Budget topsheet', judge: (i, r) => {
      if (!r.hasBudget) return { present: false, detail: 'missing' };
      const total = r.budgetTotal !== undefined && r.budgetTotal > 0
        ? r.budgetTotal + (r.currency ? ' ' + r.currency : '') : 'total not stated';
      return { present: true, detail: total }; } },
    cast: { label: 'Cast list', judge: (i, r) => r.cast.length
      ? { present: true, detail: r.cast.join(', ') }
      : { present: false, detail: 'missing' } },
    locations: { label: 'Locations list', judge: (i, r) => r.locations.length
      ? { present: true, detail: r.locations.join(', ') }
      : { present: false, detail: 'missing' } },
    stills: { label: 'Stills', judge: input => {
      const n = input.stillsCount || 0;
      return n > 0 ? { present: true, detail: n + ' still' + (n === 1 ? '' : 's') }
        : { present: false, detail: 'missing' }; } },
    poster: { label: 'Poster / key art', judge: input =>
      ({ present: input.posterReady === true,
         detail: input.posterReady === true ? 'ready' : 'missing' }) },
    subtitles: { label: 'Subtitles', judge: (i, r) => r.subtitles.length
      ? { present: true, detail: r.subtitles.join(', ') }
      : { present: false, detail: 'missing' } },
    contact: { label: 'Contact email', judge: input =>
      isValidEmail(input.contactEmail)
        ? { present: true, detail: pkgClean(input.contactEmail) }
        : { present: false, detail: pkgClean(input.contactEmail)
            ? 'invalid email' : 'missing' } },
    runtime: { label: 'Runtime', judge: input =>
      input.runtimeMin !== undefined && input.runtimeMin > 0
        ? { present: true, detail: input.runtimeMin + ' min' }
        : { present: false, detail: 'missing' } },
    language: pkgNameItem('Language', i => i.language),
    country: pkgNameItem('Country', i => i.country),
  };
  const PACKAGE_PROFILE_ITEMS = {
    festival: [['title',1],['director',0],['logline',0],['synopsis',1],
      ['director-statement',1],['script-pdf',1],['script-source',0],['stills',1],
      ['poster',0],['subtitles',1],['runtime',0],['language',0],['country',0],
      ['contact',1]],
    cnc: [['title',1],['author',0],['director',0],['logline',0],['synopsis',1],
      ['treatment',1],['director-statement',1],['script',1],['breakdown',0],
      ['schedule',1],['budget',1],['cast',1],['locations',1],['runtime',0],
      ['language',0],['country',0],['contact',1]],
    sales: [['title',1],['director',0],['logline',1],['synopsis',1],
      ['director-statement',0],['script-pdf',0],['budget',1],['cast',1],
      ['locations',0],['stills',0],['poster',1],['subtitles',0],['runtime',0],
      ['language',0],['country',0],['contact',0]],
  };
  function pkgValidate(input, profile, r) {
    const w = []; const L = PACKAGE_LIMITS;
    if (!pkgClean(input.title)) w.push('Title is empty.');
    if (pkgClean(input.contactEmail) && !isValidEmail(input.contactEmail))
      w.push('Contact email "' + pkgClean(input.contactEmail) +
        '" does not look like a valid email address.');
    const loglineWords = pkgWords(input.logline);
    if (loglineWords > L.loglineMaxWords)
      w.push('Logline is ' + loglineWords + ' words; keep it under ' + L.loglineMaxWords + '.');
    else if (loglineWords > 0 && loglineWords < L.loglineMinWords)
      w.push('Logline is only ' + loglineWords + ' words; it may be too thin to sell the film.');
    const synopsisWords = pkgWords(input.synopsis);
    if (synopsisWords > L.synopsisMaxWords)
      w.push('Synopsis is ' + synopsisWords + ' words; most dossiers want at most ' +
        L.synopsisMaxWords + ' (about a page).');
    else if (synopsisWords > 0 && synopsisWords < L.synopsisMinWords)
      w.push('Synopsis is only ' + synopsisWords + ' words; under ' +
        L.synopsisMinWords + ' reads as a logline, not a synopsis.');
    if (input.runtimeMin !== undefined &&
        (!(input.runtimeMin > 0) || input.runtimeMin > L.runtimeMaxMin))
      w.push('Runtime of ' + input.runtimeMin + ' min is implausible; check the estimate.');
    if (r.hasBudget && !(r.budgetTotal !== undefined && r.budgetTotal > 0))
      w.push('Budget is included but no positive budget total is stated.');
    if (!r.hasBudget && r.budgetTotal !== undefined && r.budgetTotal > 0)
      w.push('A budget total is stated but no budget topsheet is included.');
    if (r.budgetTotal !== undefined && r.budgetTotal > 0 && !r.currency)
      w.push('Budget total has no currency.');
    if (profile === 'festival' && r.formats.length > 0 && !r.formats.includes('pdf'))
      w.push('Festival script must include a PDF; only ' +
        r.formats.map(pkgFormatLabel).join(', ') + ' supplied.');
    if (r.unknownFormats.length)
      w.push('Unknown script format(s): ' + r.unknownFormats.join(', ') + '.');
    const stills = input.stillsCount || 0;
    if (stills < 0) w.push('Stills count is negative (' + stills + ').');
    else if (profile === 'festival' && stills > 0 && stills < L.festivalMinStills)
      w.push('Only ' + stills + ' still' + (stills === 1 ? '' : 's') +
        '; festivals usually ask for at least ' + L.festivalMinStills + '.');
    const dupes = xs => {
      const cleaned = (xs || []).map(x => String(x).trim()).filter(Boolean);
      return cleaned.length !== new Set(cleaned).size;
    };
    if (dupes(input.cast)) w.push('Cast list contains duplicates.');
    if (dupes(input.locations)) w.push('Locations list contains duplicates.');
    if (dupes(input.subtitles)) w.push('Subtitle list contains duplicates.');
    return w;
  }
  function buildProductionPackage(input, profile) {
    const spec = hasOwn(PACKAGE_PROFILE_ITEMS, profile)
      ? PACKAGE_PROFILE_ITEMS[profile] : null;
    if (!spec) throw new RangeError('unknown package profile: ' + profile);
    const r = pkgResolve(input);
    const items = spec.map(([key, required]) => Object.assign(
      { key, label: PACKAGE_CATALOG[key].label, required: !!required },
      PACKAGE_CATALOG[key].judge(input, r)));
    const requiredItems = items.filter(i => i.required);
    const pct = xs => xs.length
      ? dirRound1(xs.filter(i => i.present).length / xs.length * 100) : 100;
    return { profile, items, completenessPct: pct(requiredItems),
      overallCompletenessPct: pct(items),
      missingRequired: requiredItems.filter(i => !i.present).map(i => i.key),
      warnings: pkgValidate(input, profile, r) };
  }
  const PACKAGE_PROFILE_LABEL = { festival: 'Festival submission',
    cnc: 'CNC dossier', sales: 'Sales package' };
  function pkgMetaLines(input) {
    const rows = [];
    const add = (label, value) => { if (pkgClean(value)) rows.push([label, pkgClean(value)]); };
    add('Author', input.author); add('Director', input.director);
    add('Logline', input.logline);
    if (input.runtimeMin !== undefined && input.runtimeMin > 0)
      rows.push(['Runtime', input.runtimeMin + ' min']);
    add('Language', input.language); add('Country', input.country);
    add('Contact', input.contactEmail);
    return rows;
  }
  const pkgMdCell = s => String(s).replace(/\s*\n\s*/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\|/g, '\\|');
  function renderPackageIndexMarkdown(pkg, input) {
    const lines = ['# ' + pkgMdCell(pkgClean(input.title) || 'Untitled') + ' — ' +
      PACKAGE_PROFILE_LABEL[pkg.profile] + ' package', '',
      'Completeness: **' + pkg.completenessPct + '%** of required items (' +
        pkg.overallCompletenessPct + '% overall)', ''];
    const meta = pkgMetaLines(input);
    for (const [label, value] of meta)
      lines.push('- **' + label + ':** ' + pkgMdCell(value));
    if (meta.length) lines.push('');
    lines.push('| | Item | Required | Detail |', '|---|---|---|---|');
    for (const item of pkg.items)
      lines.push('| ' + (item.present ? '✓' : '✗') + ' | ' + pkgMdCell(item.label) +
        ' | ' + (item.required ? 'yes' : 'no') + ' | ' + pkgMdCell(item.detail) + ' |');
    if (pkg.missingRequired.length) {
      const labels = pkg.missingRequired.map(key =>
        (pkg.items.find(i => i.key === key) || {}).label || key);
      lines.push('', '## Missing required', '', ...labels.map(l => '- ' + pkgMdCell(l)));
    }
    if (pkg.warnings.length)
      lines.push('', '## Warnings', '', ...pkg.warnings.map(w => '- ' + pkgMdCell(w)));
    return lines.join('\n') + '\n';
  }
  function renderPackageIndexHtml(pkg, input) {
    const title = pkgClean(input.title) || 'Untitled';
    const meta = pkgMetaLines(input).map(([l, v]) =>
      '      <dt>' + escapeHtmlText(l) + '</dt><dd>' + escapeHtmlText(v) + '</dd>').join('\n');
    const rows = pkg.items.map(item =>
      '      <tr class="' + (item.present ? 'present' : 'missing') + '"><td>' +
      (item.present ? '✓' : '✗') + '</td><td>' + escapeHtmlText(item.label) +
      '</td><td>' + (item.required ? 'yes' : 'no') + '</td><td>' +
      escapeHtmlText(item.detail) + '</td></tr>').join('\n');
    const missing = pkg.missingRequired.length
      ? '\n    <h2>Missing required</h2>\n    <ul>\n' + pkg.missingRequired.map(key =>
          '      <li>' + escapeHtmlText(
            (pkg.items.find(i => i.key === key) || {}).label || key) + '</li>').join('\n') +
        '\n    </ul>' : '';
    const warnings = pkg.warnings.length
      ? '\n    <h2>Warnings</h2>\n    <ul>\n' + pkg.warnings.map(w =>
          '      <li>' + escapeHtmlText(w) + '</li>').join('\n') + '\n    </ul>' : '';
    return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>' +
      escapeHtmlText(title) + ' — ' + PACKAGE_PROFILE_LABEL[pkg.profile] +
      ' package</title>\n<style>\n' +
      '  body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 44rem;\n' +
      '    padding: 0 1rem; line-height: 1.45; color: #1a1a1a; background: #fff; }\n' +
      '  table { border-collapse: collapse; width: 100%; }\n' +
      '  th, td { border: 1px solid #ccc; padding: .35rem .6rem; text-align: left; }\n' +
      '  tr.missing td { color: #8a1c1c; }\n' +
      '  dt { font-weight: 600; float: left; clear: left; width: 7rem; }\n' +
      '  dd { margin: 0 0 .25rem 7.5rem; }\n' +
      '  @media (prefers-color-scheme: dark) {\n' +
      '    body { color: #eee; background: #161616; }\n' +
      '    th, td { border-color: #444; }\n' +
      '    tr.missing td { color: #ff9c9c; }\n  }\n</style>\n</head>\n<body>\n' +
      '  <h1>' + escapeHtmlText(title) + ' — ' + PACKAGE_PROFILE_LABEL[pkg.profile] +
      ' package</h1>\n' +
      '  <p>Completeness: <strong>' + pkg.completenessPct + '%</strong> of required items\n' +
      '    (' + pkg.overallCompletenessPct + '% overall)</p>\n' +
      (meta ? '  <dl>\n' + meta + '\n  </dl>\n' : '') +
      '  <table>\n    <thead><tr><th></th><th>Item</th><th>Required</th><th>Detail</th></tr></thead>\n' +
      '    <tbody>\n' + rows + '\n    </tbody>\n  </table>' + missing + warnings +
      '\n</body>\n</html>\n';
  }

  /* ================= v1.7.0 storyboard whiteboard =================
     Frame cards (C1, C2, ...) on boards, directed labelled arrows.
     Mirrors core src/storyboard-board.ts — keep semantics identical. */
  /* Card sizes (Fredy: smaller cards). S is the compact default. */
  const BOARD_CARD_SIZES = { S: { w: 180, h: 156, img: 54 },
    M: { w: 208, h: 182, img: 82 }, L: { w: 240, h: 210, img: 96 } };
  const BOARD_CARD_W = BOARD_CARD_SIZES.S.w, BOARD_CARD_H = BOARD_CARD_SIZES.S.h;
  const boardCardDims = size => hasOwn(BOARD_CARD_SIZES, size)
    ? BOARD_CARD_SIZES[size] : BOARD_CARD_SIZES.S;
  const BOARD_IMAGE_MAX_CHARS = 2800000;
  /* Muted gray first = elegant default arrow; accent stays available. */
  const ARROW_COLORS = ['#9c9ca6','#f07818','#60a5fa','#22c55e','#eab308','#a855f7','#f87171'];
  const isBoardImage = v => typeof v === 'string' &&
    v.length <= BOARD_IMAGE_MAX_CHARS &&
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  const safeArrowColor = v => {
    const c = txt(v).trim().toLowerCase();
    return ARROW_COLORS.includes(c) ? c : ARROW_COLORS[0];
  };
  function boardNextCode(cards) {
    const used = new Set((cards || []).map(c => txt(c && c.code).trim().toUpperCase()));
    let n = 1; while (used.has('C' + n)) n++;
    return 'C' + n;
  }
  function boardDuplicateCodes(cards) {
    const seen = new Map();
    for (const c of cards || []) {
      const k = txt(c && c.code).trim().toUpperCase();
      if (k) seen.set(k, (seen.get(k) || 0) + 1);
    }
    return [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  }
  function normalizeBoards(raw, refs) {
    const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const sceneRef = refs && typeof refs.sceneRef === 'function'
      ? refs.sceneRef : (v => safeIdRaw(v) || '');
    const shotRef = refs && typeof refs.shotRef === 'function'
      ? refs.shotRef : (v => safeIdRaw(v) || '');
    const boards = [];
    const boardAlloc = makeIdAllocator();
    const boardIdMap = new Map();
    if (Array.isArray(s.boards)) for (const b of s.boards.slice(0, 100)) {
      if (!b || typeof b !== 'object') continue;
      const boardId = boardAlloc.claim(b.id);
      if ((typeof b.id === 'string' || typeof b.id === 'number') &&
          !boardIdMap.has(String(b.id))) boardIdMap.set(String(b.id), boardId);
      const rawCards = (Array.isArray(b.cards) ? b.cards.slice(0, 2000) : [])
        .filter(c => c && typeof c === 'object');
      const cardAlloc = makeIdAllocator();
      const cardIdMap = new Map();
      const cards = rawCards.map(c => {
        const id = cardAlloc.claim(c.id);
        if ((typeof c.id === 'string' || typeof c.id === 'number') &&
            !cardIdMap.has(String(c.id))) cardIdMap.set(String(c.id), id);
        const shotId = txt(c.shotId) ? shotRef(c.shotId) : '';
        const sceneId = txt(c.sceneId) ? sceneRef(c.sceneId) : '';
        return {
          id, code: txt(c.code).slice(0, 24),
          x: clampNum(c.x, -1e6, 1e6, 0), y: clampNum(c.y, -1e6, 1e6, 0),
          ...(shotId ? { shotId } : {}),
          ...(sceneId ? { sceneId } : {}),
          description: txt(c.description), size: txt(c.size, 'CU') || 'CU',
          movement: txt(c.movement, 'Static') || 'Static', lens: txt(c.lens),
          ...(c.autoScene ? { autoScene: true } : {}),
          ...(c.orphan ? { orphan: true } : {}),
          ...(txt(c.autoTitle) ? { autoTitle: txt(c.autoTitle) } : {}),
          ...(isBoardImage(c.image) ? { image: c.image } : {}),
        }; });
      // Blank codes get the smallest unused C-number (single pass).
      const usedCodes = new Set(cards.map(c => c.code.trim().toUpperCase())
        .filter(Boolean));
      let nextCode = 1;
      for (const c of cards) if (!c.code.trim()) {
        while (usedCodes.has('C' + nextCode)) nextCode++;
        c.code = 'C' + nextCode; usedCodes.add(c.code);
      }
      const ids = new Set(cards.map(c => c.id));
      const cardRef = v => {
        if (v != null && cardIdMap.has(String(v))) return cardIdMap.get(String(v));
        const clean = safeIdRaw(v) || '';
        return ids.has(clean) ? clean : '';
      };
      const arrowAlloc = makeIdAllocator();
      const arrows = [];
      const seenArrows = new Set(), seenTransitions = new Set();
      for (const a of (Array.isArray(b.arrows) ? b.arrows.slice(0, 5000) : [])) {
        if (!a || typeof a !== 'object') continue;
        const from = cardRef(a.from), to = cardRef(a.to);
        if (!from || !to || from === to) continue;
        const label = txt(a.label).trim().slice(0, 80);
        const tid = txt(a.transitionId);
        // Duplicate arrows (same ends+label, or same transition) are
        // one arrow — imports/syncs used to stack identical copies.
        const key = from + '\0' + to + '\0' + label;
        if (seenArrows.has(key) || (tid && seenTransitions.has(tid)))
          continue;
        seenArrows.add(key); if (tid) seenTransitions.add(tid);
        arrows.push({ id: arrowAlloc.claim(a.id), from, to, label,
          ...(a.auto ? { auto: true } : {}),
          ...(tid ? { transitionId: tid } : {}),
          ...(a.transitionStyle === 'dashed' || a.transitionStyle === 'solid'
            ? { transitionStyle: a.transitionStyle } : {}),
          style: a.style === 'dashed' ? 'dashed' : 'solid',
          color: safeArrowColor(a.color) });
        if (arrows.length >= 5000) break;
      }
      const dismissedTransitions = [...new Set(
        (Array.isArray(b.dismissedTransitions) ? b.dismissedTransitions : [])
          .map(v => txt(v)).filter(Boolean))].slice(0, 5000);
      // Deleted auto scene cards stay deleted across save/load/library
      // switch: dropping this list in normalize resurrected every
      // dismissed scene card on the next sync after a reload.
      const dismissedSceneCards = [...new Set(
        (Array.isArray(b.dismissedSceneCards) ? b.dismissedSceneCards : [])
          .map(v => txt(v)).filter(Boolean))].slice(0, 5000);
      boards.push({ id: boardId, name: txt(b.name, 'Storyboard') || 'Storyboard',
        cardSize: ['S','M','L'].includes(b.cardSize) ? b.cardSize : 'S',
        ...(dismissedTransitions.length ? { dismissedTransitions } : {}),
        ...(dismissedSceneCards.length ? { dismissedSceneCards } : {}),
        cards, arrows });
    }
    if (!boards.length)
      boards.push({ id: uid(), name: 'Storyboard', cardSize: 'S', cards: [], arrows: [] });
    const activeFinal = boardIdMap.get(String(s.activeId)) ||
      (boards.some(b => b.id === txt(s.activeId)) ? txt(s.activeId) : boards[0].id);
    return { activeId: activeFinal, boards };
  }
  const boardActive = boardsState => {
    const st = boardsState && Array.isArray(boardsState.boards) ? boardsState
      : normalizeBoards(boardsState);
    return st.boards.find(b => b.id === st.activeId) || st.boards[0];
  };
  function boardAddCard(board, partial) {
    const p = partial || {};
    const card = { id: uid(),
      code: txt(p.code).trim() || boardNextCode(board.cards),
      x: clampNum(p.x, -1e6, 1e6, 40), y: clampNum(p.y, -1e6, 1e6, 40),
      ...(p.shotId ? { shotId: txt(p.shotId) } : {}),
      ...(p.sceneId ? { sceneId: txt(p.sceneId) } : {}),
      description: txt(p.description), size: txt(p.size, 'CU') || 'CU',
      movement: txt(p.movement, 'Static') || 'Static', lens: txt(p.lens),
      ...(p.autoScene ? { autoScene: true } : {}),
      ...(p.orphan ? { orphan: true } : {}),
      ...(txt(p.autoTitle) ? { autoTitle: txt(p.autoTitle) } : {}),
      ...(isBoardImage(p.image) ? { image: p.image } : {}) };
    board.cards.push(card);
    return card;
  }
  function boardDuplicateCard(board, cardId) {
    const src = board.cards.find(c => c.id === cardId);
    if (!src) return null;
    // A duplicate is a manual card: it must not inherit the auto-scene
    // link/title, or syncSceneCards would dedupe/overwrite it.
    return boardAddCard(board, Object.assign({}, src,
      { code: '', shotId: '', sceneId: '', autoScene: false, autoTitle: '',
        orphan: false, x: src.x + 32, y: src.y + 32 }));
  }
  function boardRemoveCards(board, cardIds) {
    const drop = new Set(cardIds || []);
    const before = board.cards.length;
    board.cards = board.cards.filter(c => !drop.has(c.id));
    board.arrows = board.arrows.filter(a => !drop.has(a.from) && !drop.has(a.to));
    return before - board.cards.length;
  }
  function boardAddArrow(board, from, to, partial) {
    const p = partial || {};
    if (from === to) return null;
    const ids = new Set(board.cards.map(c => c.id));
    if (!ids.has(from) || !ids.has(to)) return null;
    const label = txt(p.label).trim().slice(0, 80);
    const tid = txt(p.transitionId);
    if (board.arrows.some(a => (tid && a.transitionId === tid) ||
        (a.from === from && a.to === to &&
         txt(a.label).trim().slice(0, 80) === label))) return null;
    const arrow = { id: uid(), from, to, label,
      ...(p.auto ? { auto: true } : {}),
      ...(tid ? { transitionId: tid } : {}),
      ...(p.transitionStyle === 'dashed' || p.transitionStyle === 'solid'
        ? { transitionStyle: p.transitionStyle } : {}),
      style: p.style === 'dashed' ? 'dashed' : 'solid',
      color: safeArrowColor(p.color) };
    board.arrows.push(arrow);
    return arrow;
  }
  function boardLayoutGrid(board, cols) {
    const c = Math.max(1, Math.trunc(cols) || 4);
    const d = boardCardDims(board && board.cardSize);
    board.cards.forEach((card, i) => {
      card.x = 40 + (i % c) * (d.w + 44);
      card.y = 40 + Math.floor(i / c) * (d.h + 44);
    });
  }
  /* Fredy: square-ish cards in exactly two rows. Snake order so the
   * row-break arrow drops straight down instead of crossing cards. */
  function boardLayoutGridRows(board, rows) {
    const r = Math.max(1, Math.trunc(rows) || 2);
    const cols = Math.max(1, Math.ceil(board.cards.length / r));
    const d = boardCardDims(board && board.cardSize);
    board.cards.forEach((card, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      card.x = 40 + (row % 2 ? cols - 1 - col : col) * (d.w + 44);
      card.y = 40 + row * (d.h + 44);
    });
    return cols;
  }
  function boardLayoutChain(board, orderedIds, perRow) {
    const byId = new Map(board.cards.map(c => [c.id, c]));
    const ordered = (orderedIds || []).map(id => byId.get(id)).filter(Boolean);
    const rest = board.cards.filter(c => !ordered.includes(c));
    const cols = Math.max(1, Math.trunc(perRow) || 4);
    const d = boardCardDims(board && board.cardSize);
    [...ordered, ...rest].forEach((card, i) => {
      const row = Math.floor(i / cols), col = i % cols;
      card.x = 40 + (row % 2 ? cols - 1 - col : col) * (d.w + 64);
      card.y = 40 + row * (d.h + 56);
    });
    let added = 0;
    for (let i = 0; i + 1 < ordered.length; i++)
      if (boardAddArrow(board, ordered[i].id, ordered[i + 1].id)) added++;
    return added;
  }
  function boardSyncShotToCard(shot, card) {
    card.sceneId = shot.sceneId;
    // Preserve a trailing reference-placeholder marker (example board)
    card.description = /\[reference placeholder\]\s*$/.test(card.description || '') &&
      !/\[reference placeholder\]\s*$/.test(shot.desc || '')
      ? shot.desc + ' [reference placeholder]' : shot.desc;
    card.size = shot.size; card.movement = shot.movement; card.lens = shot.lens;
    if (isBoardImage(shot.image)) card.image = shot.image;
    else if (!shot.image) delete card.image;
  }
  function boardSyncCardToShot(card, shot) {
    if (card.sceneId) shot.sceneId = card.sceneId;
    shot.desc = card.description; shot.size = card.size;
    shot.movement = card.movement; shot.lens = card.lens;
    if (isBoardImage(card.image)) shot.image = card.image;
    else delete shot.image;
  }
  function boardCardFromShot(board, shot, x, y) {
    const existing = board.cards.find(c => c.shotId === shot.id);
    if (existing) { boardSyncShotToCard(shot, existing); return existing; }
    return boardAddCard(board, { shotId: shot.id, sceneId: shot.sceneId,
      description: shot.desc, size: shot.size, movement: shot.movement,
      lens: shot.lens, image: shot.image, x, y });
  }
  function boardShotFromCard(card, sceneId) {
    return { id: uid(), sceneId: card.sceneId || sceneId, desc: card.description,
      size: card.size, movement: card.movement, lens: card.lens, notes: '',
      ...(isBoardImage(card.image) ? { image: card.image } : {}) };
  }
  /* C-codes per shot across all boards (first board wins). */
  function boardCodesByShot(boardsState) {
    const out = Object.create(null);
    const boards = (boardsState && boardsState.boards) || [];
    for (const b of boards) for (const c of b.cards || [])
      if (c.shotId && !(c.shotId in out)) out[c.shotId] = c.code;
    return out;
  }
  /* v2.1.0 auto scene cards (Fredy: every scene written appears on
     the board). One auto card per scene on the ACTIVE board, linked
     by sceneId, title = slugline kept live (unless the user edited
     the description away from the auto title). A scene already
     represented by a manual/linked card gets no auto duplicate
     (example project stays C1..C8). Scene deleted -> card stays,
     labelled orphan (reference image never lost); undo/re-adding the
     scene un-orphans it. Auto-chain: a newly created auto card gets
     one removable arrow from the previous scene's auto card; deleted
     arrows are never re-forced. Toggle: settings.autoSceneCards. */
  const AUTO_SCENE_CARD_MAX = 500;
  function syncSceneCards(state) {
    const out = { added: 0, updated: 0, orphaned: 0, capped: 0, changed: false,
      transitionsAdded: 0, transitionsUpdated: 0 };
    if (!state || typeof state !== 'object') return out;
    const autoCardsOff = !!(state.settings &&
      state.settings.autoSceneCards === false);
    if (!state.boards || !Array.isArray(state.boards.boards) ||
        !state.boards.boards.length)
      state.boards = normalizeBoards(state.boards);
    const board = boardActive(state.boards);
    const sceneList = scenesOf(Array.isArray(state.blocks) ? state.blocks : []);
    const sceneIds = new Set(sceneList.map(s => s.id));
    // dedupe auto cards per scene (reload/import safety): keep first;
    // dismissed auto cards are dropped here too, not only in renderer.
    const dismissedSceneSet = new Set(board.dismissedSceneCards || []);
    const seenAuto = new Set(), dropIds = new Set();
    for (const c of board.cards) {
      if (!c.autoScene || !c.sceneId) continue;
      if (dismissedSceneSet.has(c.sceneId)) { dropIds.add(c.id); continue; }
      if (seenAuto.has(c.sceneId)) dropIds.add(c.id);
      else seenAuto.add(c.sceneId);
    }
    if (dropIds.size) {
      board.cards = board.cards.filter(c => !dropIds.has(c.id));
      board.arrows = board.arrows.filter(a =>
        !dropIds.has(a.from) && !dropIds.has(a.to));
      out.changed = true;
    }
    const autoByScene = new Map();
    const coveredScenes = new Set();
    let autoCount = 0;
    for (const c of board.cards) {
      if (c.autoScene) autoCount++;
      if (!c.sceneId) continue;
      coveredScenes.add(c.sceneId);
      if (c.autoScene) autoByScene.set(c.sceneId, c);
    }
    const d = boardCardDims(board.cardSize);
    /* O(n) placement: mark grid slots overlapped by existing cards once,
       then hand out free slots with a monotone pointer (the old freePos
       rescanned every card for every slot of every new card). Codes get
       the same treatment instead of boardNextCode's full rescan. */
    const slotX = i => 40 + (i % 4) * (d.w + 64);
    const slotY = i => 40 + Math.floor(i / 4) * (d.h + 56);
    const occupied = new Set();
    for (const c of board.cards) {
      const col0 = Math.round((c.x - 40) / (d.w + 64));
      const row0 = Math.round((c.y - 40) / (d.h + 56));
      for (let col = col0 - 1; col <= col0 + 1; col++)
        for (let row = row0 - 1; row <= row0 + 1; row++) {
          if (col < 0 || row < 0) continue;
          const i = row * 4 + col;
          if (Math.abs(c.x - slotX(i)) < d.w && Math.abs(c.y - slotY(i)) < d.h)
            occupied.add(i);
        }
    }
    let nextSlot = 0;
    const freePos = () => {
      while (nextSlot < 500 && occupied.has(nextSlot)) nextSlot++;
      if (nextSlot < 500) {
        const i = nextSlot++; occupied.add(i);
        return { x: slotX(i), y: slotY(i) };
      }
      return { x: 40 + board.cards.length * 24,
        y: 40 + board.cards.length * 24 };
    };
    const usedCodes = new Set(board.cards.map(c =>
      txt(c.code).trim().toUpperCase()).filter(Boolean));
    let nextCode = 1;
    const claimCode = () => {
      while (usedCodes.has('C' + nextCode)) nextCode++;
      const code = 'C' + nextCode; usedCodes.add(code); return code;
    };
    let prevAuto = null;
    const dismissedScenes = new Set(board.dismissedSceneCards || []);
    for (const scene of autoCardsOff ? [] : sceneList) {
      const heading = txt(scene.heading).trim();
      let card = autoByScene.get(scene.id) || null;
      // A dismissed auto scene card is never recreated by sync itself
      // (the renderer prune was the only guard; any other caller, and
      // every reload before that prune, resurrected it).
      if (!card && dismissedScenes.has(scene.id)) { prevAuto = null; continue; }
      if (!card && !coveredScenes.has(scene.id)) {
        if (autoCount >= AUTO_SCENE_CARD_MAX) {
          out.capped++; prevAuto = null; continue;
        }
        const pos = freePos();
        card = boardAddCard(board, { x: pos.x, y: pos.y, code: claimCode(),
          sceneId: scene.id, description: heading, autoScene: true,
          autoTitle: heading });
        autoByScene.set(scene.id, card);
        coveredScenes.add(scene.id);
        autoCount++;
        out.added++; out.changed = true;
        if (prevAuto && prevAuto.id !== card.id)
          boardAddArrow(board, prevAuto.id, card.id, { auto: true });
      }
      if (card) {
        if (card.orphan) { delete card.orphan; out.changed = true; }
        if (heading && card.autoTitle !== heading) {
          if (!card.description || card.description === card.autoTitle)
            card.description = heading;
          card.autoTitle = heading;
          out.updated++; out.changed = true;
        }
        prevAuto = card;
      } else prevAuto = null;
    }
    for (const c of autoCardsOff ? [] : board.cards) {
      if (!c.autoScene || !c.sceneId) continue;
      if (!sceneIds.has(c.sceneId) && !c.orphan) {
        c.orphan = true; out.orphaned++; out.changed = true;
      }
    }
    /* Script transitions on the board (Fredy): CUT TO: / SMASH CUT TO: /
       DISSOLVE TO: etc. between scenes become a labelled elegant arrow
       between the scenes' representative cards, synced from the script
       block (transitionId). Editing the arrow label writes back to the
       block (renderer); deleting the arrow records it in
       board.dismissedTransitions so sync never re-forces it; deleting
       the transition from the script removes the arrow. An existing
       unlabelled auto-chain arrow between the same cards is adopted
       instead of drawing a parallel duplicate. */
    {
      const blocks = Array.isArray(state.blocks) ? state.blocks : [];
      /* A transition happens after the scene's LAST card and lands on
         the next scene's FIRST card; first->first skipped intervening
         cards and parked the label on them (headed QA). */
      const firstByScene = new Map(), lastByScene = new Map();
      for (const c of board.cards) {
        if (!c.sceneId) continue;
        const first = firstByScene.get(c.sceneId);
        if (!first || (c.autoScene && !first.autoScene))
          firstByScene.set(c.sceneId, c);
        const last = lastByScene.get(c.sceneId);
        if (!last || !c.autoScene || last.autoScene)
          lastByScene.set(c.sceneId, c);
      }
      const dismissed = new Set(board.dismissedTransitions || []);
      const wanted = new Map();
      let curScene = '';
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (!b || typeof b !== 'object') continue;
        if (b.kind === 'sceneHeading') { curScene = txt(b.id); continue; }
        if (b.kind !== 'transition') continue;
        let nextScene = '';
        for (let j = i + 1; j < blocks.length; j++) {
          if (blocks[j] && blocks[j].kind === 'sceneHeading') {
            nextScene = txt(blocks[j].id); break;
          }
        }
        let label = txt(b.text).replace(/\s+/g, ' ').trim().toUpperCase();
        if (!label) continue;
        if (!/[:.]$/.test(label)) label += ':';
        label = label.slice(0, 80); // arrow label cap: sync must converge
        const fromCard = lastByScene.get(curScene);
        const toCard = firstByScene.get(nextScene);
        if (!fromCard || !toCard || fromCard.id === toCard.id) continue;
        if (dismissed.has(txt(b.id))) continue;
        // Two identical transitions between the same cards are one
        // arrow, not a stacked duplicate pair.
        if ([...wanted.values()].some(w => w.from === fromCard.id &&
            w.to === toCard.id && w.label === label)) continue;
        wanted.set(txt(b.id), { from: fromCard.id, to: toCard.id, label });
      }
      const beforeArrows = board.arrows.length;
      board.arrows = board.arrows.filter(a =>
        !a.transitionId || wanted.has(a.transitionId));
      if (board.arrows.length !== beforeArrows) out.changed = true;
      for (const [tid, w] of wanted) {
        const style = /DISSOLVE|FADE|IRIS|WIPE/.test(w.label)
          ? 'dashed' : 'solid';
        let arrow = board.arrows.find(a => a.transitionId === tid);
        if (!arrow) {
          // Adopt only our own auto-chain arrow; a manual arrow the
          // user drew/labelled is theirs — sync must not claim it
          // (and later delete it when the transition goes away).
          arrow = board.arrows.find(a => !a.transitionId && a.auto &&
            a.from === w.from && a.to === w.to &&
            (!txt(a.label).trim() || a.label === w.label));
          if (arrow) arrow.transitionId = tid;
        }
        /* Style: computed from the transition kind, but a manual
           style change sticks until the kind category changes
           (transitionStyle remembers the last computed value). */
        const manualStyle = arrow && arrow.transitionStyle &&
          arrow.style !== arrow.transitionStyle &&
          style === arrow.transitionStyle;
        const wantStyle = manualStyle ? arrow.style : style;
        if (!arrow) {
          arrow = { id: uid(), from: w.from, to: w.to, label: w.label,
            auto: true, transitionId: tid, style, transitionStyle: style,
            color: ARROW_COLORS[0] };
          board.arrows.push(arrow);
          out.transitionsAdded++; out.changed = true;
        } else if (arrow.from !== w.from || arrow.to !== w.to ||
            arrow.label !== w.label || arrow.style !== wantStyle ||
            arrow.transitionStyle !== style) {
          arrow.from = w.from; arrow.to = w.to;
          arrow.label = w.label; arrow.style = wantStyle;
          arrow.transitionStyle = style;
          /* v2.4.5: elegant arrows — transition arrows created orange
             in v2.4.4 return to muted gray; accent is hover/selection. */
          if (!arrow.color || arrow.color === ARROW_COLORS[1])
            arrow.color = ARROW_COLORS[0];
          out.transitionsUpdated++; out.changed = true;
        }
      }
    }
    return out;
  }
  /* v2.1.0 Write-tab storyboard strip: frames for the bottom of the
     editor, like the hybrid mockup. Source of truth is the active
     board's cards; shots without a card still appear (code = shot
     label) so the strip never hides planned coverage. Scope 'scene'
     filters to the current scene; scope 'all' keeps every frame with
     current-scene frames first (stable within each group). Duration
     comes from the linked shot's estimated shoot minutes. */
  function writeStripFrames(state, sceneId, scope) {
    const st = (state && typeof state === 'object') ? state : {};
    const shots = Array.isArray(st.shots) ? st.shots : [];
    const shotById = new Map(shots.map(sh => [sh && sh.id, sh]));
    const board = boardActive(st.boards);
    const frames = [];
    const coveredShots = new Set();
    for (const c of (board && board.cards) || []) {
      if (!c || typeof c !== 'object') continue;
      const sh = c.shotId ? shotById.get(c.shotId) : null;
      if (sh) coveredShots.add(sh.id);
      frames.push({
        id: txt(c.id), cardId: txt(c.id),
        shotId: sh ? txt(sh.id) : txt(c.shotId),
        sceneId: txt(c.sceneId) || (sh ? txt(sh.sceneId) : ''),
        code: txt(c.code) || 'C?',
        description: txt(c.description) || (sh ? txt(sh.desc) : ''),
        size: txt(c.size) || (sh ? txt(sh.size) : ''),
        movement: txt(c.movement) || (sh ? txt(sh.movement) : ''),
        lens: txt(c.lens) || (sh ? txt(sh.lens) : ''),
        image: isBoardImage(c.image) ? c.image
          : (sh && isBoardImage(sh.image) ? sh.image : ''),
        durationMin: sh ? clampNum(sh.estShootMin, 0, 1440, 0) : 0,
        autoScene: !!c.autoScene, orphan: !!c.orphan,
        inCurrentScene: !!sceneId &&
          (txt(c.sceneId) || (sh ? txt(sh.sceneId) : '')) === sceneId,
      });
    }
    const sceneList = scenesOf(Array.isArray(st.blocks) ? st.blocks : []);
    const sceneNo = new Map(sceneList.map((s, i) => [s.id, i + 1]));
    const perSceneCount = Object.create(null);
    for (const sh of shots) {
      if (!sh || typeof sh !== 'object') continue;
      const idx = perSceneCount[sh.sceneId] || 0;
      perSceneCount[sh.sceneId] = idx + 1;
      if (coveredShots.has(sh.id)) continue;
      frames.push({
        id: 'shot:' + txt(sh.id), cardId: '', shotId: txt(sh.id),
        sceneId: txt(sh.sceneId),
        code: shotLabel(sceneNo.get(sh.sceneId) || '?', idx),
        description: txt(sh.desc), size: txt(sh.size),
        movement: txt(sh.movement), lens: txt(sh.lens),
        image: isBoardImage(sh.image) ? sh.image : '',
        durationMin: clampNum(sh.estShootMin, 0, 1440, 0),
        autoScene: false, orphan: false,
        inCurrentScene: !!sceneId && txt(sh.sceneId) === sceneId,
      });
    }
    if (scope === 'scene')
      return frames.filter(f => f.inCurrentScene);
    // Board cards first (storyboard order), then uncarded shots;
    // current-scene frames lead each group.
    const lead = list => list.filter(f => f.inCurrentScene)
      .concat(list.filter(f => !f.inCurrentScene));
    return lead(frames.filter(f => f.cardId))
      .concat(lead(frames.filter(f => !f.cardId)));
  }
  function boardBounds(board, pad) {
    const p = pad == null ? 40 : pad;
    if (!board.cards.length) return { x: 0, y: 0, w: 800, h: 600 };
    const d = boardCardDims(board.cardSize);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of board.cards) { // loop, not spread (stack overflow at 200k)
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x + d.w > maxX) maxX = c.x + d.w;
      if (c.y + d.h > maxY) maxY = c.y + d.h;
    }
    return { x: minX - p, y: minY - p, w: maxX - minX + p * 2,
      h: maxY - minY + p * 2 };
  }
  const boardR = n => Math.round(n * 10) / 10;
  /* Connector handle centre: exactly ON the card's right border
     (half in / half out in CSS), vertically centred. Arrow paths start
     at this point, so endpoint == handle centre by construction. */
  function boardHandleCenter(card, dims) {
    const d = dims || BOARD_CARD_SIZES.S;
    return { x: card.x + d.w, y: card.y + d.h / 2 };
  }
  function boardArrowGeom(from, to, dims) {
    const d = dims || BOARD_CARD_SIZES.S;
    const dx = (to.x + d.w / 2) - (from.x + d.w / 2);
    const dy = (to.y + d.h / 2) - (from.y + d.h / 2);
    /* Row-break (snake) arrows drop bottom -> top, not diagonally. */
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dx) < d.w / 2) {
      const down = dy >= 0;
      return { forward: dx >= 0, vertical: true, down,
        x1: from.x + d.w / 2, x2: to.x + d.w / 2,
        y1: down ? from.y + d.h : from.y,
        y2: down ? to.y : to.y + d.h };
    }
    const forward = dx >= 0;
    const handle = boardHandleCenter(from, d);
    return { forward,
      x1: forward ? handle.x : from.x,
      x2: forward ? to.x : to.x + d.w,
      y1: handle.y, y2: to.y + d.h / 2 };
  }
  function boardArrowPath(from, to, dims) {
    const g = boardArrowGeom(from, to, dims);
    if (g.vertical) {
      const bend = Math.max(32, Math.abs(g.y2 - g.y1) / 2);
      const dir = g.down ? 1 : -1;
      return 'M ' + boardR(g.x1) + ' ' + boardR(g.y1) + ' C ' +
        boardR(g.x1) + ' ' + boardR(g.y1 + bend * dir) + ', ' +
        boardR(g.x2) + ' ' + boardR(g.y2 - bend * dir) + ', ' +
        boardR(g.x2) + ' ' + boardR(g.y2);
    }
    const bend = Math.max(48, Math.abs(g.x2 - g.x1) / 2);
    const dir = g.forward ? 1 : -1;
    return 'M ' + boardR(g.x1) + ' ' + boardR(g.y1) + ' C ' +
      boardR(g.x1 + bend * dir) + ' ' + boardR(g.y1) + ', ' +
      boardR(g.x2 - bend * dir) + ' ' + boardR(g.y2) + ', ' +
      boardR(g.x2) + ' ' + boardR(g.y2);
  }
  function boardArrowMid(from, to, dims) {
    const g = boardArrowGeom(from, to, dims);
    return { x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2 };
  }
  /* Point on the arrow's cubic at t (same control points as the path). */
  function boardArrowPoint(from, to, dims, t) {
    const g = boardArrowGeom(from, to, dims);
    let cx1, cy1, cx2, cy2;
    if (g.vertical) {
      const bend = Math.max(32, Math.abs(g.y2 - g.y1) / 2);
      const dir = g.down ? 1 : -1;
      cx1 = g.x1; cy1 = g.y1 + bend * dir;
      cx2 = g.x2; cy2 = g.y2 - bend * dir;
    } else {
      const bend = Math.max(48, Math.abs(g.x2 - g.x1) / 2);
      const dir = g.forward ? 1 : -1;
      cx1 = g.x1 + bend * dir; cy1 = g.y1;
      cx2 = g.x2 - bend * dir; cy2 = g.y2;
    }
    const u = 1 - t;
    return {
      x: u * u * u * g.x1 + 3 * u * u * t * cx1 +
        3 * u * t * t * cx2 + t * t * t * g.x2,
      y: u * u * u * g.y1 + 3 * u * u * t * cy1 +
        3 * u * t * t * cy2 + t * t * t * g.y2,
    };
  }
  /* Label pill centre that never sits on card text (headed QA: the old
     fixed mid-17 put "SMASH CUT TO:" over "Add reference image" whenever
     the pill was wider than the card gap or the arrow skipped a card).
     Candidates walk the curve at perpendicular offsets, preferring:
       1. fully clear of every card (the classic above-the-line pill),
       2. centred ON the line over a card's quiet band (empty image area
          below its placeholder text, above the description) when the
          pill is wider than the gap,
       3. clear of cards at a larger offset,
       4. least card-text overlap.
     `obstacles` are already-placed pill rects ({x,y,w,h} top-left), so
     parallel arrows stack their labels instead of overprinting. */
  function boardArrowLabelPos(from, to, dims, label, cards, obstacles) {
    const d = dims || BOARD_CARD_SIZES.S;
    const lw = Math.max(28, txt(label).length * 7.2 + 18), lh = 18;
    const g = boardArrowGeom(from, to, dims);
    let px = -(g.y2 - g.y1), py = g.x2 - g.x1;
    const plen = Math.hypot(px, py) || 1; px /= plen; py /= plen;
    if (py > 0 || (py === 0 && px > 0)) { px = -px; py = -py; } // up-ish
    /* Real text zones (inset from card edges): head, placeholder text
       (or the reference image itself), description + meta. The band
       between placeholder text and description is quiet. */
    const rects = (cards || []).map(c => ({ x: c.x, y: c.y, w: d.w, h: d.h,
      zones: [
        { x: c.x + 12, y: c.y + 4, w: d.w - 24, h: 24 },
        isBoardImage(c.image)
          ? { x: c.x + 9, y: c.y + 30, w: d.w - 18, h: d.img }
          : { x: c.x + 30, y: c.y + 30 + d.img * 0.28, w: d.w - 60, h: d.img * 0.44 },
        { x: c.x + 12, y: c.y + 34 + d.img, w: d.w - 24, h: d.h - d.img - 40 },
      ] }));
    const blocks = (obstacles || []).filter(Boolean);
    const overlap = (r, b) => Math.max(0,
      Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x)) * Math.max(0,
      Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y));
    const score = pos => {
      const r = { x: pos.x - lw / 2, y: pos.y - lh / 2, w: lw, h: lh };
      let card = 0, text = 0;
      for (const c of rects) {
        card += overlap(r, c);
        for (const z of c.zones) text += overlap(r, z);
      }
      for (const b of blocks) { const o = overlap(r, b); card += o; text += o; }
      return { card, text };
    };
    const ts = [0.5, 0.38, 0.62, 0.26, 0.74, 0.14, 0.86];
    const at = (t, off) => { const p = boardArrowPoint(from, to, dims, t);
      return { x: p.x + px * off, y: p.y + py * off }; };
    for (const off of [17, -17, 36, -36])
      for (const t of ts) { const p = at(t, off);
        if (score(p).card === 0) return p; }
    for (const t of ts) { const p = at(t, 0);
      if (score(p).text === 0) return p; }
    /* Stacked beside an already-placed pill (parallel arrows). */
    for (const off of [36, -36, 17, -17, 54, -54])
      for (const t of ts) { const p = at(t, off);
        if (score(p).text === 0) return p; }
    for (const off of [56, -56, 84, -84, 112, -112, 140, -140])
      for (const t of ts) { const p = at(t, off);
        if (score(p).card === 0) return p; }
    let best = at(0.5, 17), bestScore = Infinity;
    for (const off of [17, 0, -17, 36, -36, 56, -56, 84, -84])
      for (const t of ts) { const p = at(t, off), s = score(p);
        const v = s.text * 10 + s.card + Math.abs(off);
        if (v < bestScore) { bestScore = v; best = p; } }
    return best;
  }
  function boardSVG(board, opts) {
    const o = opts || {};
    const b = boardBounds(board);
    const bg = o.dark ? '#111113' : '#f4f2ec';
    const panel = o.dark ? '#1f1f23' : '#ffffff';
    const text = o.dark ? '#e4e4e7' : '#1a1a1a';
    const muted = o.dark ? '#9c9ca6' : '#5f5f59';
    const line = o.dark ? '#2b2b31' : '#e2ded2';
    const byId = new Map(board.cards.map(c => [c.id, c]));
    const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
    const d = boardCardDims(board.cardSize);
    const markers = ARROW_COLORS.map((c, i) =>
      '<marker id="ah' + i + '" markerWidth="7" markerHeight="7" refX="7" refY="2.5" ' +
      'orient="auto"><path d="M0,0 L7,2.5 L0,5 z" fill="' + c + '"/></marker>').join('');
    const placedPills = [], labelPosById = new Map();
    for (const a of [...board.arrows].sort((x, y) =>
        txt(y.label).length - txt(x.label).length)) {
      const f = byId.get(a.from), t = byId.get(a.to);
      if (!f || !t || !a.label) continue;
      const pos = boardArrowLabelPos(f, t, d, a.label, board.cards, placedPills);
      labelPosById.set(a.id, pos);
      placedPills.push({ x: pos.x - (a.label.length * 7.2 + 18) / 2,
        y: pos.y - 9, w: a.label.length * 7.2 + 18, h: 18 });
    }
    const arrowParts = board.arrows.map(a => {
      const f = byId.get(a.from), t = byId.get(a.to);
      if (!f || !t) return { path: '', label: '' };
      const color = a.transitionId && a.color === ARROW_COLORS[1] ? ARROW_COLORS[0] : safeArrowColor(a.color);
      const mi = Math.max(0, ARROW_COLORS.indexOf(color));
      const path = '<path d="' + boardArrowPath(f, t, d) + '" fill="none" stroke="' + esc(color) +
        '" stroke-width="1.75" stroke-opacity="0.65"' + (a.style === 'dashed' ? ' stroke-dasharray="7 6"' : '') +
        ' marker-end="url(#ah' + mi + ')"/>';
      if (!a.label) return { path, label: '' };
      const pos = labelPosById.get(a.id);
      const lw = a.label.length * 7.2 + 18;
      return { path, label: '<rect x="' + boardR(pos.x - lw / 2) +
        '" y="' + boardR(pos.y - 9) + '" width="' + boardR(lw) +
        '" height="18" rx="9" fill="' + panel +
        '" fill-opacity="0.92" stroke="' + line + '"/>' +
        '<text x="' + boardR(pos.x) + '" y="' + boardR(pos.y + 4) +
        '" fill="' + (a.transitionId && color === ARROW_COLORS[0] ? muted : esc(color)) +
        '" font-size="11" font-weight="600" letter-spacing="0.04em" ' +
        'text-anchor="middle" font-family="Segoe UI,system-ui,sans-serif">' +
        esc(a.label) + '</text>' };
    });
    const arrows = arrowParts.map(p => p.path).join('');
    const arrowLabels = arrowParts.map(p => p.label).join('');
    const cards = board.cards.map(c => {
      const img = isBoardImage(c.image)
        ? '<image href="' + c.image + '" x="' + boardR(c.x + 9) + '" y="' +
          boardR(c.y + 30) + '" width="' + (d.w - 18) +
          '" height="' + d.img + '" preserveAspectRatio="xMidYMid slice"/>'
        : '<rect x="' + boardR(c.x + 9) + '" y="' + boardR(c.y + 30) +
          '" width="' + (d.w - 18) + '" height="' + d.img + '" rx="6" fill="none" ' +
          'stroke="' + line + '" stroke-dasharray="5 5"/>';
      const meta = [c.size, c.movement, c.lens].filter(Boolean).join(' · ');
      return '<g><rect x="' + boardR(c.x) + '" y="' + boardR(c.y) + '" width="' +
        d.w + '" height="' + d.h + '" rx="10" fill="' + panel +
        '" stroke="' + line + '"/>' +
        '<text x="' + boardR(c.x + 12) + '" y="' + boardR(c.y + 24) +
        '" fill="#f07818" font-size="16" font-weight="800" ' +
        'font-family="Segoe UI,system-ui,sans-serif">' + esc(c.code) + '</text>' + img +
        '<text x="' + boardR(c.x + 11) + '" y="' + boardR(c.y + 30 + d.img + 20) + '" fill="' +
        text + '" font-size="13" font-family="Segoe UI,system-ui,sans-serif">' +
        esc(trunc(txt(c.description), 34)) + '</text>' +
        '<text x="' + boardR(c.x + 11) + '" y="' + boardR(c.y + d.h - 12) + '" fill="' +
        muted + '" font-size="12" font-family="Segoe UI,system-ui,sans-serif">' +
        esc(trunc(meta, 38)) + '</text></g>';
    }).join('');
    const title = o.title
      ? '<text x="' + boardR(b.x + 4) + '" y="' + boardR(b.y + 26) + '" fill="' +
        text + '" font-size="20" font-weight="700" ' +
        'font-family="Segoe UI,system-ui,sans-serif">' + esc(o.title) + '</text>' : '';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + boardR(b.x) + ' ' +
      boardR(b.y) + ' ' + boardR(b.w) + ' ' + boardR(b.h) + '" width="' +
      Math.round(b.w) + '" height="' + Math.round(b.h) + '"><defs>' + markers +
      '</defs><rect x="' + boardR(b.x) + '" y="' + boardR(b.y) + '" width="' +
      boardR(b.w) + '" height="' + boardR(b.h) + '" fill="' + bg + '"/>' +
      title + arrows + cards + arrowLabels + '</svg>';
  }
  function boardPrintHTML(board, title) {
    return '<div class="boardPrint"><h1>' + esc(title || board.name) + '</h1>' +
      boardSVG(board, {}) + '</div>';
  }


  /* ================= v2.3.0 storyboard export =================
     Explicit Export Storyboard flow (Fredy): PDF print-ready grid /
     PNG contact sheet / standalone HTML / CSV / JSON, scoped to the
     current board, all boards, or selected scenes. Pure builders only;
     renderer owns the dialog, canvas rasterisation and save IPC.
     Frame order: arrow chain first (topological, so C1->C2->C3 stays
     in chain order wherever the cards sit), position (top-to-bottom,
     left-to-right) breaks ties between unconnected cards/branches.
     All user text is escaped in HTML/SVG; CSV goes through csv()
     (formula-injection safe); only validated data: images embed. */
  const SB_EXPORT_FORMATS = ['pdf', 'png', 'html', 'csv', 'json'];
  const SB_EXPORT_SCOPES = ['current', 'all', 'scenes'];
  const SB_PAGE_PT = { A4: { w: 595.28, h: 841.89 },
    Letter: { w: 612, h: 792 } };
  const SB_EXPORT_LABELS = {
    en: { storyboard: 'Storyboard', scene: 'Scene', noImage: 'No image',
      page: 'Page', frames: 'frames', empty: 'No storyboard frames in this selection.',
      order: 'Order' },
    ro: { storyboard: 'Storyboard', scene: 'Scena', noImage: 'Fără imagine',
      page: 'Pagina', frames: 'cadre', empty: 'Niciun cadru de storyboard în această selecție.',
      order: 'Ordine' },
  };
  function normalizeStoryboardExportOptions(opts) {
    const o = (opts && typeof opts === 'object') ? opts : {};
    const on = (v, dflt) => v == null ? dflt : !!v;
    return {
      format: SB_EXPORT_FORMATS.includes(o.format) ? o.format : 'pdf',
      scope: SB_EXPORT_SCOPES.includes(o.scope) ? o.scope : 'current',
      boardId: txt(o.boardId),
      sceneIds: Array.isArray(o.sceneIds)
        ? [...new Set(o.sceneIds.map(v => txt(v)).filter(Boolean))].slice(0, 2000) : [],
      pageSize: o.pageSize === 'Letter' ? 'Letter' : 'A4',
      orientation: o.orientation === 'portrait' ? 'portrait' : 'landscape',
      perRow: [2, 3, 4].includes(Math.trunc(Number(o.perRow)))
        ? Math.trunc(Number(o.perRow)) : 3,
      includeCode: on(o.includeCode, true),
      includeDescription: on(o.includeDescription, true),
      includeSize: on(o.includeSize, true),
      includeLens: on(o.includeLens, true),
      includeScene: on(o.includeScene, true),
      includeArrowOrder: on(o.includeArrowOrder, true),
      lang: o.lang === 'ro' ? 'ro' : 'en',
      title: txt(o.title).slice(0, 300),
      sceneLabels: (o.sceneLabels && typeof o.sceneLabels === 'object'
        && !Array.isArray(o.sceneLabels)) ? o.sceneLabels : {},
    };
  }
  /* Topological order over arrows; position breaks ties; cycles fall
     back to position so every card appears exactly once. */
  function boardExportOrder(board) {
    const cards = ((board && board.cards) || [])
      .filter(c => c && typeof c === 'object');
    const byId = new Map(cards.map(c => [c.id, c]));
    const posKey = c => [clampNum(c.y, -1e6, 1e6, 0),
      clampNum(c.x, -1e6, 1e6, 0), txt(c.code)];
    const byPos = (a, b) => { const ka = posKey(a), kb = posKey(b);
      return ka[0] - kb[0] || ka[1] - kb[1] ||
        ka[2].localeCompare(kb[2], undefined, { numeric: true }); };
    const indeg = new Map(cards.map(c => [c.id, 0]));
    const out = new Map(cards.map(c => [c.id, []]));
    for (const a of (board && board.arrows) || []) {
      if (!a || !byId.has(a.from) || !byId.has(a.to) || a.from === a.to)
        continue;
      if (out.get(a.from).some(x => x.to === a.to)) continue;
      out.get(a.from).push(a);
      indeg.set(a.to, indeg.get(a.to) + 1);
    }
    const remaining = new Set(cards.map(c => c.id));
    const ordered = [];
    while (remaining.size) {
      const ready = cards.filter(c => remaining.has(c.id) &&
        indeg.get(c.id) === 0).sort(byPos);
      const pick = ready[0] ||
        cards.filter(c => remaining.has(c.id)).sort(byPos)[0];
      remaining.delete(pick.id);
      ordered.push(pick);
      for (const a of out.get(pick.id))
        if (remaining.has(a.to)) indeg.set(a.to, indeg.get(a.to) - 1);
    }
    return ordered;
  }
  function storyboardExportData(state, opts) {
    const o = normalizeStoryboardExportOptions(opts);
    const st = (state && typeof state === 'object') ? state : {};
    const boardsState = normalizeBoards(st.boards);
    const shots = Array.isArray(st.shots) ? st.shots : [];
    const shotById = new Map(shots.filter(s => s && s.id)
      .map(s => [s.id, s]));
    const sceneList = scenesOf(Array.isArray(st.blocks) ? st.blocks : []);
    const sceneById = new Map(sceneList.map(s => [s.id, s]));
    let boards = boardsState.boards;
    if (o.scope === 'current') {
      const want = boards.find(b => b.id === o.boardId) ||
        boards.find(b => b.id === boardsState.activeId) || boards[0];
      boards = want ? [want] : [];
    }
    const sceneSet = new Set(o.sceneIds);
    let order = 0;
    const outBoards = [];
    for (const board of boards) {
      const byId = new Map(board.cards.map(c => [c.id, c]));
      const arrowsFrom = new Map();
      for (const a of board.arrows || []) {
        if (!byId.has(a.from) || !byId.has(a.to)) continue;
        if (!arrowsFrom.has(a.from)) arrowsFrom.set(a.from, []);
        arrowsFrom.get(a.from).push(a);
      }
      const orderedCards = boardExportOrder(board);
      const includedIds = new Set();
      for (const card of orderedCards) {
        const shot0 = card.shotId ? shotById.get(card.shotId) : null;
        const sid0 = txt(card.sceneId) || (shot0 ? txt(shot0.sceneId) : '');
        if (o.scope === 'scenes' && !sceneSet.has(sid0)) continue;
        includedIds.add(card.id);
      }
      const frames = [];
      for (const card of orderedCards) {
        if (!includedIds.has(card.id)) continue;
        const shot = card.shotId ? shotById.get(card.shotId) : null;
        const sceneId = txt(card.sceneId) || (shot ? txt(shot.sceneId) : '');
        const scene = sceneById.get(sceneId) || null;
        const sceneLabel = scene
          ? (txt(o.sceneLabels[scene.id]) || String(scene.index)) : '';
        // arrowTo may only name frames in this export (no dangling
        // codes in scene scope) and never repeats a duplicate arrow.
        const seenOut = new Set();
        const outs = (arrowsFrom.get(card.id) || [])
          .filter(a => includedIds.has(a.to))
          .filter(a => { const k = a.to + '\0' + txt(a.label) + '\0' +
              txt(a.transitionId);
            if (seenOut.has(k)) return false; seenOut.add(k); return true; })
          .map(a => ({
            toCode: txt(byId.get(a.to).code), label: txt(a.label),
            ...(a.transitionId ? { transitionId: txt(a.transitionId) } : {}) }));
        const image = isBoardImage(card.image) ? card.image
          : (shot && isBoardImage(shot.image) ? shot.image
            : (shot && safeShotImage(shot.image) ? shot.image : ''));
        frames.push({
          order: ++order, board: txt(board.name), boardId: txt(board.id),
          cardId: txt(card.id), code: txt(card.code) || 'C?',
          description: txt(card.description) || (shot ? txt(shot.desc) : ''),
          size: txt(card.size) || (shot ? txt(shot.size) : ''),
          movement: txt(card.movement) || (shot ? txt(shot.movement) : ''),
          lens: txt(card.lens) || (shot ? txt(shot.lens) : ''),
          sceneId, scene: scene ? sceneLabel + '. ' + txt(scene.heading) : '',
          sceneHeading: scene ? txt(scene.heading) : '',
          shotId: txt(card.shotId),
          arrowTo: outs.map(x => x.toCode).join(', '),
          arrowLabel: outs.map(x => x.label).filter(Boolean).join(', '),
          transition: outs.filter(x => x.transitionId)
            .map(x => x.label).filter(Boolean).join(', '),
          arrows: outs, image,
          x: clampNum(card.x, -1e6, 1e6, 0),
          y: clampNum(card.y, -1e6, 1e6, 0),
          autoScene: !!card.autoScene, orphan: !!card.orphan,
        });
      }
      // In scene scope, boards without a matching frame drop out; in
      // current/all scope an empty board still exports (empty page).
      if (o.scope === 'scenes' && !frames.length) continue;
      outBoards.push({ id: txt(board.id), name: txt(board.name), frames });
    }
    return { title: o.title || txt(st.title) || 'Storyboard',
      options: o, boards: outBoards,
      frames: outBoards.flatMap(b => b.frames),
      frameCount: order };
  }
  /* Print geometry (pt). Caption height is budgeted per toggle so the
     grid paginates deterministically before Chromium ever sees it. */
  function storyboardExportLayout(opts) {
    const o = normalizeStoryboardExportOptions(opts);
    const base = SB_PAGE_PT[o.pageSize];
    const pageW = o.orientation === 'landscape' ? base.h : base.w;
    const pageH = o.orientation === 'landscape' ? base.w : base.h;
    const margin = 24, headerH = 40, footerH = 18, gap = 10;
    const contentW = pageW - margin * 2;
    const contentH = pageH - margin * 2 - headerH - footerH;
    const cellW = (contentW - gap * (o.perRow - 1)) / o.perRow;
    const imageH = cellW * 0.52;
    let captionH = 18;
    if (o.includeCode || o.includeArrowOrder) captionH += 17;
    if (o.includeDescription) captionH += 42;
    if (o.includeSize || o.includeLens) captionH += 12;
    if (o.includeScene) captionH += 12;
    const cellH = imageH + captionH;
    const rowsPerPage = Math.max(1,
      Math.floor((contentH + gap) / (cellH + gap)));
    return { pageSize: o.pageSize, orientation: o.orientation,
      perRow: o.perRow, pageW, pageH, margin, headerH, footerH, gap,
      contentW, contentH, cellW, cellH, imageH, captionH, rowsPerPage,
      framesPerPage: rowsPerPage * o.perRow };
  }
  /* Each board starts on a fresh page (all-boards exports stay
     separable); an empty board still gets its one titled page. */
  function storyboardExportPages(data) {
    const layout = storyboardExportLayout(data && data.options);
    const pages = [];
    for (const board of (data && data.boards) || []) {
      if (!board.frames.length) {
        pages.push({ board: board.name, frames: [] }); continue;
      }
      for (let i = 0; i < board.frames.length; i += layout.framesPerPage)
        pages.push({ board: board.name,
          frames: board.frames.slice(i, i + layout.framesPerPage) });
    }
    if (!pages.length) pages.push({ board: '', frames: [] });
    pages.forEach((p, i) => { p.pageNumber = i + 1;
      p.totalPages = pages.length; });
    return { layout, pages };
  }
  const sbMeta = (f, o) => [o.includeSize ? f.size : '',
    o.includeSize ? f.movement : '', o.includeLens ? f.lens : '']
    .filter(Boolean).join(' · ');
  const sbArrowText = f => f.arrowTo
    ? '→ ' + f.arrowTo + (f.arrowLabel ? ' · ' + f.arrowLabel : '') : '';
  function sbFrameHTML(f, o, layout) {
    const L = SB_EXPORT_LABELS[o.lang];
    const img = f.image
      ? '<img src="' + f.image + '" alt="' + esc(((o.includeCode
          ? f.code + ' ' : '') + (o.includeDescription
          ? f.description : '')).slice(0, 160) || L.storyboard) + '">'
      : '<div class="sbNoImg">' + esc(L.noImage) + '</div>';
    const head = [o.includeArrowOrder ? '#' + f.order : '',
      o.includeCode ? f.code : '',
      o.includeArrowOrder ? sbArrowText(f) : ''].filter(Boolean).join('  ');
    return '<figure class="sbFrame" style="height:' +
      Math.round(layout.cellH) + 'pt">' +
      '<div class="sbImg" style="height:' + Math.round(layout.imageH) +
      'pt">' + img + '</div>' +
      (head ? '<figcaption class="sbCode">' + esc(head) + '</figcaption>' : '') +
      (o.includeDescription && f.description
        ? '<div class="sbDesc">' + esc(f.description) + '</div>' : '') +
      (f.transition ? '<div class="sbTrans">' + esc(f.transition) +
        '</div>' : '') +
      (sbMeta(f, o) ? '<div class="sbMeta">' + esc(sbMeta(f, o)) + '</div>' : '') +
      (o.includeScene && f.scene
        ? '<div class="sbScene">' + esc(L.scene + ' ' + f.scene) + '</div>' : '') +
      '</figure>';
  }
  const SB_EXPORT_CSS = [
    '*{box-sizing:border-box}',
    'body{font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#17171c;background:#f4f2ec;margin:0}',
    '.sbPage{background:#fff;margin:18px auto;padding:28px 32px;box-shadow:0 2px 18px rgba(0,0,0,.14);position:relative}',
    '.sbHead{display:flex;justify-content:space-between;align-items:baseline;gap:16px;border-bottom:2px solid #17171c;padding-bottom:6px;margin-bottom:10px}',
    '.sbHead h1{font-size:16px;margin:0;letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sbHead .sbBoard{font-size:12px;color:#5f5f59;text-transform:uppercase;letter-spacing:.08em;white-space:nowrap}',
    '.sbGrid{display:grid;gap:10pt}',
    '.sbFrame{margin:0;border:1px solid #ddd8ca;border-radius:8px;padding:7pt;overflow:hidden;background:#fff}',
    '.sbImg{background:#17171c;border-radius:5px;overflow:hidden;display:flex;align-items:center;justify-content:center}',
    '.sbImg img{width:100%;height:100%;object-fit:cover;display:block}',
    '.sbNoImg{color:#9c9ca6;font-size:11px;letter-spacing:.06em;text-transform:uppercase}',
    '.sbCode{font-weight:800;color:#c85a08;font-size:12px;line-height:1.2;margin-top:5pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sbDesc{font-size:11px;line-height:1.3;margin-top:2pt;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    '.sbTrans{font-size:11px;font-weight:800;letter-spacing:.06em;color:#c85a08;margin-top:2pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sbMeta{font-size:10.5px;color:#3d3d44;margin-top:2pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sbScene{font-size:10px;color:#5f5f59;margin-top:1pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sbFoot{display:flex;justify-content:space-between;font-size:10px;color:#5f5f59;margin-top:12px}',
    '.sbEmpty{color:#5f5f59;font-size:13px;padding:36px 0;text-align:center}',
    '@media print{body{background:#fff}.sbPage{box-shadow:none;margin:0;padding:0;width:auto!important;page-break-after:always;break-after:page}.sbPage:last-child{page-break-after:auto;break-after:auto}}',
  ].join('\n');
  function sbPagesHTML(data) {
    const o = data.options, L = SB_EXPORT_LABELS[o.lang];
    const { layout, pages } = storyboardExportPages(data);
    return pages.map(p =>
      '<section class="sbPage" style="width:' +
      Math.round(layout.pageW) + 'pt">' +
      '<header class="sbHead"><h1>' + esc(data.title) + ' — ' +
      esc(L.storyboard) + '</h1><span class="sbBoard">' +
      esc(p.board) + '</span></header>' +
      (p.frames.length
        ? '<div class="sbGrid" style="grid-template-columns:repeat(' +
          o.perRow + ',1fr)">' +
          p.frames.map(f => sbFrameHTML(f, o, layout)).join('') + '</div>'
        : '<div class="sbEmpty">' + esc(L.empty) + '</div>') +
      '<footer class="sbFoot"><span>' + esc(data.title) + '</span><span>' +
      esc(L.page) + ' ' + p.pageNumber + ' / ' + p.totalPages +
      '</span></footer></section>').join('\n');
  }
  /* Fragment for the Electron printToPDF pipeline: inline <style> only
     (CSP in main allows unsafe-inline styles + data: images, no script).
     Page boxes are sized to the printable area; main is told the same
     pageSize/orientation/margin so pagination cannot drift. */
  function storyboardExportPdfHTML(data) {
    const o = data.options;
    const { layout } = storyboardExportPages(data);
    return '<style>' + SB_EXPORT_CSS +
      'body{background:#fff}.sbPage{box-shadow:none;margin:0;padding:0;width:' +
      Math.round(layout.contentW) + 'pt!important;min-height:' +
      Math.round(layout.contentH + layout.headerH + layout.footerH) +
      'pt;page-break-after:always;break-after:page}' +
      '.sbPage:last-child{page-break-after:auto;break-after:auto}' +
      '.sbFoot{position:absolute;left:0;right:0;bottom:0}</style>' +
      sbPagesHTML(data);
  }
  /* Standalone HTML file: images embedded as data URLs, CSP locked to
     data: images + inline style, every user string escaped. */
  function storyboardExportHTML(data) {
    const o = data.options;
    const pageCss = '@page{size:' + o.pageSize + ' ' + o.orientation +
      ';margin:24pt}';
    return '<!DOCTYPE html>\n<html lang="' + o.lang + '"><head>' +
      '<meta charset="UTF-8">' +
      '<meta http-equiv="Content-Security-Policy" content="' +
      'default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; ' +
      'base-uri \'none\'; form-action \'none\'">' +
      '<title>' + esc(data.title) + ' — Storyboard</title>' +
      '<style>' + pageCss + '\n' + SB_EXPORT_CSS + '</style></head><body>\n' +
      sbPagesHTML(data) + '\n</body></html>\n';
  }
  /* CSV/JSON always carry every field (toggles shape the visual
     exports); csv() neutralises formula injection. */
  function storyboardExportCSV(data) {
    return csv([['Order', 'Board', 'Code', 'Description', 'Size',
      'Movement', 'Lens', 'Scene', 'Scene heading', 'Transition',
      'Arrow to', 'Arrow label', 'Has image', 'Image'],
      ...data.frames.map(f => [f.order, f.board, f.code, f.description,
        f.size, f.movement, f.lens, f.scene, f.sceneHeading,
        f.transition || '', f.arrowTo,
        f.arrowLabel, f.image ? 'yes' : 'no', f.image])]);
  }
  function storyboardExportJSON(data, meta) {
    const m = (meta && typeof meta === 'object') ? meta : {};
    return JSON.stringify({
      format: 'scenarist-storyboard', version: 1,
      title: data.title,
      exportedAt: txt(m.exportedAt) || null,
      appVersion: txt(m.appVersion) || null,
      options: { scope: data.options.scope,
        pageSize: data.options.pageSize,
        orientation: data.options.orientation,
        perRow: data.options.perRow },
      frameCount: data.frameCount,
      boards: data.boards.map(b => ({ id: b.id, name: b.name,
        frames: b.frames.map(f => ({ order: f.order, code: f.code,
          description: f.description, size: f.size, movement: f.movement,
          lens: f.lens, sceneId: f.sceneId, scene: f.scene,
          sceneHeading: f.sceneHeading, shotId: f.shotId,
          transition: f.transition || '',
          arrowTo: f.arrowTo, arrowLabel: f.arrowLabel,
          arrows: f.arrows, image: f.image || null,
          x: f.x, y: f.y, autoScene: f.autoScene, orphan: f.orphan })) })),
    }, null, 2) + '\n';
  }
  const sbWrap = (text, maxChars, maxLines) => {
    const words = txt(text).replace(/\s+/g, ' ').trim().split(' ')
      .filter(Boolean);
    const lines = []; let line = '';
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (next.length <= maxChars) { line = next; continue; }
      if (line) lines.push(line);
      line = w.length > maxChars ? w.slice(0, maxChars) : w;
      if (lines.length >= maxLines) break;
    }
    if (line && lines.length < maxLines) lines.push(line);
    if (lines.length === maxLines &&
        words.join(' ').length > lines.join(' ').length)
      lines[maxLines - 1] = lines[maxLines - 1]
        .slice(0, Math.max(1, maxChars - 1)) + '…';
    return lines;
  };
  /* Contact-sheet geometry: one tall sheet, board sections stacked.
     Capped at 8192px per side / ~48MP by uniform scale-down so a huge
     board still produces a valid PNG instead of a canvas failure. */
  function storyboardContactSheetLayout(data) {
    const o = data.options;
    const pad = 36, gap = 18, headerH = 76, boardHeadH = 40;
    const cellW = 480, imageH = cellW * 9 / 16;
    let captionH = 34;
    if (o.includeCode || o.includeArrowOrder) captionH += 26;
    if (o.includeDescription) captionH += 66;
    if (o.includeSize || o.includeLens) captionH += 22;
    if (o.includeScene) captionH += 22;
    const cellH = imageH + captionH;
    const width = pad * 2 + o.perRow * cellW + gap * (o.perRow - 1);
    let y = pad + headerH;
    const items = [];
    for (const board of data.boards) {
      items.push({ type: 'board', name: board.name, x: pad, y,
        frameCount: board.frames.length });
      y += boardHeadH;
      if (!board.frames.length) { y += 44; continue; }
      board.frames.forEach((f, i) => {
        const col = i % o.perRow, row = Math.floor(i / o.perRow);
        items.push({ type: 'frame', frame: f,
          x: pad + col * (cellW + gap), y: y + row * (cellH + gap),
          w: cellW, h: cellH });
      });
      y += Math.ceil(board.frames.length / o.perRow) * (cellH + gap) - gap;
    }
    if (!data.boards.length) y += 44;
    const rawH = y + pad;
    const scale = Math.min(1, 8192 / width, 8192 / rawH,
      Math.sqrt(48000000 / (width * rawH)));
    const s = n => Math.round(n * scale * 10) / 10;
    return { width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(rawH * scale)),
      rawWidth: width, rawHeight: Math.round(rawH), scale,
      perRow: o.perRow, pad: s(pad), gap: s(gap), headerH: s(headerH),
      boardHeadH: s(boardHeadH), cellW: s(cellW), cellH: s(cellH),
      imageH: s(imageH), captionH: s(captionH),
      items: items.map(it => it.type === 'frame'
        ? { ...it, x: s(it.x), y: s(it.y), w: s(it.w), h: s(it.h) }
        : { ...it, x: s(it.x), y: s(it.y) }) };
  }
  /* SVG contact sheet (renderer rasterises it on canvas to PNG, the
     same path as the board PNG). Text is wrapped/clamped here so the
     raster can never overflow its cell. */
  function storyboardContactSheetSVG(data) {
    const o = data.options, L = SB_EXPORT_LABELS[o.lang];
    const lay = storyboardContactSheetLayout(data);
    const sc = lay.scale;
    const fs = n => Math.round(n * sc * 10) / 10;
    const font = 'Segoe UI,system-ui,sans-serif';
    const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
    let body = '<rect width="100%" height="100%" fill="#f4f2ec"/>' +
      '<text x="' + lay.pad + '" y="' + fs(36 + 34) + '" fill="#17171c" ' +
      'font-size="' + fs(34) + '" font-weight="800" font-family="' + font +
      '">' + esc(trunc(data.title + ' — ' + L.storyboard, 72)) + '</text>' +
      '<text x="' + lay.pad + '" y="' + fs(36 + 60) + '" fill="#5f5f59" ' +
      'font-size="' + fs(17) + '" font-family="' + font + '">' +
      esc(data.frameCount + ' ' + L.frames) + '</text>';
    if (!data.boards.length)
      body += '<text x="' + lay.pad + '" y="' + fs(36 + 76 + 30) +
        '" fill="#5f5f59" font-size="' + fs(18) + '" font-family="' +
        font + '">' + esc(L.empty) + '</text>';
    for (const it of lay.items) {
      if (it.type === 'board') {
        body += '<text x="' + it.x + '" y="' + (it.y + fs(26)) +
          '" fill="#17171c" font-size="' + fs(20) +
          '" font-weight="700" font-family="' + font + '">' +
          esc(trunc(it.name, 60)) + '</text>';
        if (!it.frameCount)
          body += '<text x="' + it.x + '" y="' + (it.y + fs(40 + 26)) +
            '" fill="#5f5f59" font-size="' + fs(16) +
            '" font-family="' + font + '">' + esc(L.empty) + '</text>';
        continue;
      }
      const f = it.frame, inner = fs(12);
      const imgX = it.x + inner, imgY = it.y + inner;
      const imgW = it.w - inner * 2, imgH = lay.imageH;
      body += '<rect x="' + it.x + '" y="' + it.y + '" width="' + it.w +
        '" height="' + it.h + '" rx="' + fs(12) + '" fill="#ffffff" ' +
        'stroke="#ddd8ca"/>';
      body += f.image
        ? '<image href="' + f.image + '" x="' + imgX + '" y="' + imgY +
          '" width="' + imgW + '" height="' + imgH +
          '" preserveAspectRatio="xMidYMid slice"/>'
        : '<rect x="' + imgX + '" y="' + imgY + '" width="' + imgW +
          '" height="' + imgH + '" fill="#17171c"/>' +
          '<text x="' + (it.x + it.w / 2) + '" y="' +
          (imgY + imgH / 2) + '" fill="#9c9ca6" font-size="' + fs(15) +
          '" text-anchor="middle" font-family="' + font + '">' +
          esc(L.noImage) + '</text>';
      let ty = imgY + imgH + fs(28);
      const head = [o.includeArrowOrder ? '#' + f.order : '',
        o.includeCode ? f.code : '',
        o.includeArrowOrder ? sbArrowText(f) : '']
        .filter(Boolean).join('  ');
      if (head) {
        body += '<text x="' + imgX + '" y="' + ty + '" fill="#c85a08" ' +
          'font-size="' + fs(20) + '" font-weight="800" font-family="' +
          font + '">' + esc(trunc(head, 44)) + '</text>';
        ty += fs(26);
      }
      if (f.transition) {
        body += '<text x="' + imgX + '" y="' + ty + '" fill="#c85a08" ' +
          'font-size="' + fs(16) + '" font-weight="800" font-family="' +
          font + '">' + esc(trunc(f.transition, 44)) + '</text>';
        ty += fs(22);
      }
      if (o.includeDescription && f.description) {
        const descLines = sbWrap(f.description, 46, 3);
        for (const line of descLines) {
          body += '<text x="' + imgX + '" y="' + ty + '" fill="#17171c" ' +
            'font-size="' + fs(17) + '" font-family="' + font + '">' +
            esc(line) + '</text>';
          ty += fs(21);
        }
        if (descLines.length < 3) ty += fs(21) * (3 - descLines.length);
      } else if (o.includeDescription) ty += fs(63);
      if (sbMeta(f, o)) {
        body += '<text x="' + imgX + '" y="' + ty + '" fill="#3d3d44" ' +
          'font-size="' + fs(15) + '" font-family="' + font + '">' +
          esc(trunc(sbMeta(f, o), 52)) + '</text>';
        ty += fs(22);
      }
      if (o.includeScene && f.scene)
        body += '<text x="' + imgX + '" y="' + ty + '" fill="#5f5f59" ' +
          'font-size="' + fs(14) + '" font-family="' + font + '">' +
          esc(trunc(L.scene + ' ' + f.scene, 56)) + '</text>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      lay.width + ' ' + lay.height + '" width="' + lay.width +
      '" height="' + lay.height + '">' + body + '</svg>';
  }
  function storyboardExportFilename(data) {
    const o = data.options;
    const ext = { pdf: 'pdf', png: 'png', html: 'html', csv: 'csv',
      json: 'json' }[o.format];
    const scopePart = o.scope === 'all' ? 'all-boards'
      : o.scope === 'scenes' ? 'scenes'
      : sanitizeFilename(data.boards[0] && data.boards[0].name, 'board');
    return sanitizeFilename(data.title, 'screenplay') + '-storyboard-' +
      scopePart + '.' + ext;
  }


  /* ================= v1.8.0 writing starter =================
     Snippet catalog + insert planner, smart helpers (cue extensions,
     slugline builder, transition SmartType), shot templates, advanced
     shot-list fields/totals/CSV, and the bundled example project.
     Pure logic only; renderer owns DOM, undo stack and persistence UI.
     Inserted conventions stay in English in both UI languages; labels
     are EN+RO. Slugline building is RO-aware (ZI/NOAPTE/... accepted and
     normalised to DAY/NIGHT, RO locations/diacritics preserved). */
  const SNIPPET_CATEGORIES = ['shots', 'dialogue', 'transitions', 'structures', 'custom'];
  const SHOT_STATUSES = ['planned', 'shot', 'approved', 'omit'];
  const CUE_EXTENSIONS = ["(CONT'D)", '(V.O.)', '(O.S.)'];
  const TRANSITION_WORDS = ['CUT TO:', 'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.',
    'FADE TO BLACK.', 'MATCH CUT TO:', 'SMASH CUT TO:', 'TIME CUT TO:',
    'JUMP CUT TO:', 'IRIS OUT.', 'WIPE TO:'];
  const SLUGLINE_TIMES = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING',
    'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME'];
  const SLUGLINE_TIME_RO = { ZI: 'DAY', NOAPTE: 'NIGHT', 'DIMINEAȚĂ': 'MORNING',
    DIMINEATA: 'MORNING', 'AMIAZĂ': 'AFTERNOON', AMIAZA: 'AFTERNOON',
    'SEARĂ': 'EVENING', SEARA: 'EVENING', 'RĂSĂRIT': 'DAWN', RASARIT: 'DAWN',
    'AMURG': 'DUSK', CONTINUU: 'CONTINUOUS', 'MAI TÂRZIU': 'LATER',
    'MAI TARZIU': 'LATER' };
  /* Snippet: {id, cat, en, ro, kw, blocks:[[kind, text, placeholder?]]}.
     The first placeholder substring is selected after insertion. */
  const SNIPPETS = [
    // --- shots ---
    { id:'close-up', cat:'shots', en:'Close up', ro:'Prim-plan', kw:'cu closeup face',
      blocks:[['shot','CLOSE UP - CHARACTER','CHARACTER'],['action','']] },
    { id:'ecu', cat:'shots', en:'Extreme close up (ECU)', ro:'Plan detaliu extrem (ECU)', kw:'ecu extreme detail eyes',
      blocks:[['shot','EXTREME CLOSE UP - DETAIL','DETAIL'],['action','']] },
    { id:'pov', cat:'shots', en:'POV shot', ro:'Cadru subiectiv (POV)', kw:'pov point of view subjective',
      blocks:[['shot',"CHARACTER'S POV - WHAT THEY SEE",'WHAT THEY SEE'],['action','']] },
    { id:'ots', cat:'shots', en:'Over the shoulder (OTS)', ro:'Peste umăr (OTS)', kw:'ots over shoulder dialogue',
      blocks:[['shot','OTS - CHARACTER A TO CHARACTER B','CHARACTER B'],['action','']] },
    { id:'insert', cat:'shots', en:'Insert', ro:'Insert / detaliu', kw:'insert prop detail hands',
      blocks:[['shot','INSERT - PROP','PROP'],['action','']] },
    { id:'tracking', cat:'shots', en:'Tracking shot', ro:'Travelling de urmărire', kw:'tracking follow walk',
      blocks:[['shot','TRACKING SHOT - CHARACTER WALKS','CHARACTER'],['action','']] },
    { id:'dolly-in', cat:'shots', en:'Dolly in', ro:'Dolly înainte', kw:'dolly in push closer',
      blocks:[['shot','DOLLY IN ON CHARACTER','CHARACTER'],['action','']] },
    { id:'dolly-out', cat:'shots', en:'Dolly out', ro:'Dolly înapoi', kw:'dolly out pull back reveal',
      blocks:[['shot','DOLLY OUT FROM CHARACTER','CHARACTER'],['action','']] },
    { id:'crane', cat:'shots', en:'Crane shot', ro:'Cadru cu macara', kw:'crane rise descend',
      blocks:[['shot','CRANE SHOT - RISE ABOVE LOCATION','LOCATION'],['action','']] },
    { id:'aerial', cat:'shots', en:'Aerial shot', ro:'Cadru aerian', kw:'aerial drone establishing',
      blocks:[['shot','AERIAL SHOT - LOCATION','LOCATION'],['action','']] },
    { id:'handheld', cat:'shots', en:'Handheld', ro:'Cameră în mână', kw:'handheld shaky documentary',
      blocks:[['shot','HANDHELD - CHARACTER','CHARACTER'],['action','']] },
    { id:'steadicam', cat:'shots', en:'Steadicam', ro:'Steadicam', kw:'steadicam glide oner long take',
      blocks:[['shot','STEADICAM SHOT - FOLLOW CHARACTER','CHARACTER'],['action','']] },
    { id:'whip-pan', cat:'shots', en:'Whip pan', ro:'Panoramare rapidă (whip pan)', kw:'whip pan swing transition',
      blocks:[['shot','WHIP PAN TO CHARACTER','CHARACTER'],['action','']] },
    { id:'rack-focus', cat:'shots', en:'Rack focus', ro:'Schimbare de focus (rack focus)', kw:'rack focus pull focus shift',
      blocks:[['shot','RACK FOCUS FROM FOREGROUND TO CHARACTER','CHARACTER'],['action','']] },
    { id:'match-cut-shot', cat:'shots', en:'Match cut (shot)', ro:'Tăietură pe racord (match cut)', kw:'match cut shape movement',
      blocks:[['shot','MATCH CUT TO:','MATCH CUT TO:'],['action','The same shape / movement, new place.']] },
    { id:'smash-cut-shot', cat:'shots', en:'Smash cut (shot)', ro:'Tăietură bruscă (smash cut)', kw:'smash cut shock contrast',
      blocks:[['transition','SMASH CUT TO:'],['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action','']] },
    { id:'jump-cut', cat:'shots', en:'Jump cut', ro:'Jump cut', kw:'jump cut time skip same frame',
      blocks:[['shot','JUMP CUT - SAME FRAME, LATER','LATER'],['action','']] },
    { id:'wide-establishing', cat:'shots', en:'Wide / establishing', ro:'Plan larg / de stabilire', kw:'wide establishing geography master',
      blocks:[['shot','WIDE SHOT - LOCATION','LOCATION'],['action','']] },
    { id:'medium-shot', cat:'shots', en:'Medium shot', ro:'Plan mediu', kw:'medium ms waist',
      blocks:[['shot','MEDIUM SHOT - CHARACTER','CHARACTER'],['action','']] },
    { id:'two-shot', cat:'shots', en:'Two shot', ro:'Cadru cu două personaje', kw:'two shot pair dialogue',
      blocks:[['shot','TWO SHOT - CHARACTER A AND CHARACTER B','CHARACTER B'],['action','']] },
    { id:'angle-on', cat:'shots', en:'Angle on', ro:'Unghi pe', kw:'angle on coverage',
      blocks:[['shot','ANGLE ON CHARACTER','CHARACTER'],['action','']] },
    // --- dialogue ---
    { id:'cue-contd', cat:'dialogue', en:"Character (CONT'D)", ro:"Personaj (CONT'D)", kw:"contd continued same speaker extension",
      ext:"(CONT'D)", blocks:[['character',"CHARACTER (CONT'D)",'CHARACTER'],['dialogue','Line.','Line.']] },
    { id:'cue-vo', cat:'dialogue', en:'Character (V.O.)', ro:'Personaj (V.O.) — voce peste', kw:'vo voice over narration extension',
      ext:'(V.O.)', blocks:[['character','CHARACTER (V.O.)','CHARACTER'],['dialogue','Line.','Line.']] },
    { id:'cue-os', cat:'dialogue', en:'Character (O.S.)', ro:'Personaj (O.S.) — din afara cadrului', kw:'os off screen offscreen extension',
      ext:'(O.S.)', blocks:[['character','CHARACTER (O.S.)','CHARACTER'],['dialogue','Line.','Line.']] },
    { id:'pre-lap', cat:'dialogue', en:'Pre-lap (voice before cut)', ro:'Pre-lap (voce înainte de tăietură)', kw:'prelap pre-lap j cut audio lead',
      blocks:[['character','CHARACTER (O.S.)','CHARACTER'],['dialogue','Line heard before we see them.','Line heard before we see them.'],
        ['action','CHARACTER enters a beat later.']] },
    { id:'beat', cat:'dialogue', en:'(beat)', ro:'(pauză scurtă)', kw:'beat parenthetical pause',
      blocks:[['parenthetical','(beat)','beat']] },
    { id:'pause', cat:'dialogue', en:'(pause)', ro:'(pauză)', kw:'pause parenthetical silence',
      blocks:[['parenthetical','(pause)','pause']] },
    { id:'whispering', cat:'dialogue', en:'(whispering)', ro:'(în șoaptă)', kw:'whispering parenthetical quiet',
      blocks:[['parenthetical','(whispering)','whispering'],['dialogue','Line.','Line.']] },
    { id:'overlapping', cat:'dialogue', en:'(overlapping)', ro:'(suprapus)', kw:'overlapping interrupt parenthetical',
      blocks:[['parenthetical','(overlapping)','overlapping'],['dialogue','Line.','Line.']] },
    { id:'into-phone', cat:'dialogue', en:'(into phone)', ro:'(la telefon)', kw:'phone parenthetical call',
      blocks:[['parenthetical','(into phone)','into phone'],['dialogue','Line.','Line.']] },
    // --- transitions ---
    { id:'cut-to', cat:'transitions', en:'CUT TO:', ro:'TĂIETURĂ LA:', kw:'cut to transition',
      blocks:[['transition','CUT TO:'],['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action','']] },
    { id:'dissolve-to', cat:'transitions', en:'DISSOLVE TO:', ro:'DIZOLVARE LA:', kw:'dissolve transition time',
      blocks:[['transition','DISSOLVE TO:'],['sceneHeading','EXT. LOCATION - LATER','LOCATION'],['action','']] },
    { id:'fade-in', cat:'transitions', en:'FADE IN:', ro:'DESCHIDERE DIN NEGRU (FADE IN)', kw:'fade in opening transition',
      blocks:[['transition','FADE IN:'],['sceneHeading','EXT. LOCATION - DAY','LOCATION'],['action','']] },
    { id:'fade-out', cat:'transitions', en:'FADE OUT.', ro:'ÎNCHIDERE ÎN NEGRU (FADE OUT)', kw:'fade out ending transition',
      blocks:[['transition','FADE OUT.']] },
    { id:'match-cut-to', cat:'transitions', en:'MATCH CUT TO:', ro:'MATCH CUT LA:', kw:'match cut transition shape',
      blocks:[['transition','MATCH CUT TO:'],['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action','Same shape / movement as before.']] },
    { id:'time-cut', cat:'transitions', en:'TIME CUT TO:', ro:'TĂIETURĂ DE TIMP LA:', kw:'time cut later transition',
      blocks:[['transition','TIME CUT TO:'],['sceneHeading','INT. LOCATION - LATER','LOCATION'],['action','']] },
    { id:'cut-to-black', cat:'transitions', en:'CUT TO BLACK.', ro:'TĂIETURĂ LA NEGRU', kw:'cut black ending transition',
      blocks:[['transition','CUT TO BLACK.']] },
    { id:'smash-cut-to', cat:'transitions', en:'SMASH CUT TO:', ro:'SMASH CUT LA:', kw:'smash cut transition shock',
      blocks:[['transition','SMASH CUT TO:'],['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action','']] },
    // --- structures ---
    { id:'montage', cat:'structures', en:'Montage', ro:'Montaj', kw:'montage sequence time passing',
      blocks:[['shot','MONTAGE - CHARACTER AT WORK','CHARACTER'],
        ['action','A) First image.'],['action','B) Second image.'],['action','C) Third image.'],
        ['shot','END MONTAGE']] },
    { id:'series-of-shots', cat:'structures', en:'Series of shots', ro:'Serie de cadre', kw:'series shots sequence',
      blocks:[['shot','SERIES OF SHOTS'],
        ['action','A) First shot.'],['action','B) Second shot.'],['action','C) Third shot.'],
        ['shot','END SERIES OF SHOTS']] },
    { id:'intercut', cat:'structures', en:'Intercut', ro:'Montaj paralel (intercut)', kw:'intercut parallel phone two places',
      blocks:[['shot','INTERCUT - LOCATION A / LOCATION B','LOCATION B'],
        ['action','In LOCATION A: action.'],['action','In LOCATION B: action.'],
        ['shot','END INTERCUT']] },
    { id:'flashback', cat:'structures', en:'Flashback', ro:'Flashback (amintire)', kw:'flashback past memory',
      blocks:[['shot','FLASHBACK - YEARS EARLIER','YEARS EARLIER'],
        ['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action',''],
        ['shot','END FLASHBACK']] },
    { id:'flash-forward', cat:'structures', en:'Flash forward', ro:'Flash forward (viitor)', kw:'flash forward future',
      blocks:[['shot','FLASH FORWARD - YEARS LATER','YEARS LATER'],
        ['sceneHeading','EXT. LOCATION - DAY','LOCATION'],['action',''],
        ['shot','END FLASH FORWARD']] },
    { id:'dream', cat:'structures', en:'Dream sequence', ro:'Secvență de vis', kw:'dream sequence surreal',
      blocks:[['shot','DREAM SEQUENCE'],
        ['sceneHeading','INT. LOCATION - NIGHT','LOCATION'],['action',''],
        ['shot','END DREAM SEQUENCE']] },
    { id:'title-sequence', cat:'structures', en:'Title sequence', ro:'Generic de început', kw:'title sequence credits opening',
      blocks:[['shot','TITLE SEQUENCE'],
        ['action','Titles over: OPENING IMAGE.','OPENING IMAGE'],
        ['shot','END TITLE SEQUENCE']] },
    { id:'opening-image', cat:'structures', en:'Opening image', ro:'Imagine de deschidere', kw:'opening image first scene hook',
      blocks:[['transition','FADE IN:'],
        ['sceneHeading','EXT. LOCATION - DAWN','LOCATION'],
        ['action','One image that holds the whole film: SUBJECT, doing something only they would do.','SUBJECT']] },
    { id:'act-break', cat:'structures', en:'Act break', ro:'Final de act', kw:'act break structure turning point',
      blocks:[['section','END OF ACT ONE','ACT ONE'],
        ['action','The decision that cannot be undone.'],
        ['section','ACT TWO','ACT TWO']] },
    { id:'coverage-skeleton', cat:'structures', en:'Coverage skeleton (scene)', ro:'Schelet de acoperire (scenă)', kw:'coverage skeleton master ots singles reaction',
      blocks:[['sceneHeading','INT. LOCATION - DAY','LOCATION'],
        ['action','CHARACTER A and CHARACTER B, mid-argument.'],
        ['shot','WIDE SHOT - MASTER'],['shot','OTS - CHARACTER A TO CHARACTER B'],
        ['shot','CLOSE UP - CHARACTER A'],['shot','CLOSE UP - CHARACTER B (REACTION)'],
        ['character','CHARACTER A'],['dialogue','Line.','Line.']] },
    { id:'dialogue-skeleton', cat:'structures', en:'Dialogue skeleton', ro:'Schelet de dialog', kw:'dialogue skeleton exchange two characters',
      blocks:[['character','CHARACTER A'],['dialogue','Opening line.','Opening line.'],
        ['character','CHARACTER B'],['parenthetical','(beat)'],
        ['dialogue','Answer that changes something.']] },
    { id:'ending', cat:'structures', en:'Ending (final image + THE END)', ro:'Final (imagine finală + SFÂRȘIT)', kw:'ending final image the end fade out',
      blocks:[['action','Final image: the opening image, changed.'],
        ['transition','FADE OUT.'],['centered','THE END']] },
    { id:'cold-open', cat:'structures', en:'Cold open / teaser', ro:'Deschidere la rece (teaser)', kw:'cold open teaser hook',
      blocks:[['section','TEASER'],
        ['sceneHeading','INT. LOCATION - NIGHT','LOCATION'],
        ['action','Start in the middle of trouble.'],
        ['transition','SMASH CUT TO:'],['section','ACT ONE']] },
    { id:'slugline-int', cat:'structures', en:'Slugline INT.', ro:'Slugline interior (INT.)', kw:'slugline int interior scene heading',
      blocks:[['sceneHeading','INT. LOCATION - DAY','LOCATION'],['action','']] },
    { id:'slugline-ext', cat:'structures', en:'Slugline EXT.', ro:'Slugline exterior (EXT.)', kw:'slugline ext exterior scene heading',
      blocks:[['sceneHeading','EXT. LOCATION - DAY','LOCATION'],['action','']] },
    { id:'scene-skeleton', cat:'structures', en:'Scene skeleton', ro:'Schelet de scenă', kw:'scene skeleton slugline action dialogue',
      blocks:[['sceneHeading','INT. LOCATION - DAY','LOCATION'],
        ['action','Who is here, what do they want, what blocks them.'],
        ['character','CHARACTER'],['dialogue','Line.','Line.'],
        ['action','The turn: something changes before the cut.']] },
  ];
  const snippetLabel = (snip, lang) => lang === 'ro'
    ? (snip.ro || snip.name || snip.en || '') : (snip.en || snip.name || snip.ro || '');
  function normalizeSnippetBlocks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 50).map(b => {
      if (Array.isArray(b)) return { kind: KINDS.includes(b[0]) ? b[0] : 'action',
        text: txt(b[1]).slice(0, 4000),
        ...(txt(b[2]) ? { placeholder: txt(b[2]).slice(0, 500) } : {}) };
      if (b && typeof b === 'object') return {
        kind: KINDS.includes(b.kind) ? b.kind : 'action',
        text: txt(b.text).slice(0, 4000),
        ...(validSub(KINDS.includes(b.kind) ? b.kind : 'action', b.sub)
          ? { sub: b.sub } : {}),
        ...(txt(b.placeholder) ? { placeholder: txt(b.placeholder).slice(0, 500) } : {}) };
      return null;
    }).filter(Boolean);
  }
  function normalizeCustomSnippets(raw) {
    if (!Array.isArray(raw)) return [];
    const alloc = makeIdAllocator();
    return raw.filter(x => x && typeof x === 'object').slice(0, 500)
      .map(x => ({ id: alloc.claim(x.id), custom: true,
        cat: SNIPPET_CATEGORIES.includes(x.cat) ? x.cat : 'custom',
        name: txt(x.name || x.en || x.ro, 'Snippet').slice(0, 120) || 'Snippet',
        en: txt(x.en || x.name || x.ro, 'Snippet').slice(0, 120) || 'Snippet',
        ro: txt(x.ro || x.name || x.en, 'Snippet').slice(0, 120) || 'Snippet',
        kw: txt(x.kw).slice(0, 300),
        ...(CUE_EXTENSIONS.includes(txt(x.ext)) ? { ext: txt(x.ext) } : {}),
        blocks: normalizeSnippetBlocks(x.blocks) }))
      .filter(x => x.blocks.length);
  }
  function normalizeShotTemplateShots(raw) {
    if (!Array.isArray(raw)) return [];
    // Preserve existing shot ids (allocator dedupes collisions):
    // minting a fresh uid per normalize churned ids on every load,
    // so state hashes/sync saw a change where nothing changed.
    const alloc = makeIdAllocator();
    return raw.slice(0, 100).filter(x => x && typeof x === 'object').map(x =>
      normalizeShotFields({ id: alloc.claim(x.id), sceneId: '', desc: txt(x.desc).slice(0, 1000),
        size: txt(x.size, 'MS') || 'MS', movement: txt(x.movement, 'Static') || 'Static',
        lens: txt(x.lens).slice(0, 60), notes: txt(x.notes).slice(0, 1000),
        status: 'planned', takes: 0, circledTake: 0, takeNotes: '',
        continuityNote: txt(x.continuityNote).slice(0, 1000),
        prevShotId: '', nextShotId: '', setup: txt(x.setup).slice(0, 120),
        estSetupMin: x.estSetupMin, estShootMin: x.estShootMin, image: '' }));
  }
  function normalizeShotTemplates(raw) {
    if (!Array.isArray(raw)) return [];
    const alloc = makeIdAllocator();
    return raw.filter(x => x && typeof x === 'object').slice(0, 200)
      .map(x => ({ id: alloc.claim(x.id), custom: true,
        name: txt(x.name, 'Shot template').slice(0, 120) || 'Shot template',
        en: txt(x.name, 'Shot template').slice(0, 120) || 'Shot template',
        ro: txt(x.name, 'Shot template').slice(0, 120) || 'Shot template',
        shots: normalizeShotTemplateShots(x.shots) }))
      .filter(x => x.shots.length);
  }
  function normalizeWriter(raw) {
    const w = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    return { customSnippets: normalizeCustomSnippets(w.customSnippets),
      shotTemplates: normalizeShotTemplates(w.shotTemplates) };
  }
  function allSnippets(writer) {
    const custom = normalizeCustomSnippets(writer && writer.customSnippets);
    return SNIPPETS.concat(custom);
  }
  function filterSnippets(snippets, query, lang, cat) {
    const q = normSearch(query || '').trim();
    return (snippets || []).filter(s => {
      if (cat && cat !== 'all' && s.cat !== cat) return false;
      if (!q) return true;
      const hay = normSearch([snippetLabel(s, lang), s.en, s.ro, s.name, s.kw,
        s.id, s.cat].filter(Boolean).join(' '));
      return q.split(/\s+/).every(word => hay.includes(word)) ||
        fuzzyScore(q, hay) >= 0;
    });
  }
  /* Cue extension helpers. toggle: same extension removes it, another
     replaces it, none appends it. Name is upper-cased (cue convention). */
  function splitCueExtension(text) {
    const t = String(text || '').trim();
    const m = t.match(/^(.*?)\s*(\((?:CONT'D|V\.O\.|O\.S\.)\))\s*$/i);
    if (!m) return { name: t, ext: '' };
    const ext = CUE_EXTENSIONS.find(x => x.toLowerCase() === m[2].toLowerCase()) || '';
    return { name: m[1].trim(), ext };
  }
  function toggleCueExtension(text, ext) {
    const wanted = CUE_EXTENSIONS.includes(ext) ? ext : '';
    const { name, ext: current } = splitCueExtension(text);
    const base = (name || 'CHARACTER').toUpperCase();
    if (!wanted || current === wanted) return base;
    return base + ' ' + wanted;
  }
  function sluglineLocations(blocks) {
    const out = []; const seen = new Set();
    for (const b of blocks || []) if (b.kind === 'sceneHeading') {
      const loc = canonText(parseSlug(b.text).location).trim();
      const key = foldText(loc);
      if (loc && !seen.has(key)) { seen.add(key); out.push(loc); }
    }
    return out;
  }
  function normalizeSluglineTime(time) {
    const t = String(time || '').trim().toUpperCase();
    if (!t) return 'DAY';
    if (SLUGLINE_TIMES.includes(t)) return t;
    return hasOwn(SLUGLINE_TIME_RO, t) ? SLUGLINE_TIME_RO[t] : t;
  }
  function buildSlugline(opts) {
    const o = opts || {};
    let intExt = String(o.intExt || 'INT').toUpperCase().replace(/\./g, '');
    if (!['INT', 'EXT', 'INT/EXT', 'EXT/INT', 'I/E'].includes(intExt)) intExt = 'INT';
    const loc = String(o.location || 'LOCATION').trim().toUpperCase() || 'LOCATION';
    const sub = String(o.sublocation || '').trim().toUpperCase();
    const time = normalizeSluglineTime(o.time);
    return intExt + '. ' + loc + (sub ? ' - ' + sub : '') + ' - ' + time;
  }
  function transitionSuggestions(prefix) {
    const p = String(prefix || '').trim().toUpperCase();
    return TRANSITION_WORDS.filter(w => !p || (w.startsWith(p) && w !== p));
  }
  /* Plan one snippet insertion as a pure block-array transform.
     Returns {blocks, focusIndex, selStart, selEnd, inserted} or null.
     Empty current block is replaced (keeping its id); caret at start
     inserts before, at end after, mid-text splits the current block and
     keeps the tail as a same-kind block after the snippet. Cue-extension
     snippets retarget a non-empty character cue in place. The caller
     pushes exactly one undo snapshot before applying the plan. */
  function planSnippetInsert(blocks, index, caretStart, caretEnd, snippet) {
    const list = Array.isArray(blocks) && blocks.length ? blocks : [block('action', '')];
    const i = Math.max(0, Math.min(list.length - 1, Math.trunc(index) || 0));
    const cur = list[i];
    const snipBlocks = normalizeSnippetBlocks(snippet && snippet.blocks);
    if (!snipBlocks.length) return null;
    const mk = (b, keepId) => ({ id: keepId || uid(), kind: b.kind, text: b.text,
      ...(validSub(b.kind, b.sub) ? { sub: b.sub } : {}) });
    // The split tail is the same block continued: it keeps the
    // original's dual side, element sub and revision mark (new id).
    const tailBlock = text => ({ id: uid(), kind: cur.kind, text,
      ...(cur.dual === 'left' || cur.dual === 'right' ? { dual: cur.dual } : {}),
      ...(validSub(cur.kind, cur.sub) ? { sub: cur.sub } : {}),
      ...(cur.rev && revisionColorName(txt(cur.rev))
        ? { rev: revisionColorName(txt(cur.rev)) } : {}) });
    const placeholderSel = (arr, from) => {
      for (let k = from; k < arr.length; k++) {
        const src = snipBlocks[k - from];
        if (src && src.placeholder) {
          const at = arr[k].text.indexOf(src.placeholder);
          if (at >= 0) return { focusIndex: k, selStart: at,
            selEnd: at + src.placeholder.length };
        }
      }
      const last = Math.min(arr.length - 1, from + snipBlocks.length - 1);
      return { focusIndex: last, selStart: arr[last].text.length,
        selEnd: arr[last].text.length };
    };
    if (snippet.ext && cur.kind === 'character' && cur.text.trim()) {
      const next = list.map(b => Object.assign({}, b));
      next[i] = Object.assign({}, cur,
        { text: toggleCueExtension(cur.text, snippet.ext) });
      if (splitCueExtension(next[i].text).ext !== snippet.ext) {
        // toggling the same extension off: select the whole cue name
        return { blocks: next, focusIndex: i, selStart: 0,
          selEnd: next[i].text.length, inserted: 0 };
      }
      const at = next[i].text.indexOf(snippet.ext);
      return { blocks: next, focusIndex: i, selStart: at,
        selEnd: at + snippet.ext.length, inserted: 0 };
    }
    const start = Math.max(0, Math.min(cur.text.length,
      caretStart == null ? cur.text.length : Math.trunc(caretStart)));
    const end = Math.max(start, Math.min(cur.text.length,
      caretEnd == null ? start : Math.trunc(caretEnd)));
    if (!cur.text.trim()) {
      const inserted = snipBlocks.map((b, k) => mk(b, k === 0 ? cur.id : null));
      const next = list.slice(0, i).concat(inserted, list.slice(i + 1))
        .map(b => Object.assign({}, b));
      return Object.assign({ blocks: next, inserted: inserted.length },
        placeholderSel(next, i));
    }
    const before = cur.text.slice(0, start), after = cur.text.slice(end);
    if (end > start) { // a real selection is replaced by the snippet
      const parts = [];
      if (before.trim()) parts.push(Object.assign({}, cur, { text: before }));
      const inserted = snipBlocks.map((b, k) =>
        mk(b, k === 0 && !parts.length ? cur.id : null));
      const from = i + parts.length;
      parts.push(...inserted);
      if (after.trim()) parts.push(tailBlock(after));
      const next = list.slice(0, i).concat(parts, list.slice(i + 1))
        .map(b => Object.assign({}, b));
      return Object.assign({ blocks: next, inserted: inserted.length },
        placeholderSel(next, from));
    }
    if (!before.trim() && after.trim()) { // caret at start: snippet first
      const inserted = snipBlocks.map(b => mk(b));
      const next = list.slice(0, i).concat(inserted, list.slice(i))
        .map(b => Object.assign({}, b));
      return Object.assign({ blocks: next, inserted: inserted.length },
        placeholderSel(next, i));
    }
    if (before.trim() && after.trim()) { // split around the caret
      const inserted = snipBlocks.map(b => mk(b));
      const tail = tailBlock(after);
      const head = Object.assign({}, cur, { text: before });
      const next = list.slice(0, i).concat([head], inserted, [tail],
        list.slice(i + 1)).map(b => Object.assign({}, b));
      return Object.assign({ blocks: next, inserted: inserted.length },
        placeholderSel(next, i + 1));
    }
    const inserted = snipBlocks.map(b => mk(b));
    const next = list.slice(0, i + 1).concat(inserted, list.slice(i + 1))
      .map(b => Object.assign({}, b));
    return Object.assign({ blocks: next, inserted: inserted.length },
      placeholderSel(next, i + 1));
  }

  /* ---- advanced shot-list fields ---- */
  function normalizeShotFields(sh) {
    const s = (sh && typeof sh === 'object') ? sh : {};
    const intIn = (v, lo, hi, d) => {
      const n = Math.trunc(Number(v));
      return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
    };
    const takes = intIn(s.takes, 0, 999, 0);
    return Object.assign({}, s, {
      status: SHOT_STATUSES.includes(s.status) ? s.status : 'planned',
      takes,
      circledTake: Math.min(takes, intIn(s.circledTake, 0, 999, 0)),
      takeNotes: txt(s.takeNotes).slice(0, 2000),
      continuityNote: txt(s.continuityNote).slice(0, 2000),
      prevShotId: txt(s.prevShotId), nextShotId: txt(s.nextShotId),
      setup: txt(s.setup).slice(0, 120),
      estSetupMin: intIn(s.estSetupMin, 0, 1440, 0),
      estShootMin: intIn(s.estShootMin, 0, 1440, 0),
    });
  }
  function updateShotField(shot, field, value) {
    if (!shot || typeof shot !== 'object') return shot;
    const textFields = ['desc', 'size', 'movement', 'lens', 'notes',
      'takeNotes', 'continuityNote', 'setup', 'prevShotId', 'nextShotId'];
    if (textFields.includes(field)) shot[field] = txt(value).slice(0, 2000);
    else if (field === 'status')
      shot.status = SHOT_STATUSES.includes(value) ? value : 'planned';
    else if (['takes', 'circledTake', 'estSetupMin', 'estShootMin'].includes(field))
      shot[field] = value;
    else return shot;
    Object.assign(shot, normalizeShotFields(shot));
    if (shot.prevShotId === shot.id) shot.prevShotId = '';
    if (shot.nextShotId === shot.id) shot.nextShotId = '';
    return shot;
  }
  function chainShotLinks(shots, sceneId) {
    const list = (shots || []).filter(s => !sceneId || s.sceneId === sceneId);
    list.forEach((s, i) => {
      s.prevShotId = i > 0 ? list[i - 1].id : (s.prevShotId || '');
      if (i === 0 && sceneId) s.prevShotId = s.prevShotId || '';
      s.nextShotId = i + 1 < list.length ? list[i + 1].id : '';
    });
    return list;
  }
  function filterShots(shots, filters) {
    const f = filters || {};
    return (shots || []).filter(s =>
      (!f.status || f.status === 'all' || (s.status || 'planned') === f.status) &&
      (!f.sceneId || f.sceneId === 'all' || s.sceneId === f.sceneId));
  }
  function shotTotals(state) {
    const shots = ((state && state.shots) || []).map(normalizeShotFields);
    const blank = () => ({ shots: 0, setupMin: 0, shootMin: 0, totalMin: 0,
      takes: 0, byStatus: { planned: 0, shot: 0, approved: 0, omit: 0 } });
    const add = (bucket, s) => { bucket.shots++; bucket.takes += s.takes;
      if (s.status !== 'omit') {
        bucket.setupMin += s.estSetupMin; bucket.shootMin += s.estShootMin;
      }
      bucket.totalMin = bucket.setupMin + bucket.shootMin;
      bucket.byStatus[s.status]++; };
    const byScene = Object.create(null), byDay = Object.create(null), grand = blank();
    for (const s of shots) {
      if (!byScene[s.sceneId]) byScene[s.sceneId] = blank();
      add(byScene[s.sceneId], s); add(grand, s);
    }
    const placed = new Set();
    const days = (state && state.schedule && state.schedule.days) || [];
    for (const day of days) {
      byDay[day.id] = blank();
      for (const sceneId of day.sceneIds || []) {
        placed.add(sceneId);
        for (const s of shots.filter(x => x.sceneId === sceneId))
          add(byDay[day.id], s);
      }
    }
    const unassigned = blank();
    for (const s of shots) if (!placed.has(s.sceneId)) add(unassigned, s);
    return { byScene, byDay, unassigned, grand };
  }
  function shotListCSV(state) {
    const scenes = scenesOf((state && state.blocks) || []);
    const sceneById = new Map(scenes.map(s => [s.id, s]));
    const shots = ((state && state.shots) || []).map(normalizeShotFields);
    const codes = boardCodesByShot(state && state.boards);
    const labelOf = shot => {
      const same = shots.filter(x => x.sceneId === shot.sceneId);
      const scene = sceneById.get(shot.sceneId);
      return shotLabel(scene ? scene.index : '?', same.indexOf(shot));
    };
    const byId = new Map(shots.map(s => [s.id, s]));
    const linkLabel = id => byId.has(id) ? labelOf(byId.get(id)) : '';
    return csv([['Shot', 'Board', 'Scene', 'Description', 'Size', 'Movement',
      'Lens', 'Notes', 'Status', 'Takes', 'Circled take', 'Take notes',
      'Continuity note', 'Setup', 'Est setup (min)', 'Est shoot (min)',
      'Prev shot', 'Next shot'],
      ...shots.map(sh => { const scene = sceneById.get(sh.sceneId);
        return [labelOf(sh), codes[sh.id] || '',
          scene ? scene.index + '. ' + scene.heading : '',
          sh.desc, sh.size, sh.movement, sh.lens, sh.notes, sh.status,
          sh.takes, sh.circledTake || '', sh.takeNotes, sh.continuityNote,
          sh.setup, sh.estSetupMin, sh.estShootMin,
          linkLabel(sh.prevShotId), linkLabel(sh.nextShotId)]; })]);
  }
  /* ---- shot templates ---- */
  const tplShot = (desc, size, movement, lens, setup, estSetupMin, estShootMin, notes) =>
    ({ desc, size, movement, lens: lens || '', setup: setup || '',
      estSetupMin: estSetupMin || 5, estShootMin: estShootMin || 10,
      notes: notes || '' });
  const SHOT_TEMPLATES = [
    { id:'dialogue-coverage', en:'Dialogue coverage', ro:'Acoperire dialog', shots:[
      tplShot('Master wide — full geography, {A} and {B} in frame', 'WS', 'Static', '24mm', 'A', 10, 15),
      tplShot('OTS {A} to {B}', 'OTS', 'Static', '35mm', 'B', 5, 10),
      tplShot('OTS {B} to {A}', 'OTS', 'Static', '35mm', 'C', 5, 10),
      tplShot('MCU single on {A}', 'MCU', 'Static', '50mm', 'B', 5, 10),
      tplShot('MCU single on {B}', 'MCU', 'Static', '50mm', 'C', 5, 10),
      tplShot('CU reaction — {B} listening', 'CU', 'Static', '85mm', 'C', 5, 5),
    ] },
    { id:'action', en:'Action', ro:'Acțiune', shots:[
      tplShot('Master wide — action geography', 'WS', 'Static', '24mm', 'A', 10, 15),
      tplShot('Tracking with {A} through the action', 'MS', 'Tracking', '35mm', 'B', 10, 15),
      tplShot('Medium on {A} — the decisive move', 'MS', 'Handheld', '35mm', 'B', 5, 10),
      tplShot('INSERT detail — hands / prop at the turn', 'INSERT', 'Static', '85mm', 'C', 5, 5),
      tplShot('CU reaction — {A} after the move', 'CU', 'Static', '50mm', 'C', 5, 5),
      tplShot('Whip pan exit to the next beat', 'MS', 'Pan', '35mm', 'D', 5, 5),
    ] },
    { id:'establishing', en:'Establishing', ro:'Stabilire locație', shots:[
      tplShot('Aerial establishing of {LOCATION}', 'AERIAL', 'Crane', '24mm', 'A', 15, 10),
      tplShot('Establishing wide of {LOCATION}', 'WS', 'Static', '24mm', 'A', 10, 10),
      tplShot('Medium — entrance / threshold of {LOCATION}', 'MS', 'Dolly', '35mm', 'B', 10, 10),
      tplShot('INSERT sign / detail that names {LOCATION}', 'INSERT', 'Static', '50mm', 'B', 5, 5),
      tplShot('POV arrival into {LOCATION}', 'POV', 'Steadicam', '24mm', 'C', 10, 10),
    ] },
    { id:'insert-set', en:'Insert set', ro:'Set de inserturi', shots:[
      tplShot('INSERT hands with {PROP}', 'INSERT', 'Static', '85mm', 'A', 5, 5),
      tplShot('ECU texture / surface of {PROP}', 'ECU', 'Static', '100mm', 'A', 5, 5),
      tplShot('OTS {A} looking at {PROP}', 'OTS', 'Static', '50mm', 'B', 5, 5),
      tplShot('Rack focus from {PROP} to {A}', 'CU', 'Static', '85mm', 'B', 10, 10),
      tplShot('INSERT {PROP} left behind / picked up', 'INSERT', 'Dolly', '50mm', 'C', 5, 5),
    ] },
    { id:'interview', en:'Interview', ro:'Interviu', shots:[
      tplShot('Wide two shot — {A} and {B}', 'WS', 'Static', '24mm', 'A', 10, 15),
      tplShot('MCU single on {A} (subject)', 'MCU', 'Static', '50mm', 'B', 5, 15),
      tplShot('MCU single on {B} (interviewer)', 'MCU', 'Static', '50mm', 'C', 5, 10),
      tplShot('OTS {B} to {A}', 'OTS', 'Static', '35mm', 'B', 5, 10),
      tplShot('INSERT hands / notes', 'INSERT', 'Static', '85mm', 'D', 5, 5),
      tplShot('CU reaction nod — {B} listening', 'CU', 'Static', '85mm', 'C', 5, 5),
    ] },
    { id:'music-video', en:'Music video', ro:'Videoclip', shots:[
      tplShot('Performance wide — {A} full frame', 'WS', 'Tracking', '24mm', 'A', 10, 15),
      tplShot('Tracking arc around {A}', 'MS', 'Steadicam', '35mm', 'B', 10, 15),
      tplShot('CU face — {A} on the hook', 'CU', 'Handheld', '50mm', 'C', 5, 10),
      tplShot('INSERT hands / instrument detail', 'INSERT', 'Static', '85mm', 'D', 5, 5),
      tplShot('Whip pan transition on the beat', 'MS', 'Pan', '35mm', 'E', 5, 5),
      tplShot('Crane finale — rise away from {A}', 'WS', 'Crane', '24mm', 'F', 15, 10),
    ] },
  ];
  function shotTemplateById(id, writer) {
    return SHOT_TEMPLATES.find(t => t.id === id) ||
      normalizeShotTemplates(writer && writer.shotTemplates)
        .find(t => t.id === id) || null;
  }
  function templateFromShots(name, shots) {
    return { id: uid(), custom: true,
      name: txt(name, 'Shot template').slice(0, 120) || 'Shot template',
      en: txt(name, 'Shot template').slice(0, 120) || 'Shot template',
      ro: txt(name, 'Shot template').slice(0, 120) || 'Shot template',
      shots: normalizeShotTemplateShots(shots || []) };
  }
  /* Apply a template to a scene: appends shots (placeholders {A}/{B}/
     {LOCATION}/{PROP} filled from opts), chains prev/next links, and
     optionally creates chained board cards (C-codes, Cut arrows).
     Mutates state.shots / board like the board helpers do. */
  function applyShotTemplate(state, template, sceneId, opts) {
    const o = opts || {};
    const speakers = (o.speakers || []).filter(Boolean);
    // Function replacer, single pass: '$&'/'$`' in a speaker name stays
    // literal, and a substituted '{B}' is never re-expanded.
    const fillValues = { A: speakers[0] || 'CHARACTER A',
      B: speakers[1] || 'CHARACTER B',
      LOCATION: o.location || 'the location', PROP: o.prop || 'the prop' };
    const fill = text => String(text || '')
      .replace(/\{(A|B|LOCATION|PROP)\}/g, (m, k) => String(fillValues[k]));
    const source = normalizeShotTemplateShots(template && template.shots);
    if (!state || !Array.isArray(state.shots) || !source.length) return null;
    const existing = state.shots.filter(s => s.sceneId === sceneId);
    const created = source.map(s => normalizeShotFields(Object.assign({}, s, {
      id: uid(), sceneId, desc: fill(s.desc), notes: fill(s.notes),
      status: 'planned', takes: 0, circledTake: 0, takeNotes: '',
      prevShotId: '', nextShotId: '', image: '' })));
    created.forEach((s, i) => {
      s.prevShotId = i > 0 ? created[i - 1].id
        : (existing.length ? existing[existing.length - 1].id : '');
      s.nextShotId = i + 1 < created.length ? created[i + 1].id : '';
    });
    if (existing.length && created.length)
      existing[existing.length - 1].nextShotId = created[0].id;
    state.shots.push(...created);
    let cards = [], arrowsAdded = 0;
    if (o.board && Array.isArray(o.board.cards)) {
      const startX = o.board.cards.length
        ? Math.max(...o.board.cards.map(c => c.x)) + boardCardDims(o.board.cardSize).w + 64 : 40;
      const startY = o.board.cards.length
        ? Math.min(...o.board.cards.map(c => c.y)) : 40;
      cards = created.map((shot, i) => boardCardFromShot(o.board, shot,
        startX + (i % 4) * (boardCardDims(o.board.cardSize).w + 64),
        startY + Math.floor(i / 4) * (boardCardDims(o.board.cardSize).h + 56)));
      for (let i = 0; i + 1 < cards.length; i++)
        if (boardAddArrow(o.board, cards[i].id, cards[i + 1].id,
          { label: 'Cut' })) arrowsAdded++;
    }
    return { shots: created, cards, arrowsAdded };
  }

  /* ---- example project: complete short film, opens as a copy ----
     Fresh objects on every call; editing a copy can never destroy the
     template. Deterministic ids keep tests/board links stable. */
  function exampleProjectState(opts) {
    const o = opts || {};
    let bn = 0;
    const B = (kind, text) => ({ id: 'ex-b' + (++bn), kind, text });
    const blocks = [
      B('section', 'ACT ONE'),
      B('transition', 'FADE IN:'),
      B('sceneHeading', 'EXT. SCHOOLYARD - DAWN'),
      B('action', 'Empty yard, blue light. ANA (17) crosses with a pocket watch in her fist. The festival poster on the wall hangs torn in half.'),
      B('shot', 'AERIAL SHOT - SCHOOLYARD'),
      B('action', 'Ana stops under the poster. The watch reads 7:07. It has read 7:07 for a year.'),
      B('character', 'ANA (V.O.)'),
      B('dialogue', 'My grandfather timed every shot with this watch. Then he stopped.'),
      B('transition', 'SMASH CUT TO:'),
      B('sceneHeading', 'INT. HIGH SCHOOL - CORRIDOR - DAY'),
      B('action', 'Cold light. Lockers slam. MATEI (17) waits with an old camera on his shoulder, already filming Ana.'),
      B('character', 'MATEI (O.S.)'),
      B('dialogue', 'You were not supposed to be here.'),
      B('character', 'ANA'),
      B('parenthetical', '(whispering)'),
      B('dialogue', 'Then stop pointing that at me.'),
      B('character', 'MATEI'),
      B('dialogue', 'The festival deadline is tonight. We have no ending.'),
      B('character', 'ANA'),
      B('dialogue', 'We have an ending. We just have not shot it.'),
      B('shot', 'TRACKING SHOT - ANA WALKS TO THE CLASSROOM DOOR'),
      B('sceneHeading', 'INT. CLASSROOM - DAY'),
      B('action', 'MS. DOBRE (50s) writes on the board: WHAT DOES YOUR FILM WANT? Ana and Matei slip into the back row.'),
      B('character', 'DOBRE'),
      B('dialogue', 'A film is a question you ask with pictures. What is yours?'),
      B('character', 'ANA'),
      B('dialogue', 'Whether a stopped thing can start again.'),
      B('character', 'DOBRE'),
      B('parenthetical', '(beat)'),
      B('dialogue', 'Then show me it starting. Tonight.'),
      B('shot', 'MONTAGE - ANA AND MATEI AT WORK'),
      B('action', 'A) Matei loads the camera. B) Ana tapes the torn poster back together. C) The watch, still 7:07, beside the script.'),
      B('shot', 'END MONTAGE'),
      B('section', 'ACT TWO'),
      B('sceneHeading', 'INT. STORAGE ROOM - LATER'),
      B('action', 'Projectors, reels, dust. Ana opens her grandfather\'s film can. Inside: one reel, labelled in pencil - LAST TAKE.'),
      B('shot', 'INSERT - POCKET WATCH AND FILM CAN'),
      B('character', 'MATEI'),
      B('dialogue', 'If we screen this, we are done by seven.'),
      B('character', 'ANA'),
      B('dialogue', 'If we screen this, we are honest.'),
      B('shot', 'FLASHBACK - YEARS EARLIER'),
      B('action', 'A younger hand winds the watch. A projector starts. Laughter, off screen.'),
      B('shot', 'END FLASHBACK'),
      B('sceneHeading', 'EXT. RIVER BRIDGE - DUSK'),
      B('action', 'Wind. Ana and Matei run the last shot along the railing, camera rolling, the town lighting up below.'),
      B('character', 'MATEI'),
      B('dialogue', 'Keep running! Do not look at the lens!'),
      B('character', 'ANA'),
      B('dialogue', 'I am not acting. I am arriving.'),
      B('shot', 'STEADICAM SHOT - FOLLOW ANA ACROSS THE BRIDGE'),
      B('transition', 'MATCH CUT TO:'),
      B('sceneHeading', 'INT. SCHOOL HALL - NIGHT'),
      B('action', 'Rows of chairs. A white sheet for a screen. Dobre dims the lights. The projector rattles, then sings.'),
      B('shot', 'INTERCUT - SCREEN / AUDIENCE'),
      B('action', 'On screen: the schoolyard at dawn. In the hall: Ana, watching herself begin.'),
      B('character', 'DOBRE (O.S.)'),
      B('dialogue', 'There it is.'),
      B('character', 'ANA'),
      B('parenthetical', '(pause)'),
      B('dialogue', 'It started.'),
      B('shot', 'CLOSE UP - POCKET WATCH'),
      B('action', 'The second hand moves. 7:07 becomes 7:08.'),
      B('section', 'ACT THREE'),
      B('sceneHeading', 'EXT. SCHOOLYARD - NIGHT'),
      B('action', 'The poster, taped whole, flutters under the lamp. Ana pins a new strip beneath it: TONIGHT, 19:07. Matei lowers the camera.'),
      B('character', 'MATEI'),
      B('dialogue', 'Same time tomorrow?'),
      B('character', 'ANA'),
      B('dialogue', 'Same time. We start on time now.'),
      B('shot', 'CRANE SHOT - RISE ABOVE SCHOOLYARD'),
      B('action', 'The yard shrinks to a lit square. The watch ticks under the titles.'),
      B('transition', 'FADE OUT.'),
      B('centered', 'THE END'),
    ];
    const sceneIds = blocks.filter(b => b.kind === 'sceneHeading').map(b => b.id);
    const synopses = [
      'Opening image: Ana, the torn poster, the stopped watch.',
      'Matei confronts Ana: no ending, deadline tonight.',
      'Dobre names the question; montage of work begins.',
      'The grandfather\'s last reel; flashback to the watch winding.',
      'Bridge run at dusk: the last shot, arriving not acting.',
      'Screening intercut: the watch starts again.',
      'Final image: poster whole, a new time pinned beneath it.',
    ];
    const sceneMeta = {};
    sceneIds.forEach((id, i) => {
      sceneMeta[id] = { synopsis: synopses[i], color: i % 2 ? '#60a5fa' : '#f07818',
        status: i < 2 ? 'Locked' : 'Revised',
        threads: i % 2 ? ['ex-thread-film'] : ['ex-thread-watch', 'ex-thread-film'],
        omitted: false };
    });
    let sn = 0;
    const S = (scene, desc, size, movement, lens, setup, su, sh, extra) =>
      Object.assign({ id: 'ex-sh' + (++sn), sceneId: sceneIds[scene], desc, size,
        movement, lens, notes: '', status: 'planned', takes: 0, circledTake: 0,
        takeNotes: '', continuityNote: '', prevShotId: '', nextShotId: '',
        setup, estSetupMin: su, estShootMin: sh }, extra || {});
    const shots = [
      S(0, 'Establishing aerial wide of SCHOOLYARD at dawn', 'AERIAL', 'Crane', '24mm', 'A', 15, 10,
        { status: 'approved', takes: 3, circledTake: 2, takeNotes: 'Take 2: clean rise, no traffic.', continuityNote: 'Poster torn, left half curled.' }),
      S(0, 'Master wide — SCHOOLYARD, ANA enters frame', 'WS', 'Static', '24mm', 'A', 10, 10,
        { status: 'shot', takes: 4, circledTake: 4 }),
      S(0, 'MCU single on ANA under the poster', 'MCU', 'Static', '50mm', 'B', 5, 10,
        { status: 'shot', takes: 5, circledTake: 3, takeNotes: 'Take 3: breath before line.' }),
      S(0, 'INSERT pocket watch reading 7:07 in ANA hand', 'INSERT', 'Static', '85mm', 'B', 5, 5,
        { status: 'approved', takes: 2, circledTake: 1, continuityNote: 'Watch stopped at 7:07 until scene 6.' }),
      S(1, 'Master wide — CORRIDOR geography, lockers both sides', 'WS', 'Static', '24mm', 'A', 10, 15),
      S(1, 'OTS MATEI to ANA at the lockers', 'OTS', 'Static', '35mm', 'B', 5, 10),
      S(1, 'OTS ANA to MATEI with camera', 'OTS', 'Static', '35mm', 'C', 5, 10),
      S(1, 'MCU single on ANA whispering', 'MCU', 'Static', '50mm', 'B', 5, 10),
      S(1, 'MCU single on MATEI reaction listening', 'MCU', 'Static', '50mm', 'C', 5, 10),
      S(1, 'Tracking with ANA to the classroom door', 'MS', 'Tracking', '35mm', 'D', 10, 10),
      S(2, 'Master wide — CLASSROOM, board and back row', 'WS', 'Static', '24mm', 'A', 10, 15),
      S(2, 'MCU single on DOBRE at the board', 'MCU', 'Static', '50mm', 'B', 5, 10),
      S(2, 'MCU single on ANA answering', 'MCU', 'Static', '50mm', 'C', 5, 10),
      S(2, 'CU reaction — MATEI listening, camera lowered', 'CU', 'Static', '85mm', 'C', 5, 5),
      S(2, 'INSERT festival poster taped back together', 'INSERT', 'Static', '50mm', 'D', 5, 5,
        { continuityNote: 'Poster tape visible from here on.' }),
      S(3, 'Master wide — STORAGE ROOM shelves and projector', 'WS', 'Static', '24mm', 'A', 10, 10),
      S(3, 'MCU single on ANA opening the film can', 'MCU', 'Static', '50mm', 'B', 5, 10),
      S(3, 'MCU single on MATEI reaction', 'MCU', 'Static', '50mm', 'C', 5, 5),
      S(3, 'INSERT pocket watch beside film can LAST TAKE', 'INSERT', 'Dolly', '85mm', 'B', 5, 5),
      S(4, 'Establishing wide of RIVER BRIDGE at dusk', 'WS', 'Static', '24mm', 'A', 10, 10),
      S(4, 'Steadicam tracking ANA across the bridge', 'MS', 'Steadicam', '35mm', 'B', 15, 15),
      S(4, 'MCU single on MATEI shouting direction', 'MCU', 'Handheld', '50mm', 'C', 5, 5),
      S(4, 'CU reaction — ANA arriving, town lights below', 'CU', 'Handheld', '50mm', 'C', 5, 5),
      S(5, 'Master wide — SCHOOL HALL screen and audience', 'WS', 'Static', '24mm', 'A', 15, 15),
      S(5, 'MCU single on ANA watching herself', 'MCU', 'Static', '85mm', 'B', 5, 10),
      S(5, 'MCU single on DOBRE reaction in the dark', 'MCU', 'Static', '85mm', 'C', 5, 5),
      S(5, 'INSERT pocket watch second hand moves 7:07 to 7:08', 'INSERT', 'Static', '100mm', 'D', 10, 5,
        { continuityNote: 'Watch starts here; keep ticking in scene 7.' }),
      S(6, 'Master wide — SCHOOLYARD at night, poster whole', 'WS', 'Static', '24mm', 'A', 10, 10),
      S(6, 'MCU single on ANA pinning the new strip', 'MCU', 'Static', '50mm', 'B', 5, 10),
      S(6, 'MCU single on MATEI reaction, camera lowered', 'MCU', 'Static', '50mm', 'C', 5, 5),
      S(6, 'Crane finale rise above SCHOOLYARD', 'WS', 'Crane', '24mm', 'D', 15, 10),
      S(6, 'INSERT pocket watch ticking under titles (omit if crane covers it)', 'INSERT', 'Static', '85mm', 'D', 5, 5,
        { status: 'omit' }),
    ];
    // Chain prev/next inside each scene.
    sceneIds.forEach(id => {
      const list = shots.filter(s => s.sceneId === id);
      list.forEach((s, i) => {
        s.prevShotId = i > 0 ? list[i - 1].id : '';
        s.nextShotId = i + 1 < list.length ? list[i + 1].id : '';
      });
    });
    let tn = 0;
    const T = (scene, category, label) =>
      ({ id: 'ex-tag' + (++tn), sceneId: sceneIds[scene], category, label });
    const tags = [
      T(0, 'Props', 'pocket watch'), T(0, 'Props', 'festival poster'),
      T(0, 'Cast', 'ANA'), T(0, 'Location', 'SCHOOLYARD'),
      T(1, 'Cast', 'ANA'), T(1, 'Cast', 'MATEI'), T(1, 'Props', 'old camera'),
      T(2, 'Cast', 'DOBRE'), T(2, 'Wardrobe', 'ANA red coat'),
      T(3, 'Props', 'film can'), T(3, 'Props', 'projector'),
      T(4, 'Location', 'RIVER BRIDGE'), T(4, 'Sound/Music', 'wind, town ambience'),
      T(5, 'Props', 'white sheet screen'), T(5, 'Extras', 'audience rows'),
      T(6, 'Props', 'festival poster'), T(6, 'Props', 'pocket watch'),
    ];
    const beats = synopses.map((synopsis, i) => ({
      id: 'ex-beat' + (i + 1),
      title: ['Opening image', 'No ending', 'The question', 'Last take',
        'The run', 'It started', 'Final image'][i],
      synopsis, color: i % 2 ? '#60a5fa' : '#f07818',
      act: i < 3 ? 'Act One' : i < 6 ? 'Act Two' : 'Act Three',
      x: i * 240, y: (i % 2) * 60,
      links: i + 1 < synopses.length ? ['ex-beat' + (i + 2)] : [],
    }));
    const boardShots = [shots[0], shots[3], shots[5], shots[13], shots[18],
      shots[20], shots[26], shots[30]];
    const cards = boardShots.map((shot, i) => ({
      id: 'ex-card' + (i + 1), code: 'C' + (i + 1),
      x: 40 + (i % 4) * 244, y: 40 + Math.floor(i / 4) * 212,
      shotId: shot.id, sceneId: shot.sceneId,
      description: shot.desc + ' [reference placeholder]',
      size: shot.size, movement: shot.movement, lens: shot.lens,
    }));
    const arrows = cards.slice(0, -1).map((card, i) => ({
      id: 'ex-arrow' + (i + 1), from: card.id, to: cards[i + 1].id,
      label: ['Cut', 'Match cut', 'Cut', 'Dissolve', 'Cut', 'Match cut', 'Fade'][i],
      style: i === 3 ? 'dashed' : 'solid', color: '#9c9ca6',
    }));
    const state = normalizeState({
      title: 'The Last Reel',
      author: o.author || '',
      exampleProject: true,
      blocks, sceneMeta, shots, tags, beats,
      threads: [
        { id: 'ex-thread-watch', name: 'The watch', color: '#f07818' },
        { id: 'ex-thread-film', name: 'The film', color: '#60a5fa' },
      ],
      schedule: { days: [
        { id: 'ex-day1', label: 'Day 1', date: '', sceneIds: sceneIds.slice(0, 3) },
        { id: 'ex-day2', label: 'Day 2', date: '', sceneIds: sceneIds.slice(3) },
      ] },
      callSheets: {
        'ex-day1': { callTime: '06:30', location: 'Schoolyard / corridor / classroom',
          weather: 'Clear, cold dawn', notes: 'Dawn scene first, poster dressed torn.',
          hospital: '', emergency: '',
          crew: [{ role: 'Director', name: '', call: '06:30' },
            { role: 'Camera', name: '', call: '06:30' }],
          castCalls: { ANA: '06:30', MATEI: '08:00', DOBRE: '10:00' } },
        'ex-day2': { callTime: '15:00', location: 'Storage room / bridge / hall / yard',
          weather: 'Dusk bridge window 17:40-18:10', notes: 'Watch rigged to start in scene 6.',
          hospital: '', emergency: '',
          crew: [{ role: 'Director', name: '', call: '15:00' },
            { role: 'Camera', name: '', call: '15:00' }],
          castCalls: { ANA: '15:00', MATEI: '15:00', DOBRE: '19:00' } },
      },
      budget: { currency: 'RON', rates: { RON: 1, EUR: 5, USD: 4.6 }, items: [
        { id: 'ex-bg1', account: '1200', category: 'cast', name: 'Cast (3, 2 days)', qty: 6, rate: 300, unit: 'day', notes: '', aboveLine: true },
        { id: 'ex-bg2', account: '1300', category: 'director', name: 'Director', qty: 2, rate: 400, unit: 'day', notes: '', aboveLine: true },
        { id: 'ex-bg3', account: '2100', category: 'crew', name: 'Camera + sound crew', qty: 4, rate: 350, unit: 'day', notes: '', aboveLine: false },
        { id: 'ex-bg4', account: '2200', category: 'equipment', name: 'Camera, crane, steadicam rental', qty: 2, rate: 600, unit: 'day', notes: '', aboveLine: false },
        { id: 'ex-bg5', account: '2300', category: 'locations', name: 'School + hall location fee', qty: 1, rate: 500, unit: 'flat', notes: '', aboveLine: false },
        { id: 'ex-bg6', account: '2400', category: 'art', name: 'Poster, film can, watch props', qty: 1, rate: 250, unit: 'flat', notes: '', aboveLine: false },
        { id: 'ex-bg7', account: '2500', category: 'wardrobe-makeup', name: 'Wardrobe (red coat continuity)', qty: 1, rate: 200, unit: 'flat', notes: '', aboveLine: false },
        { id: 'ex-bg8', account: '2600', category: 'post', name: 'Edit + sound mix', qty: 1, rate: 800, unit: 'flat', notes: '', aboveLine: false },
      ] },
      bible: {
        characters: {
          ANA: { age: '17', bio: 'Student filmmaker finishing her grandfather\'s last reel.',
            objective: 'Screen the film tonight, honestly.', flaw: 'Waits for permission.',
            actor: '', notes: 'Red coat in every scene.', gender: 'woman', pronouns: 'she/her' },
          MATEI: { age: '17', bio: 'Camera operator, loyal, impatient.',
            objective: 'Get an ending before the deadline.', flaw: 'Films instead of asking.',
            actor: '', notes: '', gender: 'man', pronouns: 'he/him' },
          DOBRE: { age: '50s', bio: 'Teacher who asks the only useful question.',
            objective: 'Make Ana name what the film wants.', flaw: '',
            actor: '', notes: '', gender: 'woman', pronouns: 'she/her' },
        },
        locations: {
          SCHOOLYARD: { description: 'Poster wall, lamp, gate.', technical: 'Dawn + night units.', notes: 'Opening and final image match.' },
          'RIVER BRIDGE': { description: 'Railing run, town below.', technical: 'Steadicam, dusk window.', notes: '' },
        },
      },
      boards: { activeId: 'ex-board', boards: [
        { id: 'ex-board', name: 'Storyboard', cards, arrows }] },
      director: {
        dismissedCoverage: [],
        continuityAnnotations: [
          { id: 'ex-cont1', sceneId: sceneIds[0], subjectKind: 'prop',
            subject: 'pocket watch', state: 'stopped at 7:07', note: 'Starts in scene 6.' },
          { id: 'ex-cont2', sceneId: sceneIds[2], subjectKind: 'prop',
            subject: 'festival poster', state: 'taped whole', note: 'Torn in scene 1.' },
          { id: 'ex-cont3', sceneId: sceneIds[5], subjectKind: 'prop',
            subject: 'pocket watch', state: 'ticking, 7:08', note: 'The turn.' },
        ],
        voices: {},
        package: { profile: 'festival',
          logline: 'A student filmmaker screens her grandfather\'s last reel and restarts the watch that timed his shots.',
          synopsis: 'Ana has one day to finish a short film for the school festival. With Matei behind the camera and a pocket watch stopped at 7:07, she shoots the ending she has been avoiding, screens her grandfather\'s last take, and watches time start again.',
          treatment: '', directorStatement: 'A film about starting again, shot where it happens: schoolyard, corridor, bridge, hall.',
          director: '', contactEmail: '', language: 'Romanian', country: 'Romania',
          runtimeMin: 8, stillsCount: 0, posterReady: false, subtitles: ['en'] },
        doctorThresholds: {},
      },
      // Tutorial guide lives in Scratchpad (Plan): numbered tour of
      // Write -> Plan -> Produce -> Analyze -> Export on this project.
      scratchpad: [
        { id: 'ex-guide-1', kind: 'action', at: '',
          text: 'START HERE — a 5-minute tour. This example is a complete short film: 7 scenes, storyboard, shot list, schedule, budget.' },
        { id: 'ex-guide-2', kind: 'action', at: '',
          text: '1) WRITE: press Enter after a slugline, Tab to change element, double-Space (or Ctrl+Space) for the Elements menu. The strip under the page shows storyboard frames; drag its top edge to grow them.' },
        { id: 'ex-guide-3', kind: 'action', at: '',
          text: '2) PLAN: Corkboard and Beats show the 7 scenes as cards; Bible holds ANA / MATEI / DOBRE; this Scratchpad is where cut lines live.' },
        { id: 'ex-guide-4', kind: 'action', at: '',
          text: '3) PRODUCE: Shot List (status, takes, board link), Storyboard board C1-C8 with arrows, Coverage score, Schedule, Budget, Call Sheets.' },
        { id: 'ex-guide-5', kind: 'action', at: '',
          text: '4) ANALYZE: Script Doctor findings, Analytics, Table Read voices.' },
        { id: 'ex-guide-6', kind: 'action', at: '',
          text: '5) EXPORT: Ctrl+E opens Export — edit the title page (Written by starts blank: your name), pick PDF / Fountain / FDX / DOCX and options. Delete this example anytime from the launcher card; restore it in Settings.' },
      ],
      titlePage: { contact: '', draftDate: '', copyright: '',
        credit: 'Written by' },
      settings: { pageSize: 'Letter', templateId: 'short',
        language: o.language === 'ro' ? 'ro' : 'en' },
      templateId: 'short',
      writer: o.writer || { customSnippets: [], shotTemplates: [] },
    });
    state.exampleProject = true;
    return state;
  }

  /* ================= v1.3.2 declutter: modes + command palette =================
     Pure metadata + filtering; renderer owns execution. Every view belongs
     to exactly one mode; sub-entries (threads/storyboard/...) are anchors
     into an existing view, not new views. */
  const UI_VIEWS = ['editor','corkboard','beats','outline','bible','scratchpad',
    'production','storyboard','coverage','continuity','schedule','budget','callsheets','package',
    'analytics','doctor','tableread'];
  const UI_MODES = [
    { id:'write', labelKey:'modeWrite', views:['editor'], sub:[] },
    { id:'plan', labelKey:'modePlan',
      views:['corkboard','beats','outline','bible','scratchpad'],
      sub:[{view:'corkboard',labelKey:'corkboard'},{view:'beats',labelKey:'beats'},
        {view:'outline',labelKey:'outline'},{view:'corkboard',labelKey:'threads',anchor:'threads'},
        {view:'bible',labelKey:'bible'},{view:'scratchpad',labelKey:'scratchpad'}] },
    { id:'produce', labelKey:'modeProduce',
      views:['production','storyboard','coverage','continuity','schedule','budget','callsheets','package'],
      sub:[{view:'production',labelKey:'production'},
        {view:'storyboard',labelKey:'storyboard'},
        {view:'coverage',labelKey:'coverage'},{view:'continuity',labelKey:'continuity'},
        {view:'schedule',labelKey:'schedule'},{view:'budget',labelKey:'budget'},
        {view:'callsheets',labelKey:'callsheets'},{view:'package',labelKey:'package'}] },
    { id:'analyze', labelKey:'modeAnalyze', views:['analytics','doctor','tableread'],
      sub:[{view:'doctor',labelKey:'doctor'},{view:'tableread',labelKey:'tableread'},
        {view:'analytics',labelKey:'analytics'},
        {view:'analytics',labelKey:'reports',anchor:'reports'},
        {view:'analytics',labelKey:'readability',anchor:'readability'},
        {view:'analytics',labelKey:'bechdel',anchor:'bechdel'},
        {view:'analytics',labelKey:'compareVersions',anchor:'diff'}] },
  ];
  const modeOfView = v => (UI_MODES.find(m => m.views.includes(v)) || UI_MODES[0]).id;
  /* Command definitions: id, i18n label key, search keywords, shortcut hint.
     Renderer maps every id to a handler; tests assert uniqueness + coverage. */
  const COMMAND_DEFS = [
    ...UI_VIEWS.map(v => ({ id:'view:'+v, labelKey:v, group:'view', keywords:'go open show '+v })),
    {id:'anchor:threads',labelKey:'threads',group:'view',keywords:'story arcs threads'},
    {id:'boardAddCard',labelKey:'storyboard',group:'produce',keywords:'storyboard whiteboard add frame card c1'},
    {id:'boardFromShots',labelKey:'storyboard',group:'produce',keywords:'storyboard whiteboard send shots board chain arrows'},
    {id:'boardExportPng',labelKey:'storyboard',group:'file',keywords:'storyboard whiteboard export png image board'},
    {id:'boardPrint',labelKey:'storyboard',group:'file',keywords:'storyboard whiteboard print pdf board'},
    {id:'exportStoryboard',labelKey:'exportStoryboard',group:'produce',keywords:'export storyboard pdf png contact sheet html csv json frames board exporta cadre'},
    {id:'anchor:reports',labelKey:'reports',group:'view',keywords:'character location report csv'},
    {id:'anchor:readability',labelKey:'readability',group:'view',keywords:'repetition adverbs dialogue length'},
    {id:'anchor:bechdel',labelKey:'bechdel',group:'view',keywords:'bechdel tracker women'},
    {id:'anchor:diff',labelKey:'compareVersions',group:'view',keywords:'diff snapshots compare versions'},
    {id:'coverageAcceptAll',labelKey:'coverage',group:'produce',keywords:'coverage accept all suggested shots gaps'},
    {id:'doctorThresholds',labelKey:'doctor',group:'settings',keywords:'script doctor thresholds exposition long line'},
    {id:'tableReadPlay',labelKey:'tableread',group:'view',keywords:'table read play voices listen tts'},
    {id:'tableReadExport',labelKey:'tableread',group:'file',keywords:'table read export reading script txt cues'},
    {id:'packageExportZip',labelKey:'package',group:'produce',keywords:'production package festival cnc sales zip bundle export'},
    {id:'packageExportIndex',labelKey:'package',group:'produce',keywords:'production package index markdown html completeness'},
    {id:'new',labelKey:'newScreenplay',group:'file',keywords:'new blank screenplay',shortcut:'Ctrl+N'},
    {id:'templates',labelKey:'templates',group:'file',keywords:'template feature tv stage comic'},
    {id:'open',labelKey:'openScreenplay',group:'file',keywords:'open import fountain fdx',shortcut:'Ctrl+O'},
    {id:'save',labelKey:'save',group:'file',keywords:'save fountain',shortcut:'Ctrl+S'},
    {id:'saveAs',labelKey:'saveAs',group:'file',keywords:'save as',shortcut:'Ctrl+Shift+S'},
    {id:'saveBackup',labelKey:'backup',group:'file',keywords:'project backup json'},
    {id:'export',labelKey:'exportAs',group:'file',keywords:'export fountain fdx docx rtf txt json'},
    {id:'exportPdf',labelKey:'exportPdf',group:'file',keywords:'pdf export',shortcut:'Ctrl+E'},
    {id:'print',labelKey:'printAction',group:'file',keywords:'print pdf',shortcut:'Ctrl+P'},
    {id:'titlePage',labelKey:'titlePage',group:'file',keywords:'title page author contact'},
    {id:'snapshots',labelKey:'snapshots',group:'file',keywords:'snapshot version restore compare'},
    {id:'undo',labelKey:'undo',group:'edit',keywords:'undo',shortcut:'Ctrl+Z'},
    {id:'redo',labelKey:'redo',group:'edit',keywords:'redo',shortcut:'Ctrl+Shift+Z'},
    {id:'find',labelKey:'find',group:'edit',keywords:'find replace search',shortcut:'Ctrl+F'},
    {id:'thesaurus',labelKey:'thesaurus',group:'edit',keywords:'synonyms word',shortcut:'Ctrl+Shift+T'},
    {id:'trackChanges',labelKey:'trackChanges',group:'edit',keywords:'track changes accept reject'},
    {id:'addScene',labelKey:'addScene',group:'edit',keywords:'new scene slugline'},
    {id:'moveToScratchpad',labelKey:'moveToScratchpad',group:'edit',keywords:'scratchpad cut boneyard',shortcut:'Ctrl+Shift+B'},
    {id:'elementsMenu',labelKey:'elementsMenu',group:'element',
      keywords:'elements menu final draft double space general cast list new act sequence summary outline lyric',shortcut:'Ctrl+Space'},
    ...ELEMENT_MENU.map(e => ({ id:'element:'+e.id, labelKey:e.id==='sceneHeading'?'slugline':e.id,
      group:'element', keywords:'element format '+e.id+' ['+e.key+']',
      shortcut:'' })),
    {id:'format:bold',labelKey:'bold',group:'element',keywords:'bold format emphasis'},
    {id:'format:italic',labelKey:'italic',group:'element',keywords:'italic format emphasis'},
    {id:'format:underline',labelKey:'underline',group:'element',keywords:'underline format emphasis'},
    {id:'zen',labelKey:'zen',group:'view',keywords:'zen focus fullscreen hide ui',shortcut:'Ctrl+Shift+F'},
    {id:'focusMode',labelKey:'focus',group:'view',keywords:'paragraph focus dim',shortcut:'Ctrl+Shift+G'},
    {id:'typewriter',labelKey:'typewriter',group:'view',keywords:'typewriter scrolling caret center'},
    {id:'toggleInspector',labelKey:'toggleInspector',group:'view',keywords:'inspector scene panel',shortcut:'Ctrl+I'},
    {id:'toggleNavigator',labelKey:'toggleNavigator',group:'view',keywords:'navigator scenes sidebar collapse',shortcut:'Ctrl+B'},
    {id:'theme:dark',labelKey:'themeDark',group:'settings',keywords:'theme dark appearance'},
    {id:'theme:light',labelKey:'themeLight',group:'settings',keywords:'theme light appearance'},
    {id:'theme:sepia',labelKey:'themeSepia',group:'settings',keywords:'theme sepia appearance'},
    {id:'zoomIn',labelKey:'zoom',group:'settings',keywords:'zoom in bigger',shortcut:'Ctrl++'},
    {id:'zoomOut',labelKey:'zoom',group:'settings',keywords:'zoom out smaller',shortcut:'Ctrl+-'},
    {id:'zoomReset',labelKey:'zoom',group:'settings',keywords:'zoom reset 100'},
    {id:'lang:en',labelKey:'language',group:'settings',keywords:'language english ui'},
    {id:'lang:ro',labelKey:'language',group:'settings',keywords:'language romanian romana ui'},
    {id:'sceneNumbers',labelKey:'sceneNumbers',group:'settings',keywords:'scene numbers margins'},
    {id:'revisionMode',labelKey:'revisionMode',group:'settings',keywords:'revision color blue pink asterisk'},
    {id:'settings',labelKey:'settingsTitle',group:'settings',keywords:'settings theme zoom language preferences'},
    {id:'lockPages',labelKey:'lockPages',group:'produce',keywords:'lock pages a-pages omitted production'},
    {id:'lockScenes',labelKey:'lockScenes',group:'produce',keywords:'lock scene numbers omitted production'},
    {id:'printCards',labelKey:'printCards',group:'produce',keywords:'index cards print corkboard'},
    {id:'printStoryboard',labelKey:'printStoryboard',group:'produce',keywords:'storyboard print frames'},
    {id:'printSchedule',labelKey:'printSchedule',group:'produce',keywords:'schedule stripboard print'},
    {id:'sync',labelKey:'sync',group:'share',keywords:'sync folder drive dropbox onedrive backup'},
    {id:'collabHost',labelKey:'hostCollab',group:'share',keywords:'collaboration host session lan share'},
    {id:'collabJoin',labelKey:'joinCollab',group:'share',keywords:'collaboration join session lan'},
    {id:'checkUpdates',labelKey:'checkForUpdates',group:'settings',keywords:'update version upgrade'},
    {id:'writingStarter',labelKey:'writingStarter',group:'edit',keywords:'snippet writing starter insert shot dialogue transition structure close up montage',shortcut:'Ctrl+Shift+Space'},
    {id:'sluglineBuilder',labelKey:'sluglineBuilder',group:'edit',keywords:'slugline builder int ext location time scene heading'},
    {id:'shotTemplates',labelKey:'shotTemplates',group:'produce',keywords:'shot template coverage dialogue action establishing insert interview music video apply'},
    {id:'exampleProject',labelKey:'exampleProject',group:'file',keywords:'example project sample short film demo learn'},
    {id:'resetExampleProject',labelKey:'resetExampleProject',group:'file',keywords:'reset example project restore sample'},
    {id:'help',labelKey:'shortcuts',group:'help',keywords:'help shortcuts keyboard',shortcut:'F1'},
    {id:'tutorial',labelKey:'tutorialReplay',group:'help',keywords:'tutorial tour onboarding first run guide replay help'},
    {id:'writeStrip',labelKey:'writeStripToggle',group:'view',keywords:'storyboard strip frames write editor bottom cadres banda',shortcut:'Ctrl+Shift+J'},
  ];
  const normSearch = s => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  /* Fuzzy subsequence score: -1 no match; higher is better. Word-start and
     consecutive matches score more; shorter labels win ties. */
  function fuzzyScore(query, text) {
    const q = normSearch(query).trim(), t = normSearch(text);
    if (!q) return 0;
    let score = 0, ti = 0, prevMatch = -2;
    for (const ch of q) {
      if (ch === ' ') continue;
      const at = t.indexOf(ch, ti);
      if (at < 0) return -1;
      score += 1;
      if (at === prevMatch + 1) score += 2;
      if (at === 0 || t[at - 1] === ' ' || t[at - 1] === '-') score += 3;
      prevMatch = at; ti = at + 1;
    }
    if (t.startsWith(q)) score += 8;
    return score - t.length / 100;
  }
  function filterCommands(defs, query, labelOf) {
    const label = labelOf || (d => d.id);
    const q = normSearch(query).trim();
    return (defs || [])
      .map((d, i) => {
        const fields = [label(d), d.keywords || '', d.group || '', d.id || '',
          d.labelKey || ''];
        let score = Math.max(...fields.map((f, fi) =>
          fuzzyScore(query, f) - (fi === 0 ? 0 : 2)));
        // Exact group/id word matches (e.g. "view", "export") rank first.
        if (q && (normSearch(d.group) === q ||
            normSearch(d.id).split(/[:\s-]/).includes(q))) score += 20;
        return { d, i, s: score };
      })
      .filter(x => x.s >= 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map(x => x.d);
  }

  /* ================= v1.9.0: project library (launcher) =================
     Pure model for the Resolve-style pre-project launcher: a persisted
     library of projects (full state + card metadata). Renderer owns
     localStorage; everything here is repair-tolerant so a corrupt
     library can never brick launch. */
  const LIBRARY_MAX = 60;
  const LIBRARY_THUMB_MAX = 600000;
  const libThumb = v => (typeof v === 'string' && v.length <= LIBRARY_THUMB_MAX &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)) ? v : '';
  const libTime = (v, d) => {
    const n = Number(v);
    return (Number.isFinite(n) && n > 0) ? Math.min(n, 4102444800000) : (d || 0);
  };
  function projectStats(state) {
    const s = (state && typeof state === 'object') ? state : {};
    const blocks = Array.isArray(s.blocks) ? s.blocks : [];
    let coverage = null;
    try {
      const r = analyzeCoverage(s);
      if (r && Number.isFinite(r.filmScore)) coverage = Math.round(r.filmScore);
    } catch (e) { coverage = null; }
    return {
      scenes: blocks.filter(b => b && b.kind === 'sceneHeading').length,
      pages: blocks.length ? totalPages(blocks, s) : 0,
      shots: Array.isArray(s.shots) ? s.shots.length : 0,
      coverage,
    };
  }
  function libraryThumbnail(state) {
    const s = (state && typeof state === 'object') ? state : {};
    const boards = (s.boards && Array.isArray(s.boards.boards)) ? s.boards.boards : [];
    for (const b of boards)
      for (const c of (Array.isArray(b.cards) ? b.cards : []))
        if (c && libThumb(c.image)) return c.image;
    for (const sh of (Array.isArray(s.shots) ? s.shots : []))
      if (sh && libThumb(sh.image)) return sh.image;
    return '';
  }
  /* Give a state a different project identity (duplicate / imported
     copy): snapshots follow, and the sync baseline resets — the copy
     never synced under the new id, so a copied lastHash would read as
     deleted-remote and block its first sync. */
  function reidentifyProject(state, projectId) {
    if (!state || typeof state !== 'object') return state;
    state.projectId = projectId;
    (state.snapshots || []).forEach(snap => {
      if (snap && snap.data) snap.data.projectId = projectId;
    });
    if (state.sync && typeof state.sync === 'object') {
      state.sync.lastHash = '';
      state.sync.lastSyncAt = '';
    }
    return state;
  }
  /* Deterministic replacement identity for a library entry whose
     projectId duplicates an earlier entry's: derived from the library
     id so re-normalizing the same list never mints a fresh one. */
  function derivedProjectId(entryId, seenProjectIds) {
    let derived = ('p-dup-' + String(entryId || '')).slice(0, 120);
    while (derived.length < 8) derived += '-x';
    let candidate = derived, n = 2;
    while (seenProjectIds.has(candidate))
      candidate = derived + '-' + (n++);
    return candidate;
  }
  function normalizeLibraryStats(raw, state) {
    if (state) return projectStats(state);
    const st = (raw && typeof raw === 'object') ? raw : {};
    const num = v => Math.max(0, Math.min(1000000, Math.trunc(Number(v) || 0)));
    const cov = Number(st.coverage);
    return { scenes: num(st.scenes), pages: num(st.pages), shots: num(st.shots),
      coverage: Number.isFinite(cov) ? Math.max(0, Math.min(100, Math.round(cov))) : null };
  }
  function normalizeLibraryEntry(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    let state = null;
    if (raw.state && typeof raw.state === 'object' && !Array.isArray(raw.state)) {
      try { state = normalizeState(raw.state); } catch (e) { state = null; }
    }
    const modifiedAt = libTime(raw.modifiedAt, libTime(raw.at, 0));
    const name = txt(raw.name).trim().slice(0, 200) ||
      (state && txt(state.title).trim()) ||
      txt(raw.title).trim().slice(0, 200) ||
      txt(raw.filePath || raw.path).split(/[\\/]/).pop() || 'Untitled';
    return {
      id: safeId(raw.id),
      name,
      createdAt: libTime(raw.createdAt, modifiedAt),
      modifiedAt,
      templateId: txt(raw.templateId || (state && state.templateId), 'feature') || 'feature',
      filePath: txt(raw.filePath || raw.path).slice(0, 4096),
      pinned: !!raw.pinned,
      example: !!raw.example,
      dirty: !!raw.dirty,
      thumbnail: libThumb(raw.thumbnail) || (state ? libraryThumbnail(state) : ''),
      stats: normalizeLibraryStats(raw.stats, state),
      state,
    };
  }
  /* Evict down to the cap: oldest non-pinned non-dirty first, then oldest
     non-dirty (pinned but saved), dirty last — never pinned/dirty while an
     alternative exists. The just-added entry (protectId) is never evicted. */
  function libraryEvict(list, protectId) {
    const out = list.slice();
    while (out.length > LIBRARY_MAX) {
      let victim = -1, victimTier = 99, victimAt = Infinity, victimCreated = Infinity;
      for (let i = 0; i < out.length; i++) {
        const e = out[i];
        if (protectId != null && e.id === protectId) continue;
        const tier = (!e.pinned && !e.dirty) ? 0 : (!e.dirty ? 1 : 2);
        const at = e.modifiedAt || 0, created = e.createdAt || 0;
        if (tier < victimTier || (tier === victimTier &&
            (at < victimAt || (at === victimAt && created <= victimCreated)))) {
          victim = i; victimTier = tier; victimAt = at; victimCreated = created;
        }
      }
      if (victim < 0) break;
      out.splice(victim, 1);
    }
    return out;
  }
  function normalizeLibrary(raw) {
    const list = Array.isArray(raw) ? raw
      : (raw && Array.isArray(raw.projects)) ? raw.projects : [];
    const out = [];
    const seenRaw = new Set();
    const seenProjectIds = new Set();
    const alloc = makeIdAllocator();
    for (const item of list.slice(0, LIBRARY_MAX * 2)) {
      const entry = normalizeLibraryEntry(item);
      if (!entry) continue;
      const rawKey = (item && (typeof item.id === 'string' ||
        typeof item.id === 'number')) ? String(item.id) : null;
      if (rawKey != null && seenRaw.has(rawKey)) continue; // exact dupe dropped
      if (rawKey != null) seenRaw.add(rawKey);
      entry.id = alloc.claim(entry.id); // sanitized collision -> '-2' suffix
      if (entry.state) {
        // Two library entries must never share a project identity (an
        // imported copy / pre-fix duplicate would sync over the
        // original). The first entry keeps the id; a later one gets a
        // deterministic id derived from its library id, so repeated
        // normalization of the same list is stable, not a fresh mint.
        if (seenProjectIds.has(entry.state.projectId))
          reidentifyProject(entry.state,
            derivedProjectId(entry.id, seenProjectIds));
        seenProjectIds.add(entry.state.projectId);
      }
      out.push(entry);
    }
    return libraryEvict(out, null);
  }
  function makeLibraryEntry(state, opts) {
    opts = opts || {};
    const now = libTime(opts.now, Date.now());
    const clean = normalizeState(state || {});
    return normalizeLibraryEntry({
      id: opts.id || uid(),
      name: opts.name || clean.title || 'Untitled',
      createdAt: libTime(opts.createdAt, now),
      modifiedAt: now,
      templateId: opts.templateId || clean.templateId || 'feature',
      filePath: opts.filePath || '',
      pinned: !!opts.pinned,
      example: !!opts.example,
      dirty: !!opts.dirty,
      thumbnail: opts.thumbnail || libraryThumbnail(clean),
      state: clean,
    });
  }
  function libraryUpsert(list, entry) {
    const clean = normalizeLibrary(list);
    const next = normalizeLibraryEntry(entry);
    if (!next) return clean;
    let at = clean.findIndex(e => e.id === next.id);
    if (at >= 0 && entry && String(entry.id) !== clean[at].id) {
      // Distinct raw id that sanitizes onto an existing entry: keep both.
      const alloc = makeIdAllocator();
      clean.forEach(e => alloc.used.add(e.id));
      next.id = alloc.claim(next.id);
      at = -1;
    }
    if (at >= 0) {
      next.createdAt = clean[at].createdAt || next.createdAt;
      if (next.state) {
        // Replacing this entry with a copy of ANOTHER entry's project
        // must not steal that entry's identity: two entries sharing a
        // projectId made the next normalizeLibrary reidentify the
        // original owner (it comes later in the list). The copy gets
        // the deterministic derived id; the owner keeps its own.
        // Updating the owning entry itself keeps the identity.
        const otherProjectIds = new Set(clean
          .filter((e, i) => i !== at && e.state)
          .map(e => e.state.projectId));
        if (otherProjectIds.has(next.state.projectId))
          reidentifyProject(next.state,
            derivedProjectId(next.id, otherProjectIds));
      }
      clean[at] = next;
      return clean;
    }
    if (next.state) {
      // A distinct library entry carrying an existing entry's
      // projectId (same project file imported twice) is a copy, not
      // the same project: reidentify it now, deterministically, so
      // the original keeps its sync file. Updating the entry that
      // already owns the id (at >= 0 above) keeps the identity.
      const seenProjectIds = new Set(clean
        .filter(e => e.state).map(e => e.state.projectId));
      if (seenProjectIds.has(next.state.projectId))
        reidentifyProject(next.state,
          derivedProjectId(next.id, seenProjectIds));
    }
    return libraryEvict([next].concat(clean), next.id);
  }
  function libraryRemove(list, id) {
    return normalizeLibrary(list).filter(e => e.id !== id);
  }
  function libraryDuplicate(list, id, opts) {
    opts = opts || {};
    const clean = normalizeLibrary(list);
    const src = clean.find(e => e.id === id);
    if (!src) return clean;
    const now = libTime(opts.now, Date.now());
    const suffix = txt(opts.suffix, ' copy') || ' copy';
    const copy = normalizeLibraryEntry(JSON.parse(JSON.stringify(src)));
    const alloc = makeIdAllocator();
    clean.forEach(e => alloc.used.add(e.id));
    copy.id = alloc.claim(opts.newId || uid());
    copy.name = (src.name + suffix).slice(0, 200);
    copy.createdAt = now;
    copy.modifiedAt = now;
    copy.pinned = false;
    copy.example = false;
    copy.filePath = copy.state ? '' : src.filePath;
    copy.dirty = true;
    if (copy.state) {
      copy.state.title = copy.name;
      // A duplicate is a new project: fresh identity + sync baseline,
      // or it would sync over the original's file.
      reidentifyProject(copy.state, newProjectId());
    }
    return libraryEvict([copy].concat(clean), copy.id);
  }
  function libraryRename(list, id, name) {
    const cleanName = txt(name).trim().slice(0, 200);
    if (!cleanName) return normalizeLibrary(list);
    return normalizeLibrary(list).map(e => {
      if (e.id !== id) return e;
      const next = Object.assign({}, e, { name: cleanName });
      if (next.state) next.state = Object.assign({}, next.state, { title: cleanName });
      return next;
    });
  }
  function librarySearch(list, query) {
    const q = normSearch(query || '').trim();
    const clean = normalizeLibrary(list);
    if (!q) return clean;
    return clean.filter(e => normSearch(
      [e.name, e.templateId, e.filePath].join(' ')).includes(q));
  }
  function librarySort(list, sort) {
    const clean = normalizeLibrary(list);
    const byName = (a, b) => a.name.localeCompare(b.name, undefined,
      { sensitivity: 'base' }) || b.modifiedAt - a.modifiedAt;
    const byRecent = (a, b) => b.modifiedAt - a.modifiedAt || byName(a, b);
    return clean.sort((a, b) => {
      const pin = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pin) return pin;
      return sort === 'name' ? byName(a, b) : byRecent(a, b);
    });
  }
  function libraryFilterSort(list, opts) {
    opts = opts || {};
    return librarySort(librarySearch(list, opts.query), opts.sort);
  }


  return { KINDS, REVISION_COLORS, GEOMETRY, parseFDX, printHTML, stripNotes, characterReport, locationReport, ON_ENTER, ON_TAB, ON_SHIFT_TAB, SHORTCUTS, isSlugline, block, uid, newProjectId, isValidProjectId, normalizeState, scenesOf,
    lineCount, sceneEighths, formatEighths, totalPages, wordCount, shotLabel, sanitizeFilename,
    toFountain, parseFountain, toFDX, characterNames, locations, csv, CAPS_KINDS,
    PAGE_LINES, wrapLines, paginate, applyAutoContd, baseSpeaker, makeSearchRegex, findMatches,
    replaceInBlocks, wordDiff, diffBlocks, extractBible, characterDialogue, presenceGrid,
    locationName, addDictionaryWord, normalizeWord,
    REVISION_TINTS, alphaSuffix, parseSlug, lockPages, lockedPagination,
    lockScenes, sceneLabels, arcMatrix, filterScenesByThread,
    stripboardData, moveStrip, stripColorClass, doodData, sceneReport,
    readabilityReport, bechdelReport, AUTO_TAG_LEXICON, autoTagSuggestions,
    THESAURUS, THESAURUS_NOTE, thesaurusLookup,
    recordChange, acceptChange, rejectChange, acceptAllChanges, rejectAllChanges,
    addComment, resolveComment, addCommentReply,
    crc32, zipStore, readZipEntries, readZipEntriesAsync, importForeign,
    SCENARIST_FORMAT, SCENARIST_SCHEMA, createScenaristBundle,
    parseScenaristBundle, parseScenaristBundleAsync,
    parseHTMLScript, fadeInToFDX, exportItems, toRTF, toDOCX,
    indexCardsHTML, storyboardHTML, scheduleHTML, sceneReportHTML,
    TEMPLATES, templateById, templateState, I18N, I18N_KEYS, t,
    BUDGET_CATEGORIES, budgetTotals, budgetSuggestions, budgetCSV, budgetHTML,
    callSheetData, callSheetHTML, hashString, syncDecision,
    COLLAB_OP_TYPES, makeCollabOp, sortCollabOps, applyCollabOp, applyCollabOps,
    prunePresence, compareVersions, isNewerVersion, UI_VIEWS, UI_MODES, modeOfView, COMMAND_DEFS, fuzzyScore, filterCommands,
    directorScenes, shotMentions, coverageWordStem, coverageTokens, analyzeCoverage, coverageGapKey, coverageSuggestionShot,
    COVERAGE_WEIGHTS, parseSluglineTail, trackContinuity,
    DOCTOR_METHOD_NOTE, DOCTOR_THRESHOLDS, analyzeScript,
    NARRATOR, narratorAssignment, assignVoices, estimateCueSec, speakingCharacters,
    buildTableRead, formatTimestamp, renderReadingScript,
    PACKAGE_LIMITS, PACKAGE_PROFILES, isValidEmail, buildProductionPackage,
    renderPackageIndexMarkdown, renderPackageIndexHtml, escapeHtmlText,
    BOARD_CARD_W, BOARD_CARD_H, BOARD_CARD_SIZES, boardCardDims, BOARD_IMAGE_MAX_CHARS, ARROW_COLORS, isBoardImage,
    normalizeBoards, boardActive, boardNextCode, boardDuplicateCodes,
    boardAddCard, boardDuplicateCard, boardRemoveCards, boardAddArrow,
    boardLayoutGrid, boardLayoutGridRows, boardLayoutChain, boardSyncShotToCard, boardSyncCardToShot,
    boardCardFromShot, boardShotFromCard, boardCodesByShot, syncSceneCards, writeStripFrames, boardBounds,
    boardHandleCenter, boardArrowGeom, boardArrowPath, boardArrowMid,
    boardArrowPoint, boardArrowLabelPos, boardSVG, boardPrintHTML,
    SB_EXPORT_FORMATS, SB_EXPORT_SCOPES, normalizeStoryboardExportOptions,
    boardExportOrder, storyboardExportData, storyboardExportLayout,
    storyboardExportPages, storyboardExportPdfHTML, storyboardExportHTML,
    storyboardExportCSV, storyboardExportJSON,
    storyboardContactSheetLayout, storyboardContactSheetSVG,
    storyboardExportFilename,
    ELEMENT_MENU, ELEMENT_SUBS, validSub, elementMenuEntry,
    applyElementChoice, currentElementId,
    SNIPPET_CATEGORIES, SNIPPETS, SHOT_STATUSES, CUE_EXTENSIONS,
    TRANSITION_WORDS, SLUGLINE_TIMES, snippetLabel, normalizeSnippetBlocks,
    normalizeCustomSnippets, normalizeShotTemplates, normalizeWriter,
    allSnippets, filterSnippets, splitCueExtension, toggleCueExtension,
    sluglineLocations, normalizeSluglineTime, buildSlugline,
    transitionSuggestions, planSnippetInsert, normalizeShotFields,
    updateShotField, chainShotLinks, filterShots, shotTotals, shotListCSV,
    SHOT_TEMPLATES, shotTemplateById, templateFromShots, applyShotTemplate,
    exampleProjectState,
    LIBRARY_MAX, projectStats, libraryThumbnail, normalizeLibrary,
    normalizeLibraryEntry, makeLibraryEntry, libraryUpsert, libraryRemove,
    libraryDuplicate, libraryRename, librarySearch, librarySort,
    libraryFilterSort };
});
