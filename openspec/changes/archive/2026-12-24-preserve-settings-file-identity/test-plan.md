# Test plan

| Id | Scenario | Where |
|---|---|---|
| E1 | Each startup writer leaves unreadable settings untouched | `packages/shared/src/__tests__/pi-settings-sync-write.test.ts` |
| E2 | Each startup writer keeps symlink and mode | same |
| E3 | The lock excludes `proper-lockfile`, is released, waits, and is taken over when stale | same |
| E4 | Strict registration throws | same |
| E5 | Cleanup keeps symlink and mode | `packages/server/src/__tests__/package-health-routes.test.ts` |
