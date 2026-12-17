param([string]$EndUtc=([DateTimeOffset]::UtcNow.AddHours(2).ToString('o')))
$ErrorActionPreference='Stop'
$deadline=[DateTimeOffset]::Parse($EndUtc)
if($deadline -le [DateTimeOffset]::UtcNow){throw 'Set an explicit future end time for this local session.'}
$project=Split-Path $PSScriptRoot
Set-Location -LiteralPath $project
$folder=Join-Path $project 'data/contest'
$official=if ($env:RELAY_BINARIES) { $env:RELAY_BINARIES } else { Join-Path $project 'data/official' }
$running=@()
$bridge=$null
try {
    if (!(Test-Path -LiteralPath $folder)) {
        & "$PSScriptRoot/start.ps1" -Pilot
        $running = (Get-Content -Raw -LiteralPath "$folder/processes.json" | ConvertFrom-Json) | ForEach-Object {Get-Process -Id $_.Id}
    } else {
        $secure=Get-Content -LiteralPath "$folder/password.dpapi" | ConvertTo-SecureString
        $env:FIBER_SECRET_KEY_PASSWORD=([Net.NetworkCredential]::new('local',$secure)).Password
        foreach ($port in 19314,19427,19437,19467) {
            if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port $port already in use." }
        }
        foreach ($n in 'chain','fanrelay','artist','wallet') {
            $dir=Join-Path $folder $n
            $file=Join-Path $official 'fnn.exe'
            $arguments=@('-d',('"'+$dir+'"'))
            if ($n -eq 'chain') {
                $file=Join-Path $official 'ckb_v0.210.0_x86_64-pc-windows-msvc/ckb.exe'
                $arguments=@('run','-C',('"'+$dir+'"'),'--indexer')
            }
            $running+=Start-Process -FilePath $file -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput "$dir.out.log" -RedirectStandardError "$dir.err.log"
        }
        $running | Select-Object Id,ProcessName | ConvertTo-Json | Set-Content -LiteralPath "$folder/processes.json"
    }
    $env:FIBER_SECRET_KEY_PASSWORD=$null
    Start-Sleep -Seconds 12
    node dev/contest-channels.mjs
    if ($LASTEXITCODE -ne 0) {throw 'Check devnet channels.'}
    Write-Output "Ready. The test session ends at $EndUtc"
    while ([DateTimeOffset]::UtcNow -lt $deadline -and !(Test-Path -LiteralPath "$folder/stop")) {
        if (Test-Path -LiteralPath "$folder/online") {
            if (!$bridge -or $bridge.HasExited) {
                $bridge=Start-Process -FilePath (Get-Command node.exe).Source -WorkingDirectory $project -ArgumentList @('dev/settler.mjs',$EndUtc) -WindowStyle Hidden -PassThru -RedirectStandardOutput "$folder/settler.out.log" -RedirectStandardError "$folder/settler.err.log"
                $bridge.Id | Set-Content -LiteralPath "$folder/settler.pid"
            }
        }
        Start-Sleep -Seconds 8
    }
} finally {
    if($bridge -and !$bridge.HasExited) { $bridge | Stop-Process -ErrorAction SilentlyContinue }
    foreach ($process in $running) { if(!$process.HasExited) { $process | Stop-Process -ErrorAction SilentlyContinue } }
}

