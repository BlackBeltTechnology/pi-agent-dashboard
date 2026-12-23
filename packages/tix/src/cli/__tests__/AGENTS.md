# packages/tix/src/cli/__tests__

Names carry test-plan ids. In-process `run` checks every `--json` answer against `cli-schemas/`.

| File | Purpose |
|------|---------|
| `__fixtures__/cli-schemas-v1.json` | Published schemas of version 1. Baseline of E5; add new files, never loosen. See change: ticket-handler-cli. |
| `__fixtures__/format-section.md` | Format section as `add-ticket-common-format` wrote it. `references/format.md` must equal it. See change: ticket-handler-cli. |
| `boundary.test.ts` | Imports, `git`, ticket files; exact pin of `tix-api`. See change: ticket-handler-cli. |
| `budget-lane.test.ts` | Budget files only in nightly lane; generator deterministic (P6). See change: ticket-handler-cli. |
| `create-identity.test.ts` | Who writes (E14). See change: ticket-handler-cli. |
| `edit-command.test.ts` | Field flags, no TTY, `stale` (E109); numbers as text. See change: ticket-handler-cli. |
| `edit.test.ts` | Editor mode (E32). See change: ticket-handler-cli. |
| `exec.test.ts` | Editor process: exit code, missing program, Ctrl-C. See change: ticket-handler-cli. |
| `json-contract.test.ts` | Envelope, exit codes, schemas, baseline, missing build (E3–E5, X1). See change: ticket-handler-cli. |
| `main.test.ts` | Time limits, base, identity, crash, flag order. See change: ticket-handler-cli. |
| `output.test.ts` | Control strings with an old `stripVTControlCharacters`. See change: ticket-handler-cli. |
| `outdated-warning.test.ts` | Cache cases in-process; loopback registry with real processes (E105). See change: ticket-handler-cli. |
| `root-mode.test.ts` | Root resolution, `--root` limits (E1, E2). See change: ticket-handler-cli. |
| `search.test.ts` | Filters, notices, cleaning, cuts (E108, E110). See change: ticket-handler-cli. |
| `skill.test.ts` | Skill structure, text, `commands.md` ↔ code (E65, E66, E97–E106). See change: ticket-handler-cli. |
| `wrapper.test.ts` | Each command = its operation on a copy of the tree (E107); attach + fetch with real git-lfs. See change: ticket-handler-cli. |
