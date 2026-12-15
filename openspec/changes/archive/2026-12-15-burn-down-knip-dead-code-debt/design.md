# Design — Burn Down Knip Dead-Code Debt

## Context

See `proposal.md` — Why.

Current measured state on `develop` (`npx knip --reporter json --no-progress`):
- `files`: **3** (baseline `0`, +3) — all 3 in untracked `packages/skap/.pi/skills/skap/assets/*.asset.js`
- `exports`: **242** (baseline `231`, +11) — 220 in production `src/`, 22 in `tests/` / `__tests__/`
- `types`: **189** (baseline `189`, 0) — 178 in production `src/`, 11 in `tests/` / `__tests__/`
- `duplicates`: **12** (baseline `12`, 0) — 11 plugin `src/server/index.ts` (`registerPlugin | default`) + 1 `packages/flows-plugin/src/client/FlowInputWiring.tsx` (`FlowInputWiring | FlowInputWiringClaim`)
- `enumMembers`: **0** (baseline `0`, 0)

`packages/dashboard-plugin-runtime/src/server/loader.ts:905-909` loads every plugin server entry via `const mod = await import(...)` and `await mod.default(ctx)` and rejects modules without a default function export. It never reads a named `registerPlugin` export. In addition to the 11 Knip-flagged plugin server entries, `packages/agent-teams-plugin/src/server/index.ts:23,63-64` carries the same named+default pattern (hidden from Knip by `/** @alias */`).

## Goals / Non-Goals

### Goals
- Restore `npm run knip:ratchet` to green immediately (Phase 1) and drive all five gated classes in `knip-baseline.json` to `0` (Phases 2–3).
- Lock in progress incrementally by lowering `knip-baseline.json` after each completed batch.
- Preserve all published package entrypoints (`exports`/`main`/`bin`), runtime-loaded paths, and test coverage.

### Non-Goals
- Refactoring surrounding code or fixing unrelated Biome warnings in touched files (follow the surgical-change rule).
- Changing Knip's dependency-class policy (Biome `noUndeclaredDependencies` remains the sole owner).
- Adding Knip to `npm run quality:changed` (Knip stays whole-graph only).

## Decisions

### D1 — Classification rule for every unused export / type (durable)
Every finding in `exports` or `types` is resolved by applying this ordered decision rule:
1. **Dynamic / external caller Knip cannot see** (e.g., `package.json` `exports`, runtime `import()` by string path, Electron IPC preload, Vite/Rollup entry) → root the entry in `knip.json` (or `scripts/knip-config.mjs`) and document why.
2. **Referenced within its own file only** → remove the `export` keyword (keep the declaration module-private). This is the expected resolution for the vast majority of findings (internal constants, helper functions, and local interfaces).
3. **Zero references anywhere in the repo** (confirmed after removing `export` via `tsc7 --noEmit` / Biome `noUnusedVariables`) → delete the dead symbol (and any dead helper/import it leaves behind).

*Alternative considered*: Bulk-adding `/** @public */` or `ignoreExportsUsedInFile: true` in `knip.json`. Rejected — `ignoreExportsUsedInFile` hides accidental public-API leakage and leaves module boundaries blurry, whereas un-exporting makes module boundaries explicit and lets TypeScript/Biome catch truly dead code once un-exported.

### D2 — Single default export for plugin server entries & `FlowInputWiringClaim` dedup
Convert all 12 plugin `src/server/index.ts` files (the 11 Knip-flagged plugins plus `packages/agent-teams-plugin/src/server/index.ts:23,63-64`) from `export function registerPlugin(...) {} export default registerPlugin;` to `export default function registerPlugin(...) {}`. Update all test files that imported `{ registerPlugin }` (including cross-package `packages/flows-plugin/src/__tests__/flows-run-finalizes-on-forwarded-completion.test.ts:25` and `packages/agent-teams-plugin/src/server/__tests__/{inproc-wiring,register-plugin}.test.ts`) to `import registerPlugin from ...`.

For `packages/flows-plugin/src/client/FlowInputWiring.tsx:79,243`, keep `FlowInputWiringClaim` (referenced by `packages/flows-plugin/package.json:194-195` and `packages/client/src/generated/plugin-registry.tsx:579`), remove the duplicate `export` on `FlowInputWiring`, and update `packages/flows-plugin/src/__tests__/FlowInputWiring.test.tsx:9` to import `FlowInputWiringClaim`.

*Alternative considered*: Disabling Knip's `duplicates` class. Rejected — `duplicates` caught real redundant aliases (`EmlPreview`/`PdfPreview` in #510 and `FlowInputWiring`/`FlowInputWiringClaim` here).

### D3 — Skill asset exclusion in `knip.json`
Add `**/.pi/skills/**/assets/**` to `ignore` in `knip.json` so non-runtime skill assets (templates, CAD/geometry assets, fixtures) are not flagged as dead JS/TS modules at either repo root or package scope, while keeping `.pi/skills/**/scripts/**` intact. Verify before committing that ignoring the 5 tracked files under `packages/eng-disciplines/.pi/skills/**/assets/**` does not alter usage tracking or break `scripts/__tests__/knip-scan.test.mjs`.

### D5 — Docker harness parity test at `files: 0`
`scripts/__tests__/knip-harness.test.mjs:112-114` currently asserts `expect(host.size).toBeGreaterThan(0)` on `unusedFiles(scanHost())`, which fails whenever `files === 0` (already the committed baseline since `8a0b0a203`). Update `#H1` in `scripts/__tests__/knip-harness.test.mjs` to assert `Array.isArray(report?.issues)` on both parsed JSON reports (so an errored `{}` payload masked by `|| true` cannot silently pass) and assert that their `unusedFiles` sets are identical (`expect([...container].sort()).toEqual([...host].sort())`), allowing empty-set parity (`[] === []`) per `openspec/specs/ci-cd-pipeline/spec.md:475-504`.

### D4 — Batched burn-down with per-batch ratchet tightening
Execute in 5 ordered commits/checkpoints (Phase 1 unblock → Phase 2 duplicates → Batch A small packages/plugins/tests → Batch B `packages/client` → Batch C `packages/server`). After each batch:
1. Run `node scripts/tsc7.mjs --noEmit`.
2. Run `npm test`.
3. Run `npx knip --reporter json --no-progress` to measure new counts.
4. Lower `knip-baseline.json` to the new counts and verify `npm run knip:ratchet` exits 0.

```mermaid
flowchart LR
    P1["Phase 1: Unblock\nfiles 3→0, exports ≤231"] --> P2["Phase 2: Duplicates\nduplicates 12→0"]
    P2 --> BA["Phase 3A: Plugins, tests,\nelectron, kb, video, mockup"]
    BA --> BB["Phase 3B: packages/client\n(109 findings)"]
    BB --> BC["Phase 3C: packages/server\n(132 findings)"]
    BC --> Z["Baseline 0/0/0/0/0\nknip:ratchet green"]
```

## Risks / Trade-offs

- **Removing an export that an external consumer or dynamic import relies on** → Mitigation: check `package.json` `exports`/`main`/`bin` and run `rg` across the monorepo (including `mockups/`, `scripts/`, `docker/`, `qa/`) before un-exporting or deleting; run full `tsc7 --noEmit` + `npm test` + `npm run build` per batch.
- **Un-exporting a symbol reveals it is completely unused in-file (triggering Biome `noUnusedVariables`)** → Mitigation: run `npm run quality:changed` (or `biome lint` on touched files) after each batch and delete newly-exposed dead code rather than suppressing warnings.
- **Large diff across 268 files risks merge conflicts with concurrent branches** → Mitigation: split into focused package-scoped batches (Phases 1 → 2 → 3A → 3B → 3C) that each leave the tree green and lower `knip-baseline.json` monotonically.
- **Untracked `packages/skap/` in local working tree** → Mitigation: ignore `**/.pi/skills/**/assets/**` in `knip.json` so the rule holds whether or not `packages/skap/` is committed; verify `knip:ratchet` both with and without untracked skill assets.

## Migration Plan

No runtime migration or data-model change. Rollback is a standard `git revert` of any individual batch commit (each batch is self-contained with its matching `knip-baseline.json` update).

## Open Questions

None blocking planning. During Phase 3, if any individual symbol turns out to be part of an intentionally published package API (e.g., `@blackbelt-technology/pi-dashboard-shared` or `@blackbelt-technology/pi-dashboard-plugin-runtime`), it is rooted in `knip.json` per D1 rather than un-exported.
