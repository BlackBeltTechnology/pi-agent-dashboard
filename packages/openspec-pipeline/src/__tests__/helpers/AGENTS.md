# DOX — packages/openspec-pipeline/src/__tests__/helpers

Shared test helpers. One row per source file.

| File | Purpose |
|------|---------|
| `dist.ts` | `ensureDist()` (build `dist/` when stale), `runCli(args,{cwd,env,input})` sync, `runCliAsync` (async; use when an in-process stub server must answer), `PKG_DIR`, `REPO_ROOT`, `DIST_CLI`. |
| `git-shim.ts` | `makeGitShim({fail?})` → `git` wrapper first on `PATH`; logs argv (`calls()`, `subcommands()`), fails named subcommands (exit 1), passes the rest to real git. `gitSubcommand(argv)`. `dispose()`. |
