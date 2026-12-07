# Test: the default tier-3 port pool opens nothing until a mint needs it (Windows)
#
# The Windows twin of `72-preview-pool-lazy-listeners.sh` (test-plan #RE14).
# Boot: zero listeners in 18600-18699 for a loopback bind and a wildcard bind.
# Loopback bind after a mint: still zero. Wildcard bind after a LAN-IP mint (a
# trusted network peer, tier 3): exactly one listener on the wildcard host, gone
# once the capability ends (removing its target revokes it, as idle expiry does).
# Sockets are listed with Get-NetTCPConnection; the wildcard half needs a
# non-loopback IPv4 address (NOTE + partial PASS otherwise).
#
# See change: enable-remote-preview-origins-by-default.

$ErrorActionPreference = "Stop"

$port = if ($env:DASHBOARD_PORT) { $env:DASHBOARD_PORT } else { "18331" }
$piPort = if ($env:PI_GATEWAY_PORT) { $env:PI_GATEWAY_PORT } else { "19331" }
$upPort = if ($env:QA_UPSTREAM_PORT) { $env:QA_UPSTREAM_PORT } else { "18332" }
$poolFrom = 18600
$poolTo = 18699

Write-Host "=== Test: lazy tier-3 pool listeners (RE14) ==="

if (-not (Get-Command pi-dashboard -ErrorAction SilentlyContinue)) {
  Write-Host "SKIP: pi-dashboard not on PATH"
  exit 0
}

$qaHome = Join-Path $env:TEMP "qa-pool-$PID"
$upProc = $null

function Stop-Dash {
  try { & pi-dashboard stop 2>$null | Out-Null } catch {}
}

function Cleanup {
  Stop-Dash
  if ($script:upProc -and -not $script:upProc.HasExited) {
    Stop-Process -Id $script:upProc.Id -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path $script:qaHome) {
    Remove-Item -Recurse -Force $script:qaHome -ErrorAction SilentlyContinue
  }
}

# "<addr>:<port>" for every listening socket in the pool range.
function Get-PoolListeners {
  @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -ge $poolFrom -and $_.LocalPort -le $poolTo } |
    ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)" } | Sort-Object -Unique)
}

function Assert-NoPoolListeners([string]$label) {
  $got = Get-PoolListeners
  if ($got.Count -ne 0) { throw "FAIL: $label — expected zero listeners in $poolFrom-$poolTo, got: $($got -join ', ')" }
  Write-Host "OK: $label — zero listeners in $poolFrom-$poolTo"
}

function Start-Dash([string]$configJson) {
  Stop-Dash
  Start-Sleep -Seconds 2
  if (Test-Path $qaHome) { Remove-Item -Recurse -Force $qaHome }
  New-Item -ItemType Directory -Force -Path (Join-Path $qaHome ".pi\dashboard") | Out-Null
  Set-Content -Path (Join-Path $qaHome ".pi\dashboard\config.json") -Value $configJson -NoNewline -Encoding ascii
  $env:HOME = $qaHome
  $env:USERPROFILE = $qaHome
  $null = Start-Process -FilePath "pi-dashboard" `
    -ArgumentList @("start", "--port", $port, "--pi-port", $piPort, "--no-tunnel") `
    -PassThru -WindowStyle Hidden
  $waited = 0
  while ($waited -lt 90) {
    try {
      $h = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 3 -UseBasicParsing
      if ($h.StatusCode -eq 200) { return }
    } catch { }
    Start-Sleep -Seconds 2
    $waited += 2
  }
  throw "FAIL: dashboard never started on :$port"
}

trap { Cleanup; break }

try {
  # A loopback upstream for the preview target (the live-server gate only accepts loopback targets).
  $upScript = "require('http').createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<h1>up</h1>')}).listen($upPort,'127.0.0.1')"
  $upProc = Start-Process -FilePath "node" -ArgumentList @("-e", "`"$upScript`"") -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 1

  # ---------------------------------------------------------------- loopback bind
  Write-Host "--- loopback bind: boot, then a mint ---"
  Start-Dash '{"bindHost":"127.0.0.1"}'
  Assert-NoPoolListeners "loopback bind, boot"

  # `pi-dashboard api` mints local proof; a bare request is refused under the strict default.
  $startBody = "{`"host`":`"127.0.0.1`",`"port`":$upPort,`"label`":`"re14-lo`"}" -replace '"', '\"'
  $startOut = (& pi-dashboard api POST /api/live-server/start --port $port --data $startBody 2>&1 | Out-String)
  $target = ($startOut | ConvertFrom-Json).data.id
  if (-not $target) { throw "FAIL: could not register the loopback target: $startOut" }
  $mintBody = '{"accept":["origin","preview"]}' -replace '"', '\"'
  $mintOut = (& pi-dashboard api POST "/api/live-server/$target/capability" --port $port --data $mintBody 2>&1 | Out-String)
  $tier = ($mintOut | ConvertFrom-Json).tier
  Write-Host "loopback mint answered tier $tier"
  if ("$tier" -eq "3") { throw "FAIL: a loopback bind minted tier 3" }
  Assert-NoPoolListeners "loopback bind, after a mint"

  # ---------------------------------------------------------------- wildcard bind
  $lan = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    Select-Object -First 1 -ExpandProperty IPAddress)
  if (-not $lan) {
    Write-Host "NOTE: no non-loopback IPv4 interface - wildcard half skipped"
    Write-Host "PASS: (partial) lazy listeners: boot + loopback bind expose nothing"
    Cleanup
    exit 0
  }

  Write-Host "--- wildcard bind (0.0.0.0, LAN $lan): boot, LAN-IP mint, end of capability ---"
  # The LAN address is a trusted network (legacy mode): its requests are network-trust principals, which tier 3 admits.
  Start-Dash "{`"bindHost`":`"0.0.0.0`",`"trustedNetworks`":[`"$lan/32`"],`"network`":{`"trustMode`":`"legacy`",`"trustModeOrigin`":`"operator`"}}"
  Assert-NoPoolListeners "wildcard bind, boot"

  $lanBase = "http://${lan}:$port"
  $reg = Invoke-RestMethod -Uri "$lanBase/api/live-server/start" -Method POST -ContentType "application/json" `
    -Body "{`"host`":`"127.0.0.1`",`"port`":$upPort,`"label`":`"re14-lan`"}" -TimeoutSec 10
  $target = $reg.data.id
  if (-not $target) { throw "FAIL: could not register the target as the LAN peer" }
  $mint = Invoke-RestMethod -Uri "$lanBase/api/live-server/$target/capability" -Method POST -ContentType "application/json" `
    -Body '{"accept":["origin","preview"]}' -TimeoutSec 10
  if ("$($mint.tier)" -ne "3") { throw "FAIL: LAN-IP mint was tier $($mint.tier) (expected 3): $($mint | ConvertTo-Json -Compress)" }
  $originPort = [int]([uri]$mint.origin).Port
  if ($originPort -lt $poolFrom -or $originPort -gt $poolTo) { throw "FAIL: tier-3 origin $($mint.origin) is outside $poolFrom-$poolTo" }

  $got = Get-PoolListeners
  if ($got.Count -ne 1) { throw "FAIL: after a LAN-IP mint expected exactly one listener in the range, got: $($got -join ', ')" }
  # Bound to the configured host: the wildcard.
  if ($got[0] -ne "0.0.0.0:$originPort") { throw "FAIL: the pool listener is not on the configured wildcard host: $($got[0]) (origin port $originPort)" }
  Write-Host "OK: wildcard bind, after a mint - exactly one listener: $($got[0])"

  $null = Invoke-RestMethod -Uri "$lanBase/api/live-server/$target" -Method DELETE -TimeoutSec 10
  $waited = 0
  while ($waited -lt 30 -and (Get-PoolListeners).Count -ne 0) {
    Start-Sleep -Seconds 1
    $waited++
  }
  Assert-NoPoolListeners "wildcard bind, after the capability ended"

  Write-Host "PASS: tier-3 pool listeners are lazy; loopback bind exposes nothing; wildcard bind opens exactly one per live capability and closes it"
} finally {
  Cleanup
}
