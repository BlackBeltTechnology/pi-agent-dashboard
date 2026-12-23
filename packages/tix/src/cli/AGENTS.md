# packages/tix/src/cli

Imports only `tix-api` + `tix-api/api`. `child_process` in `exec.ts` only. No `git`, no file below `tickets/`. Guard: `__tests__/boundary.test.ts`.

| File | Purpose |
|------|---------|
| `args.ts` | `parseLine` (`parseArgs` + key-id pairs), `GLOBAL_FLAGS`, `FILTER_FLAGS`, `filters`, `fieldValue` / `fieldText` for `--set`, `bodyFile`, `given`. See change: ticket-handler-cli. |
| `commands.ts` | `COMMANDS`: `tix init`, `new`, `list`, `search`, `show`, `next`, `claim`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `tix resolve`, `tix validate`. Per command: `takes`, `flags`, `git`, `locks`, `base`, `run`, `text`. `--set` value refused as number is retried as text. See change: ticket-handler-cli. |
| `context.ts` | `Context` (API, env, exec, cwd, clock, streams), `systemContext`, `packageVersion`. Tests replace parts. See change: ticket-handler-cli. |
| `editor.ts` | `editInEditor`: show → `$EDITOR` → `edit` with `expect`. `shellWords`, no shell. Unwritten text kept, path on stderr. See change: ticket-handler-cli. |
| `exec.ts` | `interactive` (editor), `background` (detached Node script). Only `child_process` importer. See change: ticket-handler-cli. |
| `main.ts` | `main(line, ctx)` → exit code. Root mode + limits, identity, time limits, envelope, `exitCodeOf`, `helpText`. See change: ticket-handler-cli. |
| `output.ts` | Text for people. `plainLine`, `plainText`, `cut`: ticket text is untrusted, escape sequences + control characters go. `errorLines`, `warningLine`, `hitLines`. See change: ticket-handler-cli. |
| `update-check.ts` | Entry of background process: one GET of npm dist-tags, 5 s limit, answer checked, cache file written. See change: ticket-handler-cli. |
| `update.ts` | `outdatedWarning`: per-user cache, refresh once per 24 h, never waited for. `compareVersions`, `isVersion`, `writeKnown` (atomic). See change: ticket-handler-cli. |
