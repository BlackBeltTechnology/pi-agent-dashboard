# Tasks

## 1. ModelSelector chrome-aware flip threshold

Blocked by: none

- [x] 1.1 Measure ModelSelector's fixed parts in a real browser at desktop and below `sm` (375px). Done in the planning spike (design.md, Spike measurements): 191 desktop, 238 mobile, +44 tabs, so `MODEL_PANEL_CHROME_MAX = 282`. The constant's comment must cite these values.
- [x] 1.2 Write failing tests first in `packages/client/src/components/__tests__/ModelSelector.flip.test.tsx`, copying the harness from `packages/client/src/components/__tests__/ChatViewMenu.flip.test.tsx`. Seam: the rendered `ModelSelector` (stubbed `getBoundingClientRect` + `window.innerHeight`, no `PopoverBoundary`). Rows: innerHeight 1000, trigger top 690/bottom 720 → spaceBelow 272, above 682 · open · `model-dropdown` has `style.bottom`, no `style.top` (test-plan #E1). Verify it fails before 1.3.
- [x] 1.3 In the same file, add the boundary rows. Seam: rendered `ModelSelector`. spaceBelow = `MODEL_PANEL_FLIP_THRESHOLD − 1`, above larger · open · `style.bottom` set (test-plan #E2). spaceBelow = `MODEL_PANEL_FLIP_THRESHOLD` exactly, above larger · open · `style.top` set, no `bottom` (test-plan #E3).
- [x] 1.4 In the same file. Seam: rendered `ModelSelector`. innerHeight 600, trigger top 260/bottom 290 → below 302, above 252 · open · `style.top` set and `style.maxHeight` = `302px` (test-plan #E4). spaceBelow 150, above larger · open · `style.bottom` set, the old 200-band regression guard (test-plan #E5).
- [x] 1.5 In the same file. Seam: rendered `ModelSelector` with merged level chip (`level` + `onSelectLevel`). spaceBelow 272, above larger · open · `style.bottom` set, so the threshold doesn't depend on which fixed parts render (test-plan #F1).
- [x] 1.6 Add `MODEL_PANEL_CHROME_MAX = 282` and `MODEL_PANEL_FLIP_THRESHOLD = MODEL_PANEL_CHROME_MAX + LIST_POPOVER_MIN_HEIGHT` (= 542) to `packages/client/src/components/settings/ModelSelector.tsx` and pass it as `threshold` to its `usePopoverFlip` call. Export the constant for the tests. The hook stays untouched. Verify 1.2–1.5 pass.
- [x] 1.7 Add a default-threshold guard to `packages/client/src/hooks/__tests__/usePopoverFlip.test.ts` (seam: `usePopoverFlip` hook). No `threshold`, spaceBelow 280, spaceAbove 600 · open=true · `flipUp === false` (test-plan #E6). Verify it passes unchanged (guards other consumers).
- [x] 1.8 Manual check (test-plan: manual-only, #F2): Settings → Roles, lower role row with about 300px below, viewport about 1000px tall, at desktop and 375px widths. Verify the panel opens upward and the model list shows ≥ 3 rows.
- [x] 1.9 Update `packages/client/src/components/settings/ModelSelector.tsx.AGENTS.md` with the threshold constant and `See change: fix-model-selector-flip-threshold`. Add the `ModelSelector.flip.test.tsx` row to the `components/__tests__` AGENTS.md. Verify `npm test` is green and `npm run quality:changed` is clean.

## Workflow follow-up

- Ship via `ship-it` in the worktree, then archive (the MODIFIED delta updates `popover-viewport-positioning`).
