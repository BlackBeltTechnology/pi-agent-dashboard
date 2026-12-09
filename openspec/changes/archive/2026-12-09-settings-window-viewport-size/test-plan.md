# Test Plan — settings-window-viewport-size

Stage: design   Generated: 2026-12-09

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | settings-panel › Settings opens as a window (size rule) | EP | L1 | automated | `RouteBackedOverlay` rendered with `frame="window"` | render | panel class contains `max-w-[min(1360px,max(85vw,1040px))]`, `h-[88vh]`, `max-h-[900px]`; contains neither `max-w-[1040px]` nor `max-h-[760px]` |
| E2 | proposal › Non-goals (other overlays unchanged) | EP | L1 | automated | `RouteBackedOverlay` rendered with the default frame | render | panel class contains none of the window size classes (`85vw`, `max-h-[900px]`) |
| E3 | settings-panel › Small desktop screen keeps the earlier size | BVA (below floor, gap binds) | L3 | automated | 1024 × 768 viewport, desktop | open `/settings/chat` | Settings window bounding box 992 px wide (±1), 676 px tall (±1), centred (left gap = right gap ±1) |
| E4 | settings-panel › Window never shrinks below the earlier width | BVA (floor binds) | L3 | automated | 1100 × 800 viewport | open `/settings/chat` | window 1040 px wide (±1), 704 px tall (±1) |
| E5 | settings-panel › Mid-size screen follows the viewport | BVA (85vw binds) | L3 | automated | 1440 × 900 viewport | open `/settings/chat` | window 1224 px wide (±1), 792 px tall (±1) |
| E6 | settings-panel › Wide screen caps / Common desktop screen | BVA (cap binds) | L3 | automated | 1920 × 1080 and 2560 × 1440 viewports | open `/settings/chat` | window 1360 × 900 px (±1) at both, centred |
| E7 | settings-panel › Page column uses the wider window | EP | L3 | automated | 1920 × 1080 viewport | open `/settings/chat` | the page content column (`settings-content` scroll pane's inner column) measures 880 px wide (±1) |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | settings-panel › No page overflows sideways | EP over all 21 rail pages × 3 viewports | L3 | automated | 1024 × 768, 1440 × 900, 1920 × 1080 viewports; each built-in rail entry (`nav-<page>`) | click the rail entry, wait until it has `aria-current="page"` and no `settings-page-skeleton` | no element inside the window has a bounding right edge past the window's right edge (+1 px); the content pane `scrollWidth <= clientWidth` |
| F2 | settings-panel › dashboard visible, dimmed, around the window | state | L3 | automated | 1920 × 1080 viewport, a session open | open Settings from the sidebar | the overlay underlay is attached and visible; window left edge ≥ 280 px from the viewport edge; header shows "Esc to close"; Esc returns to the session route |
| F3 | proposal › phone Settings unchanged | EP | L3 | automated | 390 × 844 viewport | open `/settings` | the phone grouped list renders; the page content stays within the viewport (`scrollWidth <= clientWidth` on the document) |
| F4 | proposal › ALWAYS follow the mock | visual/subjective | — | manual-only | every rail page at 1920 × 1080 in Base dark, Base light and one other palette | reviewer compares the app with mock `2026-12-09-settings-window-bigger` | [judgment: pages at 880 px look balanced, not stretched or sparse; window matches the accepted mock] |

## Coverage summary

- Requirements covered: 2/2 (both MODIFIED settings-panel requirements) + 2 proposal non-goals
- Scenarios by class: edge 7 · perf 0 · frontend 4 · error 0
- Scenarios by level: L1 2 · L2 0 · L3 8
- Scenarios by disposition: automated 10 · manual-only 1

## New infra needed

- none (new spec file `tests/e2e/settings-window-size.spec.ts` uses the existing docker harness and `tests/e2e/helpers`)
