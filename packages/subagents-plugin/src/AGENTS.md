# DOX — packages/subagents-plugin/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/event-reducer.copy-on-write.test.ts` | COW lifecycle, retained snapshots, callback/re-entry isolation, baseline full states and scoped map-work checks; 200 seeds per generated property; structural guard: no direct `toolCalls.set/delete/clear`, `next.toolCalls =` only in `writeToolCalls`/`seedRunningToolCall`. Lives here (asserts REAL subagents slice); fixtures stay in `packages/client/src/lib/__tests__/fixtures/`. |
| `__tests__/__snapshots__/event-reducer.copy-on-write.test.ts.snap` | Reviewed eager-reducer complete-state fixtures for mixed text/thinking/read/Agent bursts in live and replay modes. |
| `__tests__/heap-budget.test.ts` | `subagentHeapBudget` table: maxConcurrent 2..8 vs 512 MB ceiling, unlimited (0) warns, nonsense inert. Moved from shared `config-heap-limits.test.ts` (#E16). See change: move-subagents-to-plugin (9.3). |
| `__tests__/producer-floor.test.ts` | #F6: real manifest `requires` declares producer `>=0.7.0`; runtime `runRequirementProbesFor` lists 0.6.0 as `<name> >=0.7.0` in `missingRequirements`, 0.7.0 nothing. Shell surfaces display it; plugin renders no notice. See change: move-subagents-to-plugin. |
| `__tests__/subagent-types.test.ts` | `readLiveTail` cap/clear, `countSteps`, `readSubagentDetails`, `setSubagentState` dual-index + no-shrink, `applyLiveBlockPiece` append/dup/gap/closed. Moved from shared. See change: move-subagents-to-plugin (9.3). |
| `ask-line.ts` | `parseAskLine(raw)` → `{questionId?, question?}` from producer ask line `⏸asking <qid> "…" (Ns) → …`; question = first `"` to last `" (`; hint dropped; partial parse kept. Pure; shared by bridge + AgentControl renderer. See change: background-subagent-ux. |
| `heap-budget.ts` | `SUBAGENT_HEAP_GUIDANCE_MB` (100) + `subagentHeapBudget(maxOldSpaceMb, maxConcurrent)` → `{perChildMb: floor(mb/(n+1)), warn: perChildMb < 100}`; `0` = unlimited → warns. One formula for `SubagentsSettings.tsx` + tests. Moved from shared `heap-limits.ts`. See change: move-subagents-to-plugin (9.3). |
| `subagent-types.ts` | Subagent wire contract + pure fold helpers. Types `SubagentTimelineEntry`, `SubagentLiveTail`, `SubagentLiveBlock`, `SubagentState`; fns `readLiveTail` (cap 280), `countSteps`, `readSubagentDetails`, `setSubagentState` (dual-index by `id` + `agentSessionId`, timeline never shrinks), `applyLiveBlockPiece`, const `LIVE_BLOCK_GAP_MARKER`. Client files import it by relative path; `client/types.ts` re-exports. Moved from `shared/dashboard-plugin`. See change: move-subagents-to-plugin (9.3). |
