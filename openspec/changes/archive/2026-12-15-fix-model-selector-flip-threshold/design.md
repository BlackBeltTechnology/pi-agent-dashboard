# Design

## Context

- Flip rule: `flipUp = spaceBelow < Math.min(estimatedHeight, threshold) && spaceAbove > spaceBelow`
  (`packages/client/src/hooks/usePopoverFlip.ts:197`). Default `threshold` is
  `DEFAULT_THRESHOLD = 200` (`usePopoverFlip.ts:136`); `estimatedHeight` defaults
  to `Infinity`.
- `maxHeight` = space in the chosen direction; `minHeight = min(LIST_POPOVER_MIN_HEIGHT=260, maxHeight)`
  (`usePopoverFlip.ts:132,203,205`), so the floor cannot help when the space below is short.
- `ModelSelector` calls the hook without `threshold` (`packages/client/src/components/settings/ModelSelector.tsx:980-990`).
- Panel = `flex flex-col` with these fixed parts: `renderPanelHeader` (optional; the
  "Use default model" row, about 45px), `RoleTabs` (when `allowRoles` resolves, about 35px),
  the provider/Favorites row plus the filter (about 75px), the model list (`ModelGrid`, `flex-1 min-h-0 overflow-y-auto`,
  `ModelSelector.tsx:327`; `:618` is `RoleList`'s scroller) and `LevelRadioGroup` (when merged, about 65px)
  (`ModelSelector.tsx:1189-1232`). Only the list shrinks.
- Precedent for a per-consumer override: `ChatViewMenu` passes `threshold: Number.POSITIVE_INFINITY`
  (`packages/client/src/components/chat/ChatViewMenu.tsx:90`).

## Goals / Non-Goals

**Goals:** the list in `ModelSelector` never opens below the readable floor when the side above has more room.

**Non-Goals:** changes to the hook API, measuring the fixed parts at runtime, other consumers.

## Decisions

- Worst-case fixed-part constant, not one computed per render: one constant
  `MODEL_PANEL_FLIP_THRESHOLD = MODEL_PANEL_CHROME_MAX + LIST_POPOVER_MIN_HEIGHT`
  sits next to the `usePopoverFlip` call. `MODEL_PANEL_CHROME_MAX = 282` and the threshold
  is about 542. `RoleTabs` and the level chips use `tap-target` (44px below `sm`, 32px at
  `sm` and up, `index.css:64`). The chrome max is the measured mobile worst case plus the
  tabs (see Spike measurements). A
  conditional sum (header/tabs/levels present) is rejected: more branches for at
  most about 100px of difference, and the `spaceAbove > spaceBelow` guard already
  stops pointless flips.
- The threshold is passed through the existing `threshold` option; the hook is not edited.

## Spike measurements

Run against the docker harness (`:18043`, current source), Settings → Roles, last role row,
using a throwaway Playwright probe (deleted).

| Viewport | Space below (`maxH`) | Flipped | Fixed parts | Visible list | Row |
|---|---|---|---|---|---|
| 1280×1000 | 204.5 | no | 191 | 14 | 40 |
| 1280×1400 | n/a (flipped) | yes | 191 | 484 | 40 |
| 375×800 | 224 | no | 224 | 0 | 52 |
| 375×1300 | 377 | no | 238 | 139 | 52 |

- Desktop fixed parts: header 45 + provider/filter rows about 80 + level group 66 = 191.
- Mobile fixed parts: header 57 + rows about 103 + level group 78 = 238 at most.
- The Model|Role tabs were not shown on this surface. Adding them (+32 desktop, +44 mobile)
  gives a worst case of 238 + 44 = **282**.
- The Settings dialog supplies `PopoverBoundary`, so space is measured from the dialog's edges, not
  the viewport's (1280×1400 flipped with 382px of window below). Unit tests render without a
  boundary provider, so they measure against `window.innerHeight`.

## Seams under test

- `usePopoverFlip` hook (existing, `hooks/__tests__/usePopoverFlip.test.ts`):
  catches the flip arithmetic for a supplied `threshold`. It misses whether
  `ModelSelector` actually passes it.
- `ModelSelector` rendered component (existing, `components/__tests__/ModelSelector.test.tsx`):
  stub the trigger `getBoundingClientRect` and `window.innerHeight`, render with NO
  `PopoverBoundary` provider (viewport fallback), open it, then assert `model-dropdown`
  style `bottom` (flipped) vs `top` (`panelStyle`, `ModelSelector.tsx:873-887`). Catches the wiring and
  the direction. It misses real fixed-part pixel heights (jsdom has no layout).

## Risks / Trade-offs

- [The fixed parts grow (a new row) and the constant goes stale] → the constant's
  comment lists the parts it sums; the fixed parts are measured once at implementation in a
  real browser and the value recorded.
- [Flips up when the space below would have fit a panel with less in it] → accepted;
  only happens when the side above is bigger, so the list still gets more room.
- [Flipping for a marginal gain (530 below vs 540 above)] → accepted; no margin, same
  `spaceAbove > spaceBelow` guard as every consumer.
- [Above-space only slightly bigger than 280 → the list is still under the floor] →
  accepted; the spec promises direction only, not a row count.
