# DOX — packages/obs-studio-plugin/src/server

Plugin server. Password never enters this process. See change: add-obs-studio-plugin.

| File | Purpose |
|------|---------|
| `__tests__/helpers.ts` | `obsApp` (routes + fake bridge children), `stateCli`. `refuse(state)` responder (a refused no-start exec); `states` is mutable. See change: add-app-bar-status-slot. |
| `__tests__/host-gates.test.ts` | E17 behind real tier gate + bearer auth + network guard + real identity seam. `live` behind the real gates (#E15). See change: add-app-bar-status-slot. |
| `__tests__/real-serve.test.ts` | X3 real `pi-obs serve --stdio` behind `fixtures/stub-exec.mjs`. `afterEach` settles every spawned stub (SIGKILL + await exit) first, then reaps the orphaned EOF-ignoring grandchild via `STUB_CHILD_PID_FILE` + `killProcess`, asserts gone (bounded 2 s poll); `readStubPid` throws on malformed file. See change: stabilize-flaky-unit-tests (#1071). |
| `__tests__/routes.test.ts` | E16–E18, X2, X4, X6, P2; review follow-ups (failed state read not cached, endpoint change reopens bridge). `live` (#E14, #E16, #E18, #P1, #X6, #X7) + controls on idle / stopped OBS (#E19). See change: add-app-bar-status-slot. |
| `bridge.ts` | `BridgeManager`: lazy piped `service exec … serve --stdio` child per instance; id-correlated; 5 s → `obs-timeout` + terminate; stdin-EOF dispose then kill after 5 s; `restarts`/`lastError`. `exec <id> --no-start`: attach only. An exec refusal before the first answer (`<id>: <state>` on stderr) is neutral: no `restarts`, no `lastError`; "opened" is logged on the first answer. Swallows stdin EPIPE. See change: add-app-bar-status-slot (D8). |
| `dashboard-cli-argv.ts` | `dashboardCliArgv`: server `process.execPath` + `--import` loader args + CLI entry (`PI_DASHBOARD_BIN` overrides). |
| `index.ts` | Server entry: wires bridge manager, 5 s state reader, routes, standalone page; disposes bridges on shutdown. |
| `routes.ts` | `/api/plugins/obs-studio/{instances,:service/status,screenshot,scene,virtualcam,record}`. Operate authority via `identity.hasOperateAuthority` (absent = refuse) before membership/state read. Encapsulated `@fastify/rate-limit`, `global:false`, no loopback allowList. Bridge opens only when state `healthy`. `GET /:service/live` (operate, 300/min). Operate routes attach first (`attach`); only a failure re-reads the state: not running → bridge disposed, state only (409 for controls), else the error (`liveError` / 5xx). See change: add-app-bar-status-slot (D5). |
| `service-state.ts` | `pi-dashboard service status --json` reader, 5 s cache; never ensures/starts. |
| `standalone.ts` | `/apps/obs/` page + `app.js` from memory; same routes; catalog strings. |
