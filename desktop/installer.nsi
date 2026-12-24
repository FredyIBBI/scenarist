; Scenarist NSIS installer — branded MUI2 wizard, per-user, no admin.
; Version is injected at build time: makensis -DVERSION=x.y.z installer.nsi
; (package scripts read it from app/package.json — single source of truth,
;  and regenerate installer-assets bitmaps with the same version). There is
;  deliberately NO default VERSION: a hardcoded fallback drifts from
;  app/package.json and stamps the wrong DisplayVersion/metadata.
; Upgrade in place: an existing install (registry InstallLocation +
; DisplayVersion) is detected and reused as $INSTDIR unless an explicit
; /D=<dir> was given (/D always wins over the registry); directory page
; skipped for upgrades, old owned app files replaced, shortcuts +
; uninstaller refreshed. Projects, library and settings live in the
; Electron userData folder (%APPDATA%), never in $INSTDIR, so upgrades
; preserve them untouched. Uninstall/upgrade delete only the explicit
; owned-file list below — never RMDir /r, never *.dll-style wildcards —
; so unowned files sharing a custom install folder survive.
; The payload is verified (extraction errors, exe/app presence, payload
; package.json version == VERSION) BEFORE DisplayVersion/registry/
; shortcuts are written and before "install ok" is logged: a locked or
; stale payload must fail loudly, not register as a successful upgrade.

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "StrFunc.nsh"
!include "WordFunc.nsh"
${StrStr} ; declare StrStr (used for /D parsing + payload version check)
!insertmacro VersionCompare ; declare VersionCompare (downgrade guard)

!ifndef VERSION
  !error "VERSION not defined: build via package-windows.sh (reads app/package.json) or makensis -DVERSION=x.y.z"
!endif

Unicode True
Name "Scenarist"
OutFile "..\dist\Scenarist-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Scenarist"
; No InstallDirRegKey: it runs before .onInit and could overwrite an
; explicit /D= from the in-app updater with the registry folder.
; .onInit resolves /D vs registry itself.
RequestExecutionLevel user
SetCompressor lzma
BrandingText "Scenarist ${VERSION} — Write · Plan · Produce · Analyze"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Scenarist"
VIAddVersionKey "FileDescription" "Scenarist Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Scenarist"
VIAddVersionKey "LegalCopyright" "GPL-3.0 — free and open source"

!define MUI_ICON "scenarist.ico"
!define MUI_UNICON "scenarist.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "installer-assets\header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "installer-assets\header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-assets\welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "installer-assets\welcome.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Scenarist ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Screenwriting and pre-production in one workspace: write, plan, produce, analyze.$\r$\n$\r$\nFree and open source (GPL-3.0). Installs for your user account only — no administrator rights needed.$\r$\n$\r$\nIf Scenarist is already installed, this updates it in place and keeps your projects, library and settings.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_TITLE "Scenarist ${VERSION} is ready"
!define MUI_FINISHPAGE_TEXT "Scenarist ${VERSION} has been installed.$\r$\n$\r$\nShortcuts were refreshed on your Desktop and Start Menu. Your projects and settings were kept.$\r$\n$\r$\nClick Finish to close this wizard."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Scenarist.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Scenarist"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Scenarist will be uninstalled from the folder below. Your scripts, projects, library and settings are stored outside the install folder and will not be touched. Files in the install folder that Scenarist did not install are also kept."

Var ExistingVersion
Var ExistingDir
Var ExplicitDir
Var AppRunning
Var InstallFailed
Var PayloadVersionOk
Var PrevAssoc
Var CurrentAssoc
Var CurrentCommand
Var RegisteredDir

; Explicit owned payload (Electron 35 win32-x64 + app + our extras).
; Update this list when the payload changes; anything not listed is
; treated as unowned and left alone on upgrade and uninstall.
!macro DeleteOwnedFiles DIR
  Delete "${DIR}\Scenarist.exe"
  Delete "${DIR}\Uninstall.exe"
  Delete "${DIR}\scenarist.ico"
  Delete "${DIR}\README.txt"
  Delete "${DIR}\CITESTE-MA.txt"
  Delete "${DIR}\LICENSE"
  Delete "${DIR}\LICENSES.chromium.html"
  Delete "${DIR}\version"
  Delete "${DIR}\vk_swiftshader_icd.json"
  Delete "${DIR}\icudtl.dat"
  Delete "${DIR}\resources.pak"
  Delete "${DIR}\chrome_100_percent.pak"
  Delete "${DIR}\chrome_200_percent.pak"
  Delete "${DIR}\snapshot_blob.bin"
  Delete "${DIR}\v8_context_snapshot.bin"
  Delete "${DIR}\d3dcompiler_47.dll"
  Delete "${DIR}\ffmpeg.dll"
  Delete "${DIR}\libEGL.dll"
  Delete "${DIR}\libGLESv2.dll"
  Delete "${DIR}\vk_swiftshader.dll"
  Delete "${DIR}\vulkan-1.dll"
  Delete "${DIR}\locales\af.pak"
  Delete "${DIR}\locales\am.pak"
  Delete "${DIR}\locales\ar.pak"
  Delete "${DIR}\locales\bg.pak"
  Delete "${DIR}\locales\bn.pak"
  Delete "${DIR}\locales\ca.pak"
  Delete "${DIR}\locales\cs.pak"
  Delete "${DIR}\locales\da.pak"
  Delete "${DIR}\locales\de.pak"
  Delete "${DIR}\locales\el.pak"
  Delete "${DIR}\locales\en-GB.pak"
  Delete "${DIR}\locales\en-US.pak"
  Delete "${DIR}\locales\es-419.pak"
  Delete "${DIR}\locales\es.pak"
  Delete "${DIR}\locales\et.pak"
  Delete "${DIR}\locales\fa.pak"
  Delete "${DIR}\locales\fi.pak"
  Delete "${DIR}\locales\fil.pak"
  Delete "${DIR}\locales\fr.pak"
  Delete "${DIR}\locales\gu.pak"
  Delete "${DIR}\locales\he.pak"
  Delete "${DIR}\locales\hi.pak"
  Delete "${DIR}\locales\hr.pak"
  Delete "${DIR}\locales\hu.pak"
  Delete "${DIR}\locales\id.pak"
  Delete "${DIR}\locales\it.pak"
  Delete "${DIR}\locales\ja.pak"
  Delete "${DIR}\locales\kn.pak"
  Delete "${DIR}\locales\ko.pak"
  Delete "${DIR}\locales\lt.pak"
  Delete "${DIR}\locales\lv.pak"
  Delete "${DIR}\locales\ml.pak"
  Delete "${DIR}\locales\mr.pak"
  Delete "${DIR}\locales\ms.pak"
  Delete "${DIR}\locales\nb.pak"
  Delete "${DIR}\locales\nl.pak"
  Delete "${DIR}\locales\pl.pak"
  Delete "${DIR}\locales\pt-BR.pak"
  Delete "${DIR}\locales\pt-PT.pak"
  Delete "${DIR}\locales\ro.pak"
  Delete "${DIR}\locales\ru.pak"
  Delete "${DIR}\locales\sk.pak"
  Delete "${DIR}\locales\sl.pak"
  Delete "${DIR}\locales\sr.pak"
  Delete "${DIR}\locales\sv.pak"
  Delete "${DIR}\locales\sw.pak"
  Delete "${DIR}\locales\ta.pak"
  Delete "${DIR}\locales\te.pak"
  Delete "${DIR}\locales\th.pak"
  Delete "${DIR}\locales\tr.pak"
  Delete "${DIR}\locales\uk.pak"
  Delete "${DIR}\locales\ur.pak"
  Delete "${DIR}\locales\vi.pak"
  Delete "${DIR}\locales\zh-CN.pak"
  Delete "${DIR}\locales\zh-TW.pak"
  RMDir "${DIR}\locales"
  Delete "${DIR}\resources\app\assets\favicon.ico"
  Delete "${DIR}\resources\app\assets\icon-1024.png"
  Delete "${DIR}\resources\app\assets\icon-128.png"
  Delete "${DIR}\resources\app\assets\icon-16.png"
  Delete "${DIR}\resources\app\assets\icon-192.png"
  Delete "${DIR}\resources\app\assets\icon-256.png"
  Delete "${DIR}\resources\app\assets\icon-32.png"
  Delete "${DIR}\resources\app\assets\icon-48.png"
  Delete "${DIR}\resources\app\assets\icon-512.png"
  Delete "${DIR}\resources\app\assets\icon-64.png"
  Delete "${DIR}\resources\app\assets\icon.icns"
  Delete "${DIR}\resources\app\assets\logo-legacy-raster.png"
  Delete "${DIR}\resources\app\assets\logo-mono.png"
  Delete "${DIR}\resources\app\assets\logo-mono.svg"
  Delete "${DIR}\resources\app\assets\logo-transparent.png"
  Delete "${DIR}\resources\app\assets\logo-transparent.svg"
  Delete "${DIR}\resources\app\assets\logo.png"
  Delete "${DIR}\resources\app\assets\logo.svg"
  RMDir "${DIR}\resources\app\assets"
  Delete "${DIR}\resources\app\index.html"
  Delete "${DIR}\resources\app\main.js"
  Delete "${DIR}\resources\app\preload.js"
  Delete "${DIR}\resources\app\renderer.js"
  Delete "${DIR}\resources\app\logic.js"
  Delete "${DIR}\resources\app\styles.css"
  Delete "${DIR}\resources\app\icon.png"
  Delete "${DIR}\resources\app\package.json"
  RMDir "${DIR}\resources\app"
  RMDir "${DIR}\resources"
!macroend

Var LogFile
Function UpdateLog
  ; $0 = message. Append to %APPDATA%\Scenarist\update.log (same file
  ; the app writes preflight to) so a failed silent update is visible.
  CreateDirectory "$APPDATA\Scenarist"
  ClearErrors
  FileOpen $LogFile "$APPDATA\Scenarist\update.log" a
  ${IfNot} ${Errors}
    FileSeek $LogFile 0 END
    FileWrite $LogFile "installer ${VERSION}: $0$\r$\n"
    FileClose $LogFile
  ${EndIf}
FunctionEnd

Function IsAppRunning
  StrCpy $AppRunning "0"
  nsExec::Exec 'cmd /c tasklist /FI "IMAGENAME eq Scenarist.exe" /NH | find /I "Scenarist.exe" >nul'
  Pop $1
  ${If} $1 == 0
    StrCpy $AppRunning "1"
  ${EndIf}
FunctionEnd

; Wait for a running Scenarist to exit before touching its files.
; Silent (in-app update): poll up to ~60s, then fall back to the wizard
; KEEPING the explicit target dir (/D= last, unquoted — NSIS rule).
; GUI upgrade in place: prompt Retry/Cancel instead of failing halfway
; through extraction with locked files (the old GUI path never waited).
Function WaitForAppExit
  ${If} ${Silent}
    StrCpy $2 0
    silentwait:
      Call IsAppRunning
      ${If} $AppRunning == "0"
        Goto silentdone
      ${EndIf}
      IntOp $2 $2 + 1
      ${If} $2 >= 120
        StrCpy $0 "timeout waiting for Scenarist.exe to exit; opening wizard with /D=$INSTDIR"
        Call UpdateLog
        Exec '"$EXEPATH" /D=$INSTDIR'
        Abort
      ${EndIf}
      Sleep 500
      Goto silentwait
    silentdone:
    StrCpy $0 "app exited after $2 checks; installing"
    Call UpdateLog
  ${Else}
    ${IfNot} ${FileExists} "$INSTDIR\Scenarist.exe"
      Return
    ${EndIf}
    guiwait:
      Call IsAppRunning
      ${If} $AppRunning == "0"
        Return
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Scenarist is still running.$\r$\n$\r$\nClose Scenarist (save your work first), then click Retry to continue updating it in place. Click Cancel to stop the installer." /SD IDCANCEL IDRETRY guiretry
      StrCpy $0 "GUI upgrade cancelled: Scenarist still running"
      Call UpdateLog
      Abort
      guiretry:
      Sleep 500
      Goto guiwait
  ${EndIf}
FunctionEnd

Function .onInit
  SetShellVarContext current
  ReadRegStr $ExistingVersion HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayVersion"
  ReadRegStr $ExistingDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
  ; Parse an explicit /D=<dir> ourselves: it must be the last argument
  ; and may contain spaces unquoted, so take everything after "/D=".
  ; /D wins over the registry (portable exe updated in its own folder);
  ; the registry only fills the default when /D was not given.
  ; /D may also be the FIRST/only argument (the wizard fallback runs
  ; '"$EXEPATH" /D=$INSTDIR' with no /S before it): $CMDLINE then starts
  ; with "/D=" and has no leading space, so searching only for " /D="
  ; missed it and the registry folder silently replaced the fallback
  ; target. NSIS switch matching is case-insensitive, so /d= counts too
  ; (the "==" compare below is case-insensitive; StrStr is not, hence
  ; both spellings are searched).
  StrCpy $ExplicitDir ""
  StrCpy $3 $CMDLINE 3
  ${If} $3 == "/D="
    StrCpy $ExplicitDir $CMDLINE "" 3
  ${Else}
    ${StrStr} $1 $CMDLINE " /D="
    ${If} $1 == ""
      ${StrStr} $1 $CMDLINE " /d="
    ${EndIf}
    ${If} $1 != ""
      StrCpy $ExplicitDir $1 "" 4
    ${EndIf}
  ${EndIf}
  ${If} $ExplicitDir != ""
    StrCpy $3 $ExplicitDir 1
    ${If} $3 == '"'
      StrCpy $ExplicitDir $ExplicitDir "" 1
      StrCpy $3 $ExplicitDir 1 -1
      ${If} $3 == '"'
        StrCpy $ExplicitDir $ExplicitDir -1
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} $ExplicitDir != ""
    StrCpy $INSTDIR $ExplicitDir
  ${ElseIf} $ExistingDir != ""
    StrCpy $INSTDIR $ExistingDir
  ${EndIf}
  ; Trim trailing backslashes/spaces (except a drive root) from BOTH
  ; $INSTDIR and the registry InstallLocation, so they compare equal
  ; for the upgrade-in-place checks. Trimming only $INSTDIR left a
  ; registry value like "C:\...\Scenarist\" unequal to the trimmed
  ; $INSTDIR, which silently skipped the owned-file pre-delete.
  trim_instdir:
    StrLen $1 $INSTDIR
    ${If} $1 > 3
      StrCpy $3 $INSTDIR 1 -1
      ${If} $3 == "\"
      ${OrIf} $3 == " "
        StrCpy $INSTDIR $INSTDIR -1
        Goto trim_instdir
      ${EndIf}
    ${EndIf}
  trim_existingdir:
    StrLen $1 $ExistingDir
    ${If} $1 > 3
      StrCpy $3 $ExistingDir 1 -1
      ${If} $3 == "\"
      ${OrIf} $3 == " "
        StrCpy $ExistingDir $ExistingDir -1
        Goto trim_existingdir
      ${EndIf}
    ${EndIf}
  ; Downgrade guard: a silent update must never install an older
  ; version over a newer registered one (stale feed asset / old
  ; Setup.exe in Downloads re-run by the updater), and a GUI downgrade
  ; of the registered folder needs an explicit yes. Same-version
  ; repair and side-by-side installs into another folder stay allowed.
  ${If} $ExistingVersion != ""
    ${VersionCompare} $ExistingVersion ${VERSION} $1
    ${If} $1 == 1
      ${If} ${Silent}
        StrCpy $0 "silent downgrade refused: registered $ExistingVersion is newer than installer ${VERSION}"
        Call UpdateLog
        Abort
      ${ElseIf} $ExistingDir == $INSTDIR
        MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "A newer Scenarist ($ExistingVersion) is already installed in this folder.$\r$\n$\r$\nInstall the older ${VERSION} over it anyway? Your projects and settings are kept, but settings written by the newer version may not read back." /SD IDNO IDYES downgrade_ok
        StrCpy $0 "GUI downgrade cancelled: registered $ExistingVersion, installer ${VERSION}"
        Call UpdateLog
        Abort
        downgrade_ok:
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} ${Silent}
    StrCpy $0 "silent start instdir=$INSTDIR existing=$ExistingVersion explicit=$ExplicitDir"
    Call UpdateLog
  ${ElseIf} $ExistingVersion != ""
    StrCpy $0 "GUI upgrade start instdir=$INSTDIR existing=$ExistingVersion explicit=$ExplicitDir"
    Call UpdateLog
  ${EndIf}
  Call WaitForAppExit
FunctionEnd

; Upgrading: skip the directory page, update the existing folder in
; place — but only when that folder still holds an install. A stale
; registry entry (folder deleted, drive gone, InstallLocation empty)
; must show the page so the user can pick a reachable folder instead
; of being locked into a target that cannot be written.
Function DirectoryPre
  ${If} $ExistingVersion != ""
  ${AndIf} $ExistingDir != ""
  ${AndIf} ${FileExists} "$ExistingDir\Scenarist.exe"
    Abort
  ${EndIf}
FunctionEnd

!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_PRE DirectoryPre
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

Function un.IsAppRunning
  StrCpy $AppRunning "0"
  nsExec::Exec 'cmd /c tasklist /FI "IMAGENAME eq Scenarist.exe" /NH | find /I "Scenarist.exe" >nul'
  Pop $1
  ${If} $1 == 0
    StrCpy $AppRunning "1"
  ${EndIf}
FunctionEnd

Function un.onInit
  SetShellVarContext current
  ; Never uninstall out from under a running app: locked files would
  ; survive while registry/shortcuts were already deleted.
  ${If} ${Silent}
    StrCpy $2 0
    unwait:
      Call un.IsAppRunning
      ${If} $AppRunning == "0"
        Goto undone
      ${EndIf}
      IntOp $2 $2 + 1
      ${If} $2 >= 120
        Abort
      ${EndIf}
      Sleep 500
      Goto unwait
    undone:
  ${Else}
    ${IfNot} ${FileExists} "$INSTDIR\Scenarist.exe"
      Return
    ${EndIf}
    unguiwait:
      Call un.IsAppRunning
      ${If} $AppRunning == "0"
        Return
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Scenarist is still running.$\r$\n$\r$\nClose Scenarist (save your work first), then click Retry to continue uninstalling. Click Cancel to stop." /SD IDCANCEL IDRETRY unguiretry
      Abort
      unguiretry:
      Sleep 500
      Goto unguiwait
  ${EndIf}
FunctionEnd

; $PayloadVersionOk = 1 iff resources\app\package.json carries VERSION.
; Catches a stale dist payload bundled under a newer installer version.
Function VerifyPayloadVersion
  StrCpy $PayloadVersionOk "0"
  ClearErrors
  FileOpen $1 "$INSTDIR\resources\app\package.json" r
  ${If} ${Errors}
    Return
  ${EndIf}
  verifyloop:
    ClearErrors
    FileRead $1 $2
    ${If} ${Errors}
      Goto verifydone
    ${EndIf}
    ${StrStr} $3 $2 '"version": "${VERSION}"'
    ${If} $3 != ""
      StrCpy $PayloadVersionOk "1"
      Goto verifydone
    ${EndIf}
    Goto verifyloop
  verifydone:
  FileClose $1
FunctionEnd

Section "Scenarist" SecMain
  SectionIn RO
  ; Replace only known app payload, and only when upgrading the folder
  ; that is actually registered — never wipe unknown user files that
  ; might share a custom install folder. User data is not here anyway.
  ${If} $ExistingVersion != ""
    DetailPrint "Updating Scenarist $ExistingVersion -> ${VERSION} in place..."
    ${If} $ExistingDir == $INSTDIR
      !insertmacro DeleteOwnedFiles "$INSTDIR"
    ${EndIf}
  ${EndIf}
  ClearErrors
  SetOutPath "$INSTDIR"
  File /r "..\dist\Scenarist-Windows-x64\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ; Verify BEFORE registry/DisplayVersion/shortcuts/log-ok: extraction
  ; errors (locked exe), missing payload, or a stale payload version
  ; must not register as a successful upgrade.
  StrCpy $InstallFailed ""
  ${If} ${Errors}
    StrCpy $InstallFailed "file extraction reported an error (is Scenarist still running?)"
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\Scenarist.exe"
    StrCpy $InstallFailed "$INSTDIR\Scenarist.exe is missing after extraction"
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\resources\app\main.js"
    StrCpy $InstallFailed "$INSTDIR\resources\app\main.js is missing after extraction"
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\Uninstall.exe"
    StrCpy $InstallFailed "$INSTDIR\Uninstall.exe could not be written"
  ${EndIf}
  Call VerifyPayloadVersion
  ${If} $PayloadVersionOk != "1"
    StrCpy $InstallFailed "payload version in resources\app\package.json does not match installer ${VERSION} (stale build?)"
  ${EndIf}
  ${If} $InstallFailed != ""
    StrCpy $0 "install FAILED: $InstallFailed; DisplayVersion/registry not updated"
    Call UpdateLog
    ${If} ${Silent}
      StrCpy $0 "opening wizard with /D=$INSTDIR"
      Call UpdateLog
      Exec '"$EXEPATH" /D=$INSTDIR'
    ${Else}
      MessageBox MB_OK|MB_ICONSTOP "Scenarist ${VERSION} could not be installed:$\r$\n$\r$\n$InstallFailed$\r$\n$\r$\nYour previous installation registration was not changed. Close Scenarist and run the installer again." /SD IDOK
    ${EndIf}
    Abort
  ${EndIf}
  ; Back up the previous .scenarist association so uninstall can
  ; restore whatever handled .scenarist before us. Upgrades see our
  ; own ProgId and must not back that up; but if the user has since
  ; pointed .scenarist at another app, that newer choice is the one
  ; to restore, so refresh the backup instead of keeping the first.
  ReadRegStr $PrevAssoc HKCU "Software\Classes\.scenarist" ""
  ${If} $PrevAssoc != "Scenarist.Project"
    WriteRegStr HKCU "Software\Scenarist" "PrevScenaristAssoc" "$PrevAssoc"
    WriteRegStr HKCU "Software\Scenarist" "PrevScenaristAssocExists" "1"
  ${EndIf}
  CreateDirectory "$SMPROGRAMS\Scenarist"
  ClearErrors
  CreateShortcut "$SMPROGRAMS\Scenarist\Scenarist.lnk" "$INSTDIR\Scenarist.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Scenarist — screenwriting and pre-production"
  CreateShortcut "$SMPROGRAMS\Scenarist\Uninstall Scenarist.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Uninstall Scenarist"
  CreateShortcut "$DESKTOP\Scenarist.lnk" "$INSTDIR\Scenarist.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Scenarist — screenwriting and pre-production"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayName" "Scenarist"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "Publisher" "Scenarist"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayIcon" "$INSTDIR\scenarist.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "NoRepair" 1
  SectionGetSize ${SecMain} $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "EstimatedSize" $0
  ; .scenarist project file association (double-click opens the project).
  ; OpenWithProgids too: on Windows 10/11 a hash-protected UserChoice
  ; (Explorer\FileExts\.scenarist\UserChoice) overrides the Classes
  ; default and installers must not write it, so without this entry
  ; Scenarist would not even appear in "Open with" for .scenarist.
  WriteRegStr HKCU "Software\Classes\.scenarist" "" "Scenarist.Project"
  WriteRegStr HKCU "Software\Classes\.scenarist\OpenWithProgids" "Scenarist.Project" ""
  WriteRegStr HKCU "Software\Classes\Scenarist.Project" "" "Scenarist Project"
  WriteRegStr HKCU "Software\Classes\Scenarist.Project\DefaultIcon" "" "$INSTDIR\scenarist.ico,0"
  WriteRegStr HKCU "Software\Classes\Scenarist.Project\shell\open\command" "" '"$INSTDIR\Scenarist.exe" "%1"'
  ${If} ${Errors}
    StrCpy $0 "install FAILED: shortcut/registry write reported an error"
    Call UpdateLog
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "Scenarist ${VERSION} files were installed, but shortcuts or registry entries could not be written. See %APPDATA%\Scenarist\update.log." /SD IDOK
    ${EndIf}
    Abort
  ${EndIf}
  ; Read back what we registered; never log/claim ok blind.
  ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayVersion"
  ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
  ${If} $1 != "${VERSION}"
    StrCpy $0 "install FAILED: DisplayVersion readback is '$1', expected ${VERSION}"
    Call UpdateLog
    Abort
  ${EndIf}
  ${If} $2 != $INSTDIR
    StrCpy $0 "install FAILED: InstallLocation readback is '$2', expected $INSTDIR"
    Call UpdateLog
    Abort
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  StrCpy $0 "install ok version=${VERSION} instdir=$INSTDIR verified"
  Call UpdateLog
  ${If} ${Silent}
    StrCpy $0 "relaunching $INSTDIR\Scenarist.exe"
    Call UpdateLog
    Exec '"$INSTDIR\Scenarist.exe"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Scenarist\Scenarist.lnk"
  Delete "$SMPROGRAMS\Scenarist\Uninstall Scenarist.lnk"
  RMDir "$SMPROGRAMS\Scenarist"
  Delete "$DESKTOP\Scenarist.lnk"
  ; Association: touch it only if it is still ours. Restore the backed-up
  ; previous handler (or remove the value if there was none); if another
  ; app has since claimed .scenarist, leave its registration alone.
  ReadRegStr $CurrentAssoc HKCU "Software\Classes\.scenarist" ""
  ReadRegStr $CurrentCommand HKCU "Software\Classes\Scenarist.Project\shell\open\command" ""
  ${If} $CurrentAssoc == "Scenarist.Project"
    ReadRegStr $1 HKCU "Software\Scenarist" "PrevScenaristAssocExists"
    ReadRegStr $PrevAssoc HKCU "Software\Scenarist" "PrevScenaristAssoc"
    ${If} $1 == "1"
      ${If} $PrevAssoc != ""
        WriteRegStr HKCU "Software\Classes\.scenarist" "" "$PrevAssoc"
      ${Else}
        DeleteRegValue HKCU "Software\Classes\.scenarist" ""
      ${EndIf}
    ${Else}
      DeleteRegValue HKCU "Software\Classes\.scenarist" ""
    ${EndIf}
  ${EndIf}
  DeleteRegValue HKCU "Software\Scenarist" "PrevScenaristAssoc"
  DeleteRegValue HKCU "Software\Scenarist" "PrevScenaristAssocExists"
  DeleteRegKey /ifempty HKCU "Software\Scenarist"
  ; Delete our ProgId only if its open command still points at this
  ; install; another install's registration is not ours to remove.
  ${If} $CurrentCommand == '"$INSTDIR\Scenarist.exe" "%1"'
    DeleteRegKey HKCU "Software\Classes\Scenarist.Project"
    DeleteRegValue HKCU "Software\Classes\.scenarist\OpenWithProgids" "Scenarist.Project"
    DeleteRegKey /ifempty HKCU "Software\Classes\.scenarist\OpenWithProgids"
    DeleteRegKey /ifempty HKCU "Software\Classes\.scenarist"
  ${EndIf}
  ; Same guard for the uninstall registration itself. Normalize a
  ; trailing backslash/space first: $INSTDIR here never carries one,
  ; a registry value that does would otherwise survive uninstall.
  ReadRegStr $RegisteredDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
  trim_registereddir:
    StrLen $1 $RegisteredDir
    ${If} $1 > 3
      StrCpy $3 $RegisteredDir 1 -1
      ${If} $3 == "\"
      ${OrIf} $3 == " "
        StrCpy $RegisteredDir $RegisteredDir -1
        Goto trim_registereddir
      ${EndIf}
    ${EndIf}
  ${If} $RegisteredDir == $INSTDIR
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist"
  ${EndIf}
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ; Owned files only; RMDir is non-recursive, so a folder containing
  ; unowned files is kept (with those files) instead of wiped.
  !insertmacro DeleteOwnedFiles "$INSTDIR"
  RMDir "$INSTDIR"
SectionEnd
