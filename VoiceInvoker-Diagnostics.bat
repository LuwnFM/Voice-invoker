@echo off
setlocal
set "VI_DATA=%APPDATA%\VoiceInvoker"
echo Close Voice Invoker using Exit in the tray. Dota and Steam will stay open.
choice /C EDX /N /M "E = enable diagnostics and launch, D = disable for next start, X = cancel: "
if errorlevel 3 exit /b 0
if not errorlevel 1 exit /b 1
set "VI_ACTION=%ERRORLEVEL%"
if not exist "%VI_DATA%" mkdir "%VI_DATA%"
if not exist "%VI_DATA%" exit /b 1
if "%VI_ACTION%"=="2" goto disable
set "VI_LOG=%VI_DATA%\diagnostics.log"
>>"%VI_LOG%" echo [%DATE% %TIME%] Enable requested
powershell -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; if(Get-Process -Name VoiceInvoker,VoiceInvoker-Launcher -ErrorAction SilentlyContinue){throw 'Exit Voice Invoker first.'}; $p=(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VoiceInvoker' -ErrorAction SilentlyContinue).InstallLocation; if(-not $p){$p=Join-Path $env:LOCALAPPDATA 'VoiceInvoker'}; $launcher=Join-Path $p 'VoiceInvoker-Launcher.exe'; $app=Join-Path $p 'resources\app'; $v=Get-Content -LiteralPath (Join-Path $app 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json; if($v.name -ne 'voice-invoke' -or !(Test-Path -LiteralPath $launcher -PathType Leaf) -or !(Select-String -LiteralPath (Join-Path $app 'main.js') -Pattern 'input-diagnostics' -SimpleMatch -Quiet)){throw 'Installed Voice Invoker does not support input diagnostics.'}; $marker=Join-Path $env:VI_DATA 'input-diagnostics'; $old=Test-Path -LiteralPath $marker; [IO.File]::WriteAllText($marker,'1'); try{Start-Process -FilePath $launcher -ArgumentList '--no-dota'}catch{if(!$old){Remove-Item -LiteralPath $marker};throw}; Write-Output ('Launch requested for Voice Invoker '+$v.releaseVersion)" >>"%VI_LOG%" 2>&1
if errorlevel 1 (
  echo Diagnostic launch failed. Check "%VI_LOG%".
  pause
  exit /b 1
)
echo Diagnostic mode enabled. See "%VI_DATA%\log.txt" after startup.
pause
exit /b 0
:disable
if exist "%VI_DATA%\input-diagnostics" del "%VI_DATA%\input-diagnostics"
if exist "%VI_DATA%\input-diagnostics" (
  >>"%VI_DATA%\diagnostics.log" echo [%DATE% %TIME%] Disable failed
  echo Could not disable diagnostics.
  pause
  exit /b 1
)
>>"%VI_DATA%\diagnostics.log" echo [%DATE% %TIME%] Disabled for next launch
echo Diagnostic mode disabled for the next launch. Existing safe-graphics setting preserved.
pause
exit /b 0
