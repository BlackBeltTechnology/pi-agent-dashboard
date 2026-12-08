# DOX — packages/openspec-pipeline/src/__tests__/helpers

Shared test helpers. One row per source file.

| File | Purpose |
|------|---------|
| `config-fixture.ts` | `makeProject(config,{gitRepo})` (temp project + HOME), `cfg()`/`resolved()` in-process `runConfig`, `merge`, `git`, `installEngDisciplines(home)`, `BASE`, `HASH_RE`. |
| `dist.ts` | `ensureDist()` (build `dist/` when stale), `runCli(args,{cwd,env,input})` sync, `runCliAsync` (async; use when an in-process stub server must answer), `PKG_DIR`, `REPO_ROOT`, `DIST_CLI`. |
| `git-shim.ts` | `makeGitShim({fail?})` → `git` wrapper first on `PATH`; logs argv (`calls()`, `subcommands()`), fails named subcommands (exit 1), passes the rest to real git. `gitSubcommand(argv)`. `dispose()`. |
| `skill-text.ts` | Skill-text contract helpers: `readSkill`, `skillFiles`, `flat`, `stripExampleFences` (drops `example`-info fences), `scanRepoLiterals` (S103/S104: `\bdevelop\b` + 4 substrings), `matchLines`, `stepSection`. |
