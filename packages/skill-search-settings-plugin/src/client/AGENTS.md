# DOX — packages/skill-search-settings-plugin/src/client

Files in this directory. One row per source file. See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `index.tsx` | Client entry barrel: exports the i18n `catalog` only (the section component is a lazy `module` claim). |
| `SkillSearchSettings.tsx` | `settings-section` claim component `SkillSearchSettings` (Settings ▸ Library embed). Thin wrapper owning its own `<Suspense>` around the lazily imported form so the form stays out of the cold index chunk. |
| `SkillSearchForm.tsx` | The section: `ToggleField` `skills.enabled`, `ToggleField` `skills.hint`, `FieldShell` `skills.pinned` with the picker, notices via `SettingsNotice` (not installed, env override, corrupt, scope). Draft buffered; commits as one PUT through the host Save bar (`useSettingsDraftSource`, id `plugin:skill-search-settings`); a missing key = DEFAULT pill, reset per field. Hint and picker disabled while the feature is off; everything disabled when the file is corrupt. |
| `PinnedPicker.tsx` | WAI-ARIA APG combobox + listbox over removable chips. Offers global-scope skills with descriptions (invalid names listed disabled with the reason), accepts a typed free name (project skill), validates on Enter/blur (never per keystroke), max 50 chips, `data-testid` `ssk-*`. |
| `skills-api.ts` | REST client (`getConfig`, `putConfig`) and `toView()` adapter from the server GET shape to the view model (`skills` = keys present in the file). |
