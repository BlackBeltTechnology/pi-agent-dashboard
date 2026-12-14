# Proposal

## Why

Repeatable desktop-app workflows (apps with no API) currently need a model on every run. ITLine's `aiplus-desktape` shows the cheaper pattern: a model works out the steps once, saves them as a YAML tape, and replay costs zero model tokens. desktape is built on Cua Driver, not `agent-desktop` (the tool this repo already documents in `packages/extension/.pi/skills/browser/references/desktop.md`), and a full port is not wanted. We want the tape idea on top of the tools we use, plus a fast local router (Cactus Needle) in front for simple verbs.

## What Changes

- New package `packages/desktop-tape` holding a tape format, a replayer, and a backend protocol.
- Two backends behind one protocol: `agent-desktop` (CLI, JSON envelope) and Cua Driver (MCP over stdio).
- Tape steps resolve selectors (`label`, `role`, `id`) against the live snapshot at replay time; no element refs are stored in a tape.
- Replay guards: app allowlist, JSONL audit log, secret masking. Ideas borrowed from desktape, no code copied.
- A thin intent router that maps a plain-language request to a named tape or a single step, using Needle 3 with trigger regexes, a clause splitter, and a confidence gate. Low confidence escalates to a larger model.
- Tests run against a fake backend with fixture snapshots; real-app smoke tests use a scratch app only.

## Capabilities

### New Capabilities

- `desktop-tape-replay`: tape YAML format, step semantics, selector resolution, `expect` verification, guards and audit log.
- `desktop-control-backend`: the backend protocol and its `agent-desktop` and Cua Driver implementations.
- `desktop-intent-router`: request-to-tape/step routing with a confidence gate and escalation.

### Modified Capabilities

None.

## Impact

- New: `packages/desktop-tape/` (TypeScript).
- Runtime dependencies on the machine (not bundled): `agent-desktop` CLI, Cua Driver, optionally the Needle Python package for the router.
- macOS permissions: Accessibility (and Screen Recording for screenshots/recording) for whichever process launches the backend. See `docs/faq.md` on `pi-dashboard.app` signing.
- No changes to the server, client, or extension in this change.

## Non-Goals

- Not porting `desktape.py` wholesale (user decided against a full port).
- Not wiring real input into this repo's server or client in this change.

## Discipline Skills

- `security-hardening`: the replayer clicks and types on a real desktop (allowlist, audit log, secret masking).
- `scenario-design`: replay, selector-resolution and router-gating scenarios derived from the eval findings.
- `doubt-driven-review`: the backend protocol and tape format become a public contract before they stand.
