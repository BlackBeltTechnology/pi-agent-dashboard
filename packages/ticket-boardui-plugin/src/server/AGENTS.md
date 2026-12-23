# packages/ticket-boardui-plugin/src/server

Opens no ticket file: `lstat`/watch only, reads go through ticket API in workers (pinned by `__tests__/plugin.test.ts`).

| File | Purpose |
|------|---------|
| `board-index.ts` | `BoardIndex`: per-folder cards, keyed by real path. Lazy build, watch (max 3), 250/750 ms debounce, re-scan 5 min / 60 s, idle drop 10 min. One build or re-scan server-wide; changed keys bypass queue. Change numbers stop older reads. Re-admits folder before background work. See change: add-ticket-boardui. |
| `board-payload.ts` | `boardPayload`: `/board` body: active workflow, done window, `keys`, 200 diagnostics. See change: add-ticket-boardui. |
| `board-source.ts` | `BoardSource` interface + `createWorkerSource` over index worker. See change: add-ticket-boardui. |
| `detail-runner.ts` | `DetailRunner`: one `show` at a time, 16 waiting, 10 s limits, 16 MiB result. Ends stuck worker. See change: add-ticket-boardui. |
| `detail-worker.mjs` | `show`, or `preview` when result too large. Cancel message. See change: add-ticket-boardui. |
| `folder.ts` | `ticketRoot(cwd)`: real path when `tickets/` is directory and `config.yaml` regular file. See change: add-ticket-boardui. |
| `header.ts` | `gitHeader`: branch, uncommitted keys, newer `origin/HEAD`. All omitted when git fails. See change: add-ticket-boardui. |
| `index-worker.mjs` | Metadata prints, `board` reads, recursive watch (attach takes 160–210 ms for 6,300 folders, so not on main thread). See change: add-ticket-boardui. |
| `index.ts` | Server entry. Wires index, details, routes, shutdown. See change: add-ticket-boardui. |
| `routes.ts` | `mountRoutes`: `summary`, `board`, `ticket`, `header`; GET only; admits `cwd` first. See change: add-ticket-boardui. |
| `worker-api.mjs` | Opens ticket API in tree mode without identity; errors as plain data. See change: add-ticket-boardui. |
| `worker-host.ts` | `WorkerHost`: numbered calls to one worker, restarted after it ended. `WorkerGone`, `WorkerCallError`. See change: add-ticket-boardui. |
