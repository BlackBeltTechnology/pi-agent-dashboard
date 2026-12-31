# openspec-routes.ts — index

REST routes: openspec-archive, pi-resources (cwd optional → falls back to `process.cwd()` for the global… → see `openspec-routes.ts.AGENTS.md` Adds `POST /api/openspec/init` (unfiltered known-dir validation, openspec/-presence confirm gate, cached `init --help` support probe, per-cwd 409 lock, signature-on-init, forced refresh) + `knownInitTargets()`. See change: add-openspec-init-affordances. Adds `GET /api/pi-resources/commands?cwd=` (400 on missing/relative cwd) → `resolveFolderCommands`; new optional dep `piGateway.isSessionConnected`. See change: redesign-directory-home-split.

## add-welcome-tutorial

- `isOptedOut` is true for the welcome dir (request + canonical spelling) without any `optOutDirectories` entry → init routes answer `400 opted_out`. See change: add-welcome-tutorial.

Init flags: `initSkillsFor(cwd, cliHasScope)` → `project` / `global` (config `skillsScope: global`; invalid YAML = unset) / `unscoped` (CLI without `--scope`). Failed update result carries CLI stderr. `GET /api/pi-resource-file` also serves `.agents/skills/` of known cwds + home: real path must stay inside the folder, read bound via `decidedReal`. `LEGACY_COMMAND_FILE_DIRS` gains `.clinerules`. See change: upgrade-openspec-cli-2.
