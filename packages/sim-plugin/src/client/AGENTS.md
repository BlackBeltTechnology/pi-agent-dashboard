# DOX — packages/sim-plugin/src/client

See change: add-self-improvement-memory. Mock: `openspec/changes/archive/2026-12-26-redesign-sim-page-and-agent-checks/mockups/2026-12-21-sim-page-redesign/` (accepted; its differences are in that change's design D10).

| File | Purpose |
|------|---------|
| `FixDetail.tsx` | One fix: current try in full (problem, cause, change, "Did it work?"), other tries as `<details>` (an undecided one open), sharing notice, overflow menu (merge, undo, stop sharing). `FixActions`, `BackToList`. See change: redesign-sim-page-and-agent-checks. |
| `FolderSimSection.tsx` | Sidebar row "Agent fixes": "<n> need you", else "<n> fixes" (`folder-sim-count`); null when no records and no drafts; opens the folder SIM page. |
| `GlobsEditor.tsx` | Add/remove glob list. |
| `index.tsx` | Barrel: `catalog`, `FolderSimSection` (`SimGlobalSettings` + `SimOverlayClaim` load lazily via their claim `module`). |
| `labels.tsx` | Plain words: `resultLabel`, `humanName` (slug → sentence, display only), `problemTitle`, `day`, `attemptStatus`, `StatusPill`, `ResultPill`. See change: redesign-sim-page-and-agent-checks. |
| `page-i18n.ts` | zh-CN + hu table of the lazy modules (page, settings section) + `useSimT()`: own table → plugin `catalog` → English at the call site. Never in the cold index chunk. See change: redesign-sim-page-and-agent-checks. |
| `PredictionCheck.tsx` | One prediction: result or the four answers, agent states (confirm with the hash on screen, running, suggestion, stopped), "Let an agent fix it" (result saved first). `CheckActions`. See change: redesign-sim-page-and-agent-checks. |
| `sim-api.ts` | REST client for `/api/sim/*`, `simPageUrl`, `startAgent` (428 → `"confirm"`), `ignoreAgent`, `parsePredictionSpec`. |
| `SimGlobalSettings.tsx` | `settings-section`: global globs, budget, window N, auto-observe, web tools → PUT `scope=global`. |
| `SimOverlayClaim.tsx` | `shell-overlay-route` claim → `SimPage` (bad cwd message). |
| `SimPage.tsx` | Container: scope/pick/settings state, data hooks, actions → `SimPageView`; keeps showing the item an action was about; polls while the observer or an agent of the shown problem runs. |
| `SimPageView.tsx` | Presentational page: header (scope select, settings), list grouped "Needs you" / "Did these work?" / "Finished", item; narrow screen = list or item. `firstItem`, `EDITS`. `data-testid` hooks for E2E. See change: redesign-sim-page-and-agent-checks. |
| `SimSettings.tsx` | Page settings: "Read later sessions now" + last run (both scopes), project path patterns. See change: redesign-sim-page-and-agent-checks. |
| `ui.ts` | Token-only class strings (buttons, input, heading, card). |
| `UnlinkedEdits.tsx` | Edits without a note: note form (existing problem by id, text kept on a refused save), ignore. `EditActions`. See change: redesign-sim-page-and-agent-checks. |
| `useSimData.ts` | `useSimProblems`, `useSimProblem`, `useSimDrafts` (abortable loads + refetch). |
| `__tests__/fixtures.ts` | Wire-shape fixtures. |
| `__tests__/FolderSimSection.test.tsx` | E11 needs-you / fixes text; hidden for an empty folder. |
| `__tests__/page-i18n.test.tsx` | Page table: same keys + placeholders, every used key translated, renders per language. |
| `__tests__/SimGlobalSettings.test.tsx` | Loads + PUTs global config. |
| `__tests__/SimPageView.test.tsx` | F6–F10, X7, X11: list, answers, sharing, tries, note form, settings, agent states. |
