; Scenarist NSIS installer — branded MUI2 wizard, per-user, no admin.
; Version is injected at build time: makensis -DVERSION=x.y.z installer.nsi
; (package scripts read it from app/package.json — single source of truth,
;  and regenerate installer-assets bitmaps with the same version).
; Upgrade in place: an existing install (registry InstallLocation +
; DisplayVersion) is detected, reused as $INSTDIR, directory page skipped,
; old app files replaced, shortcuts + uninstaller refreshed. Projects,
; library and settings live in the Electron userData folder (%APPDATA%),
; never in $INSTDIR, so upgrades preserve them untouched.

!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "2.4.5"
!endif

Unicode True
Name "Scenarist"
OutFile "..\dist\Scenarist-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Scenarist"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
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
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Scenarist will be uninstalled from the folder below. Your scripts, projects, library and settings are stored outside the install folder and will not be touched."

Var ExistingVersion
Var ExistingDir

Function .onInit
  SetShellVarContext current
  ReadRegStr $ExistingVersion HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayVersion"
  ReadRegStr $ExistingDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
  ${If} $ExistingDir != ""
    StrCpy $INSTDIR $ExistingDir
  ${EndIf}
FunctionEnd

; Upgrading: skip the directory page, update the existing folder in place.
Function DirectoryPre
  ${If} $ExistingVersion != ""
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

Function un.onInit
  SetShellVarContext current
FunctionEnd

Section "Scenarist" SecMain
  SectionIn RO
  ; Replace only known app payload; never wipe unknown user files that
  ; might share a custom install folder. User data is not here anyway.
  ${If} $ExistingVersion != ""
    DetailPrint "Updating Scenarist $ExistingVersion -> ${VERSION} in place..."
    Delete "$INSTDIR\Scenarist.exe"
    Delete "$INSTDIR\Uninstall.exe"
    Delete "$INSTDIR\*.dll"
    Delete "$INSTDIR\*.pak"
    Delete "$INSTDIR\*.bin"
    Delete "$INSTDIR\*.dat"
    Delete "$INSTDIR\icudtl.dat"
    Delete "$INSTDIR\LICENSE*"
    Delete "$INSTDIR\version"
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
  ${EndIf}
  SetOutPath "$INSTDIR"
  File /r "..\dist\Scenarist-Windows-x64\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Scenarist"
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
  ; .scenarist project file association (double-click opens the project)
  WriteRegStr HKCU "Software\Classes\.scenarist" "" "Scenarist.Project"
  WriteRegStr HKCU "Software\Classes\Scenarist.Project" "" "Scenarist Project"
  WriteRegStr HKCU "Software\Classes\Scenarist.Project\DefaultIcon" "" "$INSTDIR\scenarist.ico,0"
  WriteRegStr HKCU "Software\Classes\Scenarist.Project\shell\open\command" "" '"$INSTDIR\Scenarist.exe" "%1"'
  System::Call 'Shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)' 
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Scenarist\Scenarist.lnk"
  Delete "$SMPROGRAMS\Scenarist\Uninstall Scenarist.lnk"
  RMDir "$SMPROGRAMS\Scenarist"
  Delete "$DESKTOP\Scenarist.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist"
  DeleteRegKey HKCU "Software\Classes\Scenarist.Project"
  DeleteRegValue HKCU "Software\Classes\.scenarist" "" 
  RMDir /r "$INSTDIR"
SectionEnd
