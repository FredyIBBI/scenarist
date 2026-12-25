<div align="center">

<img src="docs/assets/logo.svg" width="96" alt="Scenarist logo">

# Scenarist

**Scrie filmul. Planifică filmarea.**

Scenaristică + pre-producție pentru regizori — scenariu, storyboard,<br>
shot list, coverage și pachet de producție într-o aplicație desktop calmă, pentru PC.

**Gratuit și open source (GPL-3.0), vibe-coded cu AI** —<br>
alternativă gratuită la Final Draft, pentru cineaști care n-ar trebui să plătească ca să scrie.

[![Descarcă pentru Windows](https://img.shields.io/badge/Download-Windows-e86a10?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)
[![Descarcă pentru macOS](https://img.shields.io/badge/Download-macOS-141416?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)
[![Descarcă pentru Linux](https://img.shields.io/badge/Download-Linux-141416?style=for-the-badge)](https://github.com/FredyIBBI/scenarist/releases/latest)

[![Version](https://img.shields.io/badge/version-2.4.13-e86a10)](CHANGELOG.md)
[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-487%20desktop%20%2B%20311%20core-2ea44f)](#development)
[![Formats](https://img.shields.io/badge/Fountain%20%7C%20FDX%20%7C%20PDF-native-141416)](#formats)

[Funcții](#funcții) · [Screenshot-uri](#screenshot-uri) · [Comparație](#comparație) · [Instalare](#instalare) · [FAQ](#faq) · [English](README.md) · [Site](https://fredyibbi.github.io/scenarist/)

</div>

<img src="docs/assets/editor.png" alt="Scenarist editor with storyboard strip under the page">

<p align="center"><sub>Editorul: pagina de scenariu, navigator pe acte și banda de storyboard a scenei curente dedesubt. Screenshot real, proiectul-exemplu <i>The Last Reel</i> — toate imaginile sunt din programul real.</sub></p>

<a id="de-ce-scenarist"></a>

<img src="docs/assets/headers/why-ro.png" alt="De ce Scenarist?" width="100%">

Majoritatea programelor de scenaristică se opresc la pagină. Regizorii nu.

|  |  |
|---|---|
| **Scenă → board, automat** | Fiecare scenă scrisă apare pe board-ul de storyboard, sincronizată cu slugline-ul, legată C1 → C2 → C3. |
| **Gândit pentru regizor** | Shot list, coverage, continuitate, table read, programare, buget, call sheets. |
| **Local și privat** | Scenariul nu pleacă de pe PC-ul tău. Fără cont, fără cloud obligatoriu. |
| **Formate de industrie** | Fountain și Final Draft `.fdx` import/export, PDF print-ready cu culori de revizie. |
| **Română + engleză** | Interfață completă în ambele limbi, diacritice ș/ț corecte peste tot, inclusiv PDF. |

<a id="screenshot-uri"></a>

<img src="docs/assets/headers/screenshots-ro.png" alt="Screenshot-uri" width="100%">

<table>
<tr>
<td width="50%"><img src="docs/assets/launcher.png" alt="Project launcher"><br><sub><b>Launcher — biblioteca de proiecte</b></sub></td>
<td width="50%"><img src="docs/assets/storyboard.png" alt="Storyboard whiteboard"><br><sub><b>Storyboard — C1 taie la C2</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/production.png" alt="Shot list and breakdown"><br><sub><b>Shot list + breakdown</b></sub></td>
<td width="50%"><img src="docs/assets/coverage.png" alt="Coverage planner"><br><sub><b>Coverage — goluri, scor per scenă</b></sub></td>
</tr>
</table>

<details>
<summary><b>Mai multe screenshot-uri</b> — doctor, corkboard, beats, programare, buget, analytics…</summary>

<br>

<table>
<tr>
<td width="50%"><img src="docs/assets/doctor.png" alt="Script Doctor"><br><sub><b>Script Doctor — note cu dovezi</b></sub></td>
<td width="50%"><img src="docs/assets/corkboard.png" alt="Corkboard"><br><sub><b>Corkboard</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/beats.png" alt="Beat board"><br><sub><b>Beat board</b></sub></td>
<td width="50%"><img src="docs/assets/bible.png" alt="Character bible"><br><sub><b>Biblia personajelor și locațiilor</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/schedule.png" alt="Schedule stripboard"><br><sub><b>Programare / stripboard</b></sub></td>
<td width="50%"><img src="docs/assets/budget.png" alt="Buget"><br><sub><b>Buget</b></sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/continuity.png" alt="Continuity"><br><sub><b>Continuitate — timeline-uri</b></sub></td>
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
<td width="50%"><img src="docs/assets/snippet.png" alt="Snippet picker"><br><sub><b>Writing starter — 54 de snippet-uri</b></sub></td>
<td width="50%"><img src="docs/assets/tutorial.png" alt="Tutorial la prima deschidere"><br><sub><b>Tutorial la prima deschidere</b></sub></td>
</tr>
</table>

</details>

<a id="funcții"></a>

<img src="docs/assets/headers/features-ro.png" alt="Funcții" width="100%">

<a id="write"></a>

<img src="docs/assets/headers/write-ro.png" alt="1 · Write" width="100%">

- Courier 12pt, paginare exactă, control orphan/widow, împărțiri `(MORE)` / `(CONT'D)`, optimi de pagină, dialog dual.
- Flux Enter/Tab între elemente, SmartType, auto-(CONT'D), schimbare element cu `Ctrl/Cmd+1–7`.
- **Writing starter**: 54 de snippet-uri (cadre, dialog, tranziții, structuri) cu `Ctrl+Shift+Space` sau `/`.
- Find/replace regex, dicționar spellcheck, typewriter scrolling, mod Zen, teme light/dark/sepia.

<table>
<tr>
<td width="50%"><img src="docs/assets/editor-dark.png" alt="Dark editor"><br><sub><b>Tema dark</b></sub></td>
<td width="50%"><img src="docs/assets/snippet.png" alt="Snippet picker"><br><sub><b>Snippet picker</b></sub></td>
</tr>
</table>

<a id="plan"></a>

<img src="docs/assets/headers/plan-ro.png" alt="2 · Plan" width="100%">

- Corkboard, beat board, outline, fire narative, biblia personajelor/locațiilor, scratchpad.
- **Banda de storyboard sub pagină** în timp ce scrii; click pe cadru sare la scenă, dublu-click deschide board-ul.
- Scenele devin carduri pe board automat — fără sincronizare manuală, niciodată.

<table>
<tr>
<td width="50%"><img src="docs/assets/corkboard.png" alt="Corkboard"><br><sub><b>Corkboard</b></sub></td>
<td width="50%"><img src="docs/assets/beats.png" alt="Beat board"><br><sub><b>Beat board</b></sub></td>
</tr>
</table>

<a id="produce"></a>

<img src="docs/assets/headers/produce-ro.png" alt="3 · Produce" width="100%">

- **Storyboard whiteboard**: carduri cu imagini de referință, săgeți cut/match-cut/dissolve, pan/zoom/minimap.
- **Shot list**: status, duble, dubla încercuită, note de continuitate, setup-uri, estimări de timp, CSV.
- Breakdown, programare + DOOD, buget, call sheets, coverage cu cadre sugerate la un click.
- **Export storyboard**: PDF grilă, PNG contact sheet, HTML, CSV, JSON. **Pachet de producție**: zip festival/CNC/vânzări.

<table>
<tr>
<td width="50%"><img src="docs/assets/board-dropdown.png" alt="Shot-size dropdown"><br><sub><b>Mărime cadru: WS, MS, CU, ECU…</b></sub></td>
<td width="50%"><img src="docs/assets/storyboard-export.png" alt="Storyboard export dialog"><br><sub><b>Export storyboard</b></sub></td>
</tr>
</table>

<a id="analyze"></a>

<img src="docs/assets/headers/analyze-ro.png" alt="4 · Analyze" width="100%">

- **Script Doctor**: constatări locale, pe reguli, cu dovezi și click-to-jump. Scenariul rămâne pe PC-ul tău.
- Avertismente de continuitate, table read cu voci per personaj, analytics, tracker Bechdel, estimare durată.

<table>
<tr>
<td width="50%"><img src="docs/assets/doctor.png" alt="Script Doctor"><br><sub><b>Script Doctor</b></sub></td>
<td width="50%"><img src="docs/assets/analytics.png" alt="Analytics"><br><sub><b>Analytics</b></sub></td>
</tr>
</table>

<a id="launcher-de-proiecte"></a>

<img src="docs/assets/headers/launcher-ro.png" alt="Launcher de proiecte" width="100%">

Bibliotecă tip Resolve înainte să intri în proiect: carduri-poster, căutare, sortare, template-uri (lungmetraj, scurt, TV, sitcom, teatru, comic) și un proiect-exemplu complet.

<img src="docs/assets/launcher.png" alt="Scenarist project launcher">

<a id="comparație"></a>

<img src="docs/assets/headers/comparison-ro.png" alt="Comparație" width="100%">

Cinstit, inclusiv unde Scenarist e în urmă:

| | **Scenarist** | Final Draft |
|---|---|---|
| Preț | **Gratuit** | Licență plătită |
| Licență | Open source, GPL-3.0 | Proprietară |
| Storyboard + shot list + coverage | Încorporate, sincronizate cu scenele | Instrumente separate / add-on-uri |
| Analiză scenariu | Doctor local, continuitate, table read | Rapoarte de bază |
| Colaborare | LAN în timp real + sync pe folder | Cloud, matur |
| Semnare cod | Încă nu — un avertisment SmartScreen | Semnat |
| Fidelitate paginare | Bazată pe dovezi, în îmbunătățire | Referința industriei |
| Suport | GitHub issues | Suport comercial |

Construit spre paritate cu Final Draft, Fade In, WriterDuet și Arc Studio,
cu o interfață mai calmă: **78 Have / 11 Partial / 1 Missing** din 90 de funcții
urmărite ([matricea de paritate](desktop/FEATURE-PARITY.md)).

<a id="instalare"></a>

<img src="docs/assets/headers/install-ro.png" alt="Instalare" width="100%">

> **Build-uri nesemnate.** Windows SmartScreen / macOS Gatekeeper avertizează la prima
> lansare a fiecărui build descărcat — normal până la un certificat de
> semnare. O versiune nouă e un fișier nou, deci avertismentul poate
> reveni după actualizare; e vorba de certificatul lipsă, nu de
> comportamentul aplicației.

| Platformă | Descărcare | Prima lansare |
|---|---|---|
| **Windows** | [`Scenarist-Setup-x64.exe`](https://github.com/FredyIBBI/scenarist/releases/latest) sau zip portabil | *More info → Run anyway* |
| **macOS** | [`Scenarist-macOS-universal.zip`](https://github.com/FredyIBBI/scenarist/releases/latest) (Apple Silicon + Intel), sau nativ [`arm64`](https://github.com/FredyIBBI/scenarist/releases/latest) / Intel [`x64`](https://github.com/FredyIBBI/scenarist/releases/latest) | Click dreapta pe aplicație → *Open* |
| **Linux** | [`Scenarist-Linux-x64.tar.gz`](https://github.com/FredyIBBI/scenarist/releases/latest) | Dezarhivează, rulează `./Scenarist` |

Pe Windows, installerul e per-utilizator (fără drepturi de admin,
instalează în `%LOCALAPPDATA%\Programs\Scenarist`) și adaugă
scurtături plus deschiderea proiectelor `.scenarist` cu dublu-click.
Zip-ul portabil e doar folderul programului — fără scurtături sau
asociere de fișiere — iar o actualizare din aplicație, pornită din
copia portabilă, instalează versiunea nouă per-utilizator și o
relansează pe aceea. Proiectele și setările stau în afara folderului
programului în ambele cazuri, deci actualizarea sau dezinstalarea nu
le atinge niciodată.

Doar PC — desktop Windows, macOS și Linux. Fără versiune de telefon, prin design.

<a id="formate"></a>

<img src="docs/assets/headers/formats-ro.png" alt="Formate" width="100%">
| Format | Import | Export | Note |
|---|---|---|---|
| **Scenarist `.scenarist`** | Da | Da | **Partajează tot proiectul 1:1 într-un singur fișier**: scenariu, storyboard + imagini de referință, cadre, breakdown, program, buget, bible, comentarii, snapshot-uri. Dublu-click pentru deschidere. |
| Fountain `.fountain` | Da | Da | Format nativ: pagină de titlu, note, boneyard, dialog dual |
| Final Draft `.fdx` | Da | Yes | Structură FD autentică, revizii, numere de scenă |
| PDF | — | Da | Print-ready, watermark, culori de revizie, ș/ț |
| DOCX / RTF / HTML / TXT | Da | Yes | |
| Highland / Celtx / Fade In | Da | — | Import best-effort |
| CSV / JSON | — | Da | Rapoarte, shot list, storyboard, backup |



<a id="scurtături-de-tastatură"></a>

<img src="docs/assets/headers/shortcuts-ro.png" alt="Scurtături de tastatură" width="100%">
| Scurtătură | Acțiune |
|---|---|
| `Enter` / `Tab` / `Shift+Tab` | Elementul următor / ciclează tipul |
| `Ctrl/Cmd+1–7` | Slugline, acțiune, personaj, paranteză, dialog, tranziție, cadru |
| `Ctrl/Cmd+D` | Dialog dual |
| `Ctrl/Cmd+K` | Paleta de comenzi |
| `Ctrl+Shift+Space` or `/` | Snippet picker |
| `Ctrl/Cmd+E` | Export PDF |
| `Ctrl/Cmd+S` | Salvează (`.fountain` implicit) |
| `Ctrl+Shift+J` | Banda de storyboard on/off |
| `Esc` | Închide meniul / înapoi la launcher |



<a id="status-și-roadmap"></a>

<img src="docs/assets/headers/status-ro.png" alt="Stare și planuri" width="100%">
- **Semnarea codului** e singurul Missing — cere certificat plătit și verificare de identitate.
- Sync-ul cloud e pe folder; colaborarea în timp real e doar LAN.
- Script Doctor e analiză locală pe reguli, nu LLM — prin design, pentru intimitate.
- Paginarea linie-cu-linie Final Draft e bazată pe dovezi și se îmbunătățește; perechea FD12/13 FDX+PDF e poarta rămasă.

Roadmap: semnare cod · poarta de fidelitate FD · actor sides · calculator lentilă/FOV ·
animatic (board + table read) · subtitrări SRT · tracker festivaluri.



<a id="faq"></a>

<img src="docs/assets/headers/faq-ro.png" alt="FAQ" width="100%">

<details>
<summary><b>Scenariul meu e urcat undeva?</b></summary>
<br>Nu. Local-first: fișierele stau pe discul tău. Sync-ul opțional folosește folderul tău cloud; colaborarea e doar LAN.
</details>

<details>
<summary><b>Deschide fișiere Final Draft?</b></summary>
<br>Da. Importul <code>.fdx</code> citește structura autentică Final Draft — corp, pagină de titlu, dialog dual, revizii — iar exportul are forma unui fișier Final Draft.
</details>

<details>
<summary><b>De ce mă avertizează Windows?</b></summary>
<br>Build-ul e nesemnat (vezi Instalare). Avertismentul e despre certificatul lipsă, nu despre comportamentul aplicației.
</details>

<details>
<summary><b>Diacritice românești?</b></summary>
<br>Suport complet ș/ț cu virgulă dedesubt în editor, Fountain, FDX și PDF. Toată interfața e în română.
</details>

<details>
<summary><b>De unde vin biografiile personajelor?</b></summary>
<br>De la tine. Profilurile apar automat când personajul vorbește prima dată, dar câmpurile de biografie pornesc goale — Scenarist nu le inventează niciodată.
</details>

<details>
<summary><b>Chiar e gratuit?</b></summary>
<br>Da — GPL-3.0, vibe-coded cu AI ca alternativă gratuită la programele plătite de scenaristică. Folosește-l, studiază-l, împarte-l, modifică-l; modificările distribuite rămân libere.
</details>

<a id="dezvoltare"></a>

<img src="docs/assets/headers/development-ro.png" alt="Dezvoltare" width="100%">

```bash
npm test                      # motor core — TypeScript, zero dependențe
node --test desktop/tests/*.js  # aplicația desktop
```

`src/` motoare core · `desktop/` aplicația Electron · `docs/` site-ul.
QA: matrice de randare (17 vederi × 3 teme × EN/RO) **plus** audit exhaustiv
de interacțiune — fiecare control apăsat, fiecare dropdown deschis
(1.458 controale, 0 eșecuri la v2.4.7). Vezi [CONTRIBUTING.md](CONTRIBUTING.md)
și [ARCHITECTURE.md](ARCHITECTURE.md).

<a id="licență"></a>

<img src="docs/assets/headers/license-ro.png" alt="Licență" width="100%">

[GNU General Public License v3.0](LICENSE) · Copyright © 2026 Fredy

---

<div align="center">
<img src="docs/assets/logo.svg" width="48" alt="Scenarist logo">
<br><sub><b>Scenarist</b> — scrie filmul, planifică filmarea.<br>Gratuit, vibe-coded cu AI, GPL-3.0.</sub>
</div>
