# Exercise the real batch entry point in a private data folder. Substitute
# installation lookup and launcher start only. No registry or Dota changes.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$work=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$old=$env:APPDATA
try {
  $env:APPDATA=$work
  $data=Join-Path $work 'VoiceInvoker'
  $app=Join-Path $data 'resources\app'
  [void][IO.Directory]::CreateDirectory($app)
  Copy-Item "$root\package.json","$root\main.js" -Destination $app
  $bat=[IO.File]::ReadAllText("$root\VoiceInvoker-Diagnostics.bat")
  $script=$bat.Split([char]10) | Where-Object { $_ -like 'powershell *' }
  $command=$script.Split('"')[1]
  [void][scriptblock]::Create($command)
  $bat=$bat.Replace("if(Get-Process", "function Get-ItemProperty { @{InstallLocation=`$env:VI_DATA} }; function Start-Process { param(`$FilePath,`$ArgumentList) if(`$ArgumentList -ne '--no-dota'){throw 'unexpected arguments'} }; if(Get-Process")
  $bat=$bat.Replace("Join-Path $"+ "p 'VoiceInvoker-Launcher.exe'", "Join-Path $"+"p 'resources\app\package.json'")
  $bat=$bat.Replace('pause','rem pause')
  [IO.File]::WriteAllText("$work\check.bat",$bat.Replace("`r`n","`n").Replace("`n","`r`n"),[Text.Encoding]::ASCII)
  Set-Content "$data\safe-graphics" '1'
  foreach($key in 'E','X','D'){
    [IO.File]::WriteAllText("$work\key.txt",$key)
    cmd.exe /d /c "call `"$work\check.bat`" < `"$work\key.txt`""
    if($LASTEXITCODE -ne 0){Get-Content "$data\diagnostics.log";throw "BAT $key failed"}
    if((Test-Path "$data\input-diagnostics") -ne ($key -ne 'D')){throw "wrong marker after $key"}
    if(!(Test-Path "$data\safe-graphics")){throw 'safe-graphics modified'}
  }
  $log=Get-Content "$data\diagnostics.log" -Raw
  if($log -notmatch 'Launch requested for Voice Invoker' -or $log -notmatch 'Disabled for next launch'){throw 'missing diagnostic log'}
  Write-Host 'PASS: diagnostics enable, cancel, disable, logging, safe-graphics'
}finally{
  $env:APPDATA=$old
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
