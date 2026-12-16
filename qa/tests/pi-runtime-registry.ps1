# Test: pi install registry — one path derives both runtime entries (Windows)
# test-plan #X4. Real `npm i -g @earendil-works/pi-coding-agent`; adds the npm
# `pi.cmd` shim and the package folder, selects and saves, and checks that
# tool-overrides.json holds dist\cli.js and dist\index.js and the spawn
# consumer reports the installed pi version.
# Needs the server from 02-server-start.ps1 on -Port and `pi-dashboard` on PATH
# (control requests need local proof).
# See change: pi-runtime-install-registry.
param([int]$Port = 8000)
$ErrorActionPreference = "Stop"

Write-Host "=== Test: pi install registry (Windows) ==="

$pkg = "@earendil-works/pi-coding-agent"

# `pi-dashboard api` mints local proof; a bare POST is refused by the strict
# `requireLocalProof` default. Exit 0 → body on stdout; non-2xx → body on stderr.
function Api($method, $path, $obj) {
    $cliArgs = @($method, $path, "--port", "$Port")
    if ($obj) { $cliArgs += @("--data", (($obj | ConvertTo-Json -Compress) -replace '"','\"')) }
    # Legacy argument passing (PowerShell 7.3+) keeps the \" escaping that 5.1 needs; scoped to this call.
    $out = & { $PSNativeCommandArgumentPassing = 'Legacy'; & pi-dashboard api @cliArgs 2>&1 } | Out-String
    try { return ($out | ConvertFrom-Json) } catch { return [pscustomobject]@{ success = $false; error = $out.Trim() } }
}

if (-not (Api GET /api/health $null).ok) { Write-Host "FAIL: Server not running on :$Port"; exit 1 }

npm install -g $pkg | Out-Null
$prefix = (npm prefix -g).Trim()
$pkgDir = Join-Path (npm root -g).Trim() $pkg
$shim = Join-Path $prefix "pi.cmd"
$version = (Get-Content (Join-Path $pkgDir "package.json") -Raw | ConvertFrom-Json).version
if (-not (Test-Path $shim)) { Write-Host "FAIL: npm shim not found at $shim"; exit 1 }

foreach ($candidate in @($shim, $pkgDir)) {
    $res = Api POST /api/pi/installs @{ path = $candidate }
    if (-not $res.success) { Write-Host "FAIL: add $candidate → $($res.error)"; exit 1 }
    if ($res.data.added.spawnEntry -notlike "*dist\cli.js") { Write-Host "FAIL: $candidate spawnEntry=$($res.data.added.spawnEntry)"; exit 1 }
    if ($res.data.added.moduleEntry -notlike "*dist\index.js") { Write-Host "FAIL: $candidate moduleEntry=$($res.data.added.moduleEntry)"; exit 1 }
    Write-Host "  ok: $candidate → $($res.data.added.spawnEntry)"
}

$sel = Api POST /api/pi/runtime @{ spawn = $shim; module = $pkgDir }
if (-not $sel.success) { Write-Host "FAIL: selection refused: $($sel.error)"; exit 1 }

$overrides = Get-Content (Join-Path $env:USERPROFILE ".pi\dashboard\tool-overrides.json") -Raw | ConvertFrom-Json
$spawnPin = $overrides.overrides.pi.path
$modulePin = $overrides.overrides."pi-coding-agent".path
# Canonical entries the pins must equal (not merely "some cli.js").
# (-ne is case-insensitive, matching Windows path semantics.)
$realPkg = (Resolve-Path $pkgDir).Path
if ($spawnPin -ne (Join-Path $realPkg "dist\cli.js")) { Write-Host "FAIL: pi override=$spawnPin"; exit 1 }
if ($modulePin -ne (Join-Path $realPkg "dist\index.js")) { Write-Host "FAIL: pi-coding-agent override=$modulePin"; exit 1 }

$state = Api GET /api/pi/installs $null
if ($state.data.spawn.version -ne $version) { Write-Host "FAIL: spawn reports $($state.data.spawn.version), expected $version"; exit 1 }

# Back to Built-in so later tests run on the bundled pi.
Api POST /api/pi/runtime @{ spawn = $null; module = $null } | Out-Null

Write-Host "PASS: pi install registry derives both entries on Windows (pi $version)"
