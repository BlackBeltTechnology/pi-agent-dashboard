# Test Plan — fix-session-cards-layout-width

Stage: design   Generated: 2026-12-15

No clarifications: every slot fills from spec values (tiers 780/1000 px, columns 372/480 px, zoom 0.78/1, folder cap 1120 px).
Unchanged preview-content scenarios (follows a switch, folder view, Normal ignores Focus, Focus tab) keep their existing tests in `SessionCardsPage.test.tsx`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | session-card-section-visibility: narrow page | BVA (just below min) | L1 | automated | `SessionCardsPage` in `.settings-scroll`, stubbed content width 779 px | initial render | button "Live preview" present with `aria-expanded="true"` |
| E2 | session-card-section-visibility: medium page, no collapse at ≥ 780 | BVA (min) | L1 | automated | stubbed content width 780 px | initial render | no button named "Live preview"; `cards-preview-col` present |
| E3 | D1 literal classes tie to thresholds | equivalence (class contract) | L1 | automated | any width | render | `cards-layout` className contains literal `@[780px]:grid`, `@[780px]:grid-cols-[minmax(0,1fr)_372px]`, `@[1000px]:grid-cols-[minmax(0,1fr)_480px]`; `cards-page` has `@container` and `w-full`; no `lg:` token remains on `cards-layout`, `cards-preview-col` or the rows column |
| E4 | first frame agrees with tier | BVA (0 / unmeasured) | L1 | automated | content width 0 px (hidden pane) | initial render | collapse button present (narrow default), no state flip after the observer reports 0 |
| E5 | D2 height cap written | EP | L1 | automated | `.settings-scroll` `clientHeight` 650 px, then 500 px | initial render, then observer callback on the scroller | `cards-page` inline style `--cards-scroll-h: 650px`, then `500px` |
| E6 | directory-settings-page: shared column (core pages) | EP | L1 | automated | `DirectorySettings` on `session-cards`, then `agent-instructions` | render | `directory-settings-content` first child className contains `max-w-[1120px]` and `p-4 md:p-6` for `session-cards`; does NOT contain `max-w-[1120px]` for `agent-instructions` |
| E7 | directory-settings-page: add-on page uses the same column | EP | L1 | automated | `DirectorySettings` on route `addon/kb` (kb folder page claimed) | render | inner column className equals `FOLDER_PAGE_COLUMN`; outer `folder-addon-page-kb` className has no `p-4` |
| E8 | directory-settings-page: wide window fills the pane | EP (all pages) | L3 | automated | 1600×1000 window, Folder settings for the harness folder | open add-ons, library, session-cards, folder-access, addon/kb in turn | each page column `boundingBox().width` > 1000 and all five equal within 1 px |
| E9 | directory-settings-page: pane narrower than the cap | BVA (below cap) | L3 | automated | 1024×800 window, Folder settings › Folder access | page render | page column width = `directory-settings-content` width within 1 px |
| E10 | wide folder page: full-size preview | BVA (wide tier) | L3 | automated | 1600×1000 window, Folder settings › Session cards | page render | `cards-preview-col` width 480 ± 1 px; computed `zoom` of its child = 1; rows column width ≥ preview column width |
| E11 | Preview sits beside the rows (medium, Settings 880 column) | EP (medium tier) | L3 | automated | 1600×1000 window, Settings › Session cards | page render | `cards-preview-col` width 372 ± 1 px, child computed `zoom` 0.78, preview column left > rows column right |
| E12 | Settings at a 1024 px window stacks the preview | EP (narrow tier) | L3 | automated | 1024×800 window, Settings › Session cards | page render | `cards-preview-col` bottom ≤ top of `card-row-openspec`; button "Live preview" visible |
| E13 | Narrow page stacks whatever the window width | EP | L3 | automated | 1600×1000 window, Folder settings › Session cards with `cards-page` constrained to 700 px by injected style on the column | page render | "Live preview" button visible; preview above the rows |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Collapsed preview reappears when the page widens | state-transition | L1 | automated | width 700 px, "Live preview" collapsed | observer reports 900 px, then 700 px | at 900: `pv-folder` present, no "Live preview" button; at 700: button back with `aria-expanded="false"` (last choice kept) |
| F2 | first frame uses the measured tier (no flash) | state-transition | L1 | automated | synchronous width read returns 1100 px, observer never fires | initial render only | no "Live preview" button in the first committed render |
| F3 | Preview never covers a row (#1326) | decision table (5 widths × 2 hosts) | L3 | automated | windows 900, 1023, 1024, 1060, 1600 px (height 800); Settings › Session cards and Folder settings › Session cards | `scrollIntoViewIfNeeded()` each `card-row-*` switch, down to the last | for every switch, `document.elementFromPoint(centre)` is not inside `cards-preview-col` |
| F4 | sticky preview capped and opaque | invariant | L3 | automated | 1600×800 window, both hosts, Session cards | scroll the scroller to the bottom | `cards-preview-col` height ≤ the `.settings-scroll` `clientHeight`; computed `background-color` alpha = 1; computed `position` = `sticky` |
| F5 | UI check: every folder page and both Session cards hosts look right | visual/subjective | — | manual-only | before/after screenshots at 1024/1600 px, light and dark | human review | [judgment: layout reads well, no awkward stretched rows — no automatable observable] |
| F6 | Safari `zoom` rendering | visual/subjective | — | manual-only | Safari at 900, 1023, 1060, 1600 px in both hosts | human review | [judgment: preview scale correct, no covered switch, preview bottom reachable — WebKit `zoom` not covered by the Chromium E2E] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | D2 fallback without a scroller | fault-injection (missing dependency) | L1 | automated | `SessionCardsPage` mounted with no `.settings-scroll` ancestor | render at 1100 px | no `--cards-scroll-h` inline property on `cards-page`; `cards-preview-col` className contains `@[780px]:max-h-[var(--cards-scroll-h,70dvh)]`; no throw |
| X2 | #1326 closure | reproduction | — | manual-only | reporter's environment | after merge | [judgment: issue closed only on reproduction + passing F3, or reporter confirmation] |

---

## Coverage summary

- Requirements covered: 2/2 delta requirements (session-card-section-visibility: tiers, cap, never-covers, collapse; directory-settings-page: shared column)
- Scenarios by class: edge 13 · perf 0 · frontend 6 · error 2
- Scenarios by level: L1 11 · L2 0 · L3 7 · — 3
- Scenarios by disposition: automated 18 · manual-only 3

## New infra needed

- none (L1 extends `SessionCardsPage.test.tsx` / `DirectorySettings.test.tsx`; L3 extends `tests/e2e/folder-settings-session-cards.spec.ts` on the docker harness)
