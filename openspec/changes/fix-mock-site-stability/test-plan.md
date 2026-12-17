# Test Plan — fix-mock-site-stability

Stage: design   Generated: 2026-12-17

Levels (from `tests.levels`):
- L1 covers both the pure modules (`packages/mockup-loop/site/__tests__/*.test.ts`) and the opt-in Chromium browser seam (`packages/mockup-loop/src/__tests__/mock-site-stability-browser.test.ts`, new; exemplar `mock-site-load-budget-browser.test.ts`, which skips when Chromium cannot launch).
- Existing Playwright mock-site specs live under `tests/e2e/mock-site/`, outside the L3 glob. Their rewrite is task 5.4 and adds no new rows.
- `BR` = browser seam: real mock site via `startMockSite` + `makeServableFixture`.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | player: Leaving a pane holds it in place (cap) | BVA | L1 | automated | `held-registry`: 3 panes held `view` at t=1,2,3 | 4th pane held `view` at t=4 | `evict()` returns the t=1 pane; registry holds t=2,3,4 |
| E2 | player: cap | BVA | L1 | automated | `held-registry`: 2 panes held `view` | 3rd pane held `view` | nothing evicted |
| E3 | player: cap exemptions | decision-table | L1 | automated | `held-registry`: 5 panes, holds of kind `tab` | all 5 held `tab` | nothing evicted, `viewHeldCount` = 0 |
| E4 | player: cap exemptions | decision-table | L1 | automated | `held-registry`: 3 held `view` + fullscreen flag on | 4th held `view` while fullscreen | nothing evicted; after fullscreen off and one more `view` hold, longest-held evicted |
| E5 | player: cap counts any state | decision-table | L1 | automated | `held-registry`: held panes in states playing / paused / finished | 4th held `view` | longest-held evicted regardless of state |
| E6 | live-site: A reload keeps the reviewer's place | EP+BVA | L1 | automated | `place.ts` record `{href:"/#A", mock:"A", y:2400, at:now-9m59s}` | restore decision for href `/#A`, shown mock `A` | restore to 2400 |
| E7 | live-site: reload place (expiry) | BVA | L1 | automated | same record, `at: now-10m01s` | restore decision | no restore |
| E8 | live-site: reload place (retry marker) | EP | L1 | automated | record href `/#A`; current href `/?__mock_retry=1#A` | restore decision | restore (marker stripped) |
| E9 | live-site: reload place (other mock) | decision-table | L1 | automated | record `mock:"A"`; shown mock `C` | restore decision | no restore |
| E10 | live-site: default pin | decision-table | L1 | automated | `place.ts` pin decision: hash empty / hash `#A` / opaque | pin decision | pin `#A` only for empty hash and non-opaque |
| E11 | live-site: Pane work is bounded (mount queue) | EP | L1 | automated | `mount-queue` with injected scheduler; panes at viewport-centre distances 900, 100, 400 | 3 idle slots run | mount order 100, 400, 900, exactly one per slot |
| E12 | live-site: mount queue priority | decision-table | L1 | automated | queue with 2 nearer panes + 1 priority pane at distance 3000 | 1 idle slot | priority pane mounts first |
| E13 | live-site: mount queue fallback | EP | L1 | automated | no `requestIdleCallback` in scope | pump | `setTimeout(…, 50)` used, one mount per call |
| E14 | scripted-interaction: Deterministic time | state-transition | L1 | automated | `createClock(start)` with fake `realNow` | advance 1000, `pause()`, advance 60000, `resume()`, advance 500 | `now()` = start + 1500 |
| E15 | scripted-interaction: clock reset while paused | state-transition (illegal edge) | L1 | automated | paused clock | `reset()` then `resume()` then advance 200 | `now()` = start + 200 |
| E16 | player: Script changed by a hot update | EP | L1 | automated | two scripts identical in `say` captions, differing in one `target` | compute `scriptSig` for each | signatures differ; identical scripts give equal signatures |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | player: Scroll away | state-transition | L1 | automated | BR: fixture mock, scripted pane started, on step 2 of 4 | `mouse.wheel` until pane fully out of view, wait 3 s, scroll back | while away the pane iframe stays in the DOM (same `contentWindow`) and the bar stays at `2/4`; after return it reaches `4/4` without a reload |
| F2 | player: Panes above grow | state-transition | L1 | automated | BR: playing pane; pane above grows 900 px without input | growth event | `scrollY` unchanged by the site (equal before/after ±0); pane held while out of view |
| F3 | player: Clicks never stop a pane | decision-table | L1 | automated | BR: pane A playing in view | click pane B Play, a theme button, pane B step segment | pane A iframe present and its `mkAt` keeps increasing |
| F4 | player: Tab hidden | state-transition | L1 | automated | BR: 5 started panes in view | emulate `visibilitychange` hidden 5 s then visible | all 5 iframes present, each resumes from its own step, no Play overlay |
| F5 | player: Fourth held pane | state-transition | L1 | automated | BR: 3 panes held out of view, 4th playing in view | scroll 4th out of view | longest-held pane shows `[data-mk-play]` overlay with the reason line; other 3 iframes present |
| F6 | player: Fullscreen does not evict | state-transition | L1 | automated | BR: 5 started panes | `requestFullscreen` on one for 2 s, exit | all 5 iframes present |
| F7 | player: Pane time stands still while held | state-transition | L1 | automated | BR: pane rendering `Date.now()` text | hold 10 s (scroll away), resume | shown time differs from pre-hold value by < 1 s |
| F8 | player: Held while measuring | state-transition | L1 | automated | BR: scripted pane, no thumbnail, started | scroll away during measuring for 20 s (> 15 s budget), return | `mkStage` posted only after return, with the full-run height (equal to a measure run never held) |
| F9 | player: Script changed by a hot update | state-transition | L1 | automated | BR: started pane on step 3 of 6 | rewrite `mock.tsx` script to 4 steps | pane shows Play overlay and 4 `.mk-seg` |
| F10 | animated steps: Scrolled away mid-play | state-transition | L1 | automated | BR: steps player on step 2 of 4, playing | scroll away 10 s, back | shows step 2 while away; continues to step 3 after return |
| F11 | live-site: Another mock added while reviewing | convergence | L1 | automated | BR: mock A shown, `scrollY`=1200, pane playing | add mock B dir | within 5 s the sidebar lists B; `performance.timeOrigin` unchanged (no reload); `scrollY`=1200; pane iframe same instance |
| F12 | live-site: Shown mock removed | convergence | L1 | automated | BR: mock A shown, listed above C | delete A dir | C's section shows within 5 s, no reload, hash still `#A` |
| F13 | live-site: Shown mock moved into a change | convergence | L1 | automated | BR: mock A shown, `scrollY`=900 | `fs.rename` A to `openspec/changes/x/mockups/A` | A still shown, `scrollY`=900, no reload, at most one store update observed |
| F14 | live-site: Added mock needs a new dependency bundle | convergence | L1 | automated | BR: mock A shown, `scrollY`=1500 | add mock importing an unoptimized package (fixture) | page reloads (new `timeOrigin`), shows A at `scrollY`=1500 |
| F15 | load-budget: Shown mock decided | convergence | L1 | automated | BR: mock A shown | `decideRun(["reject","A","x"])` | closed entry `rejected by agent` shows without reload |
| F16 | load-budget: Other mock decided | convergence | L1 | automated | BR: A shown, pane playing, `scrollY`=800 | accept C | C leaves sidebar; A `scrollY`=800 and pane iframe same instance |
| F17 | load-budget: Change archived while the site runs | convergence | L1 | automated | BR: open mock under `openspec/changes/bar/mockups/` | move dir to archive | mock dropped from sidebar without reload |
| F18 | live-site: Section stays mounted on an update | invariant | L1 | automated | BR: A shown, pane playing | add mock B (thumb index refetch) | MutationObserver on `.mk-main` records no removal of A's `section.mk-change`; no `Nothing open` text ever appears |
| F19 | live-site: Late thumbnails do not scroll | invariant | L1 | automated | BR: open `#A`, delay `__mock/thumbs` 1 s, user wheel to 600 before it resolves | thumbs arrive | `scrollY` stays 600 |
| F20 | live-site: Deep link to a ring (first load) | convergence | L1 | automated | BR: open `#A/2/proposed/1` cold | page load | ring 1 in viewport and has `.mk-hit` within 10 s; exactly one programmatic scroll sequence |
| F21 | live-site: Deep link into a lazy pane | convergence | L1 | automated | BR: open reference to a ring in a lazy non-scripted pane 4000 px below | page load | that iframe is inserted before any other queued pane iframe; ring highlighted |
| F22 | live-site: reference navigation cancelled by reviewer | state-transition | L1 | automated | BR: deep link to a ring in a lazy non-scripted pane whose ring appears after 4 s, navigation in progress | trusted `mouse.wheel` over a pane iframe | no further programmatic scroll after the wheel (`scrollY` follows only wheel deltas) |
| F23 | live-site: A reference never starts a scripted pane | invariant | L1 | automated | BR: open `#A/2/proposed/step-3` (scripted) | load | step-3 segment highlighted; no iframe for that pane |
| F24 | live-site: Reload restores scroll | state-transition | L1 | automated | BR: A at `scrollY`=2400 | `page.reload()` | A shown at `scrollY`=2400 (±2) after section render |
| F25 | live-site: Reload at a deep reference | state-transition | L1 | automated | BR: `#A/3/proposed/2`, scrolled 1500 px below the ring | reload | final `scrollY` = saved value, not ring position |
| F26 | live-site: Reload after retry marker | state-transition | L1 | automated | BR: A at 1800 | navigate to same URL with `?__mock_retry=1` via `location.replace` | A at 1800 |
| F27 | live-site: Default pin | convergence | L1 | automated | BR: open `/` (no hash), newest mock A shown | add newer mock B in place, then reload | address ends `#A` before reload; A shown after reload |
| F28 | live-site: reload place in opaque frame | fault-injection | L1 | automated | BR: shell in sandboxed `srcdoc` iframe without `allow-same-origin` | reload | no uncaught exception; notice lists "scroll restore after reload" |
| F29 | live-site: Idle spotlight at rest | invariant | L1 | automated | BR: pane resting on final `spot` step | wait 5 s | `.mk-spot[data-mk-follow="off"]` and spot box equals target box |
| F30 | live-site: Spotlight follows a moving target | convergence | L1 | automated | BR: spot on a panel that slides 200 px via CSS transition | transition runs | spot box equals target box after `transitionend`, then `data-mk-follow="off"` |
| F31 | live-site: Target moved by a sibling | convergence | L1 | automated | BR: spot at rest | insert 120 px text above target | spot box equals new target box within 2 frames |
| F32 | live-site: spotlight with Web Animations | convergence | L1 | automated | BR: spot at rest | `target.animate([{transform:"translateX(0)"},{transform:"translateX(150px)"}],300)` | spot follows to final box; stops after animation ends |
| F33 | live-site: Animated canvas with rings | invariant | L1 | automated | BR: canvas with 6 rings, a class toggled each rAF for 1 s | animation runs | `clampRingLine` batch counter ≤ number of frames; ring line inset matches part in the same frame as the change |
| F34 | live-site: Pane height follows a CSS transition | convergence | L1 | automated | BR: panel expands over 300 ms height transition | transition ends | iframe height = pane `scrollHeight` within 1 frame of `transitionend`; no inner scrollbar |
| F35 | live-site: Pane height follows text changes | convergence | L1 | automated | BR: text in absolutely positioned element grows by 200 px | mutation | iframe height grows by 200 px (±2) |
| F36 | live-site: no height polling | invariant | L1 | automated | BR: idle pane document, `setInterval` instrumented before boot | wait 3 s | no interval timer registered by the site |
| F37 | live-site: Scrolling past many lazy panes | convergence | L1 | automated | BR: 6 lazy panes come near at once | wheel scroll | iframes inserted one per task, nearest first (insertion timestamps strictly increasing, order by distance) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | live-site: One frame throws | fault-injection (abort) | L1 | automated | BR: frame 2 component throws in render | page load | frames 1 and 3 render; `[data-mk-part-error]` with mock id, `2` and the message; sidebar link clickable |
| X2 | live-site: Error during a hot update | fault-injection | L1 | automated | BR: scrolled to frame 5 (`scrollY` recorded) | rewrite a component used only by frame 5 to throw | only frame 5 shows the panel; `scrollY` unchanged; no reload |
| X3 | live-site: Fixed by the next edit | state-transition | L1 | automated | BR: frame showing error panel | rewrite component to valid | frame renders, panel gone, no reload (same `timeOrigin`) |
| X4 | live-site: Pane document throws | fault-injection | L1 | automated | BR: isolated pane content throws | pane loads | panel inside the iframe; shell sections and step bar present |
| X5 | live-site: Mock check reports a failing part | fault-injection | L1 | automated | fixture mock with throwing frame 2 | `headlessMain(["check", id])` | exit code ≠ 0; output names `/2` and the message |
| X6 | live-site: Retry after a pane render error | state-transition | L1 | automated | BR: scripted pane content throws | fix component, click Retry, click Replay | content renders; replay from step 1 with exactly one `.mk-cursor` |
| X7 | live-site: Pane runtime starts once (hot update) | fault-injection | L1 | automated | BR: scripted pane on step 3 of 6 | edit `mock.tsx` content (script unchanged) | exactly one `.mk-cursor` and one `.mk-caption` in the pane; Pause and step segments still respond |
| X8 | load-budget: plugin sends update, not reload | fault-injection | L1 | automated | real Vite server with `site/mock-store.ts` loaded as accepting importer | add `mock.tsx`, write `decision.json`, unlink dir | hot channel receives `update` payloads; zero `full-reload` payloads; one payload per 300 ms burst |
| X9 | load-budget: Reopened mock imported again | convergence | L1 | automated | BR: tab open, B decided | `decideRun(["reopen","B"])` | B listed without reload and renders frames when opened |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | proposal goal (long tasks) | threshold | — | manual-only | live :5299, 15-frame mock, cold load | long tasks ≥ 125 ms on load: fewer than the 7 recorded at baseline | load + 3 s |
| P2 | proposal goal (scroll jank) | threshold | — | manual-only | live :5299, 6 wheel steps of 400 px past lazy panes | max long task during scroll < 144 ms (baseline 144–155 ms) | scroll duration |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | live-site: A failing mock part never blanks the page | visual/subjective | — | manual-only | adopted mock frames 1–3, dark + light | reviewer compares implementation to the mock | [judgment: error panel matches the mock and reads well in both themes] |
| M2 | player: Fourth held pane (reason line) | visual/subjective | — | manual-only | adopted mock frame 4 | reviewer compares | [judgment: reason line legible, not cramped, inside the overlay] |

---

## Coverage summary

- Requirements covered: 12/12 delta requirements (player 1, live-component 8 incl. 4 ADDED, load-budget 2, scripted-interaction 1)
- Scenarios by class: edge 16 · frontend 37 · error 9 · perf 2 · manual 2
- Scenarios by level: L1 62 · L2 0 · L3 0 (F8–F12 Playwright rewrite tracked by task 5.4)
- Scenarios by disposition: automated 62 · manual-only 4

## New infra needed

- `packages/mockup-loop/src/__tests__/mock-site-stability-browser.test.ts` (new file on the existing browser seam; copies harness glue from `mock-site-load-budget-browser.test.ts`). The fixture needs throwing / slow / animated / spot mocks written by `makeServableFixture`.
