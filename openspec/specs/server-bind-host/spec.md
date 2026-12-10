# server-bind-host Specification

## Purpose
TBD - created by archiving change configurable-bind-host. Update Purpose after archive.

## Requirements

### Requirement: Loopback bind default

The dashboard HTTP server and the pi gateway WebSocket server MUST bind `127.0.0.1` by default. When no bind host is configured via flag, environment, or config file, both listeners SHALL be reachable only on loopback and MUST NOT be reachable on any routable network interface.

#### Scenario: default install binds loopback only
- **GIVEN** no `--host` flag, no `PI_DASHBOARD_HOST` env var, and no `bindHost` in config.json
- **WHEN** the dashboard server starts
- **THEN** the HTTP listener SHALL bind `127.0.0.1`
- **AND** the pi gateway WebSocket listener SHALL bind `127.0.0.1`
- **AND** neither port SHALL accept a connection arriving on a non-loopback interface

#### Scenario: model-proxy second port stays loopback
- **GIVEN** the optional model-proxy second port is enabled
- **WHEN** the server starts with any `bindHost` value
- **THEN** the model-proxy second port SHALL remain bound to `127.0.0.1`

### Requirement: Bind host resolution precedence

The effective bind host MUST resolve through the same precedence chain used for `port`: the `--host` CLI flag overrides the `PI_DASHBOARD_HOST` environment variable, which overrides `config.bindHost` from config.json, which overrides the hardcoded default `127.0.0.1`. The resolved bind host SHALL govern both the HTTP listener and the pi gateway listener.

#### Scenario: env var opts into all interfaces
- **GIVEN** `PI_DASHBOARD_HOST=0.0.0.0` and no `--host` flag
- **WHEN** the server starts
- **THEN** the HTTP and pi gateway listeners SHALL bind `0.0.0.0`

#### Scenario: CLI flag overrides env and config
- **GIVEN** `PI_DASHBOARD_HOST=0.0.0.0`, `config.bindHost = "10.0.0.5"`, and `--host 127.0.0.1`
- **WHEN** the server starts
- **THEN** the listeners SHALL bind `127.0.0.1`

#### Scenario: config overrides default
- **GIVEN** `config.bindHost = "10.0.0.5"` and no flag or env var
- **WHEN** the server starts
- **THEN** the listeners SHALL bind `10.0.0.5`

### Requirement: Bind host change requires restart

Changing `bindHost` through the config API MUST be reported as restart-required, consistent with `port` and `piPort`. The running server SHALL NOT attempt to rebind a live socket; the new bind host SHALL take effect only on the next start.

#### Scenario: writing bindHost reports restart required
- **GIVEN** a running server
- **WHEN** the config API persists a new `bindHost` value
- **THEN** the write result SHALL indicate a restart is required
- **AND** the live listeners SHALL keep their current bind until restart

### Requirement: Settings exposes a constrained interface picker

The Settings UI MUST present the listen interface as a constrained choice — Local only (`127.0.0.1`), All interfaces (`0.0.0.0`), or a specific detected interface — rather than a free-text host field. The specific-interface options SHALL come from the existing network-interfaces detection endpoint. Selecting All interfaces while neither authentication nor trusted networks are configured SHALL display an advisory exposure warning; the warning SHALL NOT alter request-guard behavior.

#### Scenario: picker offers detected interfaces
- **GIVEN** the host has a non-internal IPv4 interface `10.0.0.5`
- **WHEN** the user opens the listen-interface picker and chooses "Specific interface"
- **THEN** `10.0.0.5` SHALL appear as a selectable option sourced from the network-interfaces endpoint

#### Scenario: exposure warning on all-interfaces without guard config
- **GIVEN** no auth providers and no trusted networks are configured
- **WHEN** the user selects All interfaces
- **THEN** an advisory exposure warning SHALL be shown
- **AND** the request guard behavior SHALL remain unchanged

### Requirement: Bind reachability predicate

The system SHALL expose a pure, testable predicate that decides whether a bind host can serve a configured trusted entry.

Evaluation order, first match wins:
1. A **loopback trusted entry** SHALL be exempt from the predicate and SHALL NEVER be reported unreachable, whatever the bind host. This exemption takes precedence over the containment rule below. An entry is loopback when every address it can match lies within `127.0.0.0/8` — so `127.0.0.1`, `127.0.0.*`, `127.*.*.*` and `127.0.0.0/8` are exempt, while `127.0.0.0/7` is NOT, because it also matches `126.x.x.x`.
2. A bind host that is not an IPv4 literal — `::`, any IPv6 literal, or a hostname — SHALL be treated as reachable for every entry. The predicate is advisory, so an un-modellable bind host SHALL fail open and stay silent rather than warn on a bind it cannot reason about.
3. A bind host of `0.0.0.0` SHALL be reachable for every entry.
4. Otherwise a trusted entry SHALL be reported **unreachable** when the bind host is not an address contained by that entry's range.

The predicate SHALL accept exact IP, wildcard (`10.0.0.*`, `10.0.*.*`), and CIDR (`192.168.1.0/24`) entry formats, matching the formats accepted by the Trusted Networks section. It SHALL evaluate the union of `config.auth.bypassHosts` and top-level `config.trustedNetworks`, because both feed the runtime guard.

Containment is an **address**-level test, not a routing test: an entry whose range contains the bind host is reported reachable even if no route to that network exists. This is sufficient for an advisory and SHALL NOT be represented as a reachability guarantee.

#### Scenario: Loopback entry exempt under a specific-interface bind
- **GIVEN** the bind host is `10.0.0.5`
- **AND** the only trusted entry is `127.0.0.1`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry, because the loopback exemption precedes containment

#### Scenario: Non-IPv4-literal bind host fails open
- **GIVEN** the bind host is `::` or a hostname
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry

#### Scenario: Multi-segment wildcard containment
- **GIVEN** the bind host is `10.0.0.5`
- **AND** `auth.bypassHosts` contains `10.0.*.*` and `192.168.1.*`
- **WHEN** the predicate is evaluated
- **THEN** `10.0.*.*` SHALL be reachable
- **AND** `192.168.1.*` SHALL be unreachable

#### Scenario: Loopback bind cannot serve a LAN range
- **GIVEN** the resolved bind host is `127.0.0.1`
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report `192.168.1.0/24` as unreachable

#### Scenario: Specific-interface bind cannot serve a foreign range
- **GIVEN** the resolved bind host is `10.0.0.5`
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report `192.168.1.0/24` as unreachable

#### Scenario: Specific-interface bind inside the trusted range is reachable
- **GIVEN** the resolved bind host is `192.168.1.42`
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry

#### Scenario: All-interfaces bind is always reachable
- **GIVEN** the resolved bind host is `0.0.0.0`
- **AND** `auth.bypassHosts` contains any set of entries
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry

#### Scenario: Loopback trusted entry never warns
- **GIVEN** the resolved bind host is `127.0.0.1`
- **AND** the only trusted entries are `127.0.0.1`, `127.0.0.2`, `127.0.0.*` and `127.0.0.0/8`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry

#### Scenario: No trusted entries configured
- **GIVEN** both `auth.bypassHosts` and `trustedNetworks` are empty or absent
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report no unreachable entry

#### Scenario: Wildcard and exact entry formats
- **GIVEN** the resolved bind host is `127.0.0.1`
- **AND** `auth.bypassHosts` contains `10.0.0.*` and `10.0.0.7`
- **WHEN** the predicate is evaluated
- **THEN** it SHALL report both entries as unreachable

### Requirement: Effective bind host is the predicate's input

The bind host the predicate evaluates MUST be the host the server actually resolved: `--host`, else `PI_DASHBOARD_HOST`, else `config.bindHost`, else the default. `config.bindHost` alone is NOT a valid input. The predicate's input SHALL be the unsaved System › Server "Who can connect" draft when one exists, else `pendingBindHost`. The server SHALL evaluate its own startup log and reported field against `pendingBindHost` by the same rule.

#### Scenario: Saved but unrestarted does not re-show the advisory
- **GIVEN** `resolvedBindHost` is `127.0.0.1`
- **AND** config.json now sets `bindHost` to `0.0.0.0` with no overriding flag or environment variable, so `pendingBindHost` is `0.0.0.0`
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the On my Wi-Fi trusted list renders
- **THEN** the advisory SHALL NOT be displayed
- **AND** the System › Server "Restart server" control SHALL indicate a pending restart

#### Scenario: Flag or environment still wins over a saved config value
- **GIVEN** the server was started with `--host 127.0.0.1`
- **AND** config.json sets `bindHost` to `0.0.0.0`
- **WHEN** `pendingBindHost` is computed
- **THEN** it SHALL be `127.0.0.1`, because the flag also wins on the next start
- **AND** the advisory SHALL be displayed for any non-loopback trusted entry

#### Scenario: Resolved host is frozen at boot
- **GIVEN** the server bound `127.0.0.1` at boot
- **WHEN** config.json is edited to `0.0.0.0` while the server runs
- **THEN** `resolvedBindHost` SHALL still report `127.0.0.1`
- **AND** the System › Server "Restart server" control SHALL indicate a pending restart

#### Scenario: Pending bind host change is pushed to connected browsers
- **GIVEN** a browser socket is connected with `pendingBindHost` equal to `127.0.0.1`
- **WHEN** `pendingBindHost` becomes `0.0.0.0`
- **THEN** the server SHALL broadcast the updated `reachability` object to that socket
- **AND** a socket connecting afterwards SHALL receive the same value on connect

#### Scenario: Topology detail is not exposed unauthenticated
- **WHEN** the resolved bind host or the unreachable trusted entries are served over HTTP
- **THEN** the endpoint SHALL apply the same network guard as `/api/config`
- **AND** the values SHALL NOT appear in any unguarded response

#### Scenario: Environment-set bind host is honoured over the config default
- **GIVEN** `PI_DASHBOARD_HOST=0.0.0.0` and no `bindHost` set in config.json, which the loader materialises as the `127.0.0.1` default
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the predicate is evaluated on either the client or the server
- **THEN** both `resolvedBindHost` and `pendingBindHost` SHALL be `0.0.0.0`
- **AND** it SHALL report no unreachable entry
- **AND** no advisory SHALL be displayed

#### Scenario: Unsaved draft edit governs the predicate
- **GIVEN** the server resolved its bind host to `127.0.0.1`
- **AND** the user has changed "Who can connect" to `0.0.0.0` in an unsaved draft
- **WHEN** the predicate is evaluated
- **THEN** it SHALL use the draft value and report no unreachable entry

#### Scenario: Unsaved trusted entries are predicate input too
- **GIVEN** the pending effective host is `127.0.0.1`
- **AND** the user has added `192.168.1.0/24` to the draft without saving
- **WHEN** the predicate is evaluated
- **THEN** it SHALL evaluate the **draft** trusted entries, not only the loaded ones
- **AND** report `192.168.1.0/24` as unreachable

### Requirement: Reachability advisory in the Trusted Networks section

When the bind reachability predicate reports at least one unreachable trusted entry, the trusted list in the expanded "On my Wi-Fi" card of Security & access › Remote access (headed "Hosts that skip sign-in" in legacy mode, "Networks that may ask to join" in pair mode) MUST display an advisory stating that the dashboard is not listening on an interface that can serve those entries. The advisory SHALL be advisory only: it SHALL NOT alter request-guard behavior and SHALL NOT allow or deny any request differently.

#### Scenario: Advisory shown for an unreachable trusted network
- **GIVEN** the loaded config has `bindHost` `127.0.0.1` and `auth.bypassHosts` containing `192.168.1.0/24`
- **WHEN** the user opens Security & access › Remote access and expands "On my Wi-Fi"
- **THEN** the On my Wi-Fi trusted list SHALL display the reachability advisory
- **AND** the advisory SHALL name the unreachable entry

#### Scenario: Advisory hidden when every trusted entry is reachable
- **GIVEN** the loaded config has `bindHost` `0.0.0.0` and `auth.bypassHosts` containing `192.168.1.0/24`
- **WHEN** the user opens Security & access › Remote access and expands "On my Wi-Fi"
- **THEN** the reachability advisory SHALL NOT be displayed

#### Scenario: Advisory appears immediately on adding an unreachable entry
- **GIVEN** the loaded config has `bindHost` `127.0.0.1` and no trusted entries
- **WHEN** the user adds `192.168.1.0/24` via the On my Wi-Fi trusted list
- **THEN** the reachability advisory SHALL appear without requiring a Save

#### Scenario: Inline remediation sets bindHost in the draft
- **GIVEN** the reachability advisory is displayed
- **WHEN** the user activates the listen-on-all-interfaces control
- **THEN** the working draft SHALL have `bindHost` set to `0.0.0.0`
- **AND** the advisory SHALL no longer be displayed
- **AND** the Save bar SHALL show its needs-restart state
- **AND** the change SHALL NOT be persisted until Save

#### Scenario: Restart signal persists until the running bind catches up
- **GIVEN** the user saved `bindHost` as `0.0.0.0` and the server has not restarted
- **WHEN** the user opens System › Server
- **THEN** the "Restart server" button (`data-testid="settings-restart-button"`) SHALL carry `data-restart-pending="true"` and render `settings-restart-pending-dot`
- **AND** it SHALL clear once `resolvedBindHost` matches `pendingBindHost`

#### Scenario: Advisory and block-event banner coexist
- **GIVEN** the bind host is `10.0.0.5` and `auth.bypassHosts` contains `192.168.1.0/24`
- **AND** a denial has been recorded for a peer at `10.0.0.9`
- **WHEN** the On my Wi-Fi trusted list renders
- **THEN** both the reachability advisory and the block-event trust banner SHALL be displayed
- **AND** the advisory SHALL be rendered first

#### Scenario: Link remediation navigates to the picker
- **GIVEN** the reachability advisory is displayed
- **WHEN** the user activates the "Who can connect" link
- **THEN** the app SHALL navigate to `/settings/server`
- **AND** unsaved edits on the Remote access page SHALL be preserved

#### Scenario: Advisory states the restart requirement
- **WHEN** the reachability advisory is displayed
- **THEN** it SHALL state that changing "Who can connect" requires a restart

#### Scenario: Guard behavior unchanged
- **GIVEN** the reachability advisory is displayed
- **WHEN** any request reaches the network guard
- **THEN** the guard SHALL allow or deny it exactly as it would with the advisory absent

### Requirement: Headless bind reachability surface

The server MUST surface an unreachable-trusted-network condition without the Settings UI, for operators who configure `config.json`, the `--host` flag, or `PI_DASHBOARD_HOST` and never open the dashboard. On startup, when the bind reachability predicate reports at least one unreachable trusted entry, the server SHALL emit a `console.warn` line prefixed `[bind-reachability]`, matching the existing server convention (`[openspec-poll]`, `[hydration]`, `[worktree-init-trust]`), naming the bind host and the unreachable entries. The bracketed prefix is the stable token a log-scraping test matches on. The guarded config surface SHALL carry an additive, **read-only** field reporting the condition, `resolvedBindHost`, and `pendingBindHost`. The field SHALL be failure-isolated in the manner of the other telemetry reads: a fault computing it SHALL NOT fail the response. It SHALL NOT be added to `/api/health`, which is unguarded.

The field is computed, never persisted. The config write path SHALL strip it before persisting, in the same manner as `resolvedTrustedNetworks`, so a client that echoes a full config object back on write cannot write a derived value into `config.json`.

#### Scenario: Computed field is stripped on write
- **GIVEN** a `PUT` to the config surface whose body echoes the computed reachability field
- **WHEN** the write is persisted
- **THEN** the field SHALL NOT appear in `config.json`

#### Scenario: Startup log line on unreachable trusted network
- **GIVEN** the resolved bind host is `127.0.0.1` and `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the server starts
- **THEN** it SHALL emit one `[bind-reachability]`-prefixed warn line
- **AND** that line SHALL contain `127.0.0.1` and `192.168.1.0/24`

#### Scenario: No log line when every entry is reachable
- **GIVEN** the resolved bind host is `0.0.0.0`
- **WHEN** the server starts with any trusted entries configured
- **THEN** no `[bind-reachability]`-prefixed line SHALL be emitted

#### Scenario: Guarded surface reports the condition
- **GIVEN** the resolved bind host is `127.0.0.1` and `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** `GET /api/config` is served to a permitted caller
- **THEN** the response SHALL include `reachability.resolvedBindHost` `127.0.0.1`, `reachability.pendingBindHost`, and `reachability.unreachable` containing `192.168.1.0/24`

#### Scenario: Reachability absent from the unguarded health endpoint
- **WHEN** `GET /api/health` is served
- **THEN** the response SHALL NOT contain `resolvedBindHost`, `pendingBindHost`, or any trusted-entry value

#### Scenario: Reachability field failure isolation
- **GIVEN** computing the reachability field throws
- **WHEN** the guarded config surface is served
- **THEN** the response SHALL still succeed
- **AND** the remaining fields SHALL be present

#### Scenario: Containerized deployment does not warn
- **GIVEN** `PI_DASHBOARD_HOST` resolves the bind host to `0.0.0.0`, as the shipped compose file defaults it
- **AND** config.json carries no `bindHost` key
- **WHEN** the server starts with trusted entries configured
- **THEN** neither the log line nor a non-empty reported field SHALL be produced
- **AND** no advisory SHALL be displayed in the client, which evaluates the same `pendingBindHost`

### Requirement: Reachability values are published only on the guarded config response

The server SHALL publish a top-level `reachability` object `{ resolvedBindHost, pendingBindHost, unreachable[] }` on `GET /api/config` (guarded by `networkGuard`) and SHALL NOT publish it on an unguarded endpoint such as `/api/health`. When `pendingBindHost` changes while the server runs, the server SHALL broadcast the updated object to every connected browser socket and replay it to sockets that connect later.

#### Scenario: Health carries no reachability
- **WHEN** an unauthenticated peer requests `/api/health`
- **THEN** the body SHALL NOT contain `reachability`, `resolvedBindHost` or `pendingBindHost`

### Requirement: Resolved and pending bind hosts

`resolvedBindHost` SHALL be the host the running listener bound, captured at boot and frozen. `pendingBindHost` SHALL be the host the server would bind if restarted now: the `--host` → `PI_DASHBOARD_HOST` → `config.bindHost` → default chain re-evaluated against current config. A bind host set by flag or environment yields the same value for both, so it never warns and never shows a pending restart.

#### Scenario: Flag-set bind shows no pending restart
- **GIVEN** the server was started with `--host 0.0.0.0` and config.json sets `bindHost` to `127.0.0.1`
- **WHEN** the user opens System › Server
- **THEN** the "Restart server" button SHALL NOT carry `data-restart-pending="true"`

### Requirement: Pending restart shows on the Server Restart control

Whenever `pendingBindHost` differs from `resolvedBindHost`, the System › Server "Restart server" control SHALL indicate a pending restart (`data-restart-pending="true"` and `settings-restart-pending-dot`), and a save that changes `bindHost` SHALL put the Save bar into its needs-restart state, whether or not the advisory is shown. The overlay header SHALL carry no Restart button; it SHALL show the Dashboard restart pill ("Dashboard restart needed" · "Restart now", see settings-panel) while `pendingBindHost` differs from `resolvedBindHost`, as one of the existing restart signals. The advisory says the setup cannot work; the Restart control says a change is not live yet.

#### Scenario: Overlay header shows no restart signal
- **GIVEN** `pendingBindHost` equals `resolvedBindHost` and no other existing restart signal is set
- **WHEN** Settings is open on any page
- **THEN** the overlay header SHALL show no restart signal: no Restart button, no pending-restart dot and no pill
- **AND** once `pendingBindHost` differs from `resolvedBindHost`, the header SHALL show only the "Dashboard restart needed" pill (`data-testid="settings-restart-pill"`) with "Restart now", still with no Restart button and no pending-restart dot

### Requirement: Advisory offers remediation and keeps the restart notice

The advisory SHALL offer a control that sets `bindHost` to `0.0.0.0` in the working draft and a link to the System › Server "Who can connect" choice, and SHALL state that the change takes effect only after a restart. Once remediation is applied but the running bind has not caught up, the On my Wi-Fi trusted list SHALL still state that a restart is required; that notice SHALL NOT disappear with the advisory.

#### Scenario: Restart notice outlives the advisory
- **GIVEN** the advisory was shown and the user saved `bindHost` as `0.0.0.0` without restarting
- **WHEN** the On my Wi-Fi trusted list renders
- **THEN** the advisory SHALL be gone and the list SHALL still state that a restart is required

### Requirement: Advisory and block-event banner are independent

The advisory and the block-event trust banner MAY be displayed at the same time and SHALL NOT suppress one another, because a bind that fails one trusted entry can still record denials from another range. When both are present the advisory SHALL be rendered first.

#### Scenario: Banner alone without an unreachable entry
- **GIVEN** every trusted entry is reachable and a denial was recorded for a peer
- **WHEN** the On my Wi-Fi trusted list renders
- **THEN** the block-event trust banner SHALL be displayed without the advisory
