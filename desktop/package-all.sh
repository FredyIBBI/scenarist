#!/usr/bin/env bash
# Package Scenarist for Windows, Linux and macOS (Electron 35.7.5).
# macOS ships native Apple Silicon (arm64), Intel (x64) and a universal
# build: the old x64-only app ran under Rosetta on Apple Silicon and
# macOS warned that component will not work in a future macOS (28).
# Usage: bash package-all.sh [win] [linux] [mac]   (no args = all three)
# Output in ../dist/: Scenarist-Windows-x64.zip + Scenarist-Setup-x64.exe
# (makensis required for win), Scenarist-Linux-x64.tar.gz,
# Scenarist-macOS-arm64.zip, Scenarist-macOS-x64.zip and
# Scenarist-macOS-universal.zip. Stale artifacts for requested platforms are
# deleted up front so a failed build never leaves an old file looking
# fresh, and the final list fails if an expected artifact is missing.
# Electron downloads are cached in desktop/.cache/ (~100 MB per platform),
# SHA-256-verified against pins from the official SHASUMS256.txt.
# All builds are unsigned: SmartScreen (Windows) / Gatekeeper (macOS) will warn.
set -euo pipefail
ELECTRON_VERSION="35.7.5"
ELECTRON_LINUX_SHA256="368d155a2189e1056d111d334b712779e77066fce1f5ab935b22c4ef544eaa29"
ELECTRON_MAC_X64_SHA256="48a426bb5df999dd46c0700261a1a7f572b17581c4c0d1c28afade5ae600cdc9"
ELECTRON_MAC_ARM64_SHA256="2fe3a3cfad607a8c1627f6f2bb9834f959c665ef575b663206db11929634b92f"
cd "$(dirname "$0")"
DESKTOP="$(pwd)"
ROOT="$(cd .. && pwd)"
CACHE="$DESKTOP/.cache"
DIST="$ROOT/dist"
mkdir -p "$CACHE" "$DIST"
# Single source of truth: app/package.json (sync desktop/package.json).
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
verify_payload_version() { # $1 = resources/app/package.json
  python3 - "$1" "$APP_VERSION" <<'PYEOF'
import json, sys
got = json.load(open(sys.argv[1]))['version']
assert got == sys.argv[2], f'payload version {got} != APP_VERSION {sys.argv[2]}'
PYEOF
}

want_win=0; want_linux=0; want_mac=0
if [ "$#" -eq 0 ]; then
  want_win=1; want_linux=1; want_mac=1
else
  for arg in "$@"; do
    case "$arg" in
      win|windows) want_win=1 ;;
      linux) want_linux=1 ;;
      mac|macos|darwin) want_mac=1 ;;
      *) echo "Unknown platform: $arg (use win, linux, mac)" >&2; exit 2 ;;
    esac
  done
fi

# download <platform-zip-name> -> echoes cached zip path.
# .part + SHA-256 + unzip -t + rename: an interrupted/corrupt download
# is never mistaken for a complete cached zip.
download() {
  local name="$1" zip="$CACHE/$1" sha=""
  case "$name" in
    *linux-x64.zip) sha="$ELECTRON_LINUX_SHA256" ;;
    *darwin-x64.zip) sha="$ELECTRON_MAC_X64_SHA256" ;;
    *darwin-arm64.zip) sha="$ELECTRON_MAC_ARM64_SHA256" ;;
    *) echo "No pinned SHA-256 for $name; refusing." >&2; return 1 ;;
  esac
  if [ -s "$zip" ] && ! echo "$sha  $zip" | sha256sum -c - >/dev/null 2>&1; then
    echo "Cached $name failed SHA-256 check; discarding." >&2; rm -f "$zip"
  fi
  if [ ! -s "$zip" ]; then
    echo "Downloading $name ..." >&2
    rm -f "$zip.part"
    curl -fL --retry 2 -o "$zip.part" \
      "https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/$name"
    if ! echo "$sha  $zip.part" | sha256sum -c - >/dev/null 2>&1; then
      echo "Downloaded $name SHA-256 mismatch; refusing it." >&2
      rm -f "$zip.part"; return 1
    fi
    unzip -t -q "$zip.part" >/dev/null
    mv "$zip.part" "$zip"
  fi
  echo "$zip"
}

build_windows() {
  echo "=== Windows x64 ==="
  bash "$DESKTOP/package-windows.sh"
}

build_linux() {
  echo "=== Linux x64 ==="
  local zip out
  rm -f "$DIST/Scenarist-Linux-x64.tar.gz"
  zip="$(download "electron-v${ELECTRON_VERSION}-linux-x64.zip")"
  out="$DIST/Scenarist-Linux-x64"
  rm -rf "$out"; mkdir -p "$out"
  unzip -q "$zip" -d "$out"
  mv "$out/electron" "$out/Scenarist"
  chmod +x "$out/Scenarist"
  rm -f "$out/resources/default_app.asar"
  rm -rf "$out/resources/app"; mkdir -p "$out/resources/app"
  cp -r app/. "$out/resources/app/"
  verify_payload_version "$out/resources/app/package.json"
  cp app/assets/icon-256.png "$out/scenarist.png"
  cat > "$out/README-LINUX.txt" <<EOF
Scenarist $APP_VERSION - Linux x64 (portable folder, no installer)
==================================================================
1. Extract:  tar -xzf Scenarist-Linux-x64.tar.gz
2. Run:      ./Scenarist-Linux-x64/Scenarist
   (Keep the whole folder together; the binary needs its sibling files.)
Save writes .fountain. Export PDF (Ctrl+E) saves a real .pdf file;
File menu also exports Word (.docx) and RTF (.rtf), and prints index
cards, storyboard and schedule. Production menu: Beat Board, Schedule, Lock Pages/Scenes, Sync Folder,
LAN Collaboration. New in 2.3.1: UI bug-fix pass (200% zoom/narrow chrome, scrollable menus, Write strip captions, launcher truncation, beat fit). Previously 2.3.0: Export Storyboard — PDF print-ready grid, PNG contact sheet, standalone HTML, CSV/JSON; current board / all boards / selected scenes, A4/Letter, landscape/portrait, frames per row and caption toggles (board menu, Produce, Ctrl+K). Previously 2.2.1: deep bug-fix pass (collab convergence, pagination, parsers, IPC/security hardening). Previously 2.2.0: vector logo + intensive bug fixes. Previously 2.1.0: storyboard frame strip at the bottom of the Write tab + every scene auto-appears as a board card. Previously 2.0.1: visual defect fixes. Previously 2.0.0: redesigned UI (Linear-minimal light + director-cinematic dark, warm-white page, act-grouped navigator, shot frame thumbnails + storyboard strip). Previously 1.9.1: modern themed scrollbars, decluttered views, 7-step first-open tutorial with replay. Previously 1.9.0: Resolve-style project launcher (library grid/list, poster cards, search/sort, duplicate/rename/delete, example pinned, dirty-safe home) + branded installer. Previously 1.8.0: writing starter (54 snippets + custom, slugline builder, cue extensions), shot templates, example project, advanced shot list, compact elegant storyboard, first logo as-is. Previously 1.7.0: storyboard whiteboard + logo. Previously 1.6.0: maximum-quality hardening. Previously 1.5.0: director workflow (Coverage, Script Doctor, Table Read, Continuity, Production Package). Previously 1.4.0: minimalist workflow + icons + intensive QA. Previously 1.3.0: templates, Romanian UI toggle,
Budget, Call Sheets, sync folder, LAN collab, auto-update check.
Notes: unsigned build, no AppImage/.deb yet. If it fails to start on a
minimal system, install the usual Electron runtime libraries (GTK 3,
NSS, ALSA) from your distro, or try: ./Scenarist --no-sandbox
EOF
  rm -f "$DIST/Scenarist-Linux-x64.tar.gz"
  # tar preserves exec bits and symlinks (no -h dereference).
  tar -czf "$DIST/Scenarist-Linux-x64.tar.gz" -C "$DIST" Scenarist-Linux-x64
  echo "Linux: $DIST/Scenarist-Linux-x64.tar.gz"
}

sign_mac_app() { # ad-hoc sign on macOS; no-op elsewhere (CI builds release mac zips)
  if [ "$(uname -s)" = "Darwin" ]; then
    # Renaming the executable / editing Info.plist invalidates Electron's
    # signature; Apple Silicon refuses invalidly-signed apps as "damaged".
    # Ad-hoc signing keeps Gatekeeper's right-click-Open flow working.
    codesign --force --deep --sign - "$1"
    codesign --verify --deep "$1"
    echo "Ad-hoc signed: $1"
  else
    echo "WARNING: not on macOS, $1 left unsigned (release mac zips are built on the macOS CI runner)." >&2
  fi
}

build_mac_arch() { # $1 = arm64|x64, $2 = human label
  local arch="$1" label="$2" zip out app
  echo "=== macOS $arch ($label) ==="
  rm -f "$DIST/Scenarist-macOS-$arch.zip"
  zip="$(download "electron-v${ELECTRON_VERSION}-darwin-$arch.zip")"
  out="$DIST/Scenarist-macOS-$arch"
  rm -rf "$out"; mkdir -p "$out"
  unzip -q "$zip" -d "$out"
  mv "$out/Electron.app" "$out/Scenarist.app"
  app="$out/Scenarist.app"
  mv "$app/Contents/MacOS/Electron" "$app/Contents/MacOS/Scenarist"
  chmod +x "$app/Contents/MacOS/Scenarist"
  rm -f "$app/Contents/Resources/default_app.asar"
  rm -rf "$app/Contents/Resources/app"; mkdir -p "$app/Contents/Resources/app"
  cp -r app/. "$app/Contents/Resources/app/"
  verify_payload_version "$app/Contents/Resources/app/package.json"
  cp app/assets/icon.icns "$app/Contents/Resources/icon.icns"
  python3 - "$app/Contents/Info.plist" "$APP_VERSION" <<'PYEOF'
import plistlib, sys
path, version = sys.argv[1], sys.argv[2]
with open(path, "rb") as f:
    plist = plistlib.load(f)
plist.update({
    "CFBundleName": "Scenarist",
    "CFBundleDisplayName": "Scenarist",
    "CFBundleExecutable": "Scenarist",
    "CFBundleIdentifier": "app.scenarist.desktop",
    "CFBundleShortVersionString": version,
    "CFBundleVersion": version,
    "CFBundleIconFile": "icon.icns",
})
with open(path, "wb") as f:
    plistlib.dump(plist, f)
print("Info.plist updated:", path)
PYEOF
  cat > "$out/README-macOS.txt" <<EOF2
Scenarist $APP_VERSION - macOS $arch ($label, unsigned)
=============================================
1. Unzip Scenarist-macOS-$arch.zip.
2. Drag Scenarist.app to Applications (optional), then RIGHT-CLICK it
   and choose Open the first time. macOS Gatekeeper blocks unsigned
   apps on a plain double-click; right-click > Open > Open confirms
   you trust it. (If still blocked: System Settings > Privacy &
   Security > "Open Anyway".)
3. This is a native $label build; it does not need Rosetta.
   Apple Silicon (M1/M2/M3/M4...): use arm64 or universal.
   Intel Mac: use x64 or universal.
Save writes .fountain. Export PDF (Cmd+E) saves a real .pdf file.
EOF2
}

zip_mac_arch() { # sign (after universal merge) + zip one arch build
  local arch="$1"
  sign_mac_app "$DIST/Scenarist-macOS-$arch/Scenarist.app"
  rm -f "$DIST/Scenarist-macOS-$arch.zip"
  # -y stores symlinks as symlinks (Electron.app frameworks need them).
  (cd "$DIST" && zip -qry "Scenarist-macOS-$arch.zip" "Scenarist-macOS-$arch")
  echo "macOS $arch: $DIST/Scenarist-macOS-$arch.zip"
}

build_mac_universal() {
  echo "=== macOS universal (arm64 + x64) ==="
  local tool="$CACHE/universal-tool" out="$DIST/Scenarist-macOS-universal"
  rm -f "$DIST/Scenarist-macOS-universal.zip"
  # @electron/universal merges the two single-arch .app bundles into one
  # fat app. @electron/universal only runs on darwin, so release mac
  # zips are built by .github/workflows/release-macos.yml on a Mac runner.
  if [ ! -d "$tool/node_modules/@electron/universal" ]; then
    mkdir -p "$tool"
    (cd "$tool" && npm init -y >/dev/null 2>&1 && \
      npm install --no-audit --no-fund "@electron/universal@3.0.6")
  fi
  rm -rf "$out"; mkdir -p "$out"
  node - "$tool" \
    "$DIST/Scenarist-macOS-arm64/Scenarist.app" \
    "$DIST/Scenarist-macOS-x64/Scenarist.app" \
    "$out/Scenarist.app" <<'JSEOF'
const path = require('path');
const { pathToFileURL } = require('url');
(async () => {
  const { makeUniversalApp } = await import(pathToFileURL(path.join(process.argv[2], 'node_modules/@electron/universal/dist/index.js')).href);
  await makeUniversalApp({
    x64AppPath: process.argv[4],
    arm64AppPath: process.argv[3],
    outAppPath: process.argv[5],
    force: true,
  });
  console.log('Universal app written:', process.argv[5]);
})().catch((e) => { console.error(e); process.exit(1); });
JSEOF
  verify_payload_version "$out/Scenarist.app/Contents/Resources/app/package.json"
  sign_mac_app "$out/Scenarist.app"
  cat > "$out/README-macOS.txt" <<EOF3
Scenarist $APP_VERSION - macOS universal (Apple Silicon + Intel, unsigned)
==========================================================================
1. Unzip Scenarist-macOS-universal.zip.
2. Drag Scenarist.app to Applications (optional), then RIGHT-CLICK it
   and choose Open the first time (unsigned app / Gatekeeper).
3. One app for both Apple Silicon and Intel Macs; no Rosetta needed
   on Apple Silicon.
Save writes .fountain. Export PDF (Cmd+E) saves a real .pdf file.
EOF3
  (cd "$DIST" && zip -qry Scenarist-macOS-universal.zip Scenarist-macOS-universal)
  echo "macOS universal: $DIST/Scenarist-macOS-universal.zip"
}

build_mac() {
  # Merge universal from the UNSIGNED single-arch apps first: signing
  # rewrites _CodeSignature/CodeResources per arch, and the universal
  # merger requires non-binary files to be identical. Sign afterwards.
  build_mac_arch arm64 "Apple Silicon"
  build_mac_arch x64 "Intel"
  build_mac_universal
  zip_mac_arch arm64
  zip_mac_arch x64
}

[ "$want_win" -eq 1 ] && build_windows
# PC only (Fredy): no mobile build
[ "$want_linux" -eq 1 ] && build_linux
[ "$want_mac" -eq 1 ] && build_mac

echo
echo "=== Artifacts (Scenarist $APP_VERSION) ==="
# Only the requested platforms, and every one must exist: listing
# whatever stale files happen to be in dist/ hid failed builds.
expected=()
[ "$want_win" -eq 1 ] && expected+=("$DIST/Scenarist-Windows-x64.zip" "$DIST/Scenarist-Setup-x64.exe")
[ "$want_linux" -eq 1 ] && expected+=("$DIST/Scenarist-Linux-x64.tar.gz")
[ "$want_mac" -eq 1 ] && expected+=("$DIST/Scenarist-macOS-arm64.zip" "$DIST/Scenarist-macOS-x64.zip" "$DIST/Scenarist-macOS-universal.zip")
for f in "${expected[@]}"; do
  if [ ! -s "$f" ]; then
    echo "ERROR: expected artifact missing: $f" >&2; exit 1
  fi
  ls -lh "$f"
  sha256sum "$f"
done
