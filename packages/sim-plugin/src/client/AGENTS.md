# DOX — packages/sim-plugin/src/client

See change: add-self-improvement-memory. Mock: `openspec/changes/archive/2026-11-29-add-self-improvement-memory/mockups/2026-11-29-sim-page/` (accepted).

| File | Purpose |
|------|---------|
| `chips.tsx` | Token-only `Chip` (severity tones), `resultTone`, button/input/heading class strings. |
| `FolderSimSection.tsx` | Sidebar row `SlotPill` "<n> problems · <m> pending · <k> unlinked" (`folder-sim-count`); null when no records and no drafts; opens the folder SIM page. |
| `GlobsEditor.tsx` | Add/remove glob list. |
| `index.tsx` | Barrel: `catalog`, `FolderSimSection` (`SimGlobalSettings` + `SimOverlayClaim` load lazily via their claim `module`). |
| `ProblemTimeline.tsx` | `ProblemDetailView` (header, merge select, timeline) + attempt cards (status, model/project/trust/withheld chips, predictions with result, source "manual" / "<source> · local evidence", counts, mark select, approve, revert). `TimelineActions`. |
| `ReviewQueues.tsx` | Review tab: unlinked drafts (link form → problem/rationale/predictions, dismiss), withheld attempts (approve web-derived), pending queue. `ReviewActions`. |
| `SimGlobalSettings.tsx` | `settings-section`: global globs, budget, window N, auto-observe, web tools → PUT `scope=global`. |
| `sim-api.ts` | REST client for `/api/sim/*`, `simPageUrl`, `formatHitRate` ("50%" / "n/a"), `parsePredictionSpec`. |
| `SimOverlayClaim.tsx` | `shell-overlay-route` claim → `SimPage` (bad cwd message). |
| `SimPage.tsx` | Container: scope/tab/selection state, data hooks, actions → `SimPageView`; polls while the observer runs. |
| `SimPageView.tsx` | Presentational page: header (back, title, Project/Global radio, Observe now), tabs Problems / Review (n) / Settings (project), problem list + detail, last-run footer. `data-testid` hooks for E2E. |
| `useSimData.ts` | `useSimProblems`, `useSimProblem`, `useSimDrafts` (abortable loads + refetch). |
| `__tests__/FolderSimSection.test.tsx` | Counts text; hidden for an empty folder. |
| `__tests__/fixtures.ts` | Wire-shape fixtures. |
| `__tests__/hit-rate.test.ts` | E31 hit rate 50% / n/a. |
| `__tests__/SimGlobalSettings.test.tsx` | Loads + PUTs global config. |
| `__tests__/SimPageView.test.tsx` | Problems list, model chips + local evidence, mark/revert/merge, scope/observe, link/dismiss/approve, refused link error, glob add. |
