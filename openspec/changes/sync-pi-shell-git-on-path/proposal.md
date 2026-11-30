## Why

pi 1.6.1 added a step to its Windows shell lookup (`dist/utils/shell.js` `findGitBashOfGitOnPath`, #12408). After the two `ProgramFiles` Git Bash paths, pi now runs the `git.exe` on PATH with `git var GIT_SHELL_PATH` (Git 2.47+, 5 s timeout). When that returns `<root>\usr\bin\sh.exe`, pi uses `<root>\bin\bash.exe` if it exists. Only after that does it try the first `bash.exe` on PATH.

The dashboard's replica `packages/shared/src/platform/resolve-pi-shell.ts` (`resolvePiShell`, documented as the pi 1.5.0 algorithm) lacks this step. So do the diagnostics built on it: the doctor "bash source" row and `GET` git/bash source. For a host Git installed outside Program Files (scoop, a custom drive), they name the first `bash.exe` on PATH, often the System32 WSL launcher, while pi runs that Git's Git Bash.

The main requirement `windows-git-bash-runtime` "Active git/bash source is observable via API and UI" fixes the old order. It has been stale for users on pi ≥ 1.6.1 since that release, and becomes stale for everyone when `update-pi-core-1-7-adopt-apis` raises the floor to 1.7.0.

The bundled dugite-native git ships no `bin\bash.exe`, so the new step returns null for it. `packages/electron/scripts/assert-bundled-bash-resolvable.mjs` (replica vs real pi on a Windows runner) stays green either way. This needs confirming on a real Windows runner.

## What Changes

- `resolvePiShell` gains pi's step 3. It takes an injected `gitShellPath` probe (pure function, no spawn inside), and its JSDoc cites pi 1.7.0 `utils/shell.js`.
- The callers that build diagnostics supply the probe (`git var GIT_SHELL_PATH` with pi's timeout and `windowsHide`).
- The `windows-git-bash-runtime` delta updates the stated lookup order and adds scenarios: host Git outside Program Files, Git < 2.47 (probe fails, falls through), bundled git (no `bin\bash.exe`, falls through).
- A spike on a GitHub Actions `windows-latest` runner (`spike-windows-on-gh-actions` skill) confirms what dugite-native's `git var GIT_SHELL_PATH` prints, and that the build gate still agrees.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `windows-git-bash-runtime`: the shell lookup order reported by the API and UI includes the `git.exe`-on-PATH step.

## Impact

- **Code:** `packages/shared/src/platform/resolve-pi-shell.ts` and its tests; the diagnostics callers (`git-source.ts`, `doctor-core.ts`); possibly `assert-bundled-bash-resolvable.mjs`.
- **Depends on:** nothing. It can land before or after `update-pi-core-1-7-adopt-apis`, which records the stale requirement as a residual risk until this lands.

## Discipline Skills

- `systematic-debugging`: replica-vs-runtime disagreement on Windows, verified on a real runner before the replica changes.
- No other discipline skill applies.
