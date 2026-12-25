## Why

The client/plugin build and test toolchain is one or two majors behind: `vite` 6.4 → 8.4, `@vitejs/plugin-react` 4.7 → 6.4, `vitest` and `@vitest/coverage-v8` 4.1 → 5.1, `jsdom` 29 → 31, `@testing-library/jest-dom` 7 → 8. Vite 6 is out of its security-patch line once 8 is current (the critical vite advisory fixed by `bump-runtime-security-advisories` landed only as a 6.4.x backport).

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump the six packages together. Vite, plugin-react and vitest share peer ranges, so they must move as a set.
- Re-check `vite.config.ts` of client, shell, team-app, welcome, electron and dashboard-plugin-runtime (`manualChunks`, `build.rollupOptions`; Vite 7+ moved to Rolldown, so check rollup-only options).
- Re-check `vitest.config.ts`, `vitest.workers.ts`, `vitest.budget-exclude.ts` and the jsdom environment setup against vitest 5 and jsdom 31.
- Keep the speed-up gains of `speed-up-vitest-suite` (archived) and its budget assertions (`scripts/check-budget-assertions.mjs`).

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: root, `packages/{client,shell,team-app,team-plugin,welcome,electron,dashboard-plugin-runtime,app-kit,deck3d,grammar-plugin,mcp-client-plugin,mcp-core,subagents-plugin}`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `performance-optimization`: build time and the vitest budget are measured gates.
- `review-code`: before commit.
