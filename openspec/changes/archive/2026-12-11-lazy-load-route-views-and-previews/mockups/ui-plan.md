# UI Plan — `lazy-load-route-views-and-previews`

Per-change surface → token → state contract (all tokens from `packages/client/src/index.css` and `ui-contract.md`, no raw hex).

| Surface | State | Tokens | Notes |
|---|---|---|---|
| Route lazy boundary (`OpenSpecBoardView`, `ArchiveBrowserView`, `SpecsBrowserView`, `FolderEditorView`) | Loading (`Suspense`) | `--bg-primary`, `--bg-secondary`, `--bg-surface`, `--border-secondary`, `--text-tertiary` | Content-shaped `Skeleton` columns/rows (`@blackbelt-technology/pi-dashboard-client-utils`) with `role="status"` label; honors `prefers-reduced-motion`. |
| Route lazy boundary | Chunk load error (`ErrorBoundary`) | `--bg-secondary`, `--border-secondary`, `--severity-warning-fg`, `--text-primary`, `--text-secondary`, `--accent-solid` | Matches `LazySettingsPanel.tsx` retry card (`role="alert"`, min-h 36px `Retry` button, fresh `React.lazy` on retry). |
| `EditorPane` / specialized previewer lazy boundary (`viewer-registry.tsx`) | Loading (`Suspense`) | `--bg-primary`, `--bg-surface`, `--text-tertiary` | Centered in-pane status indicator + content-shaped `Skeleton` without collapsing tab bar or split chrome. |
| `EditorPane` / specialized previewer lazy boundary | Chunk load error (`ErrorBoundary`) | `--bg-secondary`, `--border-secondary`, `--severity-warning-fg`, `--text-primary`, `--text-secondary`, `--accent-solid` | Scoped to active tab body only; other tabs and chat remain interactive. |
