# LazySettingsPanel.tsx — index

`React.lazy` wrapper of `SettingsPanel` (type-only import of the real module). `Suspense` in-panel spinner (`settings-loading`); `ErrorBoundary` error state (`settings-load-error`) with Retry that mints a fresh lazy (drops memoized rejection). Module-level lazy → one fetch per page. See change: shrink-client-entry-lazy-islands.
