# DOX — packages/codegraph-plugin/src/client

Files in this directory. One row per file. See change: add-codegraph-code-plane.

| File | Purpose |
|------|---------|
| `CodegraphFolderClaim.tsx` | `shell-overlay-route` claim `/folder/:encodedCwd/codegraph` (lazy `module`). Host-decoded `cwd` → `CodegraphFolderPanel`; empty cwd → `role=alert`. |
| `CodegraphFolderPanel.tsx` | Folder dialog body. PER-WORKTREE only: status strip, ONE-LINE binary outcome + `Manage in Settings →` (real `<a>`), index detail / job progress, error `role=alert`, guidance, footer actions (Initialize / Sync now / Force reindex, `aria-live` settled word). No ladder, no install action. No binary → index section REPLACED by blocker; actions disabled. Own back button (flush dialog has no ✕). |
| `CodegraphFolderSection.tsx` | `sidebar-folder-section` + `worktree-card-section` row. One component, two placements. `SlotPill` accent `teal`, glyph `mdiGraphOutline`. State from `deriveRowState`. ONE action: sidebar = folder-menu item `codegraph-sync`; card = sibling button outside pill `role=button`. `not-installed` action only NAVIGATES to settings. |
| `CodegraphSettingsClaim.tsx` | `settings-section` claim (lazy `module`). Renders `CodegraphSettingsPanel`. |
| `CodegraphSettingsPanel.tsx` | GLOBAL section. 4-rung ladder (override / PATH / npm prefix / none), active rung = word + `aria-current`, resolved path, version, skipped candidates, Install / Reinstall, Re-probe, `aria-live` outcome, typed install failure `role=alert`. No per-worktree state. |
| `codegraph-api.ts` | REST client. Global: `fetchCodegraphBinary({refresh})`, `installCodegraph`. Folder: `fetchCodegraphStatus`, `startCodegraphJob`. `CodegraphApiError{status,code,detail,retryAfterMs}`. `CODEGRAPH_SETTINGS_PATH`, `codegraphFolderUrl` (runtime base64url codec). Content-type guard. |
| `codegraph-store.ts` | Module stores. `BinaryStore` singleton (probe, `reprobe`, `install`) + per-cwd `StatusStore` (fetch, 1s poll while indexing, `MAX_POLL_MISSES`, denied, `run(kind)` guard). StatusStore refetches when binary `available` flips → install converges both surfaces without reload. `resetCodegraphStores` for tests. |
| `index.tsx` | Client barrel. Exports `catalog` + eager `CodegraphFolderSection` ONLY (lazy claims must not be exported). |
| `row-state.ts` | Pure. `deriveRowState` (denied > not-installed > loading > missing > error > indexing > not-indexed > stale > fresh; initialized-but-not-ready = not-indexed). `actionFor` → job / settings / none. |
| `useCodegraphBinary.ts` | Hook over `BinaryStore` (host-global). |
| `useCodegraphStats.ts` | Hook over per-cwd `StatusStore` (per-worktree; no binary facts). Mirrors `useKbStats`. |
| `__tests__/codegraph-api.test.ts` | URL shapes per scope (binary calls carry no cwd), typed errors, HTML-body guard, urls. |
| `__tests__/row-state.test.ts` | Two-axis ordering, interrupted build, action table (install never a folder action). |
| `__tests__/surfaces.test.tsx` | Component tests, routed fake server. Global panel: ladder/path/version/install/re-probe, NO per-worktree state. Folder panel: ladder + install ABSENT, blocker, disabled actions, deep link. Row: states, menu item, card button, not-installed navigates. F4 convergence. |
| `__tests__/useCodegraphStats.test.tsx` | Fetch sharing, poll start/stop, miss tolerance, denied, run guard, action error, inert null cwd, binary-flip refetch; binary hook probe-once / re-probe / install ok+failure. |
