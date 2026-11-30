# Test Plan — add-mock-locate-frame

Stage: design   Generated: 2026-11-30

Levels in this repo: L1 = vitest (`packages/mockup-loop/site/__tests__/`,
`packages/mockup-loop/src/__tests__/`, `scripts/__tests__/`); L3 = Playwright mock-site
suite (`tests/e2e/mock-site/*.spec.ts`, `playwright.mock-site.config.ts`). No L2 rows:
nothing here is install/OS/process runtime.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Reference grammar | EP | L1 | automated | strings `#<id>/locate`, `#<id>/locate-phone/proposed`, `#<id>/locate/proposed/step-2`, `#<id>/3/proposed/2` | `parseRef` | frames `"locate"`, `"locate-phone"` (side proposed), `"locate"` step 2, numeric 3 ring 2 |
| E2 | Reference grammar | EP (invalid) | L1 | automated | `#<id>/locate/current`, `#<id>/locat`, `#<id>/0` | `parseRef` | throws `bad ref: Locate frame has no side "current"`; `frame "locat" must be 1-based`; `frame "0" must be 1-based` |
| E3 | Missing Locate is reported | decision table | L1 | automated | mocks: no locate; locate + no phone frames; locate + phone frame + no `locate.phone`; locate whose last step is `click`; locate ending `spot` with `unless`; full valid | `locateProblems` | `[NO LOCATE]`; `[]`; `[NO PHONE LOCATE]`; `[LOCATE WITHOUT SPOT]`; `[SPOT WITH UNLESS]`; `[]` |
| E4 | Missing Locate is reported | EP | L1 | automated | frame script (not Locate) whose last step is `spot` with `unless` | `locateProblems` | no `SPOT WITH UNLESS` |
| E5 | Mock check (dashboard) | decision table | L1 | automated | git diff fixtures: added `mock.tsx` w/o locate; modified `mock.tsx` w/o locate; only `decision.json` changed; untouched old mock; `mockups/_locate/page.tsx`; `mockups/_board/index.html` w/o STATIC.md | `check-mockups --base` | reports `NO LOCATE`; `NO LOCATE`; nothing; nothing; nothing; `not a live mock: mockups/_board/` |
| E6 | Mock check (dashboard) | EP (static shapes) | L1 | automated | default export object with `locate`; `const m = {locate}` + `export default m`; `export default {...base}`; `export default make()`; `locate` only in a comment | `check-mockups` static read | pass; pass; `LOCATE UNKNOWN`; `LOCATE UNKNOWN`; `NO LOCATE` |
| E7 | Mock check (dashboard) | EP | L1 | automated | `frames: [{ phone: true, ... }]`, locate without `phone` | `check-mockups` | `NO PHONE LOCATE` |
| E8 | Locate frame | BVA | L3 | automated | Locate 1100x640, review column 1456px / 1100px / 900px | open `#<id>` | iframe client width 1100 in all; scale k = 1 / 1 / 0.818 (+-0.01); wrapper height 640 x k; no horizontal scroll on the page |
| E9 | Locate frame | EP | L3 | automated | mock with Locate + 2 frames | open `#<id>` | DOM order `r-<id>/locate`, `r-<id>/1`, `r-<id>/2`; sidebar entry text shows `2 frames`; overview first card `Locate` links `#<id>/locate` |
| E10 | Locate frame | EP | L3 | automated | mock with Locate + phone Locate + phone frame | open `#<id>` | second pane `r-<id>/locate-phone`, iframe width 375, body class `mk-pane-phone` |
| E11 | Spot step | state-transition | L1 | automated | script `[click a, spot b "question node"]`, pane DOM with `b` | run, then step back once | after run: spotlight element with label `You are here: question node`, `pointer-events: none`; after step back: no spotlight |
| E12 | Spot step | fault | L1 | automated | `spot` target `#missing`, timeout 200 | run | pane stops with `Step 2/2 "…" failed:` + selector; loop counted failed |
| E13 | Every mock starts with a Locate frame | inspection | L1 | automated | skill text `packages/mockup-loop/.pi/skills/frontend-mockup-loop/SKILL.md` | grep | contains the Locate rule (landing view, user steps, ends `spot`, phone Locate), the `mock-check <id>` checklist line and `#<id>/locate` first-link line; host-agnostic grep finds no host names |
| E14 | Dashboard Locate page | EP | L3 | automated | mock using `@locate` page with 3 sessions, part = flow panel | open `#<id>/locate`, script clicks session 1 | pane shows 3 real sidebar session entries; after click the session view contains `[data-testid="flow-dashboard"]` |
| E15 | Dashboard Locate page | EP | L3 | automated | same mock, phone Locate | script clicks session row | `[data-testid="mobile-shell"]` `data-depth` goes `0` -> `1` |
| E16 | Dashboard Locate page | EP | L1 | automated | `mockups/_locate/` dir present | site discovery + `tsc -p mockups` | not listed, no invalid-id error; tsc resolves `@locate/*` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Numbered rings | invariant (A/B) | L3 | automated | ring lab mock: S1 full-width panel in 375 pane, S2 card in 200px scroll list with 4px gaps, S3 card with z-10 header | render with Highlights on vs off | every element `getBoundingClientRect` equal in both; S2 list `scrollWidth`/`scrollHeight` equal |
| F2 | Numbered rings | invariant | L3 | automated | same lab | render | for each ring, `elementFromPoint` at the midpoint of each of the 4 line sides (inside the visible area) returns the line element |
| F3 | Numbered rings | invariant | L3 | automated | S1 panel width = pane width | render | line left >= 0 and right <= 375 (clamped), all 4 sides drawn |
| F4 | Numbered rings | convergence | L3 | automated | ringed card in scroll list | wheel-scroll the list 5 times, sample each animation frame | in every sampled frame the line box encloses the card box (2px gap), or is cut together with it at the list edge |
| F5 | Numbered rings | convergence | L3 | automated | ringed part sliding in via `transform` transition 300ms | sample each animation frame | line box encloses part box in every sample |
| F6 | Numbered rings | state | L3 | automated | ring | keyboard Tab to it | line border width 3px, colour `--mk-accent`; computed `outline-style` of the ring `none`; same with Highlights off |
| F7 | Numbered rings | state | L3 | automated | page with rings | uncheck Highlights, reload | no `.mk-ring-line`, badge or tip visible in shell or any iframe; ring cursor `inherit`; choice persists |
| F8 | Numbered rings | invariant | L3 | automated | ring inside a non-isolated shell pane, page scrolled so the ring passes under the sticky bar | scroll | `elementFromPoint` over the overlap returns `.mk-bar` content, not the line |
| F9 | Locate frame | state (reduced motion) | L3 | automated | Locate with 4 steps, `prefers-reduced-motion: reduce` | open `#<id>` | 4 panes `r-<id>/locate/proposed/step-1..4`, each iframe 1100 wide (scaled), step 4 has the spotlight |
| F10 | Locate frame | state | L3 | automated | Locate walk | play one loop | caption sequence `1/N …` .. `N/N …`; final state spotlight + label visible; loop count increments |
| F11 | Spot step | state | L3 | automated | Locate at its final `spot` | uncheck Highlights | spotlight still visible; ring lines hidden |
| F12 | Locate frame | convergence | L3 | automated | ring inside the Locate pane, column 900px (k 0.818) | open `#<id>/locate/proposed/<n>` | top page scrolls so the ring's scaled box is inside the viewport and is highlighted |
| F13 | Locate frame | state | L3 | automated | search query matching only a Locate caption | type in search | the mock is listed and its Locate pane renders |
| F14 | Numbered rings | visual | — | manual-only | 4 live mocks in dark, light and one palette | reviewer looks | [judgment: 2px rounded line reads clearly and does not look heavier/lighter than intended] |
| F15 | Locate frame | visual | — | manual-only | dashboard Locate walk | reviewer watches | [judgment: the walk is understandable as "how to get there"] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Script health (mock-check id) | fault (abort) | L1 | automated | page reports `data-mk-locate-problems="NO LOCATE"` | `mock-check <id>` with injected deps | prints `NO LOCATE <id>`, exit 1, no pane run |
| X2 | Script health | fault | L1 | automated | site shows a different mock id (unknown id fallback) | `mock-check 2099-01-01-nope` | prints `unknown mock 2099-01-01-nope`, exit 2 |
| X3 | Script health | fault | L1 | automated | Locate passes, frame 2 script fails 1 of 3 loops | `mock-check <id>` | one summary line per pane with mean loop ms; exit 1 |
| X4 | Script health | EP | L1 | automated | phone frame, no phone Locate | `mock-check <id>` | prints `NO PHONE LOCATE <id>`, exit 1 |
| X5 | Missing Locate is reported | fault | L3 | automated | old mock without Locate | open it | problem list, sidebar entry and title row show `NO LOCATE`; all frames render |
| X6 | Mock check (dashboard) | fault | L1 | automated | `check-mockups` without `--base` | run | usage message, exit 2 (unchanged) |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Numbered rings (no per-frame work) | threshold | L3 | automated | `2026-11-25-automation-inline-editor` before vs after | `mock-check --loops 10` mean loop duration within +5% | 10 loops |
| P2 | Numbered rings | threshold | L3 | automated | same mock page | first paint (`performance` paint entry) within +5% of before | 5 cold loads, median |

---

## Coverage summary

- Requirements covered: 11/11 (Numbered rings, Reference grammar, Mock page overview, Locate frame, Missing Locate is reported, Spot step, Script health, Every mock starts with a Locate frame, Locate is checked and linked first, Mock check, Dashboard Locate page)
- Scenarios by class: edge 16 · frontend 15 · error 6 · perf 2
- Scenarios by level: L1 16 · L3 21 · manual 2
- Scenarios by disposition: automated 37 · manual-only 2

## New infra needed

- none (L3 rows extend the existing mock-site Playwright suite; P1/P2 use `mock-check` and Playwright performance entries)
