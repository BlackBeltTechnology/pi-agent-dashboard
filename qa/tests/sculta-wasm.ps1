# Test: Sculta runs as WebAssembly on Windows x64 through pi-blender (no native Sculta build exists there).
#
# Change: add-sculta-modelling, test-plan #E42 (blender-companion-runtimes / Sculta native first,
# WebAssembly fallback). L2: needs a Windows x64 VM with Node + npm and network access.
# Checks: empty cache -> `pi-blender ensure --only sculta --json` reports sculta.flavour = wasm, exit 0;
# then `initialize` + `sculta_eval` (p = box(1,1,1), out ["a.glb"]) piped into `pi-blender mcp` returns a
# non-error result and writes a.glb starting with the glTF magic.
$ErrorActionPreference = "Stop"

Write-Host "=== Test: Sculta WebAssembly flavour on Windows (pi-blender) ==="

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..\..")
$work = Join-Path $env:TEMP "pi-sculta-wasm-$(Get-Random)"
New-Item -ItemType Directory -Path $work -Force | Out-Null
try {
    Push-Location $work
    $env:NODE_OPTIONS = ""
    # Empty, private caches; no overrides that would bypass provisioning.
    $env:SCULTA_HOME = Join-Path $work "sculta-home"
    $env:BLENDER_WASM_HOME = Join-Path $work "blender-home"
    foreach ($v in @("SCULTA_BIN", "SCULTA_FLAVOR", "SCULTA_MCP_ROOT", "BLENDER_WASM_DIR")) {
        Remove-Item "Env:$v" -ErrorAction SilentlyContinue
    }

    '{ "name": "sculta-wasm-smoke", "version": "0.0.0", "private": true, "type": "module" }' | Set-Content -Path package.json -Encoding utf8

    # Always the packed local workspaces: this test validates the checkout, not the registry.
    $tgz = @()
    foreach ($pkg in @("shared", "blender")) {
        $dir = Join-Path $repoRoot "packages\$pkg"
        if (-not (Test-Path $dir)) { Write-Host "FAIL: no local workspace $dir"; exit 1 }
        Push-Location $dir
        $name = (npm pack --silent --pack-destination $work | Select-Object -Last 1)
        Pop-Location
        $tgz += (Join-Path $work $name)
    }
    npm install --no-audit --no-fund --silent @tgz
    if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: install of packed pi-blender failed"; exit 1 }

    $pb = Join-Path $work "node_modules\.bin\pi-blender.cmd"
    if (-not (Test-Path $pb)) { Write-Host "FAIL: $pb missing after install"; exit 1 }

    # 1. Provision Sculta only.
    $ensureOut = (& $pb ensure --only sculta --json) -join "`n"
    if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: ensure --only sculta exited $LASTEXITCODE`n$ensureOut"; exit 1 }
    $report = $ensureOut | ConvertFrom-Json
    if ($report.sculta.flavour -ne "wasm") { Write-Host "FAIL: sculta.flavour=$($report.sculta.flavour) (expected wasm)`n$ensureOut"; exit 1 }
    Write-Host "OK: ensure --only sculta -> flavour wasm, exit 0"

    $native = Get-ChildItem -Path $env:SCULTA_HOME -Recurse -Include "sculta.exe", "sculta-mcp.exe" -ErrorAction SilentlyContinue
    if ($native) { Write-Host "FAIL: native Sculta executable in the cache: $($native[0].FullName)"; exit 1 }

    # 2. One sculta_eval through the MCP server rooted at $work.
    $mcpIn = @(
        '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"qa","version":"1"}}}',
        '{"jsonrpc":"2.0","method":"notifications/initialized"}',
        '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"sculta_eval","arguments":{"code":"p = box(1,1,1)","out":["a.glb"]}}}'
    ) -join "`n"
    $mcpOut = $mcpIn | & $pb mcp --root $work 2>$null
    $msgs = $mcpOut | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json }
    $init = $msgs | Where-Object { $_.id -eq 1 }
    $call = $msgs | Where-Object { $_.id -eq 2 }
    if (-not $init -or -not $init.result) { Write-Host "FAIL: no initialize result"; exit 1 }
    if (-not $call -or $call.error) { Write-Host "FAIL: sculta_eval JSON-RPC error: $($call.error | ConvertTo-Json -Compress)"; exit 1 }
    if ($call.result.isError -eq $true) { Write-Host "FAIL: sculta_eval returned an error: $($call.result.content | ConvertTo-Json -Compress)"; exit 1 }
    Write-Host "OK: sculta_eval succeeded"

    $glb = Join-Path $work "a.glb"
    if (-not (Test-Path $glb)) { Write-Host "FAIL: a.glb was not written"; exit 1 }
    $magic = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes($glb), 0, 4)
    if ($magic -ne "glTF") { Write-Host "FAIL: a.glb magic is '$magic' (expected glTF)"; exit 1 }
    Write-Host "OK: a.glb starts with glTF"

    Write-Host "PASS: Sculta WebAssembly flavour works on this platform"
}
finally {
    Pop-Location
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $work
}
