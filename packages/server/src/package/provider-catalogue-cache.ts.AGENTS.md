# provider-catalogue-cache.ts — index

In-memory cache of most-recently-pushed provider catalogue (`providers_list` over WS). Last push wins — catalogue is machine-scoped, not per-session. Exports `setCatalogueForSession`, `getLatestCatalogue` (returns `[]` until first push), `_resetForTests`. Read by `GET /api/provider-auth/status`. See changes: replace-hardcoded-provider-lists, simplify-model-selection-channels.

Adds `isCatalogueReady()` + `invalidateCatalogue()`. The cache is explicitly invalidated when the LAST bridge disconnects — previously `latest` was only ever assigned, so a ready signal built on it lied after the first disconnect. See change: redesign-providers-settings-page (D5).

`setCatalogueForSession` IGNORES an empty `providers` array: keeps the previous snapshot, does not mark ready, logs `console.debug` once per session. The bridge pushes `[]` before it has a ModelRegistry; storing it would mask the runtime fallback. See change: fix-provider-catalogue-first-run (D2).

Per-connection catalogues (D6): `Map<sessionId, {providers, cwd?, models}>`, insertion = push order. `setCatalogueForSession(sid, providers, {cwd?, connected?})` replaces only that entry; `connected` drops entries of sessions no longer connected. `setModelsForSession(sid, models)` keeps the session's latest `models_list`. `dropCatalogueForSession(sid, remaining)` drops one entry; `remaining=[]` → `invalidateCatalogue()`. `getCatalogueReports()` merges, most recent push wins per id → `{info, sessionId, cwd?, models}`; `getLatestCatalogue()` = its `info`s. `isCatalogueReady()` = any entry held. `onCatalogueChange(listener)` fires on push/models/drop. `_resetForTests` keeps listeners. See change: package-registered-provider-loading.
