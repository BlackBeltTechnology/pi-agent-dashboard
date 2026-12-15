# Test Plan — fix-model-selector-flip-threshold

Stage: design   Generated: 2026-12-15

No spec gaps: the delta has numeric boundaries (threshold = `MODEL_PANEL_FLIP_THRESHOLD`,
default 200) and a binary observable (panel `style.bottom` set = up, `style.top` set = down).

Level note: L1 glob is `packages/*/**/__tests__/*.test.ts`; React component tests in
`packages/client/src/components/__tests__/` are `*.test.tsx` (JSX). Component rows use
`.tsx` beside the `ChatViewMenu.flip.test.tsx` exemplar. That is the same L1 tier
(vitest, `npm test`), with a different extension.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | MODIFIED flip req · "Model selector flips when below-space holds only its chrome" | BVA (just below) | L1 | automated | innerHeight 1000, trigger rect top 690/bottom 720 → spaceBelow = 272 (with 8 gap), spaceAbove = 682; no PopoverBoundary | click `model-selector-button` | `model-dropdown` style has `bottom` set, no `top` |
| E2 | same | BVA (threshold − 1) | L1 | automated | trigger placed so spaceBelow = `MODEL_PANEL_FLIP_THRESHOLD − 1`, spaceAbove larger | open | `bottom` set (flipped up) |
| E3 | "stays downward when below-space holds chrome plus list" | BVA (at threshold) | L1 | automated | spaceBelow = `MODEL_PANEL_FLIP_THRESHOLD` exactly, spaceAbove larger | open | `top` set, no `bottom` (strict `<`) |
| E4 | "stays downward when above has no more room" | decision table (below short × above smaller) | L1 | automated | innerHeight 600, trigger top 260/bottom 290 → spaceBelow 302, spaceAbove 252 | open | `top` set; `style.maxHeight` = `302px` (clamped to below) |
| E5 | old-default regression guard | BVA (old 200 band) | L1 | automated | spaceBelow 150, spaceAbove larger | open | `bottom` set (still flips; no regression vs 200px rule) |
| E6 | "A popover without a threshold override keeps the 200px default" | EP (non-opting consumer) | L1 | automated | `usePopoverFlip` with no `threshold`, spaceBelow 280, spaceAbove 600 | open=true | `flipUp === false` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | flip req · merged chip + role tabs (surface #1/#9) | decision table (merged level group on) | L1 | automated | `ModelSelector` with `onSelectLevel` + `level` (merged chip), spaceBelow 272, above larger | open | `bottom` set: the threshold does not depend on which fixed parts render |
| F2 | flip req · real chrome fits threshold | visual / layout | — | manual-only | Settings → Roles, a lower role row, viewport about 1000px tall, desktop and below-`sm` (375px) widths | open the picker with about 300px below | [judgment: panel opens upward, model list shows ≥ 3 rows; fixed parts measured ≤ `MODEL_PANEL_CHROME_MAX`, no automatable layout in jsdom] |

## Coverage summary

- Requirements covered: 1/1 (MODIFIED requirement; all 4 new scenarios + default-threshold guard)
- Scenarios by class: edge 6 · perf 0 · frontend 2 · error 0
- Scenarios by level: L1 7 · L2 0 · L3 0
- Scenarios by disposition: automated 7 · manual-only 1

## New infra needed

- none
