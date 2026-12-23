# Scenarist — Tauri scaffold

A Tauri 2 shell around the existing frontend in `../app`
(`build.frontendDist` in `tauri.conf.json`), as an alternative to the
Electron build. **This is a scaffold, not a working build yet**: it has
not been compiled (no Rust toolchain on the machine where it was
written), bundle icons are placeholders, and the frontend still needs
the `window.api` shim below before file/PDF/sync features work.

- Product: `Scenarist`, identifier `app.scenarist.desktop`,
  version `1.3.2`, main window 1440×900.
- Rust commands so far (`src/main.rs`): `app_version`,
  `read_text_file(path)`, `write_text_file(path, contents)`.
- Capabilities: `capabilities/default.json` grants `core:default` to
  the `main` window. Custom commands need no permission entry; plugin
  permissions go there when plugins are enabled.

## Build steps

### 1. Install Rust (all OSes)

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # macOS/Linux
# Windows: run rustup-init.exe from https://rustup.rs (MSVC toolchain)
rustc --version && cargo --version
```

### 2. Install OS system dependencies

- **Windows**: Microsoft Visual Studio C++ Build Tools (“Desktop
  development with C++” workload) and WebView2 (preinstalled on
  Windows 11 / current Windows 10; otherwise the Evergreen installer
  from Microsoft).
- **macOS**: Xcode Command Line Tools — `xcode-select --install`.
- **Linux (Debian/Ubuntu)**:
  ```sh
  sudo apt update
  sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
    libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
  ```
  (Other distros: the equivalents — WebKitGTK 4.1, OpenSSL, librsvg,
  appindicator; see https://v2.tauri.app/start/prerequisites/.)

### 3. Install the Tauri CLI

```sh
cargo install tauri-cli --version "^2.0" --locked
cargo tauri --version
```

### 4. Generate bundle icons (required before bundling)

```sh
cd desktop
cargo tauri icon app/icon.png   # writes src-tauri/icons/*
```

See `icons/README.md`. Without this, `cargo tauri build` stops on the
missing icon files listed in `tauri.conf.json`.

### 5. Run / build

```sh
cd desktop
cargo tauri dev     # development window
cargo tauri build   # release bundles in src-tauri/target/release/bundle/
```

Notes:

- There is no frontend dev server (vanilla JS, no build step), so
  `tauri.conf.json` has no `devUrl`/`beforeDevCommand`; `cargo tauri
  dev` serves `../app` from `frontendDist`. If your CLI version insists
  on a `devUrl`, serve the folder (`python3 -m http.server 5173
  --directory app`) and add `"devUrl": "http://localhost:5173"` under
  `build` locally.
- Bundles are unsigned by default: Windows SmartScreen and macOS
  Gatekeeper will warn, same as the current Electron installer, until
  code signing/notarization is set up.
- First build downloads and compiles the Tauri dependency tree; expect
  several minutes and a large `src-tauri/target/` (gitignore it).

## The `api` shim (required work)

The frontend was written for Electron and calls the preload bridge
`window.api` (`../app/preload.js`). Tauri has no preload, so before
`renderer.js` loads, a shim must recreate that surface over Tauri
commands/plugins. `frontend-shim.example.js` in this folder is a
starting point (it relies on `"withGlobalTauri": true`, already set in
`tauri.conf.json`, so no bundler is needed). Methods to shim:

| `api.*` method | Tauri route | Status in example |
|---|---|---|
| `openPath(p)` | `read_text_file` command | works |
| `writeFile(path, content)` | `write_text_file` command | works |
| `openFile()` | `tauri-plugin-dialog` open + read | stub |
| `saveFile(opts)` | `tauri-plugin-dialog` save + write | stub |
| `saveBinary(opts)` / `writeBinary(...)` | dialog + `tauri-plugin-fs` (binary write) | stub |
| `pickImage()` | dialog + fs read → data URL | stub |
| `pickFolder()` | dialog `directory: true` | stub |
| `exportPdf(opts)` | no `printToPDF` equivalent — render with the frontend PDF writer, save via `saveBinary` | stub |
| `setDocState(s)` / `closeNow()` / `addDictionaryWord(w)` / `onMenu(cb)` | window/menu/dictionary plumbing (Tauri menu + events) | no-op stub |
| `sync*` (e.g. `syncNow`, `syncStatus`) | mirror the desktop sync surface when it lands | stub |
| `collab*` (e.g. `collabJoin`, `collabLeave`) | mirror the desktop collab surface when it lands | stub |
| `checkUpdate()` | fetch the update feed (`../update-feed.example.json` shape) or adopt `tauri-plugin-updater` with signed artifacts | stub |

Enabling the dialog/fs plugins means three coordinated edits:
uncomment the dependencies in `Cargo.toml`, uncomment the
`.plugin(...)` lines in `src/main.rs`, and add `"dialog:default"` /
`"fs:default"` (scoped as narrowly as possible) to
`capabilities/default.json`.

Security caveat: `read_text_file`/`write_text_file` currently accept
any path the webview passes. Before shipping, restrict them to
dialog-approved paths (the Electron build already does this for binary
writes) so page content can never read/write arbitrary files.

## Files

| File | Purpose |
|---|---|
| `Cargo.toml` | `tauri` 2 + `serde`/`serde_json`; optional dialog/fs plugins commented |
| `tauri.conf.json` | Product/identifier/window/bundle config, `frontendDist: ../app` |
| `build.rs` | `tauri_build::build()` |
| `src/main.rs` | Builder + `app_version` / `read_text_file` / `write_text_file` commands |
| `capabilities/default.json` | `core:default` for the `main` window |
| `frontend-shim.example.js` | Example `window.api` shim (not loaded yet) |
| `icons/README.md` | How to generate the placeholder bundle icons |
