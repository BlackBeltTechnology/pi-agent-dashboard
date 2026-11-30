# Design: add-mock-locate-frame

## Context

See proposal.md - Why. Current state the design builds on:

- Frames render in order in `Site.tsx`; frame numbers are index-derived
  (`packages/mockup-loop/site/Site.tsx:22`, `:125`, `:150` `${m.id}/${i + 1}`), and
  `m.frames` drives the sidebar count and search (`Site.tsx:455-478`). Search renders
  only matching frames (`Site.tsx:458-459`, `:502-521`).
- A frame without `current` labels its pane `New` (`Site.tsx:100-105`).
- Isolated pane documents (`?pane=`) are used for phone, fixtures or scripts (`Site.tsx:30`);
  the pane document resolves its frame by numeric index and sets `mk-pane-phone` /
  `mk-pane-wide` from `f.phone` (`Site.tsx:211-216`, `:227`); `mk-pane-only` moves the
  badge above the ring (`site.css:133`). Scripted panes are pre-measured stages
  (`pane-runtime.ts:106-148`, `:209-214`; `Site.tsx:311-313`).
- Panes are `.mk-iso { max-width: 100% }` in a `300px | 1fr` grid with 28px padding
  (`site.css:6`, `:21`, `:102`): a 1100px pane fits only on >= 1456px viewports.
- Script acts are a closed switch (`script.ts:134-153`); `unless` is evaluated before the
  act (`script.ts:112`); pointer and caption live in the pane document
  (`script.ts:54-80`, z `2147483646`, `site.css:118`, `:125`).
- The problem list is one flat list (`Site.tsx:461`) rendered inside the sidebar
  (`Site.tsx:482`). The virtual mocks module ships `{ id, mock }` only
  (`src/mock-site/plugin.mjs:133-137`); the site cannot tell an example mock apart.
- `parseRef` accepts only a numeric frame (`src/mock-site/refs.mjs:42`); `mock-check`
  requires a frame and runs one spec (`headless.mjs:39-43`, `:120-140`); health waits
  exist only for pane documents (`headless.mjs:60-70`); an unknown id falls back to the
  first mock (`Site.tsx:430`).
- `scripts/check-mockups.mjs` is plain Node (cannot import `.tsx`), sees only added
  files (`:67-76`) and maps any path under a mock root to its directory (`:33-45`);
  `decision.json` files are committed.
- Rings: `span.mk-ring` with `outline: 3px; outline-offset: 4px; border-radius: 12px`
  (`site.css:139-141`), `tabIndex={0}` (`kit.tsx:118`); the badge `.mk-ring-n` is an
  absolutely positioned child that scrolls natively (`site.css:142`); Highlights off is
  CSS-only (`site.css:156-157`). Panes are `.mk-canvas { contain: layout paint;
  isolation: isolate }` (`site.css:96`). e2e asserts the outline
  (`tests/e2e/mock-site/mock-site.spec.ts:57-58`, `:77`, `:174`, `:371-384`;
  `tests/e2e/live-preview/mock-site-opaque.spec.ts:45`).
- `surroundings` is used by archived mocks only; no listed mock uses it.

## Goals / Non-Goals

**Goals:**
- Locate reuses the script runner, fixtures, clock, pause/step, reduced motion, the
  pane-scroll guard and pre-measured stages; it is a dedicated view, not a new player.
- Ring line never changes layout, never adds scrollable overflow, and moves with its
  part natively (no script on scroll or animation).
- Existing refs `#<id>/<n>…` keep their meaning.

**Non-Goals:**
- Backfilling Locate into existing mocks; making `check:mockups` a ship gate.
- Generic app-shell helpers for other hosts; mounting the whole dashboard `App`.
- Verifying that a `spot` targets the reviewed part (only its presence is checked).

## Decisions

### D1. `Mock.locate` is a view, not a frame
`Mock` gains `locate?: { page: ReactNode; script: ScriptStep[]; width?: number
(default 1100); height?: number (default 640); fixtures?; clockAt?; phone?: { page;
script; fixtures?; clockAt?; height? (default 760) } }`. `LocateView` renders before the
overview's frame cards and the frames, using `PaneFrame` with specs
`<id>/locate/proposed` and `<id>/locate-phone/proposed`. Not in `m.frames`: frame
numbers, sidebar frame count and frame requirements (`New` label) do not apply; pane
labels are `Locate` / `Locate (phone)`.
Pane document: `PaneOnly` resolves the `locate` / `locate-phone` segments to a
pseudo-frame (`phone: true` for `locate-phone`, so `mk-pane-phone` and the real 375px
viewport apply). The Locate pane document gets `mk-pane-locate`: zero canvas padding
(overriding `site.css:105`, `:106`, `:132`), the caption overlays the page instead of
reserving `padding-bottom`, so the canvas content box equals the page size and the
pre-measured stage equals the page height (no requirement change). The page has a
fixed size and `overflow: hidden`.
Width: the iframe always lays out at `width` (`max-width: none`, overriding
`site.css:102`); the shell wraps it in a box sized `k x width` by `k x height` with
`k = min(1, column / width)` and scales the iframe by `transform: scale(k)` from the
top-left. Every pane->shell geometry message (`mkFind`/`mkFound` offsets,
`Site.tsx:241`, `:371`) is multiplied by that pane's `k`, so ring deep links into Locate
land correctly. Pointer and caption scale with the page.
Placement: `LocateView` mounts in the mock section outside the overview's
empty-search guard (`Site.tsx:520`), before the overview. Search: `hits` (`Site.tsx:458`)
keeps a mock whose Locate captions match even with zero matching frames, and renders
its `LocateView`. Page ref `#<id>` scrolls to the top, which is the Locate view.
*Alternatives:* `locate: true` on `frames[0]` or splicing into `frames` (renumbers refs);
`surroundings` (wraps a slot per side; Locate is one whole page).

### D2. Ref grammar
`parseRef` accepts `locate` / `locate-phone` as the frame segment; `Ref.frame` becomes
`number | "locate" | "locate-phone"` (`refs.d.mts`); numeric consumers audited. With a
side, Locate accepts only `proposed`; `current` throws
`bad ref: Locate frame has no side "current"`.

### D3. `spot` act
Resolves its target with the shared bounded wait, moves the pointer, then adds a
spotlight element to the pane document: spread `box-shadow` dim, 2px accent ring
following the target's radius, label `You are here: <say>`, `pointer-events: none`,
z `2147483640` (above ring lines, under pointer/caption). Position is computed from the target rect and
updated on scroll/resize while shown (Locate pages are fixed-size and do not scroll, so
this path is short-lived). Removed on remount (loop restart, step back). The spotlight is
part of the walk, not an annotation: the Highlights switch does not hide it. `unless`
keeps its existing semantics everywhere; a `spot` step with `unless` inside the Locate
script is reported (D4).

### D4. Locate problems: one framework-free module
`src/mock-site/locate.mjs` exports `locateProblems(mock)` -> `NO LOCATE`,
`NO PHONE LOCATE`, `LOCATE WITHOUT SPOT`, `SPOT WITH UNLESS` (Locate script only);
`kit.tsx` re-exports it. Example mocks live outside the mock roots and are never
listed (`discover.mjs:15-26`), so they never get a problem; no root-kind data is added.
Surfaces: (1) site problem list (`Site.tsx:461`), a marker on the sidebar entry and on
the page title row; the page section carries `data-mk-locate-checked="<id>"` and
`data-mk-locate-problems`. (2) `mock-check <mock-id>` (D8). (3) `check:mockups`
parses `mock.tsx` with the `typescript` compiler API: supported shapes are a `locate`
property on the default-exported object literal, or on an object literal bound to a
`const` that is default-exported; a phone frame is a `phone: true` property on an
object literal inside that object's `frames` array literal. Anything else (spread,
call result, non-literal `frames`) reports `LOCATE UNKNOWN` naming the supported shapes.
Comments never count.

### D5. Ring line: a positioned child of the ring, clamped on layout change
`span.mk-ring` keeps box, id, tabindex, badge and tip; its `outline` and the dead
`.mk-ring.mk-bad/.mk-ok` / `.mk-no-rings .mk-ring` outline rules are removed. The kit
renders a line element `.mk-ring-line` inside the ring, `position: absolute;
inset: -4px` (2px gap + 2px stroke), `border: 2px solid`, `border-radius: 14px` (ring
radius + gap), `pointer-events: none`, colour from the ring kind
(`.mk-ring.mk-bad .mk-ring-line { border-color: var(--mk-bad) }`, `.mk-ok` ->
`--mk-ok`), `z-index: 2147482990` (above app content, below `.mk-bar` `2147483000`,
the spotlight `2147483640` and pointer/caption `2147483646`). The ring stays
`position: relative; z-index: auto`, so the line competes in the parent stacking context
and paints above the part's children and later siblings there. As a child of the ring it scrolls, transforms and
animates with the part natively: no script on scroll or animation, no trailing.
Clamp: per side, the line's inset is reduced (down to drawing inside the part's edge)
so the line stays within every clipping ancestor's scroll-content box (computed
`overflow` not `visible`, `contain` with `paint`, `clip-path`) and the document's
content box. These bounds do not depend on scroll position, so the clamp is computed in
a layout effect before first paint and recomputed only on `ResizeObserver` (ring and
clip ancestors) and `MutationObserver` (pane root) callbacks, synchronously in the
callback. At rest the line never extends past a clip ancestor's content box, so it
adds no scrollable overflow; while a part moves by transform the clamp can lag until the
next observer callback (accepted, see Risks). A part scrolled partly out of a scroll box is cut with its line:
the visible sides stay drawn.
Highlights off: CSS hides the line (`.mk-no-rings .mk-ring-line`), `.mk-no-rings
.mk-ring { cursor: inherit }` is kept, and the clamp observers disconnect. Focus: `.mk-ring:focus-visible` suppresses the UA outline and
draws the line 3px in `--mk-accent`; this rule also applies under `.mk-no-rings`, so a
focused ring is never invisible.
*Alternatives:* fit margin (frames 11, 12; shifts layout; rejected by the user); fixed
body overlay tracked per frame (frame 17 mock implementation; trails compositor scroll,
escapes pane containment); `::after` without clamp (frame 8; clipped at edges); inset
outline (frame 7; painted over by positioned children).

### D6. Badge unchanged
`.mk-ring-n` keeps DOM and placement, including the isolated-pane rule
(`site.css:133`), which also applies to the desktop Locate pane (as to every scripted
desktop pane today).

### D7. Shared dashboard Locate page
`mockups/_locate/dashboard-page.tsx`, imported via a mock-only alias `@locate`
(`mockups/mock-site.config.ts` `aliases`), so mocks keep working when moved between
roots. `_`-prefixed directories holding no `mock.tsx` and no `.html` are helper modules:
site discovery already skips them; `check:mockups` skips them; `mockups/tsconfig.json`
includes `_*/**/*.tsx` and maps `@locate/*` in `paths`; `mockups/AGENTS.md` header and a row describe the exception.
The page composes the real desktop shell parts (`ResizableSidebar`, session cards,
session header) and phone shell (`MobileShell`, list -> detail), fed by fixtures in
server shapes; inputs `sessions`, `open`, `part`; navigation state local to the page.
Spike first (task 6.2); if a shell part cannot render prop-driven, planning resumes
(no stand-in).
*Spike outcome (task 6.2):* `ResizableSidebar`, `SessionCard` (desktop and mobile
variants), `SessionHeader` (reducer `createInitialState()`), `LandingPage` and
`MobileShell` render prop-driven inside `UiPrimitiveProvider` + `ThemeProvider` +
`PluginContextProvider` with fixture sessions; this change's own mock runs its desktop
and phone walks with `mock-check` exit 0. `SessionList` needs a live socket, so the
sidebar groups real `SessionCard`s under a folder label (same approximation as the
archived agent-teams host harness). Plugin runtime imports go through `@rt` (a bare
specifier resolves to a second copy in a git worktree and splits the React contexts).

### D8. `mock-check <mock-id>`
A bare id is handled before `paneSpec`: open `#<id>` and wait for the shown mock
section's `data-mk-locate-checked`; its value differs from `<id>` when the site fell back
to another mock (`Site.tsx:430`) -> exit 2 `unknown mock <id>`. Read
`data-mk-locate-problems` (any -> print each with the id, exit 1), then run
`<id>/locate/proposed` (+ `locate-phone` when required) and every scripted frame of the
mock for N loops each, one summary line per spec with mean loop duration, exit 1 if any
loop fails. Usage
`mock-check <mock-id | ref>`. `mock-check` is a hard per-mock verdict;
`npm run check:mockups` stays advisory and outside the ship gate.

### D9. Reduced motion
One live paused pane per Locate step (`#<id>/locate/proposed/step-<k>`) at the Locate
page size (scaled like D1), the last showing the spotlight. Walks are kept short (3-6
steps); panes lazy-mount near the viewport.

### D10. `check:mockups` scope
Diff filter `AM`. A directory counts as modified only when a mock source file
(`*.tsx` / `*.ts`) changed; `decision.json` and notes are ignored, so recording a
decision on an old mock does not report it.

## Risks / Trade-offs

- [Line child paints under a higher ancestor stacking context] -> accepted: the part
  itself is equally covered there; e2e covers siblings, positioned and `z-index`
  children.
- [Clamp stale while a part moves by transform inside a clipping box] -> the line moves
  natively; clamp catches up on the next observer callback; the no-overflow guarantee is
  stated for layout at rest.
- [Desktop Locate scaled on narrow review windows] -> text smaller; layout identical.
- [Clamped line sits on a neighbour's border in 4px gaps] -> accepted (dev-tools
  convention).
- [Ring look changes in every mock (2px/2px)] -> layout unchanged; CHANGELOG; e2e
  outline assertions rewritten.
- [Static `locate` detection misses computed mocks] -> `LOCATE UNKNOWN`, advisory.
- [Perf] -> no per-frame work; budget: `mock-check --loops 10` mean loop duration on
  `2026-11-25-automation-inline-editor` within 5% of before, first paint of a mock page
  within 5% of before.

## Migration Plan

Package-internal. Old mocks show `NO LOCATE` until edited. This change's own mock
(`openspec/changes/add-mock-locate-frame/mockups/2026-11-27-locate-frame-and-ring-layer`)
gets desktop and phone Locate frames before closeout. The opaque-frame e2e pane count
(`tests/e2e/live-preview/mock-site-opaque.spec.ts:45`) is updated if Locate panes are
added to its fixture mocks. Rollback = revert; refs
`1..N` never changed.
