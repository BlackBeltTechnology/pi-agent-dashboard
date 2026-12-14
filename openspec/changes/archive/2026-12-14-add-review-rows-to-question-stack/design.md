# Design

## Context

- `QuestionStack` (`packages/client/src/components/questions/QuestionStack.tsx`) renders the header
  pill + panel from `useQuestionStack()` (server-pushed `questions_update`, deduplicated by
  `question-store.ts:36`). Mounted at `packages/client/src/components/session/SessionList.tsx:2991`
  with `sessions` and `onOpenSession = openQuestionSession` (`SessionList.tsx:1679`).
- `unread` is stamped in `stampUnreadIfTriggered` (`packages/server/src/event-wiring.ts:896`), only on
  the edge, broadcast as `{ unread: true }`; cleared by `session_view`
  (`packages/server/src/pairing/browser-gateway.ts:2681`); persisted via
  `packages/server/src/session/session-to-meta.ts:72` / restored at `session-scanner.ts:225`.
- Push classifies its trigger in `classify()` (`packages/server/src/push/build-push-payload.ts:27`),
  but its crash check reads `payload.error`, which pi / the bridge / ACP never send on `agent_end`;
  a failed run is a terminal assistant message with `stopReason: "error"`, read by
  `extractModelTurnError` (`packages/server/src/spawn-process/spawned-turn-log.ts:89`).
- `register()` (`packages/server/src/session/memory-session-manager.ts:390`) rebuilds the session from
  an allowlist of `existing` fields that omits `unread`; the reconcile frame for shed updates
  (`packages/server/src/pairing/browser-gateway.ts:1384`) carries only status fields.
- The server switch (`packages/client/src/App.tsx:1058`) never calls `questionStore.reset()`
  (`packages/client/src/lib/questions/question-store.ts:43`).
- Client "crashed" knowledge (`errorSessionIds`, `packages/client/src/App.tsx:2158`) comes from chat
  state, which exists only for sessions this browser subscribed to; `lastSettledAt` is never
  re-broadcast after connect. Hence the server addition (proposal: What Changes).
- The board's status lanes: `classifyStatusLane` (`packages/client/src/lib/session/session-lanes.ts:37`)
  returns `null` for ended, `working` for streaming / retry / resuming / compacting, `error`,
  `needs-you`, `review` (idle + unread, or notice).
- `App.tsx:2245` passes a fresh `sessions` array on every render; a server switch empties the map
  (`App.tsx:1058`); paging and deep-link lookups merge rows in (`App.tsx:891`).

Motivation: see proposal.md - Why. Behaviour: see `specs/pending-question-stack/spec.md` and
`specs/session-card-status/spec.md`.

## Goals / Non-Goals

**Goals:** review entries for unread, settled sessions (never one this browser's card shows as
working or needing input), with a server-truth reason and time on every browser, ringing only on
live arrivals.

**Non-Goals:** a server-side attention feed / item store; changing when `unread` is set or cleared.

## Decisions

### D1 — Server records reason + time on the unread stamp; client derives entries (durable)

- **Context:** the client cannot know "crashed" or a fresh settle time for sessions it never
  subscribed to; the server classifies the trigger already (for push) at the exact stamp site.
- **Choice:** add optional `unreadReason?: "turn_end" | "crash" | "input"` and `unreadAt?: number`
  to `DashboardSession` and `SessionMeta`. A new pure `classifyUnreadReason(eventType, after,
  payload)` in `event-status-extraction.ts` returns `crash` for `agent_end` whose payload (guarded:
  non-object → not a crash) has `error`, or whose LAST ASSISTANT message — scanning backward past
  trailing non-assistant entries such as `toolResult`, the rule of the client's
  `lastAssistantMessage` / `extractAgentEndError` (`packages/client/src/lib/chat/event-reducer.ts:1507`)
  — has `stopReason: "error"`; else `input` when `after.currentTool === "ask_user"`; else `turn_end`.
  `extractModelTurnError` is NOT reused (it reads only the final array element). `stampUnreadIfTriggered` sets reason + time on EVERY qualifying, unviewed trigger and
  broadcasts once: `{ unread: true, unreadReason, unreadAt }` on the edge, `{ unreadReason,
  unreadAt }` otherwise (event-wiring delta). `fanout` and push's own `classify()` are untouched
  (non-goal). `register()` carries `unread`, `unreadReason`, `unreadAt` over from `existing`;
  `buildReconcileFrame` adds `unread: session.unread ?? false` plus `unreadReason` / `unreadAt` when
  defined (the frame's `?? null` convention: `JSON.stringify` drops `undefined`). Carrying `unread`
  across `register()` restores the existing requirement "unread stays unread until viewed"; it adds
  no trigger and no clearing path. `session_view` keeps clearing only `unread`;
  consumers ignore reason/time while `unread !== true`. The client derives entries (D2).
- **Rejected:** (a) client-only — wrong reason on other browsers, stale ages (review cycle 1);
  (b) a server question-store-style feed with snapshots/previews — previews were declined, and it
  duplicates state the session already carries; (c) clearing reason/time on view (`null` would merge,
  `useMessageHandler.ts:676`) — rejected to keep the `session_view clears unread` requirement
  untouched; the fields mean nothing while `unread` is false and are overwritten at the next stamp.
  (d) Reusing push's `classify()` — its crash branch never fires in production, and fixing it
  changes push (non-goal).

### D2 — Inclusion predicate reuses the board lane (one line each)

- Candidate: `filterSessions([s], false, false)` (not hidden), `s.unread === true`,
  `s.status !== "ended"`.
- Explicit exclusions, checked in this order (NOT via `deriveStatusShape`, whose `hasError`
  precedence would admit a retrying-with-error session): `status === "streaming"`, `resuming`,
  `compacting`, `retrySessionIds.has(id)`, `isChatRoutedAskUser(s)` (no widget-bar flag: a widget-bar
  ask stays excluded as needs-you until `currentTool` clears), any other truthy `currentTool` (the
  card renders it as working, `SessionCard.tsx:153`), session id among the question rows.
- Read notice sessions sit in the board's "To review" lane but are not unread: not listed (the
  stack lists unread sessions only).
- In a browser not subscribed to a retrying session, backoff reads as idle there — the card in that
  browser shows the same; accepted. The board lane's 3 s demotion hold (`useLaneHysteresis.ts`) is
  not applied; a row can appear up to 3 s before the card leaves "Working"; accepted.
- Reason: `s.unreadReason ?? "turn_end"`. `input` with no open question renders "Prompt closed".
- Label: `getSessionDisplayName(s)` (`packages/client/src/lib/session/session-display-name.ts:4`) —
  same as the card. Change name: `s.openspecChange ?? s.attachedProposal`.
- Time: `s.unreadAt ?? s.lastSettledAt ?? s.lastActivityAt`; none → no age shown. Sort by it desc,
  missing last.

### D3 — One panel, two sections, one scroll area

`QuestionPanel` keeps its shell; its body becomes one scroll container (`max-h-[60vh]
overflow-y-auto` desktop; inner `min-h-0 overflow-y-auto` inside the 80vh sheet on mobile). Each
section has its own 5-row cap and "+N more". Section with zero entries is omitted. The close
effect (`QuestionStack.tsx:283`) changes to "both empty". Panel `aria-label` becomes
"Notifications". Review rows call `onOpenSession(sessionId)` and close the panel (no dialog path).

### D4 — Split pill (one line)

One `<button>` with a neutral `--border-secondary` frame (the purple tint moves onto the question
segment), up to two segments: purple question segment; review segment with
`color-mix(in srgb, var(--status-unread) 10%, var(--bg-tertiary))` bg, `--text-primary` count,
`--status-unread` `mdiRadioboxMarked` icon (the "To review" lane icon). Matches the accepted mock.

### D5 — Arrival = question arrival OR live unread edge, as a pulse

`useMessageHandler`'s `session_updated` branch (OUTSIDE the `setSessions` updater, same pattern as
`useMessageHandler.ts:696`, so StrictMode does not double it) records a pending arrival
`sessionId → unreadAt` in a small `reviewArrivals` store (`packages/client/src/lib/questions/`) when
the session is LOADED (`sessionsRef.current.get(id)` exists) and the update carries an `unreadAt`
different from the loaded one — the edge AND later refreshes (a prompt answered then a turn
finished). Snapshots, paging and lookups never go through that branch. The store is a bounded map
(one entry per session; dropped when the session is read or removed; cleared on server switch).
Each `QuestionStack` mount, whenever its review entries recompute, rings for a pending
`(id, unreadAt)` it has not rung yet that is now among its entries, then marks it rung
(non-destructive per mount: `App.tsx` mounts the list twice). An arrival recorded before the
session is listable (e.g. while retrying) rings once it becomes listable. A reconcile frame that
replaces a shed edge rings too: it is a missed live event, not a load. The server switch calls
`questionStore.reset()` so the next server's first `questions_update` is a baseline. The ring
effect depends only on a pulse counter, never on the `sessions` array identity. Age = `now - unreadAt` clamped at 0 (`formatRelativeTime`
returns "0s" for <= 0) against server/client clock skew.

## Risks / Trade-offs

- [Sessions unread before the upgrade have no reason/time] → render "Turn finished" with the best
  available timestamp (spec scenario); self-heals at their next trigger or view.
- [`input` reason after a prompt closes elsewhere reads "Prompt closed", not what happened next] →
  the next trigger (turn end) refreshes the reason.
- [Extension-UI requests (`pendingUiRequests`) are not in the question stack] → such a session is
  `needs-you` only if the lane says so; otherwise it may be listed. Unverified in review; accepted.
- [Broadcast volume] → one extra `session_updated` per already-unread trigger (turn end, ask, crash):
  low frequency.
- [`isUnreadTrigger` trigger 3 reads only `payload.error`] → a crash arriving when status is not
  `streaming` (missed `agent_start`, post-reconcile) is not stamped at all — existing behaviour,
  unchanged (non-goal: when unread is set). Crashes after a streaming turn are covered.
- [Age is "since the latest trigger", not "since first unread"] → intended: a refreshed session
  has new activity worth reviewing and moves to the top.
- [`--status-unread` is not overridden per palette in `themes.ts`] → same as the shipped lane and
  card stripe; count text uses `--text-primary` for contrast. "Crashed" text uses
  `--severity-error-fg` (repo error-text convention; `--status-error` fails AA on `--bg-tertiary` in
  base light), icon keeps `--status-error`.

## Migration Plan

Additive fields; no data migration. Deploy: server restart picks up the shared/server change;
client build ships the UI. Old clients ignore the new fields; new clients fall back when absent.
Rollback: revert the change; persisted `unreadReason` / `unreadAt` in `.meta.json` are ignored by
the old scanner (it restores fields explicitly).

## Seams under test

- `classifyUnreadReason` (new, server, pure) — catches crash (`stopReason` error and `payload.error`)
  / input / turn_end; misses wiring. New so the mapping is table-tested apart from push.
- `stampUnreadIfTriggered` via the event-wiring harness (existing, `event-wiring-push.test.ts`) —
  catches edge vs refresh broadcasts, viewed gate, unchanged fan-out; misses persistence.
- `sessionToMeta` / scanner restore (existing) — catches round-trip of the two fields.
- `memorySessionManager.register()` (existing) — catches carry-over on re-register.
- `buildReconcileFrame` via the browser-gateway backpressure tests (existing) — catches the three
  fields in the reconcile frame.
- `deriveReviewEntries` (new, client, pure) — catches lane-aligned predicate, dedupe, reason,
  label, time fallback, sort; misses rendering.
- `useMessageHandler` `session_updated` → `reviewArrivals` (existing hook seam) — catches edge-only
  bump; misses the ring.
- App server-switch handler (`clearInMemoryState`, `App.tsx:1058`) (new seam) — catches the
  `questionStore.reset()` + `reviewArrivals` clear on switch; misses rendering. New because no test
  reaches the switch path today and F2(b) depends on it.
- Full app via Playwright (existing L3 harness, `tests/e2e/faux-ask.spec.ts`) — catches
  cross-browser clearing and server-truth "Crashed" on a never-opened session; misses unit edges.
- `<QuestionStack>` (existing, `QuestionStack.test.tsx`, `.mobile-and-focus.test.tsx`) — catches pill
  segments, sections, scroll area, stay-open, activation, pulse ring, mobile sheet; misses server.
