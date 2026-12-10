# DOX — packages/skill-search-settings-plugin

Files in this directory. One row per source file. See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `README.md` | Package overview: Library-page settings section for the context manager's skills feature; fixed global file; merge-write of `skills` only. |
| `package.json` | pi-dashboard-plugin manifest. id `skill-search-settings`, `hostApi ^2.10.0`. Claim `settings-section`→`SkillSearchSettings` (module `./src/client/SkillSearchSettings.tsx`, placement embed in page `library`, title `Skill search`). `requires.piExtensions` = context manager package. `routeTiers` (GET/PUT config, tier `operate`) and `mcpDenylist` (prefix `/api/plugins/skill-search-settings/`). |
| `tsconfig.json` | Extends `../../tsconfig.base.json`. `jsx: react-jsx`, `noEmit`, DOM libs. |
| `vitest.config.ts` | Vitest config (jsdom, forks, setup-home globalSetup). |
