# Test Plan — addons-queue-strip-and-result-banners

Stage: design   Generated: 2026-12-17

No spec gaps: design.md D1–D8 and the delta specs fix every value (1 s end debounce, 28 px lines, 5-toast plugin cap, 50-entry failed list, 3000 ms default toast, verb and tone rules, `endId` answers).

Levels follow `tests.levels`:
- L1 = vitest `packages/*/**/__tests__/*.test.ts`. Client `.test.tsx` files live in the same `__tests__` dirs; vitest runs them too.
- L3 = Playwright `tests/e2e/*.spec.ts` against the Docker harness (port from `.pi-test-harness.json`).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-operation-queue: track package runs | equivalence | L1 | automated | wrapper with stub runner; 3 installs enqueued; #2 rejects; #3 cancelled while queued | drain | `queueState().run` = `{ total: 2, succeeded: 1, failedCount: 1, failed[0].label: "pi-web-access" }`, cancelled not in `failed` |
| E2 | package-operation-queue: track package runs | equivalence | L1 | automated | only `runExclusive` settings-cleanup and add-on toggle jobs | run them to idle + 1 s | `run` stays `null`, `reloadOffer` `null` |
| E3 | package-operation-queue: track package runs | equivalence | L1 | automated | queued pi-core update whose caller aborts (`dropWaiter`) | abort signal fires | run counts it cancelled, `failedCount` 0 |
| E4 | package-operation-queue: track package runs | decision-table | L1 | automated | pi-core update `outcome` with results (a) 1 of 2 ok, (b) 0 of 2 ok, (c) job rejects | job finishes | (a) succeeded +1, `succeededActions` has `pi-core`; (b) and (c) failed +1 |
| E5 | package-operation-queue: track package runs | boundary | L1 | automated | 51 failing installs | drain | `failedCount` 51, `failed.length` 50 (newest kept) |
| E6 | addons-queue-strip: run ends after the queue stays clear | BVA | L1 | automated | fake timers; last install finishes at t0 | advance 999 ms, then 1 ms | at 999 ms `run.phase` `running`, no offer; at 1000 ms `ended`, `reloadOffer.endId` set |
| E7 | addons-queue-strip: run ends after the queue stays clear | BVA | L1 | automated | fake timers; install A finishes at t0 | enqueue install B at t0+300 ms | no offer opens at t0+1 s; one offer after B finishes + 1 s; `total` 2 |
| E8 | package-operation-queue: browsers answer a run over REST | equivalence | L1 | automated | Fastify inject; open offer with end id E | POST `{ endId: "../x", reload: true }`; POST `{ endId: E, reload: "yes" }`; POST `{}` | each `400`; offer still open |
| E9 | package-operation-queue: browsers answer a run over REST | state | L1 | automated | failure-only ended run with end id E | POST `{ endId: E, reload: true }` | `409`, run unchanged |
| E10 | package-operation-queue: browsers answer a run over REST | equivalence | L1 | automated | `ROUTE_TIERS`, MCP manifest, denylist | run `mcp-manifest-completeness.test.ts` | `POST /api/packages/queue/reload` has tier `operate` and is denylisted, test green |
| E11 | addons-queue-strip: one result banner per run | decision-table | L1 | automated | ended runs: (a) 3 installs ok; (b) 2 installs ok + 1 failed of 3; (c) 1 install + 1 update ok; (d) 1 pi-core ok | render banner derivation | (a) "Installed 3 add-ons. Reload all sessions?" success; (b) "Installed 2 of 3 add-ons. pi-web-access failed. Reload all sessions?" error; (c) "Changed 2 add-ons. Reload all sessions?"; (d) "Updated 1 add-on. Reload all sessions?" |
| E12 | addons-queue-strip: strip shows the package queue | decision-table | L1 | automated | run states: running 1 of 3 with 2 queued; running 3 of 3; debounce window; ended with offer; failure-only; no run | render `AddonsQueueStrip` | "Installing pi-flows · 1 of 3 · 2 queued"; "Updating pi-image-fit · 3 of 3"; "Finishing · 3 of 3"; "3 done · Reload all sessions?"; "1 failed · Show"; no element |
| E13 | addons-queue-strip: strip reports failures | decision-table | L1 | automated | failed jobs with action install / update / remove / move / reset / pi-core | press Show | opens tab Browse / Updates / Installed / Installed / Installed / Installed |
| E14 | notification-stack: one stack | boundary | L1 | automated | `ToastSlot` with 7 plugin toasts + 1 `useToast` toast | render host | 5 plugin banners (newest) + 1 other; two identical plugin messages render as two banners |
| E15 | notification-stack: a keyed banner updates in place | state | L1 | automated | stack [A key `pkg-run`, B] | push key `pkg-run` new text | order [A', B]; A' timer restarted (fake timers: dismissed 3000 ms after the replace) |
| E16 | toast-notifications: Toast component | equivalence | L1 | automated | `useToast`: toast A key `k`, then toast B | `showToast(..., { key: "k" })` | new text in A's position above B |
| E17 | settings-panel: Settings pages fit a phone width | BVA | L3 | automated | viewport 375 × 760, `/settings/add-ons` on Installed, Browse, Updates | measure | "Add-ons" title on one line; tab labels one line each and tab bar `scrollWidth > clientWidth`; no visible text element < 24 px wide with > 1 character |
| E18 | package-browse: search bar matches its surface | equivalence | L3 | automated | dark theme; (a) desktop Settings window; (b) 375 px phone page; (c) Folder settings window | scroll Browse list under the pin | `search-bar` computed background equals the host surface's background in all three |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | notification-stack: one stack for every app banner | invariant | L1 | automated | client source tree | `rg "fixed top-4 right-4" packages/client/src` in a test | exactly one match, in `NotificationStackHost` |
| F2 | notification-stack: one stack | state | L1 | automated | both shells mount `RecoveryOfferHost`; one pending offer | render App shells | stack holds one `recovery` entry |
| F3 | notification-stack: one stack | state | L1 | automated | a `<Toast>` inside a component shows a sticky toast | unmount the component | its entry leaves the store |
| F4 | notification-stack: banners dock into Settings | state-transition | L1 | automated | 2 floating banners | mount `SettingsPanel` (dock registers), then unmount | docked: 2 lines in the dock, 0 floating; after unmount: 2 floating in the same order |
| F5 | notification-stack: banners dock into Settings | state | L1 | automated | phone `SettingsPanel` at `/settings` (page list) | push a toast | it renders in the dock under the list, none floating |
| F6 | notification-stack: banners dock into Settings | invariant | L3 | automated | desktop 1440 × 900, `/settings/add-ons` with an unsaved change, an open run, one toast | render | bounding boxes stack page pane → Save Bar → strip → docked line with no overlap; close button and "Check for updates" not intersected by any banner |
| F7 | addons-queue-strip: one result banner per run | state-transition | L1 | automated | Settings closed; run: running → failure → ended with offer; a toast arrives between | feed queue frames | no banner while running; error banner at index 0 after the failure; result replaces it at index 0; toast stays at index 1 |
| F8 | addons-queue-strip: one result banner per run | state-transition | L1 | automated | running error banner shown | press ×, feed more running frames, then end | banner stays hidden while `running`; the result appears at the end of the stack |
| F9 | addons-queue-strip: one result banner per run | state | L1 | automated | queue state with ended run + offer delivered on first load | mount client | result banner and strip question render with no prior frames |
| F10 | addons-queue-strip: no duplicate on Add-ons | invariant | L1 | automated | open offer; `SettingsPanel` on `add-ons` | render | question in the strip; no `pkg-run` docked line; on `/settings/chat` the `pkg-run` line docks |
| F11 | notification-stack: banners are announced | invariant | L1 | automated | dock with one info and one error line, strip shown | render | docked-lines region `aria-live="polite"`; error line `role="alert"`; strip `role="status"` is not inside the docked-lines region |
| F12 | addons-queue-strip: strip asks to reload | use-case | L3 | automated | harness; two browser contexts on the dashboard; install one recommended add-on | run ends; context A presses × on the banner | both contexts lose the question within 2 s; server log has `run closed ... reload=false`; no session reloaded |
| F13 | addons-queue-strip: strip shows the package queue | use-case | L3 | automated | harness; queue 2 installs; open Settings › Add-ons › Installed | while the first installs | strip reads "Installing <name> · 1 of 2 · 1 queued" on Installed and on Browse; no strip on `/settings/chat` |
| F14 | notification-stack: one stack | use-case | L3 | automated | harness plugin emits a `toast` decorator; Settings closed, then opened | observe | floating top-right while closed; docked line while open (`tests/e2e/plugin-shell-toast.spec.ts`) |
| F15 | design: visual parity with the mock | aesthetics | — | manual-only | built client, dark + light, desktop + 375 px | open Add-ons during a run, after it, and the dashboard with banners | strip, docked lines and banners match `mockups/2026-12-16-addons-queue-indicator` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | session-reload-on-package-change: reload only when accepted | state | L1 | automated | none; stub reload + respawn spies | 1 install succeeds, queue idle + 1 s | both spies not called; `reloadOffer` open; `PiCoreUpdater` never calls `onAllComplete` inside the job |
| X2 | session-reload-on-package-change: reload only when accepted | decision-table | L1 | automated | offers (a) packages only, (b) pi-core only, (c) both | `answerReload(E, true)` | (a) fan-out once; (b) respawn once, no fan-out; (c) respawn first, then fan-out skipping the respawned ids; drained message `respawned` count matches |
| X3 | session-reload-on-package-change: drop | state | L1 | automated | open offer | `answerReload(E, false)` | no spy called; run closed; state broadcast without run |
| X4 | package-operation-queue: browsers answer | race | L1 | automated | open offer E | two answers for E back to back | first `200`, second `409`; fan-out ran once |
| X5 | package-operation-queue: hold one reload offer per run | state-transition | L1 | automated | offer E1 open after 2 installs | enqueue install 3; finish; idle + 1 s | offer withdrawn on enqueue (log line), run continues, new offer E2 ≠ E1 with `succeeded` 3; answer with E1 → `409` |
| X6 | package-operation-queue: hold one reload offer per run | fault-injection | L1 | automated | offer open; a runtime swap `noteRespawned([S])` after the offer opened | accept | S not in the fan-out targets |
| X7 | package-operation-queue: hold one reload offer per run | fault-injection | L1 | automated | accepted reload dispatching; fan-out stub awaits a gate | a new install succeeds mid-dispatch | the skip set used by the fan-out is unchanged (copied at answer) |
| X8 | package-operation-queue: every browser sees the queue state | fault-injection | L1 | automated | open offer | recreate the wrapper (server restart) | `queueState()` has `run: null`, `reloadOffer: null` |
| X9 | addons-queue-strip: late Reload | fault-injection | L1 | automated | client with stale end id; `POST` answers `409`; re-read state (a) run gone, (b) run re-opened running | press Reload | (a) info toast "This question is no longer open."; (b) no toast, strip shows the running line |
| X10 | addons-queue-strip: failure-only run dismissed | state | L1 | automated | failure-only ended run E | press × on the strip | `POST { endId: E, reload: false }`; after a state re-read the strip is absent |
| X11 | package-operation-queue: busy session reloads when its turn ends | fault-injection | L1 | automated | 3 sessions, one streaming | accept the offer | drained message 2 reloaded, 1 deferred; deferred one reloads after its turn |

---

## Coverage summary

- Requirements covered: 22/22 (every ADDED/MODIFIED requirement in the deltas)
- Scenarios by class: edge 18 · perf 0 · frontend 15 · error 11
- Scenarios by level: L1 37 · L2 0 · L3 6
- Scenarios by disposition: automated 43 · manual-only 1

## New infra needed

- none (the L3 rows use the existing harness and the existing plugin-toast fixture in `plugin-shell-toast.spec.ts`)
