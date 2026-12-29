# Add code shape guardrails

## Why

The dashboard's largest functions regrow after every split. In 180 days `server.ts` went from 1,742 to 6,226 lines
and `event-wiring.ts` from 1,366 to 3,158; `createServer` alone is 5,519 lines. The decomposition specs did not stop
this because nothing measures size: Biome's complexity rule is a warning, and it is suppressed in more than 130 places.

Two concrete costs show up in the code today:

- `event-wiring.ts` dispatches bridge messages through one 1,790-line function of about 55 `if (msg.type === …)`
  blocks. A new message type with no block compiles and is silently ignored. Three declared types already have no
  block, and nothing records whether that is intended.
- Ten functions named `isLoopbackHost` give different answers. Two of them accept `127.example.com` as loopback.

## What Changes

- **Function-size ratchet.** A deterministic check records a limit for every function above 2,500 syntax tokens, about
  300 code lines in this repository (about 115 functions today). It fails when one grows or a new one crosses the threshold.
  A recorded limit can never be raised, and a substantial reduction must be locked in.
- **Typed bridge message handlers.** `coreGatewayEventHandler` becomes a handler map with one entry per
  `ExtensionToServerMessage` type, split into modules by domain. A type without an entry fails type-checking.
  No wire or behaviour change.
- **One loopback classification.** `packages/shared/src/loopback-host.ts` becomes browser-safe and owns the rule. The
  copies in `server`, `shared`, `extension`, `client` and `electron` use it. Real differences get their own name.
  - `127.example.com` stops being classified as loopback in the TLS listener status and the listen-exposure scan.
  - `design.md` lists every other answer that changes. Existing trust decisions keep theirs.

The parts are built separately. The ratchet lands last, so it records the smaller `wireEvents`.

### Non-goals

- Splitting `createServer`, `App`, `SessionList` or `ChatView`, and moving client state into stores. Later changes.
- Handler maps for `browser-gateway.ts` and `useMessageHandler.ts`. Later changes, once this pattern has proven itself.
- Merging the route tier, MCP denylist and identity road tables.
- Consolidating `isWithin`, `withTimeout` or the atomic-write helpers.
- Correcting the bridge-side and client-side requirements in `interactive-ui-dialogs` that still describe the legacy
  dialog protocol, such as "Race pattern for TUI sessions". The client code for it still exists.
- Changing the loopback checks in `system-one` and `mockup-loop` (no dependency on `shared`) or `mcp-core`
  (part of its pi rules), or the checks with other names (`locality.ts`, `launcher-origin.ts`, `live-exposure.ts`,
  `host-admission.ts`, `ServerSelector.tsx`, `live-server.ts`, `localhost-guard.ts` and others), which decide other
  questions.
- Measuring JavaScript files, or TypeScript outside a package's `src`.

## Capabilities

### New Capabilities

- `loopback-host-classification`: which hosts the dashboard's components treat as this computer, consistently across them.

### Modified Capabilities

- `code-quality-loop`: adds the function-size ratchet and where it gates.
- `server-decomposition`: adds the requirement that every declared bridge message type is explicitly handled or ignored.
- `interactive-ui-dialogs`: drops the server's forwarding of the legacy `extension_ui_request` and `extension_ui_dismiss`,
  which it no longer does. Spec correction only.
- `model-selector`, `spawn-correlation`, `proposal-attachment`: no longer name `event-wiring.ts` as the file holding a message handler.

## Impact

- **Code:** new `scripts/function-size-ratchet.mjs` and `function-size-baseline.json`; new
  `packages/server/src/bridge-messages/`; `packages/server/src/event-wiring.ts`; `packages/shared/src/loopback-host.ts`
  and its six adopters.
- **Tests:** five server tests assert on the source text of `event-wiring.ts` and must follow the moved code.
  `golden-this-repo.test.ts` pins the enforcer list.
- **Gates:** `.pi/openspec-pipeline.json` enforcers and `.github/workflows/ci.yml` each gain the ratchet.
- **Compatibility:** no protocol, REST, config or stored-data change. Older bridges keep working. No migration.
- **Rollback:** nothing persists. Revert the ratchet before reverting the handlers, or the check fails on the restored
  `wireEvents`. The loopback part reverts on its own.
- **Workflow cost:** a PR that adds code to a recorded function must also extract some. Renaming one means splitting it.
- **Docs:** no end-user page changes (no user-visible feature). `docs/code-quality.md` documents the ratchet.

## Discipline Skills

- `security-hardening`: the loopback rule feeds trust decisions, and message types arrive from a socket.
- `stable-tests`: the ratchet tests use temporary files and git.
- `review-code`: non-trivial move of behaviour-critical code before commit.
