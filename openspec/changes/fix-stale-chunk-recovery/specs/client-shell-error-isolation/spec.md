## ADDED Requirements

### Requirement: A stale lazy chunk SHALL trigger a guarded reload, not a blank or error screen

When a dynamic `import()` fails because a hashed chunk no longer exists (client rebuilt), the client MUST recover by reloading once. A `vite:preloadError` listener SHALL call `preventDefault()` and `location.reload()`, guarded by a `sessionStorage` timestamp so that no more than one automatic reload occurs per 30 seconds. `ErrorBoundary` SHALL apply the same detection and guard to errors it catches, and when no reload happens SHALL render a "new version available" message with a Reload button instead of the raw error text. A boundary that opts in with `fallbackForChunkErrors` and supplies its own `fallback` (lazy boundaries with a Retry card) SHALL render that fallback instead of the message, after the same one-shot guarded reload attempt.

#### Scenario: Open tab requests a chunk removed by a rebuild
- **WHEN** a lazy `import()` fails with "Failed to fetch dynamically imported module"
- **THEN** the page SHALL reload once and load the new entry bundle

#### Scenario: Chunk keeps failing after reload
- **WHEN** a chunk-load error recurs within 30 seconds of an automatic reload
- **THEN** no further automatic reload SHALL occur
- **AND** `ErrorBoundary` SHALL show the "new version available" message with a Reload button

#### Scenario: Non-chunk render error
- **WHEN** `ErrorBoundary` catches any other error
- **THEN** it SHALL show the existing render-error fallback and SHALL NOT reload
