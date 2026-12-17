Unicode true
RequestExecutionLevel user
SetCompressor zlib
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

Name "CS2人机工坊"
OutFile "@OUT_FILE@"
InstallDir "$LOCALAPPDATA\Programs\CS2人机工坊"
InstallDirRegKey HKCU "Software\RainAlley\Letters" "InstallLocation"
BrandingText "CS2人机工坊 · 凉拌娱乐"
!define MUI_ABORTWARNING
!define MUI_ICON "@ICON@"
!define MUI_UNICON "@ICON@"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "@HEADER@"
!define MUI_WELCOMEFINISHPAGE_BITMAP "@SIDEBAR@"
!define MUI_FINISHPAGE_RUN "$INSTDIR\CS2人机工坊.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动CS2人机工坊"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Var UpdateStage
Function .onInit
  StrCpy $UpdateStage 0
  ${GetParameters} $0
  ${GetOptions} $0 "/RAINUPDATE" $1
  IfErrors initDone
  IfSilent 0 initDone
  StrCpy $UpdateStage 1
initDone:
FunctionEnd

Section "主程序"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "@APP_DIR@\*"
  IfFileExists "$INSTDIR\CS2人机工坊.exe" 0 InstallCopyFailed
  IfFileExists "$INSTDIR\resources\app.asar" 0 InstallCopyFailed
  File /oname=README.txt "@README@"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ClearErrors
  FileOpen $0 "$INSTDIR\rain-alley-installed-version.txt" w
  IfErrors InstallCopyFailed
  FileWrite $0 "@VERSION@"
  FileClose $0
  IfErrors InstallCopyFailed
  StrCmp $UpdateStage 1 InstallSectionDone
  IfFileExists "$INSTDIR\雨巷来信.exe" 0 legacyDone
  Delete "$INSTDIR\雨巷来信.exe"
  Delete "$DESKTOP\雨巷来信.lnk"
  Delete "$SMPROGRAMS\雨巷来信\雨巷来信.lnk"
  RMDir "$SMPROGRAMS\雨巷来信"
legacyDone:
  CreateDirectory "$SMPROGRAMS\CS2人机工坊"
  CreateShortcut "$SMPROGRAMS\CS2人机工坊\CS2人机工坊.lnk" "$INSTDIR\CS2人机工坊.exe" "" "$INSTDIR\CS2人机工坊.exe" 0
  CreateShortcut "$DESKTOP\CS2人机工坊.lnk" "$INSTDIR\CS2人机工坊.exe" "" "$INSTDIR\CS2人机工坊.exe" 0
  WriteRegStr HKCU "Software\RainAlley\Letters" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters" "DisplayName" "CS2人机工坊"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters" "DisplayIcon" "$INSTDIR\CS2人机工坊.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  Goto InstallSectionDone
InstallCopyFailed:
  IfSilent +2
  MessageBox MB_OK|MB_ICONSTOP "应用文件安装失败。请检查磁盘空间和安装目录权限后重试。"
  SetErrorLevel 2
  Abort
InstallSectionDone:
  SetErrorLevel 0
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\CS2人机工坊.lnk"
  Delete "$SMPROGRAMS\CS2人机工坊\CS2人机工坊.lnk"
  RMDir "$SMPROGRAMS\CS2人机工坊"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\RainAlley\Letters"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RainAlleyLetters"
SectionEnd
