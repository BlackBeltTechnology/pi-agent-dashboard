# DOX — packages/client/src/lib/home

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `home-bridge.ts` | Home-frame bridge dispatcher. `createHomeBridge({dir, selfEncodedCwd, tier, getFrameWindow, post, handlers, log?})` → `handleMessage({source, data})`. Gates in order: `event.source === frame window` → envelope/version/schema (`parseHomeFrameMessage`) → tier (`homeVerbAccess`) → per-verb confinement (route allowlist, spawn cwd, asset path). Rejections are silent to the frame; logged once per (dir, reason), module-level dedupe. `asset` replies `assetResult` with a transferred `ArrayBuffer` (size cap re-checked). Other-tier `spawn` → `confirmSpawn`, cwd pinned to the marker dir. `resetHomeBridgeLog()` test seam. See change: add-welcome-tutorial. `refreshShots(reset)` handler (payload `{reset:true}` = restore shipped). |
| `home-status.ts` | `buildHomeStatus(source)` builds the first-party `status` snapshot field by field from an `unknown` source (explicit allowlist, never spreads); drops URL/path-like ids, caps lists. `modelFamily(provider,id)` (vendor family for "review family ≠ coding family"), `rolesFromRows(rows)` (`/api/roles` live rows → role → `ref[:level]`). See change: add-welcome-tutorial. |
| `home-theme.ts` | `readHomeTheme()` → `{mode, name, vars}` from `<html data-theme>`, `dashboard:theme-name`, computed `CSS_VAR_KEYS` only. `THEME_MUTATION_ATTRIBUTES` for the live observer. See change: add-welcome-tutorial. |
| `welcome-shots-notice.ts` | `describeRefreshResult(t, r)` / `describeResetResult(t, r)`: one translated sentence per screenshot refresh/reset outcome (ok counts, no-driver with install hint, auth-refused, busy, runner-missing, timeout, failed). Keys `homeFrame.shots.*` (hu/zh-CN in core catalogs). See change: add-welcome-tutorial. |
