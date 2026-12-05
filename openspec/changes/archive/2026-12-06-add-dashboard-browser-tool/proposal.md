# Proposal: add-dashboard-browser-tool

## Why

The log analysis of the last 31 days (900 sessions, 1,313 browser/mockup/canvas calls) shows
the agent's `browser` tool failing in the same ways again and again. The tool is the third-party
`npm:pi-agent-browser` 0.1.0 (listed in `~/.pi/agent/settings.json` `packages`); it is 223 lines
and has four defects that no skill text can fix:

- **No `--session`.** Every pi session drives the shared `default` daemon
  (`~/.agent-browser/default.sock`). 43 start errors (`Daemon failed to start`,
  `Daemon process exited during startup`) hit 14 of 30 browser-using sessions; agents then drop
  visual verification. Orphan daemons lived 2–3 days, and a relay `connect` in one session can
  redirect another session's `open` into the operator's real Chrome (inferred).
- **`session_shutdown` runs `agent-browser close`** (`agent-browser.ts:216-218`, observed on 0.1.0; not vendored), which closes
  the shared browser under every other session.
- **`commandStr.split(/\s+/)`** (`agent-browser.ts:146`) keeps the quotes in the arguments:
  `eval "x"` evaluates the string literal and echoes the source, `find text "Two words" click`
  fails (~18×), `click "text=Bejelentkezés"` fails. Ten memory entries since September encode
  contradictory workarounds.
- **Version drift.** The global CLI is 0.27.1 while the shipped skill documents 0.41.2;
  `Daemon version mismatch detected` was seen.

Relay use is mostly fine, but a reused ticket returns 403 and `cookies get` fails with
`Denied by dashboard relay policy: Network.getCookies` (by design); agents do not know either,
and `file://` opens fail with ERR_FILE_NOT_FOUND in 9 of 52 cases right after a write.

Owner decisions D1 (ship our own `browser` tool in the bridge extension, replace
`npm:pi-agent-browser`, keep the tool name) and D3 (fold the skill and memory clean-up into this
change) are the contract.

## What Changes

- **New `browser` tool** in `packages/extension/src/`, registered on every pi the bridge loads
  into (children too), wrapping the `agent-browser` CLI.
- **Per-session isolation**: always `--session pi-<hash of session id>`; an explicit
  `--session` is honoured; `close --all` is refused.
- **Correct arguments**: a quote-aware word splitter and an argument-vector exec, no shell.
- **Own-only teardown**: on shutdown close just this session's browser, never on `reload`,
  never for a relay-attached session.
- **CLI floor**: `--version` check against 0.41.2 with an actionable message; never auto-install.
- **Start repair**: clean this session's own stale socket files, one retry, then a clear
  "visual check not done" error.
- **Contract parity**: same description, `renderCall`/`renderResult`, inline screenshot image
  and truncation as `pi-agent-browser`.
- **Hints**: relay 403 (single-use ticket), relay-policy denials, missing `file://` target; ticket redaction also in `renderCall`.
- **Surface agreement**: the tool names its `pi-…` session in result text (first call per pi session and every `connect`); the skill routes relay `connect` through the tool and Bash passes that `--session <name>`; `--session default` is refused.
- **Migration**: detect a second `browser` provider and warn; documented removal of
  `npm:pi-agent-browser` from `settings.json`; recommended-extensions list and install hints
  stop pointing at it.
- **Skill and memory (D3)**: `SKILL.md` and `references/dashboard-relay.md` updated; the ten
  agent-browser memory entries are consolidated into one.

Not in scope: preview tiers, the port pool and remote origins; the mock-site lifecycle
(`harden-mock-site-lifecycle`); relay server behaviour (tickets and deny-list are unchanged).

## Capabilities

- New: `browser-tool` (registration, isolation, parsing, teardown, CLI floor, start repair,
  output contract, hints, provider clash).
- Modified: `default-browser-skill` (Step-0 preflight message and version; "Interactive challenge…"
  reports the `pi-…` session from the `browser` tool's result text; "Dashboard-relay recipe…" runs `connect` through the tool; a new requirement that the guidance matches the in-extension tool, conditional on the tool naming a session); `bundled-recommended-extensions`
  (the `requires` example no longer names `pi-agent-browser`).
- Unchanged but relied on: `browser-relay` (ticket, deny-list), `bridge-extension` ("Bridge
  does not auto-install agent-browser" still holds: the tool never installs).

## Impact

- `packages/extension/src/browser-tool.ts` (+ `browser-args.ts`, tests), `bridge.ts` (register
  before the re-entry guard), `packages/extension/src/AGENTS.md` rows.
- `packages/shared/src/recommended-extensions.ts`, `tool-registry/definitions.ts`, their
  tests, `tests/e2e/recommended-requires.spec.ts`, `README.md`, `mockups/extensions-hub` and
  `scripts/check-panerelay.sh` (drop `pi-agent-browser`, new install hint).
- `packages/extension/.pi/skills/browser/` (`SKILL.md`, `references/dashboard-relay.md`,
  `UPSTREAM.md` note), `docs/architecture.md` and `docs/faq.md` prose via DocScribe.
- No server or client code change and no protocol change; the recommended-list API output
  (`GET /api/packages/recommended`) and the Extensions hub lose the `pi-agent-browser` entry. No
  new runtime dependency.

**Compatibility.** Tool name, parameter and command grammar are unchanged, so prompts and
skills keep working. Plain pi without the dashboard bridge no longer gets `browser` from this
package; those users keep `pi-agent-browser`, as do users who disable the bridge or set
`PI_DASHBOARD_BROWSER_TOOL=off`. Windows is not supported by the new tool yet (the replaced tool
never worked there either). pi drops a whole extension whose load-time tool name clashes with an
earlier one (`resource-loader.js` `detectExtensionConflicts`, "Tool \"browser\" conflicts with …"),
which would disable the entire bridge for anyone who still has `npm:pi-agent-browser`. So the tool
registers at `session_start` and only when no other `browser` tool exists; with both installed the
old tool stays active and a warning names the package to remove.

**Rollback.** Set `PI_DASHBOARD_BROWSER_TOOL=off` and re-add `npm:pi-agent-browser` to
`packages`, or revert the change; no data, schema or config migration is involved.

## Discipline Skills

- `security-hardening` — executes a user/agent-supplied string: argument-vector exec, no shell,
  `--all` refusal, ticket redaction, own-session-only file removal.
- `observability-instrumentation` — new external call: failure reasons (start error, version,
  clash) are logged without tickets.
- `review-code` before commit (non-trivial change).
- `doubt-driven-review` before the recommended-extensions/install-hint removal stands.
- Others (`performance-optimization`, `systematic-debugging`, `node-inspect-debugger`): none apply.
