# Screenwriting & Pre-Production App — Architecture

Status: core engine implemented and tested in `src/` (17 tests, zero deps,
`node --test "tests/*.test.ts"` on Node ≥22). UI/Tauri shell is Phase 1 work
built *on* this core, not a rewrite of it.

## 0. Honest premise: what "beating Final Draft" actually means

Final Draft does not win on feature count — Fade In and WriterDuet already
match or exceed it there. It wins on two things, and they are the whole game:

1. **Pagination fidelity.** A page in the app is a page in the PDF is a page
   in the production office. If our page breaks differ from Final Draft's by
   one line, every timing estimate, breakdown eighth and locked page number
   downstream is wrong, and professionals will not switch.
2. **FDX fidelity.** The industry exchanges `.fdx`. A file we export must
   open in Final Draft 13 with identical pagination, scene numbers, dual
   dialogue and revision marks — and vice versa.

Everything else (corkboard, beat board, analytics, TTS table read) is
table stakes that Arc Studio/WriterDuet already ship. So the phasing below
is deliberately inverted vs. the feature list: **core editor + pagination +
FDX/PDF round-trip must be flawless before any production module ships.**
A beautiful corkboard on a wrong page count is a toy.

Known fidelity risks, stated plainly:
- Our pagination (`src/pagination.ts`) is a *line model*: Courier 12pt,
  10 chars/inch, 6 lines/inch, 54 lines/US-Letter page. Final Draft's exact
  metrics (its own Courier Final Draft metrics, "more/continued" placement,
  dialogue-breaking preferences) differ in edge cases. Mitigation: golden-file
  tests against real FD exports (Phase 1 exit criterion), tunable
  `PAGE_SPECS`/`SPACE_BEFORE`, never hard-coded in the UI.
- FDX has no native types for sections/synopses/lyrics/centered; we emit
  `General` + a `CustomKind` attribute (ignored by FD, lossless for us).
  Notes/revisions/tags in FDX are only partially mapped today — full mapping
  is Phase 2, and until then Fountain/JSON is the lossless format. We say so
  in the UI instead of silently dropping data.
- ProseMirror gives us a superb editing model, but *paginated WYSIWYG* is
  not native to it: we render page breaks as decorations computed by
  `paginate()` on a debounced worker, not by reflowing the DOM. Input stays
  0ms because typing never waits for pagination; breaks settle ~50ms later.

## 1. Phased plan

### Phase 1 — Core editor (must be flawless; nothing else ships first)
- Vite + React 19 + TS strict; Tauri v2 wrapper (same build, FS access).
- ProseMirror schema (§3) + keymap plugin over `src/keymap.ts` (Enter/Tab/
  Shift-Tab table, Cmd/Ctrl+1–7/D, INT./EXT. auto-convert, Auto-(CONT'D),
  SmartType autocomplete for locations/characters/extensions).
- Paginated canvas: pages rendered from `paginate()` output; zoom 50–250%,
  typewriter scroll, paragraph focus, Zen mode, warm-paper/OLED/sepia themes.
- Local-first persistence (§4), autosave 150ms debounce, `.fountain` as the
  on-disk truth for a script + JSON sidecar for metadata.
- Import/export: Fountain ⇄, FDX ⇄, PDF via `PdfLayout` + pdf-lib renderer
  with embedded Courier Prime (full Romanian diacritics).
- **Exit criteria:** golden pagination tests vs. Final Draft exports of 3
  real scripts (incl. dual dialogue + long dialogue splits); FDX round-trip
  through actual Final Draft 13; 120-page script opens <1s, typing latency
  unmeasurable, offline fully functional.

### Phase 2 — First module after core: Shot List + Breakdown *(Fredy's decision, 21 Dec 2026)*
Chosen over corkboard/analytics because it serves directing/pre-production
directly and builds on data the core already has (scenes, eighths, tags).
Core logic is already implemented/tested in `src/breakdown.ts`:
shot-list generation grouped by scene with production numbering (1A/1B…),
size/movement inference from shot elements, master-shot fallback,
breakdown sheets per scene grouped by category with auto-derived cast,
cast/location reports, page-eighths, CSV export (Excel-safe diacritics).
Phase 2 UI work: tagging popover on text selection, shot-list table with
storyboard image attach, breakdown sheet view + PDF/CSV export, scene
inspector (synopsis/colour/props/status).
Also in Phase 2: corkboard (drag-reorder rewrites node order), outline,
character/location bible, snapshots + visual diff, comments, revision mode
(colours, asterisks, locked scene/page numbers, OMITTED), watermark export.

### Phase 3 — Development & collaboration
Beat board (infinite canvas, beat→scene), analytics (dialogue distribution,
action/dialogue ratio, repetition checker, Bechdel/arc visualiser),
TTS table read with per-character voices, real-time collaboration via Yjs
CRDT (the document is Yjs-backed from day one, §4, so this is transport +
presence, not a data-model migration), `.highland`/`.celtx`/`.fadein` import,
reports pack (scene/cast/location/breakdown/shot-list PDFs).

Deliberately deferred and why: collaboration (needs core trust first),
analytics (needs real scripts in the app), TTS (platform voices vary;
Romanian voices are weak — revisit), mobile (Tauri desktop + web first).

## 2. Folder structure

```
screenwriting-app/
  ARCHITECTURE.md  README.md  package.json
  src/                     # ← implemented now, framework-free, tested
    types.ts               # domain model (discriminated-union ScriptNode…)
    keymap.ts              # Enter/Tab state machine, slugline, Auto-CONT'D
    pagination.ts          # line model, orphan/widow, MORE/CONT'D, eighths
    fountain.ts            # Fountain parse/serialize
    fdx.ts                 # Final Draft XML parse/serialize
    pdf.ts                 # deterministic PdfLayout + PdfRenderer interface
    breakdown.ts           # shot list, breakdown sheets, reports, CSV
  tests/                   # node:test, zero dependencies
  examples/                # sample.fountain/.fdx, sample-layout.json, CSVs
  # Phase 1 adds:
  app/                     # Vite React shell
    editor/                # ProseMirror schema, plugins, node views
    components/            # Navigator | Canvas | Inspector (3-pane shell)
    store/                 # Zustand UI state; Yjs document binding
    persistence/           # Dexie (web) / SQLite via Tauri (desktop)
  src-tauri/               # Tauri v2 (Rust): FS, dialogs, print, updater
```

## 3. ProseMirror/Tiptap schema design

One block node per element kind — the schema *is* the format, so invalid
screenplays are unrepresentable:
`doc → (section|synopsis|sceneHeading|action|character|parenthetical|
dialogue|dualDialogue|transition|shot|centered|lyric|pageBreak)+`,
`dualDialogue → (dialogueColumn, dialogueColumn)`,
`dialogueColumn → character parenthetical? dialogue`.
Marks: bold/italic/underline only. Node attrs: `id` (stable, = ScriptNode.id),
`sceneNumber`, `revisionId`, `tagIds`. Non-printing nodes (section/synopsis/
note) render muted and are excluded by `paginate()` unless requested.
Plugins: keymap (thin adapter over `src/keymap.ts` pure functions — the
table is unit-tested without a DOM), input rules (INT./EXT. conversion,
`(V.O.)` extension completion), autocomplete (character/location ranking
from `keymap.ts`), pagination decorations (worker-computed page breaks +
`(MORE)`/`(CONT'D)` ghost lines), revision asterisks.
Conversion boundary: ProseMirror doc ⇄ `ScriptNode[]` is a pure, tested
function; Fountain/FDX/PDF/breakdown all consume `ScriptNode[]` only.
Emphasis is Fountain markup in the interchange model and real marks in PM.

## 4. State & local-first persistence

- **Document:** Yjs `Y.Doc` (one `Y.XmlFragment` mirroring the PM doc via
  y-prosemirror) from day one — undo/redo, offline edits and future CRDT
  collaboration come free; no server required to be useful.
- **UI state:** Zustand (panels, filters, modals, selection, theme) — never
  document content.
- **Storage:** web = Dexie/IndexedDB (Yjs updates + project metadata);
  desktop = SQLite via Tauri + real files on disk. A project is a folder:
  `script.fountain` (human-readable truth) + `project.json` (metadata,
  tags, shots, snapshots index) + `assets/`. Zero lock-in is a feature:
  delete the app, keep the screenplay.
- **Autosave:** 150ms debounce of Yjs updates; snapshots are full
  `ScriptDocument` copies (cheap at screenplay scale) with on-demand diff.

## 5. Pagination & PDF contract

`paginate()` (line model, §0) → `buildPdfLayout()` (points, exact inch
margins per element, page numbers, title page, watermark spec, revision
page colours/asterisks) → `PdfRenderer` (pdf-lib adapter embedding Courier
Prime; Typst is the fallback if pdf-lib text metrics disappoint). The
renderer makes **no** layout decisions — exports are deterministic and the
layout JSON is diffable in tests (`examples/sample-layout.json`).
No PDF library was available offline in this environment, so no sample PDF
is emitted yet; the layout list + renderer interface is the deliverable,
and wiring pdf-lib is a Phase 1 task with a known shape.

## 6. Risks & tradeoffs (summary)

| Risk | Mitigation |
|---|---|
| Pagination ≠ Final Draft in edge cases | Golden-file tests vs real FD exports; tunable metrics; Phase 1 exit gate |
| FDX lossy for notes/revisions/sections | Fountain/JSON lossless; honest UI warnings; full mapping Phase 2 |
| PM paginated WYSIWYG is custom work | Worker pagination + decorations; typing never blocks |
| Yjs+PM binding complexity | y-prosemirror is battle-tested; doc model kept flat (blocks only) |
| Tauri webview differences (Win/macOS/Linux) | Same Vite build; test print/PDF path per OS; web version as fallback |
| Feature creep vs core quality | Phase gates above; Shot List+Breakdown first after core, by decision |

## Appendix A — Tranche 2 core expansion (21 Dec 2026)

- **PDF writer** (`src/pdf-writer.ts`): pure-TS, zero-dep renderer for the
  §5 layout contract — valid PDF 1.7, correct xref (validator included),
  title page, page numbers, rotated transparent watermark (ExtGState),
  revision page colours + asterisks, scene numbers. This supersedes the
  §5 note that no sample PDF exists: `examples/sample.pdf` is generated by
  `examples/make-sample-pdf.mjs` and verified with pdfinfo/pdftotext.
  Diacritics: default base-14 Courier + custom Encoding (glyph names like
  `scommaaccent`) + ToUnicode CMap, so extraction is always correct and
  rendering depends on the viewer's Courier substitute; passing TTF bytes
  embeds the font whole as Type0/CIDFontType2 Identity-H for guaranteed
  glyphs (no subsetting yet — file grows by ~300KB per used style).
  Fountain emphasis markers are stripped for print; per-run bold/italic
  splitting inside a line is a later tranche.
- **FDX extensions** (`src/fdx.ts`): inline notes as `<ScriptNote>`,
  revisions (Paragraph/Text `RevisionID`, coloured runs, `<Revisions>`
  sets), full title-page fields, SmartType character/location lists.
  Unknown attributes are ignored by Final Draft; our round-trip is lossless.
- **Importers** (`src/importers.ts`): `.highland`/`.celtx`/`.fadein` ZIP
  bundles (minimal central-directory ZIP reader, stored+deflate via
  node:zlib), `.txt` fixed-layout heuristic, `.html` class-based import.
  Contract: never throws — malformed input returns warnings + recovery.
- **Pagination golden baselines** (`tests/tranche2.test.ts`): short /
  dialogue-heavy / action-heavy synthetic scripts with page counts and
  break positions derived from standard geometry. These are our baseline
  until real Final Draft 13 exports are available for comparison (§6 risk).

## Appendix B — Collaboration / CRDT design (`src/collab.ts`)

- One Y.Doc per project in the app shell. Script = `Y.XmlFragment`
  mirroring the ProseMirror doc (y-prosemirror), one element per
  ScriptNode kind, attrs `id`/`sceneNumber`/`revisionId`, `Y.XmlText`
  content for character-level merge. Scene metadata, tags, shots, beats
  = `Y.Map`s keyed by stable node id. Comments = `Y.Array` of thread maps
  with nested reply arrays. Presence = Yjs Awareness (ephemeral, never
  persisted): `{ user, color, cursorNodeId, selection, updatedAt }`.
- Offline-first: Yjs updates merge in any order; local store keeps the
  update log + periodic full-state snapshots; transport (websocket /
  WebRTC / file exchange) is pluggable and optional. The `.fountain`
  file remains the human-readable truth on disk.
- Implemented now without the Yjs dependency (pure, tested): stable
  node-id assignment (`clientId-counter`, preserves existing ids so
  comments/tags keep their anchors), deterministic op log with
  (lamport, clientId) ordering, op-log compaction (insert+delete cancel,
  dead updates dropped, last-writer-wins per block), comment-thread merge
  (union by id, resolve = OR), presence pruning. Character-level
  concurrent editing is Yjs's job in the live editor; the op log covers
  snapshot diffs, audit, and the offline-merge fallback.

## Appendix C — P2 core tranche (22 Dec 2026)

- **Font subsetting** (`src/font-subset.ts`): pure-TS glyf TTF subsetter —
  used glyphs + composite-component closure, dense GID remap, rebuilt
  cmap fmt4 / loca (long) / glyf (component indices rewritten) / hmtx /
  head / hhea / maxp / post-3.0, table + whole-font checksums
  (0xB1B0AFBA). Hinting bytecode and GSUB/GPOS dropped (monospace
  screenplay text needs neither). CFF/OTTO and TTC rejected with a clear
  error; pdf-writer falls back to whole-font embedding + warning.
  Embedded fonts carry subset tags (`SCNREG+…`, `SCNBOL+…`, `SCNITA+…`).
- **Stream compression**: all PDF streams FlateDecode via `node:zlib`
  (level 9, only when smaller; `compress: false` opts out). Note:
  `pdf-writer.ts` is therefore Node-side; a browser bundle needs a zlib
  shim or the uncompressed path behind a bundler alias.
- **Result**: `examples/sample.pdf` 622KB → ~15KB (regular subset 8.5KB,
  bold 4.4KB pre-compression), identical `pdftotext` extraction, plus the
  title-page draft date that a Fountain key-mapping bug previously dropped
  (`Draft date:` parsed to `draftdate`, layout read `draftDate` — fixed,
  canonical camelCase everywhere).
- **Per-run emphasis**: `parseEmphasis` (**bold**, *italic*, ***both***,
  _underline_, nesting, `\*` escapes, lone markers literal) drives styled
  runs in the PDF writer with Courier-metric x-advance and stroked
  underlines; emphasis can pull in the bold/italic embedded faces.
  No bold-italic face in the 3-style model: bold wins.
- **FDX**: `<HeaderAndFooter>` (text/alignment/second-page flag),
  `<ElementSettings>` (ParagraphSpec absolute-inch indents/spacing/
  alignment + FontSpec; defaults derived from pagination margins,
  A4-aware), `<PageLayout>` paper size — all round-trip stable, foreign
  FDX settings parse.
- **Pagination goldens extended** (`tests/p2.test.ts`, 46 tests total):
  A4 (58 lines, 57/32-char measure), dual dialogue height = max column
  with sub-kind row roles + column indents in layout, taller-than-page
  dual splits row-wise, revision asterisk at right margin clear of the
  right scene number.
- **Fountain/unicode**: title-page metadata completeness (multi-line
  contact, source, notes), `FADE IN:` opening no longer eaten as
  metadata, forced transition/centered round-trips, Unicode-aware caps
  detection (Polish ŁUKASZ, Czech ŘEHOŘ cues), PL/CZ/HU glyph names for
  the base-14 PDF path, ToUnicode surrogate pairs above the BMP,
  bfchar blocks capped at 100 entries.
- **Remaining limits**: no GSUB/GPOS/hinting in subsets (by design);
  CFF fonts embed whole; bold-italic runs render bold; dual-dialogue
  page splits have no (MORE)/(CONT'D) treatment yet; FDX header/footer
  placeholders (page-number fields) are plain text; pagination still
  awaits real Final Draft golden files (§6).

## Appendix D — P3 core tranche (22 Dec 2026)

Production-depth engine modules, pure and deterministic (no clock reads —
timestamps are caller-supplied), mirroring desktop P3 so the core is the
source of truth. Tests 46 → 92 (`tests/p3-*.test.ts`, +46).

- **Scheduling** (`src/scheduling.ts`): stripboard model — `buildStrips`
  (scenesOf + paginate eighths, speaking cast incl. dual dialogue,
  EN/RO day-night derivation: ZI/NOAPTE/ZORI/AMURG/CONTINUU…),
  `createSchedule` greedy pack by eighths cap with UTC shoot-weekday
  dates, immutable manual ops (assign/move/unschedule/add/remove day,
  banners), day/schedule totals, **DOOD** report (W work / H hold /
  T travel-adjacent / O off + totals), `validateSchedule` (capacity,
  day-after-night/dusk, dawn-after-day, magic-hour DAWN+DUSK conflict,
  location changes/splits, long cast holds, duplicates, unscheduled),
  stripboard + DOOD CSV (RFC 4180 + BOM).
- **Page locking** (`src/page-lock.ts`): `lockPages` snapshots page
  breaks + scene numbers into a serializable state; `applyPageLock`
  anchors each new page to its first surviving locked node — inserted
  pages take A/B suffixes of the preceding locked label (12A, 12B…,
  AA after Z; before page 1: A, B…), overflow of a locked page gets
  the next suffix, a fully deleted locked page is retained as an
  **OMITTED** placeholder; `applySceneNumbers` likewise (2A/2B inserts,
  OMITTED scenes spliced at locked position). Script order assumed
  preserved; relock renumbers, unlock clears.
- **Analytics** (`src/analytics.ts`): unicode word/sentence utils,
  repeated words (EN+RO stopwords) and n-gram phrases, adverb density
  (EN -ly + exceptions, RO list + -mente — heuristic, documented),
  dialogue distribution (mean/median/p90/buckets, per-character share,
  long lines), action/dialogue ratio, scene-length stats from real
  pagination, runtime estimate (1 page ≈ 1 min, dialogue at 150 wpm),
  sentence-length readability (no Flesch — EN syllable formula misleads
  on Romanian), **Bechdel** from structured scene data (two named
  women, adjacent-turn conversation evidence, topic criterion
  manual-only → `passes: 'unknown'` when unassessed, never auto-judged),
  presence grid + character arc (cumulative words, absence gaps).
- **DOCX/RTF** (`src/docx.ts`, `src/rtf.ts`): pure OOXML writer —
  own CRC32 + ZIP (local/central/EOCD, UTF-8 flag, fixed 1980
  timestamp, deflate-when-smaller, deterministic bytes), Courier New
  12pt styles with element indents in twips derived from pagination
  margins, title page, PAGE-field header (title page unnumbered),
  emphasis runs, borderless dual-dialogue tables, scene numbers at
  both margins (right via tab stop); `validateDocx` structural check
  (directory + per-entry CRC + required parts). RTF shares the layout
  model: pure-ASCII output, `\uN?` signed-16-bit escapes (ș/ț exact),
  stylesheet + direct formatting, `\chpgn` header. Verified: LibreOffice
  opens both, diacritics intact. Examples: `examples/sample.docx`
  (3.6KB), `sample.rtf`, `sample-schedule.csv`, `sample-dood.csv`,
  regenerated by `examples/make-p3-samples.mjs`.
- **Track changes** (`src/track-changes.ts`): block-level ops
  (insert/delete/replace, author/time/status), `diffNodes` via LCS on
  node ids (moved block = delete+insert), immutable accept/reject
  single+all, `previewClean` / `applyAccepted` / original views with
  conflict skipping reported (never thrown), markup Fountain
  serialization (`[[+ … +]]` / `[[- … -]]` + counts header) and clean
  Fountain round-trip.
- **Threads** (`src/threads.ts`): story thread/arc model — immutable
  scene assignment, presence-vector timeline, coverage %, gap analysis
  (longest/avg/leading/trailing), uncovered + multi-thread scenes,
  pairwise overlap matrix, validation, CSV.
- **Remaining limits**: scheduling cast is speaking-only (extras/tags
  join via `extraCast`); DOOD travel only inside the schedule span;
  page-lock anchoring assumes order preservation; adverb/Bechdel-topic/
  sentence heuristics as documented; DOCX validation is structural, not
  XSD; RTF dual tables may linearise in weak readers (text preserved);
  no watermark in DOCX/RTF yet.

## Appendix E — P4 core tranche (22 Dec 2026)

Platform/production-completion engine modules, pure and deterministic,
zero new dependencies. Tests 92 → 132 (`tests/p4-*.test.ts`, +40).
Code signing and hosted services (cloud accounts, update hosting,
real-time transport servers) are out of scope for the core: these
modules are the logic those services would call.

- **Templates** (`src/templates.ts`): 7 definitions — feature, short,
  TV hour, TV half-hour, sitcom multi-cam (double-spaced, 30
  lines/page, wider dialogue), stage (centered cues, full-width
  dialogue), comic (PAGE→sceneHeading, PANEL→shot, caption/SFX→
  centered). Each carries element formatting (margin widths mirroring
  `pagination.ts` MARGINS), page/runtime targets, structure beats,
  starter nodes, title-page defaults; `instantiateTemplate` returns
  fresh copies with deterministic ids.
- **Budget** (`src/budget.ts`): accounts by category
  (above/below-line, post, other), qty×rate items, per-item or default
  fringe %, contingency on subtotal+fringe, topsheet rollup that foots
  exactly (2dp rounding at rollup boundaries), currency conversion
  (rates = base units per 1 foreign; missing rate throws, never a
  silent 1:1), `suggestBudgetItems` from schedule/cast/locations
  (DOOD-style cast work days, per-location days; placeholder rate card,
  every line labelled auto-suggested), BOM+RFC4180 CSV topsheet+detail.
- **Call sheets** (`src/callsheet.ts`): build from a `ShootingDay`
  (cast calls auto-derived from strips when omitted), print-ready
  standalone HTML (inline CSS, @media print, every user string
  escaped) + plain-text rendering, banners interleaved, eighths total.
- **Collab sync** (`src/collab-sync.ts`): convergent block-level
  protocol extending `collab.ts` — insert/update/delete/move ops with
  (lamport, clientId, opId) stamps, predecessor anchors (`afterId`,
  RGA-style sibling order), tombstones, per-block last-writer-wins,
  delete-vs-update by stamp, JSON-serializable replica state and
  hello/snapshot/ops/presence messages with version-vector catch-up.
  Convergence proven over shuffled arrival orders. Limit: whole-block
  LWW (concurrent same-block edits lose one writer); character-level
  merging remains Yjs's job in the live editor. Op log compaction is
  future work; snapshots are the seam.
- **Folder sync** (`src/sync-folder.ts`): sha256 content hashes,
  classification (clean / local-only / remote-only / changed-side /
  conflict / deletions) against an optional base manifest — without a
  base, differing hashes are always a conflict, mtime never picks a
  winner; manifest build/parse with root-hash verification; action
  plan (upload/download/delete/conflict). Pure logic: no filesystem
  walking, no rename detection.
- **i18n** (`src/i18n.ts`): EN/RO catalogs, 89 keys, identical key
  sets enforced by type + test, `{param}` interpolation, en fallback,
  Intl number/date formatting. Romanian with proper diacritics.
- **Updates** (`src/update.ts`): strict semver parse/compare
  (prerelease precedence), update-feed parsing that throws on any
  structural invalidity (nothing silently skipped), stable/beta
  channel selection, per-platform download URL, mandatory flag below
  `minSupportedVersion`. No fetching or signature verification here —
  feed authenticity (HTTPS/signing) is the shell's concern.
- Examples: `examples/sample-budget.csv` (suggested from the sample
  schedule + manual above-line account; grand total €28,853 at
  placeholder rates), `sample-callsheet.html` / `.txt`, regenerated
  by `examples/make-p4-samples.mjs`.

## Appendix F — P5 fidelity fixes, core (22 Dec 2026)

Evidence: `fidelity/COMPARISON.md` + `SPEC-SOURCES.md`, samples in
`fidelity/samples/` (9 FDX). Tests 132 → 141 (`tests/fidelity.test.ts`).

- **FDX importer (the #1 risk, fixed)**: genuine FD files put body
  `<Content>` first and `<TitlePage>` later; the old parser took the last
  `<Content>` (sample-02 → 0 nodes, sample-03 → 48 empty action, title
  misread from body). Now TitlePage/HeaderAndFooter are extracted by
  scope, first remaining `<Content>` is the body, untyped
  `<Paragraph><DualDialogue>` (FD v1) and bare `<DualDialogue>` parse,
  namespaces/CDATA/single-quoted attrs/self-closing tags/hex entities
  tolerated, SceneProperties captured, foreign title pages mapped
  heuristically (title/[credit]/author/copyright/date/contact), and
  per-file `<ElementSettings Type="…">` honoured by pagination/PDF
  (rsdoiel template: dialogue 36ch, shot SpaceBefore 12). Every sample
  parses to sane nodes and round-trips kinds+texts.
- **Geometry = FD defaults** (SPEC-SOURCES §2a), replacing marketing-guide
  figures: character 3.50–7.25 (37ch), parenthetical 3.00–5.50 (25ch,
  first line 2.90/26ch via FirstIndent −0.10), transition ends 7.10,
  shot SpaceBefore 24pt, scene numbers 0.75/7.38, revision asterisk
  7.75, page number ends 7.25. Action/dialogue unchanged (already FD).
  DOCX/RTF/templates derive from the same margins.
- **A4**: fixed 60ch text width (right margin absorbs narrowing), 58
  lines/page.
- **FDX exporter = FD shape**, FD element order: Content,
  HeaderAndFooter, full PageLayout, one `<ElementSettings Type="…">`
  per element (FontSpec/ParagraphSpec/Behavior, incl. General/Cast
  List), TitlePage, SmartType text lists, MoresAndContinueds,
  LockedPages, Revisions (Location=7.75, 16-bit colours, FD page
  tints), SceneNumberOptions. Version="3" (matches genuine samples).
  Pre-P5 exports still parse. Structural diff vs rsdoiel-sample-02 in
  tests (ElementSettings type order identical).
- **Revision cycle**: + Tan, then 2nd White…2nd Tan (`REVISION_CYCLE`,
  `tan`/`white2`… in `RevisionColor`, PDF tints, FDX names).
- **Lines-per-page 54/58 remains an assumption** (documented in
  `pagination.ts`): guide consensus + rsdoiel SceneProperties
  Length=2/8 matches our model on samples 01–03 (regression-tested),
  but FD margin/leading arithmetic does not prove it. Closing the gate
  still needs a matched real FD12/13 FDX+PDF pair (default template;
  ideally also dual dialogue + scene numbers + one Blue revision +
  long speech crossing a page; A4 pair; and our sample.fdx opened and
  re-saved in real FD).

## Appendix F — Director differentiator (core engine)

Fredy's direction: writer apps stop at the text; Scenarist's centre is
script → shots → storyboard → schedule → budget → call sheet. This
tranche adds the director brain as pure, tested core modules (desktop UI
is a shell over them):

- **`src/coverage.ts`** — coverage planner. Per scene: master/wide,
  single per speaking character, reaction shot (≥2 speakers), insert per
  tagged prop, establishing for first-seen locations. Gaps carry severity
  + a concrete accept-able suggested shot (`suggestedShotToShot` assigns
  the next production letter). Scene score 0–100 (weights renormalized
  over applicable checks), film score weighted by scene word count.
  Subject matching is diacritic-insensitive name-in-description; it does
  not stem ("ceas de buzunar" ≠ shot naming "CEASUL"), documented.
- **`src/script-doctor.ts`** — director-POV analysis, **local rule-based
  heuristics, no external LLM** (labelled in code, report header, and
  `methodNote`). Ten checks EN+RO: scene turn/function, expository
  dialogue ratio + info-dump markers, show-don't-tell emotion statements,
  on-the-nose lines, character disappearance gaps, scene-length
  outliers, location/INT monotony, act checkpoints vs template beats,
  opening/closing image, protagonist agency, slugline hygiene. Every
  finding quotes evidence and gives a concrete suggestion; thresholds are
  exported constants, overridable. A true LLM script doctor needs a
  hosted/API model with the script leaving the machine — that is a
  product/privacy decision, not a core-engine default; the local engine
  is the offline, private, deterministic floor.
- **`src/continuity.ts`** — props/wardrobe/makeup/character timelines
  from breakdown tags + manual state annotations; warnings for
  unexplained state changes, reappearance after absence, character in
  two locations across a CONTINUOUS/MOMENTS LATER chain (EN+RO:
  CONTINUU, PUȚIN MAI TÂRZIU…), and DAY↔NIGHT flips inside a chain.
  Untracked props vanishing is normal and stays silent.
- **`src/table-read.ts`** — voice assignment model (distinct pitch/rate
  per character + narrator, overrides respected), reading queue with
  timing estimates (dialogue/action WPM, beat/scene pauses), TXT reading
  script with cues and scene timestamps. Playback/TTS itself is desktop.
- **`src/production-package.ts`** — festival/CNC/sales dossier model:
  profile-specific required items, completeness % over required items,
  validation warnings (contact, logline/synopsis length, runtime,
  budget-without-total, festival script without PDF), index rendering
  Markdown + standalone escaped HTML. File bundling is desktop's job.

Examples: `examples/sample-coverage.md` (film score 46.3/100 on the
2-scene sample — singles/reaction/insert gaps with suggested shots) and
`examples/sample-script-doctor.md` (0 findings on the tiny sample,
honestly reported as "no heuristic fired"), regenerated by
`examples/make-director-samples.mjs`.

## Appendix G — v1.8.0 writing-starter (core)

Pure, deterministic, zero-dep modules so a blank project is never a blank
page; desktop UI is a shell over them. Tests: `tests/writing-starter.test.ts`.

- **`src/writing-starter.ts`** — 48-snippet catalog (shots / dialogue /
  transitions / structures; EN+RO labels, `{{placeholder}}` blocks with
  valid `ElementKind`s, caret placeholder index). `insertSnippet(nodes,
  atIndex, id|snippet, values?)` splices fresh nodes (input untouched,
  deterministic unique ids), substitutes values, leaves unfilled
  placeholders literal, and returns the caret/selection to apply.
  `validateSnippet`/`createCustomSnippet` for user snippets (never-throws
  validator listing every problem). `buildSlugline` (INT/EXT/INT-EXT,
  sublocation, canonical times EN DAY… / RO ZI/NOAPTE/ZORI/AMURG/
  CONTINUU/MAI TÂRZIU/PUȚIN MAI TÂRZIU — all round-trip through
  `parseSlugline`). Character-extension helpers: add/swap/remove
  CONT'D/V.O./O.S. on cue text or node (text + `extension` field in sync).
- **`src/shot-templates.ts`** — 6 preset coverage packages
  (dialogue-coverage: master + OTS pair + single per speaker + reaction,
  cast-dependent; action-sequence; establishing; insert-set, one insert
  per prop; interview; music-video). `applyShotTemplate` returns planned
  `Shot`s (production numbering from `startIndex`, lens, setup group,
  estimated setup/shoot minutes, prev/next chain), storyboard card specs
  with the `'{{code}}'` placeholder (board assigns C1, C2, …) and the
  consecutive arrow chain pairs. Descriptions name their subjects so
  `coverage.ts` scores the result directly. User templates:
  `templateFromShots` + serialize/parse/validate round-trip.
- **`src/example-project.ts`** — `buildExampleProject()`: "The Last Tram",
  a complete deterministic demo (7 scenes EN with Romanian diacritics,
  beats, 44 shots, board cards C1–C44 with arrows, breakdown tags, 2-day
  schedule, RON budget). Coverage 97.9/100 with exactly one deliberate
  gap (scene 4 reaction) so the planner has something honest to show.
  `validateExampleProject` cross-checks every reference (ids, scene/node/
  shot/card/arrow/beat/tag/schedule/budget) and reports stats + coverage.
  Examples: `examples/example-project.json`, `examples/snippet-catalog.md`
  (regenerated by `examples/make-writing-starter-samples.mjs`).
- **Advanced shot fields** (`types.ts` `Shot`, all optional/backward
  compatible): `status` planned|shot|approved|omit, `takes`,
  `circledTake`, `takeNotes`, `continuityNote`, `prevShotId`/`nextShotId`,
  `setupGroup`, `estSetupMin`/`estShootMin`. Helpers in `breakdown.ts`:
  `shotTotals` (scene/day/setup-group minutes; omit excluded, missing
  estimates counted, day buckets in schedule order), `filterShots`
  (status/scene/group; absent status = planned), and `shotListCsv`
  extended with the advanced columns **appended** after the original ten
  so existing CSV consumers keep working.
