# DOX — packages/codegraph-extension

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `README.md` | Package overview. pi extension for the code plane: `codegraph_explore`, lazy background init, debounced sync hook, bounded reconcile. Env knobs documented. |
| `package.json` | `@blackbelt-technology/pi-dashboard-codegraph-extension`. `pi.extensions: [src/extension.ts]`. Depends on codegraph-driver; peers pi + typebox. NO kb dependency. |
| `tsconfig.json` | Extends `tsconfig.base.json`; bundler resolution; noEmit typecheck only. |
| `vitest.config.ts` | Package vitest config. include `src/**/__tests__/**/*.test.ts`, node env, forks. |
