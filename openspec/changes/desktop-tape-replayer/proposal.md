# Proposal

## Why

Repeatable desktop-app workflows (apps with no API) currently need a model on every run. ITLine's `aiplus-desktape` shows the cheaper pattern: a model works out the steps once, saves them as a YAML tape, and replay costs zero model tokens. desktape is built on Cua Driver, not `agent-desktop` (the tool this repo already documents in `packages/extension/.pi/skills/browser/references/desktop.md`), and a full port is not wanted. This change builds the tape idea on `agent-desktop` with a guarded executor; a Cua Driver backend and a Needle-based intent router follow as separate changes.

## What Changes

- New package `packages/desktop-tape` holding a tape format, a guarded executor, a backend protocol, and an `agent-desktop` backend.
- Headless only: no headed mode, no window focus/minimize/maximize, no modifier shortcuts, menu commands or clipboard steps. One target app per tape.
- Tape steps resolve selectors (`label`, `role`, `id`, `text`, `nth`) against the live snapshot at replay time; no element refs are stored in a tape.
- A guarded executor that every desktop action passes through: run-level preflight, a per-user configuration (allowlist, permitted secrets, timeouts, directories) that tapes cannot override, target pinning, `launch` that never attaches to a running app, one run per app, JSONL audit log, secret masking, per-run private tool state. Ideas borrowed from desktape, no code copied.
- A command-line runner for one tape file, and an explicit `unlock` command.
- Tests run against a fake backend and a stub CLI; one manual smoke test on a scratch app.

## Capabilities

### New Capabilities

- `desktop-tape-replay`: tape YAML format, step semantics, selector resolution, `expect` verification, preflight, allowlist, audit log, secret masking and tool-state isolation.
- `desktop-control-backend`: the backend protocol and its `agent-desktop` implementation.

### Modified Capabilities

None.

## Impact

- New: `packages/desktop-tape/` (TypeScript), `@blackbelt-technology/pi-dashboard-desktop-tape`, versioned in lockstep; kept `private` until its first seed publish, then public (user decision).
- Root registration entries (`vitest.config.ts`, `knip.json`; `.github/workflows/publish.yml` only at the seed publish) and the `pnpm-lock.yaml` update. New docs page `docs/desktop-tape.md` with its `docs/AGENTS.md` row. No changes to the server, client, or extension.
- Runtime dependency on the machine (not bundled): `agent-desktop` CLI.
- macOS permissions: Accessibility (and Screen Recording for screenshots) for whichever process launches the backend. See `docs/faq.md` on `pi-dashboard.app` signing.

Docs: none - the docs-site page `packages/docs-site/src/content/docs/tools/desktop-tape.mdx` can only pass the docs registry (`packages/docs-site/src/__tests__/docs-registry.test.ts`, which reads `openspec/specs/`) after this change is archived; it is written in the Workflow follow-up of tasks.md.

## Non-Goals

- Not porting `desktape.py` wholesale (user decided against a full port).
- No headed (visible, real-input) mode; no window focus, minimize or maximize (user decision).
- Cua Driver backend and recording: change `add-cua-driver-backend`.
- Natural-language routing with Needle: change `add-desktop-intent-router`.
- Not wiring real input into this repo's server or client.

## Discipline Skills

- `security-hardening`: the executor clicks and types on a real desktop (allowlist, audit log, secret masking, env filtering, tool-state isolation).
- `scenario-design`: replay, selector-resolution and preflight scenarios.
- `doubt-driven-review`: the backend protocol and tape format become a public contract before they stand.
