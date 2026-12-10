# ProviderAuthSection.tsx — index

Settings → Providers CONNECTED LIST (redesigned). Exports `ProviderAuthSection`, `customEndpointConfigured`. → see `ProviderAuthSection.tsx.AGENTS.md` Warning notice (`legacy-provider-rename-notice`) from `GET /api/provider-auth/legacy-provider-ids` naming locations, pi's fallback/prompt-cache consequence and the fix; absent/failed → no notice. See change: update-pi-core-1-1-adopt-apis. (10.2) Rows are kit `ItemRow`s (meta line starts with `provider-badge`, Edit action, ⋮ Copy details / Remove / Sign Out → `ConfirmDialog` testid `provider-remove-confirm`, issue #1216). Props `addRequest` (page header opens the picker), `inlineAdd`, `onOpenModelProxy`; `addOnly` stays the setup entry. Test helper `src/__tests__/provider-row-actions.ts`. See change: redesign-settings-ux-and-onboarding.

Subscription/auth row status is a `SettingsStatusPill tone="success"` ("Connected"), not a bare green span. See change: redesign-settings-ux-and-onboarding.

Prop `packageProviderIds`: status rows with those ids are not listed as Connected (they list under From packages). See change: package-registered-provider-loading. Tour anchors: providers-list. Attribute only (list: `packages/welcome/src/tour-anchors.ts`, lint test). See change: add-welcome-tutorial.
