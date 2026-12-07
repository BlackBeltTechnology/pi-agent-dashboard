# Test Plan — sync-pi-shell-git-on-path

Stage: design (plan-proposal; hard gate)   Generated: 2026-11-30 · Re-planned: 2026-12-02

## Decisions

No spec gaps. Every Triple fills from the deltas and design.md:
- pi 1.7.0 `findGitBashOfGitOnPath` rules (design Context): `win32.normalize(trim)`,
  lowercase suffix `\usr\bin\sh.exe`, root keeps case and trailing `\`,
  `win32.join(root, "bin", "bash.exe")`, `exists`;
- what git prints is measured, not modelled (spike D5, `spike-findings.md`): Git for Windows'
  and the bundled dugite-native `cmd\git.exe` print their OWN install's `usr/bin/sh.exe`,
  with no `usr\bin` on PATH (both measured) and, for dugite-native, also with a foreign
  `sh.exe` first on PATH (Git for Windows in that case unmeasured); the replica only
  consumes the probe output;
- probe: `git var GIT_SHELL_PATH`, `encoding: "utf-8"`, `timeout: 5000`, `windowsHide: true`,
  the spawn env; timeout → warning + readout cached ≤ 60 s (D2);
- gate run envs D4.3 (bundled/host runs unchanged, no PATH filter) / D4.4; unusable runner
  Git fails the leg.

The Windows spike (design D5) is an investigation step, not a test scenario; it is
task 1 with a STOP gate, recorded in `spike-findings.md`. Re-planned 2026-12-02 after the
spike contradicted the old E9 ("host bash mode follows the first sh.exe git reports"):
E9 rewritten to the measured behaviour; E12 (D4.3 PATH filter) dropped with the filter.

Fixture rule (design D1): every `usr\bin\sh.exe`- / `cmd\git.exe`-shaped path in a
scanned test file is built from segments (`path.win32.join`), never a literal, so
`no-hardcoded-bundled-git-paths.test.ts` stays green without an allowlist entry.

Harness exemplar = the nearest existing test of the same category, verified on disk.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| E1 | windows-git-bash-runtime: Active git/bash source (requirement-level: lookup order) | decision-table | L1 | automated | (a) `ProgramFiles\Git\bin\bash.exe` exists + probe hit; (b) no PF Git, PATH `C:\Windows\System32;D:\Tools\Git\cmd`, `git.exe` in `D:\Tools\Git\cmd`, probe → `D:/Tools/Git/usr/bin/sh.exe`, `D:\Tools\Git\bin\bash.exe` exists; (c) as (b) but probe → `null` | `resolvePiShell({ env, exists, gitShellPath })` | (a) PF Git bash, probe NOT called; (b) `D:\Tools\Git\bin\bash.exe`, `isWslLauncher: false`; (c) `C:\Windows\System32\bash.exe`, `isWslLauncher: true` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E2 | windows-git-bash-runtime: Git shell not ending in usr\bin\sh.exe is ignored, branch (a) plus normalization | EP | L1 | automated | no PF Git, `D:\G\cmd\git.exe` first on PATH, a later `D:\other\bash.exe`; probe stdout ∈ {`D:/G/usr/bin/sh.exe\r\n`, `D:\G\USR\BIN\SH.EXE`, `/bin/sh`, `C:\foousr\bin\sh.exe`, `D:\G\usr\bin\bash.exe`, `""`}; `bin\bash.exe` exists under each derived root | `resolvePiShell` | first → `D:\G\bin\bash.exe`; second → `D:\G\bin\bash.exe` with root case kept (`D:\G\`); the other four → `D:\other\bash.exe` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E3 | windows-git-bash-runtime: Git shell not ending in usr\bin\sh.exe is ignored, branch (b) | BVA | L1 | automated | probe → `D:/G/usr/bin/sh.exe`; `D:\G\bin\bash.exe` absent; PATH bash (i) `D:\other\bash.exe`, (ii) none | `resolvePiShell` | (i) `D:\other\bash.exe`; (ii) `null` | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E4 | windows-git-bash-runtime: Active git/bash source (requirement-level: git.exe = first PATH dir holding it) | EP | L1 | automated | PATH `D:\A;D:\B` both holding `git.exe`; then PATH with no `git.exe` | `resolvePiShell` with a recording probe | probe called exactly once with `D:\A\git.exe`; no `git.exe` → probe called 0 times; a call without `gitShellPath` is a type error (`@ts-expect-error`) | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E5 | windows-git-bash-runtime: Active git/bash source (requirement-level: rootless GIT_SHELL_PATH mirrors pi) | BVA | L1 | automated | no PF Git; PATH `D:\G` holding `git.exe`; probe → `\usr\bin\sh.exe`; `exists` true only for `D:\G\git.exe` and `\bin\bash.exe` | `resolvePiShell` with a recording probe | probe called once with `D:\G\git.exe`; result `\bin\bash.exe` (drive-rooted, as pi's `win32.join`) | `packages/shared/src/__tests__/resolve-pi-shell.test.ts` |
| E6 | windows-git-bash-runtime: Active git/bash source (requirement-level: probe contract) | EP | L1 | automated | mocked `node:child_process` `spawnSync` (reached through `./exec.js`) returning {status 0, stdout `X\n`}, {status 1}, {status null, error ETIMEDOUT}, {status null, error ENOENT}, a throw | `probeGitShellPath("D:\\G\\cmd\\git.exe", env, { onTimeout })` | called with args `["var","GIT_SHELL_PATH"]` and options `{encoding:"utf-8", timeout:5000, windowsHide:true, env}`; returns `X\n`, `null`, `null`, `null`, `null`; `onTimeout` called once, only for ETIMEDOUT | new `packages/shared/src/__tests__/git-shell-path-probe.test.ts`; exemplar `packages/shared/src/__tests__/platform-exec-windowshide.test.ts` (mocks `node:child_process`, asserts wrapper options) |
| E7 | windows-git-bash-runtime: Host Git outside Program Files is found through git on PATH | decision-table | L1 | automated | win32 readout, host source, `spawnEnv` PATH `C:\Windows\System32;D:\Tools\Git\cmd`, seam probe → `D:/Tools/Git/usr/bin/sh.exe`, `D:\Tools\Git\bin\bash.exe` exists | `getGitSourceReadout(which, { spawnEnv, exists, gitShellPath })` | `shellPath` `D:\Tools\Git\bin\bash.exe`, `shellIsWslLauncher: false`; probe received the same `spawnEnv` object | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E8 | windows-git-bash-runtime: Bundled git yields no shell through the git-on-PATH step | EP | L1 | automated | bundled source, `windowsBashSource` bundled, bundle has `usr\bin\bash.exe` + `sh.exe`, no `bin\bash.exe`; seam probe → `<bundle>/usr/bin/sh.exe`; System32 `bash.exe` on PATH | `getGitSourceReadout` | `shellPath` = bundle `usr\bin\bash.exe` (not System32, not `<bundle>\bin\bash.exe`) | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E9 | windows-git-bash-runtime: Foreign sh.exe earlier on PATH does not redirect host bash mode | EP | L1 | automated | bundled source, `windowsBashSource` host, bundle `cmd` first on PATH, then `C:\Windows\System32` (holds `bash.exe`), then `D:\msys64\usr\bin` (holds `sh.exe`), bundle `usr\bin` last; `D:\msys64\bin\bash.exe` exists; bundle has no `bin\bash.exe`; seam probe (bundled git, as measured) → `<bundle>/usr/bin/sh.exe` | `getGitSourceReadout` | probe called with the bundle's `git.exe`; `shellPath` = `C:\Windows\System32\bash.exe` (first `bash.exe` on PATH), NOT `D:\msys64\bin\bash.exe`; `shellIsWslLauncher: true` | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| E10 | windows-git-bash-runtime: Doctor warns when pi would pick the WSL launcher unasked (host remedy) | EP | L1 | automated | readout `{ source: "host", shellIsWslLauncher: true, bashSetting: "bundled" }`; and `{ source: "bundled", … }` | `bashSourceCheck` via the doctor checks | host: `warning`, code `doctor.bash_is_wsl_launcher`, suggestion contains `2.47` and `windowsGitSource`; bundled: suggestion unchanged (update/reinstall app) | `packages/shared/src/__tests__/doctor-core.test.ts` |
| E11 | electron-build-pipeline: Dashboard readout agrees with pi (requirement-level: gate loads the shipped probe) | EP | L1 | automated | `bundleLayout("R")` | layout read | `helpers.gitShellPathProbe` = `R\server\node_modules\@blackbelt-technology\pi-dashboard-shared\src\platform\git-shell-path-probe.ts`; that file exists in `packages/shared/src/platform/` and imports only `./exec.js` | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| E13 | electron-build-pipeline: Git Bash found through git on PATH agrees with pi (requirement-level: run env) | EP | L1 | automated | `GitRoot = C:\Program Files\Git\` (trailing `\`, as derived), stub dir `T\stub-host`, empty dir `T\no-git`, inherited PATH `C:\Program Files\Git\cmd;C:\Program Files\Git\usr\bin;C:\Program Files\Git\mingw64\bin;C:\Windows\System32;C:\tools` (fake `exists`: `git.exe` in cmd and mingw64\bin, `sh.exe`+`bash.exe` in usr\bin, `bash.exe` in System32, nothing in `C:\tools`) plus `ProgramFiles`/`ProgramFiles(x86)`/`ProgramW6432` | exported git-on-path env builder | PATH exactly `C:\Program Files\Git\cmd;T\stub-host;C:\Windows\System32;C:\tools;C:\Program Files\Git\usr\bin`; `ProgramFiles`, `ProgramFiles(x86)`, `ProgramW6432` = `T\no-git`; no bundled-git env vars set; exactly one PATH-cased key, named `PATH` (platform-primitives) | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| E14 | electron-build-pipeline: Dashboard readout agrees with pi (bundled run; also windows-git-bash-runtime: pi's git-on-PATH step does not bypass the bundled bash) | EP | electron | automated | win32 electron leg, D4.3 bundled env, shipped pi 1.7.x | `assert-bundled-bash-resolvable.mjs` in `_electron-build.yml` | log `[bundled] pi shell = …\git\usr\bin\bash.exe` and, on success too, `[bundled] git.exe=<bundle>\cmd\git.exe GIT_SHELL_PATH=<bundle>/usr/bin/sh.exe` (x64) or a launch failure (arm64 cross leg); replica agrees; leg green | `.github/workflows/_electron-build.yml:443` |
| E15 | electron-build-pipeline: Dashboard readout agrees with pi (host run) | EP | electron | automated | win32 electron leg, D4.3 host env | same gate step | log `[host] pi shell = …\stub-host\bash.exe`; replica agrees | `.github/workflows/_electron-build.yml:443` |
| E16 | electron-build-pipeline: Git Bash found through git on PATH agrees with pi | EP | electron | automated | win32 electron leg (x64 and arm64-cross), D4.4 env with the runner's Git | same gate step | log `[git-on-path] pi shell = <GitRoot>\bin\bash.exe` (not stub, not System32); replica agrees; leg green | `.github/workflows/_electron-build.yml:443` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | windows-git-bash-runtime: Active git/bash source (requirement-level: probe bounded and cached) | threshold | L1 | automated | 50 consecutive `getGitSourceReadout` calls on win32 with a counting seam probe returning a hit | probe calls = 1 (the 5 s timeout is E6's) | one test run |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable | harness exemplar |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|------------------|
| X1 | windows-git-bash-runtime: Probe timeout is logged and re-probed after 60 s | fault-injection (delay) | L1 | automated | seam probe times out on call 1 (fires `onTimeout`, returns `null`), returns a hit afterwards; `now` seam | three `getGitSourceReadout` calls at t=0, t=59 s, t=61 s | t=0: `shellPath` = PATH `bash.exe` fallback, exactly one warning naming the probed `git.exe` and `5 s`; t=59 s: cached, no probe call; t=61 s: probe called again, `shellPath` = `<root>\bin\bash.exe` | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| X2 | windows-git-bash-runtime: Failing git probe falls through to bash on PATH | fault-injection (abort) | L1 | automated | seam probe returns `null` (exit 1, Git < 2.47) | two `getGitSourceReadout` calls | `shellPath` = first PATH `bash.exe`; no warning; probe called once across both calls | `packages/shared/src/__tests__/git-source-readout.test.ts` |
| X3 | electron-build-pipeline: Runner without a usable host Git fails the leg | fault-injection (abort) | L1 | automated | exported runner-Git locator with an injected `fail` spy (throws to stop) given `where git.exe` hits and fakes: (a) no hit in a `cmd` dir (e.g. only `bin\git.exe`), (b) probe exit 1, (c) probe → `<R>/usr/bin/sh.exe` with no `<R>\bin\bash.exe`, (d) probe → `/bin/sh`, (e) derived root's `cmd\git.exe` ≠ the probed hit, (f) hits `C:\Program Files\Git\bin\git.exe`, `C:\Program Files\Git\cmd\git.exe`, `C:\Program Files\Git\ucrt64\bin\git.exe`, probe → `C:/Program Files/Git/usr/bin/sh.exe`, all files present | locator call | (a)–(e) `fail` called once with a message naming the cause and the locator never returns a root (no skip path); (f) probe called with the `cmd\git.exe` hit only, returns `GitRoot` `C:\Program Files\Git\`, `fail` not called | `packages/electron/src/__tests__/assert-bundled-bash-resolvable.test.ts` |
| X4 | windows-git-bash-runtime: Active git/bash source (requirement-level: path-literal invariant holds) | EP | L1 | automated | the changed sources and tests | `no-hardcoded-bundled-git-paths.test.ts` | passes with an unchanged ALLOWLIST | `packages/shared/src/__tests__/no-hardcoded-bundled-git-paths.test.ts` |

---

## Coverage summary

- Requirements covered: 3/3 (windows-git-bash-runtime ×2, electron-build-pipeline ×1)
- Scenarios by class: edge 15 · perf 1 · frontend 0 · error 4
- Scenarios by level: L1 17 · electron 3
- Scenarios by disposition: automated 20 · manual-only 0

## New infra needed

- none (the gate gains exported pure helpers; CI step unchanged)
