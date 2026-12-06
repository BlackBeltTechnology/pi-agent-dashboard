# DOX — packages/openspec-pipeline/scripts

| File | Purpose |
|------|---------|
| `vitest-global-setup.mjs` | Vitest globalSetup + helpers. `isDistStale`, `ensureBuilt` (runs `scripts/tsc7.mjs -p tsconfig.json` when `dist/cli.js` older than src), default `setup`. Registered in root `vitest.config.ts` and both package vitest configs. |
