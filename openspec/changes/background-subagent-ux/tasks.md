## 1. Asking state (bridge + reducer)

- [x] 1.1 Add `subagents:question` and `subagents:answer` to `SUBAGENTS_FORWARD_DECLARATION` in `packages/subagents-plugin/src/bridge/index.ts` as `{ as: "subagent_question" | "subagent_answer", delivery: "stream", key: "agentId" }` (design D2)
- [x] 1.2 Add `subagent_question` / `subagent_answer` arms to `packages/subagents-plugin/src/client/sessionEventReducer.ts`: resolve by `data.agentId`, store `backgroundId = data.id`, set or clear `asking`, ignore a question on a terminal row (design D2)
- [x] 1.3 Clear `asking` in every terminal arm and in the reconcile/heal verdicts in `toolRowFinalizer.ts`; add `asking`, `backgroundId` and `runStartedAt` (read-only for now) to the plugin subagent state type

## 2. Quiet-row reconcile (bridge)

- [x] 2.1 In `packages/subagents-plugin/src/bridge/index.ts`, keep `lastSeen` per tracked live, non-asking background agent, fed by created/started/completed/failed/entry/delta/question/answer bus frames; seed and reset it from each snapshot answer (design D3)
- [x] 2.2 Add the 15 s `unref`'d interval with a process-global handle and a generation number; a re-initialized bridge stops the previous timer, and stale handlers do nothing (design D3)
- [x] 2.3 Publish quiet snapshots with `kind: "quiet"` in the same `scope: "registry"` slot; mark the bridge-ready snapshot `kind: "init"`; trigger one quiet reconcile on `subagents:steer` `not_alive` / `not_started` for a tracked live agent
- [x] 2.4 Extend snapshot entries with the `bg-` id and the parsed `asking` (question id + text from the ask line, `→` hint stripped, partial parse kept as asking)
- [x] 2.5 In `toolRowFinalizer.ts` `onRegistrySnapshot`, add the `kind` branch: a quiet snapshot applies only listed statuses to live rows and never derives `untracked` from absence; the client stores `backgroundId` and the question from entries
- [x] 2.6 Log one debug line per quiet reconcile `{sessionId, quietAgents, answered}` through the plugin bridge logger

## 3. Background agent row (dock)

- [x] 3.1 Create `BackgroundAgentRow` in `packages/subagents-plugin/src/client/` on `ComposerDockRow`: state icon, meta, one latest line, Stop (live + stoppable), Open with no new-window icon and disabled while queued, plus a `oneLine` prop (design D4 table)
- [x] 3.2 Use it for the background group in `SubagentDockGroup.tsx`: drop `type · N steps` for background rows (foreground unchanged), render asking rows first inside a `position: sticky; top: 0` wrapper with the lane background

## 4. AgentControl renderer

- [x] 4.1 Add a `tool-renderer` claim for `toolName: "AgentControl"` to `packages/subagents-plugin/package.json` and its component under `src/client/`
- [x] 4.2 Build the agent list per action from `toolDetails` (`wait` agents/progress, `list`, `steer`/`reply`/`cancel` results); resolve ids through `details.agents`, then `backgroundId`, then agent id or name; unresolved → minimal row (design D5)
- [x] 4.3 Scope to `toolInput.ids` / `id`; order asking → finished-in-result → running by most recent frame → older finished; hide queued rows and count them in the header
- [x] 4.4 Cap running rows at 5 (`oneLine`), with "N more running · Show all" expanding in place; header `AgentControl <action> <scope> <elapsed>` plus a per-state summary above 3 agents
- [x] 4.5 Add "Stop all running" (≥ 2 running listed) with an inline confirm, calling the existing `requestSubagentStop` for each running listed agent
- [x] 4.6 Render the plain-text fallback (tool text in preformatted form) for `messages` and for results without an agent list

## 5. Chat-entry renderers

- [x] 5.1 Add `custom-entry-renderer` claims for `subagents:mail` and `subagents:run` to `packages/subagents-plugin/package.json`
- [x] 5.2 Mail card: parse the producer 0.8.x `render()` lines with anchored regexes (asking, done/stopped/failed), drop `→` hint lines and the "answer all at once" line, header "Background subagent updates · N events", rows via `BackgroundAgentRow`, ids via `backgroundId`; React text nodes only; plain-text fallback when nothing parses (design D6)
- [x] 5.3 Run card: parse the entry JSON, render one `BackgroundAgentRow`, handle a missing status, and fall back to plain text on a parse failure

## 6. One full-screen page + renames

- [x] 6.1 Replace the `AgentToolRenderer` dialog with navigation to `/session/:sessionId/subagent/:agentId`; remove `Dialog`/`detailOpen`; reduce `inspectorOpen` to the inline expand (design D7)
- [x] 6.2 Rename `SubagentPopoutPage` → `SubagentDetailPage`, `SubagentPopoutClaim` → `SubagentDetailClaim`, `canPopout`/`onOpenPopout` → `canOpenDetail`/`onOpenDetail`, mode `"popout"` → `"page"` (keeping `"popout"` as a deprecated alias), i18n `agentPopout` → `agentOpenDetail` in every catalog
- [x] 6.3 Export the new names from `client/index.tsx`, plus `@deprecated` aliases for the old names; update the `shell-overlay-route` claim component name in `package.json`
- [x] 6.4 Regenerate `packages/client/src/generated/plugin-registry.tsx` with `scripts/generate-plugin-registry.mjs`; update `packages/dashboard-plugin-runtime/src/__tests__/shell-overlay-route-match.test.tsx`, the plugin tests, `packages/subagents-plugin/README.md`, `scripts/settings-kit-baseline.json` and `packages/kb/eval/golden.markdown-intent.json` for the new names

## 7. Test harness infra

- [x] 7.1 Bump `docker/Dockerfile` `ARG PI_DASHBOARD_SUBAGENTS_VERSION` 0.7.0 → 0.8.1 and re-run the existing subagent e2e specs (`background-subagents.spec.ts`, `subagent-queue-stop.spec.ts`) to confirm no regression
- [x] 7.2 Add faux drivers next to `[[faux:subagent-background]]`: a background child that asks a question, a parent `AgentControl wait` with ids, and a turn starting ≥ 6 background agents

## 8. Unit tests (L1)

- [x] 8.1 Test: only named agents (test-plan #E1) — `details.agents` [Audit asking, DocScribe done, Explore running] + ids [Audit, DocScribe] · render wait result · exactly 2 rows, none Explore. Exemplar: `packages/subagents-plugin/src/client/__tests__/AgentToolRenderer.test.tsx`
- [x] 8.2 Test: running cap BVA (test-plan #E2) — 1 asking + N running, N ∈ {5, 6, 22} · render · 5 rows and no "more" / 5 + "1 more running" / 5 + "17 more running"; asking row always present. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.3 Test: header summary threshold (test-plan #E3) — 3 vs 4 agents · render · no summary vs counts summary. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.4 Test: queued only counted (test-plan #E4) — 2 running + 2 queued · render · 2 rows, header "2 queued". Exemplar: `AgentToolRenderer.queue-stop.test.tsx`
- [x] 8.5 Test: row order (test-plan #E5) — finished-older, r1 (t=10), r2 (t=20), asking, finished-in-result · render · order asking, finished-in-result, r2, r1, finished-older. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.6 Test: id resolution (test-plan #E6) — steer results with a bg id in details.agents / a bg id only in backgroundId / `bg-zzz` · render · names for the first two, a minimal row titled `bg-zzz`. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.7 Test: plain-text fallback (test-plan #E7) — `messages` action; wait without `details.agents` · render · preformatted tool text, no rows. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.8 Test: Stop all visibility (test-plan #E8) — 1 vs 2 running listed · render header · hidden vs shown. Exemplar: `AgentToolRenderer.queue-stop.test.tsx`
- [x] 8.9 Test: mail event card (test-plan #E9) — 0.8.x `render()` body with question/done/failed · render claim · header "· 3 events", rows asking/tick/red in order, no "AgentControl(" or "→" in the DOM. Exemplar: `packages/web-access-plugin/src/client/__tests__/WebSearchEntryCard.test.tsx`
- [x] 8.10 Test: unparseable mail (test-plan #E10) — body "Background subagent updates:\n\nsomething else" · render · verbatim preformatted text, no rows. Exemplar: `WebSearchEntryCard.test.tsx`
- [x] 8.11 Test: untrusted mail text (test-plan #E11) — question with `<img src=x onerror=alert(1)>` and `[link](javascript:x)` · render · literal text; no `img` or `a` element from it. Exemplar: `WebSearchEntryCard.test.tsx`
- [x] 8.12 Test: run entry outcomes (test-plan #E12) — completed / stopped / failed / no status + result / no status no result / truncated JSON · render · tick+result, stop mark, red+error, tick+result, plain text, plain text. Exemplar: `WebSearchEntryCard.test.tsx`
- [x] 8.13 Test: ask-line parsing (test-plan #E13) — normal line, inner quotes, id-only garbled, garbage · bridge snapshot mapping · `{q3, "Include tests?"}` without hint; full quoted text; `{q4}` without text; asking with no id. Exemplar: `packages/subagents-plugin/src/bridge/__tests__/bridge-entry.test.ts`
- [x] 8.14 Test: row content per state (test-plan #E14) — `BackgroundAgentRow` running/asking/completed/stopped/failed/queued · render · icon/meta/latest per design D4; no `· N steps`, no `bg-` id, no new-window icon; queued Open disabled. Exemplar: `packages/subagents-plugin/src/client/__tests__/SubagentDockGroup.test.tsx`
- [x] 8.15 Test: foreground keeps steps (test-plan #E15) — started-frame-only `batch-applier-b` foreground vs background · render dock rows · foreground meta `batch-applier-b · N steps`, background has none. Exemplar: `SubagentDockGroup.test.tsx`
- [x] 8.16 Test: question then answer (test-plan #F1) — A running · apply question {bg-9f01de, q3} then answer · asking with `backgroundId` bg-9f01de, then running. Exemplar: `packages/subagents-plugin/src/client/__tests__/sessionEventReducer.test.ts`
- [x] 8.17 Test: late question ignored (test-plan #F2) — A completed · apply question · A completed, not asking. Exemplar: `sessionEventReducer.test.ts`
- [x] 8.18 Test: terminal clears asking (test-plan #F3) — A asking · apply completed / failed / untracked heal · terminal and not asking each time. Exemplar: `toolRowFinalizer.reconcile.test.ts`
- [x] 8.19 Test: replay parity (test-plan #F4) — frames created, started, question, answer, question · reduce live, replay into fresh state · deep-equal, A asking q5. Exemplar: `sessionEventReducer.test.ts`
- [x] 8.20 Test: forward declaration (test-plan #F5) — `SUBAGENTS_FORWARD_DECLARATION` · inspect + shared validator · question/answer `stream` keyed `agentId`; no idle/disposed/steer/mail/wait; valid. Exemplar: `bridge-entry.test.ts`
- [x] 8.21 Test: Show all (test-plan #F11) — 22 running · click Show all · 22 rows in place, no "more" line. Exemplar: `AgentToolRenderer.test.tsx`
- [x] 8.22 Test: Stop all confirm (test-plan #F12) — 3 running + 1 asking + 1 finished · Stop all → Cancel, then Stop all → Stop all · 0 stop requests, then exactly 3 `requestSubagentStop` calls. Exemplar: `AgentToolRenderer.queue-stop.test.tsx`
- [x] 8.23 Test: renames and aliases (test-plan #F13) — plugin exports · import new and deprecated names, render mode "popout" and "page" · aliases identical, same page layout. Exemplar: `packages/subagents-plugin/src/client/__tests__/SubagentPopoutPage.test.tsx`
- [x] 8.24 Test: App.tsx import ban (test-plan #F14) — `packages/client/src/App.tsx` · static-analysis test with `SubagentDetailPage`/`SubagentDetailClaim` added · no import of old or new names. Exemplar: the existing url-routing static-analysis test for `SubagentPopoutPage` (locate with `rg -l SubagentPopoutPage packages/client/src`)
- [x] 8.25 Test: quiet threshold (test-plan #X1) — live A, no frames, fake timers · advance to 29 s then to the first check ≥ 30 s · 0 queries before, exactly 1 after. Exemplar: `bridge-entry.test.ts`
- [x] 8.26 Test: streaming agent not quiet (test-plan #X2) — delta every 5 s · advance 120 s · 0 queries. Exemplar: `bridge-entry.test.ts`
- [x] 8.27 Test: load bound (test-plan #X3) — A silent 300 s, answers list A running · advance 300 s · ≤ 10 queries. Exemplar: `bridge-entry.test.ts`
- [x] 8.28 Test: quiet snapshot never ends by absence (test-plan #X4) — A, B running · quiet snapshot empty, then listing only B · both stay running; an init empty snapshot still ends both untracked. Exemplar: `toolRowFinalizer.reconcile.test.ts`
- [x] 8.29 Test: quiet snapshot listed status (test-plan #X5) — A running · quiet snapshot lists A completed · A completed, leaves the lane. Exemplar: `toolRowFinalizer.reconcile.test.ts`
- [x] 8.30 Test: no live agents (test-plan #X6) — none tracked · advance 120 s · no interval, no query. Exemplar: `bridge-entry.test.ts`
- [x] 8.31 Test: asking is not quiet (test-plan #X7) — A asking, silent 120 s · advance · 0 queries. Exemplar: `bridge-entry.test.ts`
- [x] 8.32 Test: reload does not multiply the timer (test-plan #X8) — bridge initialized twice, frames to both instances · advance 60 s with A quiet · one interval, old handlers inert, ≤ 2 queries. Exemplar: `bridge-entry.test.ts`
- [x] 8.33 Test: steer ghost signal (test-plan #X9) — steer `not_alive` tracked / `not_alive` untracked / `ok` tracked · observe on bus · 1 / 0 / 0 queries. Exemplar: `bridge-entry.test.ts`
- [x] 8.34 Test: quiet reconcile log line (test-plan #X10) — 2 quiet agents, answering producer · run · one debug line with session id, `quietAgents: 2`, `answered: true`. Exemplar: `bridge-entry.test.ts`
- [x] 8.35 Test: snapshot entry shape (test-plan #X11) — list rows with id/agentId/status/asking · publish · entries carry agentId, bg id, status, parsed asking, kind; slot key `scope: "registry"`. Exemplar: `bridge-entry.test.ts`

## 9. E2E tests (L3)

- [x] 9.1 Test: asking row pinned in its group (test-plan #F6) — 1 asking + ≥ 6 running background agents (new faux drivers, task 7.2) · scroll the Processes lane body to the bottom · the asking row's bounding box stays at the top of the visible lane area. Exemplar: `tests/e2e/background-subagents.spec.ts`
- [x] 9.2 Test: Open goes to the page (test-plan #F7) — finished foreground Agent call · click Open, then go back · URL `/session/<sid>/subagent/<agentId>`, no `[role=dialog]`; chat shown after Back. Rewrites `tests/e2e/subagent-detail-dialog.spec.ts`; exemplar: that spec
- [x] 9.3 Test: AgentControl rows against the real producer (test-plan #F8) — two background agents, then a parent `AgentControl wait` naming both (faux driver, task 7.2) · the wait returns · exactly 2 rows, each with a tick and its result line, no raw `[bg-…]` block. Exemplar: `tests/e2e/background-subagents.spec.ts`
- [x] 9.4 Test: mail card against the real producer (test-plan #F9) — a background agent finishes with no wait active · producer pushes `subagents:mail` · "Background subagent updates · 1 event" with one tick row, no "AgentControl(" in the DOM. Exemplar: `tests/e2e/custom-entry-web-search.spec.ts`
- [x] 9.5 Test: run entry against the real producer (test-plan #F10) — a background agent completes · producer appends `subagents:run` · one tick row with the result line, no "extension entry" generic card. Exemplar: `tests/e2e/custom-entry-web-search.spec.ts`
- [x] 9.6 Test: lost end frame heals (test-plan #X12) — background agent end frame dropped by the force-shed injector · wait ≤ 45 s · the dock row leaves the running state without a reload. Exemplar: `tests/e2e/background-subagents.spec.ts` (#F13 force-shed)

## 10. Manual verification

- [ ] 10.1 Compare the dock, AgentControl result and event cards in the light and dark themes: the rows look like one component and the icons read clearly (test-plan: manual-only, #F15)

## 11. Docs

- [x] 11.1 Update the per-file rows in `packages/subagents-plugin/src/client/AGENTS.md` and `packages/subagents-plugin/src/bridge/AGENTS.md` for the new and renamed files; delegate any `docs/` prose to DocScribe
