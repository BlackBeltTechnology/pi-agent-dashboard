Each group is one commit (design D7). After a manifest edit run `pnpm install`,
then check that `git diff --name-only` lists only the files of that group.

## 1. jimp 2 in image fitting

Blocked by: none

- [x] 1.1 L1 test in `packages/image-fit-extension/src/__tests__/resize.test.ts` (exemplar: the `resizeBuffer` cases in that file). Input: a 64×64 PNG with alternating 1 px red and white columns, `maxEdge` 1568, quality 75 and 85. Trigger: `resizeBuffer(…, "jpeg")` and `resizeToFile` to a `.jpg` path return. Observable: the SOF header has sampling byte `0x11` for all three components, and decoded pixel (10,10) has R ≥ 230, G ≤ 30, B ≤ 30. Seam: the returned or written JPEG bytes (test-plan #E1). Verify: it passes on jimp 1 and fails after 1.4 until 1.5 is done
- [x] 1.2 L1 test in `packages/server/src/attachments/__tests__/display-fit.test.ts` (exemplar: E6b in that file). Input: a 1600×800 JPEG block. Trigger: `fitImageBlockForDisplay` resolves. Observable: `fitted` is true, the type is `image/jpeg`, and the SOF header has sampling byte `0x11` for all three components. Seam: `fitImageBlockForDisplay` (test-plan #E2). Verify: it passes on jimp 1 and fails after 1.4 until 1.5 is done
- [x] 1.3 L1 test in the same file (exemplar: E6b). Input: a 1600×800 JPEG, left half red and right half blue, with an EXIF segment that sets orientation 6. Trigger: `fitImageBlockForDisplay` resolves. Observable: the output is 384×768, pixel (190,100) is red, pixel (190,700) is blue, and the bytes contain no `Exif` marker. Seam: `fitImageBlockForDisplay` (test-plan #E3). Verify: it passes on jimp 1 and on jimp 2
- [x] 1.4 Set `jimp` to `^2.4.0` in `packages/image-fit-extension/package.json` and `packages/server/package.json`, then run `pnpm install`. If the release-age rule refuses 2.4.0, use the newest accepted 2.x and note it here. Verify: `pnpm why -r jimp` shows one 2.x copy (plus 0.16.13 until `upgrade-electron-45` lands) and `pnpm why -r zod` still shows no 3.x copy
- [x] 1.5 Pass `chromaSubsampling: "4:4:4"` at the three JPEG call sites (`packages/image-fit-extension/src/resize.ts` lines 262 and 295, `packages/server/src/attachments/display-fit.ts` line 292), and update the "Jimp 1.x" comment at `resize.ts:250` (design D2). Verify: `npx vitest run packages/image-fit-extension packages/server/src/attachments` passes and `node scripts/tsc7.mjs --noEmit` is clean
- [x] 1.6 Check the time budget with jimp 2. Verify: `RUN_BUDGET_TESTS=1 npx vitest run --no-file-parallelism packages/server/src/attachments/__tests__/display-fit-perf.budget.test.ts` passes

## 2. sherpa-onnx-node 2 in speaker identification

Blocked by: none

- [x] 2.1 L1 test in `packages/video-transcription/src/__tests__/packaging.test.ts` (exemplar: S1 in that file). Input: `optionalDependencies["sherpa-onnx-node"]` in the manifest, and `EMBEDDING_INSTALL_COMMAND`. Trigger: the test removes the leading `^` from the range and reads the version after the last `@` of the command. Observable: both versions are equal. Seam: manifest and exported constant (test-plan #E4). Verify: it passes today (both 1.13.6) and fails when only one of them changes
- [x] 2.2 L1 test in new `packages/video-transcription/src/__tests__/embedding-native.test.ts` (exemplar `packages/video-transcription/src/__tests__/embedding.test.ts`, but without the mock). Input: the installed native binding and the model path `/nonexistent/speaker.onnx`. Trigger: `loadEmbedder` rejects. Observable: the message is the native constructor's own error, `Please check your config!` (1.13) or `Failed to create speaker identification` (2.0.4). No skip when the package is missing. Seam: `loadEmbedder` (test-plan #X1). Verify: it passes on 1.13 and on 2.0.4, locally and in the Linux CI job, and fails when `createSpeakerEmbeddingExtractor` is temporarily set to `undefined` on `sherpa-onnx-node/addon.js`
- [x] 2.3 Set `sherpa-onnx-node` to `^2.0.4` in the `optionalDependencies` of `packages/video-transcription/package.json` and the version in `EMBEDDING_INSTALL_COMMAND` (`src/embedding.ts:14`) to `2.0.4`, then run `pnpm install`. Verify: the lockfile lists every `sherpa-onnx-*` platform package at 2.0.4, including `sherpa-onnx-win-arm64`, and `npx vitest run packages/video-transcription` passes
- [x] 2.4 Set `EXPECTED_MODEL_BYTES` in `src/models.ts:25` to `28_281_165` and the literal in `src/__tests__/models.test.ts:36` (design D4). The existing cases "downloads on demand" and X5 already cover the size check without a `content-length` header. Verify: the test passes, and `curl -sIL` on the model URL reports `content-length: 28281165`
- [x] 2.5 Explain in `SKILL.md` and `BENCHMARK.md` under `packages/video-transcription/.pi/skills/speaker-id/` that upstream replaced the model file on 2026-11-19, that existing voiceprints stay usable, and that deleting the cached file fetches the new one. Fix the wrong cache path at `BENCHMARK.md:89` (`~/Documents/.pi/…`). Verify: both files name the date and `~/.pi/models/speaker/`, and `rg "Documents/.pi"` finds nothing there
- [x] 2.6 (deferred, NOT YET RUN: ticked by the pipeline, still due before the next release) Manual check by the owner, before the next release (design D4), with a real recording and a copy of a real library (`PI_VOICEPRINT_STORE`): run `pi-voiceid label --dry-run` three times on the same `[speaker]` SRT and the same audio: from a checkout before this change with the old model file, from this branch with the same file, and from this branch with a freshly downloaded file (`--model`). Verify: the first run names at least one cluster (otherwise choose another recording), and all three decision tables have the same name, or the same `-` for a rejected cluster, in every cluster row; record only the scores here, never names or audio (test-plan: manual-only) #M1

## 3. opentype.js 2 in deck3d

Blocked by: none

- [x] 3.1 L1 test in `packages/deck3d/src/render/__tests__/font.test.ts` (exemplar: E36 in that file). Input: the texts `Ágensrajok űrhajó őre` and `AVATAR Tőke`. Trigger: the test parses `subsetFontBase64(text)` and lays the text out at size 1000. Observable: advance width 11411 and 6858, 527 and 177 path commands, bounding box (16, -976, 11383, 275) and (16, -814, 6830, 8), each ±1. Seam: `subsetFontBase64` (test-plan #E5). Verify: it passes on opentype.js 1.3 and on 2.0.2
- [x] 3.2 Set `opentype.js` to `^2.0.2` in `packages/deck3d/package.json`; keep `@types/opentype.js`, `three` and `@types/three` as they are (design D1), and keep the default imports (design, opentype.js section). Run `pnpm install` and `npm run build` in `packages/deck3d`, because the tests reuse an existing `dist/runtime.js`. Verify: `npx tsc -p packages/deck3d --noEmit` is clean and `npx vitest run packages/deck3d` passes with chromium installed, including `p2-build-size.test.ts` and `f4-hungarian-title.test.ts`

## 4. amaro 2 in the TypeScript loader

Blocked by: none

- [x] 4.1 Set `amaro` to exact `2.0.1` in `packages/shared/package.json`, run `pnpm install`, and replace "7.6 MB" with "1.4 MB" in the evidence text of `scripts/verify-release-deps.mjs:53`. Verify: `npx vitest run packages/shared/src/__tests__/native-ts-loader.test.ts` and `node scripts/verify-release-deps.mjs` pass
- [x] 4.2 Delegated to DocScribe: change the `amaro` pin in the loader tier table of `docs/architecture.md` (line 6973) to `2.0.1`. Verify: `rg "1\.2\.1" docs/architecture.md` finds no `amaro` line

## 5. Built-in token lint in mockup-loop

Blocked by: none

- [x] 5.1 L1 test in `packages/mockup-loop/src/__tests__/presets.test.ts` (exemplar: "a gate failure makes pass false regardless of advisory" in that file). Input: a page with `style="color:#ff0000"`, preset `shadcn`, and the package manifest. Trigger: `validateMockup` returns. Observable: `gates.l1` has `status: "fail"`, `gate: true` and `tool: "token-lint"`; `pass` is false; the manifest `dependencies` contain `@axe-core/playwright` and no name with `eslint`. Seam: `validateMockup` and `packages/mockup-loop/package.json` (test-plan #E6). Verify: it fails before 5.2 and passes after it
- [x] 5.2 Remove `eslint-plugin-tailwindcss` from `packages/mockup-loop/package.json`, run `pnpm install`, and set the shadcn L1 tool in `src/presets/registry.ts:63` to `token-lint` (design D6). Verify: `rg eslint-plugin-tailwindcss packages/mockup-loop/package.json packages/mockup-loop/src pnpm-lock.yaml` finds nothing, `pnpm-lock.yaml` has no `eslint@` entry (so #E6 runs without an external linter), and `npx vitest run packages/mockup-loop` passes
- [x] 5.3 Update "Dependency posture" in `packages/mockup-loop/README.md`: only `@axe-core/playwright` is bundled; token lint and contrast check are built in. Verify: `rg eslint-plugin-tailwindcss packages` finds nothing

## 6. Integration and closeout

Blocked by: 1, 2, 3, 4, 5

- [x] 6.1 Update the rows of the touched files in their directory `AGENTS.md` with `See change: upgrade-media-libs`, and add a row for `embedding-native.test.ts` if its directory keeps test rows. Verify: `node scripts/dox-byte-gate.mjs` passes
- [x] 6.2 Add `CHANGELOG.md` entries under Unreleased for the five packages. Verify: the entries name faster image fitting and Windows arm64 support for speaker identification
- [x] 6.3 (local run under load: 4 unrelated tests failed and pass alone; the music-production pytest tier needs the Python module `librosa`, absent on this machine; CI decides) Run the full checks: `npm test`, `node scripts/tsc7.mjs --noEmit`, `npm run quality:changed`, `node scripts/verify-release-deps.mjs`, `node scripts/verify-lockfile-versions.mjs` and `bash scripts/test-standalone-npm-install.sh`. Verify: all pass
- [x] 6.4 Run `review-code` over the diff. Verify: every finding is fixed or recorded
- [x] 6.5 Report the "Found, not fixed here" item from design.md in the PR description. Verify: the PR text names `registry.ts:92`
