'use strict';
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const main=read('app/main.js'),renderer=read('app/renderer.js'),nsi=read('installer.nsi'),preload=read('app/preload.js');
test('v2.4.11 no PowerShell helper; installer spawned directly /S /D last unquoted',()=>{
  assert.ok(!main.includes("spawn('powershell.exe'"));
  assert.ok(main.includes("['/S', '/D=' + targetDir]"));
  assert.ok(main.includes('windowsVerbatimArguments: true'));
});
test('v2.4.11 target dir: installed folder else per-user Programs (no portable restart loop)',()=>{
  assert.ok(main.includes("fs.existsSync(path.join(exeDir, 'Uninstall.exe'))"));
  assert.ok(main.includes("'Programs', 'Scenarist'"));
});
test('v2.4.11 preflight log + spawn failure does not quit, returns logPath',()=>{
  assert.ok(main.includes("appendUpdateLog('preflight"));
  assert.ok(main.includes("error: 'spawn-failed: '"));
  assert.ok(main.includes('logPath: updateLogPath()'));
  assert.ok(preload.includes('updateDiagnostics'));
});
test('v2.4.11 installer waits for app exit, logs, relaunches new exe, wizard fallback',()=>{
  assert.ok(nsi.includes('tasklist /FI "IMAGENAME eq Scenarist.exe"'));
  assert.ok(nsi.includes('update.log'));
  assert.ok(nsi.includes('Exec \'"$INSTDIR\\Scenarist.exe"\''));
  assert.ok(nsi.includes('opening wizard'));
});
test('v2.4.11 dialog diagnostics + wizard button + never loop after attempt',()=>{
  assert.ok(renderer.includes('updDiag')&&renderer.includes('updWizard'));
  assert.ok(renderer.includes('7 * 24 * 3600 * 1000'));
  assert.ok(renderer.includes("const APP_VERSION = '2.4.11'"));
});
