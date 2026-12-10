# Design

## Context

The shipped Settings redesign left fourteen rough edges (proposal items 1–14). Almost all are client layout. Touched code today:

- Header and restart: `packages/client/src/components/settings/SettingsPanel.tsx:295` renders `settings-esc-hint`. Restart signals live in `settings-controller.ts`: `SaveOutcome` `{ kind: "restart" }` (:68, set at :610–623 from the `PUT /api/config` answers), `restartPendingForBindHost` (:516, exported :874). `shell/SaveBar.tsx:111` renders the restart state; `pages/ServerPage.tsx:18` reads both for the Restart row. Plugin toggles answer `restartRequired`, shown locally at `PluginSettingsPage.tsx:280`.
- Search: `settings/search/settings-index-data.ts`, `search-pages.ts:13` (`settingsSearchPages`), `field-jump.ts:46` (`jumpToField`). Manifest validation: `packages/dashboard-plugin-runtime/src/manifest-validator.ts:145–191` (drop-don't-throw `nav` handling). Shared fields: `settings-fields.tsx:103` (`FieldShell`).
- Agent instructions: `DirectorySettings/InstructionsPage.tsx`, `InstructionsEditorPane.tsx`.
- Session cards: `pages/SessionCardsPage.tsx`, `pages/SessionCardsPreview.tsx`.
- Stop asking: `pages/StopAskingSection.tsx:40–46` fetches `fetchYoloRoots(offerBase)` for the selected session only; :94–97 is the native select with "Choose where" / "Global". Server: `server/src/routes/access-prompt-routes.ts:207` (`GET /api/access/yolo/roots?base=`) and the activation route beside it.
- Retry: `settings/RetrySettingsSection.tsx`.
- Roles and presets: `packages/roles-plugin/src/RolesSettingsSection.tsx`; `server/src/pairing/browser-gateway.ts:2581` (`role_set` forwarding); `extension/src/bridge-handlers/dispatch.ts:270` (`role_set` → `roles:set`), :306 (`roles:preset-save`); `extension/src/role-manager.ts:290` (`roles:set`), :334 (`roles:preset-save`).
- Default model: `pages/DefaultModelPage.tsx` (separate `ThinkingLevelSelector` row :52–70, `default-model-follows` :92); `settings/ModelSelector.tsx` already supports `level` / `levelTag` / `onSelectLevel`.
- Developer: `pages/DeveloperPage.tsx:25` banner.
- Remote access: `pages/RemoteAccessPage.tsx`, `pages/DevicesPage.tsx`, `remote-access/RemoteAccessDialog.tsx` (opened from `App.tsx`, `RemoteAccessPage.tsx`, `access-grant/ProvisionRequestParts.tsx`, the sidebar QR button and connection menu); `tests/e2e/helpers/remote-access.ts:17` waits on `remote-access-landing`.
- Info notices: `severity-info-*` / `SettingsNotice` info sites under `components/settings/**` and plugin settings pages.

## Goals / Non-Goals

**Goals**
- Deliver items 1–14 as specified, matching the accepted mock where it does not exceed scope.
- Two minimal additions: manifest `searchEntries`; `preset` / `fromPreset` on role writes.

**Non-Goals**
- No restart or server behaviour change: no server-side pending-restart state, plugin cause sets, `/api/health` changes, restart orchestrator changes, `PUT /api/config` response changes or `memoryLimits` change.
- No file creation: no Create AGENTS.md, no `POST /api/file/write` change, no scoped-markdown-editing change.
- No new endpoint or endpoint mode (no roots `?candidates=`), no CSP / Trusted Types change, no Overview preset change.
- No capability negotiation for the roles fields.

## Decisions

### D1. Reuse the existing restart signals
The pill is `restartPendingForBindHost || saveOutcome.kind === "restart" || c.pluginToggle.restartRequired`, all existing client state:
- `restartPendingForBindHost` — existing, server-derived (`settings-controller.ts` :516, exported :874).
- `saveOutcome` `{ kind: "restart" }` — the existing current save outcome (`settings-controller.ts` :68, set at :610–623); it is set, replaced and cleared exactly as today.
- `c.pluginToggle.restartRequired` — the existing plugin signal from `usePluginToggle`, instantiated once in `settings-controller.ts` (~245) and passed to the plugin pages via `SettingsPanel.tsx` (~183). No new plugin flag; nothing is lifted.

The pill adds no flag, state or clearing logic of its own; it is a pure render of those three signals. A durable server state was rejected as out of scope. "Restart now" calls the existing restart action.

### D2. Manifest `searchEntries` is a durable public field
`searchEntries: [{ label, configKey?, keywords? }]` is part of the plugin API; once shipped it cannot be renamed. Validation follows the `nav` drop-don't-throw pattern: a bad entry or field is dropped with a warning naming the plugin; the plugin always loads. Limits: ≤50 entries, label 1–80, ≤10 keywords of 1–40, `configKey` `[A-Za-z0-9_.-]{1,100}`. Values are rendered as text nodes only. The jump matches `data-config-key` by exact string comparison, never by building a selector.

### D3. Preset write field
Custom-role add and remove are unchanged on every tab: remove sends today's `role_remove` (purged from the schema and every preset as now); add is today's validate-then-pick flow, the pick staged on the viewed tab like any edit. `role_set` / `roles:set` get optional `preset`; the browser gateway and bridge dispatch forward it unchanged. In `role-manager.ts` `preset === activePreset` (read at write time) writes live roles and the mirror as today; another stored preset is written alone; unknown fails; absent keeps today's path. Preset save gets optional `fromPreset` (copy that preset; refuse an existing name). No capability negotiation: a pi session still on the old bridge ignores `preset` and takes today's path (live roles plus the active-preset mirror). Pi sessions need a reload (`npm run reload`) after upgrade; a deploy task runs it and release notes document it.

### D4. Remote access merge reuses the wizard steps inline
The wizard's step components render inside each way-in card instead of `RemoteAccessDialog`. Same endpoints and readiness polling, retriggered by page visibility and card expansion instead of dialog open. `DevicesPage` content moves into a Devices section; `devices` becomes an alias redirecting to `/settings/remote-access` with the section scroll target. Every dialog opener navigates to the page. "Turn off" on a tunnel way-in card ("Only my devices", "Anyone with the link") does exactly what today's Status "Turn off" does (`RemoteAccessPage.tsx` ~128, `remote-turn-off`): the page's `update` writes `tunnel.enabled = false`. The "Reachable by link" switch shows and writes that same `tunnel.enabled`, so the card and the switch always agree. It does not call `POST /api/tunnel-disconnect`; the QR dialog's own Disconnect (`qr-code-dialog` "Disconnect from QR dialog", `POST /api/tunnel-disconnect` `{ forget: false }`) keeps today's request and behaviour and moves into the "Opens from" status strip (`qr-code-dialog` delta, task 9.25). Advanced keeps today's provider readiness board (`GatewayReadinessBoard` with `GatewayProviderActions`: "Make primary" ~164/212, "Register as gateway URL") unchanged; a card's provider choice keeps today's connected-primary check and its message (`StepBodies.tsx` ~125: "…Disconnect it first, or connect the other provider and make it primary…"), whose "make it primary" path is that board. The resume after a Listen-on-network restart (today `App.tsx` ~2233 renders `<RemoteAccessDialog initialRun={remoteAccess.resumeRun}>`) instead opens Remote access with the card expanded at the same step.

### D5. Where picker is today's choices in a new form
`StopAskingSection.tsx` keeps its data and semantics (~23–80): one `fetchYoloRoots(offerBase)` for the selected session's cwd (or `fixedCwd`), the answered ladder as the choices, plus today's "Global" (renamed "Every folder", unscoped). Start sends today's `activateYolo({ base: offerBase ?? chosen, root: chosen })`, or `{ unscoped: true }`. Only the native select becomes the mock's picker button and menu. No open-session or pinned folders, no directory picker, no new props, fetch or store; the mock's extra folder groups are out of scope.

## Seams under test

- `settings-controller` restart signals → pill visibility (unit: each of `restartPendingForBindHost`, save outcome `restart`, `c.pluginToggle.restartRequired` on/off; the pill shows iff at least one is set).
- `manifest-validator` → `searchEntries` normalisation (unit: valid, dropped entry, dropped key/keyword, non-list, limits, plugin still loads).
- `/api/plugins` payload → search index merge (unit: entries searchable only for loaded, enabled plugins).
- `jumpToField` ↔ `FieldShell` `data-config-key` (unit: exact match, dotted key, missing field falls back to page top).
- `browser-gateway` → `dispatch.ts` → `role-manager.ts` (unit per hop: `preset` / `fromPreset` forwarded; non-active preset write leaves live roles and `activePreset` unchanged; unknown preset fails).
- `StopAskingSection` ↔ `fetchYoloRoots` (unit with mocked fetch: menu lists exactly the answered ladder plus "Every folder"; Start sends today's `base` / `root` or `unscoped`).
- `SessionCardsPreview` (unit: one render per row id differs from all-on).
- Settings URL aliases (unit: `devices` → `remote-access` + Devices scroll target).
- Custom roles on a non-active tab (unit: remove dispatches today's `role_remove` with no `preset`; add stages the pick on the viewed tab like any edit).
- Preset tabs (unit: per-tab staged edits compare against that tab's stored map; `+` and "Use this preset" disabled while any tab is dirty).
- Info-notice guard (static test over client `components/{settings,packages,DirectorySettings}/**` and in-repo plugin settings modules).
- S12 Settings page render: page components rendered with React Testing Library against a mocked settings controller/context (header, Server, Default model, Skill atlas, Agent instructions, Retry, role grid, info notices, search result text).
- S13 Remote access page render: the merged Remote access page rendered with `fetch` mocked for its existing endpoints (status strip, cards, Turn off, Disconnect, providers, Advanced, resume).
- E2E: the five L3 rows (S11, R16, A15, N3, N4) run through the existing Playwright docker harness (`tests/e2e/*.spec.ts`, port from `.pi-test-harness.json`).

## Risks / Trade-offs

- The pill lives exactly as long as today's signals: it hides whenever the save outcome `restart` is replaced or cleared (a later save, Discard) and when `c.pluginToggle.restartRequired` resets, and a browser reload loses both, even while a restart is still needed. Only `restartPendingForBindHost` (server-derived) survives. Accepted: same lifetime as today's SaveBar / Server-page restart state; the pill has no clearing logic of its own.
- Old bridge on a pi session not yet reloaded after upgrade: a non-active-tab edit is sent with `preset`, which the old bridge ignores, so it is written to the live roles AND mirrored into the active preset (`role-manager.ts` ~302–306), while the viewed preset stays unchanged. An old bridge also ignores `fromPreset`: `+` on a tab copies the live roles instead of the viewed preset, and it has no refuse-an-existing-name rule (an existing name is overwritten as today; the client still refuses names it knows). Mitigation for both: the same deploy step `npm run reload` after landing (task 11.6) and release notes; no capability negotiation.
- Remote access page is large → cards collapsed by default; Advanced holds keep-alive, extra links and today's provider readiness board.
- Retiring test ids breaks e2e specs → migration tasks list each id and helper.
