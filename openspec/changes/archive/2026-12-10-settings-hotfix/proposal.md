# Proposal

## Why

Walking the shipped Settings redesign (`redesign-settings-ux-and-onboarding`, #1279) turned up fourteen rough edges: actions that became hard to reach, pages that offer no way forward, and sections that are too busy or lay out wrong. Fix them before users settle into the new Settings.

## What Changes

A Settings UI restructure plus two minimal additions (plugin search entries, preset-targeted role writes). No other behaviour changes: no server restart state, no new endpoints or endpoint modes, no file creation.

Mockup: `mockups/2026-12-09-settings-polish` (in this change; accepted 2026-12-09; visual truth). Frame number in brackets. Where the mock shows more than this scope (frame 3's Create button, frame 5's open-session / pinned folders and "Pick a folder…"), the scope below wins.

1. **Restart hard to reach** [1] — show a **"Dashboard restart needed · Restart now"** pill in the header slot where "Esc to close" was, exactly while one of today's existing signals is set: `restartPendingForBindHost` (server-derived), the current save outcome `restart`, or the existing `c.pluginToggle.restartRequired` (`usePluginToggle`). No new flag or clearing logic: the pill lives exactly as long as those signals do today. It calls the existing `/api/restart`. The Restart section moves to the TOP of System › Server. No server-side state, `/api/health`, orchestrator, PUT response or `memoryLimits` change.
2. **Search can't find plugin settings** [2] — optional manifest `searchEntries: [{label, configKey?, keywords?}]`. A malformed entry is dropped with a warning, never fails the plugin. `/api/plugins` carries the entries, the index merges them, picking one opens the plugin page and jumps to the field (shared field components take an optional `configKey` prop rendered as `data-config-key`), else the page top. Basic length limits; plain-text rendering.
3. **Agent instructions page looks broken when empty** [3] — with no instruction file the page shows its header and one short line, like any other empty page; no empty boxes. No create button, no server change.
4. **Session cards preview** [4] — fix the example data so every visibility row changes the preview; preview beside the rows at a smaller scale; outline the row's part on hover/focus. UI only.
5. **Stop asking "Where" is a bare native select** [5] — a folder picker button that is only the visual form of today's choices: the ancestor ladder of the selected session's folder from the existing `GET /api/access/yolo/roots?base=` request (one request, as today), then "Every folder" (today's "Global", unscoped) last. Start sends today's activation (`base: offerBase, root: chosen`, or `unscoped: true`). No other folders, no directory picker, no new props.
6. **Retry section too busy** [6] — compact layout (Tries / First wait / Longest wait on one line, one summary line, provider controls under Advanced); waits shown in s / min, stored as the same ms.
7. **Role rows wrap and misalign** [7] — one grid for all rows; no `:low` chip, no "Own model" pill; ⓘ is a HelpTip.
8. **Skill atlas block too big** [8] — one compact row per the mock.
9. **Default model: dead Thinking level row** [9] — the thinking level lives inside the Default model selector; `defaultModel` / `defaultThinkingLevel` written exactly as today; the separate row and the follows/preset text go.
10. **Developer warning banner** [10] — removed.
11. **Remote access and Devices overlap** [11] — one Remote access page: "Opens from" status strip, three way-in cards (On my Wi-Fi, Only my devices, Anyone with the link) with the wizard steps inline instead of the dialog, and a Devices section. Same endpoints and readiness polling as today; A tunnel card's "Turn off" does exactly what today's Status "Turn off" does (writes `tunnel.enabled = false`), the value the "Reachable by link" switch shows; the QR dialog's Disconnect is unchanged. Advanced keeps today's provider readiness board with its actions (including "Make primary"), plus keep-alive and extra links. Old Devices links go to the page; the other dialog openers (sidebar button, connection menu, provisioning) open it.
12. **Info cards everywhere** [12] — no info-tone notices in Settings (HelpTip or nothing; warnings, errors and live state stay), plus a simple test that flags info-tone notices.
13. **"Esc to close" hint** [all frames] — removed; its slot hosts the pill (item 1).
14. **Role presets switch on click** [7] — preset tabs over the roles card: selecting a tab views and edits that preset without activating it; "Use this preset" activates via the existing load; `+` creates a preset copied from the viewed one. `role_set` / `roles:set` gain an optional `preset` (forwarded by the browser gateway and the bridge; the bridge writes that preset only) and preset save an optional `fromPreset`. `+` and "Use this preset" are disabled while any preset tab has unsaved edits ("Save or discard first"). Custom-role add and remove keep today's paths on every tab (remove still purges the role from every preset).

## Capabilities

### New Capabilities
- _none_

### Modified Capabilities
- `settings-panel`: header pill on existing restart signals; no Esc hint; Restart first on Server; Developer banner removed; Default model selector holds the level, follow text removed; Devices leaves the page list and redirects; window block rebased on the already-shipped `settings-window-viewport-size` (archived 2026-12-09); OpenSpec schema info callouts retoned.
- `settings-search`: plugin search entries indexed; field jump by `data-config-key`; Devices / trust entries point at Remote access.
- `dashboard-plugin-loader`: optional manifest `searchEntries` (dropped with a warning when malformed).
- `directory-settings-page`: one-line empty Agent instructions page; compact Skill atlas entry.
- `skill-atlas`: compact atlas row; legend and most-connected inside the atlas.
- `session-card-section-visibility`: preview layout, row highlight, complete example data.
- `access-grant-yolo`, `access-settings-tab`: Where picker button over today's choices; Devices merged into Remote access.
- `pi-retry-settings`: layout, units, summary line.
- `roles-settings-ui`, `model-selector`, `dashboard-roles-ownership`: row grid; preset tabs; `preset` on role writes, `fromPreset` on preset save.
- `remote-access-wizard`, `tunnel-provider`, `access-provisioning`, `sidebar-header`, `qr-code-dialog`, `url-routing`, `server-bind-host`, `trusted-networks`, `lan-knock-pairing`, `qr-device-pairing`, `settings-setup-flow`: Remote access page replaces the dialog and absorbs Devices (UI and placement only).
- `theme-system`: the Gateway call-site contrast scenario renders the Remote access way-in cards instead of the retired Gateway dialog.
- `plugin-settings-consistency`, `apple-tools-provisioning`, `browser-plugin-settings`, `context-mode-settings`, `credential-vault`, `hermes-memory-settings`, `provider-auth-ui`, `provider-overrides`, `provider-quota-surfacing`: info notices become HelpTips, warnings or muted lines; guard test.

## Impact

- Client: `App.tsx` (Remote access dialog openers and resume), `settings/SettingsPanel.tsx`, `settings-controller.ts`, `pages/ServerPage.tsx`, `pages/DefaultModelPage.tsx`, `pages/DeveloperPage.tsx`, `pages/StopAskingSection.tsx`, `pages/SessionCardsPage.tsx` + `SessionCardsPreview.tsx`, `RetrySettingsSection.tsx`, `settings/search/*`, `DirectorySettings/InstructionsPage.tsx`, `pages/RemoteAccessPage.tsx` + `DevicesPage.tsx`, `remote-access/RemoteAccessDialog.tsx` (retired), settings registry/aliases, info-notice sites.
- Plugins: `roles-plugin/src/RolesSettingsSection.tsx`, skill-atlas Skills row, `dashboard-plugin-runtime` (`manifest-validator.ts`, `settings-fields.tsx` optional `configKey` prop), `configKey` set at the plugin field call sites named in task 2.14.
- Server: `/api/plugins` payload carries `searchEntries`; `pairing/browser-gateway.ts` forwards `role_set.preset` / `role_preset_save.fromPreset`. Nothing else.
- Extension: `bridge-handlers/dispatch.ts`, `role-manager.ts` (`preset`, `fromPreset`). pi sessions need `npm run reload` after upgrade. Until a session is reloaded its old bridge ignores `preset`: an edit saved from a non-active preset tab is written to the live roles AND mirrored into the active preset (`role-manager.ts` ~302–306), while the viewed preset stays unchanged. An old bridge also ignores `fromPreset`: `+` then copies the live roles instead of the viewed preset, and has no refuse-an-existing-name rule. Both are covered by the same reload step (task 11.6).
- Tests: retired ids migrate — `roles-preset-load-*`, `roles-preset-save-new`, `default-model-follows`, `retry-cap-notice` / `retry-scope-note` / `retry-schedule-preview` / `retry-schedule-total`, Remote access dialog ids and `tests/e2e/helpers/remote-access.ts`.
- Order: `settings-window-viewport-size` already shipped (archived 2026-12-09), so nothing blocks this change; before `harden-http-auth-boundaries` and `add-voice-assistant-dashboard-plugin`.

## Discipline Skills

- `doubt-driven-review` — plugin manifest `searchEntries` field (public plugin API) and the `preset` / `fromPreset` message fields.
- `security-hardening` — manifest search entries are untrusted plugin text (length limits, plain-text rendering, exact `data-config-key` match).
