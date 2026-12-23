'use strict';
/* EXAMPLE ONLY — not loaded by anything yet.
 *
 * The Scenarist frontend (../app) expects the Electron preload bridge
 * `window.api` (see ../app/preload.js). Under Tauri there is no preload,
 * so load a shim like this BEFORE renderer.js and it recreates the same
 * surface on top of Tauri commands/plugins. Requires
 * `"withGlobalTauri": true` in tauri.conf.json (already set) so
 * `window.__TAURI__` exists without a bundler.
 *
 * What works with just this scaffold's Rust commands:
 *   writeFile / openPath (text), appVersion.
 * What needs tauri-plugin-dialog (+ tauri-plugin-fs) enabled in
 * Cargo.toml, src/main.rs and capabilities/default.json:
 *   openFile, saveFile, saveBinary, writeBinary, pickImage, pickFolder.
 * What needs new Rust commands / a design decision (stubs reject):
 *   exportPdf (no Electron printToPDF equivalent; use the frontend's
 *   own PDF writer + saveBinary, or a Rust PDF path), setDocState /
 *   closeNow / addDictionaryWord / onMenu (window/menu plumbing),
 *   sync* / collab* / checkUpdate (whatever those land as on desktop —
 *   mirror their exact signatures here when they exist).
 */
(function () {
  const invoke = window.__TAURI__ && window.__TAURI__.core.invoke;
  if (!invoke) { console.warn('[tauri-shim] window.__TAURI__ missing'); return; }
  const notWired = (name) => () =>
    Promise.reject(new Error('api.' + name + ' is not wired in the Tauri shell yet'));

  window.api = {
    /* --- working on scaffold commands --- */
    appVersion: () => invoke('app_version'),
    // Electron: openPath(p) -> { path, content, base64 } | null
    openPath: async (p) => {
      try {
        const content = await invoke('read_text_file', { path: p });
        return { path: p, content, base64: btoa(unescape(encodeURIComponent(content))) };
      } catch (e) { return null; }
    },
    // Electron: writeFile(filePath, content) -> path
    writeFile: async (filePath, content) => {
      await invoke('write_text_file', { path: filePath, contents: content });
      return filePath;
    },

    /* --- need tauri-plugin-dialog / tauri-plugin-fs --- */
    // openFile() -> { path, content, base64 } | null
    //   dialog.open({ multiple:false }) then read_text_file on the pick.
    openFile: notWired('openFile'),
    // saveFile(opts) -> saved path | null  (dialog.save + write_text_file)
    saveFile: notWired('saveFile'),
    // saveBinary({ defaultName, base64, filters }) -> saved path | null
    saveBinary: notWired('saveBinary'),
    // writeBinary(filePath, base64) -> path (approved paths only)
    writeBinary: notWired('writeBinary'),
    // pickImage() -> { dataUrl, size, name } | null | { error }
    pickImage: notWired('pickImage'),
    // pickFolder() -> folder path | null  (dialog.open({ directory:true }))
    pickFolder: notWired('pickFolder'),

    /* --- need new native plumbing --- */
    // exportPdf({ defaultName, html, pageSize, ... }): prefer rendering
    // with the frontend PDF writer and saving via saveBinary.
    exportPdf: notWired('exportPdf'),
    setDocState: () => {},        // was: ipcRenderer.send('doc:state', s)
    closeNow: () => {},           // was: ipcRenderer.send('app:closeNow')
    addDictionaryWord: () => {},  // was: ipcRenderer.send('dict:add', word)
    onMenu: () => {},             // was: ipcRenderer.on('menu', cb)

    /* --- planned desktop surfaces: mirror real signatures when built --- */
    syncNow: notWired('syncNow'),
    syncStatus: notWired('syncStatus'),
    collabJoin: notWired('collabJoin'),
    collabLeave: notWired('collabLeave'),
    // checkUpdate() -> { version, url, notes } | null
    // (feed shape: ../update-feed.example.json; or adopt
    // tauri-plugin-updater with signed artifacts instead.)
    checkUpdate: notWired('checkUpdate'),
  };
})();
