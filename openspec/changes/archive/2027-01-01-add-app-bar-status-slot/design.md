# Design

## Context

See proposal.md for the motivation. The current state that shapes the approach:

- **Slots.** `SlotId` / `SLOT_DEFINITIONS` (`packages/shared/src/dashboard-plugin/slot-types.ts`) and `SlotPropsMap` (`slot-props.ts`) list every slot.
  - Consumers live in `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`. `ShellHeadlessSlot` renders its claims in a plain fragment, with no wrapper element.
  - The validator already rejects `predicate` / `shouldRender` on `shell-headless` (`manifest-validator.ts:572-581`).
  - `packages/client/src/generated/plugin-registry.tsx` is generated from the manifests.
- **App bar.** Row 1 is inline in `SessionList.tsx` (`data-testid="header-app-bar"`). Its right group is `QuestionStack` (the notification control) · `headerExtra` (update badges and `ServerSelector`, passed from `App.tsx`) · Settings. Controls use `HEADER_ICON_BTN` / `HEADER_ICON_SIZE` (`packages/client/src/components/primitives/header-icon-button.ts`). The `sidebar-header` spec fixes its order and wrap rules.
  - `ResizableSidebar` renders its children only while expanded; the collapsed strip has its own return.
  - On phones `SessionList` is the list panel, shown at depth 0, i.e. while no session is open.
- **Browser relay.** `BrowserRelayFeed` (a `shell-headless` claim) feeds `relay-store`. `BrowserRelayBadge` reads only that store. It uses its `session` prop solely as the pane target: `openPluginTabRoute(navigate, session.id, paths)` (`BrowserRelayBadge.tsx:90`).
  - The runtime's public API exports `useSelectedSessionId()` (`plugin-context.tsx:457`). `useShellSessionOrNull` is host-only; in-repo plugin code may not import host symbols (`scripts/check-plugin-boundary.mjs`).
- **OBS.**
  - Routes (`packages/obs-studio-plugin/src/server/routes.ts`) include `instances` and `:service/status` at the observe tier. Both return `statusBody` (managed state, reason, hint, bridge info).
  - `status` never opens a bridge. If one is already open it calls `bridges.request(id, ws, "status")` and adds `live`, or `liveError` on failure, in a 200 body.
  - The mutating routes and the screenshot are operate tier plus `identity.hasOperateAuthority`, through `withBridge`, which answers failures with 502/504 `{ error }`.
  - Route tiers are declared in `packages/obs-studio-plugin/package.json` → `pi-dashboard-plugin.routeTiers`. Core `route-tiers.ts` holds no plugin paths (`plugin-declared-route-tiers` spec).
  - `states.read()` caches `pi-dashboard service status <id> --json` for 5 s (`service-state.ts`). A cache miss spawns that CLI process.
  - The bridge child closes after `SERVE_IDLE_MS` = 60 s without requests (`packages/obs-studio-plugin/src/core/serve.ts:18`). Any request re-arms the timer, whatever the caller's tier.
  - The client has `api.ts` (`api`, `ApiError`, `InstanceStatus`, `authState`) and `ObsPanel` with its own polling.

- **Managed services.** The bridge child runs under `pi-dashboard service exec` (`bridge.ts` `argvFor`), which delivers the password and holds a lease.
  - `exec` calls `ensure` first, and `ensure` starts a stopped service (`service-manager.ts` `ensureLocked` → `startFresh`).
  - Every 30 s it sends a heartbeat. On 404 (`lease-unknown`, for example after the host slept longer than the 300 s lease TTL) it calls `ensure` again (`cli-service.ts` `execVerb`).
  - The stored state does not reliably say whether OBS runs. OBS is `attached` or `external` (`provision.ts` `localDefinition` / `remoteDefinition`), and `boot()` adopts neither, so after a dashboard restart a running OBS is `stopped`. So is an OBS the user opened by hand. `tick()` turns `healthy` into `idle` once no lease is live, and `status()` never turns it back.
  - `status()` does re-probe a known instance, so it notices when OBS quits.
  - OBS has no managed stop command, so OBS stops by quitting, with `pi-obs stop`, or by crashing. None of these drops the lease.
- **Bridge recovery.** `serve.ts` drops its cached client only for `timeout` / `unreachable`. After OBS closes the websocket, `connection.ts` reports `failed`, so every later request fails until the 60 s idle exit. A call in flight when the socket closes never settles and ends as a 5 s timeout.
- **`SessionList` renders twice in some views.** `SessionCardsPreview.tsx` renders a second one inside Settings.

## Goals / Non-Goals

**Goals:**
- A shell-level slot that plugins can use without any session coupling. When empty, row 1 must be identical to today's.
- OBS state visible from the app bar without opening `/obs/`, with no new path to the password or the preview.
- The chip finds a running OBS however it was started, and watching OBS never starts it.

**Non-Goals:**
- An overflow / "more" menu for app-bar chips. Two plugins use the slot today, and the header already wraps without clipping.
- Moving the existing core header controls (questions, update, connection) into the slot.
- Reworking `ObsPanel` to use the new poller.
- Changing the `/obs/` panel's observe-tier `status` polling. An observer who has `/obs/` open while a bridge is open still re-arms its idle timer, as today.
- Changing the default (starting) behaviour of `ensure` / `exec`.
- A home for app-bar chips in the collapsed desktop sidebar or in embed mode.

## Decisions

### D1. New `app-bar-status` slot, not a reuse of `shell-headless` or `anchored-popover` (durable)

- **Context.** Machine-wide plugins need a visible home. A slot id is public API: removing it is a major bump.
- **Choice.** Add a new slot.
  - Multiplicity `many`, `react-only`, predicate input `never`.
  - Props typed `{ pluginContext }`, like the other shell slots. No consumer passes it at runtime; contributions read their context through the runtime hooks.
  - The validator rejects gates on it, mirroring `shell-headless`. Contributions self-hide by returning `null`.
- **Rejected alternatives.**
  - `shell-headless` plus a portal into the header: it bypasses the error boundary and ordering, and every plugin would invent its own placement.
  - `anchored-popover`: multiplicity `one` and a different meaning.
  - A prop-less `session-card-badge` variant: still rendered once per card.

### D2. One mount in `App.tsx`, shown in the right group before `QuestionStack`

`App.tsx` passes `<AppBarStatusSlot />` (from the runtime's `./host` entry) through `SidebarSessionList` into a new `SessionList` prop `appBarStatus`, like `headerExtra`. The element is memoized with no changing inputs, as `sidebarHeaderExtra` is; a new element per render would re-render the whole session list. `SessionCardsPreview` does not pass it, so the settings preview mounts no chips and no pollers.

The slot renders registry claims only, like `shell-headless`: IntentStore contributions are scoped to a session or folder, and this slot has neither.

`AppBarStatusSlot` returns its claims in a plain fragment, as `ShellHeadlessSlot` does, so nothing is left in the DOM when every claim renders `null`. Phones reuse `SessionList` as the list panel, so they get the chips too, but only while no session is open.

### D3. `AppBarChip` primitive in the runtime

- The `HEADER_ICON_BTN` / `HEADER_ICON_SIZE` recipe moves to a runtime-exported constant; the client re-exports it from its current path. The client and plugins therefore cannot drift apart.
- Props: `{ label, icon, tone?, count?, testId? }` plus every native button prop (`onClick`, `onKeyDown`, `aria-expanded`, `aria-haspopup`, `aria-controls`, `aria-pressed`, `disabled`). The ref is forwarded, so a menu can anchor to the chip and return focus to it.
- It is a public runtime export, so `PLUGIN_HOST_API_VERSION` gets a minor bump and the surface snapshot is refreshed.
- `label` is the accessible name and the tooltip. The tone dot and the count are `aria-hidden`; their meaning must be in `label`.

### D4. Browser badge becomes an `AppBarChip` and targets the selected (else last selected) session

- The trigger changes from the text pill to `AppBarChip` (globe glyph, tab count). The tab list and keyboard handling stay; the menu gains the footer below.
- The target is `useSelectedSessionId()`. When that is `undefined`, the target is the last defined value seen in this page load. `BrowserRelayFeed` records it, because it is a `shell-headless` claim and stays mounted when a collapsed sidebar unmounts the badge.
  - A remembered session that no longer exists counts as no target.
  - This keeps the badge useful on phones, where the app bar shows only after leaving the session.
  - The menu footer names the target session.
  - With neither value, the pane actions are disabled and the footer explains why.
- `hasRelayTabsForBadge` is removed with the claim, because the slot forbids gates and the component already returns `null` with no tabs.

### D5. Operate-only `GET /:service/live` keeps the bridge open while an operator has the dashboard visible (durable)

- **Context.** `status` is observe tier and must never open a bridge (existing spec). Without an open bridge, recording, virtual-camera and scene state are unknown.
- **Choice.** Add a `live` route.
  - Its tier is `operate`, declared in the OBS plugin manifest's `routeTiers`.
  - It runs authority, then membership, like `withBridge`.
  - It sends the request to the bridge, opening one in no-start mode (D8) when none is open. It does not check the stored state first, because that state can be wrong in both directions (see Context).
  - **When the request succeeds,** OBS is running. It returns `statusBody` with state `healthy` plus `live`. Steady-state polling spawns no process.
  - **When the request fails,** it invalidates the cached state and reads it. `status` re-probes a known instance, so the answer is fresh. If the service is `healthy` or `idle`, it returns `statusBody` plus `liveError`. Otherwise it disposes the bridge and returns `statusBody` alone.
  - `withBridge` (screenshot, scene, record, virtual camera) uses the same order, so the chip controls work on an `idle` or hand-started OBS. A not-running service still answers 409 `not-healthy`.

  - A bridge or OBS failure comes back as `liveError` (`auth-failed`, `obs-timeout`, …) in a 200 body, the same shape as `status`. The client maps it with the existing `authState()`.
  - Rate limit: 300/min, the same as `screenshot`. The limit is per client address across all instances, and each visible tab needs 12/min per instance.
- **Consequence.** One obs-websocket connection per healthy instance stays open while a visible operator tab polls. The user accepted this. OBS is registered `idleStopMinutes: null`, so nothing extra is kept running. The main-spec "Preview cost bound" requirement is modified to say so.
- **Rejected alternatives.**
  - Let `status` open the bridge: this breaks the observe-tier "never contacts OBS" rule.
  - Open the bridge only while the popover is open: no glanceable recording cue.
  - Rely on the panel's bridge: state is unknown most of the time.

### D6. One module-level poller (`obs-status-store`) shared by both surfaces

- `useObsStatus()` is built on `useSyncExternalStore`. It ref-counts subscribers: polling starts with the first and stops with the last.
- **Instance list.** `instances` is read when polling starts and then every 60 s while the document is visible. The last read time outlives a stop, so a remount inside 60 s reuses the last result. This is the only request made when no instance is provisioned. It is how a newly provisioned OBS is noticed without a reload.
- **Operators.** For each provisioned instance, `live` is polled every 5 s, starting immediately, with at most one request in flight. An instance that is not running is polled every 15 s, because each such poll spawns an attach attempt and a state read.
- **Errors.** A failed request and a 200 body with `liveError` both count as errors, so a wrong password does not cause a login attempt every 5 s. Backoff is per instance.
- **Observers.**
  - A 403 with `insufficient_scope` or `operate_required` latches "observer". The latch clears when the shell connection reconnects or the page reloads, so signing in with more authority restores live state. Any other 403 (network or host guard) is an ordinary error.
  - While latched, no `live` request is sent. Only `instances` (every 60 s) is polled, and the chip shows managed state from its body.
  - The poller never calls `status`. So an observer's chips never re-arm the bridge idle timer, and never show live data that only exists because an operator is online.
  - A 401 (expired login) is treated as an error, not a refusal: it backs off and retries.
- `visibilitychange` pauses polling. After 3 consecutive errors the interval becomes 20 s until the first success, the same shape as `createPreviewPoller`. A mutation calls `refresh()`.

### D7. `session-card-badge` review checklist

- A test reads every plugin `package.json` claim on `session-card-badge` and compares it with a checked-in list of `{ pluginId, component, reason }`.
- A claim missing from the list fails, with a message pointing to `app-bar-status` for machine-wide state. A list row with no matching claim also fails, so the list stays current.
- A static code check was rejected: a machine-wide badge can still read `session` as an action target (today's relay badge does), so no grep tells the two apart.

### D8. No-start mode for `service exec`, used by the OBS bridge (durable)

- **Context.** A viewer needs "attach if it is running". `ensure` is the only call that looks for a running instance, and it starts one when it finds none. Gating on the stored state instead gives a chip that says "not running" while OBS records (see Context). It also leaves two rare accidental starts: opening a bridge within 5 s of OBS quitting (cached state), and a heartbeat after a long sleep.
- **Choice.** An opt-in `--no-start` flag, sent as `noStart: true` in the `ensure` body.
  - `ensure` with `noStart` probes a known instance and may re-adopt a running one, but never reaches `startFresh`.
  - It skips the `failed` backoff return, because looking is not a start attempt; otherwise an OBS opened by hand after a failed Start stays hidden for up to 300 s. It keeps the `stop-failed` and sticky `unavailable` returns.
  - When it finds nothing, a recorded `failed` or `unavailable` state is returned as is, with its reason. Every other state becomes `stopped`.
  - While a start is in progress, it and `status()` answer `starting` at once instead of waiting for the per-service mutex. Otherwise `live` would hang for the whole start.
  - It returns the current state, with a lease only when `healthy`. `EnsureState` gains `stopped`, which `payload()` returns only for a no-start call; today it would map to `unavailable` / `invalid-definition`.
  - `exec --no-start` exits non-zero without spawning the child when the first `ensure` is not `healthy`.
  - On `lease-unknown` it calls `ensure` with `noStart`. With a new lease it continues. On `stopped`, `failed`, `unavailable` or `not-added` it ends the child through the existing signal and grace path. On `blocked` or `starting`, a non-2xx answer or an unreachable server it keeps the child and tries again at the next heartbeat. The CLI's `ensure()` helper turns every non-2xx answer into `state: "failed"` (`cli-service.ts:185-192`), so it must report an HTTP failure separately from a `failed` payload.
  - `BridgeManager` treats a no-start exit before the first reply as "not running": it does not count as a restart, set `lastError` or log "opened". Otherwise each 15 s poll of a stopped OBS would raise `restarts`.
  - `BridgeManager.argvFor` passes the flag for every panel operation. None relied on the start: today each requires `healthy` first.
- **Consequence.** A running OBS is adopted by the first operator poll, so observers then also see it as running. The bridge of an OBS that quits is closed by the next failed `live` request (D5).
- **Rejected alternatives.**
  - Treat `idle` as running and keep plain `exec`: a hand-started OBS, or any OBS after a dashboard restart, still shows "not running" until someone presses Start. The user chose the no-start mode over this.
  - Connect only while the popover is open: no recording cue at a glance.
  - Make no-start the default: breaks `exec` for jobs that rely on the start.

### D9. The bridge reconnects after a dropped websocket

`connection.ts` listens for the client's `ConnectionClosed` event, rejects calls in flight with `unreachable`, and tells `serve.ts`, which drops its client at once. The next request then opens a new connection. A request that OBS itself rejects stays `failed` and keeps the client.

### D10. Several instances: one cue, one selected instance

- Every service state maps to one cue:

| Service state | Cue |
|---|---|
| `healthy` or `idle`, with live data | recording, virtual camera on, or connected |
| `healthy` or `idle`, no live data (observer, or first poll pending) | connected ("running") |
| `healthy` or `idle` with `liveError` | needs attention |
| `blocked` | waiting on host |
| `failed`, `stop-failed`, `unavailable` | needs attention |
| `stopped`, `stopping`, `starting`, `not-added` | not running (the popover names the exact state) |
| `unknown`, `no-server` | needs attention |

- The chip shows the first matching state across instances, in this order: recording, virtual camera on, needs attention, waiting on host, connected, not running. With several instances its label names the instance.
- The popover picker sets the selected instance, kept in the store for the page load. The default is the first instance in the list.
- The chat group acts on the selected instance when it is `healthy` with live data, otherwise on the first one that is. It names the instance when there are several.

## Risks / Trade-offs

- [Held-open obs-websocket connection per healthy instance while an operator tab is visible] → Accepted (D5). Hidden tabs stop polling, and the 60 s idle close still applies once no operator tab is visible. An observer's chips cannot hold it (D6).
- [A core CLI/server change inside a UI change] → Opt-in flag, default path untouched, own task group and tests (D8). Once a chip has attached, the `/obs/` panel sees a hand-started OBS as running too. The panel keeps its own `healthy` gate, so without a mounted chip it still shows Start.
- [State-reader CLI spawns] → In steady state, none (D5 skips the read while live requests succeed). A stopped instance costs two short-lived processes per 15 s per operator tab.
- [The chips disappear with a collapsed desktop sidebar and in embed mode] → Accepted and documented. Collapsing is the user's choice, and `/obs/` and session cards remain reachable.
- [The phone app bar is visible only without an open session] → The browser badge falls back to the last selected session (D4), and the OBS chat group covers the open-session view.
- [An `ensure --no-start` from an older CLI] → The bridge and the server ship in the same package, so they always match.
- [Two runtime instances if `MobileOverlay` and the expanded sidebar both render `SessionList`] → The spec requires one *visible* instance. The poller is module-level and ref-counted, so a second instance adds no requests.
- [Row 1 crowding: two chips add 64 px] → The one-line guarantees apply only while no chip renders. With chips row 1 may wrap onto a second line at any width; it never clips.
- [Third-party plugins on `session-card-badge` with global state] → The checklist covers only in-repo plugins. The slot description and the plugin-scaffold docs point to `app-bar-status`.

## Migration Plan

- Additive slot: a minor version bump of `pi-dashboard-shared`, and a minor `PLUGIN_HOST_API_VERSION` bump with a refreshed `host-api-surface.json`.
- Moving the browser claim is internal (same repo, same release). An older client with a newer browser plugin is not a supported pairing (plugins ship with the dashboard).
- Rollback: revert the claim swap. The slot can stay.

## Seams under test

- `SLOT_DEFINITIONS` / `SlotPredicateInput` type tests: catch a missing definition or classification. They miss runtime placement.
- `validateManifest`: catches gates on `app-bar-status`. It misses component behaviour.
- `AppBarStatusSlot` (new, the only consumer of the slot): render tests for ordering, the empty state leaving no element, and an error boundary. They miss header layout.
- `AppBarChip` (new, shared primitive): size recipe, accessible name, ref forwarding, ARIA passthrough.
- Sidebar header layout tests (existing width matrix in `sidebar-header` tests / E2E): catch clipping and wrapping with chips. They miss plugin content.
- OBS `routes` test harness (`obsApp`, `host-gates.test.ts`): covers `live` tier, authority, no bridge left open when stopped, no process spawned while live requests succeed, the re-read after a failed live request, the `liveError` shape and no secret leaks. It misses real OBS behaviour.
- `obs-status-store` (new, the poller is the cost bound): fake-timer tests for the request count, the no-instance case, visibility pause, backoff, the 403 observer latch and the 401 retry. They miss rendering.
- `runServiceCli` `exec` / `ManagedServices.ensure` (existing seams): no start with `noStart`, adoption of a running instance, the `stopped` payload, child kept or ended per state, default mode unchanged.
- `serve` / `connectObs` (existing seams, injected fake client): reconnect after a dropped socket.
- `BrowserRelayBadge` component test: selected / last-selected target and the disabled state with neither.
- `obsCue()` (new, pure): the service-state to cue table and the order across instances. It misses rendering.
- `ObsAppBarChip` / `ObsContextGroup` (new components, stubbed fetch): controls, authority, instance choice. They miss layout.
- `App.tsx` → `SidebarSessionList` (existing test seam): the slot element is stable and does not re-render the session list.
- `session-card-badge` review checklist test (new): catches an unreviewed card badge. It cannot judge whether the written reason is true.
