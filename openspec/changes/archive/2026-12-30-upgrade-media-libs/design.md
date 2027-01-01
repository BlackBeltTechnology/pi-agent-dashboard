## Context

See proposal.md - Why. Versions were checked on npm on 2026-12-27. The spikes
ran on macOS arm64 with Node 26.13.1, outside the repo.

### Facts that depend on the blocker

- `bump-runtime-security-advisories` refreshes the lockfile first.
- **That refresh already removes `zod` 3** (it came through `jimp` 1). `^1.6.1` resolves to
  `jimp` 1.7.0, which uses `zod` 4. A trial refresh of our lockfile has one
  `zod`, 4.6.7, and its audit lists no `zod` advisory. A new npm install gets
  the same versions.
- After the refresh the starting versions are `jimp` 1.7.0, `sherpa-onnx-node`
  1.13.8 and `opentype.js` 1.3.5. On the checks for image size, subsampling,
  EXIF and alpha, `jimp` 1.7.0 behaves like 1.6.1.
- Its override rules and `pnpm install` procedure apply to every bump here. This
  change needs no override.

### Versions, floors and prebuilds

| Package | Target | Node | Licence | Native code |
|---|---|---|---|---|
| `jimp` | 2.4.0 | ≥ 22 | MIT | none |
| `sherpa-onnx-node` | 2.0.4 | not declared | Apache-2.0 | prebuilt, no install script |
| `opentype.js` | 2.0.2 | not declared | MIT | none |
| `amaro` | 2.0.1 | ≥ 22 | MIT | WebAssembly |

- The server needs Node 26 and pi needs ≥ 22.19, so no floor moves.
- `sherpa-onnx-node` 2.0.4 publishes macOS arm64/x64, Linux x64/arm64 and
  Windows x64/arm64/ia32. Windows arm64 is new.
- The system floors recorded in its binaries go down from 1.13.7 (highest value
  over all files of each platform package, read with `otool -l` and `strings`):
  - macOS arm64: 26.5 (onnxruntime; the addon says 14.0) → 11.0
  - macOS x64: 15.5 → 10.15
  - Linux x64: glibc 2.32 → 2.16. Linux arm64: glibc 2.17, unchanged
- No entry in `allowBuilds` or `knip.json` changes.
- `jimp` 2.4.0 was published on 2026-12-26. pnpm 11 waits one day by default
  before it accepts a new release.

### jimp 1 → 2

The spike ran the 194 existing tests of image-fit-extension and
`display-fit.test.ts` on both versions. All pass, and both source files
type-check without edits.

| Breaking or behaviour change | Effect here |
|---|---|
| JPEG below quality 90 now uses 4:2:0 colour | Hits `resize.ts:262`, `resize.ts:295` and `display-fit.ts:292` (D2) |
| PNG output picks the smallest lossless colour type | 11 % smaller over 24 repo PNGs, none larger. A synthetic alpha gradient grew from 3 KB to 397 KB |
| Partly transparent pixels in JPEG are blended with black instead of losing their alpha | Only a transparent PNG that misses the byte budget and falls to JPEG |
| PNG decode is limited to 100 megapixels | `display-fit.ts` already stops at 40. In image-fit a larger PNG falls back to the original file, as specified |
| Node 22 minimum | No effect |

Not used here: print, colour, blur, threshold, hash, crop, rotate and composite
changes, URL downloads, animated GIF output, WASM codecs.

- A 4032×3024 JPEG fits in less than half the time (306 instead of 677 ms; a
  second run gave 186 to 219 instead of 450 to 470 ms). 1.7.0 is as slow as 1.6.1.
- Phone photos stay upright: a 1600×800 JPEG with EXIF orientation 6 comes out as
  384×768 without EXIF on both versions.
- Loading the module took 75 to 153 ms instead of 39 to 121 ms (three runs).
- `npm audit`: 29 high entries for 1.6.1, all from `zod` 3. None for 1.7.0 or
  2.4.0.

### sherpa-onnx-node 1.13 → 2

- The release notes for 2.0.0 to 2.0.4 list no break in the speaker embedding
  API, and the package's `speaker-identification.js` is byte-identical.
- The spike embedded three synthetic voices with the cached model on 1.13.7,
  1.13.8 and 2.0.4. The cosine is 1.000000 and the largest difference is 1.6e-5.
- The library checks the model name and dimension
  (`packages/video-transcription/src/voiceprint.ts:393`). Neither changes, so
  nobody has to enroll again.
- `add-speaker-names-from-video` added `src/frames-cli.ts`. It imports
  `recordingId` from `voiceprint.ts` but not the native binding, so this bump
  does not touch it.

### The speaker model file changed upstream

This is independent of the version bump and already affects new installs.

- The release asset was replaced on 2026-11-19: 28,281,165 bytes instead of
  28,281,164, under the same name.
- Upstream PRs 4237 and 4241 explain it. With onnxruntime 1.28 or older, the old
  file gives a vector that depends on the clip length modulo 2 seconds. The new
  file fixes that. Both sherpa versions bundle onnxruntime 1.28.2.
- `EXPECTED_MODEL_BYTES` (`models.ts:25`) still holds the old size. Downloads
  work only because the server sends `content-length`, which takes precedence.

Old and new file compared at segment lengths that `pi-voiceid` uses:

| Segment | Old vs new file | Segment vs full clip, old | new | new segment vs old full clip |
|---|---|---|---|---|
| 1.2 s | 0.941 – 0.960 | 0.834 | 0.858 | 0.855 |
| 1.5 s | 0.972 – 0.978 | 0.885 | 0.886 | 0.883 |
| 2.0 s | 1.000 | 0.920 | 0.921 | 0.920 |
| 3.0 s | 0.937 – 0.959 | 0.935 | 0.963 | 0.961 |
| 5.0 s | 0.972 – 0.978 | 0.964 | 0.985 | 0.981 |

The last column is the mixed case: an old voiceprint matched with the new file.
It scores at most 0.004 below the pure new case and at most 0.002 below the pure
old case.

### opentype.js 1.3 → 2

- 2.0 adds colour and variable font support. 2.0.2 adds kerning from GPOS
  extension lookups.
- For the vendored Poppins font, five test strings (Hungarian accents, kerning
  pairs, ligatures) give identical outlines and widths.
- With `three` still at 0.160: the type check is clean with
  `@types/opentype.js` 1.3.10 (no 2.x types exist), and 307 render, IR and CLI
  tests pass.
- The deck runtime grows by 10.6 KB, inside the size budget in
  `p2-build-size.test.ts`.
- **Keep the default import** (`import opentype from "opentype.js"`). The ESM
  file of 2.0.2 lost its default export, but nothing here loads it: Node and
  Vitest use `main`, esbuild uses `browser` or `main`, and both point to the UMD
  file. Named imports would break the published CLI, where Node loads the package
  itself ("Named export 'Font' not found"). Checked with Node and with esbuild
  for both platforms.

### amaro 1 → 2

- 2.0 removes the transform mode. We only call `strip-only`
  (`packages/shared/src/platform/native-ts-hooks.mjs`).
- All 18 tests of `native-ts-loader.test.ts` pass on 2.0.1.

### eslint-plugin-tailwindcss 3 → 4

- `packages/mockup-loop/src/presets/registry.ts:63` uses the name as a label.
  `runL1` in `validators.ts` is a built-in scan for raw hex colours. Nothing
  imports the plugin, and `eslint` is not installed in this repo.
- Version 3.18.3 accepts Tailwind 3 and 4. Version 4 needs Tailwind 4 and
  `eslint` 9 or 10. The repo is on Tailwind 4.3.3.
- An npm install of version 3 is 8 MB in 42 packages. Version 4 is 50 MB in 121.

### three 0.160 → 0.188 (evidence for the split)

- 41 type errors in 13 files:
  - The global `THREE` type namespace is gone (34 errors in ten effect files).
  - `SAOPass` was removed without a WebGL replacement. The `deck3d-effects`
    spec requires the `sao` effect and names `SAOPass`.
  - `Reflector.camera` is gone; the floor mirror relies on it.
  - `SMAAPass`, `RoomEnvironment` and `ShapePath.toShapes` lost arguments.
- After a minimal patch, 833 tests pass and 3 fail. The deck is 623 KB larger
  (10.6 KB of it from opentype.js 2) and breaks the size budget in two tests. An
  image contrast test fails too.
- **Decks look different.** Surfaces and floor are much brighter, and one title
  is lost in glare. Similarity to today is 0.80 to 0.91 (SSIM) on the seven
  slides of the strategy-lab fixture. Two renders of the same version score
  0.997. `deck3d check` reports both as clean, so no gate catches it.
- 0.180.0 is the last version close to today's look: SSIM 0.98 to 0.99, `SAOPass`
  still present, two code edits plus the type imports. It still adds 476 KB.
- `npm audit` lists nothing for `three` 0.160.0.

## Goals / Non-Goals

**Goals**
- `jimp`, `sherpa-onnx-node`, `opentype.js` and `amaro` on their current major.
- Images, transcripts, voice matching and decks behave as they do today.
- Each bump can be rolled back alone (Migration Plan).

**Non-Goals**
- New features of the new majors (animated GIF fitting, WebP decoding, forced
  alignment, variable fonts).
- Moving `three` (`upgrade-three`).
- Changing the speaker model or the matching thresholds.

## Decisions

### D1 — `three` leaves this change (owner decision 2026-12-27)

- **Choice:** keep `three` and `@types/three` at 0.160. The separate change
  `upgrade-three` (a stub, to be planned with `plan-proposal`) owns the upgrade,
  including the lighting retune, the `sao` effect, the size budget and a visual
  comparison gate.
- **Why:** the other bumps need a few lines each. `three` needs design work and
  someone to judge the new look. Nothing makes it urgent.
- **Rejected:**
  - 0.188 here: it would hold back the small bumps.
  - 0.180.0 here: safe, but every deck grows by 476 KB with no visible gain.
  - One change per package: five pipelines for about 20 lines of code.

### D2 — JPEG output keeps full colour resolution

- **Choice:** pass `chromaSubsampling: "4:4:4"` at the three JPEG call sites.
- **Why:** most images are screenshots, and halved colour resolution blurs thin
  coloured text. Files are still 14 % smaller than with jimp 1 (24 PNGs at
  quality 75).
- **Rejected:** the new default. It saves another 12 %, but changes what the
  model and the user see.

### D3 — PNG output keeps the jimp 2 defaults

- **Choice:** no `colorType` or `filterType` option.
- **Why:** real images get smaller. The alpha gradient case is synthetic. In the
  server it is caught by the byte budget, which falls back to JPEG.
- **Rejected:** forcing RGBA, which loses the 11 % gain.

### D4 — Keep cached models and stored voiceprints (owner decision 2026-12-27)

- **Choice:** set `EXPECTED_MODEL_BYTES` to 28,281,165. Do not touch cached
  files or the library. The speaker-id skill explains the replaced file and how
  to refresh it (delete the cached file).
- **Why:** mixed old and new data scores almost the same as a clean library. Forcing a
  new enrollment would cost users work for no measured gain.
- **Accepted risk:** the library stores the model name, so it cannot tell the two
  files apart. The measurement used synthetic voices, not meeting audio. The
  owner checks one real recording (M1) before the next release.
- **Rejected:**
  - Blocking the merge on M1: new installs already download the new file today.
  - A new model identity with a digest: it would refuse every existing library.
  - Replacing cached files automatically: it changes results without notice.

### D5 — Bump `amaro`, keep loader tier 3

- **Choice:** exact pin 2.0.1.
- **Why:** tier 3 only runs on Node 23.0 to 23.1, which the server no longer
  supports. `raise-node-floor-to-26` still kept the tier on purpose, and the
  `native-ts-loader` spec requires it. This change respects that.
- **Rejected:** removing the tier and `amaro`. It touches a spec, a release gate
  and a smoke workflow, and belongs in its own cleanup.

### D6 — Remove `eslint-plugin-tailwindcss` (owner decision 2026-12-27)

- **Choice:** drop the dependency and label the L1 tool `token-lint`.
- **Why:** nothing loads it, and version 4 makes the unused install six times
  larger.
- **Rejected:**
  - Bump to 4: cost without effect.
  - Stay on 3: keeps 8 MB of unused packages and a misleading tool name.
  - Run the real plugin: a new feature that needs `eslint` and a config.

### D7 — One commit per package on the branch

Each commit holds the manifest, the lockfile and the code for one package, so
every bump is tested and reviewed alone. The pipeline squashes the PR, so these
commits do not exist on `develop`. Rollback therefore works by file list
(Migration Plan).

- **Rejected:** one PR per package. Five pipelines for about 20 lines of code.

### D8 — Move to jimp 2 although 1.7.0 has no advisory (owner decision 2026-12-27)

- **Choice:** bump to 2.4.0.
- **Why:** fitting an image takes less than half the time, PNGs get smaller, and
  the bump costs one option at three call sites.
- **Accepted risk:** the 2.x line is one month old.
- **Rejected:** staying on 1.7.0. It is safe and needs no work, but keeps the
  slower fit and an old major.

## Seams under test

- `packages/image-fit-extension/src/__tests__/{resize,extension,cache}.test.ts`:
  catch decode, resize, format and fail-open breaks. They miss colour
  subsampling, so E1 reads the sampling factors in the JPEG start-of-frame (SOF)
  header that `resizeToFile` and `resizeBuffer` return.
- `packages/server/src/attachments/__tests__/`: `display-fit.test.ts` catches
  byte-budget and failed-state breaks, `fit-worker-pool*.test.ts` worker loading,
  and the budget test slow fits. E2 and E3 add subsampling and EXIF rotation
  through `fitImageBlockForDisplay`.
- `tests/e2e/chat-attachment-two-phase.spec.ts`: catches a pasted image that is
  not fitted or not shown.
- `packages/video-transcription/src/__tests__/{embedding,models,packaging}.test.ts`:
  catch the size constant and the optional-dependency rule. E4 compares the
  install hint with the manifest.
- `loadEmbedder` with the real binding: the existing tests mock it. X1 reaches the
  native constructor and expects its own error for a missing model file. 1.13.8
  says `Please check your config!`, 2.0.4 says `Failed to create speaker
  identification`. If the addon loses the constructor, the error is `… is not a
  function` and X1 fails. All three were seen on macOS arm64; for the other
  platforms only the binaries were read. Real embedding needs the 28 MB model and
  stays manual (M1).
- `packages/deck3d/src/render/__tests__/`: catch font subset, glyph and deck size
  changes. E5 adds title width and outline through `subsetFontBase64`.
- `packages/shared/src/__tests__/native-ts-loader.test.ts`: forces tier 3, so it
  runs the real `amaro`.
- `packages/mockup-loop/src/__tests__/presets.test.ts`: catches L1 gate changes.
  E6 adds the reported tool name and the manifest. After task 5.2 the workspace
  holds neither `eslint` nor the plugin, so E6 runs without an external linter.
- `scripts/verify-release-deps.mjs`: catches a missing `amaro` or a drifted
  manifest.

## Risks / Trade-offs

- [jimp 2 is one month old and had eight releases] → the caret range takes
  fixes, the lockfile pins what we test, and image-fit fails open.
- [A native binding fails on a platform we did not test] → the dependency is
  optional and the error names the package. Only macOS arm64 was run; the other
  platforms were checked by reading the binaries.
- [A transparent PNG over the byte budget looks darker as JPEG] → rare, and
  jimp 1 dropped the transparency as well.
- [Two speaker model files share a name] → D4, with a manual check on a real
  recording (M1). `ship-change` moves manual rows to after the merge, and no gate
  enforces M1. The owner runs it before the next release (D4). New installs
  already use the new file today, and the two bindings give the same vectors.
- [An agent parses the old L1 tool name] → only the label changes, not `status`,
  `gate` or `pass`.

## Migration Plan

1. Land after `bump-runtime-security-advisories`.
2. One PR with the commits from D7, squashed on merge. Developers run `pnpm install` after pulling.
3. Users get the bumps with the next release. No data migration.

**Compatibility:** the published packages keep their Node floor. Voiceprint
libraries and cached models work in both directions.

**Rollback:** revert the squash commit for everything. For one package, undo only
its files: `git diff <squash>^ <squash> -- <files> | git apply -R`, then
`pnpm install`, which also corrects the lockfile.

| Package | Files to undo |
|---|---|
| `jimp` | both manifests, `resize.ts`, `display-fit.ts` |
| `sherpa-onnx-node` | the manifest, `embedding.ts`. **Not `models.ts`:** the new size belongs to the replaced model file, not to the binding |
| `opentype.js` | the manifest; then build deck3d again |
| `amaro` | the manifest, `verify-release-deps.mjs`, the pin in `docs/architecture.md` |
| `eslint-plugin-tailwindcss` | the manifest, `registry.ts`, `presets.test.ts`, the README, and `openspec/specs/mockup-loop-design-systems/spec.md` |

The other new tests pass on the old versions too and stay.
Images fitted by jimp 2 are ordinary PNG and JPEG files. Voiceprints written with
sherpa 2 can be read with 1.13, because the vectors are the same.

## Open Questions

None. The owner decided D1, D4, D6 and D8 on 2026-12-27.

## Found, not fixed here

- The `material-3` preset has the same misleading label: its built-in L1 scan
  reports `stylelint-scales`, which is not installed
  (`packages/mockup-loop/src/presets/registry.ts:92`). Task 6.5 reports it.
