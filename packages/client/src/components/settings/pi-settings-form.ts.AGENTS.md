# pi-settings-form.ts — index

Pure form logic of the pi settings page: `toForm`/`parseField`/`fieldError`/`changedFieldErrors`/`buildFormPatch` (`""` = unset), `EXTRA_ROWS` (link/JSON-only keys), `DASHBOARD_MANAGED_KEYS`. See change: pi-settings-full-coverage. `toForm` shows a stored "disabled" (trim, case-insensitive) on `disabledLiteral` keys as `0`; `extensionChangelogVersions` managed (pi-written). See change: update-pi-core-1-5-adopt-apis. `toForm` reads through `migrateLegacyNotices` (legacy-derived `notices.*` leaf counts as set); `buildFormPatch` unchanged. See change: update-pi-core-1-7-adopt-apis. Default-model link row → `default-model`, "Open in Models". See change: redesign-settings-ux-and-onboarding.

- `choiceOptions(def, on = "On", off = "Off")`: option values + labels of a bool / enum / mixed def; shared by `PiSettingsRows` and `search/settings-index-data.ts` (`piSettingsEntries`). See change: settings-search-coverage.
