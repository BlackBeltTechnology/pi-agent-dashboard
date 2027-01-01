# obs-studio-panel Specification

## Purpose
A dashboard surface to see and drive provisioned OBS instances remotely, through the authenticated dashboard, without exposing obs-websocket or its password to the browser.

## Requirements

### Requirement: Panel and entry point
The plugin SHALL provide a global panel at `/obs/` rendered in the dashboard content area and as a standalone app, and a settings section showing each OBS service's state, authentication state, OBS version, exposure warning and recovery suspension with a link to the panel. All user-visible strings SHALL be localized in the dashboard's supported catalogs. The panel SHALL let the user pick an OBS instance, list and switch scenes, toggle the virtual camera and recording, and view a preview of the program scene.

#### Scenario: Open from settings
- **WHEN** the user opens the OBS settings section and selects "Open OBS panel"
- **THEN** the panel opens at `/obs/` beside the sidebar

#### Scenario: No OBS provisioned
- **WHEN** no OBS service is defined
- **THEN** the panel and settings section show how to provision OBS and no control is offered

### Requirement: Fixed relay operations, no raw passthrough
The plugin server SHALL expose only fixed operations: list instances, status, live status, program-scene screenshot, scene switch, virtual camera toggle and record toggle. It SHALL NOT accept an arbitrary obs-websocket request type from the browser. The service path parameter SHALL be accepted only for an id recorded as a provisioned OBS instance that still has a service definition, request bodies SHALL be schema-validated, and every route SHALL be rate-limited.

#### Scenario: Unknown service id
- **WHEN** a request targets a service id that is not a provisioned OBS instance, including another service with a websocket endpoint
- **THEN** the route returns 404 and no connection is attempted

#### Scenario: Rate limit
- **WHEN** a client, including a loopback client, exceeds a route's request limit
- **THEN** the route returns 429 and nothing is sent to OBS

#### Scenario: Not exposed as MCP tools
- **WHEN** the dashboard's MCP tool manifest is generated
- **THEN** no OBS panel route appears as a tool, including the live status route

#### Scenario: Invalid body
- **WHEN** a scene-switch request omits the scene name
- **THEN** the route returns 400 and nothing is sent to OBS

### Requirement: Authority and secret isolation
Instance listing and status SHALL require the observe tier. The screenshot (which can show the desktop or webcam) and every mutating operation SHALL require the operate tier through the central route-tier table AND operate authority as decided by the plugin identity seam, the same rule as managed-service mutations; when the seam is unavailable they SHALL be refused. A request that is not operate-authorized SHALL NOT start OBS, open a connection to it, or cause its password to be resolved. No route response, server log or browser state SHALL contain the obs-websocket password, and the dashboard server process SHALL NOT hold it; only the `service exec` child connected to OBS does.

#### Scenario: Observe-tier caller cannot switch scenes
- **WHEN** an observe-tier bearer posts a scene switch
- **THEN** the request is refused with the tier gate's insufficient-scope response and the scene does not change

#### Scenario: Trusted-network caller without credentials cannot drive OBS
- **WHEN** a caller on a trusted network with no credential posts a record toggle or requests the screenshot
- **THEN** the request is refused with the host's operate-required response and OBS is not contacted

#### Scenario: Status poll never starts OBS
- **WHEN** an observe-tier caller polls status while the OBS service is `stopped`
- **THEN** the response reports `stopped`, no OBS process is started and no password is resolved

#### Scenario: Observe-only viewer sees service state
- **WHEN** an observe-tier caller polls status for a healthy OBS while no bridge is open
- **THEN** the response carries the managed-service state and no live OBS data, and no bridge is opened

#### Scenario: Strict local proof
- **WHEN** strict local proof is enabled and an operator requests the screenshot
- **THEN** the plugin still determines the service state and returns the preview

#### Scenario: Observe-tier caller cannot see the preview
- **WHEN** an observe-tier bearer requests the screenshot
- **THEN** the request is refused with the tier gate's insufficient-scope response

#### Scenario: No secret in responses
- **WHEN** every panel route is called against a provisioned service
- **THEN** no response body or server log line contains the password

### Requirement: Preview cost bound
The preview SHALL poll the program-scene screenshot at no more than one frame per second, only while the panel is visible, and SHALL back off after consecutive errors. After the first successful response following a backoff, polling SHALL return to the normal rate. The bridge connection to an OBS instance SHALL close after 60 seconds without panel or live-status requests and SHALL close when the dashboard side of its channel goes away, releasing its service lease in both cases. While an operator's visible dashboard polls live status, the bridge MAY stay open indefinitely. Concurrent panel requests SHALL each receive their own response. A panel request that OBS does not answer within 5 seconds SHALL return 504 with `obs-timeout`, and the bridge SHALL then be restarted on the next request.

#### Scenario: Hidden tab stops polling
- **WHEN** the panel's tab becomes hidden
- **THEN** no further screenshot requests are made until it is visible again

#### Scenario: Dashboard side disappears
- **WHEN** the plugin server process dies while a bridge is open
- **THEN** the bridge exits and its service lease is released

#### Scenario: Concurrent requests
- **WHEN** a screenshot and a scene switch are in flight on the same bridge
- **THEN** each caller receives the response to its own request

#### Scenario: OBS hangs on a panel request
- **WHEN** OBS does not answer a scene switch within 5 seconds
- **THEN** the route returns 504 `obs-timeout`, the bridge exits and releases its lease, and the next request starts a new bridge

#### Scenario: Idle bridge closed
- **WHEN** no panel or live-status request arrives for 60 seconds
- **THEN** the bridge child exits and its service lease is released

#### Scenario: Operator tab hidden
- **WHEN** the only operator tab polling live status becomes hidden and no other request arrives for 60 seconds
- **THEN** the bridge child exits and its service lease is released

### Requirement: Lifecycle actions delegate to managed services
When an OBS service is not healthy and not `blocked`, the panel SHALL show its state and reason and offer Start or Retry through the existing managed-services routes. When the service is `blocked`, the panel SHALL explain that OBS is waiting for input on the host and offer no actions. When authentication fails, the panel SHALL show a re-provisioning hint. The panel SHALL NOT offer Stop.

#### Scenario: Blocked on safe-mode prompt
- **WHEN** the service is `blocked`
- **THEN** the panel shows that OBS is waiting for input on the host and offers no actions, including Start and Retry

#### Scenario: Stopped service
- **WHEN** the service is `stopped`
- **THEN** the panel offers Start, which calls the managed-services start route

### Requirement: Operate-only live status route

The plugin SHALL expose `GET /api/plugins/obs-studio/:service/live` at the operate tier, declared in the plugin manifest's route tiers, guarded by operate authority before any membership or state read. It SHALL attach to a running OBS in no-start mode, whatever state is stored for the service, and return the status body plus live data. When OBS is not running it SHALL return the status body alone, leaving no bridge open.

#### Scenario: Operator gets live data with no prior connection
- **GIVEN** an operate-authorized caller and a `healthy` OBS service with no open bridge
- **WHEN** the caller requests `live`
- **THEN** a bridge SHALL open and the response SHALL carry the current scene, recording state and virtual-camera state

#### Scenario: Open bridge needs no state read
- **GIVEN** an operator and an open bridge to a `healthy` OBS
- **WHEN** the caller requests `live` 10 times
- **THEN** every response SHALL carry live data and no service-state process SHALL be spawned for those requests

#### Scenario: Observe-tier caller is refused
- **WHEN** an observe-tier bearer requests `live`
- **THEN** the request SHALL be refused with the tier gate's insufficient-scope response, and no bridge SHALL open

#### Scenario: Trusted-network caller without credentials is refused
- **WHEN** a caller on a trusted network with no credential requests `live`
- **THEN** the request SHALL be refused with the host's operate-required response, and OBS SHALL NOT be contacted

#### Scenario: Stopped service is not started
- **WHEN** an operator requests `live` while the service is `stopped`
- **THEN** the response SHALL report `stopped`, no OBS process SHALL start, no bridge SHALL stay open and the reported bridge restart count SHALL NOT change

#### Scenario: No secret in the response
- **WHEN** `live` is called against a provisioned service
- **THEN** no response body or server log line SHALL contain the password

#### Scenario: OBS found after a dashboard restart
- **GIVEN** OBS is recording and was started before the dashboard server restarted, so its stored state is `stopped`
- **WHEN** an operator requests `live`
- **THEN** the response SHALL report `healthy` with the recording state, and no OBS process SHALL start

#### Scenario: Idle service is attached
- **GIVEN** OBS runs and its stored state is `idle` because no lease was live
- **WHEN** an operator requests `live`
- **THEN** the response SHALL carry live data

### Requirement: Failed live requests re-read the service state

When a live request fails, the route SHALL read the service state again before answering, and SHALL close the bridge if the service is neither `healthy` nor `idle`. A bridge or OBS failure while the service is `healthy` or `idle` SHALL be reported as `liveError` in a 200 status body.

#### Scenario: Auth failure is a body field
- **GIVEN** an operator and a `healthy` OBS whose websocket password is wrong
- **WHEN** the caller requests `live`
- **THEN** the route SHALL return 200 with the service state and `liveError: "auth-failed"`

#### Scenario: OBS quits while the bridge is open
- **GIVEN** an operator polling `live` over an open bridge
- **WHEN** OBS exits and the service becomes `stopped`
- **THEN** the next `live` response SHALL report `stopped` with no live data, and the bridge SHALL be closed

### Requirement: Watching OBS never starts it

Every bridge to an OBS instance SHALL attach in the managed-services no-start mode. No status, live, screenshot, scene, record or virtual-camera request SHALL start OBS, and an open bridge SHALL NOT cause OBS to start again after it quit. The panel's Start and Retry actions are unchanged.

#### Scenario: Quit while an operator watches
- **GIVEN** a visible operator dashboard polling `live` with an open bridge
- **WHEN** the user quits OBS
- **THEN** OBS SHALL stay closed for at least 90 seconds with the dashboard still visible, and the chip SHALL show the off tone

#### Scenario: Quit just before a request
- **GIVEN** the cached service state still says `healthy` and no bridge is open
- **WHEN** OBS has quit and an operator requests `live`
- **THEN** no OBS process SHALL start and the response SHALL carry no live data

### Requirement: Bridge reconnects after a dropped connection

When OBS closes the obs-websocket connection of an open bridge, requests in flight SHALL fail at once and the next request SHALL open a new connection. A request that OBS rejects SHALL NOT drop the connection.

#### Scenario: OBS restarted under an open bridge
- **GIVEN** an open bridge that has answered a request
- **WHEN** OBS restarts and becomes `healthy` again while requests keep arriving every 5 seconds
- **THEN** live data SHALL be returned again without the bridge first idling out

### Requirement: OBS app-bar chip

The plugin SHALL contribute one chip to the `app-bar-status` slot while at least one OBS instance is provisioned. With none provisioned it SHALL render nothing. The chip's tone and accessible name SHALL state one of: recording, virtual camera on, connected, not running, waiting on host (`blocked`), or needs attention (any other state, or a live error). The chip SHALL show no preview image.

#### Scenario: No OBS provisioned
- **WHEN** no OBS instance is provisioned
- **THEN** the app bar SHALL contain no OBS element, and the only OBS request SHALL be the instance list, at most once per 60 seconds while the tab is visible

#### Scenario: Observer sees an idle OBS as running
- **GIVEN** a caller without operate authority and an OBS whose service state is `idle`
- **WHEN** the app bar renders
- **THEN** the chip SHALL show OBS as running, not as "not running"

#### Scenario: Newly provisioned OBS appears without a reload
- **WHEN** an OBS instance is provisioned while the dashboard is open and visible
- **THEN** the chip SHALL appear within 60 seconds

#### Scenario: Recording is visible at a glance
- **GIVEN** an operator and a `healthy` OBS that is recording
- **WHEN** the app bar renders
- **THEN** the OBS chip SHALL show the active tone and its accessible name SHALL contain "recording"

#### Scenario: Not running
- **WHEN** the only OBS service is `stopped`
- **THEN** the chip SHALL show the off tone, its popover SHALL say OBS is not running and SHALL offer "Open OBS panel", and no scene, record or virtual-camera control SHALL be enabled

#### Scenario: Observe-tier viewer
- **WHEN** a caller without operate authority views the dashboard with a `healthy` OBS, while an operator elsewhere keeps the bridge open
- **THEN** the chip SHALL show the managed service state only (no recording or scene), its controls SHALL be disabled with a reason, and after the first refusal only the instance list SHALL be requested

### Requirement: One chip summarises several OBS instances

With several instances the chip SHALL show the first of these that applies to any instance: recording, virtual camera on, needs attention, waiting on host, connected, not running. Its accessible name SHALL then name that instance.

#### Scenario: Two instances, one recording
- **GIVEN** an operator, instance `studio` that is `stopped` and instance `desk` that is recording
- **WHEN** the app bar renders
- **THEN** one OBS chip SHALL render with the active tone, and its accessible name SHALL contain "recording" and `desk`

### Requirement: OBS app-bar chip popover

Activating the OBS app-bar chip SHALL open a keyboard-operable popover with an instance picker (only when several instances exist), the current scene with a scene switch, record and virtual-camera toggles, and "Open OBS panel" (`/obs/`). The picker SHALL select the instance the controls act on; the first listed instance SHALL be the default. Controls SHALL be enabled only for an operate-authorized caller and an instance with live data; otherwise they SHALL be disabled with the reason shown.

#### Scenario: Popover from the keyboard
- **WHEN** the OBS chip has focus and the user presses Enter
- **THEN** the popover SHALL open with focus on its first control, and Escape SHALL close it and return focus to the chip

#### Scenario: Switch scene from the popover
- **GIVEN** an operator and a `healthy` OBS with scenes `Webcam` and `Desktop`, current `Webcam`
- **WHEN** the user opens the chip popover and chooses `Desktop`
- **THEN** the scene switch route SHALL be called with `Desktop` and the popover SHALL show `Desktop` as current after the next status read

#### Scenario: Open the panel
- **WHEN** the user chooses "Open OBS panel"
- **THEN** the dashboard SHALL navigate to `/obs/`

### Requirement: OBS context group in the chat view

The plugin SHALL contribute an `OBS` group to `composer-context-group`. It SHALL render only while live data of at least one OBS instance is available to this caller, and SHALL render nothing otherwise. It SHALL show the same state cue as the app-bar chip, the current scene, and record and virtual-camera toggles. It SHALL NOT be disabled while the session is streaming.

#### Scenario: Group beside Flows and Quota
- **GIVEN** an operator and a `healthy` OBS with live data
- **WHEN** the chat view is open for any session
- **THEN** the composer dock's Context lane SHALL contain a group with accessible name `OBS` showing the current scene

#### Scenario: Hidden when OBS is not healthy
- **WHEN** no OBS instance is `healthy`
- **THEN** the Context lane SHALL contain no `OBS` group or label

#### Scenario: Hidden for observers
- **WHEN** a caller without operate authority opens the chat view while OBS is `healthy`
- **THEN** the Context lane SHALL contain no `OBS` group

#### Scenario: Toggle recording from the chat view
- **GIVEN** an operator, a `healthy` OBS that is not recording, and a streaming session
- **WHEN** the user activates the record toggle in the `OBS` group
- **THEN** the record route SHALL be called with `{ on: true }`

### Requirement: Chat group follows the selected instance

The `OBS` context group SHALL act on the instance selected in the chip popover when that instance has live data, otherwise on the first instance that has. It SHALL name the instance when several exist.

#### Scenario: Selected instance has live data
- **GIVEN** an operator and two `healthy` instances `studio` and `desk`, with `desk` selected in the popover
- **WHEN** the user activates the record toggle in the `OBS` group
- **THEN** the group SHALL name `desk` and the record route SHALL be called for `desk`

#### Scenario: Selected instance stops
- **WHEN** the selected instance `desk` stops while `studio` still has live data
- **THEN** the group SHALL name `studio` and act on it

### Requirement: Shared, bounded polling for the chips

The app-bar chip and the chat-view group SHALL share one client poller. It SHALL poll only while the document is visible: the instance list at most once per 60 s, and for operators `live` at most once per 5 s per running instance and once per 15 s per instance that is not running, with one request in flight per instance. A mutation SHALL trigger one immediate re-read.

#### Scenario: Both surfaces mounted, one request stream
- **WHEN** the app-bar chip and the chat-view group are both mounted for 30 seconds with one `healthy` instance and an operator
- **THEN** at most 7 `live` requests SHALL be made for that instance

#### Scenario: Hidden tab stops polling
- **WHEN** the dashboard tab becomes hidden
- **THEN** no further OBS requests SHALL be made until it is visible again

#### Scenario: Remount does not re-read the list
- **WHEN** the last chip surface unmounts and one mounts again 10 seconds later
- **THEN** no new instance-list request SHALL be made for that mount

### Requirement: Polling backs off on errors and stops for observers

A 403 that reports missing operate authority (`insufficient_scope` or `operate_required`) SHALL stop `live` polling until the shell reconnects or the page reloads. Any other refusal, including a 401, and any `liveError` body SHALL count as an error. Errors SHALL back off per instance and recover on success.

#### Scenario: Errors back off
- **WHEN** three consecutive `live` requests fail
- **THEN** the next request SHALL wait longer than the normal 5-second interval, and the first success SHALL restore the 5-second interval

#### Scenario: Wrong password backs off
- **WHEN** three consecutive `live` responses carry `liveError: "auth-failed"`
- **THEN** the next request SHALL wait longer than the normal 5-second interval

#### Scenario: Authority gained without a reload
- **GIVEN** `live` was refused with `operate_required`
- **WHEN** the user signs in with operate authority and the shell connection reconnects
- **THEN** `live` polling SHALL resume and the controls SHALL become enabled

#### Scenario: Expired login is retried
- **WHEN** `live` returns 401 and the user then signs in again without reloading
- **THEN** `live` polling SHALL resume after the backoff and the chip SHALL show live state again
