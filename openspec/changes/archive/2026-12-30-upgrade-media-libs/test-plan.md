# Test Plan — upgrade-media-libs

Stage: design   Generated: 2026-12-27

Sources: the `mockup-loop-design-systems` delta (2 requirements), design D1, D2,
D4 and D6, and the breaking-change tables in design.md. The expected values were
measured in a spike on the old and the new versions. No clarification gaps. The
owner confirmed D1, D4, D6 and D8 on 2026-12-27.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | D2 JPEG keeps full colour resolution (image-fit) | EP over quality below 90 | L1 | automated | 64×64 PNG, alternating 1 px red and white columns; quality 75 and 85 | `resizeBuffer(…, "jpeg")` and `resizeToFile` to `.jpg` return | JPEG SOF sampling byte is `0x11` for all three components; pixel (10,10) has R ≥ 230, G ≤ 30, B ≤ 30 (the jimp 2 default gives `0x22` and 167/39/40) |
| E2 | D2 JPEG keeps full colour resolution (server display fit) | EP | L1 | automated | 1600×800 JPEG block | `fitImageBlockForDisplay` resolves | `fitted` true, `image/jpeg`, SOF sampling byte `0x11` for all three components |
| E3 | Goal "images behave as they do today": phone photos stay upright | EP (rotated EXIF) | L1 | automated | 1600×800 JPEG, left half red, right half blue, EXIF orientation 6 | `fitImageBlockForDisplay` resolves | 384×768; pixel (190,100) red, pixel (190,700) blue; no `Exif` marker in the bytes |
| E4 | sherpa bump: install hint names the shipped version | decision table (both moved / one moved) | L1 | automated | `optionalDependencies["sherpa-onnx-node"]` and `EMBEDDING_INSTALL_COMMAND` | `packaging.test.ts` compares the two versions | versions are equal; changing only one fails |
| E5 | Goal "decks behave as they do today": title layout (opentype.js 2 reads more kerning tables) | regression across the bump | L1 | automated | `Ágensrajok űrhajó őre`; `AVATAR Tőke` | parse `subsetFontBase64(text)`, lay out at size 1000 | advance 11411 / 6858; 527 / 177 path commands; box (16,-976,11383,275) / (16,-814,6830,8), ±1 |
| E6 | mockup-loop-design-systems "Token-lint gates when a linter exists", "Token-lint needs no external linter", bundled-validator sentence (D6) | decision table | L1 | automated | page with `color:#ff0000`, preset `shadcn`; `packages/mockup-loop/package.json`; no `eslint` and no Tailwind eslint plugin in the workspace (task 5.2) | `validateMockup` returns | `gates.l1` = fail, gate, tool `token-lint`; `pass` false; `dependencies` contain `@axe-core/playwright` and no name with `eslint` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | sherpa bump: the real native binding loads and exports the extractor | fault discovery on the real binary | L1 | automated | a binding that does not load, or an addon without the constructor; provoked with the missing model `/nonexistent/speaker.onnx` | `loadEmbedder` rejects | the message is the native constructor's own error: `Please check your config!` (1.13) or `Failed to create speaker identification` (2.0.4); a missing binding (`could not be loaded`) or a missing native constructor (`is not a function`) fails; no skip when the package is missing |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | D4 stored voiceprints keep matching with the new binding and the replaced model file | regression on real speech | — | manual-only | a real recording and a copy of a real voiceprint library (personal data, so not available to CI) | `pi-voiceid label --dry-run` on the same SRT and audio: before the change, after it with the old model file, and after it with the new file | [judgment: the first run names at least one cluster; every cluster gets the same name, or the same rejection, in all three runs] |

---

## Covered by existing tests (no row)

- Decode, resize, aspect ratio and fail-open, including PNGs that jimp 2 refuses
  to decode: `packages/image-fit-extension/src/__tests__/{resize,extension}.test.ts`.
- Byte budget, animated GIF and failed state: `display-fit.test.ts`. Real worker
  thread: `fit-worker-pool.test.ts`. Time budget:
  `display-fit-perf.budget.test.ts` (nightly lane).
- Pasted image is fitted and shown: `tests/e2e/chat-attachment-two-phase.spec.ts`
  (F1/F2).
- Model size constant, and exact and truncated downloads without a
  `content-length` header: `models.test.ts`. Missing binding:
  `embedding.test.ts`.
- Font subset, Hungarian glyphs, deck size, deterministic output: `font.test.ts`,
  `f4-hungarian-title.test.ts`, `p2-build-size.test.ts`,
  `p3-render-determinism.test.ts`.
- `amaro` in loader tier 3: `native-ts-loader.test.ts`.

## Coverage summary

- Requirements covered: 2/2 delta requirements; D2, D4, D6; goal "behave as they do today"
- Scenarios by class: edge 6 · perf 0 · frontend 0 · error 1 · manual 1
- Scenarios by level: L1 7
- Scenarios by disposition: automated 7 · manual-only 1

## New infra needed

- none
