# Proposal

## Why

A declared dev server (`canvas({ target:{ kind:"server" } })` or a bridge `canvas_server_declare`) shows as a floating pill in its own row above the composer dock. The pill costs about 56 px of transcript height for one fact, uses a different shape from the dock, does not line up with the dock's inset, and stacks vertically when there is more than one chip. Overlapping the transcript is not an option, because it would hide the response text. The server is session context, and the dock already shows session context.

## What Changes

- The declared server moves into a new **Preview** lane of the composer dock. Expanded, the lane row shows the title, `127.0.0.1:<port><path>` and **Open**. **Open** runs the same probe the chip runs today: a human-initiated tap, a restricted preview, "Server not running" or "Server not responding". Collapsed, the summary bar shows a `1 preview server` segment.
- The Preview segment stays visible on a collapsed bar: it is **pinned at the bar's end**, and the other segments truncate before it (phone fix 2, mock `#/8`).
- New generic **dock lane surfacing**: a lane can surface *only its own row* above the collapsed summary bar.
  - The row sits in flow: the transcript gives up its height, nothing is covered.
  - Every surfaced row is closable, and a close is remembered per surface key.
  - Rows stack newest first; at most 2 show, then a "+N more" control.
  - An optional TTL is clamped by the host and paused while the pointer or focus is on the row. When it runs out, the row folds back into the bar. A new setting, "Auto-hide surfaced rows" (on by default), turns every TTL off.
  - Surfaced rows show only on a live, collapsed dock that already has lane content; a surface never creates a dock. "+N more" reveals the extra rows in place. The bar does not hover-peek while rows show.
  - Closing a plugin's row mutes that plugin for the session for 10 minutes and calls its `onDismiss`. A plugin may surface at most once per 30 s per session.
  - Surfaced rows never take focus.
  - The Preview lane surfaces when a new server is declared. Opening the server or closing the row ends the surface.
- The plugin runtime gets a public **`useDockSurface()`** hook so plugins can surface a row for an explicitly named session, with an optional `ttlMs`. Keys are scoped per plugin. This is a host API minor bump with a refreshed surface snapshot.
- **BREAKING (UI):** the server chip leaves the chip slot above the dock, and the bottom-right fixed overlay for the server chip goes away. When no live dock exists, no server affordance is shown.
- Unchanged: the phone tap-to-open canvas chip (file or URL target) stays in the chip slot. The declare/announce protocol, port re-validation and probe semantics are also unchanged.
- Mockup: openspec/changes/move-canvas-server-chip-to-dock-lane/mockups/2026-12-17-canvas-server-chip-placement (in this change). It was adopted from the explore mockup root during planning, and its decision is accepted: variant A with surfacing frames `#/9`–`#/12` and phone fix 2 `#/8`.

## Non-goals

- A one-tap Open on the collapsed bar (variant B) or in the composer toolbar (variant C). The user accepted two taps from a collapsed dock without a surface.
- Keeping the server chip as a slimmer tab in the slot (variant E).
- Putting the Preview lane first in lane order (phone fix 1).
- A one-tap Open in compact (phone) mode. Opening through the Preview chip's sheet takes three taps, which the user accepted.
- Showing plugin surfaces on an expanded dock (mock `#/13`, option 1 rejected).
- A fallback location for the server when no live dock renders: no composer, the editor in full-width mode, or a frozen underlay.
- Moving the phone tap-to-open chip into the dock.
- Showing more than one declared server: `CanvasState.chip` holds one server, and that stays as is.

## Capabilities

### New Capabilities

- `composer-dock-surfacing`: a dock lane can surface its own row above the collapsed summary bar. Covers stacking, the close/TTL lifecycle, focus and announcements, and the plugin `useDockSurface()` entry point.

### Modified Capabilities

- `composer-dock`:
  - The lane order gains Preview.
  - The summary bar keeps the Preview segment pinned at its end.
  - The canvas chip tray anchor scenario now covers only the tap-to-open chip.
  - The bar does not hover-peek while surfaced rows show.
  - The live region also announces surfaced row titles.
  - The quiet-session scenario counts a declared server as dock content.
  - New Preview lane requirement.
- `auto-canvas`:
  - The chip tray holds only the phone tap-to-open chip.
  - The server chip's label/address/alignment requirement moves to the Preview lane row.
- `plugin-host-api`: the public runtime surface adds `useDockSurface()` with a minor version bump.

## Impact

- Client:
  - `packages/client/src/components/canvas/CanvasDriver.tsx`: stops rendering `CanvasServerChip`.
  - `CanvasServerChip.tsx` is retired; its label/address logic moves to the lane.
  - `packages/client/src/components/chat/ComposerDock.tsx`: surfaced rows and the pinned bar segment.
  - `composer-dock-model.ts`: new `preview` lane key in `DOCK_LANE_ORDER`.
  - `ComposerDockHost.tsx` / `useComposerDockLanes.ts`: the Preview lane gets the canvas chip from App's `canvasMap`.
  - `App.tsx`: wiring.
  - A new surface store per session, `lib/util/dock-surfaces.ts`, with closes persisted next to `lib/util/dock-collapsed.ts`.
  - The `composer-dock:collapsed` entry in `lib/layout/chat-pane-row-class.ts`.
  - A new `dockSurfaceAutoHide` display preference: `packages/shared/src/display-prefs.ts`, `packages/server/src/persistence/preferences-store.ts`, `DisplayPrefsSection.tsx`, and the settings search index.
- Plugin runtime:
  - `packages/dashboard-plugin-runtime/src/plugin-context.tsx` and `public.ts` (`useDockSurface`, input types).
  - `host-api-surface.json`.
  - `PLUGIN_HOST_API_VERSION` one minor above its value at merge time (3.0.0 → 3.1.0 today) in `packages/shared/src/dashboard-plugin/host-api.ts`.
- i18n: new strings for the lane label, summary, Open, dismiss, "+N more" and the remaining-time text.
- Tests: the existing CanvasDriver/chip tests change. New dock surfacing and Preview lane tests.
- Docs:
  - `Docs: packages/docs-site/src/content/docs/chat/session-context.mdx`: a NEW page registered in `packages/docs-site/src/docs-registry.ts`, covering the dock, the Preview lane and surfaced rows.
  - `Docs: screens`
  - `Docs: catalog`

## Discipline Skills

- `doubt-driven-review`: the public plugin API addition (`useDockSurface`, host API minor bump) is irreversible once released.
- `security-hardening`: plugin-supplied surface text is untrusted input. The loopback probe must stay human-initiated, with no fetch on surface.
- `review-code`: before commit.
