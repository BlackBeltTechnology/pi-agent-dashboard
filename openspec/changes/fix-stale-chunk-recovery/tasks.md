## 1. Client
- [x] 1.1 `lib/boot/stale-chunk.ts` + tests (error matcher, cooldown-guarded reload)
- [x] 1.2 Install `vite:preloadError` recovery in `main.tsx`
- [x] 1.3 `ErrorBoundary`: chunk-error reload + "new version" fallback
- [ ] 1.4 Add i18n keys `status.newVersionAvailable`, `status.reload` to locale files

## 2. Server
- [x] 2.1 Immutable cache header for `/assets/*`
- [x] 2.2 404 for missing `/assets/*` in prod and dev not-found handlers
- [ ] 2.3 Server test for 404 + cache headers

## 3. Verify
- [ ] 3.1 Rebuild client, restart server, open tab, rebuild again, trigger lazy chunk: page reloads once and recovers
