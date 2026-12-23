#!/usr/bin/env bash
# Package Scenarist as a portable Windows program (Electron win32-x64),
# and, if makensis is available, also build the NSIS installer.
# Output: dist/Scenarist-Windows-x64.zip (+ dist/Scenarist-Setup-x64.exe)
set -euo pipefail
ELECTRON_VERSION="35.7.5"
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
CACHE="$ROOT/desktop/.cache"; mkdir -p "$CACHE" "$ROOT/dist"
ZIP="$CACHE/electron-v${ELECTRON_VERSION}-win32-x64.zip"
URL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip"
if [ ! -s "$ZIP" ]; then echo "Downloading Electron $ELECTRON_VERSION (win32-x64)..."; curl -fL --retry 2 -o "$ZIP" "$URL"; fi
OUT="$ROOT/dist/Scenarist-Windows-x64"
rm -rf "$OUT"; mkdir -p "$OUT"
unzip -q "$ZIP" -d "$OUT"
mv "$OUT/electron.exe" "$OUT/Scenarist.exe"
rm -f "$OUT/resources/default_app.asar"
rm -rf "$OUT/resources/app"; mkdir -p "$OUT/resources/app"
cp -r app/. "$OUT/resources/app/"
cp scenarist.ico "$OUT/scenarist.ico"
cat > "$OUT/README.txt" <<'EOF'
Scenarist 2.4.0 - portable Windows program
==========================================
1. Extract the whole folder (do not run from inside the zip).
2. Double-click Scenarist.exe.
3. If Windows SmartScreen warns (unsigned program): "More info" -> "Run anyway".
Save writes .fountain. Export PDF (Ctrl+E) saves a real .pdf file;
File menu also exports Word (.docx) and RTF (.rtf), and prints index
cards, storyboard and schedule. Production menu: Beat Board, Schedule, Lock Pages/Scenes, Sync Folder,
LAN Collaboration. New in 2.3.1: UI bug-fix pass (200% zoom/narrow chrome, scrollable menus, Write strip captions, launcher truncation, beat fit). Previously 2.3.0: Export Storyboard — PDF grid, PNG contact sheet, HTML, CSV/JSON, per board/scene, A4/Letter landscape/portrait. Previously 2.2.1: deep bug-fix pass (collab convergence, pagination, parsers, IPC/security hardening). Previously 2.2.0: vector logo + intensive bug fixes. Previously 2.1.0: storyboard frame strip at the bottom of the Write tab + every scene auto-appears as a board card. Previously 2.0.1: visual defect fixes. Previously 2.0.0: redesigned UI (Linear-minimal light + director-cinematic dark, warm-white page, act-grouped navigator, shot frame thumbnails + storyboard strip). Previously 1.9.1: modern themed scrollbars, decluttered views, 7-step first-open tutorial with replay. Previously 1.9.0: project launcher library (grid/list poster cards, search/sort, duplicate/rename/delete, example pinned) + branded installer with launch option. Previously 1.8.0: writing starter (54 snippets + custom, slugline builder, cue extensions), shot templates, example project, advanced shot list, compact elegant storyboard, first logo as-is. Previously 1.7.0: storyboard whiteboard + logo. Previously 1.6.0: maximum-quality hardening. Previously 1.5.0: director workflow (Coverage, Script Doctor, Table Read, Continuity, Production Package). Previously 1.4.0: minimalist workflow + icons + intensive QA.
Budget, Call Sheets, sync folder, LAN collab, auto-update check.
File > Save Project Backup (.json) keeps shot list / breakdown / snapshots.
EOF
cat > "$OUT/CITESTE-MA.txt" <<'EOF'
Scenarist 2.4.0 - program Windows portabil (interfata EN/RO)
==================================================================
1. Dezarhiveaza tot folderul (nu rula din interiorul zip-ului).
2. Dublu-click pe Scenarist.exe.
3. Daca Windows SmartScreen avertizeaza (program nesemnat): "More info" -> "Run anyway".
Salvarea (Ctrl+S) scrie .fountain. Export PDF (Ctrl+E) salveaza un fisier .pdf real;
meniul File exporta si Word (.docx) / RTF (.rtf) si tipareste index cards,
storyboard si schedule. Meniul Production: Beat Board, Schedule, Lock Pages/Scenes, Sync,
Colaborare LAN. Nou in 2.3.1: corectii bug-uri UI (zoom 200%/fereastra ingusta, meniuri scrollabile, banda Write, launcher, beat fit). Anterior 2.3.0: Export Storyboard — PDF grila, PNG contact sheet, HTML, CSV/JSON, pe panou/scene, A4/Letter peisaj/portret. Anterior 2.2.1: corectii profunde de bug-uri (convergenta colaborare, paginare, parsere, securitate IPC). Anterior 2.2.0: logo vectorial + corectii intensive. Anterior 2.1.0: banda de cadre storyboard jos in tabul Scrie + fiecare scena apare automat ca card pe board. Anterior 2.0.1: corectii vizuale. Anterior 2.0.0: interfata redesenata (light minimal tip Linear + dark cinematic de regizor, pagina alb-cald, navigator pe acte, thumbnail-uri de cadre + banda storyboard). Anterior 1.9.1: bare de scroll moderne, vederi declutter, tutorial de prima deschidere in 7 pasi. Anterior 1.9.0: launcher cu biblioteca de proiecte (carduri poster grila/lista, cautare/sortare, duplicare/redenumire/stergere, exemplu fixat) + installer cu branding. Anterior 1.8.0: ajutor de scriere (54 fragmente + personalizate, constructor slugline, extensii cue), sabloane de cadre, proiect exemplu, lista avansata de cadre, storyboard compact elegant, primul logo ca atare. Anterior 1.7.0: storyboard whiteboard + logo. Anterior 1.6.0: calitate maxima. Anterior 1.5.0: flux de regizor (Acoperire, Doctor de scenariu, Lectura la masa, Continuitate, Pachet de productie). Anterior 1.4.0: workflow minimalist + iconite + QA intensiv.
Buget, Foi de chemare, sincronizare, colaborare, verificare actualizari.
Diacriticele romanesti merg complet in scenarii.
EOF
cd "$ROOT/dist" && rm -f Scenarist-Windows-x64.zip && zip -qr Scenarist-Windows-x64.zip Scenarist-Windows-x64
echo "Portable: $ROOT/dist/Scenarist-Windows-x64.zip"
ls -lh "$ROOT/dist/Scenarist-Windows-x64.zip"
if command -v makensis >/dev/null 2>&1; then
  APP_VERSION="$(python3 -c "import json;print(json.load(open('$ROOT/desktop/app/package.json'))['version'])")"
  echo "Building NSIS installer v$APP_VERSION..."
  python3 "$ROOT/desktop/tools/make-installer-assets.py" "$APP_VERSION"
  (cd "$ROOT/desktop" && makensis -V2 -DVERSION="$APP_VERSION" installer.nsi)
  ls -lh "$ROOT/dist/Scenarist-Setup-x64.exe"
else
  echo "makensis not available - installer skipped (installer.nsi is ready)."
fi
