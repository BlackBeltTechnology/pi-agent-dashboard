# Proposal

## Why

The add-ons package queue is only visible on the Add-ons › Browse tab: a summary line and a green "N reloaded · N after its turn" box. Other tabs and pages say nothing while jobs run, fail or finish. When the queue empties, the server reloads every session without asking. Separately, the app's banners come from 13 separate columns all pinned to the same top-right spot, so they draw over each other and over the Settings header (the close × on desktop, the page header buttons on phone). The Settings phone layout also breaks at 375 px, and the pinned Browse search bar paints a fixed background that does not match the Settings surface.

## What Changes

- **Settings strip (Add-ons):** one 28 px line at the bottom of the Add-ons page, on every Add-ons tab, in space of its own: the page content area shrinks, so the strip covers nothing. While a run is active it reads the running job and position ("Installing pi-flows · 1 of 3 · 2 queued"). A failed job adds "N failed · Show", and Show opens the tab holding the failed row. When the run ends, it reads the result and asks "Reload all sessions?" with **Reload** and **×**.
- **Result banners outside Settings:** no banner while the queue just runs. A job failure raises the run's one banner (error tone, stays). When the run ends, the same banner changes in place to the result plus "Reload all sessions?" with **Reload** and **×**. It keeps its place, and newer banners stack under it. Every banner has an ×.
- **Ask before reloading (BREAKING behaviour):** the server no longer reloads sessions when the queue empties, and a pi update no longer respawns sessions by itself. It holds the reload and offers it to every browser. **Reload** does what happened automatically before: a pi update respawns every headless session, and add-on jobs reload idle sessions now and busy ones after their current turn. A new job while the question is open withdraws it; the run continues and one combined question appears when it ends. **×** drops the held reload: sessions keep the old code until reloaded by hand. The answer is server-side, so Reload or × in one browser clears the question in all of them. A browser that connects later sees the open question.
- **One shared banner stack:** all 13 top-right columns (the 10 `<Toast>` mounts, `SpawnErrorToastHost`, `RecoveryOfferHost`, the plugin `ToastSlot`) render through one stack in arrival order. `<Toast>` becomes a pass-through, so its call sites do not change. A keyed banner updates in place instead of moving to the end. Banners are announced to screen readers.
- **Banners dock in Settings:** while Settings is open (desktop window and phone page), banners do not float. Each one renders as an extra strip line (same text, action and ×) at the bottom of the Settings content area, which shrinks one line per banner. This applies on every Settings page. On Add-ons the queue's own banner is not repeated, because the strip's queue line already shows it.
- **Browse cleanup:** the Browse queue summary line and the green drain box are removed; the strip replaces them. The pinned Browse search bar paints the Settings host surface (window or phone page) instead of a fixed token, and shares one search field with the Installed filter (`AddonsSearchInput`). This moves here from the uncommitted working tree; `fix-addons-browse-schema-drift` keeps its own search-input token task and ships first.
- **Phone wrap fixes (375 px):** the settings kit `PageHeader` wraps (the title keeps a 12 rem minimum, actions drop to their own line), the Add-ons tab bar stays on one line and scrolls sideways, and the `PackageRow` header wraps instead of squeezing the name.
- Mockup: openspec/changes/addons-queue-strip-and-result-banners/mockups/2026-12-16-addons-queue-indicator (in this change)

## Non-goals

- A running-state banner outside Settings: the user chose banners only for an error or the end of a run.
- The other floating card, `WorktreeInitStack` (bottom-right), is not moved into the stack; it is the one floating element left over Settings.
- Other exclusive queue jobs (runtime update, settings cleanup, add-on toggle) are not shown in the strip and open no question.
- Exposing the reload answer as an MCP tool: it is a human decision.
- The other ideas mocked earlier (tab counts, Activity tab, floating progress card, progress line, session-card reload line) were declined.
- A queue line on Settings pages other than Add-ons: other pages show only docked banners.
- Keeping a declined reload for later: × drops it.
- Mock-site robustness fixes (per-pane error boundary, script runner, dark thumbnails) belong to `fix-mock-site-stability`.

## Capabilities

### New Capabilities
- `notification-stack`: the single app banner stack: arrival order, keyed in-place update, × on every banner, docking into the Settings strip while Settings is open.
- `addons-queue-strip`: the Add-ons Settings strip: queue line, failure count with Show, result with the reload question, own layout space.

### Modified Capabilities
- `session-reload-on-package-change`: auto-reload after package operations becomes an offered reload that runs only on an explicit Reload; × drops it; the answer is shared by all browsers.
- `package-operation-queue`: "Sessions SHALL reload once when the queue empties" becomes "offer one reload when the queue empties"; the queue state carries the run summary and the open reload offer.
- `package-install`: "PackageBrowser banner reports queue depth" is replaced: Browse shows no summary line or drain box; the queue lives in the strip and the result banner.
- `toast-notifications`: the Toast requirement names the shared top-right stack (its text still says bottom-right, `z-50`, which is stale) and the keyed update keeps the banner's place.
- `headless-reload`: "Enumerated reload trigger sources": sources 4 (package jobs) and 5 (pi-core update) fire when a browser accepts the reload offer.
- `extension-ui-system`: "Client SHALL render decorators in five named slots": `ToastSlot` renders through the shared stack; its 5-toast cap counts plugin toasts only.
- `pi-core-version-check`: "Session auto-reload after update": the respawn waits for the reload answer; the completion message reports 0 sessions reloaded.
- `settings-panel`: new requirement that Settings pages fit a 375 px phone width (page header wraps, Add-ons tab bar scrolls sideways, add-on row header wraps).
- `package-browse`: new requirement that the pinned Browse search bar paints its Settings surface and shares one search field with the Installed tab.

## Discipline Skills

- `doubt-driven-review`: browser-visible protocol change (queue state + new reload-answer endpoint) and a BREAKING behaviour change to session reload.
- `security-hardening`: the new reload-answer endpoint takes browser input (run id, answer).
- `observability-instrumentation`: new endpoint and a held server state (offer opened, answered, dropped) need log lines.
- `review-code` before commit.

## Impact

- Server: `packages/server/src/package/package-manager-wrapper.ts` (runs, hold the reload, offer state, answer), `packages/server/src/pi/pi-core-updater.ts` (no respawn inside the job), `packages/server/src/routes/package-routes.ts` (new `POST /api/packages/queue/reload`), `packages/server/src/server.ts` (wiring the pi-core respawn and the package fan-out to the answer), `packages/server/src/runtime-overlay/package-drain-reload.ts` (unchanged fan-out, now called on answer).
- Shared protocol: `packages/shared/src/browser-protocol.ts` (`package_queue_state` gains `run` + `reloadOffer`), `packages/shared/src/rest-api.ts` (queue response + reload request types), `packages/shared/src/route-tiers.ts` (new `operate` row).
- MCP: `packages/mcp-server-plugin/src/server/tools.denylist.ts` (reload answer is not a tool).
- Client: `packages/client/src/lib/package/package-queue.ts`, a new notification stack store + host, `components/primitives/Toast.tsx` (pass-through), `components/session/SpawnErrorToastHost.tsx`, `components/session/RecoveryOfferHost.tsx`, `components/extension-ui/ToastSlot.tsx`, `App.tsx` (one stack mount), `components/settings/SettingsPanel.tsx` (dock + surface variable), the Folder settings host (surface variable), a new `components/packages/AddonsQueueStrip.tsx`, `components/packages/PackageBrowser.tsx`, `components/packages/AddonsSearchInput.tsx` (new), `components/packages/AddonsInstalledControls.tsx`, `components/packages/UnifiedPackagesSection.tsx`, `components/packages/PackageRow.tsx`, `components/settings/kit/PageHeader.tsx`.
- i18n en/hu/zh-CN: strip and banner strings; drop `packages.drain.*`.
- Docs: packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx (queue strip replaces the line near the search box; reload is now a question). packages/docs-site/src/content/docs/openspec-packages/packages.mdx (queue line location).
- Tests: `package-manager-wrapper.test.ts`, `package-routes.test.ts`, `mcp-manifest-completeness.test.ts`, `pi-core-updater` tests, `package-queue.test.ts`, `package-queue-pi-core.test.ts`, `package-queue.integration.test.tsx`, `Toast.test.tsx`, `Toast.action.test.tsx`, `RecoveryOfferHost.test.tsx`, `PackageBrowser.banner.test.tsx`, `PackageBrowser.search.test.tsx`, `SettingsPanel.test.tsx`, `tests/e2e/addons-hub.spec.ts`, `tests/e2e/plugin-shell-toast.spec.ts`.
