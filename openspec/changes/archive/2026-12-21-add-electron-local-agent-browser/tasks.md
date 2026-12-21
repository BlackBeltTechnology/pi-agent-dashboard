## 1. Contract tests (write first)
- [x] 1.1 Live contract script `packages/electron/scripts/embedded-browser-contract.cjs` (handshake, attach, UA strip, CDP input, hidden screencast, `_blank`->tab, scheme refusal, isolation). TODO: add re-parent/no-reload + CI hook
- [x] 1.2 `EmbeddedExtensionHost` unit tests with fake views (13 tests)

## 2. Electron main
- [x] 2.1 `embedded-browser/extension-host.ts` + `electron-view.ts` (views, partition, hardening, extension-protocol impersonation)
- [x] 2.2 Operator-link adapter: `ipc.ts` `embedded?: EmbeddedPort` lists profile `electron-embedded`, serves links in-process (consent kept, no Chrome/shim), `electron-main.ts` wires hidden window + `WebContentsView` factory; 6 tests in `ipc-embedded.test.ts`. Server needs no change: `POST /api/browser/connect {host, profileDirectory:"electron-embedded"}` already routes
- [x] 2.3 Pop out / Dock = show / hide the embedded browser window via `browserHost.embedded(action)`; closing the window docks; `embeddedPlace` re-parents the view into the main window over the pane (contract script verifies). NOT yet: window-state persistence
- [x] 2.4 Open in system browser: client `window.open(url, _blank, noopener)` for http(s) only (Electron routes through its existing external-link handler)
- [x] 2.5 Preload `browserHost.embedded(action)` (shared contract + trusted-sender gated)

## 3. Server / plugin
- [x] 3.1 `@electron` target in `connect-policy` (+ settings allowlist, tool description) and `no-electron-host`; no implicit hosting rule (explicit selection only, per user decision)
- [x] 3.2 Audit kinds; log tags
- [x] 3.3 `resolveBinary` accepts `chrome-headless-shell`

## 4. Client
- [x] 4.00 (blocked by `add-client-environment-detection`) Gate native placement and Pop out / Dock in `BrowserPaneTab` on `useClientEnvironment()` (`shell === "electron"`, `electronOriginLocal`) instead of the private check; keep the registered-host identity check
- [x] 4.0 Settings: "Electron embedded browser" option in the Agent browsing Default browser selector (`AgentBrowsingGroup.tsx`), unavailable hint when no Electron host is online; `settings.ts` already allowlists `@electron`; i18n zh-CN/hu
- [x] 4.1 Pop out / Dock + Open in system browser buttons, i18n zh-CN/hu; native pane mode: pane measures its frame area and calls `browserHost.embeddedPlace({tabId, rect|null})`; main re-parents the `WebContentsView` into the main window (zoom-scaled DIPs) or back. Known limits: native view draws above HTML overlays/menus; screencast still runs for local viewers

## 5. Docs & QA
- [x] 5.1 DocScribe: docs/ pages; DOX rows
- [x] 5.2 Manual test plan (below) on this machine and on the home iMac (test-plan: manual-only)
- [x] 5.3 Phase-2 note: cookie import proposal stub
