# Spike findings — sync-pi-shell-git-on-path (design D5)

Run: https://github.com/BlackBeltTechnology/pi-agent-dashboard/actions/runs/46842477180
(branch `spike/git-shell-on-path`, sha c020e6a33, deleted after the run).
Runner: windows-latest. pi `@earendil-works/pi-coding-agent@1.7.0`.
Bundle: dugite-native `v2.53.0-4` windows-x64 (sha256-checked), `usr\bin\sh.exe` copied to `usr\bin\bash.exe` (as `download-git-windows.mjs`).
Runner Git: `C:\Program Files\Git`, `git version 2.56.1.windows.1`.

All envs: `ProgramFiles`/`ProgramFiles(x86)`/`ProgramW6432` → empty dir; inherited PATH minus dirs holding
`git.exe`/`sh.exe`/`bash.exe` (System32 kept) = `rest`; `stub` = dir with a `bash.exe` copy; cwd = empty dir.
Child probes: `where git.exe|sh.exe|bash.exe`, first git `--version` + `var GIT_SHELL_PATH` (pi's options, child env),
pi's suffix/root derivation, pi `getShellConfig().shell`.

| Env | PATH order | `GIT_SHELL_PATH` (status 0) | `<root>\bin\bash.exe` | pi shell |
|---|---|---|---|---|
| bundled (D4.3) | bundle cmd; usr\bin; mingw64\bin; stub; rest (+GIT_EXEC_PATH, SSL_CERT_FILE) | bundle `…/git/usr/bin/sh.exe` | absent | bundle `usr\bin\bash.exe` |
| bundled, no git vars | same, no GIT_EXEC_PATH/SSL_CERT_FILE | bundle `…/git/usr/bin/sh.exe` | absent | bundle `usr\bin\bash.exe` |
| host (D4.3) | bundle cmd; mingw64\bin; stub; rest; usr\bin | bundle `…/git/usr/bin/sh.exe` | absent | stub `bash.exe` |
| git-on-path (D4.4) | GitRoot\cmd; stub; rest; GitRoot\usr\bin | `C:/Program Files/Git/usr/bin/sh.exe` | present | `C:\Program Files\Git\bin\bash.exe` |
| git-on-path, no stub (item 4) | GitRoot\cmd; rest; GitRoot\usr\bin | same | present | `C:\Program Files\Git\bin\bash.exe` |
| host + foreign sh (item 5) | bundle cmd; mingw64\bin; stub; rest; **GitRoot\usr\bin**; bundle usr\bin | **bundle** `…/git/usr/bin/sh.exe` (not GitRoot's, though `where sh.exe` lists GitRoot's first) | absent | **stub `bash.exe`** |
| GfW cmd, no usr\bin on PATH (item 6) | GitRoot\cmd; rest | `C:/Program Files/Git/usr/bin/sh.exe` | present | `C:\Program Files\Git\bin\bash.exe` |
| bundle cmd, no usr\bin on PATH (extra) | bundle cmd; mingw64\bin; rest | bundle `…/git/usr/bin/sh.exe` | absent | `C:\Windows\System32\bash.exe` |

Probe stdout is forward-slashed with a trailing `\n` (no `\r`). Bundle top level: `cmd etc LICENSE.txt mingw64 usr` — no `bin`.

## Verdict (task 1.2)

1. Bundled env → step 2 null: **match** (bundle root has no `bin\bash.exe`; pi = bundle `usr\bin\bash.exe`).
2. Host env (no foreign `sh.exe`) → stub: **match**.
3. D4.4 → `<GitRoot>\bin\bash.exe`: **match** (also without the stub, item 4).
4. Foreign `<X>\usr\bin\sh.exe` earlier on PATH in host mode → `<X>\bin\bash.exe`: **MISMATCH**.
   The bundle's `cmd\git.exe` reports its OWN `usr\bin\sh.exe` even when another `sh.exe` is first on PATH;
   pi falls through to the first `bash.exe` (stub). Item 6 + the extra row show why: both Git for Windows' and
   dugite-native's `cmd\git.exe` report their own install's `usr\bin\sh.exe` with no `usr\bin` on PATH at all
   (the launcher/runtime prepends its own `usr\bin`). Design Context ("the FIRST `sh.exe` on the PATH git sees")
   is wrong for `cmd\git.exe`: in practice the probe answers "the git's own install root".
   Contradicted: spec scenario **"Host bash mode follows the first sh.exe git reports"** (windows-git-bash-runtime),
   test-plan **E9**, design D2 ("result depends on PATH order"), D4.3 rationale, D5 item 5 and the risk
   "Host bash mode now follows the first `sh.exe` on PATH".

Not measured: `mingw64\bin\git.exe` (non-launcher) as the first `git.exe` on PATH.

## Raw output

```text
SPIKE[runner] hostGit=C:\Program Files\Git\bin\git.exe gitRoot=C:\Program Files\Git whereAll=["C:\\Program Files\\Git\\bin\\git.exe","C:\\Program Files\\Git\\cmd\\git.exe","C:\\Program Files\\Git\\ucrt64\\bin\\git.exe"]
SPIKE[runner] bundled bin\bash.exe exists=false entries=["cmd","etc","LICENSE.txt","mingw64","usr"]
SPIKE[runner] libDir=mingw64
SPIKE[runner] dropped=["C:\\Program Files\\Git\\bin","C:\\Program Files\\Git\\cmd","C:\\Program Files\\Git\\ucrt64\\bin","C:\\Program Files\\Git\\usr\\bin"]
SPIKE[bundled] RESULT {"whereGit":["D:\\a\\_temp\\work\\git\\cmd\\git.exe","D:\\a\\_temp\\work\\git\\mingw64\\bin\\git.exe"],"whereBash":["D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe","C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe","C:\\Windows\\System32\\bash.exe"],"whereSh":["D:\\a\\_temp\\work\\git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.53.0.windows.4","error":null},"gitShellPath":{"status":0,"stdout":"\"D:/a/_temp/work/git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"D:\\a\\_temp\\work\\git\\","bash":"D:\\a\\_temp\\work\\git\\bin\\bash.exe","exists":false},"pi":"D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe"} stderr=""
SPIKE[host] RESULT {"whereGit":["D:\\a\\_temp\\work\\git\\cmd\\git.exe","D:\\a\\_temp\\work\\git\\mingw64\\bin\\git.exe"],"whereBash":["C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe","C:\\Windows\\System32\\bash.exe","D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe"],"whereSh":["D:\\a\\_temp\\work\\git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.53.0.windows.4","error":null},"gitShellPath":{"status":0,"stdout":"\"D:/a/_temp/work/git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"D:\\a\\_temp\\work\\git\\","bash":"D:\\a\\_temp\\work\\git\\bin\\bash.exe","exists":false},"pi":"C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe"} stderr=""
SPIKE[bundled-novars] RESULT {"whereGit":["D:\\a\\_temp\\work\\git\\cmd\\git.exe","D:\\a\\_temp\\work\\git\\mingw64\\bin\\git.exe"],"whereBash":["D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe","C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe","C:\\Windows\\System32\\bash.exe"],"whereSh":["D:\\a\\_temp\\work\\git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.53.0.windows.4","error":null},"gitShellPath":{"status":0,"stdout":"\"D:/a/_temp/work/git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"D:\\a\\_temp\\work\\git\\","bash":"D:\\a\\_temp\\work\\git\\bin\\bash.exe","exists":false},"pi":"D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe"} stderr=""
SPIKE[git-on-path] RESULT {"whereGit":["C:\\Program Files\\Git\\cmd\\git.exe"],"whereBash":["C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe","C:\\Windows\\System32\\bash.exe","C:\\Program Files\\Git\\usr\\bin\\bash.exe"],"whereSh":["C:\\Program Files\\Git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.56.1.windows.1","error":null},"gitShellPath":{"status":0,"stdout":"\"C:/Program Files/Git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"C:\\Program Files\\Git\\","bash":"C:\\Program Files\\Git\\bin\\bash.exe","exists":true},"pi":"C:\\Program Files\\Git\\bin\\bash.exe"} stderr=""
SPIKE[git-on-path-nostub] RESULT {"whereGit":["C:\\Program Files\\Git\\cmd\\git.exe"],"whereBash":["C:\\Windows\\System32\\bash.exe","C:\\Program Files\\Git\\usr\\bin\\bash.exe"],"whereSh":["C:\\Program Files\\Git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.56.1.windows.1","error":null},"gitShellPath":{"status":0,"stdout":"\"C:/Program Files/Git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"C:\\Program Files\\Git\\","bash":"C:\\Program Files\\Git\\bin\\bash.exe","exists":true},"pi":"C:\\Program Files\\Git\\bin\\bash.exe"} stderr=""
SPIKE[host-foreign-sh] RESULT {"whereGit":["D:\\a\\_temp\\work\\git\\cmd\\git.exe","D:\\a\\_temp\\work\\git\\mingw64\\bin\\git.exe"],"whereBash":["C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe","C:\\Windows\\System32\\bash.exe","C:\\Program Files\\Git\\usr\\bin\\bash.exe","D:\\a\\_temp\\work\\git\\usr\\bin\\bash.exe"],"whereSh":["C:\\Program Files\\Git\\usr\\bin\\sh.exe","D:\\a\\_temp\\work\\git\\usr\\bin\\sh.exe"],"gitVersion":{"status":0,"stdout":"git version 2.53.0.windows.4","error":null},"gitShellPath":{"status":0,"stdout":"\"D:/a/_temp/work/git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"D:\\a\\_temp\\work\\git\\","bash":"D:\\a\\_temp\\work\\git\\bin\\bash.exe","exists":false},"pi":"C:\\Users\\runneradmin\\AppData\\Local\\Temp\\spike-D4rwcq\\stub-host\\bash.exe"} stderr=""
SPIKE[gfw-no-usrbin] RESULT {"whereGit":["C:\\Program Files\\Git\\cmd\\git.exe"],"whereBash":["C:\\Windows\\System32\\bash.exe"],"whereSh":[],"gitVersion":{"status":0,"stdout":"git version 2.56.1.windows.1","error":null},"gitShellPath":{"status":0,"stdout":"\"C:/Program Files/Git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"C:\\Program Files\\Git\\","bash":"C:\\Program Files\\Git\\bin\\bash.exe","exists":true},"pi":"C:\\Program Files\\Git\\bin\\bash.exe"} stderr=""
SPIKE[bundled-no-usrbin] RESULT {"whereGit":["D:\\a\\_temp\\work\\git\\cmd\\git.exe","D:\\a\\_temp\\work\\git\\mingw64\\bin\\git.exe"],"whereBash":["C:\\Windows\\System32\\bash.exe"],"whereSh":[],"gitVersion":{"status":0,"stdout":"git version 2.53.0.windows.4","error":null},"gitShellPath":{"status":0,"stdout":"\"D:/a/_temp/work/git/usr/bin/sh.exe\\n\"","stderr":"","error":null},"derivedBash":{"root":"D:\\a\\_temp\\work\\git\\","bash":"D:\\a\\_temp\\work\\git\\bin\\bash.exe","exists":false},"pi":"C:\\Windows\\System32\\bash.exe"} stderr=""
```
