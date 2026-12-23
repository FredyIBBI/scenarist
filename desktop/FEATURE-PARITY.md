# Scenarist — Feature Parity Matrix (v2.1.0 Write-tab storyboard strip + auto scene cards on the v2.0.0 UI redesign)

Compared against Final Draft 13, Fade In, WriterDuet, Arc Studio Pro.
We implement the same **functions** ourselves; no code, icons, or UI assets
are copied from any of them. Status is honest: **Have** = works and is
tested at logic level, **Partial** = works with stated limits,
**Missing** = not built yet, with the phase that should build it.

Phases: P2 = next tranche (writing depth), P3 = production depth,
P4 = collaboration/platform. Core fidelity (pagination vs Final Draft
golden files) gates everything; see ../ARCHITECTURE.md.

## Writing core
| Function | Status | Notes / phase |
|---|---|---|
| Element types: slugline, action, character, parenthetical, dialogue, transition, shot, centered, section | Have | |
| Enter/Tab/Shift+Tab element state machine | Have | Exact spec table, tested |
| Ctrl+1-7 element shortcuts | Have | |
| SmartType autocomplete (characters, locations, time of day, extensions, transitions) | Have | From script contents; slugline location segment + transition words |
| Writing starter snippets (Ctrl+Shift+Space / `/` in empty block) | Have | 54 snippets (21 shots, 9 dialogue, 8 transitions, 16 structures), searchable EN/RO, categories, correct element kinds at caret, placeholder selected, one undo step |
| Custom snippets | Have | Create/edit/delete, `kind: text` lines with [placeholder], persisted in project + localStorage, corrupt repair |
| Slugline builder + cue extension picker | Have | INT/EXT + location autocomplete from script + time (RO ZI/NOAPTE… normalised to DAY/NIGHT); CONT'D/V.O./O.S. toggle on cue in element picker |
| Auto slugline detection INT./EXT. | Have | |
| Dual dialogue (toggle Ctrl+D, side-by-side, Fountain ^) | Have | Print/PDF two-column |
| Auto (CONT'D) on repeated speaker | Have | Automatic after short action, toggle, opt-out respected, tested |
| (MORE)/(CONT'D) dialogue page splits | Have | Visual in editor, sentence-boundary split, tested |
| Visual page-by-page pagination in editor | Have | Discrete Letter/A4 sheets, orphan/widow rules, debounced repagination; line model, not yet FD golden-file verified |
| Page locking / A-B pages / OMITTED | Have | Lock pages; inserts get 12A/12B, deleted locked pages print OMITTED; line-model pagination |
| Scene numbering (toggle, both margins in print/PDF) | Have | Lockable: inserted scenes 2A/2B, deleted locked scenes OMITTED |
| Title page editor + in PDF | Have | Contact/date/copyright |
| Find & replace | Have | Regex + case-sensitivity toggles, capture groups, replace-all count |
| Spellcheck | Have | All elements, custom dictionary persisted + fed to Chromium spellchecker |
| Thesaurus / dictionary | Partial | Offline bundled dataset, 1,466 entries from ~190 authored clusters (screenwriting verbs/adjectives/emotions); base forms only, coverage labeled in UI. Custom spellcheck dictionary separate |
| Typewriter scrolling | Have | Toggle, caret stays centered |
| Paragraph/scene focus dimming | Have | Paragraph focus |
| Zen / full-screen writing | Have | |
| Zoom, dark/light/sepia themes | Have | Persisted |
| Watermark on PDF | Have | Toggle + text, editor sheets and PDF |
| Headers/footers, page number styles | Have | Custom header text, page number 12. / 12 / none, editor + PDF |
| A4 / US Letter choice | Have | Persisted, drives editor pagination (54/58 lines) and PDF |
| TV / stage / comic templates | Have | 7 templates (feature/short/TV hour/TV half/sitcom/stage/comic), act structure, sample openings, per-template widths/lines-per-page documented |
| Non-English UI | Have | Full EN/RO UI toggle (identical i18n key sets, tested), persisted, English default; framework ready for more languages |

## Structure & development
| Function | Status | Notes / phase |
|---|---|---|
| Scene navigator with eighths | Have | |
| Corkboard index cards + drag reorder | Have | Reorders script |
| Outline with inline synopsis edit | Have | |
| Beat board (free canvas, arrows) | Have | Pan/zoom, draggable cards, act grouping/filter, link arrows, convert beat to scene |
| Story arcs / thread tracking | Have | Named colored threads, scene assignment, corkboard filter, threads x scenes arc timeline |
| Character bible (profiles) | Have | Age/bio/objective/flaw/actor/notes, auto-created, view scenes, extract dialogue |
| Location bible | Have | Description/technical/notes, auto-created from sluglines |
| Scratchpad / boneyard drawer | Have | Move block (Ctrl+Shift+B), restore/delete, persisted |
| Index card printing | Have | 4 cards/page print + PDF export |
| Example project | Have | "The Last Reel" complete short: 7 scenes, beats/corkboard, 32 shots, board C1-C8 + arrows + reference placeholders, 17 breakdown tags, 2-day schedule + call sheets, budget, coverage 100/100, doctor meaningful; opens as copy, reset restores, editing never destroys template |

## Pre-production (our differentiator)
| Function | Status | Notes / phase |
|---|---|---|
| Advanced shot list (status/takes/circled/notes/continuity/prev-next/setup/estimates, 1A/1B numbering) | Have | planned/shot/approved/omit, takes + circled take, take/continuity notes, prev/next links, setup grouping, est. setup/shoot minutes, scene+day totals in schedule, status/scene filters, extended CSV, board sync; omit shots excluded from minute totals |
| Shot templates | Have | 6 presets (dialogue coverage master+OTS pair+singles+reaction, action, establishing, insert set, interview, music video); apply to scene with speaker/location/prop fill + optional C-code board cards with chained arrows; save template from selected shots, persisted |
| Storyboard image attach per shot | Have | Data-URL in project, size guard, print/PDF |
| Storyboard strip in Write + auto scene cards | Have | Bottom-of-Write frame cards (thumbnail/code/size/duration), Scene/All toggle current-scene first, + Add frame, click jumps to scene, double-click opens board focused, collapsible Ctrl+Shift+J persisted, resizable, hidden in Zen; every scene auto-creates a linked board card (slugline title live-updates, orphan-labelled on scene delete, no duplicates on reload/import/example, Settings toggle default on, auto-chain arrows removable) |
| Storyboard whiteboard (C1/C2 frame cards, arrows, boards) | Have | Compact cards S/M/L (S 180x156 default, persisted), elegant thin muted bezier arrows (1.75px, small arrowhead, label pill, full opacity hover/selection), exact edge anchoring (endpoint = handle centre, regression-tested 50/100/150%), hover-only handles, ghost fields, small fading minimap, hint dismiss persisted; pan/zoom, reference images, multi-select, snap, shot-list sync both ways, PNG/print/PDF export plus v2.3.0 Export Storyboard flow (PDF frame grid / PNG contact sheet / standalone HTML / CSV / JSON, current/all boards/selected scenes, A4/Letter landscape/portrait, 2/3/4 per row, caption toggles, arrow-chain order; board menu + Produce + Ctrl+K); undo via global stack |
| Breakdown tagging (11 categories) + sheets per scene | Have | Manual + auto-tag suggestions (lexicon + capitalized items, accept/reject, never auto-applied) |
| Page eighths per scene | Have | |
| Character report / location report | Have | CSV export |
| Scene report with filters | Have | Location/INT-EXT/day-night/character/thread/status filters, CSV/TXT/PDF export |
| Scheduling (stripboard, day-out-of-days) | Have | Draggable strips into shooting days, eighths/day, INT/EXT day/night strip colors, DOOD grid, CSV/PDF |
| Budgeting | Have | Above/below line, categories, qty×rate, RON/EUR/USD conversion, topsheet, auto-suggest from cast/locations/days, CSV+PDF |
| Call sheets | Have | Per shooting day from schedule: scenes/eighths, cast+crew calls, location/weather/hospital/emergency, PDF/print, persisted |
| Coverage planner (Produce) | Have | Film + per-scene score (master 30 / singles 30 / reaction 15 / inserts 15 / establishing 10, word-weighted), gaps with severity, suggested shots Accept (into shot list, production label from order) / Dismiss (persisted), live recompute; textual subject matching — name characters/props in shot descriptions. Core parity: sample filmScore 46.3 |
| Continuity tracker (Produce) | Partial | Prop/wardrobe/makeup/character timelines from breakdown tags + persisted manual state annotations, warnings (reappearance state, unexplained change, CONTINUOUS location/time flip, missing wardrobe note) with scene jumps. Limits: presence = speaking + cast tags (silent action-only presence not detected); no character aliases in desktop Bible |
| Production package (Produce/overflow) | Partial | Festival/CNC/sales profiles, required-item completeness %, fields editor (logline/synopsis/treatment/director statement/contact/runtime/stills/subtitles/poster), validation warnings, index MD/HTML (XSS-escaped) + zip bundle (index, script PDF via pdf:render IPC, Fountain, FDX, breakdown/shot-list/schedule/budget CSVs when present). Limits: stills/poster are manual count/ready fields, not an asset manager |

## Revisions & versions
| Function | Status | Notes / phase |
|---|---|---|
| Revision mode, standard color cycle | Have | White>Blue>Pink>Yellow>Green>Goldenrod>Buff>Salmon>Cherry>Tan, then 2nd White…2nd Tan (FD cycle) |
| Changed-line asterisk in margin + print | Have | |
| Revision color/date in PDF header | Have | |
| Colored revision pages in PDF | Have | Revision-color page tint on touched pages (printBackground), color+date header |
| Snapshots save/list/restore | Have | Inside project, max 20 |
| Visual diff between versions | Have | Snapshot vs current, block + word level, side-by-side |
| Inline notes [[...]] hidden from print/PDF | Have | Note count + insert button |
| Margin comments with resolve/threads | Have | Per-block threads, author setting, resolve/reopen/replies, optional in PDF |
| Track changes (accept/reject) | Have | Insert/delete/modify recording, markup, accept/reject each or all, clean or marked PDF |

## Analytics
| Function | Status | Notes / phase |
|---|---|---|
| Dialogue share by character | Have | |
| Action vs dialogue ratio, pages/minutes | Have | |
| Character scene presence grid | Have | Characters x scenes matrix in Analytics |
| Readability / repetition checker | Have | Long dialogue jump-to, repeated words/phrases, adverb heuristic, ratios, avg scene length |
| Bechdel tracker | Have | Per-scene checklist, auto-suggestions from cast/dialogue, gender/pronouns in Bible, verdict |
| Script Doctor (Analyze) | Partial | Director-POV findings grouped by severity with quoted evidence + suggestion, click jumps to block; scene function, exposition/info-dump, show-don't-tell, on-the-nose, disappearance, scene length, location monotony, structure checkpoints, protagonist agency, slugline hygiene; thresholds in settings popover (persisted). Honest limit: local rule-based heuristics, no external LLM — patterns can false-positive on deliberate choices, labelled EN/RO in UI |
| Table Read (Analyze/overflow) | Partial | Narrator + per-character voice assignment (system voices via speechSynthesis, pitch/rate sliders persisted, distinct pitch/rate combos), play/pause/resume/stop, current-cue highlight, timing estimate, reading-script TXT export. Limit: voice quality/availability depends on OS; no-voice systems highlight cues in time instead of speaking |

## Files & interchange
| Function | Status | Notes / phase |
|---|---|---|
| Save default .fountain, Open fountain/fdx/txt/json | Have | JSON = project backup |
| Real PDF export (file, not print dialog) | Have | printToPDF, Letter, title page, page numbers |
| FDX export | Have | FD-shaped: body Content first, TitlePage later, full PageLayout, per-element ElementSettings, MoresAndContinueds, LockedPages, Revisions Location=7.75, SceneNumberOptions 0.75/7.38, Version="3", dual dialogue, ScriptNotes |
| FDX import | Have | Genuine-FD scoping (body Content first, TitlePage extracted by scope), namespaces/CDATA/hex entities, untyped dual wrappers; regression-tested on fidelity/samples corpus |
| Fountain import/export round-trip | Have | Tested |
| Highland / Celtx / Fade In import | Partial | Best-effort parsers, warnings never crash; synthetic-fixture tested, real-file variants may warn |
| DOCX / RTF export | Have | Screenplay formatting, Courier, indents, title page, scene numbers; DOCX minimal OOXML validated |
| Autosave + session recovery + backup copy | Have | |
| Recent files | Have | |
| Cloud sync / backup (Drive/Dropbox) | Partial | Sync-folder (Drive/Dropbox/OneDrive local folder) with hash conflict detection + interval + sync package zip; no OAuth cloud APIs (no credentials) |
| Real-time collaboration (CRDT) | Partial | LAN host/join via built-in WebSocket server, block ops with lamport ordering, presence, state on join; no internet relay/auth, block-level not character CRDT (P5/hosted) |
| Mobile apps | Partial | Installable PWA companion (offline, editor, fountain import/export, PDF print, EN/RO); not native store apps |

## Platform
| Function | Status | Notes / phase |
|---|---|---|
| Windows portable program | Have | Electron zip |
| Windows installer (NSIS, shortcuts, uninstaller) | Have | Branded MUI welcome/finish pages (bitmaps from exact logo), per-user install, Start Menu + Desktop shortcuts with logo icon, uninstaller + registry icon, Launch Scenarist checkbox; unsigned |
| Project launcher / library (pre-project manager) | Have | App opens at library grid/list poster cards (storyboard reference or generated title card), stats + format badge, search/sort, new-from-template picker, open/import, duplicate/rename/delete/info, example pinned, Continue fast path, dirty-safe home, brief logo splash; in-app chrome unchanged |
| Code signing (no SmartScreen warning) | Missing | Needs paid OV/EV certificate + identity verification; steps/costs in README. Cannot be done without Fredy's purchase/identity |
| macOS / Linux builds | Have | Linux x64 tar.gz (ELF), macOS x64 .app zip (Mach-O, plist set); unsigned, structure-verified, not launched on real desktops yet |
| Small Tauri build (~10x smaller) | Partial | src-tauri scaffold (Cargo/tauri.conf/main.rs/capabilities/shim guide) wrapping same frontend; uncompiled — no Rust toolchain on VM, not installed per instructions |
| App logo / icon set | Have | First logo artwork used as-is (no redraw): WebP->PNG, corner-artifact cleanup to transparent, resize only; ICO/ICNS/PNG 16-1024/PWA/favicon, grayscale mono |
| Auto-update | Partial | Feed check (configurable JSON URL), version compare, download installer to Downloads, on-start optional; no hosted feed yet (example feed included) |

## Counts
**78 Have / 11 Partial / 1 Missing** (90 functions) at v2.1.0 — added: Write-tab storyboard strip + auto scene cards; v2.0.1 was defect fixes only; v2.0.0 was UI redesign only, no function added/removed; v1.9.1 was also 77/11/1 — added: first-open tutorial/onboarding tour (spotlight steps, replay from overflow/palette/settings, EN/RO). v1.9.0 was 76/11/1 (88).
(project launcher library + branded installer). Desktop tests 196/196
(was 188/188), core 247/247; Electron Xvfb launcher smoke 31/31,
board smoke 48/48, writing-starter smoke 34/34, screenshots 102/102,
zero console errors. Previously
74 Have / 11 Partial / 1 Missing (86 functions) at v1.8.0
(writing starter 54 snippets + custom, slugline builder/cue extensions,
shot templates, example project, advanced shot list, compact elegant
storyboard, first logo as-is). Desktop tests 188/188 (was 170/170);
Electron Xvfb writing-starter smoke 34/34, board smoke 48/48,
screenshots 102/102, zero console errors. Previously 68 / 11 / 1 (80)
at v1.7.0 (storyboard whiteboard + logo). Previously
67 / 11 / 1 (79 functions) at v1.5.0 (director
workflow: Coverage, Script Doctor, Table Read, Continuity, Production
Package as central Produce/Analyze stages; workflow line shows coverage
score + doctor findings count, next-step suggests Coverage below 70 and
Script Doctor when findings exist; palette commands + icons for all new
views/actions; minimalist chrome preserved — 6-button top bar).
Previously 66 / 7 / 1 (74 functions) at v1.4.0; tranche 1 was 34 / 11 / 29;
P2 was 48 / 2 / 24; P3 was 62 / 2 / 10.
Desktop tests 136/136, core 196/196. Electron Xvfb smoke: all five new
views EN+RO, accept/dismiss, finding jump, table-read play/stop,
continuity annotation, package fields, palette, thresholds, pdf:render
%PDF, zero console errors (TTS voices 0 under Xvfb — highlight fallback).
Remaining Partial: thesaurus (bundled dataset, base forms),
Highland/Celtx/Fade In import (best-effort), cloud sync (folder-based,
no OAuth), real-time collaboration (LAN only, block-level), mobile
(PWA companion, not native; director views are desktop-only), Tauri
(scaffold, uncompiled), auto-update (mechanism done, no hosted feed),
Script Doctor (local rule-based, no LLM), Table Read (OS TTS voices),
Continuity (speaking+cast presence, no aliases), Production Package
(manual stills/poster fields).
Director port divergences from core engine (same scoring/findings
semantics; sample parity tested): desktop dual dialogue is sequential
left/right blocks (not one dualDialogue node); shots use desc +
capitalised movement; tags use display categories (Props/Cast/...);
omitted state lives in sceneMeta; scene numbers are sequential (no stored
explicit number); accepted coverage shots get their production label from
list order (no stored shot number); Bible has no character aliases for
continuity canonicalisation; doctor structure checkpoints map desktop
template ids to core beats.
Remaining Missing: code signing only — needs a paid certificate and
identity verification by Fredy; documented in README-WINDOWS.md.
P5 fidelity: geometry now FD defaults (cue 3.50-7.25in/37ch, parenthetical
3.00-5.50in/25ch first-line 26ch, transition right edge 7.10in, shot
space-before 2 lines, revision asterisk 7.75in, scene numbers 0.75/7.38in,
page number right edge 7.25in, A4 fixed 60ch measure/58 lines) across editor
sheets, print/PDF, DOCX/RTF and FDX ElementSettings; genuine-FD FDX import
fixed and corpus-tested; polish pass (empty states, accessibility, contrast,
first-run welcome, EN+RO error toasts, repagination skip when unchanged).
Fidelity gate still open: lines-per-page and dual-dialogue columns not yet
verified against a real Final Draft 12/13 FDX+PDF pair; first real run still
on Fredy's PC.
