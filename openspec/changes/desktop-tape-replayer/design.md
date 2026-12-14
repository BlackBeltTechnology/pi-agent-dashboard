# Design

## Context

- `agent-desktop` (CLI, JSON envelope per call, 61 commands) is already documented for this repo in `packages/extension/.pi/skills/browser/references/desktop.md`. Refs are `@<snapshotId>:eN` and expire with the snapshot. It has no recording; `key-down`/`key-up`/`mouse-down`/`mouse-up` fail closed.
- Cua Driver speaks MCP over stdio; element tokens are scoped to (pid, window) and go stale after a new snapshot. It supports recording.
- ITLine `aiplus-desktape` (MIT, ~11.8k-line Python file) is built on Cua Driver. Its driver surface is small (about 15 tools) but is entangled with five `call()` implementations and per-OS handling, so porting it is a rewrite.
- Measured router behaviour (local eval, 82 items, 14 `agent-desktop`-shaped tools, Needle 3, dry-run): 60/82 untreated, 67/82 with anchored triggers, 75/82 with triggers plus a clause splitter and executor fixes; median 29 ms; precision 1.00 at confidence >= 0.7 acting on about a third of calls. The eval set was tuned on and is optimistic.
- macOS grants are charged to the launching process; unsigned `pi-dashboard.app` is always denied (see `docs/faq.md`).

## Goals / Non-Goals

**Goals:**
- One tape format that replays unchanged on either backend where capabilities allow.
- Replay is deterministic and model-free; a failure stops the run with a clear step and cause.
- Backends and router are testable without a real desktop.

**Non-Goals:**
- Reproducing desktape's captioned video mode on `agent-desktop`.
- A GUI for authoring tapes.
- Windows or Linux validation (the design does not prevent it; only macOS is exercised).

## Decisions

1. **New package `packages/desktop-tape`, TypeScript.** Matches repo conventions (`packages/*` with `src/`, vitest). Alternative: a Python module next to desktape; rejected, the repo is TypeScript and the CLI/MCP backends need no Python.
2. **Backend protocol, two implementations.** Interface of about ten methods plus a capability set. `agent-desktop` backend shells out and parses the envelope; Cua backend uses an MCP stdio client. Alternative: only `agent-desktop`; rejected, Cua is the only option with recording and is what desktape users already run.
3. **Selectors, not refs, in tapes.** The replayer snapshots, finds by `label`/`role`/`id`/`field`/`nth`, acts, then re-snapshots to verify. Cost: more backend calls per step; benefit: tapes survive app restarts.
4. **Verification by polling `expect`.** Uses the backend's read/wait primitives with a per-step timeout; first failure stops the run. Alternative: trust the action result; rejected, `agent-desktop` states success does not prove the UI changed.
5. **Guards in the replayer, not in backends.** Allowlist, audit log and masking apply to both backends the same way.
6. **Router as a Python sidecar.** Needle's engine ships as a Python package (`cactus-compute`), so the router runs as a small process with JSON in and out, called from TypeScript. Triggers are anchored (`^`) single-intent regexes only; compound requests are split before routing. Alternative: no triggers; rejected, measured 60/82 vs 75/82.
7. **Gate and escalate.** Defaults 0.7 act / 0.5 confirm. Alternative: act on any non-empty call; rejected, wrong calls averaged about 0.4 confidence.
8. **Cua install is manual and reviewed.** The installer is a two-script remote chain that also connects other agents by default; installation uses `--no-connect --no-modify-path`, with `--require-signature` where `cosign` is available.

## Risks / Trade-offs

- Real input on the user's desktop → allowlist, audit log, scratch-app-only smoke tests, no unattended runs in this change.
- Tape format may need to change after real use → version field in the tape, `doubt-driven-review` before the format is declared stable.
- Router tool confusion on same-signature tools (type vs clipboard vs wait) → anchored triggers plus the gate; ambiguous input escalates.
- Eval optimism (tuned and tested on the same items) → add a held-out set as an early task before trusting the numbers.
- Third-party tools are early and change → pin versions and run backend contract tests against each.
- macOS permissions → preflight with a clear error; document the launching-process rule.

## Migration Plan

New package with no changes to existing packages; nothing to migrate. Rollback is removing `packages/desktop-tape` and its workspace entry.

## Open Questions

- Which scratch app to use for smoke tests (TextEdit vs Calculator); either works and does not change the specs.
- Whether to fine-tune a small Needle sub-network on the final tool set after the held-out eval.
