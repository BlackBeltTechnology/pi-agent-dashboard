# Proposal

## Why

While a pi agent works, the user often wants to ask a quick question about the session ("what does that function do?", "why that approach?"). The only options today are to steer the main agent, which interrupts it and adds to its context, or to queue a follow-up, which waits for the turn to end. pi core has no `/btw`. The third-party `pi-btw` package draws its side conversation with `ctx.ui.custom`, which does nothing in dashboard-spawned RPC sessions and is never visible in the browser. The dashboard needs a built-in side conversation that runs in parallel and never enters the main agent's context.

## What Changes

- New dashboard-native `/btw` **side thread**: one continuing parallel conversation per session. It starts from a copy of the main session's context, runs while the main agent is still streaming, and never enters the main agent's LLM context.
- Command set: `/btw <question>` (start or continue), `/btw:new [question]` (discard and start from a fresh copy), `/btw:clear`, `/btw:inject [instructions]` (send the exchanges since the last hand-off to the main agent), `/btw:summarize [instructions]` (send a summary of them). `btw` and its subcommands become dashboard-native and take precedence over an installed third-party `pi-btw`.
- The side thread runs **without tools**: pure chat over the copied context, on the session's current model.
- The thread is **saved in the session file** as hidden custom entries, which do not enter LLM context and do not render as main-chat rows. It survives page reload and bridge reconnect, and survives a pi restart once the main session has its first message (pi writes the session file only then). It ends only on `/btw:clear`, `/btw:new` or a hand-off.
- The thread is **session-scoped**: every browser subscribed to the session sees the same thread and the same live stream.
- Hand-off (`inject` / `summarize`) shows a preview of the exact text, then delivers it to the main agent on the dashboard follow-up path (queued in the Queue lane while the agent is busy). The thread is kept; the sent exchanges get a persisted "Sent to main" marker, and the user clears or starts a new thread themselves.
- `/btw` is refused, before reaching any LLM, for sessions that cannot run it (ACP-backed, bridge-less, team-confined, or an older bridge).
- New UI: a "Side thread" composer-dock lane (status + Stop answer in the header; transcript, context-copy marker, staleness indicator, hand-off preview and its own composer in the body). See design.md D7.
- Mockup: mockups/2026-12-05-btw-side-thread (in this change; accepted option A). `static.html` beside it is a derived snapshot for remote viewing.

## Capabilities

### New Capabilities
- `btw-side-thread`: lifecycle of the per-session side thread. Covers seeding from the main context (including a safe cut mid-turn), the no-tools single-turn run, streaming to browsers, saving and replay, staleness, abort, hand-off to the main agent, and the browser ⇄ server ⇄ bridge protocol.

### Modified Capabilities
- `command-routing`: `send_prompt` text whose first token is `btw` or `btw:*` routes to the side-thread controller. This happens before extension-slash dispatch and before steer/follow-up buffering, so `/btw` never reaches the LLM, the steer buffer, or a third-party `/btw` command. `btw` and its subcommands join `DASHBOARD_NATIVE_COMMANDS`.
- `custom-entry-rendering`: the side-thread entry type is hidden from the main chat transcript, live and on replay, and replayed only into the side-thread state.
- `bridge-extension`: the coarse `send_prompt` routing list gains the `/btw` step, so `/btw` is never passed to `session.prompt`; side-thread model calls join the turn-starting prompt allowance ("Inbound command bounds").

- `composer-dock`: new `btw` lane (key, order, hidden while no thread exists, body keeps the thread composer visible under the dock height cap).

## Discipline Skills

- `security-hardening`: the side thread sends the full session context to the model and accepts browser-originated commands over a new protocol path. Both need the same session-ownership and input checks as `send_prompt`.
- `performance-optimization`: each turn sends the whole copied context, and prompt-cache behaviour with `tools: []` decides the cost.
- `observability-instrumentation`: a new in-process subagent run with start, end, abort and error outcomes needs log lines.
- `doubt-driven-review`: the on-disk custom-entry format becomes part of persisted session files, so the format must be settled before it ships.
- `review-code`: before commit.

## Impact

- **Bridge** (`packages/extension/src/`): new side-thread controller streaming each answer through `ctx.modelRegistry.streamSimple` (the auto-naming path), plus a seed serializer over pi's context projection, thread hydration at session start, and two-step hand-off (prepare, confirm). Also touched: routing step in `command-handler.ts`, `DASHBOARD_NATIVE_COMMANDS` in `bridge-context.ts`, hidden-type handling in `custom-entry-forward.ts`, and abort wiring.
- **Shared** (`packages/shared/src/`): new protocol messages in `BrowserToServerMessage` (`btw_command`), `ServerToExtensionMessage` (forward), `ExtensionToServerMessage` and `ServerToBrowserMessage` (`btw_state`, `btw_delta`); a `btw` session capability; a core replay path for `dashboard.btw` entries.
- **Server** (`packages/server/src/`): capability and access gate (refuses `/btw` for sessions without the capability), relay, fan-out to subscribed browsers, and current thread state for late subscribers.
- **Client** (`packages/client/src/`): side-thread surface, composer interception of `/btw`, slash autocomplete entries, accessibility (separate live region, focus toggle).
- **Persisted data**: a new core-reserved custom entry type `dashboard.btw` (versioned payload, design D3) in session `.jsonl` files. Never LLM context. An older dashboard shows these entries as generic custom cards (design Risks).
- **Dependencies**: none new. Uses only existing `pi-coding-agent` SDK exports.
- **Compatibility**: ACP-backed and bridge-less sessions do not support the side thread, so the surface is disabled there with an explanation.
