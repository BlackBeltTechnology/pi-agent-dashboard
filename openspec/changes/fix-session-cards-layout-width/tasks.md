# Tasks

## 1. Reproduce #1326 before changing layout

Blocked by: none

- [x] 1.1 Using `systematic-debugging`, try the reporter's setup on the docker harness: window about 1023 px, settings rail visible, preview stacked, Settings › Workspace › Session cards, scrolled to the bottom. Record whether any row switch centre is covered (`elementFromPoint`) and the computed `position` and `zoom` of `cards-preview-col`. Write the result and evidence under "#1326 reproduction" in `design.md`.

## 2. Folder settings column fills the pane

Blocked by: none

- [x] 2.1 Add `packages/client/src/components/DirectorySettings/folder-page-column.ts` exporting `FOLDER_PAGE_COLUMN = "w-full max-w-[1120px] p-4 md:p-6"` (design D3)
- [x] 2.2 Use `FOLDER_PAGE_COLUMN` for the non-full-bleed content wrapper at `DirectorySettings.tsx:219`, replacing `p-4 md:p-6 max-w-3xl`
- [x] 2.3 In `FolderAddonPage.tsx:103-104` remove `p-4 md:p-6` from the outer scroller (it keeps `flex-1 min-h-0 overflow-y-auto settings-scroll`) and give the inner div `FOLDER_PAGE_COLUMN`, replacing `max-w-3xl`
- [x] 2.4 Add the `folder-page-column.ts` row and update the `DirectorySettings.tsx` and `FolderAddonPage.tsx` rows in `packages/client/src/components/DirectorySettings/AGENTS.md` (See change: fix-session-cards-layout-width)
- [x] 2.5 Write first, see fail: in `packages/client/src/components/__tests__/DirectorySettings.test.tsx` (seam b, DirectorySettings in jsdom; exemplar: same file, `:99`) assert the core page column — input `DirectorySettings` on `session-cards` then `agent-instructions` · trigger render · observable first child of `directory-settings-content` contains `max-w-[1120px]` and `p-4 md:p-6` for session-cards, no `max-w-[1120px]` for agent-instructions (test-plan #E6)
- [x] 2.6 Write first, see fail: in `packages/client/src/components/__tests__/DirectorySettings.test.tsx` (seam b; exemplar: same file) assert the add-on page column — input `DirectorySettings` on route `addon/kb` with the kb folder page claimed · trigger render · observable inner column className equals `FOLDER_PAGE_COLUMN` and `folder-addon-page-kb` has no `p-4` (test-plan #E7)
- [x] 2.7 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c, Playwright on the docker harness; exemplar: same file) — input 1600×1000 window, Folder settings · trigger open add-ons, library, session-cards, folder-access, addon/kb in turn · observable each page column width > 1000 px and all five equal within 1 px (test-plan #E8)
- [x] 2.8 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1024×800 window, Folder settings › Folder access · trigger render · observable page column width equals `directory-settings-content` width within 1 px (test-plan #E9)

## 3. Session cards layout follows its own width

Blocked by: none

- [x] 3.1 In `SessionCardsPage.tsx` add `@container` to `cards-page` and replace every `lg:` class on the layout, preview column, zoom wrapper and rows column (lines 98–100, 109) with the literal `@[780px]:` / `@[1000px]:` variants of design D1, including `order-*` and `mb-*`
- [x] 3.2 Add `CARDS_MEDIUM_PX = 780` and `CARDS_WIDE_PX = 1000` with a comment naming the literal classes; replace `useMediaQuery("(min-width: 1024px)")` with an inline `useLayoutEffect` that reads the page's content width synchronously, then observes it (0-width guard, rAF coalescing, as in `components/chat/useDockCompactMode.ts:32-60`), and sets `wide = width >= CARDS_MEDIUM_PX`; drop the `useMediaQuery` import
- [x] 3.3 Rework the stubs in `SessionCardsPage.test.tsx`: mount inside `<div class="settings-scroll">`, add a per-target `ResizeObserver` plus `getBoundingClientRect`/`clientHeight` stubs, and restore every replaced global (`matchMedia`, `ResizeObserver`, `getBoundingClientRect`) in `afterEach`; port the existing "wide" and "narrow" tests to width-driven setup
- [x] 3.4 Update the `SessionCardsPage.tsx` row/sidecar in `packages/client/src/components/settings/pages/AGENTS.md` (See change: fix-session-cards-layout-width)
- [x] 3.5 Write first, see fail: in `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a, SessionCardsPage in jsdom with stubbed sizes; exemplar: same file, "narrow"/"wide" tests) — input content width 779 px · trigger initial render · observable "Live preview" button with `aria-expanded="true"` (test-plan #E1)
- [x] 3.6 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input content width 780 px · trigger initial render · observable no "Live preview" button, `cards-preview-col` present (test-plan #E2)
- [x] 3.7 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file `:235` class assertion) — input any width · trigger render · observable `cards-layout` className has literal `@[780px]:grid`, `@[780px]:grid-cols-[minmax(0,1fr)_372px]`, `@[1000px]:grid-cols-[minmax(0,1fr)_480px]`; `cards-page` has `@container` and `w-full`; no `lg:` token on layout, preview or rows column (test-plan #E3)
- [x] 3.8 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input content width 0 px · trigger initial render then observer reports 0 · observable collapse button present, no state flip (test-plan #E4)
- [x] 3.9 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input width 700 px with "Live preview" collapsed · trigger observer reports 900 then 700 px · observable at 900 `pv-folder` shown and no button; at 700 button back with `aria-expanded="false"` (test-plan #F1)
- [x] 3.10 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input synchronous width read 1100 px, observer never fires · trigger initial render only · observable no "Live preview" button in the first committed render (test-plan #F2)
- [x] 3.11 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1600×1000 window, Folder settings › Session cards · trigger render · observable `cards-preview-col` width 480 ± 1 px, child computed `zoom` 1, rows column width ≥ preview width (test-plan #E10)
- [x] 3.12 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1600×1000 window, Settings › Session cards · trigger render · observable preview column 372 ± 1 px, child `zoom` 0.78, preview to the right of the rows (preview left > rows right) (test-plan #E11)
- [x] 3.13 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1024×800 window, Settings › Session cards · trigger render · observable `cards-preview-col` bottom ≤ top of `card-row-openspec` and "Live preview" button visible (test-plan #E12)
- [x] 3.14 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1600×1000 window, Folder settings › Session cards with `cards-page` constrained to 700 px by injected style · trigger render · observable "Live preview" button visible, preview above the rows (test-plan #E13)

## 4. Sticky preview is opaque and capped

Blocked by: 3

- [x] 4.1 Give the preview column the literal D2 classes (`@[780px]:bg-[var(--bg-primary)] @[780px]:z-10 @[780px]:self-start @[780px]:overflow-y-auto @[780px]:max-h-[var(--cards-scroll-h,70dvh)]`) and `cards-page` `w-full`; in the D1 layout effect also observe `closest(".settings-scroll")`, writing its `clientHeight` as an inline `--cards-scroll-h` on `cards-page` before first paint and on resize (design D2)
- [x] 4.2 Write first, see fail: in `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input `.settings-scroll` clientHeight 650 then 500 px · trigger initial render then scroller observer callback · observable `cards-page` inline `--cards-scroll-h: 650px` then `500px` (test-plan #E5)
- [x] 4.3 In `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx` (seam a; exemplar: same file) — input page mounted with no `.settings-scroll` ancestor, width 1100 px · trigger render · observable no `--cards-scroll-h` on `cards-page`, preview column className has `@[780px]:max-h-[var(--cards-scroll-h,70dvh)]`, no throw (test-plan #X1)
- [x] 4.4 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input windows 900, 1023, 1024, 1060, 1600 px (height 800), Settings and Folder settings › Session cards · trigger `scrollIntoViewIfNeeded()` each `card-row-*` switch to the last · observable `elementFromPoint(centre)` never inside `cards-preview-col` (test-plan #F3; #1326 regression check)
- [x] 4.5 In `tests/e2e/folder-settings-session-cards.spec.ts` (seam c; exemplar: same file) — input 1600×800 window, both hosts, Session cards · trigger scroll the scroller to the bottom · observable `cards-preview-col` height ≤ `.settings-scroll` clientHeight, background alpha 1, `position: sticky` (test-plan #F4)

## 5. UI check

Blocked by: 2, 4

- [ ] 5.1 In an isolated dashboard (not :8000), capture before/after screenshots of every Folder settings page (Add-ons, Library, Session cards, Folder access, Knowledge base) and of Settings › Session cards at 1024 px and 1600 px, light and dark; attach them to the PR (test-plan #F5, manual-only)
- [ ] 5.2 Safari/WebKit check of Session cards at 900, 1023, 1060 and 1600 px in both hosts: preview scale, no covered switch, preview bottom reachable (test-plan #F6, manual-only)
- [ ] 5.3 Close GitHub #1326 only when the group-1 reproduction passes the new E2E check, or the reporter confirms the fix; otherwise comment with the evidence and leave it open (test-plan #X2, manual-only)

## 6. Documentation

Blocked by: 2, 4

- [x] 6.1 Delegate to DocScribe: promote design D1 (container-tier Session cards layout, 780/1000 px tiers, literal-class rule) into `docs/architecture.md` or the settings topic doc
- [ ] 6.2 (test-plan: manual-only; deferred to a follow-up by the user, full capture timed out under load) Re-record the docs-site captures `pi-resources` and `knowledge-base` (`packages/docs-site/src/docs-registry.ts`) via `capture`, then run `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory`

## Workflow follow-up

- Archive the change after review; reference GitHub #1326 in the PR.
