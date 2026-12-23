; Scenarist NSIS installer — branded MUI2 wizard, per-user, no admin,
; Start Menu + Desktop shortcuts, "Launch Scenarist" on the finish page.
; Branding bitmaps in installer-assets/ are generated from the exact
; first logo (app/assets/logo.png) by tools/make-installer-assets.py —
; original dark/orange design, logo composited as-is, never redrawn.
; Build: makensis installer.nsi   (expects ../dist/Scenarist-Windows-x64/ assembled)

!include "MUI2.nsh"

Unicode True
Name "Scenarist"
OutFile "../dist/Scenarist-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\Scenarist"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation"
RequestExecutionLevel user
; Non-solid: solid LZMA bus-errors makensis on the build VM with the 200MB exe.
SetCompressor lzma
BrandingText "Scenarist 2.3.2"

VIProductVersion "2.3.2.0"
VIAddVersionKey "ProductName" "Scenarist"
VIAddVersionKey "FileDescription" "Scenarist Setup"
VIAddVersionKey "FileVersion" "2.3.2"
VIAddVersionKey "ProductVersion" "2.3.2"
VIAddVersionKey "CompanyName" "Scenarist"
VIAddVersionKey "LegalCopyright" "Scenarist"

; --- MUI2 branding ---------------------------------------------------
!define MUI_ICON "scenarist.ico"
!define MUI_UNICON "scenarist.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "installer-assets\header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "installer-assets\header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-assets\welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "installer-assets\welcome.bmp"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Welcome to Scenarist"
!define MUI_WELCOMEPAGE_TEXT "This wizard installs Scenarist 2.3.2 — screenwriting and pre-production in one workspace: write, plan, produce and analyze.$\r$\n$\r$\nScenarist installs for your user account only, so no administrator rights are needed.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_TITLE "Scenarist is ready"
!define MUI_FINISHPAGE_TEXT "Scenarist 2.3.2 has been installed.$\r$\n$\r$\nShortcuts were added to your Desktop and Start Menu.$\r$\n$\r$\nClick Finish to close this wizard."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Scenarist.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Scenarist"

!define MUI_UNCONFIRMPAGE_TEXT_TOP "Scenarist will be uninstalled from the folder below. Your scripts and projects are not stored in the install folder and will not be touched."

; --- Pages -----------------------------------------------------------
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetShellVarContext current
FunctionEnd

Function un.onInit
  SetShellVarContext current
FunctionEnd

Section "Scenarist" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  File /r "../dist/Scenarist-Windows-x64/*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Scenarist"
  CreateShortcut "$SMPROGRAMS\Scenarist\Scenarist.lnk" "$INSTDIR\Scenarist.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Scenarist — screenwriting and pre-production"
  CreateShortcut "$SMPROGRAMS\Scenarist\Uninstall Scenarist.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Uninstall Scenarist"
  CreateShortcut "$DESKTOP\Scenarist.lnk" "$INSTDIR\Scenarist.exe" "" "$INSTDIR\scenarist.ico" 0 SW_SHOWNORMAL "" "Scenarist — screenwriting and pre-production"

  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayName" "Scenarist"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayVersion" "2.3.2"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "Publisher" "Scenarist"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "DisplayIcon" "$INSTDIR\scenarist.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "NoRepair" 1
  ; EstimatedSize (KB) from the section's real payload size, so it stays
  ; correct when a new build is repackaged.
  SectionGetSize ${SecMain} $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Scenarist\Scenarist.lnk"
  Delete "$SMPROGRAMS\Scenarist\Uninstall Scenarist.lnk"
  RMDir "$SMPROGRAMS\Scenarist"
  Delete "$DESKTOP\Scenarist.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scenarist"
  RMDir /r "$INSTDIR"
SectionEnd
