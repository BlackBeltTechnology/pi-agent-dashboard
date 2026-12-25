# DOX — packages/context-manager

Files in this directory. One row per source file. Context manager kernel: flag-gated pi extension owning the hook chassis, the shared registry and the pinned prompt block. See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `NOTICE` | Third-party notice. pi-blackhole v0.6.0 (MIT, © 2026 k0valik, commit `daea673c`) + `pi-vendor/` copies of pi 1.8.0 (MIT). Asserted by `src/blackhole/__tests__/provenance.test.ts`. See change: context-manager-blackhole-fork. See change: adopt-pi-blackhole-0-6. |
| `package.json` | Package manifest `@blackbelt-technology/pi-dashboard-context-manager`. `pi.extensions` → `src/extension.ts`. Ships TS source, no build. pi SDK OPTIONAL peer `>=1.11.0` (repo pi-coherence gate pins every manifest at the 1.11.0 floor; the change text said `>=1.7.0`), devDep `^1.11.0`. `typebox` optional peer `>=1.3.6` + devDep `^1.3.6` (tool schemas, like kb-extension). `test` script sets `--experimental-sqlite` (kb-extension loads in tests). See change: context-manager-kernel. Runtime dependency `@blackbelt-technology/pi-dashboard-kb` `^0.12.1` (scopes.ts: worker host, `runIndexAtomic`, `indexSource`, `SqliteFtsStore`). See change: context-manager-kernel (task 8.5). |
| `README.md` | npm page: what the kernel does, enable flag, rollback; points at `docs/context-manager.md`. See change: context-manager-kernel. |
| `tsconfig.check.json` | Type-check config for `scripts/tsc7-context-manager.mjs` (`npm run lint`). `include: src/**/*.ts` (tests too) against real pi types; root `tsconfig.json` excludes this package because `pi-env.d.ts` shadows pi types. Ported upstream tests carry `// @ts-nocheck`. See change: context-manager-blackhole-fork. |
| `tsconfig.json` | Extends `../../tsconfig.base.json`. NodeNext, `outDir: dist`, `rootDir: src`, `src/__tests__` excluded, `types: ["node"]`. Root `tsc` (`npm run lint`) type-checks the tests through the root include. See change: context-manager-kernel. |
| `vitest.config.ts` | Package vitest config. `name: "context-manager"` so `vitest --project context-manager` resolves (default name is the scoped package name). include `src/**/__tests__/**/*.test.ts`, node env, `pool: forks`, `maxWorkers: PARALLEL_MAX_WORKERS` (peers must agree under one `groupOrder`). Registered in root `vitest.config.ts` `test.projects`. See change: context-manager-kernel. |
