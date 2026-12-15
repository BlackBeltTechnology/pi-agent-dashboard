## Why

The agent browser today is Chrome-shaped: a dashboard-owned Chrome (`@dedicated`, `DedicatedChrome`, pipe CDP), the user's real Chrome through the Playwright extension relay, or `@headless`. The Electron app already carries a Chromium and is the one place where the user has a native window system, yet it only *hosts* Chrome launches (`electron-browser-host`) and tees frames. It cannot *be* the browser.

A live spike on 2026-10-22 (Electron 44.9.0 / Chrome 152, macOS, scratch app in `/tmp/espike`) established:

- `WebContentsView` + `webContents.debugger` gives full CDP with no extension and no extra process: `Runtime.evaluate`, `Input.dispatch*`, `Page.startScreencast`, `Target.getTargets`.
- A hidden `BrowserWindow` produces **0 screencast frames**; `Emulation.setFocusEmulationEnabled` (55 frames/3 s) or an `offscreen:true` window (59 frames/3 s) fixes it.
- Only one debugger client per `webContents` (`Debugger is already attached`); DevTools coexists.
- A `WebContentsView` re-parents between `BrowserWindow`s with **0 reloads**, page JS state, debugger attach and screencast intact (pop-out / dock-back).
- `window.open` / `target=_blank` are interceptable via `setWindowOpenHandler`; the `Electron/x` UA token can be stripped; a `persist:` partition is isolated from the default session.
- Electron as a standalone `--remote-debugging-pipe` process answers `Browser.getVersion` / `Target.getTargets` but returns `Not supported` for `Target.createTarget` and fails `Target.createBrowserContext`, so it is **not** a drop-in for `DedicatedChrome` / `DedicatedInstance`.
- `chrome-headless-shell` 159 works over plain CDP (70 frames/3 s, `agent-browser` OK) but is 206 MB.
- A Chrome profile directory cannot be reused by Electron (profile lock, Chromium version skew, per-browser cookie/password encryption keys: macOS "Chrome Safe Storage" vs the app's own key, Windows app-bound encryption).

## What Changes

- **Embedded browser host (Electron main).** A new `@electron` browser target: a `WebContentsView` in a dedicated `persist:` partition, owned by Electron main, driven through `webContents.debugger`. Main is the single debugger owner and fans CDP out to the server over the existing operator link (`browser-operator-host`), so `agent-browser` / `browser_connect` see an ordinary relay instance.
- **Target emulation.** Main maps `Target.createTarget` to a new view, `window.open` to a new tab (via `setWindowOpenHandler`), `Target.createBrowserContext` to a partition, and denies what it cannot emulate with an explicit CDP error. The existing deny-list applies.
- **Selectable target.** The embedded browser (`@electron`) is an explicit choice like the dedicated, real-Chrome and headless browsers: in the Default browser setting, as `browser_connect` target, in `ask` options and the `next` chain. No implicit selection by server locality. Local Electron shows it natively in the pane; other clients get the screencast viewer; a remote Electron hosts it on the operator machine after consent.
- **Pop-out / dock.** A pane toolbar button re-parents the view into its own native window and back, without reload. The pane shows a "popped out - dock" placeholder meanwhile.
- **Open in system browser.** A toolbar button calls `shell.openExternal` with the current URL (http/https only). It is labelled as "open URL"; it does not move the session or cookies.
- **Hidden / background mode.** Frames are produced via focus emulation on an off-screen-positioned view, or `offscreen` rendering where docking is not needed.
- **Headless server fallback.** `DedicatedChrome.resolveBinary` additionally accepts `chrome-headless-shell` (documented, not bundled) for server/docker hosts without Chrome.
- **Hardening.** UA token stripped; `sandbox:true`, `contextIsolation:true`, `nodeIntegration:false`, `webviewTag:false` kept (no `<webview>`); partition per profile; http/https/about only; `devtools://` targets hidden from agents.
- **Not in this change (documented phase 2).** Opt-in, per-site, audited cookie import from the user's real Chrome via the extension relay (`Network.getAllCookies` -> `session.cookies.set`). Obscura stays an experiment.

## Capabilities

### New Capabilities
- `electron-embedded-browser`: embedded `WebContentsView` agent browser, CDP bridge + target emulation, pop-out/dock, system-browser button, hosting rule.

### Modified Capabilities
- `electron-browser-host`: new `embedded*` IPC surface alongside Chrome launch.
- `browser-operator-host`: host advertises `kind: "embedded"` capability; link carries emulated-target CDP.
- `browser-pane-tab`: pop-out, dock, open-in-system-browser toolbar actions; native-view placeholder.
- `dedicated-agent-browser`: `resolveBinary` may return `chrome-headless-shell`.
- `browser-tool`: `browser_connect` accepts `@electron`.
- `browser-plugin-settings`: Default browser selector gains "Electron embedded browser" (shown when an Electron host is online, kept selectable and marked unavailable otherwise).

## Dependencies

- **blocked_by `add-client-environment-detection`.** The pane-side behaviour (native view over the pane, Pop out / Dock, which buttons appear) decides by *where the client runs and where its server is*. That decision comes from the shared `useClientEnvironment()` (`shell`, `electronOriginLocal`, `serverLocality`), not from per-feature checks. The host, relay and `@electron` target parts do not need it.

## Impact

- `packages/electron/src/lib/` (new embedded-browser module, preload IPC), `packages/browser-plugin/src/{server,client}`, `packages/shared` (protocol types), `docs/`.
- Compatibility: additive; new target, no wire break. Rollback: disable `@electron` target (config flag); no data migration. New partition dir under Electron userData is deletable.
- Security: new in-process debugger bridge with untrusted web content; see Discipline Skills.
- Size: no new bundled binary (Electron already ships Chromium).

## Discipline Skills

- `security-hardening`: untrusted web content in-process, debugger bridge, `shell.openExternal` scheme filter, cookie-import phase.
- `doubt-driven-review`: choice to emulate `Target.*` rather than run Electron as a Chrome-compatible process; hosting-rule default.
- `observability-instrumentation`: new host kind and CDP bridge need audit entries and log tags.
- `performance-optimization`: screencast frame rate / hidden-view throttling.
