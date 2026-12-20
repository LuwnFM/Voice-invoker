Unicode true
!include "LogicLib.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "MUI2.nsh"
!include "Sections.nsh"
Name "Voice Invoker Installer ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\VoiceInvoker"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Запустить Voice Invoker и Dota 2"
!define MUI_FINISHPAGE_RUN_FUNCTION LaunchVoiceInvoker
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!macro InstallerFailure STAGE RESULT
  CreateDirectory "$APPDATA\VoiceInvoker"
  ClearErrors
  FileOpen $8 "$APPDATA\VoiceInvoker\installer.log" a
  ${IfNot} ${Errors}
    FileSeek $8 0 END
    FileWrite $8 "Voice Invoker ${VERSION} ERROR stage=${STAGE} result=${RESULT}$\r$\n"
    FileClose $8
  ${EndIf}
!macroend
Function LaunchVoiceInvoker
  SetOutPath "$INSTDIR"
  ClearErrors
  ExecShell "open" "$INSTDIR\VoiceInvoker-Launcher.exe"
  ${If} ${Errors}
    !insertmacro InstallerFailure launch-installer-shell NSIS_EXEC_SHELL_FAILED
  ${EndIf}
FunctionEnd
!macro RequireClosed HELPER
  nsExec::ExecToStack /TIMEOUT=15000 '"${HELPER}" --check-closed'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    !insertmacro InstallerFailure check-closed $0
    MessageBox MB_ICONEXCLAMATION "Закрой Voice Invoker через системный трей перед продолжением." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
!macroend
!macro Maintenance MODE
  nsExec::ExecToStack /TIMEOUT=180000 '"$PLUGINSDIR\VoiceInvoker-Launcher.exe" --${MODE} "$INSTDIR" "$PLUGINSDIR"'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    !insertmacro InstallerFailure ${MODE} $0
    MessageBox MB_ICONSTOP "Не удалось выполнить проверку установки. Подробности: %APPDATA%\VoiceInvoker\installer.log. Пользовательские настройки не удалены." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
!macroend
Section "Voice Invoker (обязательно)" SecMain
  SectionIn RO
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "${STAGE}\VoiceInvoker-Launcher.exe"
  !insertmacro RequireClosed "$PLUGINSDIR\VoiceInvoker-Launcher.exe"
  File "${PACKAGEMANIFEST}"
  !insertmacro Maintenance prepare
  SetOverwrite on
  !include "${COPYFILES}"
  SetOverwrite off
  SetOutPath "$INSTDIR\resources\app"
  File "${STAGE}\resources\app\config.json"
  SetOverwrite on
  !insertmacro Maintenance finalize
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Voice Invoker"
  CreateShortcut "$SMPROGRAMS\Voice Invoker\Voice Invoker.lnk" "$INSTDIR\VoiceInvoker-Launcher.exe" "" "$INSTDIR\VoiceInvoker-Launcher.exe"
  CreateShortcut "$DESKTOP\Voice Invoker.lnk" "$INSTDIR\VoiceInvoker-Launcher.exe" "" "$INSTDIR\VoiceInvoker-Launcher.exe"
  CreateShortcut "$SMPROGRAMS\Voice Invoker\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "DisplayName" "Voice Invoker"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "DisplayIcon" "$INSTDIR\VoiceInvoker-Launcher.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section /o "Автозапуск Voice Invoker с Windows (без запуска Dota)" SecAuto
  nsExec::ExecToStack /TIMEOUT=15000 '"$INSTDIR\VoiceInvoker-Launcher.exe" --autorun-enable "$INSTDIR\VoiceInvoker-Launcher.exe"'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VoiceInvoker" '"$INSTDIR\VoiceInvoker-Launcher.exe" --no-dota'
  ${EndIf}
SectionEnd
Section "-Autostart cleanup"
  ${IfNot} ${SectionIsSelected} ${SecAuto}
    nsExec::ExecToStack /TIMEOUT=15000 '"$INSTDIR\VoiceInvoker-Launcher.exe" --autorun-disable'
    Pop $0
    Pop $1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VoiceInvoker"
  ${EndIf}
SectionEnd
Function .onInit
  SetShellVarContext current
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Voice Invoker requires Windows x64."
    SetErrorLevel 1
    Abort
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Voice Invoker requires Windows 10 or later."
    SetErrorLevel 1
    Abort
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VoiceInvoker"
  ${If} $0 != ""
    !insertmacro SelectSection ${SecAuto}
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} $0 != $INSTDIR
    IfFileExists "$0\resources\app\package.json" 0 noOldInstall
    MessageBox MB_ICONSTOP "Найдена другая зарегистрированная установка Voice Invoker. Обновляй её в исходной папке, чтобы сохранить резервную копию GSI." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  noOldInstall:
  IfSilent done
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker" "DisplayVersion"
  ${If} $0 == "${VERSION}"
    IfFileExists "$INSTDIR\VoiceInvoker-Launcher.exe" 0 done
    MessageBox MB_YESNOCANCEL|MB_ICONQUESTION "Версия ${VERSION} уже установлена.$\r$\nДа — запустить приложение.$\r$\nНет — проверить и восстановить файлы или изменить автозапуск.$\r$\nОтмена — выйти." /SD IDCANCEL IDYES launch IDNO done
    Quit
    launch:
      Call LaunchVoiceInvoker
      Quit
  ${EndIf}
  done:
FunctionEnd
Function un.onInit
  SetShellVarContext current
FunctionEnd
Section "Uninstall"
  !insertmacro RequireClosed "$INSTDIR\VoiceInvoker-Launcher.exe"
  IfFileExists "$INSTDIR\resources\app\.dota-install.json" 0 skipGsi
  SetOutPath "$INSTDIR\resources\app"
  System::Call 'Kernel32::SetEnvironmentVariableW(w "ELECTRON_RUN_AS_NODE", w "1") i.r1'
  ExecWait '"$INSTDIR\VoiceInvoker.exe" "$INSTDIR\resources\app\gsi-setup.js" --uninstall' $0
  System::Call 'Kernel32::SetEnvironmentVariableW(w "ELECTRON_RUN_AS_NODE", p 0) i.r1'
  ${If} $0 != "0"
    !insertmacro InstallerFailure uninstall-gsi $0
    MessageBox MB_ICONEXCLAMATION "Could not restore the GSI backup. Nothing removed." /SD IDOK
    SetErrorLevel 1
    Abort
  ${EndIf}
  skipGsi:
  nsExec::ExecToStack /TIMEOUT=15000 '"$INSTDIR\VoiceInvoker-Launcher.exe" --autorun-disable'
  Pop $0
  Pop $1
  !include "${REMOVEFILES}"
  Delete "$INSTDIR\install-manifest.json"
  Delete "$SMPROGRAMS\Voice Invoker\Voice Invoker.lnk"
  Delete "$SMPROGRAMS\Voice Invoker\Uninstall.lnk"
  Delete "$DESKTOP\Voice Invoker.lnk"
  RMDir "$SMPROGRAMS\Voice Invoker"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "VoiceInvoker"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
