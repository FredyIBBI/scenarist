<div align="center">

<img src="docs/assets/hero.png" alt="Scenarist — Write the film. Plan the shoot." width="100%">

# Scenarist

**Screenwriting + pre-production for directors.**
Write the script, plan the coverage, storyboard the film, and export a production package — in one calm, local-first desktop app for PC — Windows, macOS and Linux.

**Free and open source (GPL-3.0), vibe-coded with AI** — a free alternative to Final Draft and other paid screenwriting software, made for filmmakers who shouldn't have to pay to write.

[![Version](https://img.shields.io/badge/version-2.3.2-e86a10)](CHANGELOG.md)
[![Platforms](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-supported-141416)](#install)
[![Formats](https://img.shields.io/badge/Fountain%20%7C%20FDX%20%7C%20PDF-native-141416)](#formats)
[![Tests](https://img.shields.io/badge/tests-336%20desktop%20%2B%20311%20core-2ea44f)](#development)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue)](#license)

[Download](#install) · [Features](#features) · [Screenshots](#screenshots) · [Comparison](#comparison) · [Shortcuts](#keyboard-shortcuts) · [FAQ](#faq) · [Română](README.ro.md)

</div>

---

## Why Scenarist?

Most screenwriting apps stop at the page. Directors don't. Scenarist keeps the
script at the center and builds the shoot around it: every scene you write
appears on the storyboard board, shots link back to scenes, coverage is scored,
and the whole project exports as a festival/production package.

- **Local-first & private** — your script never leaves your machine. No account, no cloud required.
- **Director-native** — shot list, storyboard whiteboard, coverage planner, continuity, table read.
- **Industry formats** — Fountain and Final Draft `.fdx` in/out, print-ready PDF with revision colors.
- **Calm UI** — Write → Plan → Produce → Analyze. Minimal chrome, command palette for everything.
- **English + Romanian** — full UI in both languages, correct diacritics (ș/ț) everywhere, including PDF.

> Every screenshot on this page is the real current build, example project
> *The Last Reel* — no mockups, no generated UI.

## Screenshots

| Write — script + storyboard strip | Launcher — project library |
|---|---|
| ![Editor](docs/assets/editor.png) | ![Launcher](docs/assets/launcher.png) |

| Storyboard whiteboard | Shot list + breakdown |
|---|---|
| ![Storyboard](docs/assets/storyboard.png) | ![Production](docs/assets/production.png) |

| Coverage planner | Script Doctor |
|---|---|
| ![Coverage](docs/assets/coverage.png) | ![Script Doctor](docs/assets/doctor.png) |

<details>
<summary>More screenshots</summary>

| Dark editor | Snippet picker | Corkboard |
|---|---|---|
| ![Editor dark](docs/assets/editor-dark.png) | ![Snippets](docs/assets/snippet.png) | ![Corkboard](docs/assets/corkboard.png) |

| Beat board | Character bible | Schedule / stripboard |
|---|---|---|
| ![Beats](docs/assets/beats.png) | ![Bible](docs/assets/bible.png) | ![Schedule](docs/assets/schedule.png) |

| Continuity | Budget | Table read |
|---|---|---|
| ![Continuity](docs/assets/continuity.png) | ![Budget](docs/assets/budget.png) | ![Table read](docs/assets/table-read.png) |

| Analytics | Production package | Storyboard export |
|---|---|---|
| ![Analytics](docs/assets/analytics.png) | ![Package](docs/assets/package.png) | ![Export](docs/assets/storyboard-export.png) |

</details>

## Features

<img src="docs/assets/headers/write.png" alt="01 · Write — The page, with the film under it." width="100%">

### Write

- Industry-standard formatting: Courier 12pt, exact pagination, orphan/widow control, `(MORE)` / `(CONT'D)` dialogue splits, page eighths, dual dialogue.
- Enter/Tab element state machine, SmartType autocomplete, auto-(CONT'D), Ctrl/Cmd+1–7 element switching.
- **Writing starter**: 54 snippets (shots, dialogue, transitions, structures) via `Ctrl+Shift+Space` or `/`, plus custom snippets and shot templates.
- Find/replace (regex), custom spellcheck dictionary, typewriter scrolling, paragraph focus, Zen mode.
- Themes: light (Linear-minimal), dark (director charcoal), sepia. Themed scrollbars, first-open tutorial.

| Snippet picker | First-open tutorial |
|---|---|
| ![Snippet picker](docs/assets/snippet.png) | ![Tutorial](docs/assets/tutorial.png) |

<img src="docs/assets/headers/plan.png" alt="02 · Plan — Structure you can move." width="100%">

### Plan

- Corkboard, beat board, outline, story threads, character/location bible, scratchpad/boneyard.
- **Storyboard strip under the page** — frames of the current scene while you write; click to jump, double-click to open the board.
- **Every scene you write appears on the board automatically**, slugline-synced, chained C1 → C2 → C3.

| Corkboard | Beat board |
|---|---|
| ![Corkboard](docs/assets/corkboard.png) | ![Beat board](docs/assets/beats.png) |

<img src="docs/assets/headers/produce.png" alt="03 · Produce — C1 cuts to C2." width="100%">

### Produce

- **Storyboard whiteboard**: cards C1, C2, C3… with reference images, elegant arrows (cut / match cut / camera move / dissolve…), pan/zoom/minimap, multi-board.
- **Advanced shot list**: status, takes + circled take, continuity notes, setup grouping, time estimates, filters, CSV.
- Breakdown tagging with accept/reject suggestions, scheduling stripboard + DOOD, budget, call sheets.
- **Coverage planner**: per-scene coverage score, gaps with severity, one-click suggested shots.
- **Storyboard export**: PDF grid, PNG contact sheet, HTML, CSV, JSON — per board or per scene, A4/Letter.
- **Production package**: festival / CNC / sales profiles, completeness check, zip bundle with PDF + Fountain + FDX + reports.

| Shot-size dropdown, working | Export dialog |
|---|---|
| ![Board dropdown](docs/assets/board-dropdown.png) | ![Storyboard export](docs/assets/storyboard-export.png) |

![Storyboard contact sheet export](docs/assets/contact-sheet.png)

<img src="docs/assets/headers/analyze.png" alt="04 · Analyze — Notes with evidence." width="100%">

### Analyze

- **Script Doctor** (local, rule-based — your script stays on your machine): findings with evidence and click-to-jump.
- Continuity timelines and warnings, table read with per-character voices, analytics (dialogue distribution, pacing, Bechdel tracker, runtime estimate).

| Continuity | Analytics |
|---|---|
| ![Continuity](docs/assets/continuity.png) | ![Analytics](docs/assets/analytics.png) |

### Project launcher

A Resolve-style project library before you enter a project: poster cards, search, sort, duplicate/rename, templates (feature, short, TV hour/half-hour, sitcom, stage, comic), and a complete example project — *The Last Reel*.

![Launcher](docs/assets/launcher.png)

<img src="docs/assets/headers/compare.png" alt="Comparison — Free, and honest about it." width="100%">

## Comparison

Honest, including where Scenarist is behind:

| | Scenarist | Final Draft |
|---|---|---|
| Price | Free | Paid license |
| License | Open source, GPL-3.0 | Proprietary |
| Storyboard + shot list + coverage | Built in, scene-synced | Separate tools / add-ons |
| Script analysis | Local Script Doctor, continuity, table read | Basic reports |
| Collaboration | LAN real-time + folder sync | Cloud collaboration, mature |
| Code signing | Not yet — SmartScreen/Gatekeeper warn once | Signed |
| Pagination fidelity | Evidence-based, improving; FD12/13 gate still open | The industry reference |
| Support | GitHub issues, community | Commercial support |

Scenarist is built toward feature parity with Final Draft, Fade In, WriterDuet
and Arc Studio, with a calmer interface. Current self-assessment:
**78 Have / 11 Partial / 1 Missing** of 90 tracked functions
(see `desktop/FEATURE-PARITY.md`).

<img src="docs/assets/headers/formats.png" alt="Formats — Your files stay yours." width="100%">

## Formats

| Format | Import | Export | Notes |
|---|---|---|---|
| Fountain `.fountain` | Yes | Yes | Native working format, title page, notes, boneyard, dual dialogue |
| Final Draft `.fdx` | Yes | Yes | Genuine FD file structure, revisions, scene numbers, dual dialogue |
| PDF | — | Yes | Print-ready, watermark, revision colors/asterisks, Romanian diacritics |
| DOCX / RTF / HTML / TXT | Yes | Yes | |
| Highland / Celtx / Fade In | Yes | — | Best-effort import |
| CSV / JSON | — | Yes | Reports, shot list, storyboard, project backup |

<img src="docs/assets/headers/install.png" alt="Install — Open the project library." width="100%">

## Install

> Builds are currently **unsigned**. Windows SmartScreen and macOS Gatekeeper will warn on first launch — this is expected until a code-signing certificate is in place. Verify the SHA-256 in the release notes if you want to be sure.

**Windows** — download `Scenarist-Setup-x64.exe` from [Releases](https://github.com/FredyIBBI/scenarist/releases) and run it (per-user install, no admin). SmartScreen: *More info → Run anyway*. A portable `Scenarist-Windows-x64.zip` is also available.

**macOS** — download `Scenarist-macOS-x64.zip`, unzip, right-click the app → *Open* (first launch only).

**Linux** — download `Scenarist-Linux-x64.tar.gz`, extract, run `./Scenarist`.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Enter` / `Tab` / `Shift+Tab` | Next element / cycle element type |
| `Ctrl/Cmd+1–7` | Scene heading, action, character, parenthetical, dialogue, transition, shot |
| `Ctrl/Cmd+D` | Dual dialogue |
| `Ctrl/Cmd+K` | Command palette (everything) |
| `Ctrl+Shift+Space` or `/` | Writing-starter snippet picker |
| `Ctrl/Cmd+E` | Export PDF |
| `Ctrl/Cmd+S` | Save (`.fountain` by default) |
| `Ctrl+Shift+J` | Toggle storyboard strip in Write |
| `Esc` | Close menu / return to launcher |

## Status — honest parity

Known limits, plainly:
- **Code signing** is the one Missing item — it needs a paid certificate and identity verification.
- Cloud sync is folder-based (Google Drive/Dropbox/OneDrive local folders); real-time collaboration is LAN-only.
- Script Doctor is local rule-based analysis, not an LLM — by design, for privacy.
- Final Draft line-for-line pagination fidelity is evidence-based and improving; a matched FD12/13 FDX+PDF pair is the remaining validation gate.

## Roadmap

- [ ] Code signing (Windows + macOS)
- [ ] Final Draft 12/13 fidelity gate closure
- [ ] Actor sides / audition exports
- [ ] Lens & FOV calculator
- [ ] Animatic: storyboard + table-read sync
- [ ] SRT subtitles from dialogue
- [ ] Festival deadline tracker

## Development

```bash
# Core engine (TypeScript, zero dependencies, Node ≥ 22)
npm test

# Desktop app tests
node --test desktop/tests/*.js
```

- `src/` — framework-free core: schema, keymap state machine, pagination, Fountain/FDX/PDF engines, breakdown, coverage, script doctor, continuity, scheduling, budgeting.
- `desktop/` — Electron app (launcher, editor, board, production, analyze), own SVG icon set, EN/RO i18n.
- `docs/` — GitHub Pages landing site. Section headers are composed from real
  screenshots by `docs/tools/make-readme-headers.py` — no generated imagery.
- QA standard: rendering matrix (17 views × 3 themes × EN/RO) **plus** exhaustive interaction audit — every control clicked, every dropdown opened (1,383 controls, 0 failed at v2.3.2).

See [CONTRIBUTING.md](CONTRIBUTING.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

<img src="docs/assets/headers/faq.png" alt="FAQ — Asked, answered plainly." width="100%">

## FAQ

![First-open tutorial](docs/assets/tutorial.png)

**Is my script uploaded anywhere?** No. Scenarist is local-first; files live on your disk. Optional sync uses your own cloud folder; collaboration is LAN-only.

**Does it open Final Draft files?** Yes — `.fdx` import handles genuine Final Draft structure (body content, title page, dual dialogue, revisions), and export is shaped like a Final Draft file.

**Why does Windows warn me?** The build is unsigned (see Install). The warning is about the missing certificate, not about the app's behavior.

**Romanian diacritics?** Full support with comma-below ș/ț in the editor, Fountain, FDX and PDF. UI available in Romanian.

**Where do character biographies come from?** From you. Profiles are created automatically when a character first speaks, but biography fields start empty — Scenarist never invents them. The example project ships with fictional bios as a demo.

**Is it really free?** Yes — GPL-3.0. Use it, study it, share it, modify it. Distributed modifications stay free under the same terms.

## License

Scenarist is free and open-source software, released under the
[GNU General Public License v3.0](LICENSE).

Copyright © 2026 Fredy.

You may use, study, share and modify Scenarist. If you distribute a
modified version, it must remain free software under the same GPL-3.0
terms, with its source code available.

---

<div align="center">
<img src="docs/assets/logo.svg" width="56" alt="Scenarist logo">
<br><sub>Scenarist — write the film, plan the shoot. Free, vibe-coded with AI, GPL-3.0.</sub>
</div>
