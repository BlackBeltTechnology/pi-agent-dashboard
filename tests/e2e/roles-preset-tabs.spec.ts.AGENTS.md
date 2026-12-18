# roles-preset-tabs.spec.ts — index

L3 Roles preset tabs (settings-hotfix item 14, #R16): edit on a non-active tab writes only that preset; in-use dot, live roles and `activePreset` stay; `+` / "Use this preset" wait while unsaved. See change: settings-hotfix.

extract-roles-from-core (P8): the session only supplies the model catalogue; the PB Save is asserted as ONE `POST /api/plugins/roles/batch` with `preset: PB` (session-less write).
