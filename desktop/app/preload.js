'use strict';
// The only bridge into main. Every channel is sender-checked and size/type
// capped in main.js (64 MB text/binary, 5 MB collab payload); this file
// exposes named operations only — never ipcRenderer itself.
const { contextBridge, ipcRenderer } = require('electron');
// Event subscriptions are registered once: a second onMenu/onCollab call
// would double-fire every menu action / collab event (and leak a listener
// per call). Later calls replace the handler instead of stacking.
let menuHandler = null, collabHandler = null, updateProgressHandler = null;
contextBridge.exposeInMainWorld('api', {
  // openFile/openPath -> { path, content (utf8 best-effort), base64 } | null
  openFile: () => ipcRenderer.invoke('dialog:open'),
  openPath: (p) => ipcRenderer.invoke('file:openPath', p),
  saveFile: (opts) => ipcRenderer.invoke('dialog:save', opts),
  writeFile: (filePath, content) => ipcRenderer.invoke('file:write', { filePath, content }),
  // saveBinary({ defaultName, base64, filters }) -> saved path | null
  saveBinary: (opts) => ipcRenderer.invoke('dialog:saveBinary', opts),
  // writeBinary(filePath, base64) or writeBinary({ filePath, base64 }) -> path (approved paths only)
  writeBinary: (filePath, base64) => ipcRenderer.invoke('file:writeBinary',
    (filePath && typeof filePath === 'object') ? filePath : { filePath, base64 }),
  // pickImage() -> { dataUrl, size, name } | null (cancelled) | { error } (> 8 MB; toast it)
  pickImage: () => ipcRenderer.invoke('dialog:image'),
  setDocState: (s) => ipcRenderer.send('doc:state', s),
  // exportPdf({ defaultName, html, pageSize, headerText, pageNumStyle, printBackground,
  //   landscape, marginIn }) — landscape/marginIn for storyboard export
  exportPdf: (opts) => ipcRenderer.invoke('pdf:export', opts),
  // renderPdf({ html, pageSize, headerText, pageNumStyle, printBackground })
  // -> base64 PDF bytes (no dialog; production-package bundle)
  renderPdf: (opts) => ipcRenderer.invoke('pdf:render', opts),
  closeNow: () => ipcRenderer.send('app:closeNow'),
  // setLanguage('ro'|'en'): native menu follows the UI language (persisted
  // in userData/settings.json). Call it whenever the renderer language
  // changes / on startup. getLanguage() -> 'ro'|'en'.
  setLanguage: (lang) => ipcRenderer.send('app:setLanguage', lang),
  getLanguage: () => ipcRenderer.invoke('app:getLanguage'),
  addDictionaryWord: (word) => ipcRenderer.send('dict:add', word),
  onMenu: (cb) => { if (typeof cb !== 'function') return;
    if (!menuHandler) ipcRenderer.on('menu', (_e, action) => menuHandler(action));
    menuHandler = cb; },
  // P4 sync folder. pickFolder() -> approved folder path | null (persisted);
  // syncFolder() -> saved folder path | null.
  pickFolder: () => ipcRenderer.invoke('sync:pickFolder'),
  syncFolder: () => ipcRenderer.invoke('sync:folder'),
  // syncStat(p) -> { exists:true, mtimeMs, size, hash } | { exists:false }
  syncStat: (filePath) => ipcRenderer.invoke('sync:stat', filePath),
  // syncRead(p) -> { content, hash, mtimeMs } | null (approved paths only)
  syncRead: (filePath) => ipcRenderer.invoke('sync:read', filePath),
  // syncWrite(folder, filename, content) -> { path, hash, mtimeMs }
  syncWrite: (folder, filename, content) => ipcRenderer.invoke('sync:write',
    (folder && typeof folder === 'object') ? folder : { folder, filename, content }),
  // P4 auto-update (HTTPS only). checkUpdate(feedUrl) ->
  //   { ok:true, current, latest, url, notes, sha256 } |
  //   { ok:false, error:'no-feed'|'fetch-failed'|'bad-feed'|'https-required', current }
  checkUpdate: (feedUrl) => ipcRenderer.invoke('update:check', feedUrl),
  // downloadUpdate(url) -> { path, sha256, size } | { error }
  // (saved to Downloads, 300 MB cap). The expected sha256 is NEVER
  // taken from the renderer: main uses only the digest from its own
  // last feed check for this exact URL, after a native confirm. A
  // second argument is accepted for call-site compatibility and
  // deliberately not forwarded.
  downloadUpdate: (url) => ipcRenderer.invoke('update:download', url),
  launchUpdate: (p) => ipcRenderer.invoke('update:launch', p),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  // Silent in-app update: progress events + cancel + /S install + restart.
  // Registered once, like onMenu/onCollab: repeat calls replace the
  // handler instead of stacking listeners that double-fire progress.
  onUpdateProgress: (cb) => { if (typeof cb !== 'function') return;
    if (!updateProgressHandler)
      ipcRenderer.on('update:progress', (_e, d) => updateProgressHandler(d));
    updateProgressHandler = cb; },
  cancelUpdate: () => ipcRenderer.invoke('update:cancel'),
  installUpdateSilent: (p) => ipcRenderer.invoke('update:install-silent', p),
  updateDiagnostics: () => ipcRenderer.invoke('update:diagnostics'),
  // P4 LAN collaboration (host side; joining uses a renderer WebSocket).
  // collabHost({ name }) -> { ip, port, code:'ip:port', token,
  //   joinCode:'ip:port#token', name }
  // Joiners who cannot present the token need the host to click Allow on
  // the native approval dialog; nothing is sent to them before that.
  collabHost: (opts) => ipcRenderer.invoke('collab:host',
    (typeof opts === 'string') ? { name: opts } : (opts || {})),
  // collabStop() -> { ok:true }
  collabStop: () => ipcRenderer.invoke('collab:stop'),
  // collabSend(obj) broadcasts obj verbatim as JSON to all clients;
  // collabSend({ to: peerId, data }) sends data verbatim to that peer.
  // -> { ok, sent } | { ok:false, error, sent:0 }
  collabSend: (obj) => ipcRenderer.invoke('collab:send', obj),
  // onCollab(cb): cb({ type:'peer-join'|'peer-leave'|'peer-pending'|
  //   'peer-denied'|'message'|'error', peerId?, data? })
  // peer-join fires only once a peer is admitted (token or host Allow).
  onCollab: (cb) => { if (typeof cb !== 'function') return;
    if (!collabHandler) ipcRenderer.on('collab', (_e, event) => collabHandler(event));
    collabHandler = cb; },
});
