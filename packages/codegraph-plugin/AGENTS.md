# DOX — packages/codegraph-plugin

Files in this directory. One row per file. See change: add-codegraph-code-plane.

| File | Purpose |
|------|---------|
| `README.md` | Package overview. Dashboard plugin for the CodeGraph code plane. Global settings section + per-folder row/dialog. Route table. No kb dependency. |
| `package.json` | pi-dashboard-plugin manifest. id `codegraph`, priority 110. Claims `sidebar-folder-section` + `worktree-card-section` → `CodegraphFolderSection` (eager), `shell-overlay-route` `/folder/:encodedCwd/codegraph` → `CodegraphFolderClaim` (lazy `module`), `settings-section` → `CodegraphSettingsClaim` (lazy `module`, no `tab`). Public, `publishConfig.access: public`. Deps: `codegraph-driver`, `shared`, `dashboard-plugin-runtime`, `@fastify/rate-limit`. NEVER a kb package (guard: `codegraph-driver` `dependency-guard.test.ts`). |
| `tsconfig.json` | Extends `tsconfig.base.json`; `jsx: react-jsx`; `noEmit`. Copy of kb-plugin. |
| `vitest.config.ts` | Vitest project. jsdom default, forks pool, react plugin. Aliases `shared` + `dashboard-plugin-runtime` to worktree-local src. Server tests opt into node via `// @vitest-environment node`. |
