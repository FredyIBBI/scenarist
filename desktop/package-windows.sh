#!/usr/bin/env bash
# Package Scenarist as a portable Windows program (Electron win32-x64)
# plus the NSIS installer. makensis is REQUIRED: silently skipping it
# used to leave a stale Scenarist-Setup-x64.exe in dist/ that looked
# like a fresh build. Stale Windows artifacts are deleted up front, so
# any failure below leaves no artifact masquerading as current.
# Output: dist/Scenarist-Windows-x64.zip + dist/Scenarist-Setup-x64.exe
set -euo pipefail
ELECTRON_VERSION="35.7.5"
# Pinned from the official Electron v35.7.5 SHASUMS256.txt; update
# together with ELECTRON_VERSION (build fails closed without a pin).
ELECTRON_WIN_SHA256="b87b2d6167845ece1d373eb37f5ce49868a07ec90203de44b6bd415d6c673c6d"
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
CACHE="$ROOT/desktop/.cache"; mkdir -p "$CACHE" "$ROOT/dist"
# Single source of truth: app/package.json. Sync desktop/package.json
# from it so the two can never drift apart again.
APP_VERSION="$(python3 - <<'PYEOF'
import json, re, sys
app = json.load(open('app/package.json'))['version']
assert re.fullmatch(r'\d+\.\d+\.\d+', app), f'bad app version: {app!r}'
desk = json.load(open('package.json'))
if desk.get('version') != app:
    desk['version'] = app
    with open('package.json', 'w') as f:
        json.dump(desk, f, indent=2); f.write('\n')
    print(f'synced desktop/package.json version -> {app}', file=sys.stderr)
print(app)
PYEOF
)"
echo "Packaging Scenarist $APP_VERSION (Windows x64, Electron $ELECTRON_VERSION)"
rm -f "$ROOT/dist/Scenarist-Windows-x64.zip" "$ROOT/dist/Scenarist-Setup-x64.exe"
ZIP="$CACHE/electron-v${ELECTRON_VERSION}-win32-x64.zip"
URL="https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-win32-x64.zip"
verify_electron_zip() { echo "$ELECTRON_WIN_SHA256  $1" | sha256sum -c - >/dev/null 2>&1; }
if [ -s "$ZIP" ] && ! verify_electron_zip "$ZIP"; then
  echo "Cached Electron zip failed SHA-256 check; discarding: $ZIP" >&2; rm -f "$ZIP"
fi
if [ ! -s "$ZIP" ]; then
  echo "Downloading Electron $ELECTRON_VERSION (win32-x64)..."
  # .part + verify + rename: an interrupted download must never be
  # mistaken for a complete cached zip on the next run.
  rm -f "$ZIP.part"
  curl -fL --retry 2 -o "$ZIP.part" "$URL"
  if ! verify_electron_zip "$ZIP.part"; then
    echo "Downloaded Electron zip SHA-256 mismatch; refusing it." >&2
    rm -f "$ZIP.part"; exit 1
  fi
  unzip -t -q "$ZIP.part" >/dev/null
  mv "$ZIP.part" "$ZIP"
fi
OUT="$ROOT/dist/Scenarist-Windows-x64"
rm -rf "$OUT"; mkdir -p "$OUT"
unzip -q "$ZIP" -d "$OUT"
mv "$OUT/electron.exe" "$OUT/Scenarist.exe"
rm -f "$OUT/resources/default_app.asar"
rm -rf "$OUT/resources/app"; mkdir -p "$OUT/resources/app"
cp -r app/. "$OUT/resources/app/"
cp scenarist.ico "$OUT/scenarist.ico"
# Payload sanity: the bundled app must be the version we claim to ship
# (the installer re-checks this at install time too).
python3 - "$OUT/resources/app/package.json" "$APP_VERSION" <<'PYEOF'
import json, sys
got = json.load(open(sys.argv[1]))['version']
assert got == sys.argv[2], f'payload version {got} != APP_VERSION {sys.argv[2]}'
PYEOF
test -s "$OUT/Scenarist.exe" && test -s "$OUT/resources/app/main.js"
# Exe metadata: renamed electron.exe still says "Electron" in its
# version resource. Patch it when rcedit is available (RCEDIT=/path or
# on PATH; on Linux that means a wine wrapper); otherwise say so plainly
# instead of pretending. The installer exe metadata is set by NSIS VI*.
RCEDIT_BIN="${RCEDIT:-$(command -v rcedit || true)}"
if [ -n "$RCEDIT_BIN" ]; then
  "$RCEDIT_BIN" "$OUT/Scenarist.exe" \
    --set-version-string ProductName "Scenarist" \
    --set-version-string FileDescription "Scenarist" \
    --set-version-string CompanyName "Scenarist" \
    --set-version-string OriginalFilename "Scenarist.exe" \
    --set-file-version "$APP_VERSION.0" \
    --set-product-version "$APP_VERSION.0" \
    --set-icon scenarist.ico
  echo "Scenarist.exe version metadata set via rcedit."
else
  echo "WARNING: rcedit not found; Scenarist.exe version metadata still says Electron (installer metadata is correct)." >&2
fi
cat > "$OUT/README.txt" <<EOF
Scenarist $APP_VERSION - portable Windows program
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
cat > "$OUT/CITESTE-MA.txt" <<EOF
Scenarist $APP_VERSION - program Windows portabil (interfata EN/RO)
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
MAKENSIS_BIN="${MAKENSIS:-$(command -v makensis || true)}"
if [ -z "$MAKENSIS_BIN" ] && [ -x "$CACHE/bin/makensis" ]; then
  MAKENSIS_BIN="$CACHE/bin/makensis"
fi
if [ -z "$MAKENSIS_BIN" ]; then
  echo "ERROR: makensis not found (PATH, \$MAKENSIS, or .cache/bin/makensis)." >&2
  echo "Install NSIS (e.g. apt install nsis) — the installer is not optional;" >&2
  echo "skipping it would leave a stale Scenarist-Setup-x64.exe in dist/." >&2
  exit 1
fi
echo "Building NSIS installer v$APP_VERSION with $MAKENSIS_BIN..."
cd "$ROOT/desktop"
python3 "tools/make-installer-assets.py" "$APP_VERSION"
"$MAKENSIS_BIN" -V2 -DVERSION="$APP_VERSION" installer.nsi
test -s "$ROOT/dist/Scenarist-Setup-x64.exe"
ls -lh "$ROOT/dist/Scenarist-Setup-x64.exe"
sha256sum "$ROOT/dist/Scenarist-Windows-x64.zip" "$ROOT/dist/Scenarist-Setup-x64.exe"
# Update feed (dist/update.json, uploaded as a release asset next to
# the installer): generate it from the installer built in THIS run.
# Hand-writing it afterwards is how a stale sha256 ships — every
# in-app update then downloads the installer, fails verification and
# burns the 7-day attempted guard. Notes are preserved when an
# existing feed already describes this version. If the installer is
# code-signed after this step (SignPath), its hash changes and
# update.json MUST be regenerated from the signed file.
python3 - "$ROOT/dist/update.json" "$APP_VERSION" "$ROOT/dist/Scenarist-Setup-x64.exe" <<'PYEOF'
import hashlib, json, os, sys
feed_path, version, setup = sys.argv[1], sys.argv[2], sys.argv[3]
notes = f"Scenarist {version}"
try:
    old = json.load(open(feed_path))
    if old.get("version") == version and isinstance(old.get("notes"), str) and old["notes"]:
        notes = old["notes"]
except Exception:
    pass
digest = hashlib.sha256()
with open(setup, "rb") as f:
    for chunk in iter(lambda: f.read(1024 * 1024), b""):
        digest.update(chunk)
feed = {
    "version": version,
    "url": ("https://github.com/FredyIBBI/scenarist/releases/download/"
            f"v{version}/Scenarist-Setup-x64.exe"),
    "sha256": digest.hexdigest(),
    "notes": notes,
}
tmp = feed_path + ".part"
with open(tmp, "w") as f:
    json.dump(feed, f, indent=2); f.write("\n")
os.replace(tmp, feed_path)
print(f"Update feed: {feed_path} (v{version}, sha256 {feed['sha256']})")
PYEOF
