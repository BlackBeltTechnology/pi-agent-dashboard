# package-health-routes.ts — index

`registerPackageHealthRoutes`. `GET /api/packages/health` (scan global `packages[]`). `POST /api/packages/cleanup {drop[]}`: runs under `runExclusive`, unknown source → 400 `{unknown}` before any write, `.bak` copy, atomic rewrite preserving other keys, then `invalidateAllPackageManagers()`. Empty drop → no-op, no backup. See change: add-package-health-cleanup.

`cleanup` queues as exclusive job (label `cleanup`, `holdRequestSignal`); busy 409 removed. See change: rework-addons-browse-tab.

## restore-bridges (warn-missing-plugin-bridges)

Health adds `missingBridges`. `POST /api/packages/restore-bridges` (no body, `operate`): under `runExclusive` + `withPiSettingsLock` (pi's lock; keeps symlink + file mode), backup → atomic write → `invalidateAllPackageManagers`; nothing missing → no backup, no write; invalid JSON → 500. Cleanup + restore share `rewriteSettings` (`withPiSettingsLock`). See change: preserve-settings-file-identity.
