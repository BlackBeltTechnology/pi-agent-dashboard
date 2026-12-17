# Design

## Context

- Split from a larger plan: this change is the tape replayer, guarded executor and `agent-desktop` backend. The Cua Driver backend (`add-cua-driver-backend`) and the Needle intent router (`add-desktop-intent-router`) are separate changes blocked by this one.
- `agent-desktop` 1.4.1 (installed, verified with `--help` and `agent-desktop skills get desktop`): one JSON envelope per command; headless by default; `focus-window` is `POLICY_DENIED` headless and window management is out of scope (user decision); `type <REF>` and `scroll <REF>` need a ref; `type --stdin` (10,000 bytes) and `clipboard-set --stdin`; `press --app` sends keys to the app's focused element without focusing it, `--window-id` selects the app instance not the window, and headless modifier shortcuts never run menu items; refs belong to a session only if every call passes `--session`/`AGENT_DESKTOP_SESSION`; `session gc` has no per-session scope; `AGENT_DESKTOP_HOME` relocates the whole state root (documented in `--help` ENVIRONMENT; `status` reports it as `state_root`); `launch` takes `--timeout` (default 30,000 ms) and `--no-attach` refuses an already-running app, `--activate` would focus it; `wait` defaults `--timeout` to 30,000 ms; action envelopes carry `data.disposition`/`data.effect`, failures carry `error.disposition`, read-only calls carry neither; `type --stdin` caps at 10,000 bytes; `press` accepts side modifiers (`lcmd`, `ropt` ...); snapshots of `AXTable`/`AXOutline` can be incomplete; `list-apps` lists only running GUI apps; snapshots can be incomplete or too large; the npm `bin` is a Node wrapper around a native binary.
- `packages/extension/.pi/skills/browser/references/desktop.md` covers install and macOS permissions only. macOS grants are charged to the launching process (`docs/faq.md`).
- Repo guards: subprocesses only via `packages/shared/src/platform/exec.ts` and termination via `packages/shared/src/platform/process.ts` (`packages/shared/src/__tests__/no-direct-child-process.test.ts`, `no-direct-process-kill.test.ts`); public packages listed in `.github/workflows/publish.yml` `PACKAGES` (`packages/shared/src/__tests__/publish-allowlist-complete.test.ts`), lockstep versions (`scripts/sync-versions.js`), plain semver specifiers; root `vitest.config.ts` `test.projects` and `knip.json`; vitest `globalSetup` home tripwire (`@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts`, as in `packages/shared/vitest.config.ts:17`). Model package: `packages/bus-client` (library: `maxWorkers: PARALLEL_MAX_WORKERS` in `vitest.config.ts`, `files` excluding `AGENTS.md`); per-worker test homes via `setupFiles: setup-home-perfile.ts` (`packages/shared/vitest.config.ts:20`); process start probing via `probeProcessStart`/`isProcessAlive` in `packages/shared/src/platform/process.ts`; first publish follows the seed procedure in `docs/publishing-plugins.md`.

## Goals / Non-Goals

**Goals:**
- A tape format and one guarded executor that every desktop action passes through.
- Deterministic, model-free, headless replay that stops with the step and cause.
- A backend protocol that a second backend can implement without changing tapes.
- Testable without a real desktop.

**Non-Goals:**
- Headed mode; window focus/minimize/maximize (user decision).
- Cua Driver backend and recording (`add-cua-driver-backend`).
- Natural-language routing (`add-desktop-intent-router`).
- Tape authoring GUI; dashboard wiring; Windows/Linux validation.

## Decisions

1. **Guarded executor between every caller and the backend (durable).** One executor owns preflight, allowlist, target pinning, implicit targets, audit, masking, capability checks and tool-state isolation; backends only translate. Alternative: guards inside the tape runner — rejected, later callers (the router change) would bypass them. Reversing it means re-auditing every call path.
2. **Headless only (durable).** No `--headed`; window-management steps do not exist; policy refusals fail the step. Alternative: tape opt-in headed mode — declined by the user. Adding headed later changes the security model.
3. **Single-app tapes, user-owned config, owned launches (durable).** One target app per tape; allowlist, permitted secret names, timeouts and directories come from one config file under the user's home that must be a non-symlink, user-owned, not group/world-writable (file and directory); tapes, call arguments and dedicated env vars cannot set any of it (a caller that controls `HOME` already controls the user's machine). Names are plain and case-insensitive; `launch --no-attach` so the run owns what it starts; `close_app` only after the run's own `launch`. No clipboard steps (pasting needs a modifier shortcut). Alternative: tape-declared allowlist and secrets — rejected, a model-authored tape could authorise apps or read any env var.
4. **Preflight order and per-app lock (durable).** Order: config → per-run audit log → static tape checks (allowlist, names, permitted secret names, capabilities; no env read, no backend call) → read permitted secrets into the masker, UTF-8 byte limits → lock → read-only calls (`status` with the per-run `AGENT_DESKTOP_HOME`, `list-apps`) → `session start --no-trace` → actions. Lock = a temp directory holding `owner.json` (pid, and the `probeProcessStart` value for that pid) renamed to `<stateDir>/locks/<sha256(lowercase app)>` (atomic; fails if present), so the lock never exists without its owner; released in a `finally` and on SIGINT/SIGTERM. No automatic takeover: a refused run reports the holder and `desktop-tape unlock <app>`; `unlock` removes a lock only when `signalZero` reports `esrch` or `probeProcessStart` returns a different non-null value (same probe, so formats match) for a positive-integer pid; anything else refuses. Per-run homes live in `<stateDir>/runs/`. Per-run homes (mode 0700) live inside `stateDir` (inside `HOME`, so tests stay isolated); only the run's own home is deleted. Alternatives: automatic stale takeover (rename + `O_EXCL`) — rejected, two takers can both win; crash sweep deleting recorded paths — rejected, a forged lock could delete arbitrary paths.
5. **Process control.** Spawn via `exec.ts` with `detached: true`, stop with `killProcessGroup`; `--timeout-ms` on `list-windows`/`list-apps`/`snapshot`/`click`/`type`/`scroll`, `--timeout` on `launch` and condition waits, none on duration waits (`wait <MS>` rejects `--app`/`--timeout`), configured default for the rest.
6. **Selectors, not refs.** Fresh snapshots per step at a configured `--max-depth`, normalised to `role`/`label`/`id`/`text`/`focused`/`enabled`; exact, case-sensitive matching. The exact window title is resolved to a window id via `list-windows` (exact compare); element actions use refs from that window's snapshot; `screenshot` and text waits take `--window-id`; `wait --window <title>` takes `--app` and is followed by an exact-title check; `press` requires the pinned window to be the app's focused window when the app has several (check-then-press race accepted, documented); `close-app` takes the owned instance's `--window-id`; any incomplete snapshot fails resolution.
7. **Verification on request.** `expect` polls fresh snapshots at configured interval/timeout; `press` accepts only CLI-documented keys and `[a-z0-9]`.
8. **Delivery must be reported.** Mutating calls (click, type, press, scroll, launch, close) pass only on an explicit delivered report; reads (incl. screenshot) are exempt; steps are verified only by `expect`.
9. **Secrets.** Config-permitted names, whole-text `secret: true` `type` only, ≥ 4 chars, masked raw and JSON-escaped, longest first; stdin; env limited to `PATH`, `HOME`, `TMPDIR`, `USER`, `LANG` plus tool settings.
10. **Config.** JSON at `~/.pi/desktop-tape/config.json` (user-owned, not a symlink, not group/world-writable); keys `allowlist`, `secrets`, `timeouts`, `maxDepth`, `auditDir`, `screenshotDir`, `stateDir` (absolute paths), defaulting under `~/.pi/desktop-tape/`; directories mode 0700, created so when missing (`agent-desktop` refuses a state root readable by others). Threat model: the config protects against tape content; a process with a shell as the same user is trusted.
11. **Screenshots as data.** `screenshot` without a path returns base64; the executor writes the file with mode `0600`.
12. **Executor-only surface.** Explicit `exports` (no wildcard): the executor, tape types and the runner; backends stay internal. The package builds with `tsc7.mjs` like `packages/bus-client`; `bin` `desktop-tape` points at the compiled runner in `dist`.
13. **Private until seeded.** `private: true` during implementation (no `publish.yml` entry); the follow-up flips it public, adds it to `PACKAGES`, and runs the seed procedure in `docs/publishing-plugins.md` — adding an unseeded public package would fail every release. Public in lockstep remains the user's decision.

## Seams under test

All seams are new because the package is new; no existing seam covers desktop control.

- Tape loader (new: `loadTape(yaml)`, the only entry for tape files) — catches schema and load-time rejection; misses runtime behaviour.
- Guarded executor over a fake backend (new: `executor.run(tape)` with fixture snapshots, the single path every action takes) — catches preflight, allowlist, lock, pinning, selectors, readiness, expect, masking, audit, state handling; misses real tool quirks.
- Runner (new: the command-line entry, the only user-facing surface) — catches exit codes and report output; misses executor internals.
- Package surface (new: the package `exports` map and module import graph, because the executor-only invariant is structural) — catches exported backends and spawning imports in executor modules; misses runtime behaviour.
- agent-desktop backend contract (new: recorded envelopes and a stub CLI, because the real tool needs OS permissions) — catches command mapping, session and home handling, stdin, timeouts, error handling; misses live UI.
- Manual smoke on a scratch app — catches real permissions and UI; not automated.

## Risks / Trade-offs

- Real input on the user's desktop → executor guards, scratch-app smoke only, no unattended runs.
- `AGENT_DESKTOP_HOME` behaviour could change between tool versions → preflight refuses to run unless `status` reports the per-run root.
- Executor process killed mid-run leaves a per-run home that may hold snapshot data → documented; the user can delete the state directory.
- `press` keys other than return/escape need a focused element in a background app → step fails, documented.
- Headless limits (no window management; some keys and clicks fail on background apps) → fail the step, documented.
- `launch` may bring the app to the front on macOS, and some apps open no window when launched in the background (unverified) → readiness timeout fails the step; observed in the smoke test.
- Screenshots and app content can show secrets on screen → screenshots stay in an owner-only directory; documented.
- Single-app tapes, no clipboard, no shortcuts or menu commands limit what tapes can do → accepted for safety; revisit with the pre-stability review.
- A graceful `close_app` with a save prompt returns `modal_pending` → the step fails; tapes handle dialogs with element steps first.
- Apps whose windows always report incomplete snapshots (long lists, outlines) cannot be targeted → out of scope; revisit with snapshot scoping.
- `press` focus check and the press are two calls → a focus change in between can misroute a key within the same app; documented.
- Locale: `launch` accepts localized names and `list-apps` may report a different one → allowlist entries must use the name `list-apps` reports; documented.
- A lock left by a killed executor blocks the app until the user runs `unlock` → reported with the holder and the command.
- A caller controlling `HOME` can point at another config → out of the threat model (that caller already controls the user's session).
- `nth` order is backend-specific → tapes with `nth` are not portable across backends.
- Masking is literal replacement → minimum length 4; transformed values can slip, documented.
- Tape format may change → `version` field; pre-stability review before publishing.

## Migration Plan

New package plus root registration (`vitest.config.ts`, `knip.json`); `publish.yml` only at the seed publish. Rollback removes the package and those entries.

## Open Questions

- Which scratch app for the smoke test (TextEdit or Calculator).
