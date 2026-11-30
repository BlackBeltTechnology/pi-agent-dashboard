# Proposal: add-mock-locate-frame

## Why

A mock shows a part cut out of its page. The reviewer sees a well-made close-up of a
component but not where it lives in the full page or how a user gets to it, and has to
guess the page, panel, tab and clicks. `surroundings` exists but is optional and no listed
mock uses it; scripts animate only inside the part.

Separately, the kit's ring (`Issue` / `Fix`) is an `outline` with `outline-offset: 4px`
on a wrapper span (`packages/mockup-loop/site/site.css` `.mk-ring`). It is clipped by
the pane edge and by `overflow` ancestors, and covered by positioned neighbours and
children. A full-width ringed panel in a phone pane shows only its top edge.

## What Changes

- **Locate frame, always first.** A mock declares `locate`: the full page and a
  scripted path from the app's landing view to the reviewed part. The site shows it
  first on the page (ref `#<id>/locate`, not counted as a frame, existing frame refs
  unchanged), runs it as a looping animated walk (pointer + captions), and ends it with
  a spotlight on the part. Reduced motion shows the walk as paused still panes.
- **`spot` script step.** New `act: "spot"`: dims the pane outside the target, rings
  the target and labels it `You are here: <say>`, held until the loop ends. A `spot`
  with `unless` in the Locate walk is reported (`SPOT WITH UNLESS`).
- **Phone Locate.** A mock with any `phone: true` frame also declares `locate.phone`
  (its walk runs in a real 375px pane).
- **Missing Locate is reported.** A mock without `locate` (or without `locate.phone`
  when it has phone frames, or whose walk does not end in `spot`) gets `NO LOCATE` /
  `NO PHONE LOCATE` / `LOCATE WITHOUT SPOT` in the problem list, on its sidebar entry
  and on its page title. `mock-check <mock-id>` reports those and runs the Locate
  frame(s) as a hard per-mock verdict; `npm run check:mockups -- --base <rev>` reports them
  for mocks whose sources changed and stays advisory. `mock-check <mock-id>` also runs
  every scripted frame. Package example mocks (never listed) and static boards
  are exempt.
- **Rings are drawn on top and never move the layout** (best practice: browser
  dev-tools element highlight, design-tool selection box). The ring line (2px, 2px
  out from the part, rounded, same red / green) is a positioned line element inside
  the ring that paints above the part's children and neighbours, instead of the
  element's own `outline`. Where a pane edge or an `overflow` box would cut it, it is
  clamped just inside that edge. It moves with its part natively and adds no layout or
  scrollable overflow. Badge, tip, refs, `block` and the Highlights switch keep their
  behaviour; a keyboard-focused ring is always emphasised.
- **Skill rule.** `frontend-mockup-loop` requires a Locate frame in every mock, built
  from the real app shell, path starting at the landing view.
- **Dashboard adapter.** `frontend-mockup-loop-dashboard` binds Locate to a shared
  dashboard page helper (real shell components + fixtures) so a mock author writes
  only the path.
- Mockup: mockups/2026-11-27-locate-frame-and-ring-layer (in this change). Accepted
  ideas: Locate A (frame 1, desktop walk), D (frame 4, phone walk), ring "overlay,
  clamped, no layout change" (frame 17). Frame F (storyboard) equals the
  reduced-motion rendering. Rejected: B, C, E, R1, R2, R4, fit margin (frame 11, 12:
  measured to shift ~75% of the 83 rings in the existing mocks), rest-state
  variants O1-O4 (frames 13-16).

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `mockup-live-component-site`: Numbered rings draw on an overlay, clamped inside
  cutting edges, never changing layout; Reference grammar gains the `locate` /
  `locate-phone` frame segments; new requirements for the Locate frame and for
  reporting a missing Locate.
- `mockup-site-scripted-interaction`: new `spot` step; the check command accepts a
  mock id and checks its Locate frame(s).
- `mockup-loop-skill-discipline`: new requirement that every mock starts with a Locate
  frame built from the real app shell.
- `dashboard-mockup-wiring`: the mock check also reports new or changed live mocks
  without a Locate frame; new requirement for the shared dashboard Locate page the
  adapter binds Locate frames to.

## Impact

- `packages/mockup-loop/site/`: `kit.tsx` (`Mock.locate`, ring overlay),
  `site.css` (ring line moves from `.mk-ring` outline to the overlay), `script.ts` (`spot` act), `Site.tsx` (Locate frame
  rendering, `NO LOCATE` problem), `pane-runtime.ts` (Locate panes).
- `packages/mockup-loop/src/mock-site/`: new `locate.mjs` (`locateProblems`),
  `check.mjs` / `headless.mjs` (`mock-check <mock-id | ref>`), `refs.mjs` /
  `refs.d.mts` (`locate` / `locate-phone` segments).
- `scripts/check-mockups.mjs`: `AM` diff, `_` helper dirs skipped, static `locate`
  detection via the `typescript` compiler API (`NO LOCATE`, `LOCATE UNKNOWN`).
- `packages/mockup-loop/.pi/skills/frontend-mockup-loop/SKILL.md`,
  `packages/mockup-loop/references/live-mock-site.md`.
- `.pi/skills/frontend-mockup-loop-dashboard/SKILL.md`, shared dashboard Locate page
  `mockups/_locate/` (helper module, alias `@locate` in `mockups/mock-site.config.ts`),
  `mockups/tsconfig.json` include, `mockups/AGENTS.md` header + row.
- Tests: `tests/e2e/mock-site/mock-site.spec.ts` and
  `tests/e2e/live-preview/mock-site-opaque.spec.ts` outline assertions rewritten.
- Existing mocks are not backfilled: they show `NO LOCATE` until edited; the skill
  rule applies to mocks the agent creates or edits. This change's own mock gets Locate
  frames before closeout.
- Ring line: 3px / 4px offset today becomes 2px / 2px offset, drawn above
  neighbours; existing mocks change look, never layout.

## Discipline Skills

- `doubt-driven-review`: the ring rendering change touches every existing mock and
  the `Numbered rings` contract; review before it stands.
- `performance-optimization`: no per-frame ring work; budget: mean loop duration
  (`mock-check --loops 10`) and first paint of the automation-inline-editor mock within
  5% of before.
- `code-simplification`: the Locate view reuses the scripted pane, fixtures, clock and
  pause/step machinery instead of a parallel player.
