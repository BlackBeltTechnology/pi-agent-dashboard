# DOX — packages/flows-plugin

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `README.md` | Package overview. Flow rendering plugin. Owns React components + reducer slices reacting to `flow_*` events from external `pi-flows` pi extension. Extracted from `packages/client/` by change `extract-flows-as-plugin`. Imports: `/reducer` (`isFlowEvent`, `reduceFlowEvent`, `isArchitectEvent`, `reduceArchitectEvent`), `/client` (`FlowDashboard`, `FlowAgentDetail`, `FlowArchitect`, …). Slot claims declared in `pi-dashboard-plugin` manifest. |
| `package.json` | Manifest `pi-dashboard-plugin` (id `flows`). `emits`: `flow:run`, `flow:set-edit-mode` (per-project edit-mode action; host seam refuses undeclared types), `dashboard-flows:report-files`. See change: stop-flows-edit-mode-project-writes. `replayEntryTypes`: `flow-event`, `flow-run-close` (mirrored by bridge `FLOW_REPLAY_ENTRY_TYPES`). See change: persist-flow-run-close. `eventGroups`: `flows` group (`^pi-flows-help$`, visible). See change: externalize-flows-and-subagents. Runtime delivery: manifest `hostApi ^2.5.0`, `clientBundle ./dist/client/index.js`, `clientStyles ./dist/client/client.css`; `files` has `dist/client/`; scripts `build:dashboard` / `prepack` / `postpack` → `scripts/build-plugin-client.mjs` (packed manifest claim `module` → `./dist/client/*.js`; workspace manifest keeps `./src/client/*` source paths). `dist/` gitignored. See change: externalize-flows-and-subagents (6.1). |
| `vitest.config.ts` | Vitest config for flows-plugin package. jsdom env, `src/**/__tests__/**/*.test.{ts,tsx}` include, `pool: "forks"`, `maxWorkers: PARALLEL_MAX_WORKERS`. globalSetup imports `@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts`. |
