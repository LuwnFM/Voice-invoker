@echo off
cd /d "%~dp0"
setlocal
if exist "%~dp0..\..\VoiceInvoker.exe" (
  set "ELECTRON_RUN_AS_NODE=1"
  "%~dp0..\..\VoiceInvoker.exe" gsi-setup.js --uninstall
) else (
  node gsi-setup.js --uninstall
)
if errorlevel 1 (
  pause
  exit /b 1
)
pause
