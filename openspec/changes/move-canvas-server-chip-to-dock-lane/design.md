# Design

## Context

See proposal.md (Why) for motivation. For requirements, see `specs/composer-dock-surfacing`, `specs/composer-dock`, `specs/auto-canvas` and `specs/plugin-host-api`.

Current state:
- `CanvasDriver` (`packages/client/src/components/canvas/CanvasDriver.tsx:50`) gets the selected session's `CanvasState` from App's `canvasMap` (`packages/client/src/App.tsx:3393-3396`).
  - It publishes the declared port with `setActiveCanvasPort` (`CanvasDriver.tsx:56-59`).
  - It renders `CanvasServerChip` plus the mobile file chip, portaled into `composer-stack-anchor` (`App.tsx:2813-2819`, `CanvasDriver.tsx:126`), with a fixed fallback otherwise (`CanvasDriver.tsx:133-143`).
- `CanvasState.chip` holds at most one `ServerChip` (`packages/client/src/lib/canvas/canvas-gate.ts:76`).
- `CanvasServerChip` (`packages/client/src/components/canvas/CanvasServerChip.tsx:27`) does three things:
  - builds the label and address;
  - calls `useOpenCanvasTarget().openServer(port, path)`, which probes and opens the restricted preview;
  - shows `serverStatus` (`not-running`, `not-responding`). The status is state local to the hook (`useOpenCanvasTarget.ts:38`).
- `ComposerDock` (`packages/client/src/components/chat/ComposerDock.tsx`) orders lanes through `orderLanes` and `DOCK_LANE_ORDER` (`composer-dock-model.ts:14-17`, `:90`). A lane key missing from the order is dropped.
  - Its collapsed `SummaryBar` (`ComposerDock.tsx:337-373`) joins `summaryText` segments into one truncating span.
  - Collapse is per session in `localStorage` under `pi-dashboard:composer-dock-collapsed:<id>` (`packages/client/src/lib/util/dock-collapsed.ts:16`).
- `ComposerDockHost` (`App.tsx:2830`) builds lanes with `useComposerDockLanes`.
- Plugin clients reach host services through `PluginReactContext` (for example `useShellToast`, `packages/dashboard-plugin-runtime/src/plugin-context.tsx:263`). `PLUGIN_HOST_API_VERSION` is `3.0.0` (`packages/shared/src/dashboard-plugin/host-api.ts:14`).

## Goals / Non-Goals

**Goals:** a single surface lifecycle that host lanes and plugins share. The Preview lane reuses the exact probe path. No new layout row exists outside the dock.

**Non-Goals:** keeping a server overlay when no dock renders; multi-server lanes; a server-side store for surfaces (they are client-only UI state); plugin surfaces on an expanded dock.

## Decisions

### D1. Surfaces live in a per-session client store, rendered by the dock (durable)

- **Context:** surfaces come from two places: host lanes (Preview), wired in `ComposerDockHost`, and plugin components rendered anywhere under the app-root `PluginContextProvider` (`App.tsx:3324`). That provider carries only `selectedSessionId` (`plugin-context.tsx:557`), and per-session slots render for sessions that are not selected (for example, inside each `SessionCard`).
- **Choice:** a client store, `packages/client/src/lib/util/dock-surfaces.ts` (next to `dock-collapsed.ts`). It is keyed by session id, and each entry is `{ source, key, title, detail?, icon?, action?, onDismiss?, ttlMs?, arrivedAt }`.
  - Host-lane entries carry no row data. `ComposerDock` renders a host surface with the lane's own row (the `DockLane` for `source`), so the Preview row's Open and probe status come from the same `usePreviewLane` instance (D10).
  - App injects the known session ids into the store (`setKnownSessions`), from the same `sessions` map it passes to `PluginContextProvider` (`App.tsx:3326`). Requests for unknown ids are refused, and on load, records for ids that are no longer known are swept.
  - Identity is `source + key`. `source` is `host:<lane>` or `plugin:<id>`, so a plugin can never collide with a host key.
  - The plugin request takes an **explicit `sessionId`**. The host does not infer it from the selected session.
  - `PluginReactContext` (one app-root provider) carries the session-agnostic `requestSurface`. `useDockSurface()` binds `source` from the calling contribution's plugin identity (`useCurrentPluginId()` / `CurrentPluginContext`, `plugin-context.tsx:196-234`). With no plugin id, or with no `requestSurface`, it falls back to a no-op like `useShellToast`.
  - App passes `requestSurface` into the app-root `PluginContextProvider` next to `showToast` (`App.tsx:3372-3383`).
  - The store validates `key` against `[A-Za-z0-9:._-]{1,64}` and applies the 30 s per-plugin-per-session limit on new keys (same-key updates and refusals do not count) and the 10-minute mute.
  - `ComposerDock` reads the bound session's entries. It renders them only while live (`live` prop, `App.tsx:2835`), collapsed and with a bar ("Surfaces never create a dock"). A frozen underlay dock renders none, and neither does the hidden chat pane in `full` editor mode (`SplitWorkspace.tsx:134-142`).
- **Rejected:**
  - Binding to the selected session: a plugin in session A's card would surface into session B.
  - A `DockLane.surface` flag: plugins do not own lanes.
  - A shell slot: it orders by claim priority, not arrival, and has no TTL.

### D2. Closes persist per session: host declarations settle once, plugins are muted for 10 min (durable)

- **Choice:** one `localStorage` record per session, `pi-dashboard:dock-surface-dismissed:<sessionId>`, holding `{ settled: string[], mutedUntil: Record<pluginId, epochMs> }`. Storage that is missing or throws never throws back, the same rule as `dock-collapsed.ts:24`.
  - The Preview lane settles a **declaration** when it is closed or opened. The identity is the chip's `declarationId` (the `canvas` tool call id, `canvas-accumulator.ts:173`) or `port:<n>` for a bridge announcement without one.
  - A settled declaration never surfaces again. A new `canvas()` call has a new id and surfaces. `settled` keeps the last 20 ids per session: an evicted id belongs to a declaration that does not recur.
  - A plugin close sets `mutedUntil[pluginId] = now + 10 min`; entries past their time are dropped on read.
  - Records of sessions no longer known are swept (D1).
- **Rejected:**
  - Clearing host closes on the `expire` broadcast. Expiry is not always sent (`surfaceChip` overwrites the active port, `canvas-accumulator.ts:128`) and only reaches connected tabs.
  - Per-key plugin closes, which a plugin can sidestep by alternating keys (cycle-2 finding; the user chose option A).
  - In-memory only, because a close must survive a reload.

### D3. TTL: render time only, pause on hover/focus, user setting turns it off

`dockSurfaceAutoHide` is a `DisplayPrefs` field. It gets the shared type, the three preset defaults, and the override merge (`packages/shared/src/display-prefs.ts:136-172`, `:269`, `:288`, `:307`, `:365`), plus the server backfill and merge (`packages/server/src/persistence/preferences-store.ts:361-380`, `:1206-1231`), a row in `DisplayPrefsSection.tsx`, and an entry in `settings/search/settings-index-data.ts`. The counter runs only while the row is visible (rendered in a live, visible chat pane and not folded into "+N more"), unhovered and unfocused. The store clamps it to 5 000–60 000 ms. A new dashboard setting, `dockSurfaceAutoHide` (default `true`, labelled "Auto-hide surfaced rows"), ignores every TTL when it is off, which satisfies WCAG 2.2.1 "turn off". The remaining seconds are a leaf outside the live region.

### D4. Preview segment pinned in the bar

`SummaryBar` splits the `preview` segment into a trailing `flex-none` span (mock `#/8`). The accessible name keeps lane order (`ComposerDock.tsx:357`).

### D5. Preview lane owns the probe UI

`usePreviewLane(chip)` (new, `components/chat/`) builds the lane with key `preview` and adds it to `DOCK_LANE_ORDER` after `openspec` (`composer-dock-model.ts:17`).
- Open calls `useOpenCanvasTarget().openServer`, and the row shows `serverStatus`.
- The label/address helpers move to `components/canvas/server-chip-label.ts`, and `CanvasServerChip.tsx` is deleted.
- `CanvasDriver` keeps `setActiveCanvasPort`. It renders only the mobile tap-to-open chip, for file or URL targets (`CanvasDriver.tsx:96`).
- In compact mode the lane is a normal disclosure chip whose sheet holds the row. The user accepted three taps on a phone.
- `ComposerDockHost` gets `canvasChip` from App (`canvasMap.get(selectedId)?.chip`).
- The dock renders inside `renderSessionDetail` (`App.tsx:2557`), which is reached through routes wrapped by `SplitWorkspaceProvider` (`App.tsx:3361-3426`). Task 2.2 asserts this with a render test.

### D6. Surfacing a new Preview server

The lane requests source `host:preview`, key `preview:<port>`, with no TTL whenever its bound session's chip carries a declaration that is not settled (D2). This covers a declaration that arrived while another session was bound. A successful Open settles the declaration and ends the surface. A chip expiry ends the surface, but the declaration stays as it is.

### D7. Plugin input is untrusted data

The host renders text as React text and truncates it at 80/120/24 characters (title/detail/action label). `icon` is MDI path data, the existing convention (`manifest-types.ts:266`, `slot-registry.ts:141`). It is passed only as an SVG `d` attribute and validated against the path-data character set; anything invalid falls back to a generic icon. `action.onActivate` is wrapped in try/catch, and an exception is logged with `console.warn` naming the plugin.

### D8. No peek while surfaced rows show

`useDockCollapse` does not arm the hover peek while the surface list renders rows. Clicking the bar still expands. A surface that arrives during a peek waits until the peek ends. This avoids rows sitting between the bar and the overlay, a Preview row duplicated in the overlay, and changes to the peek close rule. The peek requirement is MODIFIED to add only this arm condition.

### D9. Row budget: surfaced rows are the collapsed dock's scrollport

A collapsed dock has no scrollport (`chat-pane-row-class.ts:1-7`, `:121-132`). The surfaced-rows container becomes one: `overflow-y-auto`, `min-h-0`. The bound of `composer-dock:collapsed` and `composer-dock:collapsed-yolo` stays the bar (plus the YOLO footer), so the existing "Dock is a shrinkable row" requirement is unchanged. Rows are content above the bound: the transcript yields first, then the rows scroll and may shrink to nothing.

### D10. Surfaced Preview row shares the lane's probe state

The surfaced Preview row is built from the same `usePreviewLane` instance as the lane row, so one `useOpenCanvasTarget` state drives both. A failed probe shows its status in the surfaced row, which stays. Only a successful open ends the surface.

## Seams under test

- `ComposerDock` render (RTL, `packages/client/src/components/chat/__tests__/`). Catches: lane order, the pinned Preview segment, surfaced rows (stacking, cap, close, Escape focus, collapse/expand visibility, no focus steal, live-region text). Misses: real layout geometry.
- `dock-surfaces` store (new: a pure module for TTL clamp, pause, setting off, arrival order, source-scoped replace-by-key, per-source single surface, declaration settling, plugin mute, sweep). Catches: lifecycle rules without a DOM. Misses: rendering.
- `usePreviewLane` via `ComposerDockHost` render with a mocked `useOpenCanvasTarget`. Catches: probe only on Open, status text, surface on a new port, no resurface after close. Misses: the real loopback probe, which existing `probe-loopback` tests cover.
- `CanvasDriver` render (existing `components/__tests__/CanvasDriver.test.tsx`). Catches: the server chip is gone, the file chip still goes into the slot or fallback, the port is still published.
- `useDockSurface` through `PluginContextProvider` (existing `dashboard-plugin-runtime/src/__tests__/shell-toast-and-folder-page-slot.test.tsx` pattern). Catches: the no-op without a host, the plugin-id source binding, plain-text rendering.
- Host API surface check (existing `host-api-surface.json` gate). Catches: the export and the version bump.
- `orderLanes` / `DOCK_LANE_ORDER` (`composer-dock-model.ts`, existing). Catches: lane order. Misses: rendering.
- Display prefs: `packages/shared/src/display-prefs.ts` presets and merge, and `packages/server/src/persistence/preferences-store.ts` backfill (existing tests). Catches: `dockSurfaceAutoHide` default and persistence. Misses: the toggle UI.
- Chat-pane row table (`lib/layout/chat-pane-row-class.ts`, existing `chat-pane-row-class.test.ts`). Catches: the collapsed bound is unchanged. Misses: real geometry.
- Docs registry (`packages/docs-site/src/__tests__/docs-registry.test.ts`, existing). Catches: the new page's spec references.
- Host API compatibility gate (existing `host-api-gate.test.ts`). Catches: refusal of a plugin needing the new minor on an old host.
- Playwright (`tests/e2e/`, docker harness). Catches: in-flow geometry (the row does not intersect the transcript), the 375 px pinned segment, and 44 px targets. Misses: plugin API paths.

## Risks / Trade-offs

- [Two taps to Open after a close or TTL expiry] → accepted by the user. Surfacing covers the first arrival.
- [Plugin surfaces become a notification channel and get spammy] → one active surface per plugin per session, a visible cap of 2 plus "+N more", closes remembered.
- [A plugin surface is invisible while the dock is expanded] → accepted by the user (option 2, mock `#/13`). It shows when the dock collapses.
- [Three taps to Open on a phone] → accepted by the user (compact mode).
- [Surfaced rows push the composer out of a short pane] → D9 makes the rows the collapsed dock's scrollport and updates the row table.
- [Losing the fallback hides a declared server in full-editor mode] → deliberate non-goal. Returning to split mode shows the lane.
- [The public API is irreversible once released] → a minor bump and the snapshot gate; doubt-review covers the API shape before implementation.

## Migration Plan

Client-only rollout. There is no data migration. The rollback is reverting the change; stored dismissed keys are harmless if left behind.
