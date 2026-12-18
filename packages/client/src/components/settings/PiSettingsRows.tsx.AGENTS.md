# PiSettingsRows.tsx — index

Rows of the pi settings page: `SettingRow` (segmented ≤3 values, select, number/text, theme select + Custom…), `EditorRow`, `ExtraSettingRow` (link / Edit in JSON / default-model), `Segmented`. Changed pill carries text; inline error tied via `aria-describedby`. See change: pi-settings-full-coverage.

- `choiceOptions` moved to `pi-settings-form.ts` (pure; the search index derives pi row options from it); called with localized On/Off. See change: settings-search-coverage.
