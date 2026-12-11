# providers-api.ts — index

Fetch helper for custom-LLM-provider management. Exports `TestProviderInput`, `TestProviderResult` (discriminated union), `ProviderHealth` (`{ok,status?,error?,modelCount?,testedAt}` — credential-free cached health returned under `GET /api/providers` `health[name]`; see change surface-provider-health-in-settings), `testProvider(input)` — POST `/api/providers/test` verifying baseUrl+apiKey+api against upstream `/models` without saving; `apiKey` accepts literal, `$ENV_VAR` ref, or `"***"` (resolved server-side from saved provider).

`refreshProviderModels(name)` — POST `/api/providers/:name/refresh` (percent-encoded) → `{ok:true,health}` | `{ok:false,error}`; never throws. Tests: `src/lib/api/__tests__/providers-api-refresh.test.ts`. See change: add-provider-models-refresh.

`TestProviderInput.block?{headers,authHeader}` sent only when the block holds them. See change: add-provider-advanced-settings.

`testProviderCompletion(source, id, model?)` — POST `/api/provider-auth/test` → `{ok:true,result:ProviderTestResponse}` | `{ok:false,error}` (a failed test is HTTP 200 outcome; only 400/404/… is `ok:false`). `fetchTestModels(source, id)` — GET `/api/provider-auth/test-models?source=&id=` → `{ok:true,data:{auto,models}}` | `{ok:false,error}`. Both never throw. Re-exports `CompletionHealth`, `ProviderTestBody`, `ProviderTestModelsResponse`. Tests: `src/lib/api/__tests__/providers-api-completion.test.ts`. See change: add-provider-completion-test.
