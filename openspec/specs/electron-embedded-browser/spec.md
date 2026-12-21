# electron-embedded-browser Specification

## Purpose
Embedded agent browser hosted by the Electron app: `WebContentsView`s in a dedicated `persist:` partition, driven by Electron main as the single debugger owner and offered to agents as the explicitly selectable `@electron` target, with native pane rendering, pop-out / dock, open-in-system-browser and an audit trail. Created by change add-electron-local-agent-browser.

## Requirements

### Requirement: Embedded browser target
Electron main SHALL host an agent browser as `WebContentsView`s in a dedicated `persist:` partition and SHALL register it with the server as an operator host advertising kind `embedded`. `browser_connect {target:"@electron"}` SHALL connect to it.

#### Scenario: Connect to embedded browser
- **WHEN** the agent calls `browser_connect {target:"@electron"}` and an embedded host is registered
- **THEN** a relay instance SHALL be returned whose CDP is served by the host and `agent-browser` snapshot/click/screenshot SHALL work

#### Scenario: No embedded host
- **WHEN** no embedded host is registered
- **THEN** the connect SHALL fail with reason `no-electron-host` and the existing `onUnavailable` policy SHALL apply

### Requirement: Single debugger owner and target emulation
Main SHALL be the only `webContents.debugger` client of each view. It SHALL emulate `Target.getTargets`, `Target.createTarget`, `Target.attachToTarget`, `Target.closeTarget`, `Target.createBrowserContext` and `Target.disposeBrowserContext` over views and partitions, forward all other allowed commands to the owning view, and answer unsupported commands with a CDP error `-32000 "Not supported"`.

#### Scenario: New tab
- **WHEN** the agent calls `Target.createTarget {url}` or a page calls `window.open`
- **THEN** a new view SHALL be created in the same partition, reported as a `page` target, and `window.open` SHALL not create a native window

#### Scenario: Internal targets hidden
- **WHEN** DevTools is open on a view
- **THEN** `Target.getTargets` SHALL NOT list the `devtools://` target or any dashboard window

#### Scenario: Second client
- **WHEN** another component attempts to attach to a view's debugger
- **THEN** it SHALL be refused; fan-out SHALL happen only through the bridge

### Requirement: Selectable browser target
The embedded browser SHALL be an explicitly selectable browser, on a par with the dedicated browser, a real Chrome profile and the headless browser, offered as `@electron`. The server SHALL NOT select it implicitly from where the Electron window runs; without an explicit choice the configured default applies unchanged.

#### Scenario: Offered everywhere a browser is chosen
- **WHEN** the user opens the Default browser setting, or the agent calls `browser_connect`
- **THEN** `@electron` SHALL be accepted as `target` and `defaultBrowser`, listed in `ask` options, and walked in the `onUnavailable: next` chain

#### Scenario: Chosen as default
- **WHEN** the user selects "Electron embedded browser" as the Default browser and the agent calls `browser_connect` without a target
- **THEN** the embedded browser SHALL be connected

#### Scenario: Not chosen implicitly
- **WHEN** an Electron window is connected to a loopback server and `defaultBrowser` is `@dedicated`
- **THEN** `browser_connect` without a target SHALL use the dedicated browser

#### Scenario: Unavailable
- **WHEN** `@electron` is selected but no Electron host offering it is online
- **THEN** it SHALL be listed as unavailable with reason `no-electron-host` and the `onUnavailable` policy SHALL apply

#### Scenario: Remote Electron
- **WHEN** the Electron app runs on another machine than the server and registered as an operator host
- **THEN** `@electron` SHALL connect that machine's embedded browser after the operator's consent

#### Scenario: Native in the pane
- **WHEN** the embedded browser's tab is open in a pane, `useClientEnvironment()` reports `shell: "electron"`, and the instance runs on the operator host registered by this window
- **THEN** the view SHALL render natively over the pane and Pop out / Dock SHALL be offered

#### Scenario: Any other client
- **WHEN** the client is a browser tab, an installed PWA, a preload-less Electron document, or an Electron window whose registered host is not the instance's host
- **THEN** the pane SHALL use the screencast viewer and SHALL NOT offer Pop out / Dock

### Requirement: Pop-out and dock
The pane toolbar SHALL offer Pop out, which moves the view into its own `BrowserWindow` without reload, and Dock, which moves it back. The page state, the debugger attach and any screencast SHALL continue across moves. Closing the popped window SHALL dock the view back.

#### Scenario: Pop out preserves state
- **WHEN** the user pops out a loaded view
- **THEN** no navigation SHALL occur, page JS state SHALL be unchanged and agent CDP commands SHALL keep working

### Requirement: Open in system browser
The pane toolbar SHALL offer Open in system browser, which opens the view's current URL via `shell.openExternal` only when its scheme is `http:` or `https:`. It SHALL NOT transfer cookies or session state.

#### Scenario: Non-http URL
- **WHEN** the current URL is `file:` or `javascript:`
- **THEN** the button SHALL be disabled and no external open SHALL occur

### Requirement: Isolation and hardening
Views SHALL use `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`, no `<webview>`, no preload exposing dashboard IPC, a partition separate from the default session, and a user agent without the `Electron/` token. Navigation SHALL be limited to http, https and about.

#### Scenario: Dashboard IPC unreachable
- **WHEN** a page in the embedded view inspects `window`
- **THEN** `window.piDashboard` SHALL be undefined

### Requirement: Audit
The bridge SHALL record attach, create-target, navigate, pop-out, dock and open-external events in the browser audit trail with host id and view id.

#### Scenario: Audit entry
- **WHEN** the agent navigates the embedded browser
- **THEN** an audit entry of kind `navigate` with the host id SHALL exist
