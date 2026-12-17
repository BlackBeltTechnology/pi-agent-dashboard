# Proposal

## Why

`desktop-tape-replayer` ships the tape format, guarded executor and an `agent-desktop` backend. Cua Driver is the only candidate backend with screen recording, and it is what ITLine `aiplus-desktape` users already run. Adding it as a second implementation of the same protocol lets tapes run unchanged on either tool and unlocks recorded runs.

## What Changes

- A Cua Driver backend in `packages/desktop-tape` implementing the backend protocol over MCP on stdio.
- Capabilities read from the driver's live tool list; find and property read implemented over snapshot data where the driver lacks them.
- Optional screen recording capability and a tape-level `record` flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `desktop-control-backend`: adds the Cua Driver implementation and recording (capability introduced by `desktop-tape-replayer`).

## Impact

- `packages/desktop-tape` gains a Cua backend and a dependency on `@modelcontextprotocol/sdk`.
- Runtime dependency on the machine: Cua Driver, installed by hand after reviewing its installer.

Docs: none - library package change with no dashboard UI; recorded in `docs/desktop-tape.md` by the base change.

## Non-Goals

- Headed mode (user decision in the base change).
- Captioned video rendering.

## Discipline Skills

- `security-hardening`: a second process that clicks and types, plus a remote installer to review.
- `doubt-driven-review`: Cua behaviour is unverified until the driver is installed.
