# Tasks

## 1. Package scaffold
- [ ] 1.1 Create `packages/desktop-tape` (package.json, tsconfig, vitest config, AGENTS.md row) following `packages/apple-tools`. Verify: `npm test -w` for the package runs and passes with one placeholder test.
- [ ] 1.2 Add the package to the workspace and docs tree rows. Verify: `pnpm install` resolves; `scripts/check-conventions.mjs` passes.

## 2. Tape format and replayer (fake backend first)
- [ ] 2.1 Write failing tests for tape parsing and up-front rejection of unknown or malformed steps. Verify: tests fail, then pass after 2.2.
- [ ] 2.2 Implement the tape schema, loader and validator. Verify: scenarios in `desktop-tape-replay` "Tape structure" pass.
- [ ] 2.3 Build a fake backend driven by fixture snapshots. Verify: unit tests can script windows, snapshots, and action results.
- [ ] 2.4 Implement selector resolution (label, role, id, field, nth) against fresh snapshots, including ambiguity errors. Verify: "Selectors resolve at replay time" scenarios pass on the fake backend.
- [ ] 2.5 Implement the step runner with `expect` polling and stop-on-first-failure. Verify: "Step verification" scenario passes.
- [ ] 2.6 Implement the app allowlist, JSONL audit log and secret masking. Verify: allowlist and masking scenarios pass; a log line never contains a masked value.
- [ ] 2.7 Assert zero model calls during replay and deterministic command order. Verify: a replay-twice test compares command sequences.

## 3. Backends
- [ ] 3.1 Define the backend protocol and capability set. Verify: both backends and the fake type-check against it.
- [ ] 3.2 Implement the `agent-desktop` backend (JSON envelope parsing, `ok: false` errors, unsupported reserved commands). Verify: contract tests against recorded CLI envelopes pass.
- [ ] 3.3 Permission preflight using `agent-desktop status`. Verify: with Accessibility denied, replay stops before any step with the process named.
- [ ] 3.4 Smoke test the `agent-desktop` backend against a scratch app on macOS (launch, type, press, expect, close). Verify: run passes and the audit log lists every call.
- [ ] 3.5 Implement the Cua Driver backend over MCP stdio, treating tokens as expiring after a new snapshot. Verify: contract tests with a mock MCP server pass.
- [ ] 3.6 Install Cua Driver by hand after reviewing `install.sh` and `_install-rust.sh` (flags `--no-connect --no-modify-path`, `--require-signature` if `cosign` exists) and smoke test the backend on the same scratch app. Verify: the same tape passes on both backends.
- [ ] 3.7 Capability reporting and pre-run failure for unsupported steps. Verify: "Recording needs Cua" scenario passes.

## 4. Intent router
- [ ] 4.1 Port the local eval (tool set, items, matcher) into the package as a reproducible script. Verify: it reproduces the 60/82 baseline within noise.
- [ ] 4.2 Add a held-out set of at least 40 new phrasings written without looking at current results. Verify: score recorded in the design notes.
- [ ] 4.3 Implement the clause splitter (quote-aware) with tests for "and", "then", commas and quoted text. Verify: "Compound requests are split" scenarios pass.
- [ ] 4.4 Implement the Python sidecar (JSON in/out), anchored triggers and the gate thresholds. Verify: contract tests on the JSON schema; gate scenarios pass.
- [ ] 4.5 Implement executor normalisation (restore `@`, default scroll amount, reject contradictory args). Verify: unit tests for each rule.
- [ ] 4.6 Wire escalation to a fallback path that never lets the router choose elements. Verify: "Click request without a tape" scenario passes.

## 5. Review and docs
- [ ] 5.1 Security pass on guards and the sidecar boundary (`security-hardening`). Verify: findings recorded and fixed or accepted.
- [ ] 5.2 Pre-stability review of the tape format and backend protocol (`doubt-driven-review`). Verify: decision note in design.md.
- [ ] 5.3 Delegate docs prose to DocScribe and add the `docs/` rows. Verify: `docs/AGENTS.md` rows present; conventions check passes.
