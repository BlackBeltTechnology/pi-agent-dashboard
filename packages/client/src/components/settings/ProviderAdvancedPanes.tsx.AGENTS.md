# ProviderAdvancedPanes.tsx — index

Presentational Advanced panes of the Edit dialog: `EndpointPane` (URL + `Name: value` headers), `ModelsPane`, `ModelPane`, `JsonPane`, `PaneLink`, `ReadOnlyNotice`, `readOnlyReasonText`. Controlled; no fetch. See change: add-provider-advanced-settings.

`JsonPane` gains optional `testId` (root id, default `pane-json`; control `<base>-text`, error `<base>-error`, base default `json`) and `hint`; `readOnlyReasonText` knows `package_credential_empty`. See change: package-provider-setup.

Review: `JsonPane` takes `disabled` (transient, no read-only notice). See change: package-provider-setup (review)

`PaneLink` gains `metaTone?: "error"` (meta in `--severity-error-fg`, `data-tone="error"`); meta span carries `data-testid="<testId>-meta"`. See change: merge-provider-env-into-advanced
