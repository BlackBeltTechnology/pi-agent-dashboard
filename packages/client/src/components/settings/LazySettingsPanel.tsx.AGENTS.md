# LazySettingsPanel.tsx — index

`React.lazy` wrapper of `SettingsPanel` (type-only import of the real module). `Suspense` in-panel spinner (`settings-loading`); `ErrorBoundary` error state = compact centred card (warning icon, `settings.loadFailed`, `settings.loadFailedBody`, primary Retry, testid `settings-load-error`) — never a bare full-pane box — with Retry minting a fresh lazy (drops memoized rejection). Module-level lazy → one fetch per page. See change: shrink-client-entry-lazy-islands, redesign-settings-ux-and-onboarding.
