# Design: add-provider-completion-test

## Context

See proposal.md (Why). Current state that shapes the approach:

- Model runtime: `getModelRegistry()` is lazy; `initModelRegistry()` publishes `cachedRegistry` before
  `loadBlocks()` / package reconcile finish and fires an un-awaited `discover()`
  (`packages/server/src/model-proxy/registry-singleton.ts:110-143`); `refreshModelRegistry()` is a no-op before
  init and not coalesced (`:151-154`); `InternalRegistry.refresh()` / `loadBlocks()` reset state before awaiting
  (`packages/server/src/model-proxy/internal-registry.ts:348-372`); runtime unavailability is memoized
  (`packages/server/src/model-proxy/server-model-runtime.ts:144`). `getStreamSimpleFn()` forwards only
  `headers`, `maxTokens`, `temperature`, `signal` (`registry-singleton.ts:199-236`) and is also the path server
  plugins reach with their whole opts object (`packages/server/src/server.ts:4955-4968`).
- Credential view: `auth.json` + custom/package/block creds only (`internal-registry.ts:425-428`, `:1018-1024`);
  env / ambient credentials are excluded on purpose (proxy `/v1/models` invariant), so every model of an
  env-only provider is annotated `no-credential` (`:485-499`). `getApiKeyAndHeaders` returns only
  `model.headers` (`packages/server/src/model-proxy/internal-auth-storage.ts:112-125`); the runtime merges
  block / copy headers and refreshed OAuth tokens internally (`node_modules/@earendil-works/pi-coding-agent/dist/core/model-runtime.js:463-494`).
  Custom entries sharing a built-in id are not projected (`internal-registry.ts:979-981`) and dedupe behind
  built-ins (`:617-623`); non-copy custom `block.headers`/`authHeader` are not projected (`:996-1006`); missing
  OAuth capability shows only in `getMissingOAuthProviders()` (`:344`).
- pi-ai request options (`node_modules/@earendil-works/pi-ai/dist/types.d.ts:48-108`): `apiKey` (overrides a
  stored credential, `pi-ai/dist/auth/resolve.js:16-30`), `fetch` (does not cover WebSocket transports),
  `onResponse`, `timeoutMs`, `maxRetries`. `openai-codex-responses` defaults to a WebSocket transport with
  internal retry / SSE fallback (`pi-ai/dist/api/openai-codex-responses.js:195-253`); `bedrock-converse-stream`
  ignores `fetch`, `maxRetries`, `timeoutMs` (`pi-ai/dist/api/bedrock-converse-stream.js:126-195`). Passing
  `reasoning` with a tiny `maxTokens` yields an invalid Anthropic thinking budget (`pi-ai/dist/api/simple-options.js:61-86`).
- Row ids: `<id>-api` siblings map back via `resolveAuthJsonKey()` (`packages/server/src/auth/provider-auth-storage.ts:784`);
  one `auth.json` id holds one credential type (`:318-327`). Status rows may come from a bridge catalogue
  (`:744-753`), so an `envVar` named there may be unset in the server's environment; environment rows may carry
  only an `authLabel` (`:624-631`).
- Write sites: OAuth completion `packages/server/src/auth/provider-auth-adapter.ts:528-533`; api-key PUT and
  removal end in `notifyBridges()` (`packages/server/src/routes/provider-auth-routes.ts:188-197`, `:411-448`,
  `:514`); custom endpoints `packages/server/src/routes/provider-routes.ts:470-476`, `:645-654`, `:723-729`;
  overrides await their refresh (`packages/server/src/routes/provider-override-routes.ts:121-158`).
  `ProviderAuthRouteDeps` (`provider-auth-routes.ts:75-105`) has no `networkGuard` today.
- Egress: the probe vets through `vetProbeTarget` → `resolveAndVet` (`packages/server/src/package/provider-probe.ts:218-231`;
  `resolveAndVet` in `packages/server/src/push/push-transports/webhook-url.ts`) and never follows redirects.
  Scrubbing: `redactErrorText(text, apiKey)` (`provider-probe.ts:340`, private, one secret).
- Probe health cache is trimmed to custom names (`provider-routes.ts:475`, `:653`); route tiers list every
  `/api/*` route (`packages/shared/src/route-tiers.ts`).

## Goals / Non-Goals

**Goals:** one server module (`model-proxy/completion-test.ts`) owning target resolution, the egress allowlist,
stage 0, model pick, the guarded call, outcome mapping, flight/queue/limits, supersede and its cache.

**Non-Goals:** env/ambient creds in the runtime or proxy; projecting custom endpoints' own headers; testing
id-colliding custom entries; testing adapters whose requests the dashboard cannot vet; the Claude-compat switch
(session-side prompt rewrite); the Vertex key check (kept; both run); the unsaved-form `/models` probe.

## Decisions

### D1 — Egress allowlist: a credential goes only to a host the dashboard can vet (durable)

Context: the test sends real credentials; pi-ai's `fetch` hook misses WebSocket transports and some adapters,
and a saved Base URL can point anywhere.
Choice: a test call is allowed only when one of these holds, else `not-testable` with the reason:
(a) **default host** — a built-in provider whose effective Base URL equals its built-in catalogue default (no
override, not a copy) and whose adapter is not `bedrock-converse-stream`; `openai-codex-responses` is forced to
`transport: "sse"`. (b) **vetted URL** — any other Base URL (custom endpoint, copy, override) whose adapter is in
`VETTED_FETCH_APIS` (adapters verified to send every request through `options.fetch` over HTTP; the task-1.1
spike fixes the list, starting from `openai-completions`, `openai-responses`, `anthropic-messages`,
`google-generative-ai`; spike-confirmed, the SDK client of each is built with `options.fetch` and issues no
request outside it) — then every request goes through `guardedFetch`. Spike exclusions (not added): `google-vertex`
(ADC credential flow through google-auth-library, outside `fetch`), `azure-openai-responses` (host is a per-resource
setting outside the catalogue), `mistral-conversations`, `pi-messages` (no `onResponse`; unneeded today). A copy authenticating with its base
provider's key at its own Base URL is a pairing its configuration made, so it is allowed under (b).
`guardedFetch` runs `vetProbeTarget` on each request URL at send time, uses `redirect: "manual"` and itself
fails on any 3xx ("redirect refused"), records the last HTTP status, and records every outgoing header value
and URL query value as secrets for scrubbing.
Rejected: (a) vetting only the saved Base URL once — misses redirects and late URL swaps; (b) testing every
adapter — WebSocket / Bedrock paths bypass any guard; (c) raw per-API HTTP like the probe — re-implements OAuth
refresh and dialects.
Trade-off: an OAuth token refresh inside the runtime uses its own fetch to the provider's OAuth endpoint — the
same path sessions and the model proxy already use; the test adds no new refresh target.

### D2 — Private test stream function (durable)

Context: `getStreamSimpleFn()` is reachable by server plugins with arbitrary opts.
Choice: a new `getTestStreamFn()` in `registry-singleton.ts`, imported only by `completion-test.ts`, forwards
`fetch`, `onResponse`, `maxRetries: 0`, `timeoutMs`, `transport`, `signal`, `headers`, `maxTokens` and, for env
rows only, `apiKey`. `getStreamSimpleFn()` is unchanged.
Rejected: widening `getStreamSimpleFn()` — would let a plugin pass a `fetch` that sees resolved credentials.
Spike (task 1.1, done): confirm `ModelRuntime.streamSimple` passes these options through; anything dropped narrows
`VETTED_FETCH_APIS` or turns the affected rows `not-testable` before apply.
Findings: `streamSimple` → `prepareRequest` spreads every caller option except `transformHeaders` into the provider
call (`apiKey` = `options.apiKey ?? resolved auth`; an explicit `apiKey` takes `resolveProviderAuth`'s override
branch, ahead of any stored credential), so `fetch`, `onResponse`, `maxRetries`, `timeoutMs`, `transport` and
`signal` reach pi-ai unchanged; pi-ai `buildBaseOptions` forwards them to the adapters. Nothing is dropped, so the
list below stands. `onResponse` fires on error responses (via `retryProviderRequest`) and on success for
`anthropic-messages`, `openai-codex-responses` and Azure; it is a fallback only, `guardedFetch`'s status wins.
`maxRetries: 0` is honoured by every vetted adapter (SDK `maxRetries: 0` + `retryProviderRequest`; codex uses
`maxRetries ?? default`, so an explicit 0 holds). `google-generative-ai` ignores `timeoutMs` — the 15 s
`AbortSignal` bounds it.

### D3 — Target resolution and stage 0 (no token spent)

Request `{ source: "auth" | "custom", id, model? }`. Auth targets: a configured status row; runtime provider =
`resolveAuthJsonKey(id)`; kind from the row. Custom targets: a configured `providers.json` entry (non-empty key,
resolved `$NAME`), copies included. In order:
1. not a "Connected" row → 404;
2. `not-testable`: ambient row; environment row without `envVar`; `envVar` unset in the server's environment
   (never falls back to another credential); stored `api_key` without `key`; command-sourced key; adapter /
   host outside the D1 allowlist; runtime unavailable;
3. `not-usable`: a custom id that equals a built-in or `auth.json` id, or an auth id that equals a
   `providers.json` name (either direction); non-copy custom entry with `block.headers`/`authHeader`; an OAuth
   row whose provider is in `getMissingOAuthProviders()`; no candidate model;
4. registry not idle within the bound (manual 15 s, automatic 30 s) → `pending` (never cached; an automatic
   test retries once after the pending refresh completes).
Candidates: env rows — the provider's catalogue models whose only exclusion is `no-credential`; other rows —
routable models per `getAllAnnotated()`; auth targets never pick custom-discovered models.

### D4 — Pass = stream reached `done`, stopReason ∉ {error, aborted} (durable)

Context: reasoning models given a tiny budget return empty text with `stopReason: "length"`.
Choice: transport-level completion; text is never inspected, returned, stored or logged.
Rejected: "non-empty text" (false reds); a larger budget (quota); `reasoning` (invalid Anthropic budget).
Request: one fixed short prompt, `maxTokens: 16`, `maxRetries: 0`, `timeoutMs: 15000`, 15 s `AbortSignal`.
Mapping by `guardedFetch`'s last status when ≥ 400: 401/403 → `auth-rejected`, 404 → `model-unavailable`,
429 → `rate-limited`, else `failed`; 3xx → `failed` ("redirect refused"); refused target → `failed` ("target
refused"); otherwise (no status, or 2xx then a stream error): abort → `timeout`, unknown-model message →
`model-unavailable`, else `failed`. Default-host calls (no `guardedFetch`) use `onResponse` for the status.
Error text → `redactErrorText(text, secrets[])` (exported; secrets = env key + everything `guardedFetch`
recorded) → 500-char cap.

### D5 — Model pick and picker data

Explicit `model` (must be a candidate, else 400) → role-mapped candidate (`@fast` first, then
`parseRoleConfig` order) → cheapest candidate text model by `cost.input + cost.output`, stable on catalogue
order; on custom endpoints ids matching `/embed|rerank|whisper|tts|dall-e|moderation/i` are skipped
(`packages/server/src/model-proxy/custom-provider-discovery.ts:67-69`). `GET /api/provider-auth/test-models?source=&id=`
→ `{ auto: { model, why }, models }`; `{ auto: null, models: [] }` for rows stage 0 cannot test.

### D6 — Triggers and readiness (durable)

Context: writes fire un-awaited refreshes; concurrent `refresh()` runs observe each other's reset state; init
publishes a half-built registry.
Choice: `refreshModelRegistry()` coalesces (one run at a time; a call during a run queues exactly one more and
receives that queued run's promise). The test awaits a new `registryIdle()` = init fully done (blocks, packages,
initial discover) and no refresh running or queued; other callers' latency is unchanged (init discover is not put
in the refresh queue). `scheduleCompletionTest(targets)` marks targets `testing` synchronously before the
triggering response: OAuth completion marks the OAuth row (row id = provider id) before `finish("complete")`;
the api-key PUT marks the key row and returns its row decorated with `testing`. Targets per write: sign-in →
that OAuth row; key save → that key row; override save → every row of that provider; custom single write → that
entry; whole-map write → added or changed entries (removed names pruned). A provider with no "Connected" row →
nothing. Never awaited by the response.

### D7 — Flight, queue, limits, supersede

`seq` per target bumps on every write/removal touching it. Flight key = target + model + seq: a same-key joiner
shares the promise; a test after a new write never joins a test with the old credential. One queued manual
request per target for another model (waits ≤ 15 s, else `busy`); a further one → `busy`. Automatic tests never
answer `busy`: they replace a queued manual request. Cooldown: a manual request for target + model whose last
test ended < 10 s ago returns it with `cached: true`. Limits: at most 2 tests run server-wide; at most 6 manual
tests per target per minute (else `busy`). A result is stored only if its seq is current; `testing` is cleared
when a test ends however it ends. Removal / sign-out drops the target's result; a base provider's key change,
key removal or override save drops the results of all its copies.

### D8 — Own cache, display precedence, client follow-up

Cache `Map<"auth:<id>" | "custom:<name>", { ok, outcome, provider, model?, latencyMs?, status?, error?, reason?,
testedAt }>`; `testing: Set<key>`. Answers may add `cached: true`; `busy` answers are `{ ok: false, outcome:
"busy", provider, testedAt }` and are not cached. Status rows gain optional `completion` / `testing`;
`GET /api/providers` gains sibling `completion` / `testing` maps for custom names; its probe `health` is
untouched. Custom-row pill: completion result unless `not-usable` / `not-testable` (probe pill stays, reason
beneath). Client: while either read reports `testing`, re-read both every ~1.5 s for at most 50 s without
dispatching the credential-change event; at the bound show the last finished result (or "Not tested").
A Vertex key row shows the completion pill; its existing key-check notice is unchanged.

### D9 — Route posture

`POST /api/provider-auth/test` (body `{ source, id, model? }`) and `GET /api/provider-auth/test-models?source=&id=`
— static paths, so no provider name can collide with an existing route — take an explicit `networkGuard`
preHandler (new `ProviderAuthRouteDeps.networkGuard`, passed from `server.ts`) and are listed in
`route-tiers.ts` as `operate`. No URL, key or header is read from the request.

## Seams under test

- `POST /api/provider-auth/test`, `GET /api/provider-auth/test-models` (new; Fastify `inject`) — outcome mapping,
  404/400/busy, body URL ignored, guard, tier; misses real dialects (stream fn faked).
- Completion-test module `runCompletionTest` / `scheduleCompletionTest` (new) — target resolution, allowlist,
  stage 0, pick, flight/queue/limits, seq, cache, scrubbing; misses route wiring.
- `guardedFetch` (new) — per-request vet, 3xx refusal, status and secret recording.
- `getTestStreamFn()` (new) vs `getStreamSimpleFn()` (existing, unchanged) — option forwarding; plugin path still narrow.
- `refreshModelRegistry()` / `registryIdle()` (existing, coalescing; new) — post-write race, half-init.
- `GET /api/provider-auth/status`, `GET /api/providers`, `PUT /api/provider-auth/api-key` (existing) — additive fields.
- Credential write routes (existing) — targets per write, `testing` before response, invalidation, pruning.
- `ProviderAuthSection` with fetch fixtures (existing client seam) — pill per kind and precedence, Test, picker,
  polling bound, no event re-dispatch, icon-only name; layout covered by the accepted mock.
- `derivePillView` (existing, exported) — every register's word and the custom-row precedence; misses rendering.
- `rowTestAffordance(row)` (new: pure row → Test/label mapping, so the per-kind rule is testable without a render)
  — ambient vs testable rows, `source`, accessible name; misses layout.
- `useFollowTesting` (new: the polling hook, isolated for fake timers) — cadence, 50 s bound, no event
  re-dispatch; misses the fetch wiring.
- `route-tiers.ts` list (existing) — both new routes are `operate`; misses runtime enforcement (covered by X15).

## Risks / Trade-offs

- [Runtime drops a needed option] → task 1.1 spike; narrows the allowlist / `not-testable`, never an unvetted send.
- [Some rows read "Not testable here" (Bedrock, overridden ChatGPT subscription, header-auth endpoints,
  keyless methods)] → honest words instead of a false red or an unvetted send.
- [DNS rebinding between vet and connect] → as in the probe; the vet runs per request.
- [OAuth refresh inside the runtime uses its own fetch] → same target and path as sessions and the proxy.
- [Quota] → 16 tokens, no retries, cooldown, queue bound, 2 concurrent, 6/min/row, no periodic test.
- [Probe 401 yellow vs completion 401 red] → deliberate (listing refused vs model unreachable); accepted mock.
- [pi-ai logs upstream bodies itself] → task 1.1 checked: `pi-ai/dist` has no `console.*` outside its CLI / OAuth
  helpers, so it logs neither bodies nor reply text; the dashboard's own log line is asserted.

## Migration Plan

Additive: new routes, optional fields, coalescing refresh (same signature), new private stream function. No data
migration; caches in memory. Rollback = revert; older clients ignore the new fields.
