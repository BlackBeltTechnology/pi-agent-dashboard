# Electron Embedded Agent Browser — Research Record

Research artifact. Explore-mode output → OpenSpec change `add-electron-local-agent-browser`. Partial implementation landed, uncommitted. Pickup-ready. 2026-12-14.
Host: Mac "Roberts-MacBook-Pro", macOS Apple Silicon. Electron 44.9.0 = Chromium 152.0.7977.167.
Spikes: scratch app `/tmp/espike`, not committed.

---

## 0. Ask + verdict

Ask: integrate obscura.sh as internal/headless browser in pi-dashboard server + Electron?

Evolved into:
- tighter Electron integration
- low-level driven browser from Electron
- webview in Editor pane
- split to separate window
- system-browser button
- reuse of Chrome profiles
- chrome-headless-shell as Chromium "shell" option

Predecessors:
- `docs/research/browser-relay-playwright-extension.md` — Playwright extension relay, wire protocol v2.
- `docs/research/browser-provider-registry.md` — named-browser providers.
- `docs/research/user-browser-in-editor-view.md` — pane view, screencast, no `Runtime` domain.

| Option | Verdict |
|---|---|
| Electron `WebContentsView` + `webContents.debugger` | **CHOSEN** for local Electron |
| Electron `--remote-debugging-port` | Rejected as default (exposes dashboard windows) |
| Electron `--remote-debugging-pipe` standalone | Rejected (not drop-in for `DedicatedChrome`) |
| `<webview>` tag | Rejected (Electron docs: unstable; repo sets `webviewTag:false`) |
| obscura.sh headless engine | Experiment only |
| chrome-headless-shell | Server/docker `resolveBinary` fallback (documented, not bundled; task 3.3 open) |
| Reuse real Chrome profile in Electron | No (phase 2 opt-in cookie import only) |
| System-browser button | Same URL via `shell.openExternal`; no session handoff |

## 1. Existing system map

- Browser plugin: `packages/browser-plugin`. `defaultEnabled: false`. Enabled here via `~/.pi/dashboard/config.json` → `plugins.browser.enabled=true`.
- Providers:
  - `@dedicated` → `DedicatedChrome`. `--remote-debugging-pipe`, fd3/fd4, NUL-framed. `src/server/dedicated/chrome-process.ts`. Dep: `resolveBinary`.
  - Real Chrome via Playwright Chrome Extension relay. Pinned id `mmlmfjhmonkocbjadbfplnigmagldckm`. WS `/ws/browser-ext/<guid>`.
  - `@headless`.
- Relay pane: NOT own extension. Uses third-party Playwright Chrome extension.
  - Pane: `packages/browser-plugin/src/client/BrowserPaneTab.tsx`.
  - Tab path: `browser:<instanceId>:<tabId>`.
  - Specs: `specs/browser-pane-tab`, `specs/browser-relay`.
- Operator host infra (specs `browser-operator-host`, `electron-browser-host`):
  - Electron main `packages/electron/src/lib/browser-host/`: `ipc.ts`, `identity.ts`, `shim.ts`, `tee.ts`, `consent.ts`.
  - Registers as operator host: Ed25519 hello/challenge/register. TOFU pin in `operator-hosts.json`.
  - Renderer carrier `OperatorHostCarrier.tsx` bridges `window.piDashboard.browserHost` ↔ server link.
  - Loopback shim receives extension. Local frame tee.
  - REST `POST /api/browser/connect {host, profileDirectory}`.
- Extension wire protocol v2. Source: vendored `relay/vendor/playwright-core/src/tools/mcp/protocol.ts`.
  - Commands: `chrome.debugger.attach|detach|sendCommand`, `chrome.tabs.create|remove`.
  - Events: `chrome.debugger.onEvent|onDetach`, `chrome.tabs.onCreated|onRemoved`, `extension.initialized`.
  - Server `BrowserModel` emulates all `Target.*` for the extension.
- **KEY INSIGHT:** Electron can impersonate the extension. No CDP target emulation needed in Electron.
- `webviewTag: false` in `packages/electron/src/lib/server-windows.ts`.
- Chrome M136+ blocks `--remote-debugging-port` on default user-data-dir. Dedicated profile dir allowed.

## 2. Options considered

### 2.1 obscura.sh

- Open-source headless browser engine. Rust. Apache-2.0. Repo `github.com/h4ckf0r0day/obscura`.
- V8. CDP endpoint for Puppeteer/Playwright.
- `brew install obscura`, stable `0.2.9`. Also hosted Obscura Cloud.
- Evidence: web search only. NOT tried locally.
- Fit: optional headless CDP backend.
- No fit:
  - relay pane live view
  - `browser_await_human` (needs interactive browser)
  - user Chrome profile / extensions
  - Electron replacement
- Platform builds beyond macOS arm64: UNVERIFIED.
- Verdict: experiment only.

### 2.2 chrome-headless-shell

- Assumed meaning of "shell, chromium replacement": `chrome-headless-shell`.
- Installed `v159.0.8154.59` via `npx @puppeteer/browsers install chrome-headless-shell@stable`. 206 MB unpacked.
- Port CDP works. `agent-browser connect` OK. Screencast 70 frames / 3 s.
- No headed mode. No extensions.
- Verdict: server/docker `resolveBinary` fallback. IMPLEMENTED (task 3.3): `resolveChromeBinary` falls back to `chrome-headless-shell` found on PATH after Google Chrome; `isHeadlessShellBinary` skips `no-display`. Documented, not bundled.

### 2.3 Electron `--remote-debugging-port`

- Works with agent-browser: `curl /json/version` OK, snapshot + screenshot OK.
- Exposes dashboard windows too. Rejected as default.

### 2.4 Electron `--remote-debugging-pipe` standalone

- Answers `Browser.getVersion`, `Target.getTargets` over fd3/fd4.
- `Target.createTarget` → `Not supported` (-32000).
- `Target.createBrowserContext` → `Failed to create browser context`.
- NOT drop-in for `DedicatedChrome` / `DedicatedInstance`.

### 2.5 `<webview>` tag

- Rejected. Electron docs: unstable. Repo sets `webviewTag: false`.
- Source: https://www.electronjs.org/docs/latest/api/webview-tag

## 3. Spike data

### 3.1 Screencast frames / 3 s (`Page.startScreencast`)

| Setup | Frames / 3 s |
|---|---|
| `WebContentsView` in hidden `BrowserWindow` | 0 |
| + `backgroundThrottling: false` | 0 |
| window shown at `x=-3000` | 0 |
| + `Emulation.setFocusEmulationEnabled {enabled:true}` | 55 |
| `offscreen: true` `BrowserWindow` | 59 |
| chrome-headless-shell | 70 |

Takeaway: focus emulation unlocks frames in hidden window.

### 3.2 Behaviours on `WebContentsView` + `debugger`

- CDP `Input.dispatchMouseEvent` click: OK.
- CDP `Input.dispatchKeyEvent` typing: OK.
- `webContents.sendInputEvent` click: OK.
- Second `debugger.attach` on same wc throws `Debugger is already attached to the target`. One CDP client per wc.
- DevTools coexists. Extra `devtools://` page target appears.
- `setWindowOpenHandler` catches `window.open` / `_blank`.
- UA token `Electron/x` strippable via `setUserAgent`. Page saw no "Electron".
- `persist:` partition isolated from default session.
- `isTrusted` of dispatched events: NOT verified (probe was wrong). UNVERIFIED.

### 3.3 Re-parent test (pop-out / dock)

- `removeChildView` / `addChildView` between `BrowserWindow`s.
- Reloads: 0.
- Page JS state kept (`keep-me`).
- Debugger stayed attached.
- Frames: 19 → 22 → 20 → 21 (page repaints ~20 fps).
- Cookie `sid` present in partition.
- Hidden popped window still produced frames (focus emulation).

### 3.4 System browser

- `shell.openExternal(url)` opens same URL only.
- No cookies / session transfer.

## 4. Chrome profile reuse (analysis)

NOT tested on real profiles. Claims from knowledge, not source. Mark UNVERIFIED-by-source.

Blockers for Electron reuse:
- Live profile lock.
- Electron Chromium (152) older than Chrome (159 seen). Downgrade risk.
- Cookie / password encryption keys per browser:
  - macOS keychain: "Chrome Safe Storage" vs "<App> Safe Storage".
  - Windows app-bound encryption, Chrome 127+.
- Extensions / sync limited.

Recommendation:
- Default: own `persist:` partition + `browser_await_human` login.
- Phase 2: opt-in, per-site, audited cookie import from real Chrome via relay (`Network.getAllCookies` → `session.cookies.set`).
- Keep real-Chrome relay for logged-in profile.

## 5. Decisions

- **D1** In-process `webContents.debugger`. Not second Electron process.
- **D2** (revised after implementation spike) Impersonate Playwright extension (`EmbeddedExtensionHost`). NOT `Target.*` emulation.
- **D3** Hosting rule:
  - local server → embedded browser native in pane (default)
  - remote server → server's browser via screencast viewer (default)
  - `@electron` → opt-in
  - Open question: confirm remote default. User runs Electron on home-imac against this server.
  - NOT implemented. Only explicit `@electron` implemented.
- **D5** Pop-out / dock.
- **D6** System-browser button = same URL. No cookie handoff.
- **D7** No Chrome profile reuse. Phase 2 cookie import.
- Obscura = experiment.

### 5.1 Flow

```mermaid
flowchart LR
    AB["agent-browser"] --> RI["Server RelayInstance<br/>+ BrowserModel"]
    RI -->|"extension wire v2<br/>over operator link"| EH["EmbeddedExtensionHost<br/>Electron main"]
    EH -->|"webContents.debugger"| WCV["WebContentsView tabs"]
    WCV -->|"Page.startScreencast"| TEE["local tee"]
    TEE --> PANE["BrowserPaneTab<br/>(native placement)"]
```

## 6. Implementation map

Status: all uncommitted.

New:
- `packages/electron/src/lib/embedded-browser/extension-host.ts`
  - `EmbeddedExtensionHost`, `isAllowedEmbeddedUrl`.
  - Refuses non-http/https/about in `tabs.create`, `Page.navigate`, `Target.createTarget`.
  - `place(tabId, rect)`.
- `packages/electron/src/lib/embedded-browser/electron-view.ts`
  - `WebContentsView` per tab.
  - `partition`, `sandbox: true`, `contextIsolation`, `nodeIntegration: false`, `webviewTag: false`.
  - UA strip. `will-navigate` / redirect guard.
  - `setWindowOpenHandler` deny → `onOpen`.
  - Focus emulation on attach. `place()` re-parent.
- `packages/electron/src/lib/embedded-browser/__tests__/extension-host.test.ts` (14 tests).
- `packages/electron/scripts/embedded-browser-contract.cjs` — live Electron contract script. 19 checks. RESULT OK.
- `packages/electron/src/lib/browser-host/__tests__/ipc-embedded.test.ts`.
- `packages/browser-plugin/src/server/__tests__/connect-policy-electron.test.ts`.

Modified:
- `browser-host/ipc.ts`
  - `EmbeddedPort` / `EmbeddedLink`.
  - Profile `electron-embedded` in registration.
  - Links served in-process. Consent kept.
  - `CH.embedded` + `CH.embeddedPlace` handlers. Validation.
- `browser-host/electron-main.ts`
  - `createEmbeddedPort`: hidden `BrowserWindow` per link.
  - Closing popped window hides it.
  - Zoom-scaled `place`.
- `browser-host/preload-main.ts`.
- `shared/src/browser-host-ipc.ts`
  - `EMBEDDED_BROWSER_PROFILE`, `BrowserHostEmbeddedAction`, `BrowserHostEmbeddedResult`, `BrowserHostRect`, `BrowserHostEmbeddedPlaceRequest`.
  - Bridge `embedded`, `embeddedPlace`. Channels.
- browser-plugin server:
  - `agent-browser-types.ts`: `ELECTRON_TARGET` = `@electron`. `EMBEDDED_PROFILE` re-export.
  - `connect-policy.ts`, `settings.ts` (`BUILTIN_TARGETS`).
  - `index.ts`: `electronHost`, `connectElectron`.
  - `bridge/index.ts`: tool description.
- client `BrowserPaneTab.tsx`:
  - Pop out / Dock.
  - Open in system browser = `window.open` noopener, http(s) only.
  - Native placement effect: measure frame area. rAF + ResizeObserver + scroll + 400 ms poll. `embeddedPlace` rect | null.
- i18n zh-CN / hu keys: `popOut`, `dock`, `openExternal`.
- test-utils fake.

Tests at end:
- `packages/electron` `src/lib`: 931 pass.
- `browser-plugin`: 1028+ pass (client 181).
- `node scripts/tsc7.mjs --noEmit` clean for touched files.
- Pre-existing unrelated failures: 6 tests in `packages/electron/src/__tests__/health-check.test.ts` and `server-lifecycle-spawn-options.test.ts`. Fail identically with changes stashed.

## 7. Live E2E record

Setup: server `:8000` + dev Electron `ELECTRON_DEV=1 …/Electron .vite/build/main.js`.

Passed:
- Host registered. 12 profiles (11 Chrome + `electron-embedded`).
- `POST /api/browser/connect {host:"host-727633e0e24e9893c59e79a4cff85b2d", profileDirectory:"electron-embedded"}` → 200 after operator Allow.
  - First: ~45 s. Later: 21 ms (consent remembered).
- agent-browser `connect(cdpUrl)`:
  - `open https://example.com`, snapshot (link "Learn more"), screenshot OK.
  - eval UA: no Electron token.
  - `tab new https://example.org` + tab list OK.
  - `file:///etc/hosts` navigation refused: "Denied by dashboard relay policy".

Not run live:
- `browser_connect {target:"@electron"}`: no tool in session. 4 unit tests only.
- Pane native view: no display.
- Pop-out: contract script only.

## 8. Profile / hosting open items

- Remote default (D3) needs user confirm.
- Audit entries missing for: attach, create-target, navigate, pop-out, dock.
- Window-state persistence for popped window: not done.

## 9. Gotchas

- `npm run start:dev` (ELECTRON_DEV, tsx, `src/main.ts`) fails: `loading.html` resolved at `packages/resources/loading.html` → `ERR_FILE_NOT_FOUND`. `resolveLoadingPagePath` in `main.ts` assumes dist dir.
  - Workaround: run built `.vite/build/main.js`.
- `electron-forge start`: bin not executable here (permission denied).
  - Run `node node_modules/@electron-forge/cli/dist/electron-forge.js start`. Builds then exits silently here.
  - Then `ELECTRON_DEV=1 node_modules/electron/dist/Electron.app/Contents/MacOS/Electron packages/electron/.vite/build/main.js`.
- Single-instance: installed `/Applications/pi-dashboard.app` must be quit or dev build conflicts. Installed app lacks this code (11 profiles, no embedded).
- `--debug-cdp` run: log "cannot enable CDP retroactively — fully quit the app". `/json/list` empty body. Window `about:blank`.
- vitest direct run needs `HOME=$(mktemp -d)` (test-isolation guard).
- Typecheck: `node scripts/tsc7.mjs --noEmit`. `packages/electron` has no tsconfig. `erasableSyntaxOnly` forbids constructor parameter properties.
- REST needs local proof: use `pi-dashboard api <METHOD> <path>`.
  - CLI times out (~30 s?) while waiting for consent dialog. Server continues the connect.
- Consent dialog = native `dialog.showMessageBox`. Not CDP-drivable.
- No display capture in this session: `screencapture` fails.
- Contract-script pitfalls:
  - screencast frames need `Page.screencastFrameAck`.
  - click targets must be big enough.

## 10. Open items / next steps

- Hosting rule: local-server default (D3 impl). Remote default confirm.
- Audit entries: attach / create-target / navigate / pop-out / dock.
- Docs.
- Delta specs for modified capabilities: `electron-browser-host`, `browser-operator-host`, `browser-pane-tab`, `dedicated-agent-browser`, `browser-tool`.
- chrome-headless-shell `resolveBinary` (task 3.3).
- CI hook for contract script. Re-parent / no-reload check inside it.
- Window-state persistence for popped window.
- Windows / Linux verification. All spikes macOS only. UNVERIFIED.
- Installed build for home-imac test.
- Native view draws above HTML overlays. Check.
- Screencast still runs for local viewers.
- Electron major-bump contract test.
- UA / fingerprint: strip only. No stealth.
- One debugger client per wc.
- Scenario test-plan `test-plan.md`: 11 items. A = this Mac server + Electron. B = home-imac remote Electron.

Discipline skills (from proposal): `security-hardening`, `doubt-driven-review`, `observability-instrumentation`, `performance-optimization`.

## 11. Sources

- obscura.sh (product page)
- `github.com/h4ckf0r0day/obscura`
- `formulae.brew.sh/formula/obscura`
- `electronjs.org/docs/latest/api/webview-tag`
- `developer.chrome.com/docs/automation-and-testing/headless`
- CDP `Page.startScreencast` docs
- OpenSpec change: `openspec/changes/add-electron-local-agent-browser/` (`proposal.md`, `design.md`, `specs/electron-embedded-browser/spec.md`, `tasks.md`, `test-plan.md`). `openspec validate` OK. `check-conventions` OK.
