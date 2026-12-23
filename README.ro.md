<div align="center">

<img src="docs/assets/hero.png" alt="Scenarist — Scrie filmul. Planifică filmarea." width="100%">

# Scenarist

**Scenaristică + pre-producție pentru regizori.**
Scrie scenariul, planifică acoperirea, fă storyboard-ul și exportă pachetul de producție — într-o singură aplicație desktop pentru PC — Windows, macOS și Linux.

**Gratuit și open source (GPL-3.0), vibe-coded cu AI** — alternativă gratuită la Final Draft și alte programe plătite de scenaristică, pentru cineaști care n-ar trebui să plătească ca să scrie.

[![Versiune](https://img.shields.io/badge/versiune-2.3.2-e86a10)](CHANGELOG.md)
[![Platforme](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-suportate-141416)](#instalare)
[![Formate](https://img.shields.io/badge/Fountain%20%7C%20FDX%20%7C%20PDF-nativ-141416)](#formate)
[![Teste](https://img.shields.io/badge/teste-336%20desktop%20%2B%20311%20core-2ea44f)](#dezvoltare)
[![Licență: GPL v3](https://img.shields.io/badge/licen%C8%9B%C4%83-GPL--3.0-blue)](#licență)

[Descărcare](#instalare) · [Funcții](#funcții) · [Capturi](#capturi-de-ecran) · [Comparație](#comparație) · [Scurtături](#scurtături-de-tastatură) · [Întrebări](#întrebări) · [English](README.md)

</div>

---

## De ce Scenarist?

Majoritatea programelor de scenaristică se opresc la pagină. Regizorii nu.
Scenarist ține scenariul în centru și construiește filmarea în jurul lui:
fiecare scenă scrisă apare pe board-ul de storyboard, cadrele se leagă de
scene, acoperirea e punctată, iar proiectul întreg se exportă ca pachet de
festival/producție.

- **Local și privat** — scenariul nu pleacă de pe calculatorul tău. Fără cont, fără cloud obligatoriu.
- **Pentru regizori** — shot list, storyboard whiteboard, coverage, continuity, table read.
- **Formate industriale** — Fountain și Final Draft `.fdx` import/export, PDF print-ready cu culori de revizie.
- **Interfață calmă** — Write → Plan → Produce → Analyze, paletă de comenzi pentru tot.
- **Română + engleză** — interfață completă în ambele limbi, diacritice corecte (ș/ț) peste tot, inclusiv în PDF.

> Toate capturile de pe pagina asta sunt din build-ul real curent, proiectul
> exemplu *The Last Reel* — fără mockup-uri, fără UI generat.

## Capturi de ecran

| Write — scenariu + bandă de cadre | Launcher — bibliotecă de proiecte |
|---|---|
| ![Editor](docs/assets/editor.png) | ![Launcher](docs/assets/launcher.png) |

| Storyboard whiteboard | Shot list + breakdown |
|---|---|
| ![Storyboard](docs/assets/storyboard.png) | ![Producție](docs/assets/production.png) |

| Coverage | Script Doctor |
|---|---|
| ![Coverage](docs/assets/coverage.png) | ![Script Doctor](docs/assets/doctor.png) |

<details>
<summary>Mai multe capturi</summary>

| Editor dark | Snippet picker | Corkboard |
|---|---|---|
| ![Editor dark](docs/assets/editor-dark.png) | ![Snippets](docs/assets/snippet.png) | ![Corkboard](docs/assets/corkboard.png) |

| Beat board | Bible personaje | Schedule / stripboard |
|---|---|---|
| ![Beats](docs/assets/beats.png) | ![Bible](docs/assets/bible.png) | ![Schedule](docs/assets/schedule.png) |

| Continuitate | Buget | Table read |
|---|---|---|
| ![Continuitate](docs/assets/continuity.png) | ![Buget](docs/assets/budget.png) | ![Table read](docs/assets/table-read.png) |

| Analytics | Pachet producție | Export storyboard |
|---|---|---|
| ![Analytics](docs/assets/analytics.png) | ![Pachet](docs/assets/package.png) | ![Export](docs/assets/storyboard-export.png) |

</details>

## Funcții

<img src="docs/assets/headers/write-ro.png" alt="01 · Scrie — Pagina, cu filmul sub ea." width="100%">

### Scrie

- Formatare industrială: Courier 12pt, paginare exactă, control orphan/widow, dialog împărțit cu `(MORE)` / `(CONT'D)`, optimi de pagină, dialog dual.
- Mașină de stări Enter/Tab, SmartType, auto-(CONT'D), Ctrl/Cmd+1–7 pentru elemente.
- **Writing starter**: 54 de snippet-uri (cadre, dialog, tranziții, structuri) cu `Ctrl+Shift+Space` sau `/`, plus snippet-uri proprii și template-uri de cadre.
- Căutare/înlocuire (regex), dicționar propriu, typewriter scrolling, focus pe paragraf, Zen.
- Teme: light (Linear-minimal), dark (charcoal de regizor), sepia. Scrollbar-uri tematice, tutorial la prima deschidere.

| Snippet picker | Tutorial prima deschidere |
|---|---|
| ![Snippet picker](docs/assets/snippet.png) | ![Tutorial](docs/assets/tutorial.png) |

<img src="docs/assets/headers/plan-ro.png" alt="02 · Planifică — Structură pe care o poți muta." width="100%">

### Planifică

- Corkboard, beat board, outline, fire narative, bible personaje/locații, scratchpad/boneyard.
- **Bandă de storyboard sub pagină** — cadrele scenei curente în timp ce scrii; click sare la scenă, dublu-click deschide board-ul.
- **Fiecare scenă scrisă apare automat pe board**, sincronizată cu slugline-ul, înlănțuită C1 → C2 → C3.

| Corkboard | Beat board |
|---|---|
| ![Corkboard](docs/assets/corkboard.png) | ![Beat board](docs/assets/beats.png) |

<img src="docs/assets/headers/produce-ro.png" alt="03 · Produ — C1 taie la C2." width="100%">

### Produ

- **Storyboard whiteboard**: carduri C1, C2, C3… cu imagini de referință, săgeți elegante (cut / match cut / camera move / dissolve…), pan/zoom/minimap, mai multe board-uri.
- **Shot list avansat**: status, duble + dubla încercuită, note de continuitate, grupare setup-uri, estimări de timp, filtre, CSV.
- Breakdown cu sugestii accept/reject, stripboard + DOOD, buget, call sheet-uri.
- **Coverage**: scor per scenă, goluri cu severitate, cadre sugerate la un click.
- **Export storyboard**: PDF grilă, PNG contact sheet, HTML, CSV, JSON — per board sau per scenă, A4/Letter.
- **Pachet de producție**: profiluri festival / CNC / vânzări, verificare completitudine, zip cu PDF + Fountain + FDX + rapoarte.

| Dropdown mărime cadru, funcțional | Dialog export |
|---|---|
| ![Dropdown board](docs/assets/board-dropdown.png) | ![Export storyboard](docs/assets/storyboard-export.png) |

![Export storyboard contact sheet](docs/assets/contact-sheet.png)

<img src="docs/assets/headers/analyze-ro.png" alt="04 · Analizează — Note cu dovezi." width="100%">

### Analizează

- **Script Doctor** (local, pe reguli — scenariul rămâne pe calculatorul tău): constatări cu dovezi și click-to-jump.
- Cronologii de continuitate și avertizări, table read cu voci per personaj, analytics (distribuție dialog, ritm, Bechdel, estimare durată).

| Continuitate | Analytics |
|---|---|
| ![Continuitate](docs/assets/continuity.png) | ![Analytics](docs/assets/analytics.png) |

### Launcher de proiecte

Bibliotecă de proiecte tip Resolve, înainte să intri în proiect: carduri-poster, căutare, sortare, duplicate/rename, template-uri (lungmetraj, scurt, TV oră/jumătate, sitcom, teatru, comic) și un proiect exemplu complet — *The Last Reel*.

![Launcher](docs/assets/launcher.png)

<img src="docs/assets/headers/compare-ro.png" alt="Comparație — Gratuit, și cinstit despre asta." width="100%">

## Comparație

Cinstit, inclusiv unde Scenarist e în urmă:

| | Scenarist | Final Draft |
|---|---|---|
| Preț | Gratuit | Licență plătită |
| Licență | Open source, GPL-3.0 | Proprietară |
| Storyboard + shot list + coverage | Integrate, sincronizate cu scenele | Unelte separate / add-on-uri |
| Analiză scenariu | Script Doctor local, continuitate, table read | Rapoarte de bază |
| Colaborare | LAN în timp real + sync pe folder | Colaborare cloud, matură |
| Semnare cod | Încă nu — SmartScreen/Gatekeeper avertizează o dată | Semnat |
| Fidelitate paginare | Bazată pe dovezi, în îmbunătățire; poarta FD12/13 deschisă | Referința industriei |
| Suport | Issue-uri GitHub, comunitate | Suport comercial |

Scenarist e construit spre paritate cu Final Draft, Fade In, WriterDuet și
Arc Studio, cu interfață mai calmă. Autoevaluare curentă:
**78 Have / 11 Partial / 1 Missing** din 90 de funcții urmărite
(vezi `desktop/FEATURE-PARITY.md`).

<img src="docs/assets/headers/formats-ro.png" alt="Formate — Fișierele rămân ale tale." width="100%">

## Formate

| Format | Import | Export | Note |
|---|---|---|---|
| Fountain `.fountain` | Da | Da | Format nativ de lucru, pagină de titlu, note, boneyard, dialog dual |
| Final Draft `.fdx` | Da | Da | Structură FD reală, revizii, numere de scenă, dialog dual |
| PDF | — | Da | Print-ready, watermark, culori/asteriscuri revizie, diacritice românești |
| DOCX / RTF / HTML / TXT | Da | Da | |
| Highland / Celtx / Fade In | Da | — | Import best-effort |
| CSV / JSON | — | Da | Rapoarte, shot list, storyboard, backup proiect |

<img src="docs/assets/headers/install-ro.png" alt="Instalare — Deschide biblioteca de proiecte." width="100%">

## Instalare

> Build-urile sunt momentan **nesemnate**. Windows SmartScreen și macOS Gatekeeper vor avertiza la prima pornire — e de așteptat până există un certificat de semnare. Verifică SHA-256 din notele release-ului dacă vrei siguranță.

**Windows** — descarcă `Scenarist-Setup-x64.exe` din [Releases](https://github.com/FredyIBBI/scenarist/releases) și rulează-l (instalare per-utilizator, fără admin). SmartScreen: *More info → Run anyway*. Există și varianta portabilă `Scenarist-Windows-x64.zip`.

**macOS** — descarcă `Scenarist-macOS-x64.zip`, dezarhivează, click dreapta pe aplicație → *Open* (doar prima dată).

**Linux** — descarcă `Scenarist-Linux-x64.tar.gz`, extrage, rulează `./Scenarist`.

## Scurtături de tastatură

| Scurtătură | Acțiune |
|---|---|
| `Enter` / `Tab` / `Shift+Tab` | Element următor / schimbă tipul elementului |
| `Ctrl/Cmd+1–7` | Slugline, acțiune, personaj, paranteză, dialog, tranziție, cadru |
| `Ctrl/Cmd+D` | Dialog dual |
| `Ctrl/Cmd+K` | Paletă de comenzi (tot) |
| `Ctrl+Shift+Space` sau `/` | Snippet picker |
| `Ctrl/Cmd+E` | Export PDF |
| `Ctrl/Cmd+S` | Salvare (`.fountain` implicit) |
| `Ctrl+Shift+J` | Bandă storyboard în Write |
| `Esc` | Închide meniul / întoarce-te la launcher |

## Status — paritate cinstită

Limite cunoscute, direct:
- **Semnarea codului** e singurul element Missing — cere certificat plătit și verificare de identitate.
- Sync-ul cloud e pe folder (Google Drive/Dropbox/OneDrive local); colaborarea în timp real e doar LAN.
- Script Doctor e analiză locală pe reguli, nu LLM — intenționat, pentru confidențialitate.
- Fidelitatea paginării linie-cu-linie față de Final Draft e bazată pe dovezi și se îmbunătățește; o pereche FD12/13 FDX+PDF rămâne poarta de validare.

## Roadmap

- [ ] Semnare cod (Windows + macOS)
- [ ] Închiderea porții de fidelitate Final Draft 12/13
- [ ] Actor sides / exporturi audiție
- [ ] Calculator lentile & FOV
- [ ] Animatic: sincron storyboard + table read
- [ ] Subtitrări SRT din dialog
- [ ] Tracker deadline-uri festivaluri

## Dezvoltare

```bash
# Motor core (TypeScript, zero dependențe, Node ≥ 22)
npm test

# Teste aplicație desktop
node --test desktop/tests/*.js
```

- `src/` — core fără framework: schemă, mașină de stări tastatură, paginare, motoare Fountain/FDX/PDF, breakdown, coverage, script doctor, continuitate, scheduling, bugetare.
- `desktop/` — aplicația Electron (launcher, editor, board, producție, analiză), set propriu de iconițe SVG, i18n EN/RO.
- `docs/` — site-ul GitHub Pages. Headerele de secțiune sunt compuse din capturi reale cu `docs/tools/make-readme-headers.py` — fără imagini generate.
- Standard QA: matrice de randare (17 vederi × 3 teme × EN/RO) **plus** audit exhaustiv de interacțiune — fiecare control apăsat, fiecare dropdown deschis (1.383 controale, 0 eșecuri la v2.3.2).

Vezi [CONTRIBUTING.md](CONTRIBUTING.md) și [ARCHITECTURE.md](ARCHITECTURE.md).

<img src="docs/assets/headers/faq-ro.png" alt="Întrebări — Întrebat, răspuns direct." width="100%">

## Întrebări

![Tutorial prima deschidere](docs/assets/tutorial.png)

**Scenariul meu e încărcat undeva?** Nu. Scenarist e local-first; fișierele stau pe discul tău. Sync-ul opțional folosește folderul tău cloud; colaborarea e doar LAN.

**Deschide fișiere Final Draft?** Da — importul `.fdx` citește structura reală Final Draft (conținut, pagină de titlu, dialog dual, revizii), iar exportul are forma unui fișier Final Draft.

**De ce avertizează Windows?** Build-ul e nesemnat (vezi Instalare). Avertismentul e despre certificatul lipsă, nu despre comportamentul aplicației.

**Diacritice românești?** Suport complet cu ș/ț cu virgulă dedesubt în editor, Fountain, FDX și PDF. Interfață disponibilă în română.

**De unde vin biografiile personajelor?** De la tine. Profilurile se creează automat când un personaj vorbește prima dată, dar câmpurile de biografie pornesc goale — Scenarist nu le inventează niciodată. Proiectul exemplu are biografii fictive ca demo.

**E chiar gratuit?** Da — GPL-3.0. Folosește-l, studiază-l, distribuie-l, modifică-l. Modificările distribuite rămân libere sub aceiași termeni.

## Licență

Scenarist este software liber și open source, publicat sub
[GNU General Public License v3.0](LICENSE).

Copyright © 2026 Fredy.

Poți folosi, studia, distribui și modifica Scenarist. Dacă distribui o
versiune modificată, ea trebuie să rămână software liber sub aceiași
termeni GPL-3.0, cu codul-sursă disponibil.

---

<div align="center">
<img src="docs/assets/logo.svg" width="56" alt="Logo Scenarist">
<br><sub>Scenarist — scrie filmul, planifică filmarea. Gratuit, vibe-coded cu AI, GPL-3.0.</sub>
</div>
