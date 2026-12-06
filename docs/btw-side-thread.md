# `/btw` side thread

Dashboard-native parallel chat. Ask about the session while main agent works. Never enters main agent LLM context until user hands off.

Spec: `openspec/changes/add-btw-side-thread/`. Shared types + parser: `packages/shared/src/btw.ts` (`parseBtwCommand`, `BTW_ENTRY_TYPE`).

## Commands

Type in main composer, or in the thread's own composer.

| Command | Effect |
|---------|--------|
| `/btw <question>` | Start thread, or continue it. |
| `/btw` (bare) | Open "Side thread" lane. No message sent. |
| `/btw:new [question]` | Discard thread. Next question takes fresh context copy. No question → re-sync only, no model call. |
| `/btw:clear` | End thread. Stops running answer first. |
| `/btw:inject [instructions]` | Hand off exchanges since last hand-off to main agent, verbatim. Preview first. |
| `/btw:summarize [instructions]` | Hand off one-call summary of those exchanges. Preview first. |
| Stop answer | Lane header button. Aborts side answer only. Main Abort never touches thread. |
| `Alt+/` | Toggle focus main composer ⇄ side-thread composer. Focus returns to origin on close. |

- Unknown or empty subcommand (`/btw:foo`, `/btw:`) → refused.
- `/btw` with image attached → refused. Thread text-only.
- Multi-line question OK.
- Autocomplete lists `/btw` + subcommands. `btw:*` names from third-party `pi-btw` hidden from list.
- `/btw …` typed in main composer → confirmed with "→ sent to side thread". Main composer Steer/Queue never gets "aside" mode.

## Model behavior

- No tools. Pure chat over copied context.
- Model = session's current model. Credentials + extension-registered providers via pi model registry. No agent session created. No extension/skill/context-file runs.
- One streamed completion per question.
- One turn at a time per session. `ask`/`new`/hand-off while answer runs → refused "busy". Lane composer disabled meanwhile.
- Context copy taken **once**, at thread start. Not refreshed per question.
  - Source: pi's own context projection (`buildSessionContext`). Compaction respected. `context_edit` removals respected.
  - Flattened role-labelled transcript. Tool calls summarized, results cut to first 200 chars.
  - Main turn running at copy time → flagged `mainTurnInProgress`. Unfinished trailing tool call dropped.
  - Too big for window → oldest lines dropped first. Lane shows truncated marker.
  - Thread alone too big → "thread too long; start a new thread". No model request.
- Staleness: lane shows "N turns since copy" (main user messages after copy point). Copy point off active branch → "copy is from another branch".
- **Re-sync** = `/btw:new` with no question. Clears thread. Next question copies fresh.
- Cost: every question resends whole copy. No prefix-cache hit vs main session (no tools, other system prompt). Lane shows approximate token count.

## UI

Composer-dock lane `btw` ("Side thread"). Order: after Queue lane. Hidden until first `/btw`.

- Header: `N exchanges · answering…` + Stop answer.
- Body: copy marker, staleness + Re-sync, notices, transcript, hand-off preview, own composer.
- Only transcript scrolls. Composer + notices stay pinned. Lane may use taller cap than other lanes.
- One-open-lane accordion. Starting `/btw` opens lane.
- Compact/phone: lane becomes chip. Dock sheet shows thread full height.
- Live region announces only "side thread answering" / "answer ready". Streamed text not announced. Finished answer announced once.
- Every browser subscribed to session sees same thread + same live stream. Late subscriber renders mid-stream.

## Persistence

```mermaid
flowchart LR
  Q[question/answer] --> B[bridge controller]
  B -->|pi.appendEntry| F[(session .jsonl<br/>dashboard.btw)]
  B -->|btw_state / btw_delta| S[server]
  S --> BR[browsers]
  F -->|session_start hydrate| B
```

- Stored as hidden custom entries, `customType` `dashboard.btw`. Core-reserved. Plugins may not declare `dashboard.*` in `replayEntryTypes`.
- Not LLM context (`appendEntry`, not `sendMessage`). Never rendered as main-chat rows, live or on replay.
- Payload v1 records: `seed`, `turn`, `handoff`, `cleared`. Fields: `v`, `threadId`, `kind`, `at` + per-kind. Unknown `v` ignored → thread shown unavailable.
- Session-scoped, not branch-scoped. Main-session tree navigation never hides thread. Fork inherits thread only if copied entries contain the seed.
- Survives: browser reload, WS reconnect, bridge `/reload`, pi restart.
- **Empty-session limit:** pi writes `.jsonl` at first user/assistant message. Thread started before that survives reload + reconnect, **not** pi restart.
- Bridge hydrates thread at `session_start`, then reports capability. First question after restart continues same thread.
- Bridge keeps authoritative in-flight `{turnId, question, partial, seq}`. Resent on (re)connect. Deltas `seq` ≤ snapshot dropped.
- Bridge gone >10 s mid-answer → turn shown "interrupted". Last saved state kept. Bridge alive on abort → partial saved as `stopped`.

## Hand-off to main agent

```mermaid
sequenceDiagram
  participant U as Browser
  participant X as Bridge
  participant P as Main pi
  U->>X: /btw:inject | /btw:summarize
  X-->>U: draft {handoffId, text, upToTurnId, delivery}
  U->>U: preview exact text + mode
  U->>X: handoff_confirm {handoffId}
  X->>P: followUp (queued if agent busy)
  X-->>U: "Sent to main" marker
```

- Two steps: prepare → confirm. Browser always previews exact text.
- `inject`: exchanges since last hand-off as `User:`/`Assistant:` blocks. `summarize`: one no-tools completion over them. Summary counts as in-flight turn.
- Nothing new since last hand-off → "nothing new to send".
- Confirm refused "thread changed, review again" if newer turn exists since draft.
- Delivery on dashboard follow-up path:
  - Agent streaming, or bridge follow-up buffer non-empty → text queued in Queue lane (FIFO, editable, removable).
  - Idle → `pi.sendUserMessage(text, {deliverAs: "followUp"})`.
  - Buffer full → visible notice, not sent.
- Thread **kept**. Sent exchanges get persisted "Sent to main" marker (`handoff` record, `delivery: queued | sent`). User clears or starts new thread themselves.
- Hand-off text may contain secrets from copy. Preview is the guard.
- Non-browser origins (REST prompt endpoint, plugin sends, initial prompts): `/btw:inject|summarize` prepare + confirm in one call. **No preview.**
- Browser `send_prompt` carrying `/btw:inject|summarize` (old client) → refused "update the dashboard".

## Unsupported sessions

Refused before any LLM, "side thread unavailable":
- ACP-backed sessions
- bridge-less sessions
- team-confined (agent-team) sessions
- older bridge (no `capabilities.btw`)

Gate = server `piGateway.sendToSession`. Covers browser, REST, plugin, initial prompts. Lane hidden/disabled with explanation.

REST bare `/btw` → feedback "side thread opens in the dashboard". No model request.

## Routing notes

- Bridge only intercepts dashboard input. Terminal `/btw` untouched.
- Bridge step 8b in `command-handler.ts`: raw text checked before multi-line passthrough, extension dispatch, steer/follow-up buffering.
- Model-calling ops (`ask`, `new` with question, summary prepare) + confirms draw from bridge turn-starting prompt allowance.
- Follow-up edited in Queue lane into `/btw …` text → delivered to main agent as plain text. Not gated.
- New bridge + old server: bridge answers `command_feedback` "needs updated dashboard".

## Rollback / downgrade

- Saved `dashboard.btw` entries stay in `.jsonl`. Never LLM context.
- Older dashboard renders them as generic custom cards in chat. `seed` card holds flattened main transcript (incl. tool arg/result summaries). Same content already in main chat.

See change: add-btw-side-thread.
