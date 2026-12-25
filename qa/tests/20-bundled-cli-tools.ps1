# Test: pi sessions of the packaged Windows app find the bundled rg, fd, jq, uv.
#
# Covers test-plan E32: a `jq` that is earlier on PATH wins, the bundled rg, fd and
# uv report their pinned versions, and it is recorded whether a session in an already
# open Windows Terminal gets the tools. Needs a machine WITHOUT its own rg, fd and uv.
#
# Boots the packaged server the way the app does (bundled Node + launcher env) in a
# throwaway profile and ports. A probe extension runs a script through pi's own bash
# operations at session start, so no model is needed.
#
# Exit 77 = precondition not met (run-all.ps1 reports SKIP).
# Usage: 20-bundled-cli-tools.ps1 [-Resources <app resources dir>]
# See change: bundle-agent-cli-tools.
param([string]$Resources = "")
$ErrorActionPreference = "Stop"
Write-Host "=== Test: bundled CLI tools in Windows sessions ==="

if (-not $Resources) { $Resources = Join-Path $env:LOCALAPPDATA "Programs\PI Dashboard\resources" }
if (-not (Test-Path (Join-Path $Resources "server"))) {
    Write-Host "SKIP: packaged app resources not found at $Resources (pass -Resources)"; exit 77
}
$Resources = (Resolve-Path $Resources).Path
$Tools = Join-Path $Resources "tools\bin"
if (-not (Test-Path $Tools)) { Write-Host "FAIL: no tools folder at $Tools"; exit 1 }
foreach ($t in @("rg", "fd", "uv")) {
    if (Get-Command $t -ErrorAction SilentlyContinue) { Write-Host "SKIP: this machine has its own $t"; exit 77 }
}

$Node = Join-Path $Resources "node\node.exe"
$Modules = Join-Path $Resources "server\node_modules\@blackbelt-technology"
$Loader = ([System.Uri](Join-Path $Modules "pi-dashboard-shared\src\platform\native-ts-register.mjs")).AbsoluteUri
$Cli = Join-Path $Modules "pi-dashboard-server\src\cli.ts"
$Pins = (Get-Content (Join-Path $Resources "tools\manifest.json") -Raw | ConvertFrom-Json).tools
$Port = 8117
$PiPort = 9917

$Work = Join-Path $env:TEMP ("qa-tools-" + [System.Guid]::NewGuid().ToString("N").Substring(0, 8))
$Profile_ = Join-Path $Work "home"
$FakeBin = Join-Path $Work "fake"
$Saved = @{}
$Server = $null

function Set-TestEnv([string]$Name, [string]$Value) {
    $Saved[$Name] = [Environment]::GetEnvironmentVariable($Name)
    [Environment]::SetEnvironmentVariable($Name, $Value)
}
# Windows PowerShell writes a BOM with -Encoding utf8, which JSON.parse refuses.
function Write-Text([string]$Path, [string]$Text) {
    New-Item -ItemType Directory -Force -Path (Split-Path $Path) | Out-Null
    [System.IO.File]::WriteAllText($Path, $Text)
}

function Start-Server([string]$Strategy) {
    Write-Text (Join-Path $Profile_ ".pi\dashboard\config.json") `
        (@{ port = $Port; piPort = $PiPort; spawnStrategy = $Strategy; tunnel = @{ enabled = $false } } | ConvertTo-Json -Compress)
    $script:Server = Start-Process -FilePath $Node -PassThru -WindowStyle Hidden `
        -ArgumentList @("--import", $Loader, "`"$Cli`"", "--port", $Port, "--pi-port", $PiPort) `
        -RedirectStandardOutput (Join-Path $Work "server-$Strategy.log") -RedirectStandardError (Join-Path $Work "server-$Strategy.err")
    foreach ($i in 1..120) {
        try { $null = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 3; return } catch { Start-Sleep -Seconds 1 }
        if ($Server.HasExited) { break }
    }
    Get-Content (Join-Path $Work "server-$Strategy.*") -Tail 40 -ErrorAction SilentlyContinue | Write-Host
    throw "server did not become healthy"
}
function Stop-Server {
    if ($Server -and -not $Server.HasExited) { $Server | Stop-Process -Force -ErrorAction SilentlyContinue; $Server.WaitForExit(10000) | Out-Null }
}

# Start a session in its own folder; returns its report, or $null after the wait.
function Get-Probe([string]$Name, [int]$Seconds) {
    $dir = Join-Path $Work $Name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    # The CLI mints local proof; node -e avoids PowerShell's version-dependent quoting of JSON.
    $env:QA_CWD = $dir
    $js = "const r=require('node:child_process').spawnSync(process.execPath,['--import',process.argv[1],process.argv[2],'api','POST','/api/session/spawn','--port',process.argv[3],'--data',JSON.stringify({cwd:process.env.QA_CWD})],{stdio:'inherit'});process.exit(r.status??1)"
    & $Node -e $js $Loader $Cli $Port | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "${Name}: spawn refused" }
    $report = Join-Path $dir "probe.json"
    foreach ($i in 1..$Seconds) {
        if (Test-Path $report) { return (Get-Content $report -Raw | ConvertFrom-Json) }
        Start-Sleep -Seconds 1
    }
    return $null
}
function Test-Probe($Report, [string]$Name) {
    if ($Report.jq -notmatch "fake-jq") { throw "${Name}: the user's jq did not run: '$($Report.jq)'" }
    foreach ($t in @("rg", "fd", "uv")) {
        if ($Report.$t -notmatch [regex]::Escape($Pins.$t.version)) { throw "${Name}: $t reports '$($Report.$t)', expected $($Pins.$t.version)" }
    }
    $entries = $Report.path -split ";"
    if ($entries[-1] -ne $Tools) { throw "${Name}: tools folder is not last on PATH: $($Report.path)" }
    Write-Host "  ok E32 ${Name}: the user's jq runs; rg, fd and uv report their pinned versions"
}

$Failed = $false
try {
    Write-Text (Join-Path $FakeBin "jq") "#!/bin/sh`necho fake-jq`n"
    Write-Text (Join-Path $FakeBin "jq.cmd") "@echo fake-jq`r`n"
    Write-Text (Join-Path $Profile_ ".pi\agent\settings.json") (@{ packages = @((Join-Path $Modules "pi-dashboard-extension")) } | ConvertTo-Json -Compress)
    Write-Text (Join-Path $Profile_ ".pi\agent\extensions\probe.ts") @'
import { renameSync, writeFileSync } from "node:fs";
import { createLocalBashOperations } from "@earendil-works/pi-coding-agent";
export default function (pi: any) {
  pi.on("session_start", async () => {
    const report: Record<string, unknown> = { pid: process.pid, path: process.env.PATH };
    for (const tool of ["jq", "rg", "fd", "uv"]) {
      let out = "";
      await createLocalBashOperations().exec(`${tool} --version 2>&1`, process.cwd(), { onData: (d) => { out += d; } });
      report[tool] = out.trim();
    }
    writeFileSync("probe.tmp", JSON.stringify(report));
    renameSync("probe.tmp", "probe.json");
  });
}
'@
    Set-TestEnv "USERPROFILE" $Profile_
    Set-TestEnv "HOME" $Profile_
    Set-TestEnv "PATH" "$FakeBin;$env:PATH"
    Set-TestEnv "PI_DASHBOARD_ELECTRON" "1"
    Set-TestEnv "PI_DASHBOARD_RESOURCES_PATH" $Resources
    Set-TestEnv "PI_DASHBOARD_TOOLS_DIR" $null

    Start-Server "headless"
    $headless = Get-Probe "headless" 180
    if (-not $headless) { throw "headless: the session did not report" }
    Test-Probe $headless "headless"
    Stop-Server

    if (Get-Command wt -ErrorAction SilentlyContinue) {
        # Never close a running terminal: it may be the one this test runs in.
        $closedBefore = -not (Get-Process WindowsTerminal -ErrorAction SilentlyContinue)
        Start-Server "wt"
        if ($closedBefore) {
            $closed = Get-Probe "wt-closed" 180
            if (-not $closed) { throw "wt-closed: the session did not report" }
            Test-Probe $closed "Windows Terminal closed before"
        } else {
            Write-Host "  SKIPPED: Windows Terminal is already running; close it to check a session that starts it"
        }
        # A window is open now, so this session joins it. Recorded, not required: a
        # running terminal may not pass the variable on (design.md, Risks).
        $open = Get-Probe "wt-open" 180
        if (-not $open) { Write-Host "  RECORDED: the session in an already open Windows Terminal did not report" }
        else {
            try { Test-Probe $open "Windows Terminal already open" }
            catch { Write-Host "  RECORDED: a session in an already open Windows Terminal lacks the tools ($_)" }
        }
        Stop-Server
    } else {
        Write-Host "  SKIPPED: Windows Terminal is not installed; only the headless session was checked"
    }
    Write-Host "PASS: bundled CLI tools in Windows sessions"
} catch {
    Write-Host "FAIL: $_"
    $Failed = $true
} finally {
    Stop-Server
    Get-ChildItem -Path $Work -Filter probe.json -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        $id = (Get-Content $_.FullName -Raw | ConvertFrom-Json).pid
        Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
    }
    foreach ($name in $Saved.Keys) { [Environment]::SetEnvironmentVariable($name, $Saved[$name]) }
    Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
}
if ($Failed) { exit 1 }
