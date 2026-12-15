# Proposal

## Why

`npm run knip:ratchet` is currently failing on committed `develop` (`exports` 242 > 231), and local working trees with untracked skill assets (such as `packages/skap/.pi/skills/skap/assets/*.asset.js`) also trip `files` (3 > 0). Across the workspace, Knip reports 446 dead-code findings in 268 files (3 unused files, 242 unused exports, 189 unused types, 12 duplicate exports). Leaving high legacy ceilings in `knip-baseline.json` creates noisy `npm run knip` output and hides incremental dead-code drift until a class trips its ceiling.

## What Changes

- **Phase 1 — Unblock the ratchet (`files` 3 → 0, `exports` 242 → ≤231)**:
  - Add `**/.pi/skills/**/assets/**` to `ignore` in `knip.json` so non-runtime skill assets (e.g., `packages/skap/.pi/skills/skap/assets/*.asset.js`) are not misclassified as dead JS/TS modules, and fix `scripts/__tests__/knip-harness.test.mjs` so it does not fail when `files` is `0`.
  - Un-export or delete the ≥11 newly-added unused exports that pushed `exports` over its 231 ceiling.
- **Phase 2 — Zero out duplicate exports (`duplicates` 12 → 0)**:
  - Remove the redundant named `export` on `registerPlugin` across all 12 plugin server entry files (the 11 Knip-flagged `packages/*-plugin/src/server/index.ts` and `packages/apple-tools/src/server/index.ts`, plus `packages/agent-teams-plugin/src/server/index.ts` which currently suppresses Knip with `/** @alias */`) — `loadServerEntries` (`packages/dashboard-plugin-runtime/src/server/loader.ts:905-909`) invokes `mod.default(ctx)` only, matching `dashboard-plugin-loader/spec.md:474-478`. Update test files importing `{ registerPlugin }` to default import.
  - Deduplicate `FlowInputWiring` / `FlowInputWiringClaim` in `packages/flows-plugin/src/client/FlowInputWiring.tsx` by keeping `FlowInputWiringClaim` (preserving `package.json` manifest + generated `plugin-registry.tsx`) and updating `FlowInputWiring.test.tsx`.
  - Lower `knip-baseline.json` `counts.duplicates` from `12` to `0`.
- **Phase 3 — Package-by-package burn-down of unused exports (`231 → 0`) and unused types (`189 → 0`)**:
  - Clean findings in three verifiable batches, lowering `knip-baseline.json` after each batch so the ratchet locks in progress:
    1. **Batch A (smaller packages, plugins, and test helpers)**: `packages/electron` (27), `packages/kb` (26), `tests/` (20), `packages/video-transcription` (18), `packages/mockup-loop` (16), and the remaining 24 packages/plugins (~83 findings).
    2. **Batch B (`packages/client`)**: 56 unused exports + 53 unused types (109 findings).
    3. **Batch C (`packages/server`)**: 68 unused exports + 64 unused types (132 findings).
  - For each finding, classify cleanly as **un-export** (still used within its module), **delete** (truly dead code), or **root in `knip.json`** (genuine dynamic/public entry Knip cannot trace).
  - Drive `knip-baseline.json` to `{ files: 0, exports: 0, types: 0, duplicates: 0, enumMembers: 0 }`.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `dead-code-detection`: Tighten the per-class baseline ratchet to a zero-debt ceiling across all gated classes (`files`, `exports`, `types`, `duplicates`, `enumMembers`), standardize plugin server entries to a single default export (`registerPlugin`) with no duplicate named export, and ensure skill asset fixtures (`**/.pi/skills/**/assets/**`) are not misclassified as dead source files.

## Discipline Skills

- `code-simplification`: Removing unused exports, unused types, duplicate re-exports, and dead helpers across 31 packages without altering runtime behaviour.
- `review-code`: Non-trivial cross-package cleanup before commit; verify no public package entrypoint or dynamically-loaded symbol is broken.

## Impact

- **Code**: `knip.json`, `knip-baseline.json`, and ~268 source/test files across `packages/server`, `packages/client`, `packages/electron`, `packages/kb`, `packages/video-transcription`, `packages/mockup-loop`, `tests/`, and 24 plugin/helper packages.
- **Verification**: `node scripts/knip-config.mjs`, `node scripts/tsc7.mjs --noEmit`, `npm test`, and `npm run knip:ratchet` after every batch.
- **Compatibility**: Internal workspace modules only for Phases 1 & 3 (0 of the 431 unused exports/types sit in any `package.json` `exports`/`main`/`bin` entry file). In Phase 2, removing the redundant named `registerPlugin` export from published plugin `./server` entries (`packages/*-plugin/src/server/index.ts`, `packages/apple-tools/src/server/index.ts`) aligns with the documented default-export contract (`dashboard-plugin-loader/spec.md:474-478`) and is a minor breaking change only for unofficial external callers using `import { registerPlugin } from "<pkg>/server"`.
- **Docs**: `Docs: none - internal static-analysis dead-code cleanup; no user-visible UI, CLI, settings, or API changes.` (Internal engineering doc `docs/code-quality.md` baseline table is refreshed via `DocScribe` in task 6.1.)
