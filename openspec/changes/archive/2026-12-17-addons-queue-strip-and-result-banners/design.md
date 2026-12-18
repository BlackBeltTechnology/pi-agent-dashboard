# Design

## Context

### Today

- **Queue UI is Browse-only.** `PackageBrowser.tsx:288-305` renders the `queue-summary` line (`role="status"`, `:290`) and the green `queue-drain-notice` box inside the pinned search bar. No other Add-ons tab or Settings page shows the queue.
- **Reload is automatic.** `finish()` sets `reloadPending` and clears `respawnedBySwap` on every successful package job (`package-manager-wrapper.ts:509-512`). `maybeDrain` (`package-manager-wrapper.ts:524-545`) runs the reload fan-out as soon as the queue goes idle, then calls the drained listener. `server.ts:3675-3685` wires the fan-out to `createPackageDrainReload` (`runtime-overlay/package-drain-reload.ts:39`): idle sessions reload now, busy ones are deferred (`package-drain-reload.ts:78-99`). Browsers get the counts in `package_queue_drained` (`browser-protocol.ts:1014-1020`).
- **pi-core updates respawn on their own.** `PiCoreUpdater.update` runs as an exclusive queue job (`pi/pi-core-updater.ts:359-392`) and, after any success, calls `onAllComplete` inside the job (`pi-core-updater.ts:383-385`). `server.ts:3724-3738` wires that to `respawnForRuntimeSwap` for every headless session, then `noteRespawned`. The `sessionsReloaded` count goes into `PiCoreUpdateCompleteMessage` (`browser-protocol.ts:928-931`).
- **Other exclusive jobs share the queue.** Examples are the runtime update (`server.ts:3783`), settings cleanup (`package-health-routes.ts:83`) and the global add-on toggle (`addons-routes.ts:198`), all through `runExclusive` (`package-manager-wrapper.ts:548`). Cancel is `cancel(id)` (`package-manager-wrapper.ts:603`).
- **Queue state** is `{ running, queued }` (`package-manager-wrapper.ts:428-434`), broadcast as `package_queue_state` (`browser-protocol.ts:1008-1012`) and served by `GET /api/packages/queue` (`routes/package-routes.ts:84-86`). Cancel is `DELETE /api/packages/queue/:id`, validated by `JOB_ID_RE` (`package-routes.ts:37`, `/^[0-9a-f-]{8,64}$/i`, used at `:91`). Every `/api/*` route needs a `ROUTE_TIERS` row (`shared/src/route-tiers.ts:28-32`), and every route must be either bound in the MCP manifest or on its denylist (`mcp-server-plugin/src/server/tools.manifest.ts:107-108`, `tools.denylist.ts`; enforced by `server/src/__tests__/mcp-manifest-completeness.test.ts:105-116`).
- **Thirteen banner columns.** `<Toast>` renders a `fixed top-4 right-4 z-toast` column (`primitives/Toast.tsx:68`) and is mounted at 10 sites: `App.tsx:3490`, `settings/ProviderAuthSection.tsx:930`, `settings/PackageProviderSetup.tsx:238`, `editor-pane/file-handler/FileHandlerLayer.tsx:268`, `chat/ChatView.tsx:2260`, `shell/PluginToastHost.tsx:21`, `pairing-approval/PairingApprovalHost.tsx:129`, `preview/use-download.tsx:19`, `session/SessionList.tsx:3476` and `session/FileAccessToastHost.tsx:22`. Three hosts have their own columns: `SpawnErrorToastHost` (`session/SpawnErrorToastHost.tsx:25`), `RecoveryOfferHost` (`session/RecoveryOfferHost.tsx:73`, mounted twice: `App.tsx:3493` mobile shell, `App.tsx:3604` desktop shell) and `ToastSlot` (`extension-ui/ToastSlot.tsx:144`, cap 5 at `:23`/`:110`). The columns overlap.
- **Toast timing lives in the renderer.** `ToastItem` owns the 3 s timer and the 300 ms fade (`Toast.tsx:84-91`). A keyed `showToast` removes the old entry and appends a new id at the end (`Toast.tsx:137-141`), so the toast moves down and its timer restarts.
- **Banners sit over Settings.** `--z-toast` is 60 and `--z-dialog` 50 (`index.css:76-77`). The Settings window is a `z-dialog` layer (`client-utils/src/Dialog.tsx:121`, panel `--bg-secondary` at `:136`) with its close button at the top right (`Dialog.tsx:148`). On phone, Settings is the `MobileShell` detail panel (`App.tsx:3524-3526`) on the app root's `--bg-primary` (`App.tsx:3480`).
- **Settings content column.** `SettingsPanel.tsx:216` renders `settings-content` (`flex-1 min-h-0 flex flex-col`) with the scrolling pane inside (`:224`). On phone at `/settings` (the page list, `phoneList`, `SettingsPanel.tsx:58`, `:267-282`), `settings-content` is not rendered (`:355`).
- **Phone breakage at 375 px.** `PageHeader` is `flex items-start gap-3` without wrap (`settings/kit/PageHeader.tsx:20`). Add-ons tab labels break per letter (`UnifiedPackagesSection.tsx:543`). The `PackageRow` header row squeezes the name (`PackageRow.tsx:240`).
- **Search pin background.** The working tree paints the pin `--bg-secondary` (`PackageBrowser.tsx:260`) to match the window panel, but the phone page is `--bg-primary`. `PackageBrowser` is also mounted in Folder settings (`DirectorySettings/PackagesPage.tsx:202`).

### Decided with the user

- Settings: a slim strip that takes its own space. The queue line shows only on Add-ons; banners dock on every Settings page.
- Outside Settings: no running banner. One banner per run, on error or finish. It updates in place and stays first, newer banners stack under it, and every banner has an ×.
- Finish asks "Reload all sessions?". Reload reloads idle sessions now and busy ones after their current turn. × drops the held reload. The answer is server-side and shared by all browsers.
- **pi-core updates** respawn sessions the same way as today, but only when Reload is pressed.
- **All 13 banner columns** become one stack.
- **A new job while the question is open** withdraws the question; the run continues as one run, and one combined question appears when it ends.
- The search-bar fix and the three phone wrap fixes ship in this change; they move out of `fix-addons-browse-schema-drift`.

## Decisions

### D1. Runs: what counts, ids, lifetime

A **run** groups the counted jobs of one busy period. Counted jobs are `kind: "package"` jobs (install, remove, update, move, reset) and pi-core update jobs. A pi-core update is marked by new `ExclusiveOptions` fields `counted: "pi-core"` and `outcome(result) => "succeeded" | "failed"` (`pi-core-updater.ts:359`). Its outcome is succeeded when any of its `results` succeeded; a rejected job counts as failed. Other exclusive jobs (runtime update, settings cleanup, add-on toggle) never count.

- **Start:** the first counted job *enqueued* while no run is open. Its `total` includes every counted job already queued.
- **Continue:** any counted job enqueued while the run is open, including after it ended. When the run has ended (offer or failure-only), it re-opens as running: counts and failures carry over, and the offer is withdrawn.
- **End:** the queue holds no counted job (running or queued) for **1 s**, a debounce so one-at-a-time enqueues do not flash an offer. The timer restarts on every counted enqueue, is `unref`'d, and is cleared when the run closes. A non-counted exclusive job does not delay it; a runtime swap that overlaps the offer is covered by the answer-time skip copy (D2). A new `endId` (`randomUUID()`) is minted at every end.
- **Outcome at end:** with any success → the reload offer opens (D2). Without a success but with failures → a failure-only result. With all jobs cancelled → closes silently.
- **Close:** an answer with the current `endId` (D3).

Counting: `succeeded` (package job resolved `true`; pi-core with any success), `failed` (resolved false and not cancelled; a `move` with `partialSuccess` counts as failed), `cancelled` (removed by `cancel()` **or** by `dropWaiter` on abort, `package-manager-wrapper.ts:585`). The run is in memory; a server restart drops it.

### D2. Reload offer (held reload)

- The automatic path is removed: `reloadPending`, the drain-time `reloadSessions` call in `maybeDrain` (`package-manager-wrapper.ts:524-545`) and its `setReloadSessions` wiring (`server.ts:3675-3685`) are replaced by the run end below; the fan-out is reachable only from `answerReload`.
- At a run end with a success, the server sets `reloadOffer = { endId, packages, piCore }`, broadcasts state, and logs `[package-queue] reload offer opened run=<id> end=<endId> packages=<b> piCore=<b>`. Withdrawal logs `... offer withdrawn run=<id>`.
- `PiCoreUpdater` no longer calls `onAllComplete` inside the job. The wrapper learns the outcome from the job's result, and `PiCoreUpdateCompleteMessage.sessionsReloaded` is `0`.
- **On Reload** (`reload: true`): close the run and broadcast. Copy `respawnedBySwap` once, at answer time. Then:
  1. if `piCore`, run the existing runtime-swap respawn for every headless session (`server.ts:3724-3738`) and collect the respawned ids;
  2. if `packages`, run the existing fan-out (`createPackageDrainReload`), skipping the respawned ids plus the copied set;
  3. broadcast `package_queue_drained` with the package counts plus a new `respawned` count.
  A job that succeeds during the dispatch does not touch the copied set.
- **On ×** (`reload: false`): close the run and broadcast. Nothing reloads.
- A **failure-only** run closes the same way with `reload: false`, so the dismissal is shared and survives reconnect.

### D3. Answer endpoint

`POST /api/packages/queue/reload` with body `{ endId: string, reload: boolean }`:
- `endId` not matching `JOB_ID_RE` (`/^[0-9a-f-]{8,64}$/i`), or `reload` not a boolean → `400`.
- `endId` not the current run's → `409`, no change. This covers an earlier answer, a withdrawn offer and a later end.
- `reload: true` on a failure-only run → `409`.
- Otherwise `200`, then D2. Log `[package-queue] run closed run=<id> end=<endId> reload=<b>`.

`ROUTE_TIERS` gets `{ method: "POST", path: "/api/packages/queue/reload", tier: "operate" }`; `tools.denylist.ts` gets an entry (reloading every session is a human decision).

### D4. Queue state carries the run

`QueueState`, `package_queue_state` and `GET /api/packages/queue` gain `run: RunSummary | null` and `reloadOffer: { endId, packages, piCore } | null`:

```ts
interface RunSummary {
  id: string;
  phase: "running" | "ended";
  endId: string | null;           // set while phase === "ended"
  total: number;                  // counted jobs enqueued, cancelled excluded
  finished: number;               // succeeded + failed
  succeeded: number;
  succeededActions: Array<"install" | "update" | "remove" | "move" | "reset" | "pi-core">;
  failed: FailedJob[];            // newest 50
  failedCount: number;
  current: { label: string; action: FailedJob["action"] } | null; // running counted job
}
interface FailedJob { id: string; label: string; source?: string; action: "install" | "update" | "remove" | "move" | "reset" | "pi-core"; }
```

A reconnecting browser rebuilds the strip, the run banner and the open question from this alone.

### D5. One notification stack

A module store `notificationStack` (the `packageQueue` pattern: `subscribe` / `getSnapshot`) holds entries in arrival order:

```ts
{ id, owner, key?, variant, text, detail?, action?: { label, onClick, disabled? }, durationMs, onDismiss }
```

- `durationMs: 0` means sticky; that is the only sticky rule.
- `push` with an existing `owner + key` replaces in place and restarts the timer. **Unkeyed pushes never dedupe.**
- `NotificationStackHost` is mounted once in `App.tsx`, outside both shells. It renders one `fixed top-4 right-4 z-toast` column with the `ToastItem` look (`VARIANT_CLASSES`), and owns timers and the 300 ms fade (moved from `Toast.tsx:84-91`). × calls the entry's `onDismiss`. An action press calls `action.onClick` and then dismisses the entry, as `Toast.tsx:112-116` does today, unless the entry sets `keepOnAction` (the `pkg-run` and `recovery` entries: they leave when server state changes). Items keep `whitespace-pre-line` and the `toast-action` test id.

Producers:
- **`<Toast messages onDismiss>`** keeps its props but renders no DOM. It mirrors `messages` into the store under a per-instance `owner` (`noAutoDismiss` → `durationMs: 0`, else 3000), routes × to `onDismiss`, and **removes its owner's entries on unmount**. All 10 call sites are unchanged. Exit criterion: `rg "fixed top-4 right-4" packages/client/src` finds only the host.
- **`useToast`** keeps its API; a keyed `showToast` replaces in place.
- **`ToastSlot`** pushes each decorator unkeyed (no dedupe), only its 5 newest, `durationMs` as given (default 5000), `level` `warn` → `warning`.
- **`SpawnErrorToastHost`** pushes its items keyed by request id.
- **`RecoveryOfferHost`** pushes one entry with the stable key `recovery`, so the two shell mounts dedupe and a changed session set updates in place. During the grace window the Reopen action is `disabled` and `detail` reads "Checking if still running…". × calls `clearRecoveryOffer()` and sends `recovery_dismiss`, as today.

Accessibility: the floating column is one polite live region. Docked lines (D6) are another; the strip is a separate sibling `role="status"`, never nested in the docked-lines region. Error entries use `role="alert"`.

### D6. Docking in Settings and Folder settings

`SettingsPanel` and the Folder settings host (`DirectorySettings.tsx`) each register a dock while mounted. The dock is rendered at the host root, below both the page view and the phone page list (`SettingsPanel.tsx:58`, `:355`). The bottom of the content column reads, top to bottom:
1. the scroll pane
2. the Save Bar, when shown (`SettingsPanel.tsx:170`)
3. the Add-ons strip (D7)
4. the docked lines

All are flex children, so the scroll pane shrinks and nothing overlaps. While a dock is registered, `NotificationStackHost` renders no floating column and portals each entry as a 28 px line (icon, `text` plus " · " plus `detail` when present, truncated with the full text as its title, action, ×). `pkg-run` is skipped while the strip is shown. `WorktreeInitStack` stays floating (non-goal).

### D7. Add-ons queue strip and run banner (render from state)

Both read `packageQueue` (D4) on mount and on every change.

**Strip:** on the Add-ons page of Settings and of Folder settings, `role="status"`.

| State | Strip line |
|---|---|
| No run | absent, no space |
| `running` | "<Verb-ing> <current.label> · <finished+1> of <total>" plus "· <queued> queued" when queued > 0. Verb: Installing / Updating / Removing / Moving / Resetting; pi-core reads "Updating pi". |
| `running`, nothing running (the 1 s end debounce) | "Finishing · <finished> of <total>" |
| any failures | adds "<failedCount> failed · Show" (error tone). Show tab: install → Browse; update → Updates; remove, move, reset, pi-core → Installed. |
| `ended` with offer | "<succeeded> done · Reload all sessions?" with **Reload** and × ("Don't reload"), plus the failure part. |
| `ended` failure-only | "<failedCount> failed · Show" with × ("Dismiss"). |

**Run banner** (`pkg-run`): outside Settings it floats; on other Settings pages it docks.

| State | Banner |
|---|---|
| `running`, no failure | none |
| `running`, failure | error, sticky: "<label> failed to <install/update/remove/move/reset>." (pi-core: "pi update failed."). No action. |
| `ended` with offer | in place: "<Verb> <succeeded> add-on(s)[ of <total>]. [<label> failed.] Reload all sessions?" with **Reload**. Verb: Installed / Updated / Removed when `succeededActions` holds one of those alone (pi-core counts as Updated), else "Changed". Success tone without failures, error tone with them. |
| `ended` failure-only | the error banner stays, with × |
| closed | removed in every browser |

× on the **running** banner adds `run.id + "running"` to an in-memory hidden set in this browser. Re-derivation skips the banner until `phase` becomes `ended`; then the result is pushed again and appears at the end of the stack. A page reload clears the hidden set.

× on an **ended** banner answers with its `endId` (D3). If an answer gets `409`, the client re-reads state. If the run has a new `endId`, the question has changed and the client shows nothing extra. If the run is gone (answered elsewhere, or the server restarted), it shows a short info banner: "This question is no longer open."

### D8. Search pin surface and phone wraps

`SettingsPanel` and the Folder settings host set `--settings-surface` on their root: `--bg-secondary` in a window, `--bg-primary` on a phone page. The Browse pin paints `bg-[var(--settings-surface,var(--bg-primary))]`. `AddonsSearchInput` (working tree, moved from `fix-addons-browse-schema-drift`) is the one search field for Browse and the Installed filter.

Phone wraps:
- `PageHeader`: `flex-wrap`, title column `min-w-[12rem]`.
- Add-ons tab bar: `flex-nowrap overflow-x-auto`; each tab `whitespace-nowrap shrink-0`.
- `PackageRow` header row: `flex-wrap`, name column `min-w-[10rem]`.

## Risks / Trade-offs

- **Old code after × or no answer.** After a pi-core update, headless sessions keep running on the swapped binary until Reload. The user chose this; the docs say so.
- **Offer lost on server restart.** Same as the rest of the in-memory queue.
- **Plugin and long toasts dock as one line in Settings**, so their text truncates there. They show in full once Settings closes.
- **pi-core respawn counts** move from `PiCoreUpdateCompleteMessage.sessionsReloaded` (now 0) to `package_queue_drained.respawned`.
- **Thirteen call sites move behind one store.** The `<Toast>` pass-through keeps every call site's source unchanged; the existing `Toast`, `RecoveryOfferHost` and `plugin-shell-toast` tests guard it.

## Seams under test

- Server: `PackageManagerWrapper` (`queueState()`, `answerReload()`, run accounting incl. pi-core and abort-dropped jobs, the 1 s end debounce) with stub reload and respawn functions.
- Server: `PiCoreUpdater.update` reports success without respawning.
- REST: `POST /api/packages/queue/reload` and `GET /api/packages/queue` through the Fastify inject harness of `package-routes.test.ts`. Route tiers and the MCP manifest through `mcp-manifest-completeness.test.ts`.
- Client store: `packageQueue.handle(frame)` → `getView()` (run, offer).
- Client store: `notificationStack` (`push`, in-place replace, dismiss, timers).
- Components: `NotificationStackHost`, the `<Toast>` pass-through (incl. unmount), `AddonsQueueStrip`, the `SettingsPanel` and Folder settings docks (incl. Save Bar order), the run-banner effect, rendered with Testing Library.
- Source scan: a vitest that reads `packages/client/src` and counts floating-column class strings (F1).
- Browser: Playwright against the docker harness (`tests/e2e/addons-hub.spec.ts`, `tests/e2e/plugin-shell-toast.spec.ts`).
