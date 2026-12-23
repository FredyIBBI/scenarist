# Polish audit plan — post-P4 (Fredy chose: FD fidelity + polish)

Run after P4 lands and after fidelity geometry fixes (COMPARISON.md ranked
list), on Fredy's PC build. Each item: pass/fail + screenshot/video evidence,
EN and RO UI both. Fix in severity order: data-loss > typing feel > visual.

## 1. Editor feel (the product)
- [ ] Keystroke-to-glyph latency: no visible lag typing fast in a 120-page
      script; measure with performance marks, budget <16ms/frame typing,
      repagination debounced and never blocks input.
- [ ] Caret: never jumps on repagination, element-type change (Tab/Ctrl+1-7),
      autocomplete accept/dismiss, undo/redo, find/replace jump.
- [ ] Selection: shift-select across page break; select-all; drag-select
      into margins; selection survives theme/zoom change.
- [ ] Scrolling: smooth wheel/trackpad, page sheets don't jitter on
      repaginate, typewriter mode centers without oscillation, scrollbar
      thumb honest on 120 pages.
- [ ] Enter/Tab state machine at every element boundary, incl. empty
      blocks, first/last block, dual dialogue, after page break.
- [ ] Backspace/Delete merges, paste (plain, rich, multi-paragraph,
      Fountain text, from Final Draft PDF), drag-drop text.
- [ ] Undo/redo: 100 steps, grouping sane (word-level, not char-level),
      redo stack cleared correctly, survives view switches.
- [ ] IME/diacritics: ăâîșț typing, dead keys, autocorrect off in sluglines.

## 2. Performance budgets (120-page synthetic + Brick & Steel x30)
- [ ] Cold start to editable < 2s; open 120-page project < 1s.
- [ ] Repaginate full script < 50ms; navigator/stats update < 100ms.
- [ ] Corkboard/beat board drag at 60fps with 100+ cards.
- [ ] Export PDF/FDX/DOCX of 120 pages < 3s with progress feedback.
- [ ] Memory: no growth over 30-min editing session (leak check).

## 3. Visual consistency
- [ ] One spacing scale, one radius scale, one icon set across all views
      (editor, corkboard, beat board, shot list, breakdown, scheduling,
      budgeting, bible, analytics); no orphan default-browser styles.
- [ ] Dark/light/sepia: contrast ratios measured (text ≥4.5:1, UI ≥3:1),
      page sheet vs app chrome distinction in all themes, revision colors
      legible in dark mode.
- [ ] Typography: Courier Prime in page, UI font consistent, no FOUT,
      Romanian diacritics render in every font weight used.
- [ ] Empty states: new project, no scenes, no shots, no tags, no
      comments, empty search — each explains next action, EN+RO.
- [ ] Loading/progress states for import/export/sync/collab connect.

## 4. Errors & trust
- [ ] Every error toast: what happened, what was preserved, next step;
      EN+RO; no raw stack traces, no silent failures.
- [ ] Corrupt file open, read-only folder save, disk-full autosave,
      sync conflict, collab disconnect mid-edit — data never lost,
      recovery offered.
- [ ] Unsaved-changes prompt on close/new/open/quit; crash recovery
      restores exact caret + scroll.
- [ ] Export validation: PDF page count matches editor, FDX re-imports
      identical, Fountain round-trips (automated checks in CI).

## 5. Accessibility
- [ ] Full keyboard navigation: every view reachable/operable without
      mouse; visible focus rings in all themes; logical tab order;
      Esc closes dialogs/menus and returns focus.
- [ ] Screen reader labels on toolbar/tabs/inspector controls; aria-live
      for toasts and page-count changes.
- [ ] Zoom 50–250% without clipping; UI usable at 1024px width;
      reduced-motion respect for animations.
- [ ] Color-blind safe: revision/thread/strip colors also distinguished
      by label/pattern, not hue alone.

## 6. First-run experience
- [ ] First launch: sample script or template picker within 10s, no
      account wall, language default EN with RO one click away.
- [ ] Onboarding hints: Enter/Tab flow, Ctrl+E PDF, Shot List — dismissible,
      never modal-blocking, never repeated after dismissal.
- [ ] SmartScreen/Gatekeeper guidance in README + download page copy.
- [ ] Help: F1 shortcuts complete and accurate vs actual bindings EN+RO.

## 7. Fidelity regression gate (with COMPARISON.md)
- [ ] Sample corpus in fidelity/samples/ parses with correct kinds
      (dual v1, rsdoiel 01–03) — automated test.
- [ ] Geometry constants = FD defaults table; A4 fixed-width test.
- [ ] Golden test slot ready for FD FDX+PDF pair: break-position diff
      script runs in one command when Fredy provides files.
