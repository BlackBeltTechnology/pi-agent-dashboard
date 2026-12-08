# check-slow-tier-lane.mjs — index

Blocking slow-tier lane check. ci.yml `ci` job step "Slow-tier lane check" (after the budget guards, no `continue-on-error`). `--root <dir>` points it at a fixture workspace (`slow-tier-lane.test.mjs`).
Exit 1 when:
- `slow-tier-args.mjs` fails, or prints args with the switch on.
- `vitest list --filesOnly` (root config) differs between plain and with-args by anything but exactly the manifest: entry collected by no project, or same-project-relative-path file in another project (CLI `--exclude` hits every project).
- entry not git-tracked, a `*.budget.test.*` file, listed in `packages/server/vitest.real-process-files.ts`, or reads `process.env.RUN_CI_SCENARIOS`.
Children set the switch itself (allowed site for `RUN_SLOW_TESTS` assignment). Exports `analyzeSlowTier(root)`, `main`. `GITHUB_ACTIONS` → also `::error file=` lines.
See change: purge-low-signal-tests (design D6).
