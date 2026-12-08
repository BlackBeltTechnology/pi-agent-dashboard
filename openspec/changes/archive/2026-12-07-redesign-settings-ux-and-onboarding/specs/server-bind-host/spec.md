## MODIFIED Requirements

### Requirement: Effective bind host is the predicate's input

The bind host the predicate evaluates MUST be the host the server actually resolved: `--host`, else `PI_DASHBOARD_HOST`, else `config.bindHost`, else the default. `config.bindHost` alone is NOT a valid input. The predicate's input SHALL be the unsaved System › Server "Who can connect" draft when one exists, else `pendingBindHost`. The server SHALL evaluate its own startup log and reported field against `pendingBindHost` by the same rule.

#### Scenario: Saved but unrestarted does not re-show the advisory
- **GIVEN** `resolvedBindHost` is `127.0.0.1`
- **AND** config.json now sets `bindHost` to `0.0.0.0` with no overriding flag or environment variable, so `pendingBindHost` is `0.0.0.0`
- **AND** `auth.bypassHosts` contains `192.168.1.0/24`
- **WHEN** the Devices › Advanced trusted list renders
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

When the bind reachability predicate reports at least one unreachable trusted entry, the trusted list under Security & access › Devices › Advanced (headed "Hosts that skip sign-in" in legacy mode, "Networks that may ask to join" in pair mode) MUST display an advisory stating that the dashboard is not listening on an interface that can serve those entries. The advisory SHALL be advisory only: it SHALL NOT alter request-guard behavior and SHALL NOT allow or deny any request differently.

#### Scenario: Advisory shown for an unreachable trusted network
- **GIVEN** the loaded config has `bindHost` `127.0.0.1` and `auth.bypassHosts` containing `192.168.1.0/24`
- **WHEN** the user opens Security & access › Devices
- **THEN** the Devices › Advanced trusted list SHALL display the reachability advisory
- **AND** the advisory SHALL name the unreachable entry

#### Scenario: Advisory hidden when every trusted entry is reachable
- **GIVEN** the loaded config has `bindHost` `0.0.0.0` and `auth.bypassHosts` containing `192.168.1.0/24`
- **WHEN** the user opens Security & access › Devices
- **THEN** the reachability advisory SHALL NOT be displayed

#### Scenario: Advisory appears immediately on adding an unreachable entry
- **GIVEN** the loaded config has `bindHost` `127.0.0.1` and no trusted entries
- **WHEN** the user adds `192.168.1.0/24` via the Devices › Advanced trusted list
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
- **WHEN** the Devices › Advanced trusted list renders
- **THEN** both the reachability advisory and the block-event trust banner SHALL be displayed
- **AND** the advisory SHALL be rendered first

#### Scenario: Link remediation navigates to the picker
- **GIVEN** the reachability advisory is displayed
- **WHEN** the user activates the "Who can connect" link
- **THEN** the app SHALL navigate to `/settings/server`
- **AND** unsaved edits on the Devices page SHALL be preserved

#### Scenario: Advisory states the restart requirement
- **WHEN** the reachability advisory is displayed
- **THEN** it SHALL state that changing "Who can connect" requires a restart

#### Scenario: Guard behavior unchanged
- **GIVEN** the reachability advisory is displayed
- **WHEN** any request reaches the network guard
- **THEN** the guard SHALL allow or deny it exactly as it would with the advisory absent

## ADDED Requirements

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

Whenever `pendingBindHost` differs from `resolvedBindHost`, the System › Server "Restart server" control SHALL indicate a pending restart (`data-restart-pending="true"` and `settings-restart-pending-dot`), and a save that changes `bindHost` SHALL put the Save bar into its needs-restart state, whether or not the advisory is shown. The overlay header SHALL carry no restart signal. The advisory says the setup cannot work; the Restart control says a change is not live yet.

#### Scenario: Overlay header shows no restart signal
- **GIVEN** `pendingBindHost` differs from `resolvedBindHost`
- **WHEN** Settings is open on any page
- **THEN** the overlay header SHALL render no Restart button and no pending-restart dot

### Requirement: Advisory offers remediation and keeps the restart notice

The advisory SHALL offer a control that sets `bindHost` to `0.0.0.0` in the working draft and a link to the System › Server "Who can connect" choice, and SHALL state that the change takes effect only after a restart. Once remediation is applied but the running bind has not caught up, the Devices › Advanced trusted list SHALL still state that a restart is required; that notice SHALL NOT disappear with the advisory.

#### Scenario: Restart notice outlives the advisory
- **GIVEN** the advisory was shown and the user saved `bindHost` as `0.0.0.0` without restarting
- **WHEN** the Devices › Advanced trusted list renders
- **THEN** the advisory SHALL be gone and the list SHALL still state that a restart is required

### Requirement: Advisory and block-event banner are independent

The advisory and the block-event trust banner MAY be displayed at the same time and SHALL NOT suppress one another, because a bind that fails one trusted entry can still record denials from another range. When both are present the advisory SHALL be rendered first.

#### Scenario: Banner alone without an unreachable entry
- **GIVEN** every trusted entry is reachable and a denial was recorded for a peer
- **WHEN** the Devices › Advanced trusted list renders
- **THEN** the block-event trust banner SHALL be displayed without the advisory
