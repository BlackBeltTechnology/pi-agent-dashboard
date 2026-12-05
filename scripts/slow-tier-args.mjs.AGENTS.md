# slow-tier-args.mjs — index

Slow-tier manifest → `vitest run` arguments. `test:parallel` = `SLOW_ARGS=$(node scripts/slow-tier-args.mjs) && … vitest run $SLOW_ARGS`; `test:slow` = `FILES=$(… --list) && RUN_SLOW_TESTS=1 … vitest run $FILES`.
- Validates `scripts/test-selection/slow-tier.json` first, both switch states: array, unique repo-relative posix strings, existing `*.test.*`/`*.spec.*` files, no whitespace or `* ? [ ] { } ( ) !`. Invalid → stderr, exit 1, stdout empty (vitest never starts).
- `RUN_SLOW_TESTS === "1"` → prints nothing. Else one `--exclude` / `<path relative to owning project>` token pair per line.
- Owning project = longest dir prefix among literal `projects: [...]` entries of root `vitest.config.ts` (a config-file entry owns its dir). Entry under no project → exit 1.
- `--list` → entries, switch ignored, exit 1 on empty manifest. `--root <dir>` for fixtures.
Exports `loadManifest`, `listProjectDirs`, `excludeArgs`, `main`, `SlowTierError`. Vitest configs never read the manifest (selector index must keep every file).
See change: purge-low-signal-tests (design D1, D2).
