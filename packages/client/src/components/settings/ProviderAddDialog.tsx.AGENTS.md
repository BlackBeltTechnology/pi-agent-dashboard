# ProviderAddDialog.tsx — index

Add-provider dialog — PRESENTATION ONLY (D4): picker + per-`flowType` panes. → see `ProviderAddDialog.tsx.AGENTS.md` (10.2) Submit button reads "Test & save" (`providers.testAndSave`). See change: redesign-settings-ux-and-onboarding.

Package twin rows: `buildPickerEntries` honours a row's `suppressedReason`; `ProviderPane` sends `api_key` rows with `packageForm:"prompts"` to `SignInPane` (body `providers.packagePromptsBody`); `ApiKeyPane` passes `packageEnv {mode:"key",inputs}` + `entryId` to `ProviderEnvFields` for package rows (not generic/session ones); `hideCustomEndpoint` prop drops the pinned Custom endpoint entry. See change: package-provider-setup.
