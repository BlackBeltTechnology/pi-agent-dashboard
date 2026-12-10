# DOX — packages/skill-search-settings-plugin/src/server

Files in this directory. One row per source file. See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `index.ts` | `registerPlugin(ctx)` and `registerRoutes(fastify, deps)`: `GET`/`PUT /api/plugins/skill-search-settings/config` in a rate-limited scope, each with `preHandler: networkGuard`. GET: effective values + `isDefault` flags, `corrupt`, `contextManagerInstalled` (null when unknown), `envOverride` (`PI_CONTEXT_MANAGER_SKILLS`), `picker` `{skills, scanFailed}`. PUT: validates `{enabled?, pinned?, hint?}` (400 per-key errors), 409 `conflict` on a non-object file, atomic `skills` replace. Host functions `isPiExtensionInstalled`/`getPiResources` optional: absent or rejecting never 500. |
| `config-io.ts` | Fixed path `configPath()` = `~/.pi/dashboard/context_manager.json`. `readFileState` (missing/ok/corrupt), `effectiveOf`, `writeSkills`: replaces only `skills`, keeps other top-level keys, pid+random temp file + rename, throws `ConflictError` for a corrupt file (bytes untouched). |
| `picker.ts` | `pickerSkills(PiResourcesResult)`: global skills + packages with `scope !== "local"` (never project skills), de-duplicated; names failing pi's rules `valid: false` with reason code. |
| `__tests__/routes.test.ts` | GET/PUT via fastify `inject` (E51-E59, X2, X3): merge-write, created file, corrupt 409, path/cwd rejected, name validation matrix, omitted key removed, guard 403, picker scope, env override, degraded host functions, concurrent PUTs. |
