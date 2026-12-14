# Proposal

## Why

With many sessions running, the header question stack (the notification center)
only surfaces sessions that are blocked on a question. Sessions that finished a
turn or crashed while nobody was watching (the cyan `unread` / "To review" state)
are only visible by scanning the board. The server already keeps a global,
persisted `session.unread` bit for exactly this moment, so the stack can list
those sessions too: one place for everything that wants the user's attention.

## What Changes

- The question stack panel gains a second section, **"To review"**, below the
  existing **"Needs you"** section. It lists loaded, non-hidden, non-ended
  sessions that are unread and settled (not working, retrying, resuming,
  compacting, running a tool or waiting on input, as this browser's card shows
  them), and have no open question.
- Each review row shows the session's board display name, the attached change
  name when present, a reason ("Turn finished", red "Crashed", or "Prompt
  closed") and the time since its latest attention event. No message preview.
- The header pill becomes one pill split into two counts `[? questions | o review]`.
  A zero segment is not rendered; the pill renders when either count is above zero.
- The arrival ring plays for a new question or for a session that becomes unread
  live (never for the initial load, a server switch or paging in sessions).
- Activating a review row opens the session (same reveal path as a visible
  question). Opening the session — from the row or its card — sends the existing
  `session_view`, which clears `unread` on every browser, so the row disappears.
  No separate dismiss / mark-read control.
- **Server (additive):** when the server stamps `unread` it also records
  `unreadReason` (`turn_end` | `crash` | `input`) and `unreadAt`, broadcasts them
  with `unread`, and persists them with the session meta. `crash` means the turn's
  last assistant message (skipping trailing tool results) ended with
  `stopReason: "error"`, the same rule the chat uses for a failed run. A later trigger while still unread refreshes reason and time
  and broadcasts them (today such a trigger broadcasts nothing).
- **Server fixes the feature depends on:** a bridge re-register keeps `unread`,
  `unreadReason` and `unreadAt` (today `register()` drops `unread`); the
  backpressure reconcile frame carries the three fields; the client resets the
  question store on a server switch so the new server's questions don't ring.
- Mockup: mockups/2026-12-12-review-rows-question-stack (in this change; accepted)

## Non-goals

- No preview of the agent's last message on review rows.
- No per-row dismiss, "mark read" or "mark all read" action; opening the session
  is the only way to clear a row.
- No new trigger that sets `unread` and no new path that clears it (`session_view`
  stays the only one); keeping `unread` across a bridge re-register restores the
  existing "unread until viewed" requirement. No change to push
  notifications (they keep their own trigger classification and cadence, even
  though push's crash check reads a `payload.error` field agents do not send —
  noted, out of scope).
- Hidden sessions and ended sessions get no review rows.
- Sessions not loaded in the browser's session list (paged-out windows) are not
  listed.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `pending-question-stack`: the stack also lists unread sessions in a "To review"
  section; the pill shows split counts, renders when either count is non-zero,
  and rings on live unread arrivals.
- `session-card-status`: the server records, broadcasts and persists the reason
  and time of the unread stamp alongside the existing `unread` bit, and keeps all
  three across a bridge re-register.
- `event-wiring`: a qualifying trigger on an already-unread session refreshes and
  broadcasts the reason and time (push fan-out unchanged).

## Discipline Skills

- `doubt-driven-review` — applied at planning (two cycles, single + cross-model).
- None of `security-hardening`, `performance-optimization`,
  `observability-instrumentation` apply: no auth/untrusted input, no new endpoint,
  two optional fields on an existing broadcast. The persisted fields are additive
  (old servers ignore them), so no irreversible step.
- `review-code` runs before commit as usual.

## Impact

- Shared: `packages/shared/src/types.ts` (`DashboardSession.unreadReason`,
  `unreadAt`), `packages/shared/src/session-meta.ts` (same, persisted).
- Server: `packages/server/src/event-wiring.ts` (`stampUnreadIfTriggered`), a new
  unread-reason classifier in `packages/server/src/session/event-status-extraction.ts`
  (reusing `extractModelTurnError` from `spawn-process/spawned-turn-log.ts`),
  `packages/server/src/session/session-to-meta.ts` and `session-scanner.ts`
  (persist / restore), `session/memory-session-manager.ts` (`register()` carry-over),
  `pairing/browser-gateway.ts` (`buildReconcileFrame`).
- Client: `packages/client/src/components/questions/QuestionStack.tsx`, a new
  derivation helper and a review-arrival signal in `packages/client/src/lib/questions/`,
  `packages/client/src/hooks/useMessageHandler.ts` (unread edge),
  `packages/client/src/App.tsx` (question-store reset on server switch),
  `packages/client/src/components/session/SessionList.tsx` (pass status flags),
  i18n keys.
- Protocol: two optional fields on `session_updated` / `sessions_snapshot`
  session objects. Backward compatible both ways (old clients ignore them; new
  clients fall back when absent). Migration: none — sessions already unread before
  the upgrade have no reason/time and render "Turn finished" with a best-effort age.
  Rollback: revert; persisted extra meta fields are ignored by the old server.
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx (describe
  the notification center's "Needs you" and "To review" sections)
- Docs: catalog (docs/user-features.md bullet for the notification center review list)
