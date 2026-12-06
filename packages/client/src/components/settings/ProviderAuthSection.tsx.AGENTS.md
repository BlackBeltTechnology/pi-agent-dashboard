# ProviderAuthSection.tsx — index

The Settings → Providers **connected list** (redesigned by change: redesign-providers-settings-page). Exports `ProviderAuthSection`, `customEndpointConfigured`.

## List projection

One list of everything credentialed, merged from TWO independent fetches keyed by `(source, id)` — `auth` rows from `GET /api/provider-auth/status`, `custom` rows from `GET /api/providers`. Both sources degrade INDEPENDENTLY: a `/status` failure (`provider-auth-status-error` testid + Retry) never hides custom rows and vice versa (`providers-list-error`); a non-array body never reaches an array method; the section never throws into the ErrorBoundary and stays interactive. Rows list on `configured ?? authenticated` — an older server omitting `configured` must NOT produce an empty list (E9). `customEndpointConfigured(entry)` = apiKey non-empty AND not an UNRESOLVED `$NAME` ref (E8; the server's `apiKeyResolved` annotation on the `/api/providers` entry — present ONLY for `$`-refs — is AUTHORITATIVE when present; absent annotation → conservative `process.env` fallback, false in a browser). Badges carry KIND as a word (`provider-badge` testid): Subscription / API key / Environment / Custom endpoint — ONLY `ambient` or `source === "environment"` (and no `maskedKey`) earns Environment; stored key beats ambient. Rows render `data-testid provider-row` + `data-row-id` + `data-row-source`; a dual-registered id (OAuth + providers.json entry) renders BOTH rows (D6/F11). Catalogue-unavailable (`GET /api/provider-auth/catalogue-ready` → `{ready}` === false) renders the scoped `catalogue-unavailable-notice`, keeps the Add control, and SUPPRESSES the `providers-empty` state (D5/F7); unknown → fail open.

## Flows (D4) and writes

The section OWNS every flow: auth-code + device-code timers live in `flowsTimersRef` keyed PER PROVIDER (two flows never share a timer or failure counter — F3), state in `flows`. Flows START from the Add-provider dialog; dismissing the dialog never ends one, section unmount still does. The auth-code poll reads the RAW `/status` array (the rendered list is configured-only — F2), aborts after `POLL_MAX_CONSECUTIVE_FAILURES = 3` consecutive malformed/non-ok responses; the device-code poll deliberately keeps NO failure budget. Completion closes the dialog and funnels `handleChanged`.

`handleChanged` is the SINGLE dispatch funnel: exactly ONE `PROVIDER_AUTH_EVENT` (from `hooks/useProvidersReady.js`, zero payload) per successful write from ANY control (api-key save, custom create/edit/remove, sign-out, key removal, flow completion) + section refresh + `onCredentialsChanged` (panel `refetchCatalogue`). NEVER dispatched from `refresh` (a mount must not look like a write). Custom-endpoint writes go through `PATCH`/`DELETE /api/providers/:name` (name percent-encoded, immutable in Edit — rename is DELETE+PATCH), update the list optimistically, and schedule EXACTLY ONE health read `HEALTH_RECONCILE_DELAY_MS = 2000` after the write response (F10); pending rows show the pending pill until that read reconciles. Cross-type refusals render the TRANSLATED message via `conflictMessage` (`err.provider_auth.credential_type_conflict` + `vars.storedType`), never the raw English; a late (post-dismissal) refusal renders inline on the SECTION (`provider-flow-error`) and the provider never shows connected (X6).



## Tests

`src/__tests__/ProviderAuthSection.test.tsx` (badges E7, predicate E8 — annotated + fallback, fallback E9, projection P3, dual rows F11, funnel F9, notice F7, pill scope E17, reconcile F10, row Test probe + live pill + discard-clears-stale moved from LlmProviderCard), `.poll-budget.` (F2/F3/F4), `.corrupt-status.` (X7/X8/X9 + retry), `src/components/__tests__/ProviderAuthSection.refetch.test.tsx` (catalogue notification). See change: redesign-providers-settings-page.

OAuth badge: `subscription === false` → "Account" (`providers.badgeAccount`), else "Subscription" (absent = older server). Environment mechanism: `envVar ? from <envVar> : authLabel ?? ambient text`. See change: update-pi-core-1-0-adopt-apis.

Radius MCP offer: `finishFlow("radius")` → `fetchRadiusMcpOffer()` (`RadiusMcpOffer.tsx`, GET `/api/provider-auth/radius/mcp`); `configured:false` → inline `<RadiusMcpOffer>` above the Add control; 503/409/configured → no offer. Accept POSTs once, toasts `providers.radiusMcpDone` ({count}); refusal renders `err.provider_auth.radius_mcp_*` inline. Sign-in itself uses the generic panes. See change: add-radius-provider-login.

## streamline-first-run


`CustomEndpointRow` gains **Refresh models** (`RefreshModelsButton`, `provider-refresh-models` testid; outside edit only) → `onRefreshModels` (`refreshProviderModels`). Disabled while `refreshing` or `removePending`; sync `refreshingRef` guard (double click = one request); pill `testing` while in flight; response health → `live`; success → `onRefreshed` = `handleChanged` funnel; failure → inline `provider-refresh-error`; `mountedRef` drops a post-unmount result. i18n `providers.refreshModels` / `providers.refreshModelsHint` (en/hu/zh). Tests: `src/__tests__/ProviderAuthSection.refresh-models.test.tsx`. See change: add-provider-models-refresh.

Refresh result: `health:null` clears `live`; failed health (HTTP 200, `ok:false`) sets red `live` AND inline error. Edit disabled while `refreshing` (late result cannot land on an edited endpoint). See change: add-provider-models-refresh (PR #894 review).

`fetchCatalogueReady()` → `{ready, fallback}` (`fallback` absent on older server = false). `catalogueUnavailable = ready===false && !fallback` keeps the warning + suppresses `providers-empty`. Fallback state renders the normal empty state plus info `InlineMessage` `catalogue-fallback-notice` (i18n `providers.catalogueFallbackTitle/Body`). See change: fix-provider-catalogue-first-run (D5).

Peer probe / auto-install / `AnthropicPeerHint` removed. Anthropic subscription sign-in completion → live `claudeCompatStore.read()`; not `true` → `ClaudeCompatSignInPrompt` (never installs). Section renders `ClaudeCompatUninstallNotice`; anthropic `AuthRow` gets `onCompatSaveFailed` → `ClaudeCompatRowControl`. See change: retire-anthropic-messages-bridge.

Provider env config: `AuthRow` Edit renders `ProviderEnvFields` (`stored` = row) in a div (not a form: nested file picker); Save disabled until `draft.ready`. Rest: summary `provider-env-summary` (method + non-secret values) and one warning line `provider-env-not-ready` (`piReady===false` or `keyCheck.failed`), never a pill. `putApiKey(id, body)` → `{ok,row?}|{ok:false,failure{message,code,name}}`; refusal codes translated via `refusalMessage`; env_* with `vars.name` render next to Advanced. `saveApiKey(id, body)`: PUT row → `upsertRow`; Vertex `keyCheck` pending → re-read status 1 s x12 (`KEY_CHECK_POLL_*`), abort on unmount (`unmountAbortRef`); failed → keep pane open, return `{keyCheck:true}`; else close + `handleChanged`. See change: add-provider-env-config.

## Edit on every row (add-provider-advanced-settings)
`AuthRow`/`CustomEndpointRow` Edit opens `ProviderEditDialog` (state `editing{source,id}`); inline `provider-edit` / `custom-endpoint-edit` removed. Section keeps flows (`flows[id]` passed as Sign in again state; `finishFlow` closes the edit dialog), `saveEntry` (one `patchProviderEntry` + optimistic upsert; health reconcile for non-copies), `signOutFromDialog`, `removeKey` (a Vertex key removal also removes a Vertex-form `baseUrl` via override PUT; refusal refuses the removal). Copies (`entry.copyOf`) list without an own key, row `<base> · <name>`, badge Copy, no Refresh models / pill, warning from optional `entry.warning` (`needs_key`|`command_key`|`name_taken`). See change: add-provider-advanced-settings.

## `addOnly` (setup flow)
Prop `addOnly?: {initial: string|null; onClose}` renders ONLY the Add provider dialog (opened at the picker or a provider's pane); `onClose` fires when it closes. Used by the setup flow's "Other provider" and "Sign in and test". See change: redesign-settings-ux-and-onboarding (17.2).
