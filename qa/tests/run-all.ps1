# Run all QA tests in order (Windows)
$ErrorActionPreference = "Continue"

$tests = @(
    "01-install.ps1",
    "02-server-start.ps1",
    "03-websocket.ps1",
    "04-terminal.ps1",
    "05-git-ops.ps1",
    "07-electron-bootstrap-v2.ps1",  # skips when ZIP artifact absent
    "09-image-fit-extension.ps1",   # @blackbelt-technology/pi-image-fit install + dep-tree sanity. See change: pi-image-fit-extension.
    "10-bundled-git.ps1",   # bundled dugite-native git+sh present + runnable. See change: embed-git-bash-on-windows.
    "12-openspec-shim.ps1",   # extensionless openspec shim resolves via Git Bash, no node on PATH. See change: provision-openspec-cli-in-sessions.
    "16-windows-path-casing.ps1",   # stub tool on inherited `Path` resolves via /api/tools (#720). See change: fix-windows-path-env-key-casing.
    "20-bundled-cli-tools.ps1",   # packaged app sessions find rg/fd/uv; an earlier jq wins (#E32). SKIPs without a packaged app. See change: bundle-agent-cli-tools.
    "22-worktree-separator.ps1",   # `.worktrees/` entries classify in-tree on `\` separators. See change: manage-worktrees-filter-cleanup.
    "32-origin-gate.ps1"   # header-less mutation allowed, cross-site mutation 403 (#X5). See change: fix-ws-origin-cswsh.
    "35-plugin-install-load.ps1"   # clean prefix: discovery non-empty + browser enabled + no load error + no path outside the prefix (#X7–#X11). See change: fix-browser-plugin-vendor-specifier-resolution.
    "40-agent-path-gate-windows.ps1",   # path-gate + canonical-subject vitest suites natively on win32; exit 77 = no checkout (#X14). See change: ask-agent-file-access-in-chat.
    "54-credential-guard-windows.ps1",   # the shipped credential guard blocks the native Windows vault path forms (#E64); exit 77 = no checkout/tsx. See change: encrypt-credentials-at-rest.
    "55-keychain-windows.ps1",   # Windows Credential Manager holds the data key, vault migrated, decodes after restart (#E92); exit 77 = non-interactive session. See change: encrypt-credentials-at-rest.
    "38-poll-cost.ps1"   # the scan never lists the bridge-auto-started server PID (#X11); exit 77 = SKIP when the server was not bridge-started. See change: optimize-polling-hot-paths.
    "44-photocraft.ps1",   # pi-photocraft install (no TS loader), real release provisioning cacheHit false->true, exec + MCP handshake (#E36). Needs network. See change: add-photocraft-plugin.
    "79-tix-smoke.ps1",   # packed tix + tix-api installed globally, LFS round trip, LF line ends, person from USERNAME (#E70); exit 77 = nothing to install from. See change: ticket-handler-cli.
    "72-preview-pool-lazy-listeners.ps1"   # default tier-3 pool: zero listeners in 18600-18699 at boot (loopback + wildcard bind) and after a loopback mint; one lazy listener per LAN-IP capability, closed when it ends (#RE14). See change: enable-remote-preview-origins-by-default.
)

$passed = 0
$failed = 0
$skipped = 0
$preconditionSkipped = 0
$results = @()

Write-Host "========================================"
Write-Host "           QA Test Suite (Windows)"
Write-Host "========================================"
Write-Host ""

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

foreach ($test in $tests) {
    $testPath = Join-Path $scriptDir $test
    if (-not (Test-Path $testPath)) {
        Write-Host "SKIP: $test (not found)"
        $results += "SKIP  $test"
        $skipped++
        continue
    }

    Write-Host "----------------------------------------"
    Write-Host "Running: $test"
    Write-Host "----------------------------------------"

    try {
        & $testPath
        if ($LASTEXITCODE -eq 0) {
            $passed++
            $results += "PASS  $test"
        } elseif ($LASTEXITCODE -eq 77) {
            # Convention: a script that cannot establish its own precondition exits 77.
            # Loud but NOT a suite failure: the check could not be established on this
            # server (e.g. it was not bridge-started), unlike a missing script.
            $preconditionSkipped++
            $results += "SKIP  $test (precondition not met - not run)"
        } else {
            $failed++
            $results += "FAIL  $test"
        }
    } catch {
        $failed++
        $results += "FAIL  $test ($_)"
    }
    Write-Host ""
}

# Cleanup
try { pi-dashboard stop 2>$null } catch {}

# Summary
Write-Host "========================================"
Write-Host "           Test Results"
Write-Host "========================================"
foreach ($r in $results) {
    Write-Host "  $r"
}
$total = $passed + $failed
Write-Host "========================================"
Write-Host "  Total: $total  Passed: $passed  Failed: $failed  Skipped: $skipped  Precondition-skipped: $preconditionSkipped"
Write-Host "========================================"

# Fail the suite if anything was skipped or failed — skipped tests mean the
# suite is incomplete and could hide real breakage on Windows.
if ($failed -gt 0 -or $skipped -gt 0) { exit 1 }
exit 0
