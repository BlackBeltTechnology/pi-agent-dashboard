# packages/tix/src/cli/__tests__/budget

Nightly lane only. Built command, fresh process per run, `--root` except `validate-base`.

| File | Purpose |
|------|---------|
| `fix.budget.test.ts` | `validate --fix` after `done` → `closed`, 6,324 tickets < 60 s (P7). See change: ticket-handler-cli. |
| `list.budget.test.ts` | `list`, slowest of 10 < 3 s (P3). See change: ticket-handler-cli. |
| `show.budget.test.ts` | `show` p95 < 1 s on largest, long, epic; independent of tree size (P1, P2). See change: ticket-handler-cli. |
| `validate-base.budget.test.ts` | `validate --base` in git mode < 60 s (P5). See change: ticket-handler-cli. |
| `validate.budget.test.ts` | `validate` < 60 s (P4). See change: ticket-handler-cli. |
