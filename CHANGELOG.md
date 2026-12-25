# Changelog

## 2.4.13

- **Native macOS Apple Silicon + universal builds**: macOS now ships
  `Scenarist-macOS-arm64.zip` (native M1/M2/M3/M4, no Rosetta),
  `Scenarist-macOS-universal.zip` (one app for Apple Silicon + Intel) and
  `Scenarist-macOS-x64.zip` (Intel). The previous x64-only build ran under
  Rosetta on Apple Silicon and macOS warned that component will not work
  in a future macOS version (28); the arm64/universal builds remove that.

## 2.4.12

- **Storyboard arrows finished**: drag preview is a thin elegant curve routed around the source card (no ghost-card loop), cleanup on drop/cancel/Escape/pointer-cancel/blur/context-menu, Escape no longer leaves Storyboard, drop hit-test works even where an existing arrow covers the target card, smooth card/handle/pill transitions with reduced-motion respect, clean two-line description clamp and meta (OTS/Dolly/35mm) always fits.

## 2.4.11

- **Total bug hunt, zero tolerance** (17 specialized agents, ~120 distinct
  confirmed findings, independent re-attack + verification): update IPC can
  no longer execute a self-attested-hash download; project switching, library
  saves, collab join/drop and corrupt imports can no longer silently overwrite
  or discard work; quota slimming no longer deletes snapshots/images silently;
  undo no longer eats typed text; quadratic import hangs and collab stack
  overflow fixed; Fountain scene numbers/boneyard preserved; coverage ignores
  omitted shots; deleted board cards stay deleted; Romanian topbar overflow
  fixed at 900px. 59 new regression tests (810 total, 809 pass + 1 skip),
  measured coverage core 98.82% lines / desktop logic 97.30% lines, real
  Windows CI UI test green at all DPI levels.

## 2.4.10

- **Headed Windows-simulation QA** (real shown window, DPI 100/125/150%,
  Windows sizes, real mouse/keyboard, visually inspected screenshots):
  storyboard arrow labels no longer cover card text (transition arrows run
  last-card-of-scene to first-of-next, labels placed in card-free spots);
  toast no longer covers Write strip captions; strip resize drag works at
  centre; element picker no longer leaks across views; Script blocks show
  correct kind labels (section/centered/lyric/synopsis); custom accent hex
  applies live; board meta selects no longer truncate values.
- **Installer/update simulation fixes**: `/D=` as first argument honoured
  (wizard fallback), trailing-slash registry paths, downgrade guard,
  directory page only skipped when the install exists, `.scenarist`
  OpenWithProgids association, feed version/URL validation, silent update
  refuses non-exe installers, CI rebuilds installer after metadata patch,
  `update.json` generated from the built installer.

## 2.4.9

- **Intensive bug-fix + QA pass (36 bugs found and fixed)**: Reset example
  can no longer replace an unsaved project without asking; Script blocks
  edits are undoable and mark the project dirty; Corkboard Alt+Down and
  drop-after-last work; Call Sheets typed values survive crew add/delete,
  day switch and PDF export; undo now covers budget/snapshot/bible/thread/
  dictionary/arc/Bechdel/auto-tag/beat actions; Escape closes the board
  menu; SmartType popup flips/clamps to the viewport; deleting a shot
  clears its board link and orphan shots can be reassigned; Table Read
  stops when you leave the view or switch projects.
- **Export integrity**: private `[[notes]]` can no longer leak into
  paginated print/PDF; Fountain mid-speech parentheticals and lyrics
  round-trip; literal `asset:` dialogue no longer breaks `.scenarist`
  bundles; section `##` markers, FDX empty blocks, title credit and
  revision marks, block subtypes in collab/track-changes, template shot
  ids, page/eighths counts (word-wrap + A4), reserved title-page keys,
  snippet split tails and bundle CRC corruption all fixed.
- **Installer/update hardening**: GUI upgrade waits for the running app
  and verifies the payload before registering the new version; the
  verified update installer is re-hashed immediately before launch;
  uninstall/upgrade only remove files the installer owns and restore the
  previous `.scenarist` association; silent `/D=` target wins over the
  registry; exports no longer evict projects from Recent; sync-folder
  switching revokes old approvals; parallel update downloads are refused;
  second-instance relative paths resolve correctly; release packaging
  derives the version from one source, refuses stale artifacts and
  verifies the Electron download checksum.

## 2.4.8

- **Auto-update rebuilt (still broken after 2.4.6)**: no hidden PowerShell
  helper (Windows/antivirus blocks those invisibly). The verified installer
  is spawned directly with `/S /D=<target folder>`; the installer itself
  waits for the app to exit, installs into the running copy's folder (or the
  standard per-user folder for portable copies — no more restarting the old
  portable exe in a loop), logs every step to
  `%APPDATA%\Scenarist\update.log` and relaunches the new version. The update
  dialog shows the log path, current program path and last log lines, plus an
  "Open installer wizard" fallback; a failed silent attempt never loops.
  Note: updating TO 2.4.8 from an older version may still need one manual
  install, because the old updater is the broken part.

## 2.4.7

- **Delete script blocks obviously**: hovering (or focusing) a Script blocks
  card reveals a red trash button in its header; click it or focus the card
  and press Delete. No confirmation — Ctrl+Z restores the block. Plain
  Delete while editing text still deletes text; Ctrl/Cmd+Delete deletes the
  block from inside its editor.
- **Delete storyboard arrows obviously**: hovering or clicking an arrow
  reveals a red trash button at its midpoint; click it or press Delete with
  the arrow selected. No confirmation — Ctrl+Z restores it, and deleted
  transition arrows (CUT TO: etc.) stay deleted.

## 2.4.6

- **Script blocks mode** on the storyboard (Frames | Script blocks toggle):
  build the whole script from blocks — Scene/Action/Character/Dialogue/
  Transition/Shot, add/edit/reorder (drag or arrows)/delete; block order is
  script order, synced both ways with Write.
- Board fixes from Fredy's screenshot: connector dots small and hover-only
  (arrow drag cancels cleanly on Escape/blur — no stuck dots or stray dashed
  arrow), selected-card meta (CU/Static/Lens) never clipped, arrow labels
  lifted off handles.
- **SmartType sluglines from action blocks**: typing i/int suggests INT.,
  e/ext suggests EXT. (accepting converts the block); character, location
  and transition suggestions unchanged.
- **Accent color** in Settings: orange (default), red, blue, teal, green,
  purple, pink, gold or custom hex; persisted, contrast-adjusted per theme.

- Storyboard **Grid · 2 rows** layout (board ⋮ menu): square-ish cards in
  exactly two snake rows, elegant thin arrows between them; the row-break
  arrow drops straight down (bottom → top) instead of crossing cards.

## 2.4.5

- Elegant storyboard arrows restored: transition arrows (CUT TO: etc.) are
  1.75px muted-gray beziers with a small arrowhead and subtle label pill;
  accent only on hover/selection. Orange v2.4.4 transition arrows migrate
  back to gray automatically.

## 2.4.4
- **Double-click a reference frame in the Write strip** now reliably opens the Storyboard focused on that card (flash highlight, centered). The old first-click handler re-rendered the strip and focused the editor, so the browser double-click often never fired; second click is now detected directly, with a hover "Storyboard ↗" affordance and Enter-key support.
- **Script transitions on the storyboard**: CUT TO: / SMASH CUT TO: / DISSOLVE TO: (etc.) between scenes appear as labelled arrows between the scene cards, synced from the script. Editing the arrow label writes back to the transition block; deleting the arrow is remembered (never re-forced); deleting the transition removes the arrow. Storyboard export (PDF/HTML/PNG/CSV/JSON) includes the transition.

## 2.4.3
- **`.scenarist` project file**: share the whole project 1:1 in one file — script, storyboard boards + reference images, shot list, breakdown, schedule, budget, bible, comments, snapshots, settings. Export from the Export dialog (Scenarist project), open via double-click (Windows file association), drag-and-drop, or launcher Import; Ctrl+S saves back into the bundle. Zip-based with manifest + schema version, deduplicated image assets, corrupt/hostile bundle guards (path traversal, duplicates, zip-bomb caps, future-version message). EN/RO.

## 2.4.2
- Auto-update fix (reported from real use): the update prompt opened behind the launcher (invisible) and updates were only checked at launch, so a release shipped while the app was open was never seen. Modal now renders above the launcher; re-checks every 30 minutes and on window focus; "Check for updates on start" is checked by default; dismissed version stays quiet for 24h on automatic checks.
- UI chrome text is no longer selectable (editor and inputs remain selectable).
- Ctrl+A on the storyboard selects all board cards only, never all UI text.
- Silent in-app update: download progress bar with %, sha256 verify, silent install (/S, no wizard), automatic restart; cancel/postpone; state saved first.
- Auto (CONT'D) default restored on existing projects; slugline detection also on Enter/autocomplete and strong sluglines typed in dialogue/character.

## 2.4.1
- Navigator fix (reported from real use): empty-state text no longer clips letter by letter in the collapsed rail; drag the navigator edge to resize (196-360px, snaps to a clean 46px rail, width remembered); empty state is a compact card; storyboard strip header never cut.
- Export dialog fix: dialog fits every window/zoom (no left clipping), checkbox rows aligned with labels, responsive single column when narrow.

## 2.4.0
- Final Draft-style Elements menu: press Space twice at the start of an empty block (or Ctrl+Space) — [G] General, [S] Scene Heading, [A] Action, [C] Character, [P] Parenthetical, [D] Dialogue, [T] Transition, [H] Shot, [L] Cast List, [N] New Act, [Q] Sequence, [O] End of Act, [0] Summary, [1] Outline 1, [2] Outline 2, plus Section, Synopsis, Centered, Lyric, Dual Dialogue. Letter keys select instantly; Fountain/FDX round-trips preserve every element.
- Write storyboard strip: compact by default; reference frames grow progressively as you drag the strip taller, so the reference image becomes actually visible; Add-frame card matches frame size and alignment at any height/zoom.
- Shot list redesign: compact full-width aligned table (65px rows), overlay attach-image, no repeated labels, progressive-disclosure details.
- Custom Export dialog (Ctrl+E / Export PDF button): edit title page (title, Written by, contact, draft date, copyright), format PDF/Fountain/FDX/DOCX/RTF/TXT/HTML/JSON backup, include-title-page / scene numbers / watermark / revision / page size options, live summary. EN/RO.
- Neutral author: fresh profile, templates and example start with blank Written by ("Your Name" placeholder) — no personal name shipped or propagated.
- Example project: deletable from the launcher (persisted), restorable in Settings, with a guided START HERE tour in Scratchpad (Write/Plan/Produce/Analyze/Export).
- Installer: beautiful dark/orange film-strip branding with the real version generated per release (no stale bitmap version); updates in place over an existing install, preserving projects/library/settings, refreshing shortcuts and uninstaller.
- Auto-update from GitHub Releases: check on launch (Settings toggle) + manual Check for updates, release notes, sha256-verified installer download and launch, offline-graceful.
- Navigator: full width or clean icon rail at any window width/zoom — no clipped letters (resize sweep QA).
- QA: desktop 347/347, core 311/311, interaction audit 1,439 controls found / 1,307 operated / 132 safely verified / 0 failed, visual matrix 102/102.

## 2.3.2
- Fixed storyboard shot-size dropdown closing its own menu (attribute collision + mousedown re-render).
- Exhaustive interaction audit harness: 1,383 controls enumerated, 1,262 operated, 0 failed.

## 2.3.1
- UI bug hunt: zoom/narrow-window chrome, Write strip clipping, menu overflow, launcher long titles, beat-board fit.

## 2.3.0
- Storyboard export: PDF grid, PNG contact sheet, HTML, CSV, JSON (per board/scene, A4/Letter).
- Deep bug hunt round 2 (41 fixes): collab convergence, pagination character loss, pathological-input hangs.

## 2.2.0
- Vector logo (flat film-strip S) across app, installer and icons.
- Intensive bug-fix pass (93 regression tests): save-format destruction, sync overwrite, zip-bomb, private notes in PDF.

## 2.1.0
- Storyboard strip at the bottom of Write; every written scene auto-appears on the board.

## 2.0.0
- UI redesign: Linear-minimal light + director-cinematic dark hybrid.

## 1.9.x
- Resolve-style project launcher, branded installer, themed scrollbars, declutter, first-open tutorial.

## 1.8.0
- Writing starter (54 snippets), shot templates, example project, advanced shot list.

## 1.7.0
- Storyboard whiteboard (C1/C2 cards, reference images, arrows).

## 1.6.0
- Maximum-quality pass: fuzzing, security hardening, accessibility, performance.

## 1.5.0
- Director UI: Coverage, Script Doctor, Table Read, Continuity, Production Package.

## 1.4.0
- Minimalist workflow (Write → Plan → Produce → Analyze), icon set, super-intensive QA.

## 1.3.x
- Templates, EN/RO UI, budgeting, call sheets, sync folder, LAN collaboration; Final Draft fidelity fixes.

## 1.2.0
- Beat board, scheduling/DOOD, locking, revision PDF, comments, track changes.

## 1.1.0
- Visual pagination, MORE/CONT'D, find/replace, bible, scratchpad, visual diff.

## 1.0.0
- Desktop app: dual dialogue, title page, scene numbers, revisions, real PDF export, NSIS installer.
