<#
.SYNOPSIS
  Fail unless every given file is signed as the SignPath policy requires.
.DESCRIPTION
  release-signing: status Valid, signer "SignPath Foundation", timestamped.
  test-signing:    signer is our self-signed test certificate and the file is
                   intact. Its root is not trusted here, so status is never Valid.
  -Zip also checks pi-dashboard.exe inside that archive.
  Reads files only, so arm64 binaries can be checked on an x64 runner.
  See change: windows-authenticode-signing (D7).
#>
param(
  [Parameter(Mandatory)][ValidateSet('test-signing', 'release-signing')][string]$Policy,
  [Parameter(Mandatory)][string[]]$Files,
  [string]$Zip
)
$ErrorActionPreference = 'Stop'

$signer = @{
  'release-signing' = 'SignPath Foundation'
  'test-signing'    = "Test certificate for 'pi-agent-dashboard [OSS]'"
}[$Policy]
$allowed = @{
  'release-signing' = @('Valid')
  'test-signing'    = @('Valid', 'UnknownError', 'NotTrusted')
}[$Policy]

$targets = @($Files)
$tmp = $null
if ($Zip) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ([System.IO.Path]::GetRandomFileName())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $archive = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Zip).Path)
  try {
    $entries = @($archive.Entries | Where-Object { $_.Name -eq 'pi-dashboard.exe' })
    if ($entries.Count -ne 1) { throw "expected one pi-dashboard.exe in $Zip, found $($entries.Count)" }
    $extracted = Join-Path $tmp 'pi-dashboard.exe'
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entries[0], $extracted)
  } finally { $archive.Dispose() }
  $targets += $extracted
}

$failed = $false
foreach ($file in $targets) {
  $sig = Get-AuthenticodeSignature -LiteralPath $file
  $name = if ($sig.SignerCertificate) { $sig.SignerCertificate.GetNameInfo('SimpleName', $false) } else { '(none)' }
  Write-Host "$file`n  status=$($sig.Status) signer=$name timestamped=$($null -ne $sig.TimeStamperCertificate)"
  $problems = @()
  if ("$($sig.Status)" -notin $allowed) { $problems += "status $($sig.Status): $($sig.StatusMessage)" }
  if ($name -cne $signer) { $problems += "signer '$name', expected '$signer'" }
  if ($Policy -eq 'release-signing' -and -not $sig.TimeStamperCertificate) { $problems += 'no timestamp' }
  if ($problems) {
    Write-Host "::error::$file is not signed for $Policy ($($problems -join '; '))"
    $failed = $true
  }
}
if ($tmp) { Remove-Item -Recurse -Force $tmp }
if ($failed) { exit 1 }
Write-Host "OK: $($targets.Count) file(s) signed for $Policy"
