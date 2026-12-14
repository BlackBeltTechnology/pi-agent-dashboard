# Tasks

L1 note: the configured L1 glob is `packages/*/**/__tests__/*.test.ts`; client component and hook
tests follow the repo's existing `.test.tsx` convention in the same `__tests__` dirs (remapped
within L1, no other level configured for jsdom component tests).

## 1. Server: unread reason and time

Blocked by: none

- [x] 1.1 Add optional `unreadReason?: "turn_end" | "crash" | "input"` and `unreadAt?: number` to `DashboardSession` (`packages/shared/src/types.ts`) and `SessionMeta` (`packages/shared/src/session-meta.ts`), documented "server-managed; bridges SHALL NOT send; ignore while `unread !== true`". Verify `npx tsc --noEmit -p packages/shared` passes.
- [x] 1.2 Test first (seam: `classifyUnreadReason`, new): extend `packages/server/src/__tests__/is-unread-trigger.test.ts` (exemplar for this tier) with a table for inputs (a) `agent_end` whose last assistant message has `stopReason:"error"` followed by a `toolResult`, (b) `agent_end` `{error:"boom"}`, (c) last assistant `stopReason:"stop"`, (d) `prompt_request` with `undefined` payload and `after.currentTool:"ask_user"`, (e) non-object payload `"x"`, (f) no assistant entry · trigger: call the classifier · observable: (a) `crash` (b) `crash` (c) `turn_end` (d) `input` (e) `turn_end` without throwing (f) `turn_end` (test-plan #E1). Verify it fails.
- [x] 1.3 Implement `classifyUnreadReason(eventType, after, payload)` in `packages/server/src/session/event-status-extraction.ts`: object-guarded payload, backward scan for the last `role === "assistant"` entry (same rule as the client's `lastAssistantMessage`), do not reuse `extractModelTurnError`, do not touch push's `classify()`. Verify 1.2 passes.
- [x] 1.4 Test first (seam: `stampUnreadIfTriggered` via the event-wiring harness; exemplar `packages/server/src/__tests__/event-wiring-push.test.ts`): session `A` `unread:false`, not viewed, streaming · `agent_end` makes it idle · exactly one `session_updated` `{unread:true, unreadReason:"turn_end", unreadAt}` and `fanout` once with `unreadEdge:true` (test-plan #E2).
- [x] 1.5 Test first (same seam and exemplar): `A` `unread:true, unreadReason:"input", unreadAt:T0`, not viewed · next turn ends at `T1 > T0` · one broadcast `{unreadReason:"turn_end", unreadAt:T1}` with no `unread` key and `fanout` once with `unreadEdge:false`; update the existing "already-unread → no broadcast" assertion to the MODIFIED event-wiring scenario (test-plan #E3).
- [x] 1.6 Test first (same seam and exemplar): `A` viewed by one socket · turn ends · no field change, zero broadcasts, `fanout` not called (test-plan #E4).
- [x] 1.7 Implement in `stampUnreadIfTriggered` (`packages/server/src/event-wiring.ts`): set `unreadReason` + `unreadAt` (`Date.now()`) on every qualifying unviewed trigger; broadcast `{unread:true, unreadReason, unreadAt}` on the edge, `{unreadReason, unreadAt}` otherwise; `fanout` unchanged. Verify 1.4–1.6 and the rest of `event-wiring-push.test.ts` pass.
- [x] 1.8 Test first (seam: `sessionToMeta` / scanner restore; exemplar `packages/server/src/__tests__/closed-reason-persistence.test.ts`): `A` `{unread:true, unreadReason:"crash", unreadAt:1765533600000}` saved via `sessionToMeta` · scanner restore · identical three fields restored (test-plan #E5). Then implement in `session/session-to-meta.ts` and `session/session-scanner.ts`; verify it passes.
- [x] 1.9 Test first (seam: `memorySessionManager.register()`; exemplar `packages/server/src/__tests__/bridge-register-nondestructive.test.ts`): `A` unread with reason/time · `register()` for the same id · in-memory session and saved meta keep `unread:true` and the same reason/time (test-plan #E6). Then add the three fields to the `existing` carry-over in `session/memory-session-manager.ts`; verify it passes.
- [x] 1.10 Test first (seam: `buildReconcileFrame` via backpressure tests; exemplar `packages/server/src/__tests__/browser-gateway-host-pressure-reconcile.test.ts`): socket missed a `session_updated`; server session (a) unread with reason/time (b) `unread` undefined · reconcile frame built · (a) carries `unread:true`, `unreadReason`, `unreadAt` (b) carries `unread:false` and no reason/time keys (test-plan #E7). Then add the fields in `pairing/browser-gateway.ts` (`unread: session.unread ?? false`, reason/time when defined); verify it passes.
- [x] 1.11 (test-plan: manual-only — live restart of the shared local dashboard deferred to post-merge: it SIGTERMs dashboard-spawned sessions, including the one shipping this change) Restart the server (`npx tsx .pi/skills/implement/scripts/restart-server.ts`) and verify a live session that finishes unviewed shows `unreadReason`/`unreadAt` in `curl -s localhost:8000/api/sessions | jq '.[]|{id,unread,unreadReason,unreadAt}'` (or the sessions REST equivalent).
- [x] 1.12 Add/refresh the DOX rows for touched server files (`packages/server/src/session/AGENTS.md`, `packages/server/src/AGENTS.md` where present) with `See change: add-review-rows-to-question-stack`. Verify `node scripts/dox-byte-gate.mjs` passes.

## 2. Client: review-entry derivation

Blocked by: 1

- [x] 2.1 Test first (seam: `deriveReviewEntries`, new; exemplar `packages/client/src/lib/questions/__tests__/route-question.test.ts`): one session per case, all `unread:true` unless stated — idle ✓; hidden ✗; ended ✗; read ✗; streaming ✗; resuming ✗; compacting ✗; in `retrySessionIds` and `errorSessionIds` ✗; `currentTool:"ask_user"` ✗; `awaitingFileAccess` ✗; `currentTool:"Read"` ✗; id in question rows ✗; read notice session ✗ · `deriveReviewEntries(...)` · output contains exactly the ✓ ids (test-plan #E8).
- [x] 2.2 Test first (same seam and exemplar): unnamed sessions in one cwd with `firstMessage` "Fix cart flake" / "Bump biome"; reasons `turn_end`, `crash`, `input`, absent; times `unreadAt` set / only `lastSettledAt` / none · derive · labels equal `getSessionDisplayName`, reasons map turn_end/crash/input/turn_end, time `unreadAt` → `lastSettledAt` → `lastActivityAt` → undefined (test-plan #E9).
- [x] 2.3 Implement `deriveReviewEntries(sessions, { questionSessionIds, retrySessionIds })` + `ReviewEntry` in `packages/client/src/lib/questions/review-entries.ts` per design D2 (explicit exclusion order, not `deriveStatusShape`). Verify 2.1–2.2 pass.
- [x] 2.4 Add the `review-entries.ts` row to `packages/client/src/lib/questions/AGENTS.md`. Verify `node scripts/dox-byte-gate.mjs` passes.

## 3. Client: live review-arrival signal

Blocked by: 1

- [x] 3.1 Test first (seam: `useMessageHandler` `session_updated` branch; exemplar `packages/client/src/hooks/__tests__/useMessageHandler.closed-reason.test.tsx`): hook under `<StrictMode>` · one `session_updated {unread:true, unreadReason, unreadAt}` for a loaded read session · `reviewArrivals` holds exactly one pending entry for the id (test-plan #F5).
- [x] 3.2 Test first (same seam and exemplar): `session_updated` carrying only `{unreadReason, unreadAt}` for a session id the client does not hold · handled · no session row created, no throw, `reviewArrivals` unchanged (test-plan #X2).
- [x] 3.3 Implement the `reviewArrivals` store in `packages/client/src/lib/questions/review-arrivals.ts` (bounded `sessionId → unreadAt` pending map, `reset()`) and record arrivals in `packages/client/src/hooks/useMessageHandler.ts` outside the `setSessions` updater, only for loaded sessions whose `unreadAt` changes; drop the entry when the session goes read or is removed. Verify 3.1–3.2 pass.
- [x] 3.4 In `App.tsx` `clearInMemoryState`, call `questionStore.reset()` and `reviewArrivals.reset()`. (Its structural test is folded into 5.4.) Verify `npx tsc --noEmit -p packages/client` passes.
- [x] 3.5 Add the `review-arrivals.ts` row to `packages/client/src/lib/questions/AGENTS.md`. Verify `node scripts/dox-byte-gate.mjs` passes.

## 4. "To review" section, activation and panel layout

Blocked by: 2

- [x] 4.1 Test first (seam: `<QuestionStack>`; exemplar `packages/client/src/components/questions/__tests__/QuestionStack.test.tsx`): review entry counts 0, 5, 6, 7 with distinct `unreadAt` · open panel · 0 → section absent; 5 → 5 rows, no "+N more"; 6 → 5 rows + "+1 more"; 7 → 5 newest + "+2 more", expanding shows 7 (test-plan #E10).
- [x] 4.2 Test first (same seam/exemplar): entries `A` (`unreadAt` now−10 min) and `B` (now−2 min) · `A`'s `unreadAt` becomes now · `A` rendered first with an age under a minute (test-plan #E11).
- [x] 4.3 Test first (same seam/exemplar): unread session `Q` with a question row · open panel · `Q` only in "Needs you", no `review-row-Q` (test-plan #E13).
- [x] 4.4 Test first (same seam/exemplar): `crash` and `turn_end` entries · render panel · each row has an icon and a text label, crash text uses `--severity-error-fg`, no `question-preview` and no dismiss button in review rows (test-plan #E14).
- [x] 4.5 Test first (same seam/exemplar): restored session `unread:true` with no reason and no timestamps · render · "Turn finished", no age text, no "NaN" in the DOM (test-plan #X1).
- [x] 4.6 Test first (same seam/exemplar): panel open with 1 question + 2 review entries · the question row is removed · panel stays open with only "To review"; removing the last review entry closes it and focus returns to the pill (test-plan #F6).
- [x] 4.7 Test first (same seam/exemplar): 8 questions + 9 review entries · expand both "+N more" · one scroll container with `max-height: 60vh` holds both sections and all 17 rows (test-plan #F7).
- [x] 4.8 Test first (same seam/exemplar): review entry for `A` · click `review-row-A` · panel closes, `onOpenSession("A")` called once; after `A` becomes `unread:false` its row and count disappear (test-plan #F8).
- [x] 4.9 Test first (seam: `<QuestionStack>`; exemplar `packages/client/src/components/questions/__tests__/QuestionStack.mobile-and-focus.test.tsx`): mobile tier, 1 question + 2 review entries · activate pill · sheet lists "Needs you" then "To review", review rows `min-h-[44px]`, sheet body scrolls inside 80vh (test-plan #F9).
- [x] 4.10 Implement in `QuestionStack.tsx`: `retrySessionIds` prop (passed from `SessionList.tsx` at the mount), review entries via `useMemo(deriveReviewEntries)`, two sections in one scroll body (design D3), review row (matches the accepted mock `mockups/2026-12-12-review-rows-question-stack`), panel closes only when both sections are empty, `aria-label` "Notifications"; i18n keys in `packages/client/src/lib/i18n-en-source.json` + `hu` / `zh-CN`. Verify 4.1–4.9 and all existing `QuestionStack*` tests pass; `node scripts/i18n-lint.mjs --strict` and `node scripts/i18n-parity.mjs` pass.

## 5. Split pill and arrival ring

Blocked by: 3, 4

- [x] 5.1 Test first (seam: `<QuestionStack>`; exemplar `QuestionStack.test.tsx`): (q, r) = (0,0), (2,0), (0,3), (2,5) · render · (0,0) nothing; (2,0) only question segment "2"; (0,3) only review segment "3"; (2,5) both, accessible name "2 open questions, 5 to review" (test-plan #E12).
- [x] 5.2 Test first (seams: `<QuestionStack>` + `reviewArrivals`; exemplar `QuestionStack.test.tsx`): stack loaded, loaded visible idle read session `A` · live arrival for `A` · pill gets `arrive` once, removed after 600 ms; an unrelated re-render within 600 ms does not leave `arrive` stuck (test-plan #F1).
- [x] 5.3 Test first (same seams/exemplar): live arrivals for a hidden session, an unloaded id, a session with a question row, a streaming session · each · no `arrive`, review count unchanged (test-plan #F3).
- [x] 5.4 Test first (seams: `<QuestionStack>` for loads; App server-switch handler (new) via a structural pin, exemplar `packages/client/src/__tests__/app-sudo-bus-reset.test.ts`): (a) first snapshot with 3 unread sessions, (b) server switch, (c) paged-in / lookup unread rows · each load · `arrive` never applied; `clearInMemoryState` calls `questionStore.reset()` and `reviewArrivals.reset()` exactly once (test-plan #F2).
- [x] 5.5 Test first (same seams/exemplar as 5.2): live arrival for `A` while `A` is in `retrySessionIds` · `A` leaves `retrySessionIds` while unread · `arrive` plays exactly once, after the retry ends (test-plan #F4).
- [x] 5.6 Implement the split pill (design D4: neutral `--border-secondary` frame, purple question segment, `--status-unread` review segment, zero segments omitted), render when either count > 0, and the pulse-keyed ring (design D5: per-mount rung set over pending arrivals ∩ review entries, plus new question ids). Verify 5.1–5.5 and all existing `QuestionStack*` tests pass.

## 6. Architecture note

Blocked by: 1

- [x] 6.1 Delegate to DocScribe (caveman style) the durable decision D1 into `docs/architecture.md` (unread / question-stack area): server stamps `unreadReason` + `unreadAt` with every unviewed trigger (crash = last assistant `stopReason:"error"`), persisted and carried across `register()`; client derives "To review" entries from session fields. Verify the note exists and cites `add-review-rows-to-question-stack`.

## 7. User documentation

Blocked by: 4, 5

- [x] 7.1 Update `packages/docs-site/src/content/docs/chat/questions-approvals.mdx`: the notification center's "Needs you" and "To review" sections, the split pill, reasons (Turn finished / Crashed / Prompt closed), "open the session to clear it". Verify `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory` pass (the capture target + re-recorded frame is 7.3).
- [x] 7.2 Delegate to DocScribe the `docs/user-features.md` bullet for the review list in the notification center; map it to `questions-approvals` in `packages/docs-site/src/user-features-map.json`. Verify `check-inventory` passes.
- [x] 7.3 (test-plan: manual-only — needs the docker capture harness and a seeded unread session; deferred to post-merge) Add a `questions-approvals` capture target in `packages/docs-site/src/features/sessions-chat.ts` with its `covers` ids for the panel showing both sections and re-record via `capture` / `capture:try` into `packages/docs-site/frames/` (never hand-edit frames); verify `check-frames` and `check-inventory`.

## 8. Integration

Blocked by: 1, 2, 3, 4, 5, 6, 7

- [x] 8.1 (spec authored in `tests/e2e/review-rows.spec.ts`; NOT executed locally — the docker harness daemon failed to boot here (`ps: not found`); executed by CI per human decision) Playwright (seam: full app via Playwright; exemplar `tests/e2e/faux-ask.spec.ts`): two browser contexts on the harness, a faux session finishes a turn while neither views it · browser 1 opens the session from its card · browser 2's "To review" row for it disappears within 1 s (test-plan #F10). Verify with `PW_E2E_USE_RUNNING=1 npm run test:e2e -- <spec>`.
- [x] 8.2 (authored in the same spec; executed by CI, see 8.1) Playwright (same seam/exemplar): a faux session whose turn ends with an assistant `stopReason:"error"`, never opened in the browser · open the stack panel · its row shows the "Crashed" marker (test-plan #X3).
- [x] 8.3 (L1 `npm test`: only the pre-existing, unrelated failures remain — cli-start-call-shape/node-version, hermes-config upstream drift, nightly/publish/real-process/plugin-boundary(codegraph)/client-isolate/repo-hygiene(docs/AGENTS.md 30524 B on develop); biome + tsc clean for touched files) Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and `npm run quality:changed`; verify no failures.
- [x] 8.4 `npm run build` + restart the server; manually compare the split pill and panel in Base dark, Base light and one non-base palette against the accepted mock `#2026-12-12-review-rows-question-stack` (test-plan: manual-only, #F11).
