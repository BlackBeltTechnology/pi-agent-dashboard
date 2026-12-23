# packages/ticket-boardui-plugin/src/server/__tests__

| File | Purpose |
|------|---------|
| `board-index.test.ts` | Watch, queue, re-scan, lifecycle over scripted source, fake timers. See change: add-ticket-boardui. |
| `detail.test.ts` | Detail limits and worker failures, fake API in real worker. See change: add-ticket-boardui. |
| `harness.ts` | `boardServer`: real routes + index + workers. See change: add-ticket-boardui. |
| `header.test.ts` | Git header in real repositories. See change: add-ticket-boardui. |
| `plugin.test.ts` | Registered plugin: live update, tiers, read-only by imports. See change: add-ticket-boardui. |
| `routes.test.ts` | Routes over real ticket folders and real API. See change: add-ticket-boardui. |
| `speed.budget.test.ts` | Budgets on 6,322 tickets: build, warm board, payload, responsiveness. Nightly lane. See change: add-ticket-boardui. |
