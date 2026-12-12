@echo off
setlocal
set "VI_DATA=%APPDATA%\VoiceInvoker"
echo Close Voice Invoker completely using Exit in the tray before continuing.
echo Dota and Steam will not be closed.
choice /C EDX /N /M "E = enable diagnostics and launch, D = disable diagnostics, X = cancel: "
if errorlevel 3 exit /b 0
if errorlevel 2 goto disable
powershell -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if(Get-Process -Name VoiceInvoker,VoiceInvoker-Launcher -ErrorAction SilentlyContinue){throw 'Voice Invoker is still running. Exit it first.'}; $p=(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker' -ErrorAction SilentlyContinue).InstallLocation; if(-not $p){$p=Join-Path $env:LOCALAPPDATA 'VoiceInvoker'}; $launcher=Join-Path $p 'VoiceInvoker-Launcher.exe'; $package=Join-Path $p 'resources\app\package.json'; if(-not (Test-Path -LiteralPath $launcher)){throw 'Installer not found. Install the diagnostic build first.'}; $v=Get-Content -LiteralPath $package -Raw | ConvertFrom-Json; if($v.releaseVersion -notin @('1.1.2a','1.1.2b')){throw 'Install Voice Invoker 1.1.2a or 1.1.2b first.'}; $dir=Join-Path $env:APPDATA 'VoiceInvoker'; [IO.Directory]::CreateDirectory($dir) | Out-Null; [IO.File]::WriteAllText((Join-Path $dir 'input-diagnostics'),'1'); Start-Process -FilePath $launcher -ArgumentList '--no-dota'"
if errorlevel 1 (echo Diagnostic launch failed. & pause & exit /b 1)
echo Diagnostic mode enabled. Test in Dota demo and send log.txt.
pause
exit /b 0
:disable
if exist "%VI_DATA%\input-diagnostics" del "%VI_DATA%\input-diagnostics"
if exist "%VI_DATA%\input-diagnostics" (echo Could not disable diagnostics. & pause & exit /b 1)
echo Diagnostic mode disabled for the next launch. Existing safe-graphics setting preserved.
pause
