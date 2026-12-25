# Scenarist 2.4.13 — Windows / Linux / macOS program

![Scenarist logo](app/assets/logo.svg)

**New in 2.3.2:** storyboard shot-size/movement dropdowns fixed (attribute collision re-rendered the board on click, closing the menu) + exhaustive interaction audit of every control. **Previously 2.3.1:** UI bug-fix pass (200% zoom/narrow chrome reflow, scrollable menus, Write strip captions, launcher long-title truncation, beat board fit). **Previously 2.3.0:** Export Storyboard — one explicit flow (board ⋮ menu, Produce, Ctrl+K): PDF print-ready frame grid, PNG contact sheet, standalone HTML (embedded images), CSV/JSON with every field; scope current board / all boards / selected scenes; A4/Letter, landscape/portrait, 2/3/4 frames per row, caption toggles (code, description, shot size, lens, scene, arrow order); frames follow the arrow chain. **Previously 2.2.1:** deep bug-fix pass round 2 (collab order convergence, pagination char loss, parser DoS, IPC/security hardening, 60+ bugs with regression tests). **Previously 2.2.0:** intensive bug-fix pass (data-loss/security first: FDX save format, sync validation, zip-bomb caps, collab hardening, atomic writes) + new hand-authored vector logo (flat film-strip S, SVG primary; old raster kept as legacy).

**New in 2.1.0:** storyboard frame strip at the bottom of the Write tab, like the hybrid mockup — frame cards with thumbnails, code/size/duration, Scene/All toggle (current-scene frames first), + Add frame, click jumps to scene, double-click opens board focused, collapsible (chevron / Ctrl+Shift+J / Ctrl+K), resizable, hidden in Zen, live sync, EN/RO. Every scene you write also auto-appears as a card on the storyboard board (slugline title updates live, orphan-safe on scene delete, toggle in Settings).

**New in 2.0.1:** visual defect fixes only — Produce stats line no longer clips at 1280px (EN/RO, all themes; subnav icons yield, full stats in tooltip), example project frames show neutral code+shot-size placeholders instead of the logo, dirty state now reads "Unsaved to file" with an autosave explanation, screenshot harness verifies launcher captures. No redesign, no function removed.

**New in 2.0.0:** redesigned UI — hybrid of Linear-minimal light and director-cinematic dark (chosen by Fredy from mockups): precise typography, hairline borders, generous whitespace, one burnt-orange accent, warm-white screenplay page in every theme, act-grouped scene navigator with progress, shot-list frame thumbnails plus a storyboard strip in Produce, calm launcher. No function removed.

**New in 1.9.1:** modern themed scrollbars everywhere, every view decluttered with progressive disclosure (secondary controls fold away until needed), and a 7-step first-open tutorial with spotlight on the real UI — replay anytime from the ⋮ menu, Ctrl+K palette, or Settings.

**New in 1.9.0:** project launcher — the app opens at a Resolve-style
project library (original layout/branding): poster cards (first
storyboard reference image, else a generated title card with the logo),
scenes/pages/shots/coverage stats, format badges, search + sort
(recent/name), grid/list toggle, New Project template picker
(feature/short/TV/stage/comic/example/blank), Open/Import, duplicate,
rename, delete, info, example project pinned, Continue fast path.
Returning home preserves unsaved work into the library. Brief splash
with the exact logo. Windows installer is branded (welcome/finish
pages, logo icon/shortcuts/uninstaller, Launch Scenarist checkbox).

**New in 1.8.0:** writing starter — **Ctrl+Shift+Space** (or `/` in an
empty paragraph, or Ctrl+K) opens 54 searchable snippets (shots, dialogue,
transitions, structures; EN/RO labels, English conventions inserted,
placeholder selected, one Undo removes it), custom snippets you create
yourself, a slugline builder (locations from your script; RO times like
NOAPTE become NIGHT) and CONT'D/V.O./O.S. toggles on character cues.
Shot templates (dialogue coverage, action, establishing, insert set,
interview, music video) apply to a scene and can create storyboard cards
with chained arrows; save your own from selected shots. **Open example
project** on the start screen loads "The Last Reel", a complete short
film (7 scenes, beats, 32 shots, C1-C8 board, breakdown, 2-day schedule,
budget) as an editable copy with reset. The shot list is now advanced:
status (planned/shot/approved/omit), takes + circled take, take and
continuity notes, prev/next links, setup grouping, estimated minutes
with scene/day totals in the schedule, filters and extended CSV.
Storyboard cards are smaller (S/M/L, S default) with elegant thin muted
arrows anchored exactly on card edges; handles appear on hover only.
The logo is the first Scenarist artwork used as-is (converted/resized
only, never redrawn).

**New in 1.7.0:** storyboard whiteboard — frame cards named C1, C2, … on a
pan/zoom board, reference images (upload / drag-drop / paste), arrows dragged
from card to card with labels (Cut / Match cut / …), multiple boards,
shot-list sync both ways, PNG/print/PDF export, board PNG inside the
production package. Plus the Scenarist logo (S as an orange film strip) as
app icon everywhere.

Screenwriting & pre-production: editor with strict screenplay formatting and
visual page-by-page pagination, Shot List + Breakdown, Beat Board, Schedule
(stripboard), Corkboard, Outline, Character/Location Bible, Scratchpad,
Storyboard, Analytics, revision mode with page/scene-number locking,
snapshots with visual diff. English UI by default, full Romanian UI toggle (Settings popover / View > Language / Ctrl+K); Romanian diacritics fully supported.

Build all platforms with `bash desktop/package-all.sh` (or `win|linux|mac`
for one). Outputs land in `dist/`. Electron 35.7.5 is pinned and cached in
`desktop/.cache/`.

## Run it — Windows (portable zip or installer)
1. Download **Scenarist-Windows-x64.zip**, right-click → **Extract All**
   (extract the whole folder; do not run from inside the zip).
2. Open the folder and double-click **Scenarist.exe**.
3. **SmartScreen warning** ("Windows protected your PC"): the program is not
   code-signed (signing costs money/year). Click **More info → Run anyway**.
   This is the standard warning for independent programs.
4. A sample screenplay is loaded on first run so you can test immediately.
   **File → New Screenplay** clears it.

Or run **Scenarist-Setup-x64.exe**: it installs per-user (no admin,
`%LOCALAPPDATA%\Programs\Scenarist` by default), adds Start Menu +
Desktop shortcuts, an uninstaller, and double-click opening for
`.scenarist` projects (the portable zip has none of those). Running a
newer installer over an existing install updates it in place;
projects/settings live in `%APPDATA%\Scenarist`, outside the install
folder, and survive update and uninstall. In-app updates download
the installer from GitHub Releases, verify its sha256 against
`update.json`, install silently (`/S /D=<target>`) and relaunch the
new copy; from the portable zip that means converting to the
per-user install.

## Run it — Linux x64
1. `tar -xzf Scenarist-Linux-x64.tar.gz`
2. `./Scenarist-Linux-x64/Scenarist` (keep the folder together — the binary
   needs its sibling files). No AppImage/.deb yet; unsigned portable folder.
3. On a minimal system you may need the usual Electron runtime libraries
   (GTK 3, NSS, ALSA) from your distro, or try `./Scenarist --no-sandbox`.

## Run it — macOS (universal / arm64 / x64)
1. Unzip **Scenarist-macOS-universal.zip** (Apple Silicon + Intel in one app),
or **Scenarist-macOS-arm64.zip** on Apple Silicon (M1/M2/M3/M4, native,
no Rosetta), or **Scenarist-macOS-x64.zip** on an Intel Mac, optionally drag **Scenarist.app** to
   Applications.
2. **Right-click → Open** the first time: Gatekeeper blocks unsigned apps
   on a plain double-click. If still blocked: System Settings → Privacy &
   Security → **Open Anyway**.
3. arm64/universal builds are native on Apple Silicon — no Rosetta, and
   no "component will not work in a future macOS" warning. The x64
   build is for Intel Macs only.

## Files: where your script lives
- **Save (Ctrl/Cmd+S)** writes a **.fountain** file — the open screenplay
  standard, readable by Final Draft, Fade In, Highland, etc.
- **Export PDF (Ctrl/Cmd+E)** saves a real **.pdf** file: US Letter or A4,
  Courier margins, title page, page numbers, optional header text and
  watermark (Inspector → Document). Locked pages, revision tints, margin
  comments, index cards, storyboard and stripboard print with backgrounds
  when the export asks for them.
- **File → Export Word (.docx)** and **Export RTF (.rtf)** for sharing with
  people who live in Word. **Print Index Cards / Print Storyboard /
  Print Schedule** are in the File menu too.
- **File → Save Project Backup (.json)** saves everything including shot
  list, breakdown, beats, schedule, snapshots and revision state. Use it as
  your project file if you use those modules; Fountain carries the script.
- **Open (Ctrl/Cmd+O)** reads .fountain, .fdx (Final Draft), .txt, .json,
  .highland, .celtx, .fadein, .html.
- Autosave keeps your last session locally and recovers it on reopen,
  including unsaved changes. Recent files are under File → Open Recent.

## Writing (keyboard)
- **Enter** = next logical element · **Tab / Shift+Tab** = change element
- **Ctrl+1-7** = slugline / action / character / parenthetical / dialogue /
  transition / shot · **Ctrl+D** = dual dialogue toggle
- Type **INT.** or **EXT.** in an action paragraph → becomes a slugline
- Suggestions for characters/locations/transitions come from your script (arrows + Enter)
- **Ctrl+Shift+Space** or `/` in an empty paragraph = writing starter snippets
- **Ctrl+F** find & replace (regex + case toggles) · **Ctrl+Z** undo ·
  **Ctrl+Shift+F** Zen · **Ctrl+Shift+G** paragraph focus ·
  **Ctrl+Shift+B** move block to Scratchpad · **F1** all shortcuts
- **Ctrl+Alt+1-8** switch views (Editor, Corkboard, Shot List + Breakdown,
  Analytics, Bible, Scratchpad, Beat Board, Schedule).
- Inline notes like `[[fix this]]` never appear in print/PDF.
- Pages are real sheets: sluglines/cues never orphan at a page bottom, long
  dialogue splits with (MORE) / NAME (CONT'D). Page size, auto (CONT'D),
  typewriter scrolling, watermark, header and page-number style live in
  Inspector → Document. Custom spellcheck dictionary is there too.

## Production modules
Shot List (advanced: status/takes/circled/continuity/setup/estimates,
templates, filters, extended CSV export),
Breakdown tagging per scene (CSV export), **Beat Board** (Ctrl+Alt+7),
**Schedule / stripboard** (Ctrl+Alt+8, INT/EXT × DAY/NIGHT strip colours),
Corkboard drag-reorder, Outline with inline synopses, Character/Location
Bible (auto-created, extract-dialogue for rehearsals), Scratchpad/boneyard,
Analytics with character scene-presence grid + reports, revision mode with
the standard color cycle and margin asterisks, **Lock Pages** and
**Lock Scene Numbers** (Production menu), snapshots with side-by-side
visual diff, title page editor, storyboard frames with picked images
(max 8 MB each). FDX export/import covers dual dialogue, notes, revisions.

## Known limits (honest)
- Editor pagination is a line model (54 lines Letter / 58 A4) rendered as
  discrete pages; it has not yet been verified line-for-line against real
  Final Draft exports (golden files) — that comparison is still open. PDF
  uses Chromium's print engine with exact Courier margins.
- Collaboration is LAN-only (host/join with an IP:port code, block-level
  ops, presence); there is no internet relay, account system or auth —
  do not expose the session port publicly. Cloud sync is folder-based
  (your Drive/Dropbox/OneDrive local folder + conflict detection);
  there is no OAuth integration. Mobile is an installable PWA companion
  (dist/Scenarist-Mobile-PWA.zip), not a native store app.
  See FEATURE-PARITY.md for the full Have/Partial/Missing matrix.
- ~100+ MB per platform because it bundles Chromium (Electron).
  A **Tauri scaffold** lives in `desktop/src-tauri/` (same frontend,
  build instructions + API shim guide) but is **uncompiled**: there is
  no Rust toolchain on the build VM (checked: no `rustc`/`cargo`) and
  it was deliberately not installed. First compile must happen on a
  machine with Rust + Tauri CLI; expect shim work for Electron-only
  APIs (PDF export, sync, collaboration) listed in src-tauri/README.md.
- Unsigned on all platforms → SmartScreen warning on first launch of
  each downloaded Windows build (a new release can warn again),
  Gatekeeper right-click-Open on macOS.
- The Windows build still awaits its first real run on Fredy's PC; the
  Linux/macOS builds are assembled and file-type-verified on the build VM
  but not yet launched on real Linux/macOS desktops.

## New in 1.5.0 (director workflow)
- **Coverage** (Produce): film + per-scene coverage score against your shot
  list — master, singles per speaker, reaction, prop inserts, establishing.
  Gaps carry severity and a concrete suggested shot; Accept adds it to the
  shot list, Dismiss persists. Name subjects in shot descriptions.
- **Script Doctor** (Analyze): director-POV findings grouped by severity,
  each quoting its evidence with a suggestion; click jumps to the block.
  Local rule-based heuristics — no external LLM — labelled as such;
  thresholds live in the settings popover.
- **Table Read** (Analyze / overflow): narrator + per-character voices
  (system voices, pitch/rate sliders), play/pause/stop with current-line
  highlight, timing estimate, reading-script TXT export. Voice quality
  depends on your OS voices.
- **Continuity** (Produce): prop/wardrobe/character timelines from
  breakdown tags + your state annotations, warnings with scene jumps.
- **Production Package** (Produce / overflow): festival/CNC/sales profiles,
  completeness %, fields editor, validation warnings, index MD/HTML and a
  zip bundle (script PDF + Fountain + FDX + CSVs).
- Workflow line quietly shows coverage score + doctor findings; Ctrl+K
  reaches every new view/action. Desktop tests 136/136, core 196/196.

## New in 1.4.0 (QA hardening)
- Adversarial QA pass: undo-after-Enter text loss, orphan dual dialogue
  missing from print, quadratic note-parsing hang, corrupt lock-total hang,
  non-convergent LAN collab, unauthenticated collab disclosure (now host
  Allow/Deny approval + session code token + peer cap/rate limit), XSS via
  shot images/ids/colors into the PDF window (now CSP + no-JS + no network),
  RO i18n one-way/corruption, sync hash loop, recovery backup never read,
  Fountain kind-safety round-trip, emphasis rendering in print/DOCX/RTF/FDX,
  budget credit lines, CSV injection hardening, update HTTPS + size cap +
  optional SHA-256. Desktop tests 110/110, core 149/149.

## New in 1.3.2 (UI declutter)
- The page is the product: top bar is now document title + dirty dot, four
  modes (**Write / Plan / Produce / Analyze**), save state, Export PDF and a
  single overflow menu (was 11 tabs + 19 tool buttons). Sub-views live in a
  slim secondary nav outside Write; Esc returns to the editor.
- **Ctrl+K command palette**: fuzzy search over every action, view and
  setting — the power-user path that replaces visible buttons.
- Inspector hidden by default (Ctrl+I), scene navigator collapses to a
  number rail (Ctrl+B, persisted), element type in the status bar with a
  floating element/format picker on text selection (or Ctrl+.),
  theme/zoom/language/focus/typewriter in one settings popover.
- Hairline borders, whitespace, one accent; dark/light/sepia re-checked.
  No feature removed — progressive disclosure only (parity unchanged).

## New in 1.3.1 (P5 — Final Draft fidelity + polish)
- **FD-default geometry** everywhere (editor, PDF, DOCX/RTF, FDX): character
  cue 3.50-7.25in, parenthetical 3.00-5.50in (first line 2.90in), transition
  right edge 7.10in, shot space-before 2 lines, revision asterisk at 7.75in,
  scene numbers at 0.75/7.38in, page number ending 7.25in, A4 fixed 60-char
  measure at 58 lines.
- **Genuine Final Draft .fdx import fixed**: body Content first / TitlePage
  later scoping, namespaces, CDATA, hex entities, untyped dual dialogue —
  regression-tested against a real-world sample corpus. FDX export is now
  FD-shaped (Content first, full PageLayout/ElementSettings,
  MoresAndContinueds, LockedPages, SceneNumberOptions, Version="3").
- **Revision cycle** completed: …Cherry, Tan, then 2nd White … 2nd Tan.
- **Polish**: empty states with next actions, accessibility (tab keyboard
  navigation, aria labels/live regions, focus rings, reduced motion),
  contrast fixes in all themes, first-run welcome card, clearer EN+RO error
  messages, typing no longer triggers needless repagination rebuilds.
- Still open: line-for-line verification needs a real Final Draft 12/13
  FDX+PDF pair; builds are unsigned (SmartScreen/Gatekeeper warnings).

## New in 1.3.0 (P4)
- **Templates**: File > New from Template — Feature, Short, TV Hour,
  TV Half-Hour, Sitcom Multi-Cam, Stage Play, Comic Book. Each seeds
  act structure, sample opening, title-page defaults and documented
  format widths/lines-per-page (sitcom double-spaced, stage centred cue,
  comic page/panel headings).
- **Romanian UI**: EN/RO toggle in the toolbar or View > Language,
  persisted; English remains the default.
- **Budget** tab: above/below-the-line accounts, qty x rate,
  RON/EUR/USD with editable rates (rates are RON per 1 unit), topsheet,
  auto-suggest from cast/locations/shooting days, CSV + PDF.
- **Call Sheets** tab: per shooting day from Schedule — scenes/eighths,
  cast and crew call times, location, weather, nearest hospital,
  emergency contact, notes; PDF/print; saved per day in the project.
- **Sync** button: pick your Google Drive / Dropbox / OneDrive local
  folder; Scenarist writes `<title>.scenarist.json` there on Sync now
  and on an interval, detects external changes by content hash, and
  prompts on conflict (keep mine / save a conflict copy / load theirs).
  File > Export/Import Sync Package moves a .zip by hand.
- **Collab** button: host a LAN session (you get an IP:port code) or
  join with a code. Block edits, presence names/colours and the full
  script state sync in real time on your local network.
- **Auto-update**: Help > Check for Updates. Configure a feed URL
  (JSON `{version,url,notes}`, see `update-feed.example.json`) in the
  update dialog; when a newer version exists the installer downloads
  to your Downloads folder for you to run. No feed is hosted yet, so
  with no URL configured it says so honestly.
- **Mobile PWA**: `Scenarist-Mobile-PWA.zip` — unzip, host the folder
  anywhere static (or open locally), Add to Home Screen. Offline
  editor companion with Fountain import/export and PDF print.

## Code signing (the one Missing item)
Windows SmartScreen and macOS Gatekeeper warn because builds are
unsigned. Removing the warnings requires a paid code-signing
certificate tied to a verified identity — this cannot be faked or
done without Fredy's purchase and identity documents:
- Windows OV certificate: roughly EUR 200-400/year from a CA
  (e.g. Sectigo/DigiCert resellers); SmartScreen reputation builds
  over downloads/time. EV certificate: roughly EUR 300-600/year,
  usually on a hardware token, faster SmartScreen trust.
  Then sign with `signtool sign /fd SHA256 /tr <timestamp-url> ...`
  on Scenarist.exe and the NSIS installer in the packaging step.
- macOS: Apple Developer Program (USD 99/year) for a Developer ID
  certificate, then `codesign` + notarization (`notarytool`) and
  stapling. Without it, right-click > Open remains the flow.
Until then: Windows More info > Run anyway; macOS right-click > Open.
