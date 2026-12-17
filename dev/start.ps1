param([switch]$Pilot)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$official = if ($env:RELAY_BINARIES) { $env:RELAY_BINARIES } else { Join-Path $project 'data/official' }
$source = Join-Path $official 'fiber-0.10.1'
$ckb = Join-Path $official 'ckb_v0.210.0_x86_64-pc-windows-msvc/ckb.exe'
$fiber = Join-Path $official 'fnn.exe'
$run = Join-Path $project ('data/devnet-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
if ($Pilot) { $run = Join-Path $project 'data/contest' }
$null = New-Item -ItemType Directory -Path $run
$specSource = Get-Content -Raw -LiteralPath (Join-Path $source 'tests/nodes/deployer/dev.toml')
$contracts = (Join-Path $source 'tests/deploy/contracts').Replace('\', '/')
$spec = $specSource.Replace('../../deploy/contracts', $contracts)
# These are public devnet-only fixtures from the official Fiber test spec.
$fixtures = [regex]::Matches($specSource, 'private key: ([a-f0-9]{64})')
if ($fixtures.Count -ne 2) { throw 'Unexpected official genesis fixture.' }
$spec = $spec.Replace('5_198_735_037_00000000','5_198_135_037_00000000')
$extraAccounts = @()
foreach ($number in 1,2,3) {
    $fixturePath = Join-Path $source "tests/nodes/$number/ckb"
    $address = (Get-Content -Raw -LiteralPath (Join-Path $fixturePath 'wallet')).Trim()
    $lockArgs = & node (Join-Path $PSScriptRoot 'lock-args.mjs') $address
    if ($lockArgs -notmatch '^0x[0-9a-f]{40}$') { throw 'Unexpected test address.' }
    $extraAccounts += (Get-Content -Raw -LiteralPath (Join-Path $fixturePath 'plain_key')).Trim()
    $allocation = @"
[[genesis.issued_cells]]
capacity = 200_000_00000000
lock.code_hash = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8"
lock.args = "$lockArgs"
lock.hash_type = "type"

"@
    $spec = $spec.Replace('[params]', $allocation + '[params]')
}
$processes = @()
try {
    $chain = Join-Path $run 'chain'
    & $ckb init -C $chain -c dev --ba-arg '0xc8328aabcd9b9e8e64fbc566c4385c3bdeb219d7'
    if ($LASTEXITCODE -ne 0) { throw 'CKB initialization failed.' }
    Set-Content -LiteralPath (Join-Path $chain 'specs/dev.toml') -Value $spec -Encoding utf8
    $chainConfigPath = Join-Path $chain 'ckb.toml'
    $chainConfig = (Get-Content -Raw -LiteralPath $chainConfigPath).Replace('8114', '18314').Replace('8115', '18315')
    $chainConfig = $chainConfig -replace '("Debug")', '$1, "IntegrationTest"'
    $chainConfig = $chainConfig -replace '/ip4/0\.0\.0\.0/tcp/18315', '/ip4/127.0.0.1/tcp/18315'
    if ($Pilot) { $chainConfig = $chainConfig.Replace('18314','19314').Replace('18315','19315') }
    Set-Content -LiteralPath $chainConfigPath -Value $chainConfig -Encoding utf8
    $processes += Start-Process -FilePath $ckb -ArgumentList @('run', '-C', ('"' + $chain + '"'), '--indexer') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $run 'chain.out.log') -RedirectStandardError (Join-Path $run 'chain.err.log')

    $env:FIBER_SECRET_KEY_PASSWORD = [Guid]::NewGuid().ToString('N')
    if ($Pilot) {
        $password = ConvertTo-SecureString -String $env:FIBER_SECRET_KEY_PASSWORD -AsPlainText -Force
        ConvertFrom-SecureString -SecureString $password | Set-Content -LiteralPath (Join-Path $run 'password.dpapi')
    }
    for ($index = 0; $index -lt 5; $index++) {
        if ($Pilot -and ($index -in 2,3)) { continue }
        $name = @('fanrelay', 'artist', 'creator', 'promoter', 'wallet')[$index]
        $node = Join-Path $run $name
        $null = New-Item -ItemType Directory -Path (Join-Path $node 'ckb') -Force
        $fixture = if ($index -lt 2) { $fixtures[$index].Groups[1].Value } else { $extraAccounts[$index-2] }
        Set-Content -LiteralPath (Join-Path $node 'ckb/key') -Value $fixture -Encoding utf8
        Set-Content -LiteralPath (Join-Path $node 'dev.toml') -Value $spec -Encoding utf8
        $rpcPort = 18427 + ($index * 10)
        if ($Pilot) { $rpcPort += 1000 }
        $peerPort = $rpcPort + 1
        $nodeConfig = @"
fiber:
  chain: dev.toml
  listening_addr: "/ip4/127.0.0.1/tcp/$peerPort"
  announce_listening_addr: true
  announce_private_addr: true
  announced_node_name: "$name"
  open_channel_auto_accept_min_ckb_funding_amount: 10000000000
  auto_accept_channel_ckb_funding_amount: 100000000000
rpc:
  listening_addr: "127.0.0.1:$rpcPort"
  enabled_modules: [channel, payment, graph, info, invoice, peer]
ckb:
  rpc_url: "http://127.0.0.1:18314"
  tx_tracing_polling_interval_ms: 300
services: [fiber, rpc, ckb]
"@
        if ($Pilot) { $nodeConfig = $nodeConfig.Replace('18314','19314').Replace('funding_amount: 100000000000','funding_amount: 5000000000000') }
        Set-Content -LiteralPath (Join-Path $node 'config.yml') -Value $nodeConfig -Encoding utf8
        $processes += Start-Process -FilePath $fiber -ArgumentList @('-d', ('"' + $node + '"')) -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $run ($name + '.out.log')) -RedirectStandardError (Join-Path $run ($name + '.err.log'))
    }
    $processes | Select-Object Id, ProcessName | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'processes.json')
    $processes | Select-Object Id, ProcessName
    Write-Output $run
} catch {
    $processes | Stop-Process -ErrorAction SilentlyContinue
    throw
}
