param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
$root=Join-Path ([IO.Path]::GetTempPath()) ('vi-install-'+[Guid]::NewGuid().ToString('N'))
$dest=Join-Path $root 'Install with spaces'
$app=Join-Path $dest 'resources\app'
$oldDataDir=$env:VI_DATA_DIR
$env:VI_DATA_DIR=Join-Path $root 'User Data'
$dota=Join-Path $root 'Fake Dota'
$cfg=Join-Path $dota 'game\dota\cfg\gamestate_integration\gamestate_integration_voice_invoke.cfg'
function Run-Checked([string]$Exe,[string[]]$Arguments){
  Write-Host ('['+(Get-Date -Format o)+'] Running: '+[IO.Path]::GetFileName($Exe))
  $p=Start-Process -FilePath $Exe -ArgumentList $Arguments -PassThru
  if(-not $p.WaitForExit(180000)){Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue;throw "Timed out: $Exe"}
  if($p.ExitCode -ne 0){
    foreach($name in @('installer.log','launcher-startup.log')){
      $log=Join-Path $env:VI_DATA_DIR $name
      if(Test-Path -LiteralPath $log){Get-Content -LiteralPath $log -Tail 30}
    }
    throw "$Exe returned $($p.ExitCode)"
  }
}
try {
  New-Item -ItemType Directory -Path $root | Out-Null
  $installerPath=(Resolve-Path -LiteralPath $Installer).Path
  # Begin with a recognizable older installation and no AppData, not only a fresh install.
  New-Item -ItemType Directory -Path $app -Force | Out-Null
  $config=Join-Path $app 'config.json'
  $prefs='{"voiceChatKey":"MOUSE4","customSpellPhrases":{"invoker_tornado":["\u0443\u0440\u0430\u0433\u0430\u043d"]},"itemPhrases":{"item_slot_item1":["\u0449\u0438\u0442"]},"testOnly":true}'
  [IO.File]::WriteAllText($config,$prefs)
  [IO.File]::WriteAllText((Join-Path $app 'package.json'),'{"name":"voice-invoke","version":"1.1.1-a"}')
  [IO.File]::WriteAllText((Join-Path $dest 'Start Voice Invoker.bat'),('@echo off'+"`n"+'call "%~dp0resources\app\start.bat"'))
  [IO.File]::WriteAllText((Join-Path $app 'log.txt'),'first migration fixture')
  $runKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  New-Item -Path $runKey -Force | Out-Null
  Set-ItemProperty -LiteralPath $runKey -Name 'VoiceInvoker-old' -Value '"C:\Old\VoiceInvoker-Launcher.exe" --no-dota'
  Set-ItemProperty -LiteralPath $runKey -Name 'Voice Invoker' -Value '"C:\Old2\VoiceInvoker.exe"'
  Run-Checked $installerPath @('/S',"/D=$dest")
  if((Get-ItemProperty -LiteralPath $runKey -Name 'VoiceInvoker-old' -ErrorAction SilentlyContinue)){throw 'Old autorun duplicate remained'}
  if((Get-ItemProperty -LiteralPath $runKey -Name 'Voice Invoker' -ErrorAction SilentlyContinue)){throw 'Old autorun duplicate remained'}
  $migrated=Join-Path $env:VI_DATA_DIR 'config.json'
  if([IO.File]::ReadAllText($migrated) -ne $prefs){throw 'Installer did not migrate old settings before update'}
  if(Test-Path -LiteralPath (Join-Path $dest 'Start Voice Invoker.bat')){throw 'Old launcher remained after upgrade'}
  if(Test-Path -LiteralPath (Join-Path $app 'log.txt')){throw 'Old local log not cleaned'}
  if(-not (Get-ChildItem -LiteralPath (Join-Path $env:VI_DATA_DIR 'legacy-backups') -Filter 'log-*.txt' | Where-Object { [IO.File]::ReadAllText($_.FullName) -eq 'first migration fixture' })){throw 'Old log backup missing'}
  if(-not (Test-Path -LiteralPath (Join-Path $dest 'VoiceInvoker.exe'))){throw 'EXE missing'}
  Write-Host 'Checking installed embedded runtime and model'
  $oldRunAsNode=$env:ELECTRON_RUN_AS_NODE
  try {
    $env:ELECTRON_RUN_AS_NODE='1'
    Push-Location $app
    try { Run-Checked (Join-Path $dest 'VoiceInvoker.exe') @('scripts\check-packaged-runtime.js','--strict-model') } finally { Pop-Location }
  } finally { $env:ELECTRON_RUN_AS_NODE=$oldRunAsNode }
  $model=Join-Path $app 'model\vosk-model-small-ru-invoker.tar.gz'
  $manifest=Get-Content -LiteralPath (Join-Path $app 'model-manifest.json') -Raw | ConvertFrom-Json
  if((Get-FileHash -LiteralPath $model).Hash -ne $manifest.sha256){throw 'Model hash invalid'}
  $modelV3=Join-Path $app 'model\vosk-model-small-ru-dota-v3.1-checked.tar.gz'
  $manifestV3=Get-Content -LiteralPath (Join-Path $app 'model-manifest-v3.1.json') -Raw | ConvertFrom-Json
  if((Get-FileHash -LiteralPath $modelV3).Hash -ne $manifestV3.sha256){throw 'V3.1 model hash invalid'}
  $shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'Voice Invoker\Voice Invoker.lnk'
  if(-not (Test-Path -LiteralPath $shortcut)){throw 'Launch shortcut missing'}
  $link=(New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
  $launcher=Join-Path $dest 'VoiceInvoker-Launcher.exe'
  if($link.TargetPath -ne $launcher){throw 'Wrong launch shortcut target'}
  $desktop=Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voice Invoker.lnk'
  if(-not (Test-Path -LiteralPath $desktop)){throw 'Desktop shortcut missing'}
  if((New-Object -ComObject WScript.Shell).CreateShortcut($desktop).TargetPath -ne $launcher){throw 'Wrong desktop shortcut target'}
  if((Get-ItemProperty -LiteralPath $runKey -Name VoiceInvoker -ErrorAction SilentlyContinue).VoiceInvoker){throw 'Autostart must be off by default'}
  Run-Checked $launcher @('--autorun-enable', ('"'+$launcher+'"'))
  $expectedAuto='"'+$launcher+'" --no-dota'
  if((Get-ItemProperty -LiteralPath $runKey -Name VoiceInvoker).VoiceInvoker -ne $expectedAuto){throw 'Autorun enable failed'}
  Set-ItemProperty -LiteralPath $runKey -Name 'VoiceInvoker-old' -Value '"C:\Old\VoiceInvoker-Launcher.exe" --no-dota'
  Run-Checked $launcher @('--autorun-enable', ('"'+$launcher+'"'))
  if((Get-ItemProperty -LiteralPath $runKey -Name 'VoiceInvoker-old' -ErrorAction SilentlyContinue)){throw 'Autorun enable did not clean old duplicate'}
  Run-Checked $launcher @('--autorun-disable')
  if((Get-ItemProperty -LiteralPath $runKey -Name VoiceInvoker -ErrorAction SilentlyContinue)){throw 'Autorun disable failed'}
  $pkgPath=Join-Path $app 'package.json'
  $originalPkg=[IO.File]::ReadAllText($pkgPath)
  try {
    # Lifecycle checks use an isolated default config and restore the migrated fixture.
    [IO.File]::WriteAllText($config,'{"voiceChatKey":"G","castMode":"click"}')
    $pkg=$originalPkg | ConvertFrom-Json
    $pkg.main='scripts/lifecycle-entry.js'
    [IO.File]::WriteAllText($pkgPath,($pkg | ConvertTo-Json -Depth 20))
    $env:VI_PACKAGED='1'
    $env:VI_TEST_START_LAUNCHER='1'
    & node (Join-Path $app 'scripts\lifecycle-check.js')
    if($LASTEXITCODE -ne 0){throw 'Installed launcher lifecycle test failed'}
  } finally {
    [IO.File]::WriteAllText($pkgPath,$originalPkg)
    [IO.File]::WriteAllText($config,$prefs)
    Remove-Item Env:VI_PACKAGED,Env:VI_TEST_START_LAUNCHER -ErrorAction SilentlyContinue
  }
  $config=Join-Path $app 'config.json'
  [IO.File]::WriteAllText($config,$prefs)
  & node -e "require(process.argv[1]).initializeUserData(process.argv[2])" (Join-Path $app 'src/app/user-data.js') $app
  if($LASTEXITCODE -ne 0){throw 'Preference migration failed'}
  $migrated=Join-Path $env:VI_DATA_DIR 'config.json'
  if([IO.File]::ReadAllText($migrated) -ne $prefs){throw 'Legacy preferences not migrated'}
  $newPrefs=$prefs.Replace('MOUSE4','MOUSE5')
  [IO.File]::WriteAllText($migrated,$newPrefs)
  New-Item -ItemType Directory -Path (Join-Path $dota 'game\bin\win64'),(Split-Path -Parent $cfg) -Force | Out-Null
  New-Item -ItemType File -Path (Join-Path $dota 'game\bin\win64\dota2.exe') | Out-Null
  [IO.File]::WriteAllText($cfg,'original GSI fixture')
  $before=(Get-FileHash -LiteralPath $cfg).Hash
  $env:ELECTRON_RUN_AS_NODE='1'
  try { Run-Checked (Join-Path $dest 'VoiceInvoker.exe') @(('"'+(Join-Path $app 'gsi-setup.js')+'"'),'--dota-path',('"'+$dota+'"')) } finally { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
  $state=Join-Path $app '.dota-install.json'
  if(-not (Test-Path -LiteralPath $state)){throw 'Backup missing'}
  $backup=[IO.File]::ReadAllText($state)
  # Verify repeat GSI setup does not rewrite either the integration or its backup.
  $oldTime=[DateTime]::UtcNow.AddDays(-2)
  (Get-Item -LiteralPath $cfg).LastWriteTimeUtc=$oldTime
  $cfgTime=(Get-Item -LiteralPath $cfg).LastWriteTimeUtc
  $stateTime=(Get-Item -LiteralPath $state).LastWriteTimeUtc
  $env:ELECTRON_RUN_AS_NODE='1'
  try { Run-Checked (Join-Path $dest 'VoiceInvoker.exe') @(('"'+(Join-Path $app 'gsi-setup.js')+'"'),'--dota-path',('"'+$dota+'"')) } finally { Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue }
  if((Get-Item -LiteralPath $cfg).LastWriteTimeUtc -ne $cfgTime -or (Get-Item -LiteralPath $state).LastWriteTimeUtc -ne $stateTime){throw 'Unchanged GSI rewritten'}
  # Simulate the obsolete launcher and an old local log from 1.1.1a.
  $legacyBat=Join-Path $dest 'Start Voice Invoker.bat'
  [IO.File]::WriteAllText($legacyBat,('@echo off'+"`n"+'call "%~dp0resources\app\start.bat"'))
  $legacyLog=Join-Path $app 'log.txt'
  [IO.File]::WriteAllText($legacyLog,'legacy log fixture')
  $userFile=Join-Path $dest 'personal-notes.txt'
  [IO.File]::WriteAllText($userFile,'keep')
  (Get-Item -LiteralPath $model).LastWriteTimeUtc=$oldTime
  (Get-Item -LiteralPath $modelV3).LastWriteTimeUtc=$oldTime
  (Get-Item -LiteralPath (Join-Path $dest 'VoiceInvoker.exe')).LastWriteTimeUtc=$oldTime
  $modelTime=(Get-Item -LiteralPath $model).LastWriteTimeUtc
  $modelV3Time=(Get-Item -LiteralPath $modelV3).LastWriteTimeUtc
  $exeTime=(Get-Item -LiteralPath (Join-Path $dest 'VoiceInvoker.exe')).LastWriteTimeUtc
  Run-Checked $installerPath @('/S',"/D=$dest")
  if((Get-Item -LiteralPath $model).LastWriteTimeUtc -ne $modelTime){throw 'Valid V2 recopied'}
  if((Get-Item -LiteralPath $modelV3).LastWriteTimeUtc -ne $modelV3Time){throw 'Valid V3.1 recopied'}
  if((Get-Item -LiteralPath (Join-Path $dest 'VoiceInvoker.exe')).LastWriteTimeUtc -ne $exeTime){throw 'Valid runtime recopied'}
  if(Test-Path -LiteralPath $legacyBat){throw 'Obsolete launcher not removed'}
  if(Test-Path -LiteralPath $legacyLog){throw 'Legacy log not archived'}
  if(-not (Get-ChildItem -LiteralPath (Join-Path $env:VI_DATA_DIR 'legacy-backups') -Filter 'log-*.txt' | Where-Object { [IO.File]::ReadAllText($_.FullName) -eq 'legacy log fixture' })){throw 'Legacy log backup missing'}
  if([IO.File]::ReadAllText($userFile) -ne 'keep'){throw 'Unrelated user file changed'}
  # Preserve an explicitly enabled autostart across silent maintenance.
  New-Item -Path $runKey -Force | Out-Null
  $autoValue='"'+$launcher+'" --no-dota'
  Set-ItemProperty -LiteralPath $runKey -Name VoiceInvoker -Value $autoValue
  [IO.File]::WriteAllText($model,'damaged V2 fixture')
  Run-Checked $installerPath @('/S',"/D=$dest")
  if((Get-ItemProperty -LiteralPath $runKey -Name VoiceInvoker).VoiceInvoker -ne $autoValue){throw 'Upgrade lost selected autostart'}
  if([IO.File]::ReadAllText($config) -ne $prefs){throw 'Upgrade lost legacy preferences'}
  if([IO.File]::ReadAllText($migrated) -ne $newPrefs){throw 'Upgrade lost AppData preferences'}
  if([IO.File]::ReadAllText($state) -ne $backup){throw 'Upgrade lost GSI backup'}
  if((Get-FileHash -LiteralPath $model).Hash -ne $manifest.sha256){throw 'Upgrade changed model'}
  Run-Checked (Join-Path $dest 'Uninstall.exe') @('/S',"_?=$dest")
  if(Test-Path -LiteralPath (Join-Path $dest 'VoiceInvoker.exe')){throw 'Uninstall left executable'}
  if((Get-ItemProperty -LiteralPath $runKey -Name VoiceInvoker -ErrorAction SilentlyContinue).VoiceInvoker){throw 'Uninstall left autostart'}
  if(Test-Path -LiteralPath $desktop){throw 'Uninstall left desktop shortcut'}
  if(Test-Path -LiteralPath $launcher){throw 'Uninstall left GUI launcher'}
  if([IO.File]::ReadAllText($userFile) -ne 'keep'){throw 'Uninstall removed unrelated file'}
  if((Get-FileHash -LiteralPath $cfg).Hash -ne $before){throw 'GSI original not restored'}
  if([IO.File]::ReadAllText($config) -ne $prefs){throw 'Uninstall lost legacy preferences'}
  if([IO.File]::ReadAllText($migrated) -ne $newPrefs){throw 'Uninstall lost AppData preferences'}
  if((Get-FileHash -LiteralPath $model).Hash -ne $manifest.sha256){throw 'Uninstall lost model'}
  if((Get-FileHash -LiteralPath $modelV3).Hash -ne $manifestV3.sha256){throw 'Uninstall lost V3.1 model'}
  Write-Host 'PASS: actual installer, installed launcher, upgrade, retained preferences, V2 repair, GSI restore and uninstall'
} finally {
  $env:VI_DATA_DIR=$oldDataDir
  if(Test-Path -LiteralPath $root){Remove-Item -LiteralPath $root -Recurse -Force}
}
