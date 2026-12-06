# DOX — packages/codegraph-driver

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `README.md` | Package overview. Pure CLI adapter for CodeGraph binary (code plane). Ladder → argv-only spawn → init/sync/index/status/explore. No pi, no kb imports. See change: add-codegraph-code-plane. |
| `package.json` | `@blackbelt-technology/pi-dashboard-codegraph-driver`. ESM, zero runtime deps, `exports: ./src/index.ts`. Standalone: no dependency edge on shared (allowlisted in no-direct-child-process / no-direct-process-kill tests). |
| `tsconfig.json` | Extends `tsconfig.base.json`; bundler resolution; noEmit typecheck only. |
| `vitest.config.ts` | Package vitest config. include `src/**/__tests__/**/*.test.ts`, node env, forks. |
