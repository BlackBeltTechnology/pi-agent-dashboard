# Proposal

## Why

`desktop-tape-replayer` replays tapes without a model. Plain-language requests ("open Notes and type buy milk", "run the invoice tape") still need a model per request. A small local model, Cactus Needle 3, routed simple verbs in about 29 ms in a local evaluation (`docs/research/needle-desktop-control.md`), so a fast router can handle the easy cases and hand anything uncertain to a larger model.

## What Changes

- An intent router that maps a request to a named tape or to single protocol steps, through the guarded executor.
- A Python sidecar running Needle, a verb-aware clause splitter, a confidence gate with host confirm and fallback callbacks, and call normalisation.
- A reproducible evaluation with a held-out set and a calibration check.

## Capabilities

### New Capabilities

- `desktop-intent-router`: request-to-tape/step routing, gating, escalation and sidecar failure handling.

### Modified Capabilities

None.

## Impact

- `packages/desktop-tape` gains the router and a Python sidecar script.
- Runtime dependency on the machine: Python with `cactus-compute`.

Docs: none - library package change with no dashboard UI.

## Non-Goals

- Choosing the fallback model or a confirm UI (callbacks only).
- Element selection by the router.

## Discipline Skills

- `security-hardening`: untrusted request text drives desktop actions.
- `scenario-design`: routing and gating scenarios from the evaluation.
- `doubt-driven-review`: the gate thresholds and splitter rules.
