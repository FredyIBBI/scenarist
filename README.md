<div align="center">

<img src="docs/assets/logo.svg" width="96" alt="Scenarist logo">

# Scenarist

**Write the film. Plan the shoot.**

Screenwriting + pre-production for directors — script, storyboard,<br>
shot list, coverage and production package in one calm desktop app for PC.

**Free and open source (GPL-3.0), vibe-coded with AI** —<br>
a free alternative to Final Draft, for filmmakers who shouldn't have to pay to write.

[![Download for Windows](https://img.shields.io/badge/Download-Windows-e86a10?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)
[![Download for macOS](https://img.shields.io/badge/Download-macOS-141416?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)
[![Download for Linux](https://img.shields.io/badge/Download-Linux-141416?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)

[![Version](https://img.shields.io/badge/version-2.4.13-e86a10)](CHANGELOG.md)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-487%20desktop%20%2B%20311%20core-2ea44f)](#development)
[![Formats](https://img.shields.io/badge/Fountain%20%7C%20FDX%20%7C%20PDF-native-141416)](#formats)

[Features](#features) · [Screenshots](#screenshots) · [Comparison](#comparison) · [Install](#install) · [FAQ](#faq) · [Română](README.ro.md) · [Website](https://fredyibbi.github.io/scenarist/)

</div>

<img src="docs/assets/editor.png" alt="Scenarist editor with storyboard strip under the page">

<p align="center"><sub>The editor: screenplay page, act navigator, and the storyboard strip of the current scene underneath. Real screenshot, example project <i>The Last Reel</i> — every image on this page is the actual build.</sub></p>

<a id="why-scenarist"></a>

<img src="docs/assets/headers/why.png" alt="Why Scenarist?" width="100%">

Most screenwriting apps stop at the page. Directors don't.

|  |  |
|---|---|
| **Scene → board, automatically** | Every scene you write appears on the storyboard board, slugline-synced, chained C1 → C2 → C3. |
| **Director-native** | Shot list, coverage planner, continuity, table read, scheduling, budget, call sheets. |
| **Local-first & private** | Your script never leaves your PC. No account, no cloud required. |
| **Industry formats** | Fountain and Final Draft `.fdx` in/out, print-ready PDF with revision colors. |
| **English + Romanian** | Full UI in both languages, correct ș/ț diacritics everywhere, including PDF. |

<a id="screenshots"></a>

<img src="docs/assets/headers/screenshots.png" alt="Screenshots" width="100%">

<table>
<tr>
<td width="50%"><img src="docs/assets/launcher.png" alt="Project launcher"><br><sub><b>Launcher — project library</b></sub></td>
<td width="50%"><img src="docs/assets/storyboard.png" alt="Storyboard whiteboard"><br><sub><b>Storyboard — C1 cuts to C2</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/production.png" alt="Shot list and breakdown"><br><sub><b>Shot list + breakdown</b></sub></td>
<td width="50%"><img src="docs/assets/coverage.png" alt="Coverage planner"><br><sub><b>Coverage — gaps, scored per scene</b></sub></td>
</tr>
</table>

<details>
<summary><b>More screenshots</b> — doctor, corkboard, beats, schedule, budget, analytics…</summary>

<br>

<table>
<tr>
<td width="50%"><img src="docs/assets/doctor.png" alt="Script Doctor"><br><sub><b>Script Doctor — notes with evidence</b></sub></td>
<td width="50%"><img src="docs/assets/corkboard.png" alt="Corkboard"><br><sub><b>Corkboard</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/beats.png" alt="Beat board"><br><sub><b>Beat board</b></sub></td>
<td width="50%"><img src="docs/assets/bible.png" alt="Character bible"><br><sub><b>Character & location bible</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/schedule.png" alt="Schedule stripboard"><br><sub><b>Schedule / stripboard</b></sub></td>
<td width="50%"><img src="docs/assets/budget.png" alt="Budget"><br><sub><b>Budget</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/continuity.png" alt="Continuity"><br><sub><b>Continuity timelines</b></sub></td>
<td width="50%"><img src="docs/assets/table-read.png" alt="Table read"><br><sub><b>Table read</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/analytics.png" alt="Analytics"><br><sub><b>Analytics</b></sub></td>
<td width="50%"><img src="docs/assets/package.png" alt="Production package"><br><sub><b>Production package</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/snippet.png" alt="Snippet picker"><br><sub><b>Writing starter — 54 snippets</b></sub></td>
<td width="50%"><img src="docs/assets/tutorial.png" alt="First-open tutorial"><br><sub><b>First-open tutorial</b></sub></td>
</tr>
</table>

</details>

<a id="features"></a>

<img src="docs/assets/headers/features.png" alt="Features" width="100%">

<a id="write"></a>

<img src="docs/assets/headers/write.png" alt="1 · Write" width="100%">

- Courier 12pt, exact pagination, orphan/widow control, `(MORE)` / `(CONT'D)` splits, page eighths, dual dialogue.
- Enter/Tab element flow, SmartType, auto-(CONT'D), `Ctrl/Cmd+1–7` element switching.
- **Writing starter**: 54 snippets (shots, dialogue, transitions, structures) on `Ctrl+Shift+Space` or `/`.
- Regex find/replace, spellcheck dictionary, typewriter scrolling, Zen mode, light/dark/sepia themes.

<table>
<tr>
<td width="50%"><img src="docs/assets/editor-dark.png" alt="Dark editor"><br><sub><b>Dark theme</b></sub></td>
<td width="50%"><img src="docs/assets/snippet.png" alt="Snippet picker"><br><sub><b>Snippet picker</b></sub></td>
</tr>
</table>

<a id="plan"></a>

<img src="docs/assets/headers/plan.png" alt="2 · Plan" width="100%">

- Corkboard, beat board, outline, story threads, character/location bible, scratchpad.
- **Storyboard strip under the page** while you write; click a frame to jump, double-click to open the board.
- Scenes become board cards automatically — no manual syncing, ever.

<table>
<tr>
<td width="50%"><img src="docs/assets/corkboard.png" alt="Corkboard"><br><sub><b>Corkboard</b></sub></td>
<td width="50%"><img src="docs/assets/beats.png" alt="Beat board"><br><sub><b>Beat board</b></sub></td>
</tr>
</table>

<a id="produce"></a>

<img src="docs/assets/headers/produce.png" alt="3 · Produce" width="100%">

- **Storyboard whiteboard**: cards with reference images, cut/match-cut/dissolve arrows, pan/zoom/minimap.
- **Shot list**: status, takes, circled take, continuity notes, setups, time estimates, CSV.
- Breakdown, scheduling + DOOD, budget, call sheets, coverage planner with one-click suggested shots.
- **Storyboard export**: PDF grid, PNG contact sheet, HTML, CSV, JSON. **Production package**: festival/CNC/sales zip.

<table>
<tr>
<td width="50%"><img src="docs/assets/board-dropdown.png" alt="Shot-size dropdown"><br><sub><b>Shot size: WS, MS, CU, ECU…</b></sub></td>
<td width="50%"><img src="docs/assets/storyboard-export.png" alt="Storyboard export dialog"><br><sub><b>Export storyboard</b></sub></td>
</tr>
</table>

<a id="analyze"></a>

<img src="docs/assets/headers/analyze.png" alt="4 · Analyze" width="100%">

- **Script Doctor**: local, rule-based findings with evidence and click-to-jump. Your script stays on your machine.
- Continuity warnings, table read with per-character voices, analytics, Bechdel tracker, runtime estimate.

<table>
<tr>
<td width="50%"><img src="docs/assets/doctor.png" alt="Script Doctor"><br><sub><b>Script Doctor</b></sub></td>
<td width="50%"><img src="docs/assets/analytics.png" alt="Analytics"><br><sub><b>Analytics</b></sub></td>
</tr>
</table>

<a id="project-launcher"></a>

<img src="docs/assets/headers/launcher.png" alt="Project launcher" width="100%">

A Resolve-style library before you enter a project: poster cards, search, sort, templates (feature, short, TV, sitcom, stage, comic) and a complete example project.

<img src="docs/assets/launcher.png" alt="Scenarist project launcher">

<a id="comparison"></a>

<img src="docs/assets/headers/comparison.png" alt="Comparison" width="100%">

Honest, including where Scenarist is behind:

| | **Scenarist** | Final Draft |
|---|---|---|
| Price | **Free** | Paid license |
| License | Open source, GPL-3.0 | Proprietary |
| Storyboard + shot list + coverage | Built in, scene-synced | Separate tools / add-ons |
| Script analysis | Local Doctor, continuity, table read | Basic reports |
| Collaboration | LAN real-time + folder sync | Cloud, mature |
| Code signing | Not yet — one SmartScreen warning | Signed |
| Pagination fidelity | Evidence-based, improving | The industry reference |
| Support | GitHub issues | Commercial support |

Built toward feature parity with Final Draft, Fade In, WriterDuet and Arc Studio,
with a calmer interface: **78 Have / 11 Partial / 1 Missing** of 90 tracked
functions ([parity matrix](desktop/FEATURE-PARITY.md)).

<a id="install"></a>

<img src="docs/assets/headers/install.png" alt="Install" width="100%">

> **Unsigned builds.** Windows SmartScreen / macOS Gatekeeper warn on first
> launch of each downloaded build — expected until a code-signing
> certificate is in place. A new release is a new file, so the warning
> can come back after an update; it is about the missing certificate,
> not the app's behavior.

| Platform | Download | First launch |
|---|---|---|
| **Windows** | [`Scenarist-Setup-x64.exe`](https://github.com/FredyIBBI/scenarist/releases/latest) or portable zip | *More info → Run anyway* |
| **macOS** | [`Scenarist-macOS-universal.zip`](https://github.com/FredyIBBI/scenarist/releases/latest) (Apple Silicon + Intel), or native [`arm64`](https://github.com/FredyIBBI/scenarist/releases/latest) / Intel [`x64`](https://github.com/FredyIBBI/scenarist/releases/latest) | Right-click app → *Open* |
| **Linux** | [`Scenarist-Linux-x64.tar.gz`](https://github.com/FredyIBBI/scenarist/releases/latest) | Extract, run `./Scenarist` |

On Windows the installer is per-user (no admin rights, installs to
`%LOCALAPPDATA%\Programs\Scenarist`) and adds shortcuts plus
double-click opening for `.scenarist` projects. The portable zip is
just the program folder — no shortcuts or file association — and an
in-app update from the portable copy installs the new version
per-user and relaunches that copy. Projects and settings live outside
the program folder either way, so updating or uninstalling never
touches them.

PC only — Windows, macOS and Linux desktop. No phone version, by design.

<a id="formats"></a>

<img src="docs/assets/headers/formats.png" alt="Formats" width="100%">
| Format | Import | Export | Notes |
|---|---|---|---|
| **Scenarist `.scenarist`** | Yes | Yes | **Share the whole project 1:1 in one file**: script, storyboard + reference images, shots, breakdown, schedule, budget, bible, comments, snapshots. Double-click to open. |
| Fountain `.fountain` | Yes | Yes | Native format: title page, notes, boneyard, dual dialogue |
| Final Draft `.fdx` | Yes | Yes | Genuine FD structure, revisions, scene numbers |
| PDF | — | Yes | Print-ready, watermark, revision colors, ș/ț |
| DOCX / RTF / HTML / TXT | Yes | Yes | |
| Highland / Celtx / Fade In | Yes | — | Best-effort import |
| CSV / JSON | — | Yes | Reports, shot list, storyboard, backup |



<a id="keyboard-shortcuts"></a>

<img src="docs/assets/headers/shortcuts.png" alt="Keyboard shortcuts" width="100%">
| Shortcut | Action |
|---|---|
| `Enter` / `Tab` / `Shift+Tab` | Next element / cycle element type |
| `Ctrl/Cmd+1–7` | Heading, action, character, parenthetical, dialogue, transition, shot |
| `Ctrl/Cmd+D` | Dual dialogue |
| `Ctrl/Cmd+K` | Command palette |
| `Ctrl+Shift+Space` or `/` | Snippet picker |
| `Ctrl/Cmd+E` | Export PDF |
| `Ctrl/Cmd+S` | Save (`.fountain` by default) |
| `Ctrl+Shift+J` | Storyboard strip on/off |
| `Esc` | Close menu / back to launcher |



<a id="status--roadmap"></a>

<img src="docs/assets/headers/status.png" alt="Status & roadmap" width="100%">
- **Code signing** is the one Missing item — it needs a paid certificate and identity verification.
- Cloud sync is folder-based; real-time collaboration is LAN-only.
- Script Doctor is local rule-based analysis, not an LLM — by design, for privacy.
- Final Draft line-for-line pagination is evidence-based and improving; a matched FD12/13 FDX+PDF pair is the remaining gate.

Roadmap: code signing · FD fidelity gate · actor sides · lens/FOV calculator ·
animatic (board + table read) · SRT subtitles · festival tracker.



<a id="faq"></a>

<img src="docs/assets/headers/faq.png" alt="FAQ" width="100%">

<details>
<summary><b>Is my script uploaded anywhere?</b></summary>
<br>No. Local-first: files live on your disk. Optional sync uses your own cloud folder; collaboration is LAN-only.
</details>

<details>
<summary><b>Does it open Final Draft files?</b></summary>
<br>Yes. <code>.fdx</code> import handles genuine Final Draft structure — body, title page, dual dialogue, revisions — and export is shaped like a Final Draft file.
</details>

<details>
<summary><b>Why does Windows warn me?</b></summary>
<br>The build is unsigned (see Install). The warning is about the missing certificate, not the app's behavior.
</details>

<details>
<summary><b>Romanian diacritics?</b></summary>
<br>Full comma-below ș/ț support in editor, Fountain, FDX and PDF. The whole UI is available in Romanian.
</details>

<details>
<summary><b>Where do character biographies come from?</b></summary>
<br>From you. Profiles appear automatically when a character first speaks, but biography fields start empty — Scenarist never invents them.
</details>

<details>
<summary><b>Is it really free?</b></summary>
<br>Yes — GPL-3.0, vibe-coded with AI as a free alternative to paid screenwriting software. Use it, study it, share it, modify it; distributed modifications stay free.
</details>

<a id="development"></a>

<img src="docs/assets/headers/development.png" alt="Development" width="100%">

```bash
npm test                      # core engine — TypeScript, zero dependencies
node --test desktop/tests/*.js  # desktop app
```

`src/` core engines · `desktop/` Electron app · `docs/` website.
QA: rendering matrix (17 views × 3 themes × EN/RO) **plus** an exhaustive
interaction audit — every control clicked, every dropdown opened
(1,458 controls, 0 failed at v2.4.7). See [CONTRIBUTING.md](CONTRIBUTING.md)
and [ARCHITECTURE.md](ARCHITECTURE.md).

<a id="license"></a>

<img src="docs/assets/headers/license.png" alt="License" width="100%">

[GNU General Public License v3.0](LICENSE) · Copyright © 2026 Fredy

**Code signing policy:** see [CODE-SIGNING-POLICY.md](CODE-SIGNING-POLICY.md) · [Privacy policy](PRIVACY.md)

---

<div align="center">
<img src="docs/assets/logo.svg" width="48" alt="Scenarist logo">
<br><sub><b>Scenarist</b> — write the film, plan the shoot.<br>Free, vibe-coded with AI, GPL-3.0.</sub>
</div>
