// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Scenarist — Tauri 2 shell (scaffold).
//!
//! The frontend in `../app` was written for Electron and talks to the
//! host through `window.api` (see `../app/preload.js`). Tauri has no
//! preload, so the frontend needs the api shim described in README.md
//! (example: `frontend-shim.example.js` in this folder) before file
//! dialogs, PDF export, sync, collab or update checks can work here.
//! The three commands below are the minimal native surface that shim
//! builds on.

use std::fs;
use std::path::Path;

/// App version, from Cargo.toml (`env!("CARGO_PKG_VERSION")`).
#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// Read a UTF-8 text file at an absolute or relative `path`.
///
/// Scaffold note: this accepts any path the webview passes. Before
/// shipping, restrict it (e.g. only paths returned by a native open
/// dialog, like the Electron build's approved-paths rule for binary
/// writes) so a compromised page cannot read arbitrary files.
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    if path.trim().is_empty() {
        return Err("read_text_file: empty path".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("read_text_file({path}): {e}"))
}

/// Write `contents` as UTF-8 text to `path`, creating parent folders.
///
/// Same scaffold caveat as `read_text_file`: gate the paths before
/// shipping (dialog-approved paths only).
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("write_text_file: empty path".to_string());
    }
    if let Some(parent) = Path::new(&path).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("write_text_file({path}): {e}"))?;
        }
    }
    fs::write(&path, contents).map_err(|e| format!("write_text_file({path}): {e}"))
}

fn main() {
    tauri::Builder::default()
        // When enabling the dialog/fs plugins (Cargo.toml), register
        // them here and add their permissions to
        // capabilities/default.json:
        // .plugin(tauri_plugin_dialog::init())
        // .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            app_version,
            read_text_file,
            write_text_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Scenarist (Tauri)");
}
