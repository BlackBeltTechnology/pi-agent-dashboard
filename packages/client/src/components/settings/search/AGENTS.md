# DOX — packages/client/src/components/settings/search

Files in this directory. One row per source file. See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2).

| File | Purpose |
|------|---------|
| `changed-keys.ts` | `changedSearchKeys(draft, saved)`: indexed config keys whose draft value differs → result row changed dot. |
| `field-jump.ts` | DOM jump: `locateField` (data-testid, else Row `role=group` aria-label), `jumpToField` (opens collapsed `settings-advanced` by click, scrolls, pulses), `pulseElement` (`data-flash="true"` + accent outline + `motion-safe:animate-pulse`, removed after `PULSE_MS` 3 s). Opens any collapsed Advanced block when the field is not found (index `advanced` flag not required; tunnel row sits in Advanced while remote access is off). See change: redesign-settings-ux-and-onboarding. `FieldTarget.configKey` → exact `data-config-key` compare (no selector from key). See change: settings-hotfix. |
| `search-pages.ts` | `settingsSearchPages(railModel)` (Get started + rail items + add-on pages, runtime) / `folderSearchPages(pages, pathOf)` (Folder settings = five pages). Page list limits what search can find. |
| `SearchGuardDialog.tsx` | Alertdialog `search-guard`: "Save your changes on <Page> first?" / "<n> change(s) on <Page> … not saved yet."; Stay / Discard (that page's draft only) / Save and go. Shown by `SettingsPanel.pickHit` when the open page is dirty and the result is on another page. See change: redesign-settings-ux-and-onboarding (19.44). |
| `settings-index-data.ts` | `SEARCH_ENTRIES`: static field index (id = field data-testid, page, section, label, help text, config key, keywords) + Get started steps; `embeddedSearchEntries(embeds)` adds one hit per embedded plugin section at runtime (no plugin named). See change: settings-plugin-page-placement-seam `pluginSearchEntries(rows, pageKeyOf)` merges manifest entries of loaded+enabled plugins (plain text). See change: settings-hotfix. |
| `settings-search.ts` | `searchSettings(query, pages, opts, entries)`: every word must match; label > key segment > exact keyword > help text; cap 12 (`SEARCH_RESULT_CAP`); ties keep index order. `SearchHit`, `SearchPage`, `FieldTarget`. Setup hits open `/?setup=<step>` (start-page setup flow must read it). Plugin entries (`plugin-` id) get a field target only with a `configKey`. See change: settings-hotfix. |
| `use-field-jump.ts` | `useFieldJump(jump, activeKey, done)`: runs a pending jump once its page is open; retries every 50 ms up to 3 s (lazy pages). |
