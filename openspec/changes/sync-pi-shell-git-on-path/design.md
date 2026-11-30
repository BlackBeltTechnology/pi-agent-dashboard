# Design — sync-pi-shell-git-on-path

## Context

See proposal.md (Why). The facts the design depends on:

- **pi's algorithm (1.6.1 and 1.7.0 are identical)** — `dist/utils/shell.js`
  `getShellConfig()` on win32, with no `shellPath`:
  1. `%ProgramFiles%\Git\bin\bash.exe`, then `%ProgramFiles(x86)%\Git\bin\bash.exe`
     (first that passes `shellPathExists`, i.e. `accessSync(F_OK)`);
  2. `findGitBashOfGitOnPath()`: `git = findExecutableOnPath("git.exe")`
     (`where git.exe`, 5 s timeout, first line, must pass `shellPathExists`);
     `spawnSync(git, ["var", "GIT_SHELL_PATH"], { encoding: "utf-8", timeout: 5000,
     windowsHide: true })` — no `env` option, so pi's own `process.env`;
     status ≠ 0 → null; `gitShell = win32.normalize(stdout.trim())`; unless
     `gitShell.toLowerCase()` ends with `"\\" + win32.join("usr","bin","sh.exe")`
     (leading separator included) → null; else
     `win32.join(<gitShell minus that suffix>, "bin", "bash.exe")` if it passes
     `shellPathExists`, else null;
  3. first `where bash.exe` hit that exists;
  4. throw "No bash shell found".
  What git prints: on Windows (`GIT_WINDOWS_NATIVE`) Git ≥ 2.47's
  `git_shell_path()` is `locate_in_PATH("sh")` with slashes converted
  (git `run-command.c` v2.47.0) — the FIRST `sh.exe` on the PATH git sees,
  not a path derived from the git's own install. Whether Git for Windows'
  `cmd\git.exe` launcher prepends its own `usr\bin` before that lookup is
  unmeasured (spike D5).
  Verified by unpacking the 1.6.1 and 1.7.0 tarballs (`diff` of
  `dist/utils/shell.js` is empty). The locked pi is 1.6.0 (`pnpm-lock.yaml:11`),
  which lacks step 2; `update-pi-core-1-7-adopt-apis` moves the server
  dependency to `^1.7.0` (its tasks 2.1), so this change is `blocked_by` it
  (`dependencies.yaml`).
- **Replica** — `packages/shared/src/platform/resolve-pi-shell.ts`
  `resolvePiShell({ env, exists })` models steps 1 and 3 only (header JSDoc
  cites pi 1.5.0). It is pure: env + fs injected, no spawn.
- **Path-literal invariant** — `packages/shared/src/__tests__/no-hardcoded-bundled-git-paths.test.ts:22`
  flags `/usr[\\/]bin[\\/](sh|bash)\.exe/`, `/cmd[\\/]git\.exe/` and
  `/resources[\\/]git[\\/]/` in non-comment code under
  `packages/shared/src`, `server/src`, `client/src`, `electron/src` —
  including `__tests__` (so `packages/electron/src/__tests__/` too; the gate
  script under `packages/electron/scripts/` is not scanned). `resolve-pi-shell.ts`, its test and the readout test are
  not allowlisted (`git-source.ts` is).
- **Diagnostics caller** — `packages/shared/src/platform/git-source.ts:177`
  `getGitSourceReadout()` (win32 only, process-cached at `:157`, reset by
  `invalidateGitSourceCache()` on config write) calls
  `resolvePiShell({ env: spawnEnv, exists })` at `:195`; it already runs a
  synchronous `git --version` probe (`:159`, 5 s timeout). `/api/health`
  `gitSource`, Settings "Currently active" and the Doctor "bash source" row
  (`packages/shared/src/doctor-core.ts:1649` `bashSourceCheck`, fed at `:1613`)
  all read `readout.shellPath`. `doctor-core.ts` does not call `resolvePiShell`.
- **Build gate** — `packages/electron/scripts/assert-bundled-bash-resolvable.mjs`
  (CI: `.github/workflows/_electron-build.yml:443`) runs a child with
  `ProgramFiles*`/`ProgramW6432` pointed at an empty dir, a stub `bash.exe`
  dir prepended, then `ensureBundledGitOnPath`; child mode compares shipped
  pi `getShellConfig()` with `resolvePiShell({ env: process.env })` (`:130`).
  Helpers are jiti-loaded from the shipped shared source via
  `bundleLayout().helpers` (`:70-75`). `placeBundledDirs`
  (`packages/shared/src/platform/ensure-bundled-git.ts:136`) puts the
  bundle's `cmd` first in BOTH bash modes, so the first `git.exe` on that
  PATH is the bundled dugite-native git.

## Goals / Non-Goals

**Goals:**
- The replica reproduces pi ≥ 1.6.1's step order and the
  normalisation / suffix / existence rules of `findGitBashOfGitOnPath`.
- Diagnostics run the probe the way pi does (same git, same args, timeout,
  `windowsHide`), so `shellPath` names what pi will run.
- The build gate proves replica = pi on both outcomes of step 2: null (bundled
  git) and a hit (a host Git reached only through `git.exe` on PATH).

**Non-Goals:**
- Changing what pi resolves, or writing `shellPath` anywhere.
- A pi-version switch inside the replica. Sequencing after the 1.7.0 floor
  replaces it; a session on an older pi below the floor is already flagged by
  `update-pi-core-1-7-adopt-apis`.
- Re-probing when Git is installed/removed at runtime (existing readout-cache
  residual).
- Pre-existing `where` vs PATH-scan differences (cwd searched first, quoted
  entries containing `;`, no per-lookup timeout on a dead network PATH entry).
  They now also apply to the `git.exe` lookup. Likewise pi runs `where` and
  `git var` in the session cwd while the readout runs them in the server cwd,
  so a `git.exe` in a session cwd can differ; a rootless `GIT_SHELL_PATH`
  (`\usr\bin\sh.exe` → drive-rooted `\bin\bash.exe`) resolves against the
  current drive, which can differ too. A synchronous throw from launching git
  (pi propagates it, the replica falls through — D2) is the third. They stay
  documented residuals in the replica's JSDoc and are named in the spec text.

## Decisions

### D1 — Step 2 lives in the pure replica; the spawn is injected

`ResolvePiShellOpts` gains the required `gitShellPath: (gitExe: string) =>
string | null` — returns git's raw stdout on exit 0, else null. `resolvePiShell` does the rest:
locates `git.exe` as the first PATH directory holding it (same `where` model
already used for `bash.exe`, judged by `exists`), calls the probe, then applies
pi's `win32.normalize(trim)` → lowercase suffix test (the root keeps its
original case; pi slices `suffix.length` without the leading `\`, so the root
keeps a trailing `\`) → `win32.join(root, "bin", "bash.exe")` → `exists`.

The suffix is built exactly as pi builds it — `path.win32.join("usr", "bin",
"sh.exe")` with a leading `\` — never written as a literal. That matches pi
byte-for-byte and keeps the module clear of the path-literal invariant. Test
fixtures build their git shell paths the same way (or via a helper that joins
segments) so the test file stays clear too — the same applies to every
`cmd\git.exe`-shaped fixture path (the invariant flags those as well); no
allowlist entry is added.

*Why:* the module stays spawn-free and unit-testable with fakes, and the
pi-specific string logic sits next to the rest of the replica, where the next
pi bump re-checks it. *Alternatives:* (a) spawn inside `resolvePiShell` —
breaks purity and every existing test; (b) the probe returns the final bash
path — moves pi logic into each caller, so the gate and the readout could
drift apart; (c) allowlist the files in the invariant test — widens an
invariant for no gain when `join` reproduces pi exactly.

The probe is a **required** option: a caller cannot silently get the
pre-1.6.1 order. Existing direct `resolvePiShell` tests pass `() => null`
(probe fails → same results as today); the gate (untyped `.mjs`) passes the
real probe and its test asserts it does.

### D2 — One shared probe implementation

New `packages/shared/src/platform/git-shell-path-probe.ts`
`probeGitShellPath(gitExe, env, opts?: { onTimeout?: () => void })`:
`spawnSync(gitExe, ["var", "GIT_SHELL_PATH"], { encoding: "utf8", timeout: 5000,
windowsHide: true, env })` via the platform wrapper `./exec.js` (`spawnSync`,
`exec.ts:151`; command-executor single-source rule); returns stdout on status
0, null on non-zero, spawn error (ENOENT — pi also sees `status: null`),
timeout (calls `onTimeout`) or throw. A separate file so the gate can jiti-import it from the
shipped shared source through a new `bundleLayout().helpers` entry without
pulling `git-source.ts`'s import graph.

`env` = the spawn env the readout already builds: pi runs the probe with its
own `process.env`, which IS the env the dashboard spawned it with — so
probing with the spawn env is the faithful model, not a deviation. Because
git reports the first `sh` on its PATH, the result depends on PATH order
(bundled vs host bash placement), which the spawn env carries. That env carries the
bundled git vars (`ensure-bundled-git.ts:188`, `:197`), which may influence what
`git var` prints — the spike measures it. When the readout falls back to its
derived minimal env (`spawnEnv` omitted), the probe uses that same derived env:
the same approximation the existing PATH scan already makes.

pi does not catch a *throw* from `spawnSync` (only invalid arguments throw;
ENOENT/timeout return `error`/`status: null`). Mapping a throw to null means
the replica falls through where pi's `getShellConfig()` would propagate the
throw. Accepted as a documented divergence: diagnostics must not crash
`/api/health`, and the spec's fall-through wording covers only non-zero exit
and timeout.

Observability: on timeout (`onTimeout`) the readout logs one warning line
naming the `git.exe` probed and the 5 s budget, and does NOT cache that
readout — the next call re-probes, so a transient timeout cannot pin a
fall-through result until restart.

### D3 — Readout passes the probe bound to the spawn env

`getGitSourceReadout` calls `resolvePiShell({ env: spawnEnv, exists,
gitShellPath: (g) => probe(g, spawnEnv) })`. `GitSourceReadoutOpts` gains a
`gitShellPath` seam, default `probeGitShellPath`. The probe runs with no `cwd`
(server cwd) — see the cwd residual in Non-Goals. Existing win32 readout tests
put a fake `cmd\git.exe` in their `exists` set (`git-source-readout.test.ts:29`),
so they would now spawn a non-existent binary: they get a stub probe
(`() => null`) through the seam, preserving their expectations; new tests
cover the hit path.

### D4 — Build gate: replica models step 2; positive-path run added

1. `bundleLayout().helpers` gains `gitShellPathProbe`
   (`git-shell-path-probe.ts`); `loadShared` loads it (its only import is
   `./exec.js`, shipped in the same `src/platform` dir).
2. Child mode passes `gitShellPath: (g) => probeGitShellPath(g, process.env)`
   to the replica. `diag` gains the first `git.exe` hit and its raw
   `GIT_SHELL_PATH` output.
3. Existing runs keep their expectations ("bundled" → `usr\bin\bash.exe`,
   "host" → stub `bash.exe`). To make that deterministic now that git reports
   the first `sh` on PATH, both runs drop inherited PATH entries holding
   `git.exe`, `sh.exe` or `bash.exe` other than `<SystemRoot>\System32`
   (i.e. the runner's host Git) — the "no host Git" the requirement already
   states. Bundled run: the bundle's `usr\bin` is the first `sh` → root =
   bundle → no `bin\bash.exe` → null. Host run: the only `sh.exe` is the
   bundle's `usr\bin` (at the back) → null too.
4. New run "git-on-path": `ProgramFiles*`/`ProgramW6432` masked as today, NO
   `ensureBundledGitOnPath`; PATH = `<GitRoot>\cmd` ; stub dir (`bash.exe`
   only) ; inherited PATH minus host-Git/`sh`/`bash` dirs (System32 kept) ;
   `<GitRoot>\usr\bin`. `<GitRoot>` comes from `where git.exe` on the
   unmodified runner env (`<GitRoot>` = parent of its `cmd` dir). Step 3 alone
   would yield the stub, so only a working step 2 produces the expectation:
   pi resolves `<GitRoot>\bin\bash.exe` and the replica agrees.
   Cross-arch legs run this too: it uses the runner's x64 git, not the bundle. If the runner offers
   no usable host Git (no `git.exe`, probe non-zero, or no `<root>\bin\bash.exe`)
   the leg FAILS with a message naming the probe result — never a silent
   skip, so the hit path is always covered. `windows-latest` ships Git for
   Windows ≥ 2.47 under Program Files (spike D5 confirms the version).
5. On the win32-arm64 leg (x64 runner) the bundled arm64 `git.exe` cannot
   launch, so step 2 is null for pi and replica alike in runs 3 — same
   outcome, different cause; run 4 still proves the hit.
6. The gate keeps `node:child_process` (scripts are outside the
   command-executor scan); the replica's probe uses the shipped `exec.ts`.
7. The shipped pi is ≥ 1.7.0 once `update-pi-core-1-7-adopt-apis` landed
   (`blocked_by`), so pi itself has step 2 in every run.

### D5 — Spike before code (systematic-debugging)

A throwaway `windows-latest` branch run (skill `spike-windows-on-gh-actions`)
records, with pi 1.7.0 and the dugite-native git the electron build bundles:
1. bundled git `--version` and `git var GIT_SHELL_PATH` stdout/status in the
   D4.3 bundled and host envs; whether `<gitDir>\bin\bash.exe` exists;
2. pi 1.7.0 `getShellConfig()` in both D4.3 envs (expected unchanged);
3. the D4.4 env: pi resolves `<GitRoot>\bin\bash.exe`; runner Git version;
4. same without the stub: pi picks Git Bash, not `System32\bash.exe`;
5. host bash mode with a foreign `<X>\usr\bin\sh.exe` + `<X>\bin\bash.exe`
   earlier on PATH than the bundle's `usr\bin`: pi picks `<X>\bin\bash.exe`
   (git reports the first `sh`), and the replica agrees;
6. whether Git for Windows' `cmd\git.exe` reports its own `usr\bin\sh.exe`
   with no `usr\bin` on PATH (launcher prepends it or not).

Findings go to `spike-findings.md` in this change. If (1) shows step 2 is
non-null in the bundled env, or (5) differs from pi's documented order, the
spec claims are wrong: STOP, write `SHIP_IT_BLOCKED.md`, return to planning.
If (6) shows the launcher does not prepend `usr\bin`, D4.4 still holds
(`<GitRoot>\usr\bin` is on its PATH); record it.

## Risks / Trade-offs

- [Cold win32 readout now runs up to two sync probes (`git --version` +
  `git var`), worst case ~10 s blocking] → only on a readout-cache miss (first
  `/api/health` after start or a config write); healthy git answers in ms; same
  5 s budget pi spends. Not made async here — the existing `git --version`
  probe already is sync and moving both is a separate change.
- [dugite-native git reports a shell whose root has `bin\bash.exe`, or a
  compiled-in host root] → spike D5 before code; gate D4.3 fails red if it
  ever happens.
- [Probe env differs from the env a real session sees] → probe uses the same
  spawn env the readout already uses for PATH; further difference is the
  existing "spawned now" approximation.
- [Runner image drops Git for Windows or ships Git < 2.47] → D4.4 fails the
  leg loudly; fix = pin/install Git on the runner, not weaken the gate.
- [A transient probe timeout] → warning log and the readout is not cached
  (D2); the next `/api/health` re-probes.
- [Host bash mode now follows the first `sh.exe` on PATH] → a host
  MSYS2/Git `usr\bin` ahead of the bundle's makes pi pick that install's
  `bin\bash.exe` instead of the first `bash.exe`; that is pi's behaviour,
  the replica mirrors it and the spec states it rather than promising the
  old order.
- [Doctor remedy for a host Git < 2.47 outside Program Files] → the host-source
  WSL-launcher suggestion (`doctor-core.ts:1681`, English-only, no i18n key)
  now names Git 2.47+ explicitly.

## Migration Plan

Code-only, no persisted state, no API shape change (`gitSource` fields
unchanged; only `shellPath`'s value can differ). Lands after
`update-pi-core-1-7-adopt-apis`. Rollback = revert the commit.

## Open Questions

None that change specs or tasks; the spike's measured values are recorded,
not decided.
