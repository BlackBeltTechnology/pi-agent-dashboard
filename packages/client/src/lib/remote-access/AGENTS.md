# DOX — packages/client/src/lib/remote-access

Remote access step engine + I/O (cards on the Remote access page). Pure engine first; hooks and wrappers over EXISTING endpoints. See change: add-remote-access-wizard.

| File | Purpose |
|------|---------|
| `__tests__/open-request.test.ts` | `openRemoteAccess` hand-off + chip focus return (F5 ported). See change: settings-hotfix. |
| `__tests__/steps.test.ts` | Step engine: plans per task, satisfaction table, door predicate, bind/LAN road states, device branch insertion, folding, approve diff. |
| `__tests__/use-readiness-poll.test.ts` | P1: 1 read on open, 0 on landing, in-flight skip, +1 on return, stop on unmount. |
| `__tests__/use-remote-access-snapshot.test.tsx` | Loading never rendered as Off; failed read = unknown + retry; live broadcast outranks config. |
| `open-request.ts` | Opener hand-off: `openRemoteAccess(navigate, {way?, scroll?, run?}, trigger?)` navigates to `/settings/remote-access` and leaves ONE request; the page `takeOpenRequest()`s it (also while open, via `subscribeOpenRequest`). `restoreOpenerFocus()` after Settings closes. See change: settings-hotfix. |
| `ra-api.ts` | Typed I/O keeping HTTP status. Reads throw on any failure (`readConfig`, `readStatusDetail`, `readEndpoints`); writes return `ActionResult` ok / refused (401/403) / failed. `restartServer` treats a dropped connection as restart underway. No new route. |
| `reachability-store.ts` | Module singleton for `reachability_updated` (`reachabilityStore`, `useLiveReachability`). Fed by `App.tsx`; replayed by the server on connect. |
| `run-store.ts` | `sessionStorage["remoteAccess.run"]` resume of the Wi-Fi/mesh/public card run. `saveRun`, `takeFreshRun` (read AND remove; null when ≥ `RESUME_TTL_MS` = 120s or task not share/mesh/lan), `clearRun`, `hasStoredRun`. |
| `steps.ts` | PURE step engine. `Tri<T>` sources, `evaluate(step)`, `planTask(task, snap, run)` → rows/current/k/n, `foldRows`, `roads()`, `deviceEndpoint`, `approveOutcome`, `tunnelWays()` (mesh vs public by provider kind), `ProviderKind`, task `mesh` (Only my devices), `openEntries` (door predicate: loopback-only = `isLoopbackOnlyEntry` + `::1`; no server change). Unloaded/failed input → `sat: "unknown"`. |
| `use-readiness-poll.ts` | `useReadinessPoll(active, read)` — sole owner of the readiness loop; immediate tick + 5s while `active`, overlap-suppressed; `tick()` for open/landing return/Refresh. |
| `use-remote-access-snapshot.ts` | `useRemoteAccessSnapshot(open, pollActive)` — one config/status/endpoints/readiness snapshot, re-read on `refresh()` and when the live bind facts change; exposes `pendingCount`. |
