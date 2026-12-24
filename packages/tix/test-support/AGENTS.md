# packages/tix/test-support

Not published. Reuses `../tix-api/test-support`.

| File | Purpose |
|------|---------|
| `bin.ts` | `start`: `bin/tix.mjs` in own process, caller's `TIX_*` / `CI` / `npm_*` removed. See change: ticket-handler-cli. |
| `budget.ts` | `fullTree`, `singleTree`, ticket shapes `LARGEST`, `LONG_TEXT`, `LARGE_EPIC`; `times`, `percentile`. See change: ticket-handler-cli. |
| `build.ts` | Vitest global setup: builds `tix-api` + `tix` when `dist/` is older than `src/`. See change: ticket-handler-cli. |
| `run.ts` | `run(world, line, options)`: `main` in-process; `checkAnswer`, `strict` schemas, `problems`. See change: ticket-handler-cli. |
