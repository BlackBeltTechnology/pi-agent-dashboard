# Design: add-dashboard-browser-tool

## Context

Evidence is in `proposal.md`. Existing code this design touches (all paths from the repo root
unless `~`):

- Tool to replace: `~/.pi/agent/npm/node_modules/pi-agent-browser/extensions/agent-browser.ts`
  (third-party, not in this repo; every line number below was observed on the dev machine at
  pi-agent-browser 0.1.0 and cannot be re-checked from the repo; the log-backed symptoms in
  `proposal.md` are the evidence, the lines only locate them). `pi.exec("agent-browser", parts)` with
  `parts = commandStr.split(/\s+/)` at `:146-151`; no `--session` anywhere; `session_shutdown`
  runs `close` at `:216-218`; offers `npm install -g agent-browser` after a confirm at `:58`;
  presence check is `pi.exec("which", …)` at `:39`; screenshot path read from `saved to (.+)$`
  at `:167`; `truncateHead` at `:194`.
- Bridge entry: `packages/extension/src/bridge.ts:130-151`. The default export returns early
  when the bridge is inert (`:134`), and registers `claudeCompatExtension` "before the re-entry
  guard so children get it too" (`:146-151`). Other agent tools are registered later, at
  runtime, from `session_start` (`packages/extension/src/bridge-handlers/lifecycle.ts:329`
  `registerAskUserTool`, `:334` `registerCanvasTool`) and therefore do not exist in subagent
  children that hit the re-entry guard.
- `pi.exec` has no `env` option (`packages/extension/src/command-handler.ts:1566`; call at
  `:1585`) and spawns with `shell: false`
  (`node_modules/@earendil-works/pi-coding-agent/dist/core/exec.js:22`).
- Extension-runtime action methods such as `getAllTools` throw during extension loading
  (`.../core/extensions/loader.js:113,130`); the bridge wires the UI proxy only in
  `session_start` (`packages/extension/src/bridge-handlers/lifecycle.ts:405`). State that must
  outlive a `reload` lives on `process` (`packages/extension/src/bridge.ts:116-123`).
- CLI 0.41.2 shuts an idle daemon down after 1 h by default (`--idle-timeout`; headed and
  user-attached sessions exempt): `packages/extension/.pi/skills/browser/references/web.agent.md:391`.
- pi tool registry: `getAllRegisteredTools()` keeps the first extension's tool per name
  (`node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js:417-426`).
  `session_shutdown.reason` is `quit | reload | new | resume | fork`
  (`.../extensions/types.d.ts:662-667`).
- Relay: ticket is 32 bytes, valid 60 s, consumed by the first attempt, "a reconnecting client
  needs a fresh URL" (`packages/browser-plugin/src/server/relay/relay-ticket.ts:10-18,27`).
  Always-denied methods `Storage.getCookies`, `Network.getAllCookies`, `Network.getCookies`
  (`relay/deny-list.ts:27-31`); navigation schemes `file: javascript: data: blob: vbscript:`
  (`:46`); `Browser.setDownloadBehavior` acked and dropped (`:40`); message
  `Denied by dashboard relay policy: <method>` (`:52`). The dedicated profile adds a larger set
  (`openspec/specs/dedicated-agent-browser/spec.md:41-66`, implemented in
  `packages/browser-plugin/src/server/dedicated/dedicated-deny.ts`).
- Screenshot dir `~/.agent-browser/tmp` is already an allowed artifact root
  (`packages/extension/src/artifact-roots.ts:35`).
- Skill: `packages/extension/.pi/skills/browser/SKILL.md:63-66` (install via
  `pi install npm:pi-agent-browser`), `:160-169` ("three surfaces, one browser", "known wrapper
  bug"), frontmatter `vendoredVersion`/`verifiedAgainstCli: "0.41.2"` (`:10-11`).
- Install hints / catalog: `packages/shared/src/tool-registry/definitions.ts:295-309`
  (`pi install npm:pi-agent-browser`), `packages/shared/src/recommended-extensions.ts:235-247`
  (entry `pi-agent-browser`, `toolsRegistered: ["browser"]`).
- Specs: `openspec/specs/default-browser-skill/spec.md:50-63` (Step-0 preflight),
  `openspec/specs/bridge-extension/spec.md:527` (no auto-install).
- CLI state on disk per session name: `~/.agent-browser/<name>.{sock,pid,version,stream,engine,log}`
  (observed on the dev machine; the `default.*` and `zref.*` files are there today; `engine` is included in the repair set below, `log` is kept for diagnostics). Global CLI
  here is 0.27.1.

No archived change owns an agent-facing `browser` tool: `add-browser-relay`,
`add-dedicated-agent-browser`, `ship-browser-skill-and-electron-cdp` and
`add-browser-challenge-pause` all rely on the third-party tool, and the challenge reference
already forbids `close --all` (`references/challenge.md:53`). No active change touches these
files.

## Goals / Non-Goals

Goals: one browser per pi session; quotes work; teardown never hurts a sibling; a failing
daemon start is repaired or reported plainly; relay and mock-file failures tell the agent what
to do; users migrate without surprises.

Non-goals: bundling the CLI or Chrome (`No CLI is bundled` stays); changing relay tickets or
the deny-list; a generic shell tool; the native MCP surface.

## Decisions

### D1 — Registration point: the `session_start` handler installed before the re-entry guard

`bridge.ts` calls `registerBrowserTool(pi)` next to `claudeCompatExtension`, before the re-entry
guard; that call installs a `session_start` handler which registers the tool, but only when
`pi.getAllTools()` shows no other `browser` tool. It must NOT call `pi.registerTool` at load: pi
drops a whole extension whose load-time tool name clashes with an earlier extension's
(`resource-loader.js` `detectExtensionConflicts`, error `Tool "browser" conflicts with …`; verified
with the real pi, both load orders), so a load-time registration would disable the entire bridge for
every user who still has `npm:pi-agent-browser` (the recommended package until now). Reasons for
installing the handler before the guard rather than in `initBridge`:
(a) `pi-agent-browser` was a standalone extension and also loaded in subagent children, so a
registration inside bridge init would remove `browser` from children (they skip bridge init);
(b) the tool needs no bridge state — the session id is read at call time from the tool
context's `sessionManager.getSessionId()` (`ExtensionToolContext extends ExtensionContext`, `types.d.ts:294,248`; `ReadonlySessionManager.getSessionId`, `session-manager.d.ts:178`).
Opt-outs: the inert-bridge return at `bridge.ts:134` (no registration) and
`PI_DASHBOARD_BROWSER_TOOL=off` (rollback switch, precedent `add-bridge-env-opt-out`).
Alternative rejected: a second entry in `package.json` `pi.extensions` (changes the packaging
contract for one tool).

### D2 — Session name: `pi-` + 10 hex of SHA-256(session id)

pi session ids are UUIDs; if they are v7 the first characters are a millisecond timestamp, so a
plain prefix would collide for sessions started within ~a minute. A hash keeps the name short
(unix socket paths are length-limited) and stable across `reload`. `--session` is passed as a
flag, not env, because `pi.exec` takes no `env` (`command-handler.ts:1566`). An explicit
`--session X` / `--session=X` argv entry wins, except `default` and the empty name, which are
refused (they recreate the shared daemon), as is a trailing `--session` with no value (same error, no CLI run). An explicit session is caller-owned: the first-result text names the effective session actually used, and `used` / `attached` / `named` track only the own `pi-<hash>` name, so the tool never closes a caller-chosen daemon at shutdown. Detection runs on parsed argv entries (D3), never on
substrings, so `eval "… --session x …"` is untouched. `close` with an `--all` / `--all=…`
argv entry is refused; the verb is the first argv entry left after dropping every
`--session X` pair and `--session=X` entry, so `--session=t close --all` cannot evade it. `quit` and `exit` are
aliases of `close` (`packages/extension/.pi/skills/browser/references/web.agent.md:175`), so the refused verb set
is {`close`, `quit`, `exit`}. An ambient
`AGENT_BROWSER_SESSION` does NOT override the tool's name: that variable is the shared default
we are removing. The tool names its session in the result text of its first call per pi session and of every
`connect` call, and in `details.session`, because Bash and the MCP server keep resolving `default`
(`packages/extension/.pi/skills/browser/SKILL.md:160-169`): the skill routes the relay `connect`
step through the `browser` tool and tells Bash use to pass `--session <name>` with the name read from the result text (task
5.2/5.3). `details` is a UI field and is not sent to the model (provider adapters serialise toolResult
`content` only; `node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js:122` passes the
message through unchanged), so the name must be in the text. Only a call that reached the CLI sets the "named" flag, so refusals and pre-flight errors (close-all, `default`, win32, CLI missing or old, missing `file://`) leave the name for the first call that actually runs. The "named" flag lives in the D4
`globalThis` map keyed by session name, so a `new`/`resume`/`fork` in the same process (new session
id, new name) names itself again, and a `reload` does not repeat it; re-emitting on `connect` covers
compaction right before the Bash step. Exporting the name into `process.env` was rejected (owner decision T1). `--namespace`
(seen at `references/web.md:1212`, CLI ≥0.41) is not used because 0.27.x lacks it and
`--session` is enough. Same-session subagents are separate pi sessions, so they get their own
daemon.

### D3 — Argument parsing: a small POSIX-like splitter, argv exec

New `packages/extension/src/browser-args.ts`, ~40 lines, no dependency: whitespace separates
words; `'…'` literal; `"…"` with `\"` and `\\` escapes only; a backslash anywhere else, and before any other
character inside double quotes, is literal (Windows paths, `\d+` regexes and `\n` in `eval`
bodies pass verbatim, as with the replaced tool); Unicode untouched;
unterminated quote → error with offset. No globbing, no variable or command expansion, no
operators — `;` and `|` are plain characters. Exec goes through `pi.exec(cmd, argv)`, which
takes an argument vector (consistent with `command-handler.ts:1585`); the extension does not
import `child_process` directly (the repo bans it outside annotated sites). Windows: not
supported by this change. `pi.exec` spawns with `shell: false` (`exec.js:22`), so the npm
`agent-browser.cmd` shim cannot be launched, and the replaced tool never reached the CLI there
(its presence check is `which`, `agent-browser.ts:39`). On `win32` the tool returns a clear
"not supported yet" error; resolving `.cmd`/`.exe` is a follow-up (owner decision T3).

### D4 — Teardown: close own, never on reload, never when relay-attached

State: `used`, `attached` and `named` per session name, held in a `Map` on `globalThis` under
`Symbol.for("pi-dashboard.browser-tool")` (same reason as `bridge.ts:116-123`: a `reload`
re-instantiates the extension, closure state would be lost and the later `quit` would skip the
`close` or run it on a CDP-attached daemon). `connect`/`--cdp` success sets `attached`.
On shutdown: skip when unused; skip on `reload` (the reloaded extension re-derives the same
name and reaches the same daemon, so a page mid-task survives); skip when `attached`, because
`close` on a CDP-attached daemon may act on the user's Chrome (the reference only says "attached
browsers not owned", `web.agent.md:321`, which describes daemon exit, not the `close` command) — the relay's own idle disconnect
and `browser_connect` instance handling already release the Chrome side (`browser-relay` "Idle disconnect";
`browser_connect` closes an instance the same session holds). The skip applies to every close
reason, `fork` included. Otherwise run
`agent-browser --session <own> close` with a 5 s timeout, errors swallowed. For an unattached
session `fork` closes the old session's daemon: the fork gets a new session id
(`session-manager.js:1263,1302`) and so a different daemon name.

Cost of the skip: CLI idle shutdown exempts user-attached sessions (`web.agent.md:391`), so a
relay-attached daemon that quits cleanly is never reaped (an idle process and socket, no Chrome
held). **Gate:** task 4.4 MUST be resolved before task 3.2 is implemented. If `close` on a
CDP-attached daemon only detaches, MODIFY the teardown requirement first (close attached
sessions too, which also removes the leak and the fork case); if it is inconclusive, keep the
skip as specified and accept the leak (trade-off T4).

**Gate 4.4 outcome (implementation):** inconclusive. No CDP-attached Chrome was available in the
implementation environment and the local CLI is 0.27.1, so the `close`-on-attached behaviour on
0.41.2 was not observed. The skip is kept as specified and the leak accepted (T4); manual task 8.25
remains the by-hand check, after which the requirement may be MODIFIED in a follow-up.

### D5 — CLI floor: 0.41.2, refuse older, override by env (owner decision R1)

Parse `agent-browser --version` (run without `--session`) once per process, caching only a
success so installing or upgrading the CLI mid-session works without a restart. The version is the first `\d+\.\d+\.\d+` in the output, compared numerically, pre-release suffix ignored (`v0.41.2`, `agent-browser 0.41.2`, `0.41.2-beta.1` all read 0.41.2); no match → error "cannot determine agent-browser version" with the install command, downgradable by the same bypass. Below 0.41.2 → error with the install
command (never run it). `PI_BROWSER_ALLOW_OLD_CLI=1` downgrades to a warning. The constant is
pinned by a test against `SKILL.md` `verifiedAgainstCli`, so a skill refresh cannot drift
from the tool. Owner decision R1 (accepted): refuse below 0.41.2, print the upgrade command, allow the
`PI_BROWSER_ALLOW_OLD_CLI=1` bypass. Rejected: warn-and-run, and a lower functional floor.
This machine has 0.27.1, so the owner upgrades the global CLI once or sets the bypass.
The install command text is the same one `pi-agent-browser` showed (`agent-browser.ts:58`),
without its auto-run; `bridge-extension` "Bridge does not auto-install agent-browser"
(`spec.md:527`) holds.

### D6 — Start repair: own files only, one retry, never replay a ticket

Detect by message substring (`Daemon failed to start`, `Daemon process exited during startup`,
`Daemon version mismatch`). Repair = for `~/.agent-browser/<own>.{sock,pid,version,stream,engine}`:
if `<own>.pid` is missing, unparseable (guarded parse, no throw) or its pid is not alive
(`process.kill(pid, 0)`), unlink. Parseable means the trimmed content matches `^\d+$`, is a safe integer and > 0 (`process.kill(0, 0)` would signal the whole process group; `-1`, `1e3`, `99999999999` are junk), so those values count as unparseable; then `close --session <own>`; retry once. A
`Daemon version mismatch` implies a live daemon, so the files stay and the `close` is the real
repair. A recycled pid reads as alive, which only skips the unlink; `close` plus the retry
still run. Never `agent-browser doctor --fix` (global, destructive)
and never `close --all`. Repair is serialized per session name with an in-process promise: a second parallel caller awaits the first repair, then does its own single retry without repairing again (one repair, two retries). A `connect` is never repaired or retried: its single-use ticket may already be
consumed (`relay-ticket.ts:13`); the error carries the hint "run any other command first (it repairs the daemon), then call `browser_connect` for a fresh URL". Second failure → "visual check NOT done" error with
`agent-browser doctor` as the user's next step. The socket directory is assumed to be
`~/.agent-browser` (observed); if the CLI ever relocates it, the repair is a no-op and the
error path still holds.

### D7 — Output contract: parity with `pi-agent-browser`

Reuse the same description text, `renderCall`/`renderResult` shape (screenshot path line,
snapshot element count, first-line collapse), inline image from `saved to <path>`
(`agent-browser.ts:167`), and pi's `truncateHead` with a temp file for the full output. The temp file lives in a fresh `mkdtemp` directory under `os.tmpdir()` (dir 0700, file 0600), has `ticket=` redacted before writing (snapshots can hold page secrets) and is not cleaned up by the tool (OS tmp reaping). `truncateHead` is exported from
the package root (`node_modules/@earendil-works/pi-coding-agent/dist/index.d.ts:26`) and the
replaced tool imports it the same way; the live run in task 7.3 proves the import resolves under
the extension loader. Each CLI call has a 60 s timeout and takes the tool call's abort signal. The
CLI's screenshot directory is not overridden so `artifact-roots.ts:35` keeps serving the file in
the chat. Failures return `isError` with stderr or stdout text, plus hints (D8).

### D8 — Hints and redaction

String-match on output only; no protocol work. 403 on `connect ws://…/ws/browser-cdp/` → "ticket is
single-use and expires after 60 s; call `browser_connect` again and run `connect` at once".
`Denied by dashboard relay policy: X` → "blocked by design; do not retry with another
browser". `open|goto|navigate|tab new` with `file://<missing>` (matched on parsed argv: the first entry after the verb, and after `new` for `tab`, that starts `file://`; never inside `eval` or any other verb's payload; percent-decoded, `file://localhost/`
accepted; malformed percent-encoding such as `%zz` counts as non-existent, never a throw) → fail before the CLI with a `serve_mockup` pointer; skipped for a relay-attached
session, whose Chrome may be on another machine and where the relay already denies `file:`
(`relay/deny-list.ts:46`). The 9/52 ERR_FILE_NOT_FOUND cases were observed right after writes;
the root cause is not proven, so this check is a cheap guard, not the fix. Every `ticket=…`
value is replaced by `ticket=***` in returned text, logs, `details` and `renderCall`; the
agent's own tool-call arguments in the transcript are not rewritten (tickets are single-use and
expire in 60 s).

### D9 — Clash detection and migration

In a `session_start` handler (not at load: `getAllTools` throws then, `loader.js:113,130`, and
the UI proxy is not wired yet, `lifecycle.ts:405`), `pi.getAllTools().find(t => t.name ===
"browser")` shows whether another extension already supplies the tool. If so, our tool is NOT
registered (registering a second one at runtime would be shadowed and is pointless) and the old tool
stays active; otherwise it is registered. The check is wrapped so a failure never throws (a failing
`getAllTools` registers the tool). Warn once through
`ctx.ui.notify` (the bridge flips `hasUI` so notify reaches the dashboard, `hasui-flip.ts`) naming `npm:pi-agent-browser` and `~/.pi/agent/settings.json` `packages`. The
file is never edited. Also: remove the `pi-agent-browser` entry from the recommended list,
change the `agent-browser` install hint to `npm install -g agent-browser`, and update
`SKILL.md` Step 0a. Users of plain pi (no bridge) keep the package. Users who disable the bridge (`bridge.enabled=false`,
`PI_DASHBOARD_BRIDGE=off`, `bridge-activation.ts:17-26`) or set `PI_DASHBOARD_BROWSER_TOOL=off`
get no `browser` tool without it, so the migration text says to keep `npm:pi-agent-browser` in
that case.

### D10 — Skill content (D3 of the plan)

`SKILL.md` Notes: replace "three surfaces" caveat's `pi-agent-browser` wording (the relay
`connect` step runs through the `browser` tool; Bash passes the `--session <name>` read from the tool's
result text), reword the "Known wrapper bug" bullet to apply only when the `browser` tool's results do not
name a `pi-…` session (legacy tool) and drop it only for the in-extension tool once task 5.1's `eval` test is green, add "each pi session has
its own `pi-…` browser automatically", Step 0a version line. `dashboard-relay.md`: HTTP for
just-written files, single-use ticket, denied list (always: `Storage.getCookies`,
`Network.getAllCookies`, `Network.getCookies`; navigation to `file:`/`javascript:`/`data:`/
`blob:`/`vbscript:`; dedicated adds `chrome:`-class URLs, cookie writes, `Storage.clearData*`,
`Target.attachToBrowserTarget`, …; `Browser.setDownloadBehavior` is silently acknowledged).
Memory: the ten agent-browser daemon entries become one (task 6.1) — written by the
implementer through the memory tools, not files in the repo.

## Collateral reviewed

`/tmp/bplan/add-dashboard-browser-tool-collateral.txt` (advisory scan): `browser-relay`
deny-list and ticket requirements are relied on, not changed; `bridge-extension` mentions
`pi-agent-browser` only as an example of a `hasUI`-branching extension (`spec.md:543`, still
true of other extensions); `default-browser-skill` "No CLI is bundled" and "Interactive
challenge…" stay valid (the latter gets a MODIFIED delta and a reference-text task, 5.3b: the reported session for the `browser` tool is the `pi-…` name in its result text, not `default`; the relay-recipe requirement is MODIFIED so no archived SHALL still says bare `agent-browser connect`); `session-identity`
supplies the session id the tool hashes.

## Risks / Trade-offs

- Old CLI (0.27.1) users are blocked by D5 → env override + message (owner decision R1).
- Skipping `close` for relay-attached sessions leaves a daemon that CLI idle shutdown never
  reaps (user-attached exempt, `web.agent.md:391`); it is idle and holds no Chrome (relay
  idle-disconnect frees it) but accumulates one process per such session until the user runs
  `agent-browser --session pi-… close`. Task 4.4 is the gate that can remove the leak (D4).
- First-extension-wins ordering depends on pi load order → detection, not prevention.
- Daemons leaked by SIGKILL / terminal close are never reused (new session, new hash) →
  CLI idle shutdown after 1 h (`web.agent.md:391`) reaps them; headed and user-attached sessions
  are exempt; no sweeper (owner decision T2).
- Hash name hides which session owns a daemon → the tool echoes the session name in
  the result text so a user can find the daemon.
- Message-substring matching of CLI errors can rot with CLI versions → covered by the CLI floor
  and fixtures per version.

## Migration / Rollback

0. The skill ships with the extension package independent of the bridge switches, so its isolation claims are
   conditional on the `browser` tool naming a `pi-…` session in its results; with the legacy tool, an inert bridge
   or `PI_DASHBOARD_BROWSER_TOOL=off` the old caveats still apply (D10).
1. Ship the tool; users with the dashboard see one warning if `pi-agent-browser` is still
   installed.
2. User (unless the bridge is disabled or `PI_DASHBOARD_BROWSER_TOOL=off`) removes `"npm:pi-agent-browser"` from `packages` in `~/.pi/agent/settings.json` (or
   `pi remove npm:pi-agent-browser`).
3. Rollback: `PI_DASHBOARD_BROWSER_TOOL=off` and re-add the package, or revert the commit. No
   data migration; daemons named `pi-*` are ordinary agent-browser sessions and can be closed
   with `agent-browser --session pi-… close`.

## Owner decisions

Accepted by the owner on 2026-12-05 (all draft recommendations; trade-off ids T1-T4 from the review):

- **R1 (D5)**: refuse CLI below 0.41.2, print the upgrade command, allow the `PI_BROWSER_ALLOW_OLD_CLI=1` bypass.
- **T1 — Bash/MCP session sharing**: the tool names its `pi-<hash>` session in result text and `details.session`; skill recipes route relay `connect` through the `browser` tool and tell Bash use to pass `--session <name>`. The bridge does NOT export `AGENT_BROWSER_SESSION` into `process.env` (process-global side effect, contradicts D2).
- **T2 — Orphan sweeper**: none. Rely on the CLI's 1 h idle shutdown (`web.agent.md:391`) and reload-surviving teardown state; revisit only if logs still show multi-day orphans after the change.
- **T3 — Windows and CLI path resolution**: `win32` returns an explicit "not supported yet" error; the CLI is found via bare `PATH`. `.cmd`/`.exe` resolution and tool-registry `overrideStrategy("agent-browser")` lookup are a follow-up change.
- **T4 — Relay-attached daemons**: keep "SHALL NOT close a relay-attached session" (all reasons, `fork` included). Task 4.4 stays a gate resolved BEFORE 3.2; if `close` on a CDP-attached session only detaches, MODIFY teardown to close attached sessions too, otherwise accept the idle-exempt leak (Risks).
