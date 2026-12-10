# DOX — packages/server/src/routes/welcome-shots-routes.ts

Sidecar of `welcome-shots-routes.ts` (pull-only).

| File | Purpose |
|------|---------|
| `welcome-shots-routes.ts` | `registerWelcomeShotsRoutes(fastify,{networkGuard,port,mintLocalProofCode?,dirs?,timeoutMs?})`. Passes `mintLocalProofCode` (server `LocalProofCodeStore.mint`) as a THUNK; `refreshWelcomeShots` calls it once per spawn, after busy / not-installed / runner-missing checks (refused call mints nothing). Code → child env, never argv or reply. `POST /api/welcome-shots/refresh {lang?}` → `{success,data:WelcomeShotsRefreshResult}`; `POST /api/welcome-shots/reset` → `{success,data:WelcomeShotsResetResult}`. `lang` validated against `HOME_MARKER_LANGS` (400 otherwise; never reaches the child). User-actionable outcomes are `200` + `data.ok=false` + `code`. Both `operate` tier (`shared/route-tiers.ts`), MCP denylist (UI-only), road family `workspace` (`welcome-shots`). Work in `welcome/shot-refresh.ts`. Tests: `__tests__/welcome-shots-routes.test.ts` (validation, guard first, passthrough, mint per refresh via env, refused call mints nothing, `auth-refused`). See change: add-welcome-tutorial (review B1). |
