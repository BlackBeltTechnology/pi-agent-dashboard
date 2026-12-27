## Context

`packages/deck3d` renders a deck to one offline `deck.html` with the whole runtime inlined. `three` is pinned at 0.160.0 (`packages/deck3d/package.json`).

All numbers below come from a planning spike on 2026-12-27 against current `develop`. It bundled the runtime against several `three` versions, rendered the fixture decks and compared frames with the scorer behind `deck3d compare` (`packages/deck3d/src/compare/ssim.ts`). SSIM is a similarity score; 1.0 means identical.

### What the spike corrects in the earlier evidence

- `SAOPass` is still in 0.187.0. Only 0.188.0 removes it.
- The look does not change at one point. Similarity to today on strategy-lab:

| Version | Lowest | Median |
|---|---|---|
| 0.180.0 | 0.983 | 0.984 |
| 0.182.0 | 0.919 | 0.951 |
| 0.185.1 | 0.737 | 0.864 |
| 0.187.0 | 0.743 | 0.872 |
| 0.188.0, untouched | 0.730 | 0.860 |
| 0.188.0, tuned | 0.979 | 0.985 |

- The failing image test (`packages/deck3d/src/render/__tests__/pptx-layers.test.ts:577`) is not about image quality. The stronger bloom washes out a slide with a white background. Fixing the bloom fixes the test.
- The 41 type errors in 13 files are confirmed. 34 of them are the missing global `THREE` namespace in ten effect files.

### Where the look change comes from

| Cause | Since | Effect here |
|---|---|---|
| `RoomEnvironment` sits 3.5 units lower | 0.183 | much more light from the environment map |
| Rough materials keep more energy; ambient light adds reflections | 0.181, 0.188 | cards and floor brighter |
| `UnrealBloomPass` output is linear in `strength`; before it was squared | 0.182 | bloom about 3x (dark) to 8x (light) stronger |
| Material `envMapIntensity` no longer affects `scene.environment` | 0.163 | our ten settings do nothing |
| The shadow map now uses `key.shadow.radius` (6 here); the old soft type ignored it | 0.182 | softer shadow edges |
| `Water` shader rewritten | after 0.180 | darker, smoother reflections |

### How close the tuned version gets on the effect slides

The strategy-lab table above covers the plain theme. For the effect slides of business-2031 the water floor was swapped for the mirror floor in both versions, so that only the rest is compared:

| Slide | SSIM to today |
|---|---|
| `agentgap`, `money`, `adoption`, `jagged` | 0.98 |
| `energy` (`sao`), `productivity` (selective bloom), `dealflow` (depth of field) | 0.96 to 0.97 |
| `security` (dot screen) | 0.94 |
| `compute` (god rays), `wrong` | 0.90, 0.86 |

So these slides are close to today, not identical. Glass bars and discs are lighter, and god rays are weaker.

### Deck size

Size in bytes as the CLI writes the deck. Limits: 2,883,584 and 6,291,456.

| Build | strategy-lab | business-2031 |
|---|---|---|
| 0.160, today | 3,094,883 | 3,133,378 |
| 0.188 | 3,707,743 | 3,746,238 |
| 0.188, minified | 1,883,510 | 1,922,005 |

- Today's strategy-lab deck is already over its limit. The size test does not see it: it embeds a reduced font (`packages/deck3d/src/render/__tests__/p2-build-size.test.ts`), while the CLI embeds the full one (`packages/deck3d/src/render/build.ts:75`).
- Minified frames are pixel-identical to unminified ones.

## Goals / Non-Goals

**Goals**
- `three` 0.188.0 with decks that look like today, water floor excepted.
- Every effect in the corpus keeps working, `sao` included.
- A later look change cannot land unnoticed.

**Non-Goals**
- A new look, WebGPU, or new `three` features.
- Changing the size limits or the wall-time budget.
- Restoring the old water.

## Decisions

### D1 — Go to 0.188.0 and match today's look (owner decision 2026-12-27)

- `three` and `@types/three` are both pinned to exactly `0.188.0`. Every minor release can change the look, so a lockfile refresh must not move it.
- Rejected:
  - a deliberately new look: a long design round with no request behind it.
  - 0.180.0: close to today without tuning, but the same work waits eight releases later.

### D2 — Four look settings

| Setting | Today | New |
|---|---|---|
| Height of `RoomEnvironment` before the environment map is made | 0 (built in) | set to 0 explicitly |
| `scene.environmentIntensity` | not used (1) | 0.55 dark, 0.70 light |
| Baseline bloom strength | `k * intensity` | `(k * intensity)²`, same `k` |
| Selective bloom, inner strength | 0.9 | 0.81 |

- The bloom rule corrects the strength exactly. The old pass multiplied its colour by an alpha that also contained `strength`; the new one multiplies by the constant 3 that this alpha worked out to. Squaring our value gives the same strength, and the effect's `intensity` parameter keeps its meaning. The blur itself also changed a little, so the glow has a slightly different shape.
- The two environment values are starting points. Task 4.1 may move them, and may set the shadow radius, before the owner approves the frames.
- The ten `envMapIntensity` settings are deleted: they have had no effect since 0.163. Restoring them per material by assigning `material.envMap` gained at most 0.004 SSIM, so it is not worth the code. The mockup's tuned column was made with that variant; the difference is not visible.
- `envReflections: false` keeps working, because it removes `scene.environment` altogether.

### D3 — Own copy of the `sao` pass (owner decision)

- `SAOPass.js`, `SAOShader.js` and `DepthLimitedBlurShader.js` from `three` 0.187.0 go to `packages/deck3d/src/runtime/vendor/three-sao/`. Only the import paths change. The folder holds the MIT licence text, the source version and a small `.d.ts`.
- The spike ran the copy on 0.188: `sao` changes a frame as much as today (SSIM 0.998 against the same slide without it, both versions).
- Vendored files are excluded from Biome and Knip, like the other vendored folders in `biome.json` and `knip.json`.
- Rejected: dropping the effect (existing decks lose it), and writing a new one (more code, new look).

### D4 — Minify the runtime, one build function

- The runtime is built in two places with the same options: `packages/deck3d/scripts/build-runtime.mjs` and `ensureRuntime()` in `packages/deck3d/src/render/index.ts:32`. With `minify` in only one of them, the same package version could write two different decks.
- One exported function owns the options. The build script becomes a `tsx` script that calls it, like `build:harvest`.
- `ensureRuntime()` returns an existing `dist/runtime.js` without checking its age. The visual check must therefore call the build function directly, or it could approve an old runtime.
- Other tests and the CLI keep using `dist/runtime.js` when it exists. After the bump and after minifying it must be rebuilt, or they test the old runtime (tasks 2.8 and 3.1).
- The bytes of the runtime depend on the installed `esbuild`, as they do today. The npm package ships a prebuilt runtime, so one published version always writes the same deck.
- Trade-off: code inside `deck.html` is no longer readable. Nobody edits it there; the sources are in the package.

### D5 — Adapting the call sites

- Effect files import the types explicitly (`import type * as THREE_NS from "three"`), as `packages/deck3d/src/fx/art3d.ts` already does.
- Floor mirror: `Reflector.camera` is gone. `getReflectionCamera(camera)` returns a clone of the view camera, including its layer mask at that moment. The scene code fetches it once for the deck camera and sets the content layer explicitly. Otherwise the mirror could lose the slide content.
- `PCFSoftShadowMap` becomes `PCFShadowMap`, which is soft since 0.182. `THREE.Clock` and `SVGLoader.createShapes` are deprecated and are replaced too, so a deck prints no warnings.
- We patch the text of three's shaders in eight places: four in `packages/deck3d/src/runtime/scene.ts` (the mirror's vertex shader and the floor veil) and four in `packages/deck3d/src/fx/art3d.ts:80-84`. A changed upstream line makes such a patch do nothing, silently. A small helper throws when its anchor text is missing. All anchors exist in 0.188.

### D6 — Visual check with approved frames (owner decision: blocking)

- **Frames (16):** strategy-lab, all seven slides dark and three light (`agens-munkafolyamat`, `javitasi-ciklus`, `mi-az-llm`); business-2031: `adoption`, `agentgap`, `energy`, `security`, `productivity`, `dealflow`. They cover flowcharts, the water floor, bloom, selective bloom, `sao`, depth of field and dot screen.
- **Render:** 960×540, deck clock at 2 s, Chromium with the SwiftShader software renderer on every host. Two software runs on one machine gave the same frames. `compute` and `wrong` are left out because their effects amplify small platform differences (`compute` differs by 1.15 in brightness between Mac and Linux, `wrong` scores 0.55).
- **Input:** the committed `strategy-lab.json` and `business-2031/deck.json`, never the Markdown. Parsing would run mermaid with host fonts and could move the layout.
- **Fonts:** card text uses the host's `sans-serif` (`packages/deck3d/src/runtime/text.ts:154`), so each host would draw other glyphs. The check loads the package's own Poppins file into the page and replaces `sans-serif` with it whenever the page sets a canvas font (an init script wraps the `font` setter of `CanvasRenderingContext2D`; a `@font-face` named `sans-serif` has no effect). This happens in the comparison only, never in a deck. Tested: two different host fonts then give identical frames (SSIM 1.000 instead of 0.985).
- **Storage:** 480×270 PNG, about 940 KB in total. References, shared module and script live in `src/render/__tests__/look/`, the tests directly in `src/render/__tests__/`. The npm package excludes both, so the `look` script works only in the repo, like `npm test`.
- **Limits:** per frame SSIM ≥ 0.985, mean absolute RGB difference ≤ 0.8 of 255 (both from `scoreFrame`), and difference of the mean luminance (Rec. 709 weights) ≤ 0.8 of 255.

| Compared with references from an Apple Silicon Mac | Lowest SSIM | Max colour diff | Max brightness diff | Frames failing |
|---|---|---|---|---|
| second run on the same Mac | 1.000 | 0.00 | 0.00 | 0 of 16 |
| Linux ARM container, 2 and 4 CPUs | 0.998 | 0.43 | 0.42 | 0 |
| Linux x86 container (the CI architecture) | 0.998 | 0.43 | 0.42 | 0 |
| Linux ARM container with Playwright 1.66.1, the version this change lands on (references from 1.62.1) | 0.998 | 0.43 | 0.42 | 0 |
| environment light +10 % | 0.996 | 1.43 | 1.47 | 15 |
| bloom off | 0.945 | 4.39 | 3.66 | 7 |

  SSIM alone would miss a brightness drift, so all three limits are needed.
- **Approval:** one script renders the frames and writes a before/after page. `--accept <folder> --by <name>` copies the frames of that folder, the ones the approver saw, to the reference images and writes `approval.json` with the `three` version, the date and the approver. A second test, without a browser, fails when `approval.json` names another `three` version than the installed one. (`three` does not export its `package.json`; the version is read from the file next to the resolved module.) So a version bump always needs a new approval, even on a host without Chromium.
- **On failure** the test names each frame with its three numbers, keeps the rendered frames in a temp folder and prints the commands for the before/after page and for accepting. A missing reference names the slide and the accept command. A version mismatch names both versions and the accept command.
- **Where it runs:** in the unit test shards of the pull request and nightly workflows, which install Chromium for deck3d.
  - Today the deck3d browser tests are skipped there without notice: the tests run under a throwaway `HOME`, and Playwright looks for browsers below `HOME`. The shard stays green.
  - The check gets its own variable, `DECK3D_LOOK_BROWSERS_PATH`, set in the test step of both workflows. The shared module copies it to `PLAYWRIGHT_BROWSERS_PATH` before it loads Playwright.
  - The test file is listed in `scripts/test-selection/env-gated.json`. A listed file may not skip a test in a shard, so a missing browser fails the job.
  - The release workflow and other hosts do not set the variable and skip the comparison without Chromium. The approval record is checked everywhere.
  - Switching on the other skipped deck3d browser tests is a separate change: it adds many minutes of software rendering to every run.
- **Test selection:** pull requests run only the tests that a change can reach. The runtime is bundled from a path, so the selector cannot see that the check depends on `scene.ts` or `post.ts`; a simulated change to them did not select a comparable test. An entry in `scripts/test-selection/triggers.json` maps `packages/deck3d/**` to the check.
- **Time:** about 45 s on a developer machine, 85 s in a Linux container with two CPUs. One browser for all frames and an explicit timeout of 5 minutes; the package default is 60 s.
- Rejected: `deck3d compare` as the gate (it is a user command with an SSIM limit of 0.85, far too loose here), and Playwright's built-in snapshots (one reference set per platform, and the package tests run in Vitest).

### D7 — Owner approval before the reference images are committed

- The approval page shows more than the check compares: the 16 frames plus `compute`, `wrong`, `money` and `jagged`, where the difference to today is largest or the check is blind.
- The before frames come from `three` 0.160 and are rendered first, before the bump. They stay in `packages/deck3d/.deck3d/look-before/`, which git ignores and which survives a break until the owner answers.
- Approval is an ordinary task in the middle of the change, not a deferred one. The visual check cannot pass without it.
- The session shows the page and asks. Without a person present it stops and hands back; it never approves by itself.

## Risks / Trade-offs

- [Linux CI renders other than measured in the containers] → The limits are almost twice the measured noise, and the pull request job runs the check and may not skip it, so a surprise blocks this change and not a later one. A limit may only be loosened with the measured numbers written into this file, and the drift and bloom cases of the table must still fail.
- [The software renderer changes with a Chromium update] → Playwright is pinned exactly by `bump-runtime-security-advisories`, so this shows up in the bump that causes it.
- [Later `three` releases break the copied `sao` files] → They still import `Pass.js` and `CopyShader.js` from three's examples, which `three` may remove as well. The build then fails, and the `sao` frame shows a changed result. Both files are small enough to copy too.
- [A deck-local effect uses an API that is gone] → Noted in the README with the version. The deck names an effect that fails to start in the browser console (`packages/deck3d/src/runtime/index.ts:266`) and shows the slide without it.
- [Glass bars and discs are lighter than today, god rays are weaker] → Visible on `adoption` and `compute`; both are on the approval page, and the owner can send them back for tuning.

## Migration Plan

- Lands after `bump-runtime-security-advisories`, on its lockfile and Playwright pin.
- If `upgrade-media-libs` or `upgrade-mermaid-13` lands first, render the before frames on that state. If this change lands first, the visual check also guards those two; a frame they move on purpose needs a new approval.
- No data migration. Rollback is a revert of the merge commit; rebuild `dist/runtime.js` afterwards.

## Open Questions

None.
