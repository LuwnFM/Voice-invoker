# Called only by the explicit restart action after successful GSI setup.
function Restart-VoiceInvokerDota([string]$Steam, [string]$Dota) {
    $steamExe = Join-Path $Steam 'steam.exe'
    $dotaExe = Join-Path $Dota 'game\bin\win64\dota2.exe'
    if (-not (Test-Path -LiteralPath $steamExe -PathType Leaf)) { throw 'RESTART_STEAM_MISSING' }
    if (-not (Test-Path -LiteralPath $dotaExe -PathType Leaf)) { throw 'DOTA_NOT_FOUND' }
    $expected = (Resolve-Path -LiteralPath $dotaExe).Path
    $games = @(Get-Process -Name dota2 -ErrorAction SilentlyContinue)
    if ($games.Count -gt 1) { throw 'RESTART_AMBIGUOUS_PROCESS' }
    if ($games.Count -eq 1) {
        $game = $games[0]
        if (-not $game.Path -or -not [string]::Equals($game.Path,$expected,[StringComparison]::OrdinalIgnoreCase)) { throw 'RESTART_WRONG_PROCESS' }
        # Never kill a process. If Dota is busy, refuses to close or has no
        # main window, let the user close it manually and retry.
        if (-not $game.HasExited) {
            if (-not $game.CloseMainWindow() -and -not $game.HasExited) { throw 'RESTART_CLOSE_REFUSED' }
            if (-not $game.WaitForExit(20000)) { throw 'RESTART_CLOSE_TIMEOUT' }
        }
    }
    if (@(Get-Process -Name dota2 -ErrorAction SilentlyContinue).Count -gt 0) { throw 'RESTART_GAME_STILL_RUNNING' }
    Start-Process -FilePath $steamExe -ArgumentList @('-applaunch','570','-gamestateintegration','-windowed','-noborder') -ErrorAction Stop
    Write-Host 'Dota launch requested via Steam.'
}
