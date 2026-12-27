## Why

`packages/deck3d` is pinned to `three` 0.160; the latest is 0.188.0. There is no security pressure (`npm audit` lists nothing for 0.160.0). The reason to move is the growing gap: the longer we wait, the more look changes arrive at once.

Moved without care, the upgrade changes every deck: surfaces get much brighter and one title is lost in glare. Nothing in the repo notices this today; `deck3d check` still reports "clean".

## What Changes

- `three` and `@types/three` go to 0.188.0, both pinned exactly. The call sites are adapted.
- Lighting and bloom are tuned so that decks look like today (owner decision 2026-12-27). A spike reached a similarity (SSIM) of 0.98 to 0.99 on the default theme; untouched it is 0.73 to 0.90.
- The `sao` effect stays. `three` 0.188 removed `SAOPass`, so the package carries its own copy of the last version (three files, MIT; owner decision).
- The deck runtime is minified. The strategy-lab deck shrinks from 3.09 MB to 1.88 MB, although `three` itself grows. The size limits stay as they are (owner decision). Today's deck is over its limit without anyone noticing, because the size test measures a smaller test-only deck; the test now measures what the CLI writes.
- Decks with a water floor get the new water of `three`: darker and smoother reflections (owner decision). On the effect-heavy sample slides small differences remain (similarity 0.94 to 0.98; 0.90 with god rays and 0.86 on the slide `wrong`); the owner judges them in the approval.
- New visual check in the test suite: 16 fixture frames are compared with approved reference images, and a difference fails the run (owner decision).
- The owner approves the final frames before the reference images are committed.

Mockup: openspec/changes/upgrade-three/mockups/2026-12-27-deck-look (in this change)

Not in this change:

- A new look, new `three` features, or the WebGPU renderer.
- The other deck3d browser tests. They are skipped in CI today (design D6); switching them on needs its own change.
- `opentype.js` (`upgrade-media-libs`) and mermaid (`upgrade-mermaid-13`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `deck3d-effects`: "Post corpus content" no longer ties `sao` to the class that `three` removed. "v1 corpus content" still listed `n8ao`, the old name of `sao`; that is corrected.
- `deck3d-render`: new requirements for the approved look and for one minified runtime build.

## Impact

- Files: `packages/deck3d` (`package.json`, runtime, ten effect files, build script, tests, README, AGENTS.md rows), `pnpm-lock.yaml`, `biome.json`, `knip.json`, `scripts/test-selection/triggers.json` and `env-gated.json`, `.github/workflows/ci.yml` and `nightly-tests.yml` (one variable each), `docs/architecture.md` and `docs/ci.md` (via DocScribe).
- Users:
  - Newly rendered decks are about 40 % smaller and look close to today. The water floor changes visibly.
  - Existing `deck.html` files carry their own runtime and do not change.
  - Deck-local effects (`local:`) get the new `three` through `ctx.THREE` on the next render. An effect that uses a removed API must be adapted by its author.
- Tests: the visual check adds about 45 s on a developer machine and runs in the job that already installs Chromium. Every pull request that touches `packages/deck3d` runs it, and there it may not be skipped.
- Rollback: revert the commit. Decks rendered in between keep working.
- Related: `bump-runtime-security-advisories` (blocker), `upgrade-media-libs`, `upgrade-mermaid-13`.
- Docs: none - deck3d has no end-user page on the docs site and is not in the feature catalog. Developer docs are updated here (README, AGENTS.md rows, `docs/architecture.md`, `docs/ci.md`).

## Discipline Skills

- `performance-optimization`: deck size and render time.
- `stable-tests`: the visual check must not be flaky.
- `doubt-driven-review`: the pinned look values and limits, before they are approved.
- `review-code`: before commit.
