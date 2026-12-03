# Test Plan — mock-player-play-gate

Stage: design   Generated: 2026-12-03

Levels: L1 = vitest in `packages/mockup-loop` (`site/__tests__/*.test.ts`,
`src/__tests__/*.test.ts`); L3 = Playwright in `tests/e2e/mock-site/*.spec.ts` against a
running mock site with the package's test mocks. No gaps blocked the gate.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | player › Step bar plays any one step | state-transition | L1 | automated | gate held at 3 (one-shot end, N=3) | `seek(2)` | pending wait rejects `Rewind(1)`; `wait(1)` resolves; `wait(2)` stays pending; state `held(2)` |
| E2 | player › Step bar plays any one step | state-transition | L1 | automated | gate playing after `wait(0)` (N=3) | `seek(3)` | next `wait(1)` rejects `Rewind(2)`; `wait(2)` resolves; `wait(3)` pending |
| E3 | player › A started script plays once | state-transition | L1 | automated | gate held at end (N=3, one-shot) | `seek(1, true)` | rejects `Rewind(0)`; `wait(0..2)` all resolve; view `playing` |
| E4 | player › Step bar (segment mid-step) | state-transition | L1 | automated | gate `running(1,0)` (step 2 in flight) | `seek(6)` on N=7 | the step-2 end `wait(2)` rejects `Rewind(5)`; then `wait(5)` resolves, `wait(6)` pending |
| E5 | player › Step bar (failure) | state-transition | L1 | automated | gate `stopped` | `seek(2)` | no rejection; `wait(0)` resolves; view stays `stopped` |
| E6 | scripted › Deterministic time and play-once runs | BVA | L1 | automated | runtime with `mkOnce=1`, 3-step script | run | exactly 1 run; gate `loop:false`; rests `held(3)` |
| E7 | scripted › Deterministic time and play-once runs | decision-table | L1 | automated | `mkLoops=3` with and without `loop:false` | run | 3 completed runs in both cases |
| E8 | scripted › Started panes are measured stages | decision-table | L1 | automated | runtime embedded, `mkStageH=940` vs absent | start | with: no `measureStage` call, `mkStage` 940 posted first; without: one silent run, then `reset()` before visible step 1 |
| E9 | scripted › Script health (playLoop) | BVA | L1 | automated | 4-step script | `playLoop` | `mkAt` posted with k = 0,1,2,3 then 4; exactly one `mkHealth` |
| E10 | player › Thumbnail files are served safely | EP | L1 | automated | names `a..png`, `..%2Fx.png`, `a%5Cb.png`, `%E0%A4%A`, `x.png?v=1` (valid file), `x.png` | GET `__mock/thumb/<name>` | 404, 404, 404, 404 (no throw), 200, 200; no file read for the 404s |
| E11 | player › Thumbnail files are served safely | fault-injection | L1 | automated | `evil.png` symlink to `/etc/hosts` in the thumbs dir | GET | 404 |
| E12 | player › Thumbnail files are served safely | EP | L1 | automated | specs `a/1/proposed` + theme `dark` vs `a~1~proposed` + `dark` | file name | two different names, both match `^[A-Za-z0-9_-]+\.png$` |
| E13 | player › Play placeholders (currency) | decision-table | L1 | automated | thumb JSON whose deps: unchanged / one mtime changed / one file deleted; width match/mismatch; theme match/mismatch | `__mock/thumbs?mock=<id>` | only the all-match row is listed |
| E14 | player › Thumbnail command (deps) | EP | L1 | automated | request URLs `/mocks/@fs/abs/a.tsx?t=1`, `/mocks/src/b.ts`, `/mocks/node_modules/.vite-mock-site/deps/x.js`, `/mocks/@fs/repo/node_modules/r/i.js` with base `/mocks/` | map to deps | `abs/a.tsx`, `<root>/src/b.ts`; the two `node_modules` URLs dropped |
| E15 | env › derived aliases | decision-table | L1 | automated | same key as options alias, app alias and TS path; and a key as app alias + TS path | resolve | options target; app target |
| E16 | env › derived aliases | EP | L1 | automated | tsconfig `paths` `{"@ui/*":["src/ui/*"], "*":["./src/*"], "@x":["missing","lib/x.ts"]}` in `tsconfig.app.json` reached via `references`, JSONC with comments | derive | `@ui/*` prefix alias, `@x` exact → `lib/x.ts`, no `*` alias |
| E17 | env › derived aliases (extends, no baseUrl) | EP | L1 | automated | `tsconfig.json` extends `cfg/base.json` that declares `paths {"@a/*":["a/*"]}` without `baseUrl` | derive | target is `cfg/a/*` |
| E18 | env › workspace fallback | decision-table | L1 | automated | workspace `@acme/widgets` (`exports` `./types.js → ./src/types.ts`, has `src/Card.tsx`), `@acme/widgets-x` | resolve `@acme/widgets/types.js`, `@acme/widgets/src/Card`, `@acme/widgets`, `@acme/widgets-x/a` | `src/types.ts` via exports; `packages/widgets/src/Card.tsx` via fallback; package entry; not rewritten |
| E19 | env › workspace discovery | EP | L1 | automated | `pnpm-workspace.yaml` `packages: ["packages/*", "!packages/skip"]` and `package.json` `workspaces: {packages:["apps/**"]}` | discover | all `packages/*` except `skip`, all package dirs under `apps/` |
| E20 | env › aliases kept | EP | L1 | automated | another plugin adds `{find:"@p", replacement:"/p", customResolver}` | final config | entry present, unchanged, after options aliases |
| E21 | live-site › Reference grammar | EP | L1 | automated | `#<id>/locate-phone/proposed/step-2`, `#<id>/locate/current` | `parseRef` | `{frame:"locate-phone", side:"proposed", step:2}`; error naming `current` |
| E22 | scripted › Script health (check by id) | decision-table | L1 | automated | `checkMock` with passing loops: thumbs ok / thumbs fail / `--no-thumbs` / `--strict-thumbs` + fail | `main("check")` | 0 + thumb lines; 0 + warning; 0, no thumb run; 1 naming the pane |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | player › Scripted panes load only on Play | threshold | L3 | automated | open a test mock with a Locate walk + 3 scripted frames, scroll to the bottom | 0 `?pane=` documents for scripted specs loaded | page open + scroll, 10 s |
| P2 | player › Thumbnail index | threshold | L1 | automated | mock with 1000 deps × 4 panes × 2 themes | second `__mock/thumbs?mock=<id>` call does 0 `stat` calls until a watcher change; after a change, recomputed once | per call |
| P3 | scripted › Script health (budget) | threshold | L1 | automated | thumbnail renderer stubbed to hang | `mock-check <id>` | thumbnail phase ends within 180 s with a warning; exit 0 | 180 s |
| P4 | proposal › performance | measurement | — | manual-only | open each `redesign-settings-ux-and-onboarding` mock page, before and after | request count recorded in the change (task 5.4) | [judgment: numbers recorded, compared by a human] |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | player › load only on Play | state-transition | L3 | automated | test mock page open | click one `[data-mk-play]` | exactly that pane's iframe exists with `&mkOnce=1`; others none |
| F2 | player › plays once | state-transition | L3 | automated | started 3-step pane | wait for the end | label `3/3 <caption>`, control `Replay`, label unchanged 4 s later |
| F3 | player › Replay | state-transition | L3 | automated | pane at end | click Replay | label goes 1/3 → 3/3 again; stateful fixture back at original data |
| F4 | player › Step bar | state-transition | L3 | automated | not started 7-step pane | click segment 3 | iframe mounts; label settles at `3/7 <caption>`; control `Play` |
| F5 | player › Step bar (mid-step) | convergence | L3 | automated | playing pane mid step 2 | click segment 6 | converges to `6/7`, held |
| F6 | player › Step bar (failure) | state-transition | L3 | automated | test mock whose step 3 fails | after failure, click Replay | new iframe document; label restarts at 1/N |
| F7 | player › Bar keeps its height | invariant | L3 | automated | pane with a 200-char caption and a failing step | run to the failure | bar height constant; next frame's top unchanged |
| F8 | player › Leaving (wheel) | state-transition | L3 | automated | playing pane, pointer over page header | wheel 3000 px | iframe count for the spec 0; overlay back |
| F9 | player › Leaving (wheel over pane) | state-transition | L3 | automated | playing pane A, pointer over pane B | wheel until A is out of view | A unmounted |
| F10 | player › Leaving (scrollbar, hash) | state-transition | L3 | automated | playing pane | (a) pointerdown on the root + scroll; (b) click an overview card that scrolls it away | unmounted in both |
| F11 | player › Panes above grow | convergence | L3 | automated | playing pane; a test fixture grows a pane above by 900 px without input | grow | pane back in view, still mounted, label advances |
| F12 | player › Tab hidden / other mock | state-transition | L3 | automated | playing pane | (a) `visibilitychange` hidden; (b) open another mock | unmounted |
| F13 | player › Locate switch re-gates | state-transition | L3 | automated | Desktop Locate playing | click Phone | desktop iframe gone; phone overlay; bar `0/N` |
| F14 | player › No resize on Play | invariant | L3 | automated | pane with a current thumbnail | measure box before Play, at +300 ms, +1.5 s, end | identical width and height |
| F15 | player › No jump on page open | invariant | L3 | automated | page with current thumbnails | first paint | each scripted pane already at its thumbnail height (no later height change before Play) |
| F16 | player › Imported module edited | state-transition | L3 | automated | current thumbnails; touch a file in the pane's deps | reload | pane shows no image; page lists `NO THUMBNAIL <spec>` |
| F17 | player › Theme switch / System | decision-table | L3 | automated | dark + light thumbnails; System theme with emulated dark | switch to light; reload with System | light image; dark image |
| F18 | player › Same height as live | invariant | L3 | automated | pane whose tallest step is taller than its first state | `mock-thumbs`, then Play | recorded h equals the live stage height |
| F19 | player › Thumbnail command (base path) | EP | L3 | automated | site under `/mocks/` | `mock-thumbs <id> --url …/mocks/` | thumbnails listed as current by the index |
| F20 | player › Fullscreen | state-transition | L3 | automated | 1100 px Locate pane in a 700 px column, viewport 1440×900 | click ⛶, then Escape | in fullscreen zoom = min(0.96·1440/1102, 828/(h+2)) ±0.01 and iframe width 1100; after Escape the column scale is back |
| F21 | player › Fullscreen unsupported | EP | L3 | automated | `document.fullscreenEnabled` forced false | render | no ⛶ control |
| F22 | live-site › Animated frame steps | state-transition | L3 | automated | `play: true` steps frame | open page; then click Play | step 1 behind overlay, no advance in 6 s; then advances once to the last step, control Replay |
| F23 | live-site › Animated steps (phone) | invariant | L3 | automated | phone `play: true` steps frame, playing | step 2 shown | exactly one step iframe mounted |
| F24 | live-site › Locate frame / overview | EP | L3 | automated | mock with Locate + phone walk + 2 frames | open | one `article.mk-locate`, Desktop/Phone switch, one `L` overview card with `+ phone`, sidebar shows 2 frames |
| F25 | live-site › Reference links (step) | state-transition | L3 | automated | open `#<id>/2/proposed/step-3` | load | segment `r-<id>/2/proposed/step-3` in view and flashed; no iframe for that pane |
| F26 | live-site › Reference links (phone) | state-transition | L3 | automated | open `#<id>/locate-phone/proposed/step-2` | load | Phone pressed; phone walk's segment 2 in view and flashed |
| F27 | live-site › Locate reduced motion | EP | L3 | automated | `reducedMotion: "reduce"` | open | one Locate pane behind its overlay; no per-step panes |
| F28 | scripted › Headless step pane | EP | L3 | automated | `?pane=<id>/1/proposed/step-3` | load | state after step 3, `__mkHealth.completed` 1 |
| F29 | scripted › Spot step | state-transition | L3 | automated | pane resting on its final `spot` step | click the previous segment | spotlight gone; previous state shown |
| F30 | player › overall look | visual/subjective | — | manual-only | settings mocks in the mock site | reviewer plays, scrubs, fullscreen | [judgment: overlay, thumbnail and bar look right and follow the mocks] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | player › Thumbnail command | fault-injection (abort) | L1 | automated | no site at `--url` | `mock-thumbs <id>` | exit non-zero, message names the URL |
| X2 | player › Thumbnail command | fault-injection (delay) | L1 | automated | section never renders (stubbed page) | `makeThumbs` | returns one line "did not render … 90 s"; writes nothing |
| X3 | player › Play placeholders | fault-injection (abort) | L3 | automated | `__mock/thumbs` answers 500 | open page | page renders; panes fall back (overlay, no image, `NO THUMBNAIL`) |
| X4 | scripted › seek message origin | fault-injection | L1 | automated | `mkSeek` from a sibling frame / failing origin check | message | ignored, gate state unchanged |

---

## Coverage summary

- Requirements covered: 19/19 (player 8, scripted 5, live-site 5, env 1)
- Scenarios by class: edge 22 · perf 4 · frontend 30 · error 4
- Scenarios by level: L1 27 · L3 31 · manual 2
- Scenarios by disposition: automated 58 · manual-only 2

## New infra needed

- none (L3 uses the existing `tests/e2e/mock-site/` mock-site harness and its test mocks; add test mocks there for a failing step, a growing pane above, a `play: true` phone steps frame and a stateful fixture)
