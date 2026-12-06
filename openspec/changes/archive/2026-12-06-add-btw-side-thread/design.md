# Design

## Context

See proposal.md (Why) for motivation. Constraints that shape the approach (verified against the code; paths cited):

- **The bridge intercepts dashboard input only.** `send_prompt` (browser composer and the REST prompt endpoint) passes through `packages/extension/src/command-handler.ts`. Text typed in a terminal goes to pi directly and never passes through the bridge. So dashboard routing of `/btw` never hijacks a terminal user's own `/btw` (for example from `pi-btw`).
- **`ctx.ui.custom` does nothing in RPC mode** (pi 1.7.0 `dist/modes/rpc/rpc-mode.js`, `custom()` returns `undefined`). A terminal-overlay approach such as `pi-btw` is invisible to the dashboard, so the browser surface has to be ours.
- **Direct streaming through pi's model registry exists.** Auto-naming streams a completion through `ctx.modelRegistry.streamSimple` (`packages/extension/src/bridge.ts:1900-1925`, change add-auto-session-naming). That path uses the credentials pi already resolved and providers registered by extensions (`pi.registerProvider`, e.g. `packages/extension/src/provider-register.ts`), and creates no agent session.
- **The throwaway-session pattern is heavier.** `runForkSubagentDraft` (`packages/extension/src/commit-draft-agent.ts`) uses `createAgentSession(... tools: [])`. Without a `resourceLoader` that loads every installed extension, skill and context file (pi `dist/core/sdk.js`); with `noExtensions` it also loses extension-registered providers. Its helper `buildSessionContextText` (same file) keeps only the last 8 000 characters and drops non-text blocks.
- **`pi.appendEntry(customType, data)` persists data that is NOT LLM context** (pi docs `extensions.md`, `pi.appendEntry`). `pi.sendMessage` custom messages ARE context and must not be used.
- **Custom entries reach the chat unless excluded.** `custom-entry-forward.ts` forwards every custom entry as `custom_entry` except plugin-declared `replayEntryTypes`. `state-replay.ts` replays declared types only as stored `{seq, eventType, data}` event records (`packages/shared/src/state-replay.ts:41-71`). No core-reserved hidden type exists today, so this change adds one.
- **The session file appears at the first message.** pi 1.7.0 `SessionManager._persist` writes the `.jsonl` once the session has a user or assistant message (`dist/core/session-manager.js:800-813`); before that, entries stay in memory. (The `on-demand-session-replay` KNOWN BLOCKER text describes an older first-assistant-message gate.)
- **Follow-ups while streaming are bridge-owned.** A dashboard follow-up sent while the agent streams goes into the bridge buffer `bridgeFollowUp` (`packages/extension/src/bridge.ts:489-520`), capped at 20 entries and a byte ceiling (`followup-buffer.ts:42,53`). It shows in the Queue lane, can be edited or removed, and is shipped to pi by `drainFollowupQueue` on `agent_settled`, which drops an entry pi rejects. `pi.sendUserMessage` is fire-and-forget: pi catches errors asynchronously (`agent-session.js:2880-2887`), so the caller never sees a compaction or busy rejection (`command-handler.ts:1609-1622`).
- **Protocol unions.** `BrowserToServerMessage` / `ServerToBrowserMessage` (`packages/shared/src/browser-protocol.ts:2321`, `:1330`) and `ExtensionToServerMessage` / `ServerToExtensionMessage` (`packages/shared/src/protocol.ts:1190`, `:1785`).

## Goals / Non-Goals

**Goals:**
- One continuing, session-scoped side thread that runs in parallel with the main agent.
- Zero leakage into the main agent's LLM context until the user explicitly hands off.
- Survives browser reload and reconnect always, and pi restart once the main session has its first message (D3).
- Identical across all subscribed browsers.

**Non-Goals:**
- Tools in the side thread (decided: no tools).
- Terminal input or rendering. The dashboard registers no pi command, and a terminal user's `/btw` is untouched.
- Multiple concurrent threads per session, or a contextless "tangent" mode like `pi-btw`'s `/btw:tangent`.
- Per-thread model or thinking overrides. The thread inherits the session's current model; overrides may come later without changing the specs.
- ACP-backed, bridge-less and team-confined sessions. The surface is disabled there and `/btw` is refused (D2).

## Decisions

### D1. Engine: one streamed completion per question through pi's model registry

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant X as Bridge (side-thread controller)
  participant R as ctx.modelRegistry
  participant P as Main pi session
  B->>S: btw_command {op:"ask", text}
  S->>S: session access + btw capability check
  S->>X: forward
  X->>P: first question only: read active branch, cut, serialize (D4)
  X->>R: streamSimple(model, [system, seed, thread so far, question], signal)
  R-->>X: text deltas
  X-->>S: btw_delta {threadId, turnId, seq, delta}
  S-->>B: fan-out to every subscriber
  R-->>X: done
  X->>P: pi.appendEntry("dashboard.btw", turn record)
  X-->>S: btw_state {thread}
```

- Each question is one completion through `ctx.modelRegistry.streamSimple`, the path auto-naming already uses: the session's current model, pi's resolved credentials, extension-registered providers, no tools, an `AbortSignal` for Stop. Messages are plain text: a fixed side-thread system prompt ("answer from the transcript; you have no tools; the main agent does not see this"), the seed transcript as the first user message, then the thread's exchanges as alternating user/assistant text, then the question.
- No agent session is created, so no extension, skill, prompt template or context file runs, and nothing touches the main session except the `appendEntry` records.
- The copy of the main context is taken **once**, when the thread starts, and stored in the thread's `seed` record (D3). It is not refreshed per question (staleness: D5).
- If the session's model cannot be resolved by the registry, the question is refused with the error and the thread is unchanged.
- Rejected: **a throwaway `createAgentSession` per turn** (the commit-draft pattern). It loads every installed extension unless given an isolated loader, and an isolated loader drops extension-registered providers. It also adds session lifecycle the feature does not need.
- Rejected: **a long-lived child session per thread** (`pi-btw`): disposal on session end, reconnect and model change; a restart rebuilds it anyway.
- Rejected: **adopting `pi-btw` as the engine**: its interface is `ctx.ui.custom` and it exposes no event hooks.

### D2. Routing and gating

- **Server gate (first):** the server refuses `btw_command`, and `send_prompt` text whose first token is `/btw` or `/btw:<sub>`, for sessions that lack the `btw` capability, with a visible "side thread unavailable" feedback. ACP-backed and bridge-less sessions have no bridge to report it, an old bridge predates it, and a team-confined bridge does not report it. This keeps `/btw` out of the LLM across ACP sessions, REST callers and version skew. Access checks are the same as for `send_prompt`.
- **Bridge step 8b:** in `command-routing`, the raw `send_prompt` text is checked first: a first token of `btw` or `btw:<sub>` goes to the side-thread controller before `parseSendPrompt`'s multi-line passthrough rule (`command-handler.ts:416`), before extension dispatch and before steer/follow-up buffering. A multi-line question is allowed; a `/btw` with images is refused (the side thread is text-only). In team-confined sessions the bridge also refuses it with `command_feedback` (defence in depth behind the server gate); today's team path drops disallowed input silently (`command-handler.ts:703-706`), so this is new code.
- **Command list:** `btw` and every command name starting `btw:` are filtered from the dashboard command list and from extension-slash detection (`DASHBOARD_NATIVE_COMMANDS` plus a `btw:` prefix rule in `bridge-context.ts`). Otherwise `pi-btw`'s `btw:tangent` and similar would appear in autocomplete and always be refused.
- **Client:** the main composer intercepts `/btw…` and sends a typed `btw_command { sessionId, op, text? }` instead of `send_prompt`. `/btw:inject` and `/btw:summarize` open the hand-off preview first (D6). An image attached to a `/btw` message is refused in the composer (the side thread is text-only), never silently stripped.
- **Origin of hand-offs:** the server knows whether `send_prompt` came from the browser gateway or from REST/plugins. A browser `send_prompt` carrying `/btw:inject` or `/btw:summarize` (an old client) is refused with "update the dashboard", so a browser hand-off always goes through the preview. REST, plugin sends and registration-time initial prompts are non-browser origins and skip the preview.
- **One gate for every server send path:** the capability gate sits where the server sends `send_prompt` to a session (`piGateway.sendToSession`), so browser, REST, plugin sends (`server.ts:4554`) and initial prompts (`event-wiring.ts:2031`) are all covered.
- **Rate bound:** `btw_command` operations that make a model call (`ask`, `new` with a question, `handoff_prepare` for a summary) and hand-off confirmations draw from the bridge's existing turn-starting prompt allowance (`bridge-extension` "Inbound command bounds"; `bridge-handlers/dispatch.ts:28`).
- **Queue edits:** a follow-up the user edits in the Queue lane into `/btw …` text is user-authored main-agent input and is delivered as text; step 8b only covers inbound `send_prompt`. Documented, not gated.
- **Bare `/btw`:** from the browser it opens the lane locally with no message sent. Through REST it returns feedback "the side thread opens in the dashboard" and makes no model request. `/btw:` with an empty or unknown subcommand is refused.
- **Capability flag:** `session_register` gains an optional `capabilities?: { btw?: 1 }` (absent today, `protocol.ts:138-200`). The server copies it onto the browser-facing session record (`DashboardSession.capabilities`), which the client reads to show the lane. A team-confined bridge omits `btw`.

### D3. Persistence: hidden core custom entries, versioned payload, session-scoped

- `dashboard.btw` is a **core-reserved** custom type. The bridge never forwards it on either custom path (`custom_entry` from `appendEntry`, or `custom_message` from `sendMessage`), and replay never emits a chat row for it. Instead the bridge sends `btw_state` after each change, and replay folds the entries into one `btw_state` snapshot (a new core replay path, separate from plugin `replayEntryTypes`). The plugin registry rejects a plugin that declares `dashboard.btw` (or any `dashboard.` type) in `replayEntryTypes`.
- Payload v1 (one entry per record; all fields required unless marked optional):
  - common: `v: 1`, `threadId`, `kind`, `at` (ISO time).
  - `kind: "seed"`: `copiedAtEntryId`, `copiedUserTurns` (main-session user-message count at copy), `mainTurnInProgress: boolean`, `truncated: boolean`, `transcript` (serialized seed text, D4).
  - `kind: "turn"`: `turnId`, `question`, `answer`, `status: "done" | "stopped" | "error"`, `error?` (class only), `model` (`provider/id`).
  - `kind: "handoff"`: `handoffId`, `mode: "inject" | "summarize"`, `upToTurnId` (last exchange included), `text` (exactly what was sent), `delivery: "queued" | "sent"`. A marker only: the thread continues.
  - `kind: "cleared"`: ends the thread.
- **Session-scoped, not branch-scoped:** the thread is folded from all `dashboard.btw` entries in session-file order (not only the active branch), so navigating the main session's tree never hides it, and a turn that `appendEntry` writes onto a different leaf after navigation still belongs to it. The latest `seed` starts a thread; later `turn` and `handoff` records extend it; `cleared` ends it. An unknown `v` is ignored (thread shown as unavailable). A fork inherits the thread only if its copied entries contain the seed.
- **Bridge hydration:** at `session_start` (including `/reload` and resume), the controller rebuilds its thread from the session entries, and only then reports `capabilities.btw`. The server forwards nothing before that, so the first question after a restart continues the same thread.
- **Flush limit:** a session with no messages has no file yet (pi 1.7.0 writes the `.jsonl` at the first user or assistant message), so a thread started there (with an empty copy) survives browser reload and reconnect but not a pi restart.
- Rejected: **bridge memory only** (user requires surviving a pi restart). **Server-side JSON store** (splits session data across two sources and breaks session export and forks).

### D4. Seed: pi's own context projection, serialized and bounded

- Source: `ctx.sessionManager.buildSessionContext().messages`, the projection pi sends to the model, so compaction summaries, `context_edit` removals and `custom_message` context entries are reflected exactly as the main agent sees them (pi `dist/core/session-manager.js:198-278`).
- Format: a flattened, role-labelled transcript (`User:` / `Assistant:` text; custom context messages as `Context (<customType>):`; tool calls summarized as `[tool <name>: <first line of args>]`, results as `[result: <first 200 chars>]`). Provider-independent, so no historical `tool_use` blocks are ever sent. The spike (task 1) only measures cost and cache behaviour.
- In-progress main turn: `mainTurnInProgress` is set from the bridge's own streaming state (agent streaming at copy time), not from the branch tail. Any trailing assistant message whose tool calls lack results is dropped from the copy.
- Size bound: system prompt + seed + thread + question + answer reserve must fit the model's context window. Reserve = the model's `maxTokens`, capped at 8192; sizes are estimated as characters / 4 (pi's own estimate). The oldest seed lines are dropped first and `truncated` is set. If the thread alone (without any seed) cannot fit, the question is refused with "thread too long; start a new thread", and no model request is made.

### D5. Staleness is shown, never auto-healed

- "Turns since the copy" = main-session user messages after `copiedAtEntryId` on the active branch, compared with `copiedUserTurns`. If `copiedAtEntryId` is not on the active branch, the surface shows "copy is from another branch" instead of a count.
- "Re-sync" = `/btw:new` with no question: the current thread is cleared and the next question takes a fresh copy. No summary is carried, so re-sync makes no model call.

### D6. Hand-off: a persisted marker, the thread continues

- Two steps, so the browser always previews the exact text and the delivery mode:
  1. `handoff_prepare { mode, instructions? }` → the bridge builds the payload (`inject`: the exchanges since the last hand-off as `User:`/`Assistant:` blocks under a heading; `summarize`: one no-tools completion over those exchanges) and returns a draft `{ handoffId, text, upToTurnId, delivery }` in `btw_state`. A summary completion counts as the in-flight turn (D8).
  2. `handoff_confirm { handoffId }` → the bridge delivers exactly the drafted text, if the thread has not changed since (`upToTurnId` is still the latest turn); otherwise it refuses with "thread changed, review again".
- Delivery uses the **dashboard follow-up path** with `deliverAs: "followUp"`: if the agent is streaming **or** `bridgeFollowUp` already holds entries, the text is appended to that buffer (Queue lane, FIFO order kept); otherwise it is sent with `pi.sendUserMessage(text, { deliverAs: "followUp" })`. A full buffer refuses with a visible notice.
- After delivery the bridge appends a `handoff` record. **The thread is not cleared.** The exchanges up to `upToTurnId` show a "Sent to main" marker; the user keeps asking, or clears or starts a new thread themselves. Nothing is lost if pi later rejects or the user removes the queued text, and sending again is visible (the marker shows what was already sent).
- REST and other non-browser `/btw:inject` / `/btw:summarize` do prepare and confirm in one call, with no preview.

### D7. UI placement: a composer-dock lane (option A, accepted)

Decision (mock `mockups/2026-12-05-btw-side-thread`, accepted 2026-12-05): the side thread lives in a new composer-dock lane `btw` ("Side thread"). The lane header shows the status (`N exchanges · answering…`) and a `Stop answer` action. The expanded lane body holds the copy marker, notices, transcript and the thread's own composer.

Consequences:
- `DockLaneKey` gains `"btw"` and `DOCK_LANE_ORDER` places it after `queue` (next to the related hand-off target). A lane with no thread is hidden; it appears after the first `/btw`.
- **The lane body must keep the thread composer visible.** The mock showed the dock's height cap clipping it. Only the transcript scrolls; the composer and notices stay pinned. The `btw` lane body may use a taller cap than other lanes (bounded by the chat column height minus the main composer).
- Opening the `btw` lane follows the existing one-open-lane accordion. Starting `/btw` from the main composer opens the lane.
- Compact or phone column: the lane becomes a chip, and the existing dock sheet shows the thread at full height.
- Rejected: **B** (editor-pane tab only), because nothing shows status while the pane is closed. **C** (lane plus pane tab), because two surfaces must stay in sync and long threads are rare for side questions.

Constraints the surface satisfies:
- **The side-thread composer is separate from the main composer.** The main composer's Steer/Queue control never gains an "aside" mode. `/btw …` typed in the main composer is accepted as a shortcut and confirmed with "→ sent to side thread".
- The surface always shows: the copy marker (D4), the staleness indicator (D5), its own Stop control placed apart from the main Abort, the hand-off preview (D6), and the streaming, aborted and error states.
- Accessibility: see D8 (live regions). `Alt+/` toggles focus between the main composer and the side-thread composer, and focus returns to its origin on close.
- Mobile: the surface is reachable from the composer area and opens full-height with the main chat one gesture away.

This adds a `composer-dock` delta to this change; `split-editor-workspace` is untouched.

### D8. Concurrency and multiple browsers

- At most one model call in flight per session thread (a question or a summary draft). An `ask`, `new`, `handoff_prepare` or `handoff_confirm` while one runs is refused with `btw_state.busy`; `clear` stops the running turn, then clears; an inject with no exchanges since the last hand-off is refused ("nothing new to send"); `abort` stops it (a stopped summary produces no draft). The lane composer is disabled meanwhile.
- **Authoritative in-flight snapshot:** the bridge keeps the in-flight `{ turnId, question, partial, seq }` and sends it inside `btw_state` when the turn starts and on every (re)connect, so a browser or server that missed deltas during a disconnect resynchronizes from the bridge, not from a server cache.
- If the bridge disconnects mid-answer and does not reconnect within 10 s, the server marks the in-flight turn "interrupted" for browsers and keeps the last saved state.
- The server keeps the latest `btw_state` and applies deltas after it, so a late-subscribing browser renders mid-stream. Deltas carry `turnId` and `seq`; deltas with `seq` at or below the snapshot's are dropped.
- `abort` stops only the side-thread turn; the main Abort never touches it.
- Accessibility: the dock's single live region announces only "side thread answering" / "answer ready" (no streamed text). The transcript itself is not a live region while streaming; the completed answer is announced once.

## Risks / Trade-offs

- [Cost: every question resends the whole seed, and `tools: []` plus the different system prompt mean no cache hit on the main session's prefix] → show an approximate token count in the lane; the spike (task 1) measures real numbers. Identical cached prefixes across a thread's own turns are still possible.
  - Spike (task 1.1, pi 1.7.0, `ctx.modelRegistry.streamSimple`, `tools: []`, seed 200 209 chars ≈ 50k tokens, two thread turns + one abort per model):

    | Model | Turn 1 input / cacheRead / cacheWrite | Turn 2 input / cacheRead / cacheWrite | First delta t1 / t2 | Abort at 300 ms |
    |---|---|---|---|---|
    | `anthropic/claude-haiku-4-5` | 3 / 0 / 61 754 | 3 / 61 754 / 29 | 1 500 / 692 ms | `stopReason: aborted` |
    | `openai-codex/gpt-6.2-astra` | 52 494 / 0 / 0 | 52 524 / 0 / 0 | 3 106 / 2 218 ms | `stopReason: aborted` |
    | `faux/faux-1` (extension-registered provider) | 50 118 (estimate) | 50 139 (estimate) | 63 / 62 ms | n/a (finished before the abort) |

  - Anthropic: pi's provider marks the prefix cacheable, so turn 2 of a thread reads the whole seed from cache (≈ 10% input price); turn 1 pays a cache write. OpenAI (codex): no cached tokens reported across the two turns, so every question pays the full seed. Deltas stream on all three; `AbortSignal` stops real providers mid-request. Concurrent main-session streaming in the same process is covered by e2e F17, not by this spike.
- [Persisted format becomes a compatibility surface] → versioned payload `v: 1` defined in D3; unknown versions ignored.
- [A thread started in a session with no messages does not survive a pi restart] → documented (D3).
- [Rollback or an older dashboard renders `dashboard.btw` entries as generic custom cards in the chat; the `seed` card holds the flattened main transcript, including tool-argument and result summaries] → accepted and documented: never LLM context, and the same content is already in that session's main chat.
- [Hand-off text may carry secrets from the copy] → explicit, previewed hand-off only.
- [Main session ends or the bridge disconnects mid-turn] → partial answer saved as `stopped` if the bridge is alive; otherwise lost, and the thread shows the last saved state.
- [A hand-off can be sent twice] → the "Sent to main" marker shows what was already sent; inject sends only exchanges after the last hand-off by default.
- [New bridge with an old server (bridge reloaded before the server restarts)] → an old server never sends `btw_command`; a `/btw` `send_prompt` reaches step 8b, and the bridge answers with `command_feedback` as well as `btw_state` (which the old server ignores), so the user is told the side thread needs the updated dashboard.

## Migration Plan

- Additive: new protocol messages, a capability flag, a core-reserved custom entry type and a new dock lane.
- Version skew: an old bridge reports no `btw` capability, so the server refuses `/btw` (D2) and the client hides the lane. An old client sends `/btw` as plain `send_prompt`, which the server gate or the new bridge step 8b handles.
- Rollback: remove the controller, gate and lane. Saved `dashboard.btw` entries stay in session files. They never enter LLM context, but an older dashboard shows them as generic custom cards (see Risks).

## Open Questions

- Exact token-estimate display (per question vs running total).
