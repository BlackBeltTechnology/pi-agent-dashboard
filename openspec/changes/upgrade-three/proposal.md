## Why

`three` and `@types/three` in `packages/deck3d` are at 0.160; the latest `three` is 0.188.0. A spike for `upgrade-media-libs` showed that this bump changes how every deck looks, so the owner moved it to its own change (owner decision 2026-12-27). There is no security pressure: `npm audit` lists nothing for 0.160.0.

This is a scoped stub on purpose. Plan it with `plan-proposal` before implementation. The plan must read the `three` migration guide for 0.161 to 0.188, re-check the latest version, add the spec deltas and resolve the `Docs:` and `Mockup:` lines.

## What Changes

- Bump `three` and `@types/three` in `packages/deck3d` and adapt the call sites.
- Retune lighting, materials and floor, so that decks look as intended on the new version.
- Decide what happens to the `sao` effect, because `SAOPass` is gone.
- Decide on the deck size budget.
- Add a visual comparison gate. Today no check notices that decks look different.

Evidence from the spike (0.160.0 → 0.188.0):

- 41 type errors in 13 files:
  - The global `THREE` type namespace is gone (34 errors in ten effect files).
  - `SAOPass` was removed without a WebGL replacement (`packages/deck3d/src/runtime/post.ts:23`).
  - `Reflector.camera` is gone; the floor mirror relies on it.
  - `SMAAPass`, `RoomEnvironment` and `ShapePath.toShapes` lost arguments.
- After a minimal patch, 833 tests pass and 3 fail: two size budget tests and one image contrast test. The spike deck is 623 KB larger, 10.6 KB of it from `opentype.js` 2.
- Surfaces and floor are much brighter, and one title is lost in glare. Similarity to today is 0.80 to 0.91 (SSIM) on the seven slides of the strategy-lab fixture; two renders of the same version score 0.997. `deck3d check` still reports "clean".
- 0.180.0 is the last version close to today's look: SSIM 0.98 to 0.99, `SAOPass` still present, two code edits plus the type imports. It adds 476 KB per deck with no visible gain.

Questions for planning:

- Go to the latest version with a new look, or stop at 0.180.0?
- Replace the `sao` effect, or remove it from the corpus?
- How much may a deck grow?

## Capabilities

### New Capabilities

TBD during planning (possibly the visual comparison gate).

### Modified Capabilities

- `deck3d-effects`: "Post corpus content" requires the `sao` card and names `SAOPass`.
- Others TBD during planning.

## Impact

- Packages: `packages/deck3d` (runtime, effects, fixtures, README), `pnpm-lock.yaml`.
- Users: newly rendered decks can look different. Existing `deck.html` files carry their own runtime and do not change.
- Related: `bump-runtime-security-advisories` (blocker), `upgrade-media-libs` (evidence in its design.md, "three 0.160 → 0.188"), `upgrade-mermaid-13`.
- Docs: TBD during planning.
- Mockup: TBD during planning. The look changes, so expect a before/after round with the owner.

## Discipline Skills

- `performance-optimization`: deck size budget and render time.
- `stable-tests`: a visual comparison gate must not be flaky.
- `review-code`: before commit.
