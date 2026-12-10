## Why

After a client rebuild or server restart, hashed chunk names change. An already-open browser tab or Electron window then fails its next lazy `import()` with "Failed to fetch dynamically imported module", showing a red render error or a white screen until the user force-reloads. The server also answered missing `/assets/*` requests with the SPA `index.html` (wrong MIME for a JS module) and set no long-cache policy on hashed assets.

## What Changes

- Client: `vite:preloadError` handler performs one guarded reload (30s sessionStorage cooldown, no reload loop).
- Client: `ErrorBoundary` detects chunk-load errors, triggers the same guarded reload, and otherwise shows a "new version available – Reload" fallback instead of the raw error.
- Server: `/assets/*` served with `Cache-Control: public, max-age=31536000, immutable`.
- Server: a missing `/assets/*` path returns a real 404 (never the SPA shell), in production and dev fallback.
- Out of scope: retaining previous build assets across rebuilds; Electron-specific reload path audit.

## Impact

- Specs: `client-shell-error-isolation`, `optional-static-serving`.
- Code: `packages/client/src/lib/boot/stale-chunk.ts`, `main.tsx`, `components/primitives/ErrorBoundary.tsx`, `packages/server/src/server.ts`.
- Compatibility/rollback: no data or protocol change; revert the commit. Tabs running pre-change code need one manual reload.

## Discipline Skills

None apply (no auth/untrusted input, no latency budget, no new endpoint, no irreversible step).
