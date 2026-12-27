# Test Plan — upgrade-three

Stage: design   Generated: 2026-12-27

The owner's approval of the look is task 4.3, before the merge. It is not a `manual-only` row here, because those are postponed until after the merge.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | render: Approved look | EP (nominal) | L1 | automated | the 16 approved reference frames, unchanged sources | the comparison renders the same 16 frames from a fresh runtime build | 16 of 16 frames are within the look limits |
| E2 | render: Look limits | BVA | L1 | automated | scores (0.985, 0.8, 0.8), (0.984, 0, 0), (1, 0.81, 0), (1, 0, 0.81) as similarity, colour, brightness | each is checked against the limits | the first is within; each of the other three is outside |
| E3 | render: Approved look (lighting drift) | EP (invalid) | L1 | automated | a runtime built with both environment light values multiplied by 1.1 | dark `agent-loop` is compared with its reference | outside the limits; the message contains `agent-loop` and three numbers |
| E4 | render: Look limits (bloom removed) | EP (invalid) | L1 | automated | a runtime built with baseline bloom strength 0 | dark `agens-munkafolyamat` is compared with its reference | outside the limits |
| E5 | render: Approved look (host fonts) | EP | L1 | automated | the comparison page, and a plain page in the same browser | the canvas font is set to `500 38px sans-serif` and `Agent 0123` is measured | in the comparison page the width equals the width with the package's Poppins file; in the plain page it does not |
| E6 | render: Look approval is recorded | decision table | L1 | automated | 16 rendered frames in a folder, an existing reference folder | the accept command runs without `--by` | exit code is not 0; every file in the reference folder has the same bytes as before |
| E7 | render: Look approval is recorded | decision table | L1 | automated | 16 rendered frames in a folder, an empty reference folder | the accept command runs with `--by Robson` | exit code 0; the folder holds 16 PNG files equal to the input and an `approval.json` with approver `Robson`, today's date and `three` `0.188.0` |
| E8 | render: Look approval is recorded (version bump) | EP (invalid) | L1 | automated | an approval record with `three` `0.187.0`, installed `0.188.0`, no browser | the record is checked | it fails; the message contains `0.187.0`, `0.188.0` and the accept command |
| E9 | render: One runtime build | EP | L1 | automated | unchanged sources | the build script writes to a temp file, and the on-demand build runs with no `dist/runtime.js` | both results are byte-identical and smaller than 2,000,000 bytes |
| E10 | render: Build budget (existing) | BVA | L1 | automated | both fixture decks rendered with the full font, as the CLI writes them | the byte size is read | strategy-lab ≤ 2,883,584 and business-2031 ≤ 6,291,456 |
| E11 | effects: Post corpus content | EP | L1 | automated | a fixture slide with a built diagram, once with `[{id:"sao"}]`, once with `[]` | both are rendered at the same `setTime` | `effects().active` contains `SAOPass` only with the card; the mean brightness of that frame is lower |
| E12 | effects: v1 corpus content | EP | L1 | automated | the effect corpus | the corpus test lists all card ids | `sao` is present, `n8ao` is absent |
| E13 | design D5 (shader patches) | EP (invalid) | L1 | automated | shader text without the anchor `#include <project_vertex>` | the patch helper is asked to replace that anchor | it throws an error that names the anchor; with the anchor present the text is replaced |

### Performance

None. The change adds no time limit; the size limits are E10.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | render: One runtime build (no warnings) | state-transition | L1 | automated | the strategy-lab deck in Chromium, console recorded from page start | all 7 slides are visited; each visit waits for `ready()` | the console holds no error, and no warning that starts with `THREE.` |
| F2 | design D5 (floor mirror) | decision table | L1 | automated | `reflectBackdrop` true and false | the look is applied and `debug.look()` / `mirrorMask()` are read | the content layer is in the mirror's mask in both cases, the backdrop layer only when true, the overlay layer never |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | render: Approved look (missing reference) | fault injection | L1 | automated | one reference image is missing from a copied reference folder | the comparison of that frame runs | it fails; the message contains the slide id and the accept command; the folder is unchanged |
| X2 | render: Look approval is recorded (never changes references) | fault injection | L1 | automated | a frame outside the limits | the comparison and the frame script run without the accept option | all files in the reference folder have the same bytes as before |
| X3 | render: Look comparison runs in CI (skip fails) | fault injection | L1 | automated | `ci.yml`, `nightly-tests.yml` and `env-gated.json` as committed; a test report in which the comparison is skipped | the workflow files are parsed; `verify-executed.mjs` reads the report | the unit test step of both workflows sets `DECK3D_LOOK_BROWSERS_PATH`; the script exits non-zero and names the test file |
| X4 | render: Look comparison runs in CI (selection) | EP | L1 | automated | a change of only `packages/deck3d/src/runtime/scene.ts` | the affected-test selection runs with the committed data files | the comparison test is selected |
| X5 | design D6 (browser path) | fault injection | L1 | automated | a child process whose `HOME` is an empty temp folder | the look module looks for Chromium, once with `DECK3D_LOOK_BROWSERS_PATH` set to the real browser folder, once without | found with the variable; not found without it (Linux and macOS default path) |

---

## Coverage summary

- Requirements covered: 7/7 delta requirements, plus the existing "Build budget" and design D5 and D6. "Every post card renders deterministically" is unchanged and stays covered by `packages/deck3d/src/render/__tests__/f27-post-pipeline.test.ts`.
- E11, F1 and F2 extend existing browser tests, which CI skips today (design D6). They run on a developer machine. In CI the approved `energy` frame covers `sao`.
- Scenarios by class: edge 13 · perf 0 · frontend 2 · error 5
- Scenarios by level: L1 20 · L2 0 · L3 0
- Scenarios by disposition: automated 20 · manual-only 0

## New infra needed

- none (the look module and its script are part of the change)
