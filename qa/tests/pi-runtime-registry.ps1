# Test: pi install registry — one path derives both runtime entries (Windows)
# test-plan #X4. Real `npm i -g @earendil-works/pi-coding-agent`; adds the npm
# `pi.cmd` shim and the package folder, selects and saves, and checks that
# tool-overrides.json holds dist\cli.js and dist\index.js and the spawn
# consumer reports the installed pi version.
# Needs the server from 02-server-start.ps1 on -Port.
# See change: pi-runtime-install-registry.
param([int]$Port = 8000)
$ErrorActionPreference = "Stop"

Write-Host "=== Test: pi install registry (Windows) ==="

$base = "http://localhost:$Port"
$pkg = "@earendil-works/pi-coding-agent"

function Post-Json($url, $obj) {
    try {
        return Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json" -Body ($obj | ConvertTo-Json -Compress)
    } catch {
        # A 400 carries the server's reason in the JSON body.
        $resp = $_.Exception.Response
        if ($resp) { return ((New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() | ConvertFrom-Json) }
        throw
    }
}

try { Invoke-WebRequest -Uri "$base/api/health" -UseBasicParsing -TimeoutSec 5 | Out-Null }
catch { Write-Host "FAIL: Server not running on $base"; exit 1 }

npm install -g $pkg | Out-Null
$prefix = (npm prefix -g).Trim()
$pkgDir = Join-Path (npm root -g).Trim() $pkg
$shim = Join-Path $prefix "pi.cmd"
$version = (Get-Content (Join-Path $pkgDir "package.json") -Raw | ConvertFrom-Json).version
if (-not (Test-Path $shim)) { Write-Host "FAIL: npm shim not found at $shim"; exit 1 }

foreach ($input in @($shim, $pkgDir)) {
    $res = Post-Json "$base/api/pi/installs" @{ path = $input }
    if (-not $res.success) { Write-Host "FAIL: add $input → $($res.error)"; exit 1 }
    if ($res.data.added.spawnEntry -notlike "*dist\cli.js") { Write-Host "FAIL: $input spawnEntry=$($res.data.added.spawnEntry)"; exit 1 }
    if ($res.data.added.moduleEntry -notlike "*dist\index.js") { Write-Host "FAIL: $input moduleEntry=$($res.data.added.moduleEntry)"; exit 1 }
    Write-Host "  ok: $input → $($res.data.added.spawnEntry)"
}

$sel = Post-Json "$base/api/pi/runtime" @{ spawn = $shim; module = $pkgDir }
if (-not $sel.success) { Write-Host "FAIL: selection refused: $($sel.error)"; exit 1 }

$overrides = Get-Content (Join-Path $env:USERPROFILE ".pi\dashboard\tool-overrides.json") -Raw | ConvertFrom-Json
$spawnPin = $overrides.overrides.pi.path
$modulePin = $overrides.overrides."pi-coding-agent".path
if ($spawnPin -notlike "*dist\cli.js") { Write-Host "FAIL: pi override=$spawnPin"; exit 1 }
if ($modulePin -notlike "*dist\index.js") { Write-Host "FAIL: pi-coding-agent override=$modulePin"; exit 1 }

$state = Invoke-RestMethod -Uri "$base/api/pi/installs"
if ($state.data.spawn.version -ne $version) { Write-Host "FAIL: spawn reports $($state.data.spawn.version), expected $version"; exit 1 }

# Back to Built-in so later tests run on the bundled pi.
Post-Json "$base/api/pi/runtime" @{ spawn = $null; module = $null } | Out-Null

Write-Host "PASS: pi install registry derives both entries on Windows (pi $version)"
