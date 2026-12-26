# Proposal

## Why

Some plugins drive a single machine-wide resource: the user's own Chrome (browser relay) and the local OBS Studio. No plugin slot places UI in the app bar or at any other shell-level spot. The only visible slots are scoped to a folder, a session card or a chat view.

So `BrowserRelayBadge` claims `session-card-badge` and shows the same machine-wide tab list on every session card; it uses the card's session only as the target pane. OBS has no main-screen or chat-view surface at all. Its controls exist only at `/obs/` (opened from Settings) and in its settings card.

## What Changes

Mockup: mockups/2026-12-11-app-bar-status (in this change)

- **New slot `app-bar-status`** (multiplicity `many`, `react-only`, predicate-irrelevant).
  - Contributions render in row 1 of the sidebar app bar (`header-app-bar`), in the right-hand status group, before the notification control. They are ordered by plugin priority, then plugin id.
  - The shell mounts the slot once: `App.tsx` passes it to the sidebar header, so other `SessionList` renders (the settings preview) carry no chips. It is independent of the selected session and of how many sessions exist.
  - Props: `{ pluginContext }` only. A contribution that needs the current session reads `useSelectedSessionId()`.
  - The manifest validator rejects `predicate` / `shouldRender` on this slot, as it already does for `shell-headless`. A contribution with nothing to show renders `null` and leaves no element behind.
  - A runtime `AppBarChip` primitive gives plugins the header icon-button look (28 px, 18 px glyph, optional count and tone dot). It forwards its ref and the usual button / ARIA props, so menus and popovers can anchor to it.
  - Known limit: the slot lives in the expanded sidebar. A collapsed desktop sidebar and embed mode show no app-bar chips.
- **OBS app-bar chip** (`obs-studio` claims `app-bar-status`).
  - Shows when at least one OBS instance is provisioned. One icon button carries a state cue: recording, virtual camera on, connected, not running, waiting on host, or needs attention.
  - The popover offers the instance picker, current scene with scene switch, record and virtual-camera toggles, and "Open OBS panel" (`/obs/`).
  - Callers without operate authority see service state only, from the instance list, and get disabled controls with a reason. No preview image appears in the chip.
- **New operate-only route `GET /api/plugins/obs-studio/:service/live`.**
  - Today `status` never opens a connection to OBS, so recording, virtual-camera and scene state are only known while the panel holds a connection.
  - `live` requires the operate tier and operate authority. It attaches to a running OBS whatever state is stored, and returns the `status` body plus live data. When OBS is not running it returns the state alone. A bridge failure is reported as `liveError` in a 200 body, like `status`.
  - Its tier is declared in the plugin manifest's `routeTiers`, like every other OBS route.
  - The bridge connects in the new no-start mode (below), so it finds any running OBS and never starts one.
  - The chips poll it while the dashboard is visible, so the OBS connection stays open as long as an operator has the dashboard open (decided). This changes the existing "bridge closes after 60 s without panel requests" rule.
- **No-start mode for `service exec` (core).** `pi-dashboard service exec --no-start <id> -- …` and `ensure` with `noStart` attach only to a service that is already running.
  - The service manager's stored state is not enough to find OBS. A running OBS shows as `stopped` after a dashboard restart or when the user opened it by hand, and as `idle` about 30 s after the last lease ends. Only `ensure` looks for a running instance, and today `ensure` also starts one when it finds none.
  - The OBS bridge uses it for every operation. Once a chip has attached, the `/obs/` panel sees that OBS as running too; the panel itself is not changed. Default `ensure` / `exec` behaviour is unchanged.
- **OBS bridge recovers from a dropped connection.** `pi-obs serve` drops its client when OBS closes the websocket and reconnects on the next request. Today only the 60 s idle exit heals this, and constant polling would remove that.
- **Several OBS instances.** The chip shows the most important state across instances and names the instance. The popover picker selects the instance that the popover and the chat group act on.
- **OBS chat chip** (`obs-studio` claims `composer-context-group`).
  - An `OBS` context group in the composer dock's Context lane, beside Flows and Quota. It shows while live data of an OBS instance is available, with the same state cue, the current scene, and record / virtual-camera toggles.
  - It shares one poller with the app-bar chip.
- **Browser relay badge moves to the app bar.** `browser` drops its `session-card-badge` claim and claims `app-bar-status` instead. The badge becomes an `AppBarChip` (globe glyph + tab count).
  - The tab list and keyboard handling are unchanged. The menu gains a footer naming the target session, or a hint when there is none.
  - "Open in pane" / "Open all in pane" target the selected session, else the most recently selected one (on phones the app bar shows only while no session is open). With neither, those items are disabled and the menu says why.
  - Session cards no longer repeat the badge.
- **Review checklist for `session-card-badge`.** A repo test lists every `session-card-badge` claim with a one-line written reason why it is per-session. A new claim fails CI until its row is added, so a person judges every new card badge. No static check can tell a machine-wide badge from a per-session one, because a machine-wide badge can still use the session as an action target.
- Not in scope:
  - attaching an OBS screenshot to the chat (needs a composer attachment contract this slot does not have)
  - app-bar chips for other plugins (chat-gateway, google, gmail)
  - OBS server routes beyond `live`
  - changing the `/obs/` panel's own polling
  - a collapsed-sidebar or embed-mode home for app-bar chips

## Capabilities

### New Capabilities
- (none)

### Modified Capabilities
- `dashboard-shell-slots`:
  - adds `app-bar-status` to the frozen slot list
  - adds the `app-bar-status` slot (definition, props, predicate classification, consumer, single mount, validator rule) and the `AppBarChip` primitive
  - adds the `session-card-badge` review checklist
- `dashboard-plugin-loader`: exempts `app-bar-status` from rendering intent broadcasts.
- `plugin-host-api`: adds `AppBarChip` to the public surface.
- `managed-services`: adds the no-start mode of `ensure` / `exec`.
- `sidebar-header`:
  - row 1 hosts the `app-bar-status` contributions in the status group, before the notification control
  - with no chip, the existing composition and one-line guarantees are unchanged; with chips, row 1 may wrap but never clips
- `browser-plugin-settings`:
  - the "Browser badge lists relay tabs" requirement moves from the session card to the app bar
  - pane actions target the selected session, else the most recently selected one, and are disabled when there is none
  - the relay-snapshot freshness rules move here from `session-card-subcards`
- `session-card-subcards`: the STATUS gate no longer names the browser relay badge. Machine-wide state is barred from `session-card-badge`.
- `obs-studio-panel`:
  - adds the operate-only `live` route, the app-bar chip and the chat-view context group, with their visibility, controls, authority handling and shared polling bounds
  - modifies "Fixed relay operations" (adds `live`) and "Preview cost bound" (operator chips keep the bridge open)

## Discipline Skills

- `security-hardening`: OBS controls appear on two new always-visible surfaces. They must keep the existing observe/operate split (`identity.hasOperateAuthority`, route tiers) and must never surface the password or the screenshot to observe-tier callers. The chips of an observer must not keep the bridge open. `noStart` narrows what `ensure` does and must not widen who may call it.
- `performance-optimization`: one shared poller across the app-bar chip and chat group. It polls only while the document is visible. With no instance provisioned it makes only the instance-list read. A held-open bridge per healthy instance is the accepted cost; the steady state must not spawn a state-reader process per poll.
- `observability-instrumentation`: `exec --no-start` names on stderr why it did not run or ended the child.
- `doubt-driven-review`: the slot id, the host API export and the CLI flag are public API; reviewed before they stand.
- `review-code`: before commit.

## Impact

- `packages/shared/src/dashboard-plugin/slot-types.ts`, `slot-props.ts`, slot taxonomy tests.
- `packages/dashboard-plugin-runtime/src/slot-consumers.tsx` (new `AppBarStatusSlot`, exported from `host.ts`), new `AppBarChip` (exported from `public.ts`), `manifest-validator.ts`, `PLUGIN_HOST_API_VERSION` minor bump and `host-api-surface.json`.
- `packages/server/src/services/` (`cli-service.ts`, `routes.ts`, `service-manager.ts`) and `packages/shared/src/services/schema.ts` (`EnsureState` gains `stopped`, returned only in no-start mode).
- `packages/client/src/App.tsx` (memoized slot element) and `components/session/SessionList.tsx` (`appBarStatus` prop, passed through `SidebarSessionList.tsx`), `packages/client/src/components/primitives/header-icon-button.ts` (recipe moves to the runtime), `packages/client/src/generated/plugin-registry.tsx` (regenerated).
- `packages/obs-studio-plugin/src/server/routes.ts` (`live` route), `server/bridge.ts` (`--no-start`), `core/serve.ts` and `core/connection.ts` (reconnect), `package.json` (two new claims, one `routeTiers` row), `src/client/` (status store, `ObsAppBarChip`, `ObsContextGroup`, i18n catalog entries).
- `packages/browser-plugin/package.json` (claim swap), `src/client/BrowserRelayBadge.tsx` (`AppBarChip`, selected-session target), `BrowserRelayFeed.tsx` (records the last selected session), `index.tsx` (drops `hasRelayTabsForBadge`), tests, `tests/e2e/browser-relay.spec.ts`.
- `packages/server/src/__tests__/fixtures/plugin-route-tiers-snapshot.json` (one new OBS row).
- `packages/dashboard-plugin-skill` slot templates / docs (new slot listed).
- Mock-site support: `mockups/mock-site.config.ts` (`@browser`, `@obs` aliases), `mockups/_locate/dashboard-page.tsx` (`setupRegistry` prop).
- Docs: packages/docs-site/src/content/docs/tools/browser-relay.mdx
- Docs: packages/docs-site/src/content/docs/sessions/session-list.mdx
- Docs: packages/docs-site/src/content/docs/chat/live-chat.mdx
- Docs: packages/docs-site/src/content/docs/tools/obs-studio.mdx (NEW, registered in `packages/docs-site/src/docs-registry.ts`)
- Docs: screens
- Docs: catalog
