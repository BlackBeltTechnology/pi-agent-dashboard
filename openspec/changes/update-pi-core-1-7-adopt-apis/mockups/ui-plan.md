# UI plan — update-pi-core-1-7-adopt-apis

Live mock: `2026-11-30-pi-settings-notices/mock.tsx` — real `SettingRow` (`PiSettingsRows.tsx`) inside the page's category `<section>` classes (`PiSettingsPage.tsx:790-799`), same in both panes.

## Surfaces → tokens → states

| Surface | Tokens / source | States |
|---|---|---|
| Model and thinking: "Notices" sub-group (`role=group`, `h4` `text-[11px] font-semibold uppercase tracking-wide` `--text-secondary`) with four `notices.*` rows (replace "Cache notices", same position) | `SettingRow` bool → `Segmented` (Default (off) / On / Off); Changed chip `--tint-blue-{bg,fg,border}`; row rule `--border-primary` | unset → Default (off), no chip; stored leaf → value + chip; legacy-derived (boolean `showCacheMissNotices`, leaf absent) → value + chip; Reset → `null` leaf, materialises migration (design D2) |
| Labels | `Cache misses` / `Cache warming` / `Compaction costs` / `Reasoning drops` under the sub-heading (user decision 2026-11-30, instead of a `Notices:` prefix); hints from pi 1.7 `docs/settings.md`; derived rows append "Value from the older showCacheMissNotices setting; pi replaces it with these four on its next save." until edited | needs `piSettings.field.notices.*` / `piSettings.hint.notices.*` i18n keys (hu, zh-CN) |
| Updates and privacy: Install telemetry row | removed | — |
| Attribution info line (Updates and privacy, where the telemetry row was) | page `Banner` info classes: `--severity-info-{border,bg,fg}`, `mdiInformationOutline` | static text; accepted 2026-11-30 |

## Verification (this pass)

- Rendered dark + light, Playwright, no console / page errors; frame 3 reset script `mock-check --loops 3`: 3/3.
