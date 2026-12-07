## Why

pi 1.6.1 added a step to its Windows shell lookup (`dist/utils/shell.js` `findGitBashOfGitOnPath`, #12408). After the two `ProgramFiles` Git Bash paths, pi now runs the `git.exe` on PATH with `git var GIT_SHELL_PATH` (Git 2.47+, 5 s timeout). When that returns `<root>\usr\bin\sh.exe`, pi uses `<root>\bin\bash.exe` if it exists. Only after that does it try the first `bash.exe` on PATH.

The dashboard's replica `packages/shared/src/platform/resolve-pi-shell.ts` (`resolvePiShell`, documented as the pi 1.5.0 algorithm) lacks this step. So do the diagnostics built on it: `GET /api/health` `gitSource.shellPath`, the Settings "Currently active" readout and the Doctor "bash source" row. For a host Git installed outside Program Files (scoop, a custom drive), they name the first `bash.exe` on PATH, often the System32 WSL launcher, while pi runs that Git's Git Bash.

The main requirement `windows-git-bash-runtime` "Active git/bash source is observable via API and UI" fixes the old order. It has been stale for users on pi ≥ 1.6.1 since that release, and becomes stale for everyone when `update-pi-core-1-7-adopt-apis` raises the floor to 1.7.0.

The bundled dugite-native git ships no `bin\bash.exe`, so the new step is expected to return null for it, and `packages/electron/scripts/assert-bundled-bash-resolvable.mjs` (replica vs real pi on a Windows runner) should keep its expectations. What dugite-native's `git var GIT_SHELL_PATH` prints is not yet measured; a Windows spike confirms it before any code changes.

## What Changes

- `resolvePiShell` gains pi's step 3. It takes an injected `gitShellPath` probe (pure function, no spawn inside), and its JSDoc cites pi 1.7.0 `utils/shell.js`.
- The probe is a required option of `resolvePiShell`, so no caller can silently keep the old order.
- The Doctor's host-source WSL-launcher remedy names Git 2.47+ for a Git outside Program Files.
- The diagnostics readout (`getGitSourceReadout`, which feeds `/api/health`, Settings and Doctor) supplies the probe (`git var GIT_SHELL_PATH` with pi's timeout and `windowsHide`, run with the spawn env).
- The `windows-git-bash-runtime` delta updates the stated lookup order and adds scenarios: host Git outside Program Files, Git < 2.47 (probe fails, falls through), bundled git (no `bin\bash.exe`, falls through).
- The win32 build gate passes the same probe to the replica and gains a positive-path run: the runner's own Git for Windows reached only through `git.exe` on PATH (`ProgramFiles*` masked), where pi and the replica must both pick `<GitRoot>\bin\bash.exe`.
- A spike on a GitHub Actions `windows-latest` runner (`spike-windows-on-gh-actions` skill) confirms what dugite-native's `git var GIT_SHELL_PATH` prints, and that the build gate still agrees. Done 2026-12-02 (`spike-findings.md`): `cmd\git.exe` prints its own install's `usr\bin\sh.exe` regardless of other `sh.exe` on PATH; the plan was corrected to that.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `windows-git-bash-runtime`: the shell lookup order reported by the API and UI includes the `git.exe`-on-PATH step; the bundled bash is not bypassed by that step.
- `electron-build-pipeline`: the win32 bash gate also proves pi and the replica agree when the shell is found through the `git.exe`-on-PATH step.

## Impact

- **Code:** `packages/shared/src/platform/resolve-pi-shell.ts` and its tests; a new probe module `packages/shared/src/platform/git-shell-path-probe.ts`; the readout `packages/shared/src/platform/git-source.ts`; the gate `packages/electron/scripts/assert-bundled-bash-resolvable.mjs` and its test; `packages/shared/src/doctor-core.ts` only for the host-source WSL-launcher remedy string (`:1681`) and its test.
- **Depends on:** `update-pi-core-1-7-adopt-apis` (`dependencies.yaml`; landed 2026-12-01, lock now pins pi 1.7.0). The replica models pi ≥ 1.6.1; landing it while the lock pins pi 1.6.0 would make diagnostics name a shell the running pi does not use, and the gate could not compare the new step against a shipped pi.

## Discipline Skills

- `systematic-debugging`: replica-vs-runtime disagreement on Windows, verified on a real runner before the replica changes.
- `performance-optimization`: a second synchronous probe (≤ 5 s) on the cold `/api/health` readout path; bounded by pi's timeout and the readout cache.
- `observability-instrumentation`: new external call (`git var`); a timeout is logged, and the build gate's diagnostics print the probed `git.exe` and its output.
