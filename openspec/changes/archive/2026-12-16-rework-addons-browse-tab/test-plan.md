# Test Plan — rework-addons-browse-tab

Stage: design   Generated: 2026-12-15

Hard gate passed. Clarifications answered by the user:
- search debounce: 400 ms;
- deferred-reload retry: 2 s;
- queue-state frames are uncapped, and the summary updates within 500 ms.

Levels follow `.pi/openspec-pipeline.json` `tests.levels`:
- L1 = vitest `packages/*/**/__tests__/*.test.ts`. Client `.test.tsx` files live in the same `__tests__` dirs; vitest runs them too.
- L3 = Playwright `tests/e2e/*.spec.ts` against the Docker harness port from `.pi-test-harness.json`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-operation-queue: queue instead of refuse | state-transition | L1 | automated | wrapper with install `npm:a` running (stub PM blocks on a promise) | `run({action:"install",source:"npm:b",scope:"global"})` | returns `{operationId, position:1}`; no throw; `npm:b`'s PM call starts only after `npm:a`'s promise resolves |
| E2 | package-operation-queue: order across kinds | state-transition | L1 | automated | idle wrapper | enqueue `runExclusive(piCore)`, `runExclusive(toggle)`, `run(remove npm:c)` in that order | stub call log is exactly `[piCore, toggle, remove]`, never two overlapping |
| E3 | package-operation-queue: dedupe identity | decision-table | L1 | automated | install `npm:x` global queued | enqueue (a) same install global, (b) install `npm:x` local cwd `/a`, (c) remove `npm:x` global, (d) move `npm:x` to local `/b` twice | (a) same id, `deduped:true`; (b), (c) and the first (d) are new ids; the second (d) is deduped; queue length 4 |
| E4 | package-operation-queue: pi-core join | decision-table | L1 | automated | pi-core job for `["@earendil-works/pi-coding-agent"]` queued | second `runExclusive` with key from `{packages: []}` resolving to the same one name | one job in the queue; both promises resolve with the same result object; updater stub called once |
| E5 | package-operation-queue: cancel rules | state-transition | L1 | automated | running install A, queued install B, queued exclusive cleanup C | `cancel(A)`, `cancel(B)`, `cancel(C)`, `cancel("nope")` | A → `{code:"running"}`; B removed, `package_operation_complete {success:false,cancelled:true}` emitted once; C → `{code:"not_cancellable"}`; unknown → 404 at route level |
| E6 | package-operation-queue: reload once per drain | decision-table | L1 | automated | stub `reloadSessions` | (a) 3 successful package jobs; (b) 3 failed; (c) toggle + cleanup only; (d) 2 ok + 1 cancelled | (a) 1 call after the third; (b) 0; (c) 0; (d) 1 |
| E7 | package-operation-queue: reload without hold | state-transition | L1 | automated | drain reload stub that resolves after 5 s (fake timers) | enqueue install `npm:z` 10 ms into the drain | `npm:z` PM call starts before the reload stub resolves; after `npm:z` succeeds, a second `reloadSessions` call follows |
| E8 | package-operation-queue: pi-core swap ordering | decision-table | L1 | automated | swap reports respawned ids `[s1,s2]` | (a) install ok, then swap, then drain; (b) swap, then install ok, then drain; (c) swap with s2 respawn failed, then drain after an earlier install | (a) skip set `{s1,s2}`; (b) skip set empty; (c) skip set `{s1}` |
| E9 | package-management: move preflight in job | state-transition | L1 | automated | global settings list `npm:pi-flows`; move local → global queued | move job starts | `package_operation_complete {action:"move", success:false, code:"already_at_destination", operationId:moveId}`; no install or remove PM call |
| E10 | package-management: destination gains package while waiting | state-transition | L1 | automated | install `npm:pi-flows` global running; move local → global queued | install completes, then the move starts | move completes `already_at_destination`; settings unchanged by the move |
| E11 | package-install: 202 shapes kept | equivalence partitioning | L1 | automated | Fastify `inject` with stub wrapper | POST install / move / reset-to-npm | install `{operationId,position}`; move `{moveId,phases,operationId,position}`; reset `{resetId,publishedSource,phases,operationId,position}`; status 202 each |
| E12 | pi-core-version-check: pi update outcome | decision-table | L1 | automated | fake spawn with spike fixture outputs + temp pi pkg dir (version 1.8.0) | run the pi-core update with each fixture: updated (pkg.json → 1.10.0), up-to-date, offline, not-writable, WSL-refused, pnpm-misdetected ("Updated" but pkg.json stays 1.8.0), "Ran … but reports", unknown | updated → success, no npm; up-to-date → success, no npm; offline → npm called once; not-writable → npm called once; WSL-refused → npm called once; pnpm-misdetected → failed, no npm; "Ran…" → failed, no npm; unknown → failed with last 3 lines, no npm |
| E13 | pi-core-version-check: user command never overridden | decision-table | L1 | automated | `PI_SELF_UPDATE_COMMAND="mise use -g npm:{installSpec}"` set; fixtures unavailable / failed | run the pi-core update | npm never spawned; result failed with pi's output |
| E14 | pi-core-version-check: who uses pi update | decision-table | L1 | automated | packages: pi global, pi managed, `pi-agent-dashboard` global; `launchSource` electron/standalone | run the updater for each | only pi global + standalone spawns `cli.js update`; the others spawn npm directly; electron never spawns `cli.js update` |
| E15 | pi-core-version-check: latest source | fault injection | L1 | automated | fake fetch: pi.dev ok `1.10.0` / pi.dev ECONNREFUSED / both down; `PI_OFFLINE=1` | `getStatus(true)` | pi row latest `1.10.0` from pi.dev; npm value when pi.dev down; `null` + `updateAvailable:false` when both down; pi.dev not called when offline |
| E16 | pi-core-version-check: npm permission hint | equivalence partitioning | L1 | automated | npm fallback stderr `EACCES` | pi-core update via npm | error text contains `sudo npm install -g @earendil-works/pi-coding-agent@latest`, not `npm update -g` |
| E17 | package-browse: merged search | equivalence partitioning | L1 | automated | recommended fixture (39, incl. `pi-web-access`, a `dashboardPlugin` entry) + npm fixture for `web` | type `web` in `PackageBrowser` | rows: recommended `web` matches first (Suggested/Recommended marks), then npm; `pi-web-access` once; dashboard-plugin entry typed `dashboard-plugin`; `pi-web-access` shows `167k/wk` from the npm hit |
| E18 | package-browse: debounce | BVA | L1 | automated | fake timers, fetch spy | type `w`,`e`,`b` at t=0,100,200 ms | no search request at 599 ms; exactly one request with `q=web` at 600 ms |
| E19 | package-browse: type chips | decision-table | L1 | automated | merged results for `web` | click Extensions, then Dashboard plugins, then All | only `extension` rows / only `dashboard-plugin` rows / all rows; chip row is All + 5 chips, no Installed pill |
| E20 | package-browse: compact recommended | BVA | L1 | automated | recommended fixtures with 0, 5, 6, 7, 39 listable entries | render Browse with an empty query | 0 → "all recommended add-ons are installed" line; 5 → 5 rows, no Show all; 6 → 6 rows, no Show all; 7 → 6 rows + "Show all 7"; 39 → 6 rows + "Show all 39" |
| E21 | addons-hub: recommended appears once | decision-table | L1 | automated | `pi-flows` global active; `pi-simplify` folder-only; `pi-flows` hub-off | render Browse | no `pi-flows` row in Recommended; `pi-simplify` row with folder state; searching `flows` shows `pi-flows` with Installed mark |
| E22 | package-browse: install control never wraps | BVA | L1 | automated | `InstallAction` in containers of width 320, 375, 1000 px (jsdom, computed style) | render each state | label element has `white-space: nowrap`; states render exact labels Install / Queued / Installing… / Installed + Manage / Failed + Retry |
| E23 | package-install: URL form keeps text | state-transition | L1 | automated | `PackageBrowser` with an internal dialog, and with parent `onConfirmInstall` | type `npm:pi-simplify`, press Enter, then Cancel; again Enter, then Confirm | after Enter: dialog open, input value `npm:pi-simplify`; after Cancel: value kept; after Confirm: value `""` and one install enqueued |
| E24 | package-install: no locked controls | decision-table | L1 | automated | mirror with a running pi-core job, then a running package install | render a feature row with a local part (`publishedVariantSource`) and Move | Move and "Reset to published version" enabled in both cases; clicking them marks the part Queued |
| E25 | package-install: Update All one job | equivalence partitioning | L1 | automated | 2 updatable core packages | click Core "Update All" | exactly one POST `/api/pi-core/update` with both names |
| E26 | package-install: pi-core response rules | equivalence partitioning | L1 | automated | POST answers 400 unknown / 200 `results:[]` / 200 per-package error | `coreUpdate` | 400 → error text verbatim, 1 POST; empty → no error; per-package → exact `results[0].error`, 1 POST |
| E27 | settings alias | equivalence partitioning | L1 | automated | `SETTINGS_PAGE_ALIASES` | resolve `/settings/addons` | redirects to `add-ons` |
| E28 | package-browse: same layout in the folder tab | equivalence partitioning | L1 | automated | folder `PackagesPage` with fixtures | render | pinned search input is the first control; compact Recommended; folded URL install present |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | package-operation-queue: large queue | threshold | L1 | automated | 38 queued jobs; mirror fed 76 `package_queue_state` frames (start + finish each), each listing all jobs | the summary line text reflects each frame within 500 ms (fake timers at 0 delay; real-timer render time per frame < 500 ms) | one full drain of 38 jobs |
| P2 | package-operation-queue: parallel drain | threshold | L1 | automated | 10 fake sessions, one respawn stub taking 5 s, the rest 10 ms | time until the other 9 report reloaded | < 100 ms (they don't wait for the slow one) |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | package-install: mirror vs 202 race | state-convergence | L1 | automated | fake WS + fetch where `package_queue_state(running)` and `package_operation_complete(success)` arrive before the 202 | `install("npm:a")` | row ends `success`; never returns to `queued` after the 202 resolves |
| F2 | package-install: reconnect resync | state-transition | L1 | automated | mirror shows `npm:a` queued, `npm:b` running | WS reconnect with `GET /api/packages/queue` → empty (server restarted) | both rows settle to idle; `queueDepth` 0 |
| F3 | package-install: progress line | state-convergence | L1 | automated | running install `npm:a`; running pi-core job | `package_progress` / `pi_core_update_progress` frames "added 12 packages" | row message equals the latest line; unmounted and remounted component shows the same line |
| F4 | package-install: cancel by action | decision-table | L1 | automated | mirror has queued update and queued remove for `npm:foo` | `cancel("npm:foo","remove")` | DELETE sent with the remove job's id only; update stays queued |
| F5 | package-browse: two tabs see the same queue | state-convergence | L3 | automated | Docker harness (`PI_E2E_SEED=1`), two browser contexts on Add-ons › Browse | context A installs two recommended packages | A shows Installing… then Queued; B shows the same states within 2 s; after both finish, both show Installed |
| F6 | package-browse: cancel in the browser | state-transition | L3 | automated | as F5 with the second install queued | click Cancel on the queued row in B | row returns to Install in A and B; only one install ran (`GET /api/packages/installed`) |
| F7 | package-browse: pinned search | state-convergence | L3 | automated | Docker harness, Browse with 39 recommended + popular rows | scroll the settings content to the bottom | the search input's bounding box stays inside the viewport top area (top ≥ tab bar bottom, < 120 px below it) |
| F8 | package-browse: visual quality | visual/subjective | — | manual-only | Browse in Base dark, Base light, one other palette at 375 / 768 / 1440 px | a human reviews the screenshots | [judgment: matches the accepted mock (variant A), no clipped or wrapped labels, readable contrast] |
| F9 | package-browse: summary + drain notice | state-convergence | L1 | automated | mirror frames: running + 2 queued, then drained `{reloaded:2,deferred:1}`, then settled `{s3: reloaded}` | render Browse | summary "Installing <name> · 2 queued"; notice says 2 reloaded and 1 after its turn; the notice updates to 3 reloaded then hides; no info-tone notice element is rendered (static guard passes) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | package-operation-queue: busy session after its turn | fault injection (delay) | L1 | automated | session S `streaming`+connected at drain; becomes idle at t=7 s (fake timers) | drain reload | no dispatch and no `command_feedback` before 7 s; exactly one `dispatchReload(S)` by t ≤ 9 s; one terminal `/reload` `completed` |
| X2 | package-operation-queue: busy raced in | fault injection | L1 | automated | `isReloadBusy` false at check, `dispatchReload` returns `refused` | drain reload | no refusal `command_feedback` emitted; S deferred; settled once later |
| X3 | package-operation-queue: never idle | fault injection (delay) | L1 | automated | S stays busy (fake timers) | advance 10 min + 2 s | one `package_reload_settled {S, failed}`; exactly one terminal `/reload` `error`; log line `[package-queue] reload deferred timed out session=S` |
| X4 | package-operation-queue: session ends while deferred | fault injection (abort) | L1 | automated | S deferred; S removed from the registry at t=3 s | retry tick | no further dispatch; `package_reload_settled {S, failed}` once |
| X5 | package-operation-queue: dead-bridge streaming | fault injection | L1 | automated | S `streaming`, bridge disconnected, headless PID | drain reload | `dispatchReload(S)` called immediately (respawn); not deferred |
| X6 | package-operation-queue: forwarded deadline | fault injection (delay) | L1 | automated | forwarded reload, no bridge feedback | advance 75 s | `onForwardedSettled(S,false)` once → `package_reload_settled {S, failed}` |
| X7 | package-operation-queue: held request outlives socket timeout | fault injection (delay) | L1 | automated | real Fastify listener (`connectionTimeout` 10 s), install stub running 12 s | POST `/api/addons/:id/toggle` (global) | response 200 after ~12 s; socket not destroyed; socket timeout restored after finish |
| X8 | package-operation-queue: caller gives up | fault injection (abort) | L1 | automated | cleanup request queued behind a running install | client aborts the request | cleanup removed from `queueState()`; its fn never called |
| X9 | package-operation-queue: one joined caller gives up | fault injection (abort) | L1 | automated | two requests joined on one queued pi-core job | first request aborts | job stays queued; second request gets the result; updater stub called once |
| X10 | addons-feature-catalog: toggle waits without the hub lock | fault injection (delay) | L1 | automated | global toggle waiting behind a running install | POST a folder toggle and GET `/api/addons/catalog` | both answer before the install finishes |
| X11 | package-operation-queue: runtime stage waits in background | fault injection (delay) | L1 | automated | install running; Electron launch | POST `/api/runtime/update` | 202 at once; `stage` stub starts only after the install; `POST /api/runtime/rollback` meanwhile answers `409 staging_busy` |
| X12 | package-install: dropped held request | fault injection (abort) | L1 | automated | toggle / cleanup / pi-core fetch rejects with a network error | client call | no error text shown; catalog / health / versions re-fetched once |
| X13 | package-browse: install fails | fault injection | L1 | automated | `package_operation_complete {success:false, error:"npm ERR! 404"}` | render the row | Failed mark, meta line shows the error, Retry re-enqueues the same (action, source, scope) |
| X14 | pi-core-version-check: pi update in the real container | fault injection | L2 | manual-only | Docker harness, pi downgraded to 1.8.0; second run with `PI_OFFLINE=1` | click Update on the pi row | [judgment: row shows the new version after the update; offline run shows npm-fallback progress and still updates] (needs a writable global prefix in the harness; manual smoke) |
| X15 | session-reload-on-package-change: one reload end-to-end | fault injection | L3 | automated | Docker harness with one seeded headless session | install two recommended packages back to back from Browse | the browser WS receives exactly one live `/reload` terminal `command_feedback` for the session, after the second install completes (collected as in `terminal-reload-inprocess.spec.ts`) |

---

## Coverage summary

- Requirements covered: 37/37 delta requirements (every MODIFIED/ADDED requirement in `specs/` has at least one row; REMOVED requirements are covered by their replacements).
- Scenarios by class: edge 28 · perf 2 · frontend 9 · error 15 (54 total)
- Scenarios by level: L1 48 · L2 1 (X14, manual) · L3 4 (F5, F6, F7, X15) · — 1 (F8, manual)
- Scenarios by disposition: automated 52 · manual-only 2 (F8, X14)

## New infra needed

- none. The Docker harness E2E with `PI_E2E_SEED=1` exists; X15 reuses the live `command_feedback` collector pattern from `tests/e2e/terminal-reload-inprocess.spec.ts`.
