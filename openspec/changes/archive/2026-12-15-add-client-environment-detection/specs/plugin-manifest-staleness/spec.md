## MODIFIED Requirements

### Requirement: Client detects staleness on mount and renders banner

The client SHALL fetch `/api/plugins/manifest` on every connection (initial mount and reconnect) and compare the returned hash to the embedded `PLUGIN_REGISTRY_HASH`. When the hashes differ, the client SHALL render a non-blocking banner at the top of the shell with text "Dashboard plugins were updated. Refresh to load the latest contributions." and a "Refresh" button that triggers `window.location.reload()`.

The banner SHALL be dismissible (per-session) and SHALL re-appear on next reconnect if staleness persists.

In an installed PWA (`detectShell().shell === "pwa"`, from `client-environment-detection`) the banner SHALL NOT render: its Refresh action cannot be performed there reliably, so the message is ignored.

#### Scenario: Up-to-date bundle hides banner

- **WHEN** client mounts and server hash equals embedded hash
- **THEN** no staleness banner is rendered

#### Scenario: Stale bundle shows banner

- **WHEN** client mounts and server hash differs from embedded hash
- **THEN** the staleness banner is rendered with a "Refresh" button

#### Scenario: Refresh button reloads page

- **WHEN** the user clicks the banner's "Refresh" button
- **THEN** the client SHALL call `window.location.reload()` and the freshly-loaded page SHALL embed the new hash

#### Scenario: Installed PWA ignores staleness

- **WHEN** the client runs as an installed PWA (any installed display mode or iOS `navigator.standalone`) and the server hash differs from the embedded hash
- **THEN** no staleness banner SHALL be rendered

### Requirement: Server broadcasts manifest changes over WebSocket

When server-side plugin discovery runs after process start (e.g. after `/api/plugins/install` succeeds, or any code path that calls `refreshPluginDiscovery()`) AND the new hash differs from the previous one, the server SHALL broadcast `{ type: "plugin_manifest_changed", hash: string }` to every subscribed browser client over the existing WebSocket.

The client SHALL update its banner state from the broadcast without needing to refetch `/api/plugins/manifest`; an installed PWA (`detectShell().shell === "pwa"`) SHALL still receive the broadcast but SHALL NOT render the banner.

#### Scenario: Plugin install triggers broadcast

- **WHEN** a plugin is installed via `POST /api/plugins/install` and the server completes rescan
- **THEN** every connected client SHALL receive `plugin_manifest_changed` with the new hash, and every connected client that is not an installed PWA SHALL render the staleness banner without a manual refetch
