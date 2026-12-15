# Design

## Context

Two hosts render the same `SessionCardsPage`:

| Host | Wrapper | Page width measured (Chromium, 2026-12-15) |
|---|---|---|
| Settings | `SettingsPanel.tsx:229` `w-full max-w-[880px] px-8`, scroller `SettingsPanel.tsx:226` `.settings-scroll` | 816 px at a 1600 px window, 702 px at 1024 |
| Folder settings | `DirectorySettings.tsx:219` `p-4 md:p-6 max-w-3xl`, scroller `DirectorySettings.tsx:217` `.settings-scroll` | 720 px at 1600 (pane 1134), 718 px at 1024 (pane 766) |

The page lays itself out from the viewport:
- `SessionCardsPage.tsx:71` `wide = useMediaQuery("(min-width: 1024px)")` decides whether the preview is collapsible;
- `SessionCardsPage.tsx:98` `lg:grid lg:grid-cols-[minmax(0,1fr)_372px] lg:items-start lg:gap-6`;
- `SessionCardsPage.tsx:99` `mb-4 lg:order-2 lg:sticky lg:top-0 lg:mb-0`, with no background or z-index;
- `SessionCardsPage.tsx:100` `lg:[zoom:0.78]`, the only `zoom` in the client;
- `SessionCardsPage.tsx:109` `min-w-0 lg:order-1`.

Measured result: rows column 324 px (Folder settings at 1600), 306 px (Settings at 1024), 420 px (Settings at 1600). The sticky preview is 716 px tall in a ~650 px scroll area at a 1024×800 window, so its bottom is unreachable.

Add-on folder pages do not use the line-219 column. `route.page === "addon"` takes the full-bleed branch at `DirectorySettings.tsx:219`, and `FolderAddonPage.tsx:103` (`p-4 md:p-6 settings-scroll`) wraps an inner `max-w-3xl` (`:104`), so padding and cap sit on different boxes from line 219.

#1326 reports rows covered near a 1023 px window **with the preview stacked**. Below 1024 px today, both `useMediaQuery` and `lg:` are false, so the preview is static and stacked. The reported state is not explained by `SessionCardsPage.tsx:71,98-100`, and it did not reproduce in Chromium or WebKit at 900, 1000, 1023, 1024, 1060 and 1100 px (no switch centre covered). Group 1 of the tasks reproduces it before any layout change. The design removes the contributing factors either way.

## Goals / Non-Goals

Goals: Folder settings pages fill the pane; Session cards picks its layout from its own width in both hosts; the preview can never cover a row or exceed the scroll area.
Non-goals: see proposal.md.

## Decisions

### D1. Container-tier layout for Session cards (durable)

**Context.** The page lives in two hosts of different widths, so any viewport breakpoint is wrong in at least one of them.

**Choice.** `data-testid="cards-page"` gets `@container`, the Tailwind v4 size container already used at `components/chat/BtwLane.tsx:442` and `components/settings/ThemePicker.tsx:94`. Every `lg:` class on lines 98–100 and 109 is replaced by **literal** container variants:
- below 780 px: block layout, preview first in DOM (stacked), `mb-4`;
- `@[780px]:`: `grid grid-cols-[minmax(0,1fr)_372px] gap-6 items-start`, preview `order-2 mb-0 sticky top-0`, inner `[zoom:0.78]`, rows `order-1`;
- `@[1000px]:`: `grid-cols-[minmax(0,1fr)_480px]`, inner `[zoom:1]`. 480 ≈ 372 / 0.78, so the preview's inner layout is unchanged and only its scale grows.

In both side-by-side tiers the rows column is at least as wide as the preview (780 − 24 − 372 = 384 ≥ 372; 1000 − 24 − 480 = 496 ≥ 480). Tailwind only emits classes whose literal text it scans, so the class strings are never built from constants. The JS threshold constants (`CARDS_MEDIUM_PX = 780`, `CARDS_WIDE_PX = 1000`) carry a comment naming the literal classes, and a unit test asserts that the class string contains `@[${CARDS_MEDIUM_PX}px]:grid`, which ties the two together.

`wide` (whether the preview is collapsible) becomes `width >= CARDS_MEDIUM_PX`, measured on `cards-page`'s **content box** (`contentRect.width`), the same box the container query resolves against. The measurement follows the precedent `components/chat/useDockCompactMode.ts:32-60`: a synchronous width read before observing (here inside `useLayoutEffect`, so the first paint already agrees with the CSS tier; `clientWidth` minus padding, the content box), a 0-width guard, and rAF coalescing. The observer stays inline in `SessionCardsPage`. `useDockCompactMode` measures a border box against a rem threshold with a flip callback, so it does not fit as-is. The `previewOpen` state is kept: collapsing while narrow and then widening shows the preview (it is not collapsible there), and narrowing again restores the user's last choice.

**Rejected.**
- Widening the wrappers only: keeps the viewport/container mismatch.
- A 760 px medium threshold: the rows would be narrower than the preview at 760–767 px.
- A pure-CSS collapse: the preview's `collapsible` prop changes its DOM (`aria-expanded` header button), which CSS cannot keep correct.
- A shared hook: one call site.

**Consequence.** Settings at windows below about 1100 px (measured page = window − 322 px, so page below 780 px) now stacks the preview. Today it is side-by-side from 1024 px with 306 px rows.

### D2. Sticky preview is opaque, layered and capped

In the side-by-side tiers the preview column gets the literal classes `@[780px]:bg-[var(--bg-primary)] @[780px]:z-10 @[780px]:self-start @[780px]:overflow-y-auto @[780px]:max-h-[var(--cards-scroll-h,70dvh)]` (`--bg-primary` at `index.css:81`/`:262`). `cards-page` also gets `w-full`, so the `inline-size` container never collapses under a shrink-to-fit parent. The layout effect from D1 also measures `closest(".settings-scroll")`. That is the scroller in both hosts: `SettingsPanel.tsx:226` and `DirectorySettings.tsx:217`. Its `clientHeight` is written to `--cards-scroll-h` as an inline style on `cards-page`, before first paint and on every resize of the scroller. The same observer instance observes two targets, `cards-page` (width) and the scroller (height). The fallback applies only when no `.settings-scroll` ancestor exists. The grid already keeps the preview out of the rows' column horizontally; the background and z-index are defensive against `zoom` rendering differences (the issue mentions content "cut off on the left").

### D3. One Folder settings column, same box everywhere

The new module `DirectorySettings/folder-page-column.ts` exports `FOLDER_PAGE_COLUMN = "w-full max-w-[1120px] p-4 md:p-6"`. Padding sits **inside** the cap at both call sites, so both content boxes are `min(1120, pane) − 48`:
- `DirectorySettings.tsx:219`: the non-full-bleed branch uses `FOLDER_PAGE_COLUMN` (replacing `p-4 md:p-6 max-w-3xl`);
- `FolderAddonPage.tsx:103-104`: the padding moves off the outer scroller (it keeps `flex-1 min-h-0 overflow-y-auto settings-scroll`) onto the inner div, which takes `FOLDER_PAGE_COLUMN` (replacing `max-w-3xl`).

Agent instructions keeps its full-bleed branch. The global Settings 880 px column is untouched (user decision). At a 1600 px window (pane 1134 px) the content box is 1120 − 48 = 1072 px (padding is 32 px below the `md` viewport). The UI check showed Library gaining a third card column at that width.

## Seams under test

- `SessionCardsPage` in jsdom (existing: `__tests__/SessionCardsPage.test.tsx`), mounted inside `<div class="settings-scroll">`, with a per-target `ResizeObserver` stub and `getBoundingClientRect`/`clientHeight` stubs (target → width/height), restored in `afterEach`. The global no-op shim from `test-support/virtualizer-jsdom.ts:87` is replaced per test. Catches: the tier picked per width, `collapsible` on/off, the literal container classes, `--cards-scroll-h` written, the first-render state, collapse → widen → preview visible. Misses: real container-query resolution, stickiness and overlap.
- `DirectorySettings` in jsdom (existing: `__tests__/DirectorySettings.test.tsx`; today it asserts only `settings-scroll` at `:99`). Catches: the core page wrapper and the add-on page's inner column both carry `FOLDER_PAGE_COLUMN`; the Agent instructions branch does not. Misses: pixel widths.
- Playwright against the docker harness (existing: `tests/e2e/folder-settings-session-cards.spec.ts`, 4 tests, no width coverage today). Catches: real column widths, the tier per window width in both hosts, no switch covered while scrolling (`elementFromPoint` at each switch centre), preview height ≤ scroller `clientHeight`, the #1326 reported configuration. Chromium only.

## Risks / Trade-offs

- [WebKit/Safari `zoom` differs] → the manual check sweeps 900/1023/1060/1600 px in both hosts in Safari.
- [The settings hosts are 2 now; a third host without `.settings-scroll`] → the `70dvh` fallback cap.
- [Wider text-form pages put labels and controls further apart] → capped at 1120 px; the UI check reviews Folder access at 1600 px.
- [Docs-site captures of the folder Add-ons and Knowledge base pages change] → re-recorded in this change.

## #1326 reproduction

Docker harness (pinned ports), Chromium, after this change: `tests/e2e/folder-settings-session-cards.spec.ts` "F3/F4" scrolls to the last `card-row-*` at windows 900, 1023, 1024, 1060 and 1600 px (height 800) in Settings and Folder settings. `elementFromPoint` at every row switch centre never lands inside `cards-preview-col`. At 1600 px the preview is `position: sticky`, opaque, and no taller than the `.settings-scroll` `clientHeight`. 7/7 specs in the file pass. The reporter's state did not reproduce before the change either (see Context), so #1326 is left open pending reporter confirmation (task 5.3).
