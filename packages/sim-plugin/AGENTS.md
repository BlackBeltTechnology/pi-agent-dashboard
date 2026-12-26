# DOX — packages/sim-plugin

Dashboard plugin for Self-Improvement Memory. See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `package.json` | Manifest `pi-dashboard-plugin` id `sim`: `sidebar-folder-section` `FolderSimSection`, `settings-section` `SimGlobalSettings`, `shell-overlay-route` `/folder/:encodedCwd/sim` `SimOverlayClaim`. Depends on sim-extension `./core`. `priority` 100: trusted, so it may start sessions. See change: redesign-sim-page-and-agent-checks. |
| `README.md` | Surfaces, routes, observation job. |
| `tsconfig.json` | Extends base; jsx, DOM libs, noEmit. |
| `vitest.config.ts` | jsdom default (server suites opt into node), forks; aliases shared, session-distiller, sim-extension core, plugin runtime to worktree source. |
