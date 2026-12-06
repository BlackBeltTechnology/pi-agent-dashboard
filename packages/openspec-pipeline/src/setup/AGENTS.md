# DOX — packages/openspec-pipeline/src/setup

Setup-wizard code. One row per source file.

| File | Purpose |
|------|---------|
| `detect.ts` | `detectProject(cwd, {env,home})` + `classifyRemote(url)` + `main` for `detect [--json]`. Read-only: git config/rev-parse/symbolic-ref (argv arrays), lockfile/package.json/.pi/settings.json reads, PATH scan for executables (never runs a tool), `GET /api/health` (port via `ports.ts`, short timeout, never throws). Trust read from `~/.pi/dashboard/worktree-init-trust.json` (`repoRoot\0hookDefHash`, vendored hash) only while dashboard answers. Returns remote kind, defaultBranch, packageManager, testScript/buildScript, tools, worktreeInit{present,valid,trusted}, dashboard, recommendation{mode,forgeKind,reason} (D7). See change: add-portable-openspec-pipeline. |
