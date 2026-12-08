# Test: serve_mock_site lifecycle on Windows — a cross-process start for ONE project root yields ONE site (start lock + proof file),
# a stale start.lock is reclaimed, and a busy port is reported with its real owner (netstat -ano by column + tasklist).
# See 75-mock-site-lifecycle.sh for rationale. See change: harden-mock-site-lifecycle (test-plan #MX3, #MX6; design D3).
$ErrorActionPreference = "Stop"

Write-Host "=== Test: mock-site lifecycle (start lock, owner lookup) ==="

& node --experimental-strip-types --no-warnings -e "0" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "SKIP: this node cannot strip TypeScript types (needs >= 22.6)"; exit 0 }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..\..")
$work = Join-Path $env:TEMP "pi-mock-site-$(Get-Random)"
$proj = Join-Path $work "proj"
New-Item -ItemType Directory -Path $work -Force | Out-Null
$killPids = @()
function Stop-Sites($cache) {
    Get-ChildItem -Path $cache -Filter "site-*.json" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        $p = (Get-Content $_.FullName -Raw | ConvertFrom-Json).pid
        Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
    }
}
try {
    Push-Location $work
    '{ "name": "mock-site-qa", "version": "0.0.0", "private": true, "type": "module" }' | Set-Content -Path package.json -Encoding utf8
    npm install --no-audit --no-fund --silent "vite@^6" react react-dom 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Host "SKIP: cannot install vite (offline?)"; exit 0 }

    $pkg = Join-Path $repoRoot "packages\mockup-loop"
    if (-not (Test-Path (Join-Path $pkg "src"))) { Write-Host "FAIL: no local workspace at $pkg"; exit 1 }
    $lib = Join-Path $work "mockup-loop"
    New-Item -ItemType Directory -Path $lib -Force | Out-Null
    Copy-Item -Recurse (Join-Path $pkg "src") $lib
    Copy-Item -Recurse (Join-Path $pkg "site") $lib
    Copy-Item (Join-Path $pkg "package.json") $lib
    New-Item -ItemType Junction -Path (Join-Path $lib "node_modules") -Target (Join-Path $work "node_modules") | Out-Null

    New-Item -ItemType Directory -Path (Join-Path $proj "mockups\2026-11-03-a") -Force | Out-Null
    New-Item -ItemType Junction -Path (Join-Path $proj "node_modules") -Target (Join-Path $work "node_modules") | Out-Null
    '{ "name": "fx", "private": true, "type": "module" }' | Set-Content -Path (Join-Path $proj "package.json") -Encoding utf8
    'export default { define: { __FX__: "1" } };' | Set-Content -Path (Join-Path $proj "vite.config.mjs") -Encoding utf8
    'export default {};' | Set-Content -Path (Join-Path $proj "mockups\mock-site.config.ts") -Encoding utf8
    'export default { title: "T", category: "C", frames: [{ title: "F", proposed: "x" }] };' | Set-Content -Path (Join-Path $proj "mockups\2026-11-03-a\mock.tsx") -Encoding utf8

    @'
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
const lib = pathToFileURL(path.join(process.env.MOCKUP_LOOP, "src", "mock-site-serve.ts")).href;
const rootId = pathToFileURL(path.join(process.env.MOCKUP_LOOP, "src", "mock-site", "root-id.mjs")).href;
const [, , cmd, a, b] = process.argv;
if (cmd === "start") {
  const { startMockSite } = await import(lib);
  const r = await startMockSite({ dir: a, ...(b ? { port: Number(b) } : {}) });
  console.log(JSON.stringify(r.ok ? { ok: true, port: r.port, owned: r.owned, reused: r.reused } : { ok: false, error: r.error }));
  process.exit(0);
}
if (cmd === "cachedir") { const m = await import(rootId); console.log(m.cacheDirOf(a)); process.exit(0); }
if (cmd === "listen") {
  const s = http.createServer((_q, r) => r.end("foreign"));
  for (let p = 5300; p <= 5319; p++) {
    const ok = await new Promise((res) => { s.once("error", () => res(false)); s.listen(p, "127.0.0.1", () => res(true)); });
    if (ok) { console.log(JSON.stringify({ pid: process.pid, port: p })); break; }
  }
  setInterval(() => {}, 1000);
}
'@ | Set-Content -Path (Join-Path $work "driver.mjs") -Encoding utf8
    $env:MOCKUP_LOOP = $lib
    $driver = Join-Path $work "driver.mjs"
    # Start-Process joins its argument array into ONE command line without quoting: quote every path (a %TEMP% with spaces must work).
    $nodeArgs = @("--experimental-strip-types", "--no-warnings", ('"' + $driver + '"'))
    $projQ = '"' + $proj + '"'
    $cache = (& node --experimental-strip-types --no-warnings $driver cachedir $proj).Trim()

    # --- MX3: two processes, one root, one site ---------------------------------------------------------
    $a = Start-Process node -ArgumentList ($nodeArgs + @("start", $projQ)) -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $work "a.json") -RedirectStandardError (Join-Path $work "a.err")
    $b = Start-Process node -ArgumentList ($nodeArgs + @("start", $projQ)) -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $work "b.json") -RedirectStandardError (Join-Path $work "b.err")
    $a.WaitForExit(); $b.WaitForExit()
    if ($a.ExitCode -ne 0 -or $b.ExitCode -ne 0) { Write-Host "FAIL (#MX3): a starter exited non-zero (A=$($a.ExitCode) B=$($b.ExitCode))"; exit 1 }
    $ra = (Get-Content (Join-Path $work "a.json") -Raw).Trim(); $rb = (Get-Content (Join-Path $work "b.json") -Raw).Trim()
    Write-Host "process A: $ra"; Write-Host "process B: $rb"
    $proofs = @(Get-ChildItem -Path $cache -Filter "site-*.json" -ErrorAction SilentlyContinue).Count
    if ($proofs -ne 1) { Write-Host "FAIL (#MX3): expected exactly one site-<port>.json, found $proofs"; exit 1 }
    $results = @($ra, $rb) | ForEach-Object { $_ | ConvertFrom-Json }
    $oks = @($results | Where-Object { $_.ok })
    if ($oks.Count -lt 1) { Write-Host "FAIL (#MX3): neither process got a site"; exit 1 }
    if (@($oks | ForEach-Object { $_.port } | Select-Object -Unique).Count -ne 1) { Write-Host "FAIL (#MX3): the two processes report different ports"; exit 1 }
    foreach ($r in ($results | Where-Object { -not $_.ok })) { if ($r.error -notmatch "start in progress") { Write-Host "FAIL (#MX3): the losing process failed with: $($r.error)"; exit 1 } }
    Write-Host "PASS (#MX3): one site, one proof file"

    Stop-Sites $cache
    Start-Sleep -Seconds 2
    Remove-Item (Join-Path $cache "site-*.json") -Force -ErrorAction SilentlyContinue
    $dead = Start-Process node -ArgumentList @("-e", "0") -NoNewWindow -PassThru
    $dead.WaitForExit()
    $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    "{`"pid`":$($dead.Id),`"ts`":$ts}" | Set-Content -Path (Join-Path $cache "start.lock") -Encoding ascii
    $rc = (& node --experimental-strip-types --no-warnings $driver start $proj) | Select-Object -Last 1
    Write-Host "after a stale lock: $rc"
    if (-not (($rc | ConvertFrom-Json).ok)) { Write-Host "FAIL (#MX3): a stale start.lock (dead pid) was not reclaimed"; exit 1 }
    if (Test-Path (Join-Path $cache "start.lock")) { Write-Host "FAIL (#MX3): start.lock still present after the start"; exit 1 }
    Write-Host "PASS (#MX3): stale lock reclaimed"
    Stop-Sites $cache
    Start-Sleep -Seconds 2

    # --- MX6: a real foreign listener is named, left untouched -------------------------------------------------------
    $l = Start-Process node -ArgumentList ($nodeArgs + @("listen")) -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $work "l.json") -RedirectStandardError (Join-Path $work "l.err")
    $killPids += $l.Id
    $info = $null
    for ($i = 0; $i -lt 50 -and -not $info; $i++) { Start-Sleep -Milliseconds 200; $t = Get-Content (Join-Path $work "l.json") -Raw -ErrorAction SilentlyContinue; if ($t) { $info = $t | ConvertFrom-Json } }
    if (-not $info) { Write-Host "FAIL (#MX6): no free port in 5300-5319 for the foreign listener"; exit 1 }
    $rd = (& node --experimental-strip-types --no-warnings $driver start $proj $info.port) | Select-Object -Last 1
    Write-Host "explicit busy port: $rd"
    $d = $rd | ConvertFrom-Json
    if ($d.ok) { Write-Host "FAIL (#MX6): a busy explicit port must fail"; exit 1 }
    if ($d.error -notmatch "pid $($info.pid)") { Write-Host "FAIL (#MX6): the error does not name the listener's pid $($info.pid)"; exit 1 }
    if ($d.error -notmatch "node") { Write-Host "FAIL (#MX6): the error does not name the listener's command"; exit 1 }
    $body = (Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$($info.port)/").Content
    if ($body -ne "foreign") { Write-Host "FAIL (#MX6): the foreign listener no longer serves (touched?)"; exit 1 }
    Write-Host "PASS (#MX6): busy port owner named, listener untouched"
}
finally {
    Pop-Location
    Stop-Sites (Join-Path $proj "node_modules\.vite-mock-site")
    foreach ($p in $killPids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
