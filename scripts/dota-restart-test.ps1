# Mock process discovery, window close and Steam launch; never touches real Dota.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'dota-restart.ps1')
$root=Join-Path ([IO.Path]::GetTempPath()) ('vi-restart-'+[Guid]::NewGuid().ToString('N'))
$steam=Join-Path $root 'Steam'
$dota=Join-Path $root 'Dota'
$exe=Join-Path $dota 'game\bin\win64\dota2.exe'
New-Item -ItemType Directory -Path $steam,(Split-Path -Parent $exe) -Force | Out-Null
New-Item -ItemType File -Path (Join-Path $steam 'steam.exe'),$exe | Out-Null
function Get-Process {
    [CmdletBinding()]param([string]$Name)
    if($Name -ne 'dota2'){throw 'Unexpected process request'}
    $script:games | Where-Object { -not $_.HasExited }
}
function Start-Process {
    [CmdletBinding()]param([string]$FilePath,[string[]]$ArgumentList)
    if($FilePath -ne (Join-Path $steam 'steam.exe')){throw 'Wrong Steam executable'}
    $script:launches++
    $script:launchArgs=$ArgumentList
}
function Fake-Game([string]$Path,[bool]$Close,[bool]$Wait) {
    $p=[pscustomobject]@{Path=$Path;HasExited=$false;AllowClose=$Close;AllowWait=$Wait;CloseCalls=0;WaitCalls=0}
    $p | Add-Member ScriptMethod CloseMainWindow { $this.CloseCalls++;return $this.AllowClose }
    $p | Add-Member ScriptMethod WaitForExit { param($ms) $this.WaitCalls++;if($ms -ne 20000){throw 'Wrong wait bound'};if($this.AllowWait){$this.HasExited=$true};return $this.AllowWait }
    return $p
}
function Expect-Failure([string]$Code) {
    try { Restart-VoiceInvokerDota $steam $dota;throw 'Unexpected success' }
    catch { if($_.Exception.Message -notlike "*$Code*"){throw} }
    if($script:launches -ne 0){throw 'Steam launched after failure'}
}
try {
    $script:games=@();$script:launches=0
    Restart-VoiceInvokerDota $steam $dota
    if($script:launches -ne 1 -or ($script:launchArgs -join ' ') -ne '-applaunch 570 -gamestateintegration -windowed -noborder'){throw 'Invalid launch'}
    $p=Fake-Game $exe $true $true;$script:games=@($p);$script:launches=0
    Restart-VoiceInvokerDota $steam $dota
    if($p.CloseCalls -ne 1 -or $p.WaitCalls -ne 1 -or -not $p.HasExited -or $script:launches -ne 1){throw 'Restart sequence failed'}
    $p=Fake-Game $exe $false $false;$script:games=@($p);$script:launches=0
    Expect-Failure 'RESTART_CLOSE_REFUSED'
    $p=Fake-Game $exe $true $false;$script:games=@($p)
    Expect-Failure 'RESTART_CLOSE_TIMEOUT'
    $p=Fake-Game (Join-Path $root 'other\dota2.exe') $true $true;$script:games=@($p)
    Expect-Failure 'RESTART_WRONG_PROCESS'
    if($p.CloseCalls -ne 0){throw 'Wrong executable touched'}
    $p=Fake-Game $exe $true $true;$q=Fake-Game $exe $true $true;$script:games=@($p,$q)
    Expect-Failure 'RESTART_AMBIGUOUS_PROCESS'
    if($p.CloseCalls -or $q.CloseCalls){throw 'Ambiguous processes touched'}
    Remove-Item -LiteralPath (Join-Path $steam 'steam.exe')
    $script:games=@($p)
    Expect-Failure 'RESTART_STEAM_MISSING'
    if($p.CloseCalls){throw 'Game closed without Steam available'}
    Write-Host 'PASS: Dota restart, launch, no force, timeout, wrong path, ambiguous process, missing Steam'
} finally {Remove-Item -LiteralPath $root -Recurse -Force}
