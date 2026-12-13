# Test Plan — add-review-rows-to-question-stack

Stage: design   Generated: 2026-12-12

No clarifications needed: every Triple resolved from the spec deltas, design D1–D5 and existing
constants (`ARRIVE_MS` = 600 ms in `QuestionStack.tsx`, 5-row cap, 60vh / 80vh bounds).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | session-card-status: Unread carries its reason and time | decision-table | L1 | automated | `classifyUnreadReason` inputs: (a) `agent_end` `{messages:[…,{role:"assistant",stopReason:"error"},{role:"toolResult"}]}`; (b) `agent_end` `{error:"boom"}`; (c) `agent_end` last assistant `stopReason:"stop"`; (d) `prompt_request`, payload `undefined`, `after.currentTool:"ask_user"`; (e) `agent_end` payload `"x"` (non-object); (f) `agent_end` with no assistant entry | call the classifier | (a) `crash` (b) `crash` (c) `turn_end` (d) `input` (e) `turn_end`, no throw (f) `turn_end` |
| E2 | event-wiring: Unread trigger site (edge) | state-transition | L1 | automated | session `A` `unread:false`, not viewed, `status:"streaming"` | `agent_end` makes it `idle` | exactly one `session_updated` broadcast `{unread:true, unreadReason:"turn_end", unreadAt:<stamp ms>}`; `fanout` once with `unreadEdge:true` |
| E3 | event-wiring: already-unread refresh | state-transition | L1 | automated | `A` `unread:true, unreadReason:"input", unreadAt:T0`, not viewed | next turn ends at `T1 > T0` | one broadcast `{unreadReason:"turn_end", unreadAt:T1}` with NO `unread` key; `fanout` once with `unreadEdge:false` |
| E4 | event-wiring: viewed gate | state-transition | L1 | automated | `A` viewed by one socket | turn ends | no `unread`/`unreadReason`/`unreadAt` change, zero broadcasts, `fanout` not called |
| E5 | session-card-status: Survives a restart | state-transition | L1 | automated | `A` `{unread:true, unreadReason:"crash", unreadAt:1765533600000}` saved via `sessionToMeta` | scanner restore | restored session has identical three fields |
| E6 | session-card-status: Survives a bridge re-register | state-transition | L1 | automated | `A` unread with reason/time in the manager | `register()` for the same id (bridge reconnect) | in-memory session and the saved meta still carry `unread:true` and the same reason/time |
| E7 | session-card-status: Shed update is reconciled | decision-table | L1 | automated | backpressured socket missed a `session_updated`; server session (a) `unread:true, reason, at` (b) `unread` undefined | reconcile frame built | (a) frame has `unread:true`, `unreadReason`, `unreadAt` (b) frame has `unread:false` and no reason/time keys |
| E8 | pending-question-stack: Unread sessions are listed (predicate) | decision-table | L1 | automated | one session per row, all `unread:true` unless stated: idle ✓; hidden ✗; ended ✗; read ✗; streaming ✗; resuming ✗; compacting ✗; in `retrySessionIds` with `errorSessionIds` too ✗; `currentTool:"ask_user"` ✗; `awaitingFileAccess:true` ✗; `currentTool:"Read"` ✗; id in question rows ✗; notice-only read session ✗ | `deriveReviewEntries(...)` | output contains exactly the ✓ ids |
| E9 | Review entries show name, reason and age | decision-table | L1 | automated | entries: unnamed sessions same cwd, `firstMessage` "Fix cart flake" / "Bump biome"; reasons `turn_end`, `crash`, `input`, absent; times: `unreadAt` set / only `lastSettledAt` / none | derive | labels equal `getSessionDisplayName` ("Fix cart flake", "Bump biome"); reasons map turn_end/crash/input/turn_end; time = `unreadAt` → `lastSettledAt` → undefined |
| E10 | Unread sessions listed: order + cap | BVA | L1 | automated | review entry counts 0, 5, 6, 7 with distinct `unreadAt` | open panel | 0 → section absent; 5 → 5 rows, no "+N more"; 6 → 5 rows + "+1 more"; 7 → 5 newest + "+2 more", expanding shows 7 |
| E11 | A later trigger moves an entry to the top | state-transition | L1 | automated | entries `A` (`unreadAt` now−10 min), `B` (now−2 min) | `A` gets `unreadAt` = now | `A` rendered first, age text "0s ago"…"<1m" |
| E12 | pill split counts | decision-table | L1 | automated | (q, r) = (0,0), (2,0), (0,3), (2,5) | render stack | (0,0) nothing rendered; (2,0) only question segment "2"; (0,3) only review segment "3"; (2,5) both, accessible name states "2 open questions, 5 to review" |
| E13 | A questioned session is not listed twice | decision-table | L1 | automated | unread session `Q` with a question row | open panel | `Q` row in "Needs you", zero `review-row-Q` |
| E14 | Review entries: no preview, reason not colour-only | decision-table | L1 | automated | `crash` and `turn_end` entries | render panel | each row has an icon AND text label; crash label uses `--severity-error-fg`; no `question-preview` element in review rows; no dismiss button |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | pill announces arrivals (live) | state-transition | L1 | automated | stack loaded; loaded visible idle session `A` read | `session_updated {unread:true, unreadReason:"turn_end", unreadAt}` through `useMessageHandler` | pill gets class `arrive` once, removed after 600 ms; a second unrelated re-render within 600 ms does not leave `arrive` stuck |
| F2 | Loads never ring | state-transition | L1 | automated | (a) first `sessions_snapshot` with 3 unread sessions; (b) server switch to a server with 2 unread + 1 question; (c) paged-in ended/ lookup rows unread | each load | `arrive` never applied; question store re-baselined on switch |
| F3 | An unlisted session never rings | decision-table | L1 | automated | live unread updates for: hidden session; session not loaded in the map; session with a question row; streaming session | each update | no `arrive`, review count unchanged |
| F4 | A late-listed arrival still rings | state-transition | L1 | automated | live unread edge for `A` while `A` in `retrySessionIds` | `A` leaves `retrySessionIds` while unread | `arrive` plays exactly once, after the retry ends |
| F5 | arrival edge check is StrictMode-safe | state-transition | L1 | automated | `useMessageHandler` under `<StrictMode>` | one `session_updated {unread:true}` | `reviewArrivals` holds one pending entry for the id (not two) |
| F6 | Panel holds both sections in one scroll area | state-transition | L1 | automated | open panel with 1 question + 2 review entries | the question row is removed (answered) | panel stays open with only "To review"; removing the last review entry then closes it and returns focus to the pill |
| F7 | Panel bounded scroll | BVA | L1 | automated | 8 questions + 9 review entries | expand both "+N more" | a single scroll container with `max-height: 60vh` holds both sections (mobile: inside the 80vh sheet); all 17 rows present in it |
| F8 | Opening a reviewed session clears its entry | state-transition | L1 | automated | review entry for `A` | click `review-row-A` | panel closes; `onOpenSession("A")` called once; after `A` updates to `unread:false` the row and count disappear |
| F9 | Mobile bottom sheet | state-transition | L1 | automated | mobile tier, 1 question + 2 review entries | activate pill | sheet lists "Needs you" then "To review"; review rows `min-h-[44px]` |
| F10 | Viewed from the card or another device | state-convergence | L3 | automated | two browser contexts on the harness; faux session finishes a turn while neither views it | browser 1 opens the session from its card | browser 2's "To review" row for it disappears (≤ 1 s p95 convergence, existing removal budget) |
| F11 | split pill + rows look right across palettes | visual/subjective | — | manual-only | split pill and panel in Base dark/light and one non-base palette | human compares to the accepted mock | [judgment: matches mock, no visual clash between purple and cyan segments] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Unread from before the upgrade (compat) | fault-injection (missing data) | L1 | automated | restored meta with `unread:true` and no `unreadReason`/`unreadAt`/`lastSettledAt`/`lastActivityAt` | derive + render | listed as "Turn finished", no age text, no "NaN" anywhere |
| X2 | old client / new server compat | fault-injection (unknown fields) | L1 | automated | `session_updated` carrying only `{unreadReason, unreadAt}` for a session the client lacks | `useMessageHandler` handles it | no new session row created, no throw, `reviewArrivals` unchanged |
| X3 | Crashed seen from another browser | fault-injection (no subscription) | L3 | automated | faux session whose turn ends with an assistant `stopReason:"error"`; browser never opened it | open the stack panel | row shows "Crashed" marker |

---

## Coverage summary

- Requirements covered: 9/9 (pending-question-stack ×6 incl. MODIFIED, session-card-status ×1, event-wiring ×1, plus compat from Migration Plan)
- Scenarios by class: edge 14 · perf 0 · frontend 11 · error 3
- Scenarios by level: L1 25 · L2 0 · L3 2 · manual 1
- Scenarios by disposition: automated 27 · manual-only 1

## New infra needed

- none (L3 reuses the faux provider harness of `tests/e2e/faux-ask.spec.ts`; client component tests are
  `.test.tsx` under the L1 vitest tier, like the existing `QuestionStack.test.tsx`).
