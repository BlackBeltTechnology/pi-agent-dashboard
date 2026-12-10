# provider-override-routes.ts — index

`GET`/`PUT /api/provider-overrides/:provider` on `models.json`. Exports `registerProviderOverrideRoutes(fastify, {networkGuard, piGateway, port})`, `parseRawBlockBody(raw, prefix)` (size check on raw bytes then JSON.parse; reusable). Scoped child plugin with raw-buffer JSON parser (so `__proto__` reaches `prototype_key`). 409 `owned_by_providers_json` / `set_by_extension` (catalogue `modelsSetByExtension`), 404 unknown. After PUT: `refreshModelRegistry()` + `credentials_updated` (no `refreshProviders`). Logs `[provider-overrides] put provider outcome code`, no values. See change: add-provider-advanced-settings.

Package providers (`packageProviderIds.all()`: loader-owned + session-reported) are extension-set: `scope()` builds the registry (`getBuiltinProviderIds`) then accepts them before the 404; GET `writable:false` `set_by_extension`, PUT 409, `models.json` untouched. Test #E28. See change: package-registered-provider-loading (D6).


Completion test (D6): after a successful `PUT`, `invalidateCopiesOf(provider)` + `scheduleCompletionTest` of `auth:<provider>` and `auth:<provider>-api`; refused writes do neither. Test: `__tests__/provider-override-completion.test.ts`. See change: add-provider-completion-test.
