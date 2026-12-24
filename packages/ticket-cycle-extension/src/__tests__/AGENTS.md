# DOX — packages/ticket-cycle-extension/src/__tests__

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `boundary.test.ts` | Import allowlist, single dependency (E49). See change: add-ticket-handling-tool. |
| `helpers/tool.ts` | Fake pi, `call` / `search`, `stubSearch` over mocked `openTickets`, `hit`, `found`. See change: add-ticket-handling-tool. |
| `helpers/tree.ts` | `ticketTree(seeds)`: small real tree via tix-api `test-support/world.ts`, prefix `JNG`. See change: add-ticket-handling-tool. |
| `ticket-handling-tool.test.ts` | Submodules, args, limit, filters, untrusted marking, doctrine (E1–E4, E7, E29, E31, E47, E51). See change: add-ticket-handling-tool. |
| `ticket-search-errors.test.ts` | Notices, warnings, config faults, abort, failures (E6, E38, E40, E45, X11, X27–X29). See change: add-ticket-handling-tool. |
| `ticket-search-results.test.ts` | Hit fields, API order, cleaning, cuts (E16, E50, E52, E53). See change: add-ticket-handling-tool. |
| `ticket-search-scope.test.ts` | cwd vs `TIX_ROOT` (E8, E9, E35, E36). See change: add-ticket-handling-tool. |
