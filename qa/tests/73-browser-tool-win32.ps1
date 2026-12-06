# Test: the `browser` tool refuses cleanly on Windows (test-plan #BX7).
#
# Real pi + faux model calls `browser open https://example.com` with no
# agent-browser on PATH. The tool must return "not supported yet" (an error
# result, not a crash), the session keeps answering, and no agent-browser
# process is spawned. See change: add-dashboard-browser-tool.
$ErrorActionPreference = "Stop"

if (-not (Get-Command pi -ErrorAction SilentlyContinue)) {
    Write-Host "SKIP: pi not on PATH (browser-tool win32 smoke requires pi installed)"
    exit 0
}

Write-Host "=== Test: browser tool on Windows ==="
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..\..")
$fixture = Join-Path $repoRoot "qa\fixtures\faux-provider.ext.ts"
$bridge = Join-Path $repoRoot "packages\extension\src\bridge.ts"

$env:FAUX_SCRIPT = "browser-cmd"
$env:BROWSER_QA_CMD = "open https://example.com"
$env:PI_DASHBOARD_BRIDGE = "on"

# `pi -p` with the bridge loaded does not exit by itself: run it, wait for the
# scripted final text, then stop it. JSON events make the tool result inspectable.
$outFile = Join-Path $env:TEMP "browser-win32-$(Get-Random).out"
$errFile = "$outFile.err"
$p = Start-Process -FilePath "pi" -ArgumentList @("-p", "go", "-ne", "-e", "`"$fixture`"", "-e", "`"$bridge`"", "--model", "faux/faux-1", "--mode", "json") `
    -RedirectStandardOutput $outFile -RedirectStandardError $errFile -PassThru -NoNewWindow
try {
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline -and -not $p.HasExited) {
        if ((Test-Path $outFile) -and (Select-String -Path $outFile -Pattern "browser step done" -Quiet)) { break }
        Start-Sleep -Seconds 1
    }
    $out = if (Test-Path $outFile) { Get-Content $outFile -Raw } else { "" }
    if ($out -notmatch "browser step done") { Write-Host "FAIL: session did not continue after the refusal"; Write-Host $out; exit 1 }
    if ($out -notmatch "not supported yet") { Write-Host "FAIL: tool did not report 'not supported yet'"; Write-Host $out; exit 1 }
    if (Get-Process -Name "agent-browser*" -ErrorAction SilentlyContinue) { Write-Host "FAIL: an agent-browser process was spawned"; exit 1 }
} finally {
    if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    Remove-Item $outFile, $errFile -ErrorAction SilentlyContinue
}
Write-Host "PASS: browser tool refuses cleanly on Windows"
