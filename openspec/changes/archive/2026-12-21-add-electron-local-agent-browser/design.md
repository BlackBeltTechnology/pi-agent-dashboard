## Context

Spike results are in `proposal.md`. Existing pieces reused: operator host registration (Ed25519, TOFU) and link stream (`browser-operator-host`), local frame tee (`electron-browser-host`), relay instance/manager and deny-list, screencast viewer pane, `browser_connect` policy.

## Decisions

### D1 In-process `webContents.debugger`, not a second Electron process
Single owner in main; avoids remote-debugging port exposure of dashboard windows and the `Target.*` gaps of a standalone Electron. Cost: main must emulate target/context commands.

### D2 Impersonate the Playwright extension (revised after implementation spike)
The server relay (`BrowserModel`, vendored) already emulates all `Target.*` for an extension speaking protocol v2, which is only 5 commands + 5 events (`chrome.debugger.attach|detach|sendCommand`, `chrome.tabs.create|remove`; `onEvent|onDetach`, `tabs.onCreated|onRemoved`, `extension.initialized`). Electron main therefore implements `EmbeddedExtensionHost`: a fake extension over `WebContentsView`s. No CDP target emulation in Electron, near-zero server change (the host connects like the extension, via the operator link / loopback shim).
```mermaid
flowchart LR
  A[agent-browser] --> S[server RelayInstance + BrowserModel]
  S -- extension wire v2 --> H[EmbeddedExtensionHost in Electron main]
  H -- webContents.debugger --> V1[WebContentsView tab 1]
  H --> V2[WebContentsView tab 2]
  V1 -. screencast .-> H
  H -- local tee --> P[pane renderer]
```
- `window.open` -> `setWindowOpenHandler` deny + `tabs.onCreated` with `openerTabId`.
- Host refuses non-http(s)/about URLs in `tabs.create` and `Page.navigate` (CDP bypasses `will-navigate`).

### D3 Selectable target, no implicit rule (decided by user 2026-12-14)
`@electron` is one more explicit browser, same level as `@dedicated`, a real profile and `@headless`: selectable in the Default browser setting, as `browser_connect` target, in `ask` options and in the `next` chain. The server never picks it from locality. Replaces the earlier "local server -> embedded by default" rule; the remote-default open question is closed (default stays whatever the user configured).
Pane rendering is separate: native over the pane in the hosting Electron window, screencast viewer everywhere else.

### D3a Pane gating via environment detection
The pane shows the native view and the Pop out / Dock buttons only when `useClientEnvironment()` reports `shell === "electron"` and the instance is on that window's registered host (the host-identity check is what proves "this document is the hosting window"; the shipped `ClientEnvironment` has no `electronOriginLocal` field). Plugins read the hook through the plugin host API (`useClientEnvironment`, host API 3.3.0; the shell wires its hook into `PluginContextProvider`). Every other client (browser, PWA, remote-origin Electron document) uses the screencast viewer. This replaces the ad-hoc `getBrowserHost()` + `instance.host === registeredHostId` test in `BrowserPaneTab`, which stays only as the host-identity check. Depends on `add-client-environment-detection`.

### D4 Frames
Visible docked view: no screencast needed for the user (native render); the server relay still needs frames only when remote viewers exist (existing viewer counting). Hidden/background: `Emulation.setFocusEmulationEnabled` + off-screen bounds; fallback `offscreen`. Ack frames promptly (`screencastFrameAck`).

### D5 Pop-out / dock
`contentView.removeChildView` / `addChildView` between windows; debugger stays attached. Pane shows placeholder. Closing the popped window docks back (never destroys the view). Window bounds persisted via existing window-state module.

### D6 System browser button
`shell.openExternal(url)` after `new URL()` parse and `http:`/`https:` allowlist (reuse `url-policy`). Honest label; no cookie transfer.

### D7 Profiles
No reuse of Chrome profile dirs. Own `persist:` partition + `browser_await_human` for logins. Phase 2: audited per-site cookie import from the real-Chrome relay.

### D8 Risks
- One debugger per `webContents`: DevTools coexistence verified; a second CDP client is refused by design.
- Electron UA / fingerprint; stripped token only, no stealth claims.
- Platform differences (Windows/Linux window re-parenting, offscreen) unverified.
- Electron major bumps may change `debugger`/`WebContentsView` behaviour -> contract test in CI.

## Migration / Rollback
Additive; feature-flag `browser.electronHost.enabled` (default on for local server). Rollback = flag off; delete partition dir.
