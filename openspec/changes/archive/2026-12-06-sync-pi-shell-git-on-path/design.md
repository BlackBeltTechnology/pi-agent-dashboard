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
  What git prints (measured, spike D5 — `spike-findings.md`): Git for
  Windows 2.56.1's and dugite-native 2.53.0's `cmd\git.exe` print their
  OWN install's `usr/bin/sh.exe` (forward slashes, trailing `\n`) with no
  `usr\bin` on PATH at all (both measured), and dugite-native also when
  another install's `usr\bin\sh.exe` comes first on PATH (measured for
  dugite-native only; Git for Windows with a foreign `sh.exe` first is
  unmeasured). Git's source (`run-command.c` v2.47.0,
  `locate_in_PATH("sh")`) suggests a PATH lookup, but the launcher
  prepends its own `usr\bin` first, so in practice the probe answers
  "this git's own root". The replica does not model this: it consumes the
  real probe's output (D1/D2), so it stays faithful whatever a given git
  prints (including an unmeasured `mingw64\bin\git.exe` first on PATH).
  Verified by unpacking the 1.6.1 and 1.7.0 tarballs (`diff` of
  `dist/utils/shell.js` is empty; re-checked 2026-12-02 with `npm pack`;
  1.6.0 has no `findGitBashOfGitOnPath`). The `blocked_by` dependency
  `update-pi-core-1-7-adopt-apis` (`dependencies.yaml`) has landed
  (archived 2026-12-01): the lock pins pi 1.7.0 (`pnpm-lock.yaml:11`) and
  the server depends on `^1.7.0` (`packages/server/package.json:82`).
- **Replica** — `packages/shared/src/platform/resolve-pi-shell.ts`
  `resolvePiShell({ env, exists })` models steps 1 and 3 only (header JSDoc
  cites pi 1.5.0). It is pure: env + fs injected, no spawn.
- **Path-literal invariant** — `packages/shared/src/__tests__/no-hardcoded-bundled-git-paths.test.ts:20-22`
  flags `/usr[\\/]bin[\\/](sh|bash)\.exe/`, `/cmd[\\/]git\.exe/` and
  `/resources[\\/]git[\\/]/` in non-comment code under
  `packages/shared/src`, `server/src`, `client/src`, `electron/src` —
  including `__tests__` (so `packages/electron/src/__tests__/` too; the gate
  script under `packages/electron/scripts/` is not scanned). `resolve-pi-shell.ts`, its test and the readout test are
  not allowlisted (`git-source.ts` is).
- **Diagnostics caller** — `packages/shared/src/platform/git-source.ts:178`
  `getGitSourceReadout()` (win32 only, process-cached in `readoutCache`
  `:158`, reset by `invalidateGitSourceCache()` on config write) calls
  `resolvePiShell({ env: spawnEnv, exists })` at `:195`; it already runs a
  synchronous `git --version` probe (`probeVersion` `:160`, 5 s timeout). `/api/health`
  `gitSource`, Settings "Currently active" and the Doctor "bash source" row
  (`packages/shared/src/doctor-core.ts:1649` `bashSourceCheck`, fed at `:1634`)
  all read `readout.shellPath`. `doctor-core.ts` does not call `resolvePiShell`.
- **Build gate** — `packages/electron/scripts/assert-bundled-bash-resolvable.mjs`
  (CI: `.github/workflows/_electron-build.yml:443`) runs a child with
  `ProgramFiles*`/`ProgramW6432` pointed at an empty dir, a stub `bash.exe`
  dir prepended, then `ensureBundledGitOnPath`; child mode compares shipped
  pi `getShellConfig()` with `resolvePiShell({ env: process.env })` (`:130`).
  Helpers are jiti-loaded from the shipped shared source via
  `bundleLayout().helpers` (`:70-75`). `placeBundledDirs`
  (`packages/shared/src/platform/ensure-bundled-git.ts:127`) puts the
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
  documented residuals in the replica's JSDoc; the spec text names the
  session-cwd and synchronous-throw residuals. A user `shellPath` in pi
  settings (pi checks it before any lookup, `shell.js` `getShellConfig`)
  is not modelled either — pre-existing, the readout has no settings
  input; the spec scopes the guarantee to "no user `shellPath`".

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
(probe fails → same results as today). Direct callers migrated with the
signature change (task 2.6): `resolve-pi-shell.test.ts`,
`git-source-readout.test.ts:118`, `assert-bundled-bash-resolvable.test.ts:42`
(`() => null`), and `git-source.ts:195` (wired for real in D3). The gate
(untyped `.mjs`) passes the real probe; CI runs E14–E16 prove it.

### D2 — One shared probe implementation

New `packages/shared/src/platform/git-shell-path-probe.ts`
`probeGitShellPath(gitExe, env, opts?: { onTimeout?: () => void })`:
`spawnSync(gitExe, ["var", "GIT_SHELL_PATH"], { encoding: "utf-8", timeout: 5000,
windowsHide: true, env })` via the platform wrapper `./exec.js` (`spawnSync`,
`exec.ts:151`; command-executor single-source rule — the relative
specifier resolves to the same module and is what `git-source.ts:25`
already uses inside `shared`; the import-ban test checks only
`node:child_process`; the in-package relative import satisfies the
command-executor requirement's intent — its package-specifier wording
targets cross-package callers); returns stdout on status
0, null on non-zero, spawn error (ENOENT — pi also sees `status: null`),
timeout (calls `onTimeout`) or throw. A separate file so the gate can jiti-import it from the
shipped shared source through a new `bundleLayout().helpers` entry without
pulling `git-source.ts`'s import graph.

`env` = the spawn env the readout already builds: pi runs the probe with its
own `process.env`, which IS the env the dashboard spawned it with — so
probing with the spawn env is the faithful model, not a deviation. The
spawn env decides WHICH `git.exe` is probed (PATH order); what that git
prints did not depend on PATH order in the spike. That env carries the
bundled git vars (`ensure-bundled-git.ts:189`, `:198`); the spike measured
the same output with and without them. When the readout falls back to its
derived minimal env (`spawnEnv` omitted), the probe uses that same derived env:
the same approximation the existing PATH scan already makes.

pi does not catch a *throw* from `spawnSync` (only invalid arguments throw;
ENOENT/timeout return `error`/`status: null`). Mapping a throw to null means
the replica falls through where pi's `getShellConfig()` would propagate the
throw. Accepted as a documented divergence: diagnostics must not crash
`/api/health`, and the spec's fall-through wording covers only non-zero exit
and timeout.

Observability: on timeout (`onTimeout`) the readout logs one warning line
naming the `git.exe` probed and the 5 s budget, and caches that readout
for at most 60 s (`now` seam, default `Date.now`) instead of until the
next config write — a persistently hanging git costs at most one blocking
re-probe (≤ ~10 s with `git --version`) and one warning per minute, not
one per `/api/health` call, and a transient timeout cannot pin a
fall-through result until restart.

### D3 — Readout passes the probe bound to the spawn env

`getGitSourceReadout` calls `resolvePiShell({ env: spawnEnv, exists,
gitShellPath: (g) => probe(g, spawnEnv, { onTimeout }) })`, where
`onTimeout` logs the D2 warning and marks the readout for the 60 s expiry.
`GitSourceReadoutOpts` gains a `gitShellPath` seam with the probe's own
signature `(gitExe, env, { onTimeout }) => string | null`, default
`probeGitShellPath`, and a `now` seam (default `Date.now`). The probe runs with no `cwd`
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
   `GIT_SHELL_PATH` output (or the launch failure), and the parent prints
   one `[<label>] git.exe=… GIT_SHELL_PATH=…` line per run on success too
   (today diag is printed only on failure). On the arm64 cross leg the
   bundled arm64 git cannot launch, so that line shows a launch failure.
3. Existing runs keep their env and expectations ("bundled" →
   `usr\bin\bash.exe`, "host" → stub `bash.exe`); no PATH filter is added.
   `placeBundledDirs` puts the bundle's `cmd` first in both modes, so the
   probed git is always the bundled one, which prints the bundle's own
   `usr/bin/sh.exe` (spike, host run: also with the runner's Git `usr\bin` earlier
   on PATH) → root = bundle → no `bin\bash.exe` → null. Expected to keep
   passing unchanged against the shipped pi 1.7.0 (the spike measured
   these outcomes with a filtered PATH; E14/E15 verify the unfiltered gate
   on CI). *Alternative rejected:* dropping the runner's host-Git PATH
   entries (the pre-spike D4.3) — it guarded against a PATH-derived
   `GIT_SHELL_PATH` the spike showed does not occur. Keeping them makes the
   HOST run the guard: there the runner's `C:\Program Files\Git\usr\bin`
   precedes the bundle's `usr\bin` (appended last), so a PATH-derived
   output would name a root WITH `bin\bash.exe`, pi would leave the stub
   and E15 would fail red. (The bundled run would not catch it: the
   bundle's `usr\bin` comes first there.)
4. New run "git-on-path": `ProgramFiles*`/`ProgramW6432` masked as today, NO
   `ensureBundledGitOnPath`; PATH = `<GitRoot>\cmd` ; stub dir (`bash.exe`
   only) ; inherited PATH minus host-Git/`sh`/`bash` dirs (System32 kept) ;
   `<GitRoot>\usr\bin`. `<GitRoot>` comes from the runner's own Git: the
   first `where git.exe` hit on the unmodified runner env whose directory
   is named `cmd` (on `windows-latest` the list is `bin\git.exe`,
   `cmd\git.exe`, `ucrt64\bin\git.exe`; only the `cmd` launcher's output
   was measured) is probed with `git var GIT_SHELL_PATH`; `<GitRoot>` =
   the normalized output minus `usr\bin\sh.exe` (same rule as the replica
   and pi, trailing `\` kept, e.g. `C:\Program Files\Git\`), and
   `<GitRoot>cmd\git.exe` must be that hit. Step 3 alone
   would yield the stub, so only a working step 2 produces the expectation:
   pi resolves `<GitRoot>\bin\bash.exe` and the replica agrees.
   Cross-arch legs run this too: it uses the runner's x64 git, not the bundle. If the runner offers
   no usable host Git (no `cmd\git.exe` hit, probe non-zero, output not
   ending in `\usr\bin\sh.exe`, root not matching the hit, or no
   `<root>bin\bash.exe`) the locator calls the gate's `fail()` itself
   (injected; exits non-zero) with a message naming the cause — it never
   returns on that path, so there is no silent
   skip, so the hit path is always covered. `windows-latest` ships Git for
   Windows ≥ 2.47 under Program Files (spike D5 confirms the version).
5. On the win32-arm64 leg (x64 runner) the bundled arm64 `git.exe` cannot
   launch, so step 2 is null for pi and replica alike in the bundled and host runs (item 3) — same
   outcome, different cause; run 4 still proves the hit.
6. The gate keeps `node:child_process` (scripts are outside the
   command-executor scan); the replica's probe uses the shipped `exec.ts`.
7. The shipped pi is ≥ 1.7.0 once `update-pi-core-1-7-adopt-apis` landed
   (`blocked_by`), so pi itself has step 2 in every run.

### D5 — Spike before code (systematic-debugging) — DONE

Ran 2026-12-02 (run 46842477180, `spike-findings.md`). Items 1–4 and 6
matched; item 5 did not: with a foreign `<X>\usr\bin\sh.exe` earlier on
PATH in host mode, the bundled git still printed its own `usr/bin/sh.exe`
and pi picked the stub `bash.exe`. Item 6: `cmd\git.exe` reports its own
`usr\bin\sh.exe` with no `usr\bin` on PATH. The spec scenario, D2/D4.3
rationale and risk list were corrected to the measured behaviour (re-plan).

Original plan, kept for the record — a throwaway `windows-latest` branch run (skill `spike-windows-on-gh-actions`)
records, with pi 1.7.0 and the dugite-native git the electron build bundles:
1. bundled git `--version` and `git var GIT_SHELL_PATH` stdout/status in the
   D4.3 bundled and host envs; whether `<gitDir>\bin\bash.exe` exists;
2. pi 1.7.0 `getShellConfig()` in both D4.3 envs (expected unchanged);
3. the D4.4 env: pi resolves `<GitRoot>\bin\bash.exe`; runner Git version;
4. same without the stub: pi picks Git Bash, not `System32\bash.exe`;
5. host bash mode with a foreign `<X>\usr\bin\sh.exe` + `<X>\bin\bash.exe`
   earlier on PATH than the bundle's `usr\bin`: what pi picks (measured:
   the stub, not `<X>\bin\bash.exe`);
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
  `/api/health` after start or a config write, or once per 60 s while the
  probe keeps timing out — D2); healthy git answers in ms; same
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
- [A transient probe timeout] → warning log and the readout is cached for
  at most 60 s (D2); the first `/api/health` after that re-probes.
- [A future git prints a PATH-derived `GIT_SHELL_PATH`] → the replica
  uses the real probe output, so it still mirrors pi; the spec scenario
  "Foreign sh.exe earlier on PATH does not redirect host bash mode" and its
  L1 test (fake probe) document today's measured behaviour; the gate's
  host run (E15) fails red if the bundled git ever prints the runner
  Git's earlier `usr\bin\sh.exe` (D4.3).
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
