# DOX — packages/kb-plugin/src/client/specimen-entries

Welcome-tutorial specimen parts of the KB plugin (wired in `../../specimens.tsx`). One row per file.

| File | Purpose |
|------|---------|
| `fixtures.ts` | `KB_ROW_FIXTURES` (`populated`, `stale`, `indexing`, `not-indexed`, `error`, `card-populated`) + `KB_SETTINGS_FIXTURES` (`configured`), typed from `KbStats`/`KbSourcesResponse`/`KbConfigResponse`/`KbStaleSummary`. Distinct `cwd` per fixture (routes key on `cwd`). See change: add-welcome-tutorial. |
| `kb-row.tsx` | Renderer: `FolderKbSection` at 340px (`placement` from fixture). See change: add-welcome-tutorial. |
| `kb-settings.tsx` | Renderer: `KbFolderPage` in a 760px column. See change: add-welcome-tutorial. |
