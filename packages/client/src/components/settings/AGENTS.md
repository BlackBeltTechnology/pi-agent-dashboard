# DOX — packages/client/src/components/settings

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `AccessProvisioningSection.tsx` | Settings ▸ Access: pending provisioning requests (S4/S5). → see `AccessProvisioningSection.tsx.AGENTS.md` |
| `AccessPromptsSection.tsx` | Settings ▸ Access prompt surfaces (banners, prompting toggle, YOLO card, provisioning requests, pending… → see `AccessPromptsSection.tsx.AGENTS.md` |
| `AccessSection.tsx` | Settings ▸ Access read-and-revoke view over the eight grant stores; labels `via` provision / agent-prompt /… → see `AccessSection.tsx.AGENTS.md` |
| `AgentPathGateSection.tsx` | Settings ▸ Security ▸ *Agent file access*: draft-bound `agentPathGate.enabled` checkbox (inert + reason under… → see `AgentPathGateSection.tsx.AGENTS.md` |
| `AllowedHostsSection.tsx` | Settings ▸ Security ▸ *Allowed hostnames* — the operator surface of the Host gate (design D8, change:… → see `AllowedHostsSection.tsx.AGENTS.md` |
| `CanvasTypesSettingsSection.tsx` | Canvas-type registry settings: 8 per-kind checkboxes + global/project scope switch. → see `CanvasTypesSettingsSection.tsx.AGENTS.md` |
| `ClaudeCompatControls.tsx` | Claude subscription compat UI over `claudeCompatStore`: `ClaudeCompatSignInPrompt` (inline Turn on / Not now,… → see `ClaudeCompatControls.tsx.AGENTS.md` |
| `DefaultGroupingField.tsx` | Settings ▸ Sessions ▸ Session list "Default grouping": 3-segment `role=radiogroup` (None/Status/Location),… → see `DefaultGroupingField.tsx.AGENTS.md` |
| `DiagnosticsSection.tsx` | Settings → Diagnostics. Fetches `/api/doctor`. Groups by section in fixed order, omits empty sections (no… → see `DiagnosticsSection.tsx.AGENTS.md` |
| `DisplayPrefsSection.tsx` | Chat body (Message elements, Reasoning nested chain, Tool calls, `files` slot, Advanced raw events +… → see `DisplayPrefsSection.tsx.AGENTS.md` |
| `FirstLaunchDisplayModal.tsx` | One-shot preset picker (simple / standard / everything) shown when `/api/preferences/display.global ===… → see `FirstLaunchDisplayModal.tsx.AGENTS.md` |
| `FocusNotice.tsx` | Inline notice on card-section settings surfaces while focus mode is on: focus profile outranks per-block… → see `FocusNotice.tsx.AGENTS.md` (settings-fixes-r2: sits above the rows, optional `onEditProfile`) Painted `--severity-warning-*` (live state, not info). See change: settings-hotfix. |
| `FocusSettingsSection.tsx` | Settings › Sessions › Focus: switch + `Edit Focus profile` link only (settings-fixes-r2). Exports `FocusSettingsSection`. → see `FocusSettingsSection.tsx.AGENTS.md` |
| `LazySettingsPanel.tsx` | `React.lazy` wrapper of `SettingsPanel` (type-only import of the real module). → see `LazySettingsPanel.tsx.AGENTS.md` |
| `ModelProxySection.tsx` | Settings panel section for model proxy. Exports `ModelProxySection`, `ModelProxyConfig`. → see `ModelProxySection.tsx.AGENTS.md` |
| `ModelSelector.tsx` | Variant C: grouped by provider only (no separate favorites group), per-row star toggle, capability badges… → see `ModelSelector.tsx.AGENTS.md` |
| `NetworkTrustParts.tsx` | Security ▸ Network access parts: `NetworkTrustNotices`, `PairRefusedPeer` (mode radio deleted)… → see `NetworkTrustParts.tsx.AGENTS.md` |
| `OAuthFlowView.tsx` | Generic OAuth flow body extracted from `SignInPane`: authUrl link, device code + countdown… → see `OAuthFlowView.tsx.AGENTS.md` |
| `PackageProvidersSection.tsx` | Providers page "From packages": every package provider listed; set up → model-count pill, Edit, Refresh models; not set up → "Not set up" pill + needs line + Needs setup (global entry with a method, or session entry) or host guidance (no method); warning rows offer neither; load-state notices. Needs setup / Edit mount `PackageProviderSetup`. Read-only Details dialog removed. Exports `PackageProvidersSection`. See change: package-provider-setup (earlier: package-registered-provider-loading). |
| `PackageProviderJson.tsx` | Edit-dialog JSON view of a package provider: read-only masked registration (`GET …/registration`) + credential pane (`GET …/credential`) saved as a `PUT …/credential` patch diff (masked kept, deleted env lines → `env.remove`, deleted key line → `key:null`, OAuth: variables only). Exports `PackageProviderJson`, `credentialPatch`. See change: package-provider-setup. Review: non-string key/env values or non-object env → inline error (no coercion); editor disabled while PUT+reload pending. See change: package-provider-setup (review) |
| `PackageProviderSetup.tsx` | Host of the built-in Add / Edit dialogs for ONE package provider: twin rows, owns the sign-in poll, save → `PUT …/credential`, remove → `DELETE`, start → `POST …/sign-in`; session entries use the generic key route; one `provider-auth-event` per success. Exports `PackageProviderSetup`. See change: package-provider-setup. Review: onClose guarded by mounted.current; flow-input POST throws on !ok; JSON save reloads masked credential. See change: package-provider-setup (review) |
| `package-provider-rows.ts` | Pure entry → twin `ProviderAuthStatus` row mapping (`addRows`, `editRow`, `unsetNames`, `isSetUp`, `isPackageRow`, type `PackageAuthRow` with `packageForm`/`pkg`/`suppressedReason`); explicit `pkg.entryId`, no `-api` regex. See change: package-provider-setup. Review: `PackageRowInfo.storedCredential` set for session-origin Edit rows. See change: package-provider-setup (review) |
| `PaneShell.tsx` | Titled one-pane `Dialog` (title, footer Back/`backLabel` + action, `size` sm/md)… → see `PaneShell.tsx.AGENTS.md` |
| `PiSettingsJsonEditor.tsx` | Lazy Monaco JSON editor (`language="json"`) for the whole pi `settings.json`; shared `monaco-setup` +… → see `PiSettingsJsonEditor.tsx.AGENTS.md` `settingsTheme` wraps `buildMonacoTheme` with AA line-number colour. See change: redesign-settings-ux-and-onboarding. |
| `PiSettingsJsonPane.tsx` | pi › JSON tab body: toolbar (Format · Validate · Show defaults · Copy path), frame (fills height, min 480,… → see `PiSettingsJsonPane.tsx.AGENTS.md` Frame height `max(480px, 100dvh - 520px)` so the frame ends inside the content area. See change: redesign-settings-ux-and-onboarding. |
| `PiSettingsPage.tsx` | Settings → pi → pi settings page (`activeTab:"pi-settings"`): schema-driven Form (every typed pi key,… → see `PiSettingsPage.tsx.AGENTS.md` `Banner` wraps `SettingsNotice` warning; attribution-headers text is the Updates section help; no info notices. See change: settings-hotfix. |
| `PiSettingsRows.tsx` | Rows of the pi settings page: `SettingRow` (segmented ≤3 values, select, number/text, theme select +… → see `PiSettingsRows.tsx.AGENTS.md` |
| `format-managed-value.ts` | Pure `formatManagedValue(key,value,{home,all})` → `text` / `entries` / `mirror` view for the managed pi settings block; `~` substitution, middle truncation over 60 chars (full value in `title`), JSON-text keys parsed, swapped-pairs map → mirror of the earlier key. See change: settings-fixes-r2. |
| `provider-edit-draft.ts` | Pure Edit-dialog helpers… → see `provider-edit-draft.ts.AGENTS.md` |
| `ProviderAdvancedPanes.tsx` | Presentational Advanced panes of the Edit dialog… → see `ProviderAdvancedPanes.tsx.AGENTS.md` `ReadOnlyNotice` is a muted line (`advanced-read-only`), not an info card. See change: settings-hotfix. |
| `ProviderEditDialog.tsx` | Edit dialog for EVERY provider kind (auth rows, custom endpoint, copy)… → see `ProviderEditDialog.tsx.AGENTS.md` |
| `TrustedTypesSection.tsx` | Settings ▸ Security ▸ *Trusted Types*: draft-bound select Default / Enforce / Report only / Off bound to… → see `TrustedTypesSection.tsx.AGENTS.md` |
| `pi-settings-json.ts` | Pure JSON editor helpers: `parseJsonError` (line:col), `formatJson` → see `pi-settings-json.ts.AGENTS.md` |
| `pi-settings-form.ts` | Pure form logic of the pi settings page:… → see `pi-settings-form.ts.AGENTS.md` |
| `ModelScopeEditor.tsx` | `enabledModels` editor: All/Selected switch, provider + model toggles, patterns, in-scope count, JSON… → see `ModelScopeEditor.tsx.AGENTS.md` |
| `PiLegacyCredentialsWarning.tsx` | Masked plain-text API-key warning with per-key queued Move / Remove / manual-step (Form mode only, undo until Save). See change: pi-settings-full-coverage. |
| `PiRuntimeSection.tsx` | Settings › System › pi "Pi runtime" picker: one list, one pick sets both lanes, Advanced splits, page Save bar commits (`pi-runtime` draft source), Add a pi / Remove… → see `PiRuntimeSection.tsx.AGENTS.md` |
| `PiRuntimeStatusRow.tsx` | Settings → General ALWAYS-visible READ-ONLY pi runtime summary (the conditional advisory's permanent… → see `PiRuntimeStatusRow.tsx.AGENTS.md` |
| `pi-runtime-state.ts` | Pure picker rules. `resolvePickerState(data)` → rows (Built-in first; bundled `bare-import` hidden unless pinned; one row per package dir) + `savedSpawn`/`savedModule` row keys + derived `split`. Saved pin matched by server `candidateKey`, else package dir, else a synthesised `current-<lane>` row — NEVER Built-in. `selectable` = both entries, not tooOld/missing/readOnly. `laneValue(row, lane)` → POST value (null / registry id / lane entry). `BUILTIN_KEY`. Test: `__tests__/pi-runtime-state.test.ts` (#E7, #F3). See change: pi-runtime-install-registry. |
| `PiTrustMirrorSection.tsx` | Settings → Access mirror UI: switches, effective/live rows, choices, live-query, reason legend. → see `PiTrustMirrorSection.tsx.AGENTS.md` |
| `PluginSettingsPage.tsx` | Host-owned chrome for `/settings/plugins/<id>`. Breadcrumb `plugin-page-back-to-index` (`tap-target`) ABOVE… → see `PluginSettingsPage.tsx.AGENTS.md` |
| `ProviderAddDialog.tsx` | Add-provider dialog — PRESENTATION ONLY (D4): picker + per-`flowType` panes. → see `ProviderAddDialog.tsx.AGENTS.md` |
| `ProviderEnvFields.tsx` | Settings pane for an api-key credential (Add dialog + row Edit), shipped components only. See change: add-provider-env-config. → see `ProviderEnvFields.tsx.AGENTS.md` Detecting state is a muted `role=status` line. See change: settings-hotfix. |
| `ProviderHealthPill.tsx` | Health pill for every Connected row + dialog pane; completion registers via `derivePillView`/`pillWord`. See change: add-provider-completion-test. → see `ProviderHealthPill.tsx.AGENTS.md` |
| `ProviderAuthSection.tsx` | Settings → Providers CONNECTED LIST (redesigned). Exports `ProviderAuthSection`, `customEndpointConfigured`. → see `ProviderAuthSection.tsx.AGENTS.md` Prop `packageProviderIds` hides status rows listed under From packages. See change: package-registered-provider-loading. |
| `ProviderTestControls.tsx` | Row completion-test controls: `useRowCompletionTest` (single-flight run, merges answer with server result), `TestButton` (icon-only below `sm`, name "Test <name>"), `TestResultLine`, `TestModelPicker` (inline, no dialog). See change: add-provider-completion-test. |
| `provider-completion-view.ts` | Pure view logic: `rowTestAffordance(row)` (ambient env → "Not testable here"), `completionLine`, `formatLatency`, `formatAge`. See change: add-provider-completion-test. |
| `useFollowTesting.ts` | `useFollowTesting(testing, reread)`: re-read ~1.5 s while testing, give up at 50 s (`gaveUp`); never dispatches the credential-change event. See change: add-provider-completion-test. |
| `PushNotificationsSection.tsx` | Settings ▸ Sessions ▸ Push notifications. `usePushSubscription` availability (non-ok vapid key → "Push not… → see `PushNotificationsSection.tsx.AGENTS.md` |
| `RadiusMcpOffer.tsx` | Post-sign-in "Configure Radius MCP?" inline offer (`InlineMessage`, info). → see `RadiusMcpOffer.tsx.AGENTS.md` |
| `RetrySettingsSection.tsx` | Editor for pi's OWN retry policy — ALL SEVEN fields (`retry.{enabled,maxRetries,baseDelayMs,maxAgentDelayMs}`… → see `RetrySettingsSection.tsx.AGENTS.md` |
| `RolePickNotice.tsx` | `RolePickNoticeCallout`: warning callout (icon, `role="status"`, keeps host `data-testid` + `data-kind`) for… → see `RolePickNotice.tsx.AGENTS.md` |
| `SettingsPanel.tsx` | Settings SHELL: overlay header + breadcrumb, rail, Save bar, phone list; renders `pages/<id>` modules. → see `SettingsPanel.tsx.AGENTS.md` |
| `ThemePicker.tsx` | Appearance dropdown: row-1 `HEADER_ICON_BTN` trigger (`mdiBrightness6`, testid `theme-picker-trigger`,… → see `ThemePicker.tsx.AGENTS.md` |
| `ThemeProvider.tsx` | React context provider wrapping `useTheme` hook. Exports `ThemeProvider`, `useThemeContext` (throws outside provider). Adds `StaticThemeProvider({value})`: fixed `ThemeState`, no storage/`data-theme`/CSS-var side effects (welcome specimens: the frame owns the theme). |
| `ThemeToggle.tsx` | Exports `ThemeToggle`. Segmented Light/System/Dark control (3-col grid, icon + visible label from… → see `ThemeToggle.tsx.AGENTS.md` |
| `ThinkingLevelSelector.tsx` | Thinking-level picker. Optional prop `supportedLevels` filters `THINKING_LEVELS` to supported set (canonical… → see `ThinkingLevelSelector.tsx.AGENTS.md` |
| `NodeRuntimeSection.tsx` | Settings → Developer Node family picker (mounted between `PiRuntimeSection` and `ToolsSection`). → see `NodeRuntimeSection.tsx.AGENTS.md` |
| `ToolsSection.tsx` | Settings → General → **Tools** section. One row per registered tool: status badge, source, truncated path,… → see `ToolsSection.tsx.AGENTS.md` |
| `TrustedNetworksSection.tsx` | Network trust helpers (Security & access › Devices): trusted list ops, block-event banner,… → see `TrustedNetworksSection.tsx.AGENTS.md` |
| `__tests__/AccessProvisioningSection.test.tsx` | E26 `Provisioned` + `requested for /w/app` + revoke vs agent-prompt/prompt labels; F3 no capability → listed… → see `__tests__/AccessProvisioningSection.test.tsx.AGENTS.md` |
| `__tests__/PiTrustMirrorSection.test.tsx` | #F1 live rows/legend/live-query; #F2 effective list, choice PUT. See change: mirror-dashboard-trust-to-pi, mirror-dashboard-trust-live-remote. |
| `VertexEndpointFields.tsx` | Vertex API-key Project + Region ↔ `baseUrl` (global/regional forms from… → see `VertexEndpointFields.tsx.AGENTS.md` |

| `trust-presets.ts` | Pure trust presets: `TRUST_PRESETS` copy, `presetFromConfig`, `presetToPartial`/`applyPreset` (only bindHost,… → see `trust-presets.ts.AGENTS.md` |
| `settings-config.ts` | Dashboard config types (`Config`, `AuthConfig`, …), `CONFIG_FIELD_PAGE` (top-level key → page id, new ids),… → see `settings-config.ts.AGENTS.md` |
| `settings-controller.ts` | `useSettingsController(props)`: THE draft store of the shell. → see `settings-controller.ts.AGENTS.md` |
