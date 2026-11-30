# Test Plan — sync-pi-shell-git-on-path

Stage: design (plan-proposal; hard gate)   Generated: 2026-11-30

## Decisions

No spec gaps. Every Triple fills from the deltas and design.md:
- pi 1.7.0 `findGitBashOfGitOnPath` rules (design Context): `win32.normalize(trim)`,
  lowercase suffix `\usr\bin\sh.exe`, root keeps case and trailing `\`,
  `win32.join(root, "bin", "bash.exe")`, `exists`;
- Git ≥ 2.47 on Windows reports the first `sh` on its PATH (git `run-command.c` v2.47.0);
- probe: `git var GIT_SHELL_PATH`, `encoding: "utf8"`, `timeout: 5000`, `windowsHide: true`,
  the spawn env; timeout → warning + readout not cached (D2);
- gate run envs D4.3 / D4.4; unusable runner Git fails the leg.

The Windows spike (design D5) is an investigation step, not a test scenario; it is
task 1 with a STOP gate, recorded in `spike-findings.md`.

Fixture rule (design D1): every `usr\bin\sh.exe`- / `cmd\git.exe`-shaped path in a
scanned test file is built from segments (`path.win32.join`), never a literal, so
`no-hardcoded-bundled-git-paths.test.ts` stays green without an allowlist entry.

Harness exemplar = the nearest existing test of the same category, verified on disk.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| E1 | windows-git-bash-runtime: Active source — lookup order | decision-table | L1 | automated | (a) `ProgramFiles\Git\bin\bash.exe` exists + probe hit; (b) no PF Git, PATH `C:\Windows\System32;D:\Tools\Git\cmd`, `git.exe` in `D:\Tools\Git\cmd`, probe → `D:/Tools/Git/usr/bin/sh.exe`, `D:\Tools\Git\bin\bash.exe` exists; (c) as (b) but probe → `null` | `resolvePiShell({ env, exists, gitShellPath })` | (a) PF Git bash, probe NOT called; (b) `D:\Tools\Git\bin\bash.exe`, `isWslLauncher: false`; (c) `C:\Windows\System32\bash.exe`, `isWslLauncher: true` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E2 | windows-git-bash-runtime: Active source — suffix + normalization | EP | L1 | automated | no PF Git, `D:\G\cmd\git.exe` first on PATH, a later `D:\other\bash.exe`; probe stdout ∈ {`D:/G/usr/bin/sh.exe\r\n`, `D:\G\USR\BIN\SH.EXE`, `/bin/sh`, `C:\foousr\bin\sh.exe`, `D:\G\usr\bin\bash.exe`, `""`}; `bin\bash.exe` exists under each derived root | `resolvePiShell` | first → `D:\G\bin\bash.exe`; second → `D:\G\bin\bash.exe` with root case kept (`D:\G\`); the other four → `D:\other\bash.exe` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E3 | windows-git-bash-runtime: Git shell not ending in usr\bin\sh.exe is ignored | BVA | L1 | automated | probe → `D:/G/usr/bin/sh.exe`; `D:\G\bin\bash.exe` absent; PATH bash (i) `D:\other\bash.exe`, (ii) none | `resolvePiShell` | (i) `D:\other\bash.exe`; (ii) `null` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E4 | windows-git-bash-runtime: git.exe = first PATH dir holding it | EP | L1 | automated | PATH `D:\A;D:\B` both holding `git.exe`; then PATH with no `git.exe` | `resolvePiShell` with a recording probe | probe called exactly once with `D:\A\git.exe`; no `git.exe` → probe called 0 times; a call without `gitShellPath` is a type error (`@ts-expect-error`) | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E5 | windows-git-bash-runtime: rootless GIT_SHELL_PATH mirrors pi | BVA | L1 | automated | probe → `\usr\bin\sh.exe`; `exists` true only for `\bin\bash.exe` | `resolvePiShell` | result `\bin\bash.exe` (drive-rooted, as pi's `win32.join`) | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E6 | windows-git-bash-runtime: probe contract | EP | L1 | automated | mocked `./exec.js` `spawnSync` returning {status 0, stdout `X\n`}, {status 1}, {status null, error ETIMEDOUT}, {status null, error ENOENT}, a throw | `probeGitShellPath("D:\\G\\cmd\\git.exe", env, { onTimeout })` | called with args `["var","GIT_SHELL_PATH"]` and options `{encoding:"utf8", timeout:5000, windowsHide:true, env}`; returns `X\n`, `null`, `null`, `null`, `null`; `onTimeout` called once, only for ETIMEDOUT | `packages/shared/src/__tests__/binary-lookup.test.ts` (mocks the exec wrapper) |
| E7 | windows-git-bash-runtime: readout reports Git Bash found via git on PATH | decision-table | L1 | automated | win32 readout, host source, `spawnEnv` PATH `C:\Windows\System32;D:\Tools\Git\cmd`, seam probe → `D:/Tools/Git/usr/bin/sh.exe`, `D:\Tools\Git\bin\bash.exe` exists | `getGitSourceReadout(which, { spawnEnv, exists, gitShellPath })` | `shellPath` `D:\Tools\Git\bin\bash.exe`, `shellIsWslLauncher: false`; probe received the same `spawnEnv` object | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E8 | windows-git-bash-runtime: Bundled git yields no shell | EP | L1 | automated | bundled source, `windowsBashSource` bundled, bundle has `usr\bin\bash.exe` + `sh.exe`, no `bin\bash.exe`; seam probe → `<bundle>/usr/bin/sh.exe`; System32 `bash.exe` on PATH | `getGitSourceReadout` | `shellPath` = bundle `usr\bin\bash.exe` (not System32, not `<bundle>\bin\bash.exe`) | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E9 | windows-git-bash-runtime: Host bash mode follows the first sh.exe git reports | EP | L1 | automated | bundled source, `windowsBashSource` host, PATH has `C:\Windows\System32` then `D:\msys64\usr\bin` (holds `sh.exe`), bundle `usr\bin` last; `D:\msys64\bin\bash.exe` exists; seam probe → `D:/msys64/usr/bin/sh.exe` | `getGitSourceReadout` | `shellPath` `D:\msys64\bin\bash.exe` (not the earlier System32 launcher) | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E10 | windows-git-bash-runtime: Doctor host remedy names Git 2.47 | EP | L1 | automated | readout `{ source: "host", shellIsWslLauncher: true, bashSetting: "bundled" }`; and `{ source: "bundled", … }` | `bashSourceCheck` via the doctor checks | host: `warning`, code `doctor.bash_is_wsl_launcher`, suggestion contains `2.47` and `windowsGitSource`; bundled: suggestion unchanged (update/reinstall app) | `packages/shared/src/__tests__/doctor-core.test.ts` |
| E11 | electron-build-pipeline: gate loads the shipped probe | EP | L1 | automated | `bundleLayout("R")` | layout read | `helpers.gitShellPathProbe` = `R\server\node_modules\@blackbelt-technology\pi-dashboard-shared\src\platform\git-shell-path-probe.ts`; that file exists in `packages/shared/src/platform/` and imports only `./exec.js` | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| E12 | electron-build-pipeline: bundled/host runs drop host Git dirs | decision-table | L1 | automated | inherited PATH `C:\Program Files\Git\cmd;C:\Program Files\Git\usr\bin;C:\Program Files\Git\mingw64\bin;C:\Windows\System32;C:\tools`; fake `exists`: `git.exe` in cmd and mingw64\bin, `sh.exe`+`bash.exe` in usr\bin, `bash.exe` in System32, nothing in `C:\tools` | exported pure PATH filter of the gate | result `C:\Windows\System32;C:\tools`; order kept | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| E13 | electron-build-pipeline: git-on-path run env | EP | L1 | automated | `GitRoot = C:\Program Files\Git`, stub dir `T\stub-host`, empty dir `T\no-git`, inherited env as E12 plus `ProgramW6432` | exported git-on-path env builder | PATH exactly `C:\Program Files\Git\cmd;T\stub-host;C:\Windows\System32;C:\tools;C:\Program Files\Git\usr\bin`; `ProgramFiles`, `ProgramFiles(x86)`, `ProgramW6432` = `T\no-git`; no bundled-git env vars set; exactly one PATH-cased key, named `PATH` (platform-primitives) | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| E14 | electron-build-pipeline: bundled run, replica wired with probe | EP | electron | automated | win32 electron leg, D4.3 bundled env, shipped pi 1.7.x | `assert-bundled-bash-resolvable.mjs` in `_electron-build.yml` | log `[bundled] pi shell = …\git\usr\bin\bash.exe`; diag names the probed bundled `git.exe` and its `GIT_SHELL_PATH`; replica agrees; leg green | `.github/workflows/_electron-build.yml:443` |
| E15 | electron-build-pipeline: host run, replica wired with probe | EP | electron | automated | win32 electron leg, D4.3 host env | same gate step | log `[host] pi shell = …\stub-host\bash.exe`; replica agrees | `.github/workflows/_electron-build.yml:443` |
| E16 | electron-build-pipeline: Git Bash found through git on PATH agrees with pi | EP | electron | automated | win32 electron leg (x64 and arm64-cross), D4.4 env with the runner's Git | same gate step | log `[git-on-path] pi shell = <GitRoot>\bin\bash.exe` (not stub, not System32); replica agrees; leg green | `.github/workflows/_electron-build.yml:443` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | windows-git-bash-runtime: probe bounded and cached | threshold | L1 | automated | 50 consecutive `getGitSourceReadout` calls on win32 with a counting seam probe returning a hit | probe calls = 1; probe options carry `timeout: 5000` | one test run |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| X1 | windows-git-bash-runtime: probe timeout logged, not cached | fault-injection (delay) | L1 | automated | seam probe times out on call 1 (fires `onTimeout`, returns `null`), returns a hit on call 2 | two `getGitSourceReadout` calls | call 1: `shellPath` = PATH `bash.exe` fallback, exactly one warning naming the probed `git.exe` and `5 s`; call 2: probe called again, `shellPath` = `<root>\bin\bash.exe` | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| X2 | windows-git-bash-runtime: failing probe falls through and is cached | fault-injection (abort) | L1 | automated | seam probe returns `null` (exit 1, Git < 2.47) | two `getGitSourceReadout` calls | `shellPath` = first PATH `bash.exe`; no warning; probe called once across both calls | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| X3 | electron-build-pipeline: Runner without a usable host Git fails the leg | fault-injection (abort) | L1 | automated | exported runner-Git locator given (a) empty `where` output, (b) probe exit 1, (c) probe → `<R>/usr/bin/sh.exe` with no `<R>\bin\bash.exe` | locator call | returns an error string naming (a) "no git.exe on PATH", (b) the exit status, (c) the missing `<R>\bin\bash.exe`; the gate's `fail()` path receives it (no skip) | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| X4 | windows-git-bash-runtime: path-literal invariant holds | EP | L1 | automated | the changed sources and tests | `no-hardcoded-bundled-git-paths.test.ts` | passes with an unchanged ALLOWLIST | `packages/shared/src/__tests__/no-hardcoded-bundled-git-paths.test.ts` |

---

## Coverage summary

- Requirements covered: 3/3 (windows-git-bash-runtime ×2, electron-build-pipeline ×1)
- Scenarios by class: edge 16 · perf 1 · frontend 0 · error 4
- Scenarios by level: L1 18 · electron 3
- Scenarios by disposition: automated 21 · manual-only 0

## New infra needed

- none (the gate gains exported pure helpers; CI step unchanged)
