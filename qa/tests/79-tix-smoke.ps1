# Test: `tix` from its packed packages on a clean Windows machine (test-plan #E70). As 79-tix-smoke.sh, plus the Windows
# rules: core.autocrlf=true leaves tickets/ with LF, and the person comes from USERNAME.
# Set TIX_TARBALLS to a directory with the two tarballs, or run from a checkout with installed dependencies.
# See change: ticket-handler-cli.
$ErrorActionPreference = "Stop"

Write-Host "=== Test: tix install smoke (E70) ==="
foreach ($tool in "node", "npm", "git") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Write-Host "SKIP: $tool is not installed"; exit 77 }
}

function Fail($why) { throw "FAIL: $why" }
# A native command does not stop a script by itself.
function Check($what) { if ($LASTEXITCODE -ne 0) { Fail "$what ended with exit code $LASTEXITCODE" } }

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$work = Join-Path $env:TEMP "tix-smoke-$(Get-Random)"
$start = Get-Location
New-Item -ItemType Directory -Path $work | Out-Null
$saved = @{}
$names = "HOME", "USERPROFILE", "USER", "PATH", "npm_config_prefix", "TIX_NO_UPDATE_CHECK", "TIX_ROOT", "TIX_BASE", "TIX_PERSON", "PI_SESSION_ID"
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name) }

try {
    git lfs version | Out-Null
    Check "git lfs version (git-lfs is not provisioned, qa/packer/scripts)"

    $tarballs = $env:TIX_TARBALLS
    if (-not $tarballs) {
        if (-not (Test-Path (Join-Path $repoRoot "node_modules\typescript"))) { Write-Host "SKIP: no TIX_TARBALLS, and the checkout has no dependencies to build with"; exit 77 }
        $tarballs = Join-Path $work "tarballs"
        New-Item -ItemType Directory -Path $tarballs | Out-Null
        foreach ($package in "tix-api", "tix") {
            Push-Location (Join-Path $repoRoot "packages\$package")
            npm pack --silent --pack-destination $tarballs | Out-Null
            Check "npm pack $package"
            Pop-Location
        }
    }

    foreach ($name in "USER", "TIX_ROOT", "TIX_BASE", "TIX_PERSON", "PI_SESSION_ID") { [Environment]::SetEnvironmentVariable($name, $null) }
    $env:HOME = Join-Path $work "home"
    $env:USERPROFILE = $env:HOME
    $env:npm_config_prefix = Join-Path $work "prefix"
    $env:TIX_NO_UPDATE_CHECK = "1"
    New-Item -ItemType Directory -Path $env:HOME, $env:npm_config_prefix | Out-Null
    $files = Get-ChildItem -Path $tarballs -Filter *.tgz | ForEach-Object { $_.FullName }
    npm install -g --no-audit --no-fund --silent @files
    Check "npm install -g"
    $env:PATH = "$env:npm_config_prefix;$env:PATH"
    git config --global user.name "qa-git"
    git config --global user.email "qa@example.com"
    git config --global init.defaultBranch develop
    git config --global core.autocrlf true
    git lfs install --skip-repo | Out-Null
    Check "git lfs install"

    tix --version
    Check "tix --version"
    Set-Location $work
    $url = "file:///" + ((Join-Path $work "origin.git") -replace "\\", "/")
    git init -q --bare origin.git
    git init -q repo
    Set-Location repo
    git lfs install --local | Out-Null
    git remote add origin $url
    tix init --prefix T
    Check "tix init"

    # The alias of a person is the Windows login name.
    $config = Join-Path (Get-Location) "tickets\config.yaml"
    $set = "const fs = require('fs'); const [path, login] = process.argv.slice(1); const text = fs.readFileSync(path, 'utf8').replace(/^people:.*(?:\n[ #].*)*/m, () => 'people:\n  Quality Tester: [' + JSON.stringify(login) + ']'); fs.writeFileSync(path, text);"
    node -e $set $config $env:USERNAME
    Check "writing people"

    tix new Task "smoke"
    Check "tix new"
    if (-not (Select-String -Path "tickets\T-1\ticket.md" -Pattern "^reporter: Quality Tester" -Quiet)) { Fail "the reporter does not come from USERNAME" }
    tix move T-1 in-progress
    Check "tix move"
    $shot = Join-Path $work "shot.png"
    $bytes = New-Object byte[] 100000
    (New-Object Random).NextBytes($bytes)
    [IO.File]::WriteAllBytes($shot, $bytes)
    $attached = tix attach T-1 $shot --json | ConvertFrom-Json
    Check "tix attach"
    tix validate
    Check "tix validate"
    git add -A
    git commit -q -m "tickets"
    Check "git commit"
    git push -q -u origin develop
    Check "git push"

    git clone -q $url (Join-Path $work "clone")
    Check "git clone"
    Set-Location (Join-Path $work "clone")
    tix fetch T-1 $attached.result.attachment.id
    Check "tix fetch"
    $file = Get-ChildItem "tickets\T-1\attachments" | Select-Object -First 1
    $got = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
    if ($got -ne $attached.result.attachment.sha256) { Fail "the fetched file has the hash $got, the ticket says $($attached.result.attachment.sha256)" }

    foreach ($text in Get-ChildItem "tickets" -Recurse -File -Force | Where-Object { $_.DirectoryName -notmatch "attachments$" }) {
        if ([Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($text.FullName)).Contains("`r`n")) { Fail "$($text.FullName) has CRLF line ends" }
    }
    tix validate
    Check "tix validate in the clone"
    Write-Host "PASS: tix install smoke"
    exit 0
} catch {
    Write-Host $_
    exit 1
} finally {
    Set-Location $start
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
