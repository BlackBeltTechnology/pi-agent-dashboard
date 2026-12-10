# Proposal: verify that a provider's model actually responds

## Why

Settings ▸ Providers claims a provider works without ever asking a model to answer. A
Subscription row shows a green "Connected" pill as soon as a token sits in `auth.json`;
API-key and Environment rows show no health at all; only custom endpoints have a Test,
and it reads the upstream `/models` list (`POST /api/providers/test`), which proves the
key is accepted but not that a model can generate. Entitlement gaps, a retired model id,
a quota block or an `oauth-incompatible` credential all stay invisible until a real
session fails. The server already owns one in-process
model runtime (`model-proxy/registry-singleton.ts` + `streamer.ts#streamCompletion`,
used by `questions/brief-runtime.ts`), so a real one-shot completion check is cheap to add.

## What Changes

- New server endpoint `POST /api/provider-auth/test` with `{ source, id, model? }`
  (network-guarded, `operate` tier) that runs a **completion test** for one "Connected" row
  through the dashboard's model runtime. Rows are identified by source and row id (an `anthropic`
  subscription, its `anthropic-api` key row and a custom `anthropic` entry are separate).
  No URL, key or header is read from the request. **Egress allowlist:** a credential is
  sent only to a built-in provider's default host, or to another Base URL (custom endpoint,
  copy, override) through an adapter whose every request passes a guarded fetch that applies
  the `/models` probe's target check at send time and never follows a redirect. Anything
  else (Bedrock, an overridden ChatGPT-subscription host, WebSocket-only paths) answers
  "Not testable here". The test uses a private stream function; the one server plugins
  reach is unchanged. A custom entry that shares its id with a
  built-in or signed-in provider is not tested (`not-usable`), so one provider's credential
  never reaches another's Base URL.
- **Environment rows** backed by a variable are tested with that variable's value read from
  the dashboard server's environment, for that call only (never added to the registry or the
  model proxy). **Ambient** rows (Google ADC, AWS profile) show "Not testable here".
  **Custom endpoints that authenticate with their own headers** answer `not-usable` with the
  reason (the dashboard's runtime does not send those headers); no runtime change.
- Two stages:
  - **Stage 0 (free):** `not-testable` (no usable key here: ambient, key-file, profile,
    variable unset on the server, key command; or outside the egress allowlist), `pending`
    (runtime not ready in time; never cached), `not-usable` with a reason (no usable model,
    id collision, header-authenticated endpoint); no model call.
  - **Stage 1:** one completion with a fixed tiny prompt, 16 output tokens, no reasoning
    request, no retries, and a 15 s limit. **Success = the stream reached
    `done` with a stop reason other than `error`/`aborted`**; empty text is not a
    failure, because reasoning models can spend the whole budget thinking.
- Result shape `{ ok, outcome, provider, model?, latencyMs?, status?, error?, reason?, testedAt }`
  with outcome one of `ok | rate-limited | auth-rejected | model-unavailable | timeout |
  failed | not-usable | not-testable | pending | busy`. Errors are credential-scrubbed and truncated; the model's
  reply text is never returned or logged.
- **Model pick:** an explicit `model` (manual Test dropdown) wins; else a model that a
  configured role (`providers.json#roles`, `@fast` first) resolves to on this provider;
  else the cheapest text-input chat model by registry cost, ties broken by catalogue
  order. Embedding, reranking, speech and image models are never picked. The picker reads
  the automatic pick and the model list from `GET /api/provider-auth/test-models`.
- **Triggers:** the server runs the test **automatically once**, server-side, after a
  sign-in completes, an API-key save, a provider-override save and a custom-endpoint save
  (single, or whole-map for added and changed entries), for each affected "Connected" row.
  The row reads "Testing…" before that request responds; the test waits for a registry
  reload begun after the change (`refreshModelRegistry()` becomes coalescing) to avoid a
  false red. A **manual Test** action on every connected row runs it on demand,
  with an optional model picker. Tests run one at a time per provider id (single-flight):
  a concurrent request for the same model joins the running test; one request for another
  model waits, a further one answers `busy`; a manual repeat of the same model within 10 s
  returns the last result without a call; at most 2 tests run at once and 6 manual tests
  per row per minute; automatic tests are never refused. No periodic or background re-test.
- **Health surfacing:** results live in the test module's own in-memory cache keyed by
  source and row id (no persistence; a restart shows "Not tested"); the probe's
  `provider-health-cache` is untouched. `GET /api/provider-auth/status` rows gain optional
  `completion` and `testing`; `GET /api/providers` gains sibling `completion` and `testing`
  maps for custom names (additive; older clients see no change). The client follows a
  running test by re-reading for at most 50 s. `ProviderHealthPill` renders on every
  connected row: Not tested / Testing… / Responds · model · latency (success) /
  Rate-limited (warning) / Not usable · reason / failure with the scrubbed error.
  Environment rows say the result was tested from the dashboard server.
- The Subscription row's "Connected" pill is replaced by the health pill, so a token
  that exists but cannot serve a model no longer shows green.
- The unsaved Add/Edit custom-endpoint form keeps the existing `/models` probe
  (`POST /api/providers/test`) unchanged; the completion test runs automatically right
  after Save.
- Mockup: mockups/2026-12-10-provider-completion-test (in this change)

### Non-goals

- No periodic or background re-test (it would spend subscription quota and can earn
  429s that real sessions inherit).
- No completion test on unsaved form data; no ad-hoc model built from a
  browser-supplied `baseUrl`.
- No display or storage of the model's reply text.
- No persistence of health across server restarts.
- No testing of keyless credentials (ambient, key-file, profile), no runtime projection of
  custom endpoints' own headers, no testing of custom entries that share an id with
  another provider (all answer in words instead).
- The Claude subscription compat switch is not tested: it rewrites session prompts and is
  invisible to the server.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `provider-connection-test`: adds the completion test endpoint, its two-stage
  outcome model, env-variable rows, model selection, per-row bounds, automatic runs after
  credential changes and per-row caching; the health pill covers every row; the custom
  form's error line wording matches the shipped Copy-details line. The `/models` probe
  requirements stay as the pre-save form check.
- `provider-auth-ui`: every connected row (copies included) shows the health pill and
  offers Test (ambient rows: "Not testable here"), with a model picker in ⋮; the
  Subscription "Connected" pill gives way to the health pill; the client follows a running
  test on both reads.

## Impact

- Server: new `model-proxy/completion-test.ts`; `model-proxy/registry-singleton.ts`
  (coalescing refresh, `registryIdle()`, new private `getTestStreamFn()`; `getStreamSimpleFn()`
  unchanged);
  `routes/provider-auth-routes.ts` (two routes, status fields, hooks after sign-in /
  key save / removal); `auth/provider-auth-adapter.ts` (flow-completion hook);
  `routes/provider-routes.ts` (hooks after custom writes, sibling maps);
  `routes/provider-override-routes.ts` (hook); `server.ts` (pass `networkGuard` to the
  provider-auth routes); `package/provider-probe.ts` (export `redactErrorText` taking
  several secrets, reuse the target vet in a guarded fetch).
- Shared: `ProviderAuthStatus` gains optional `completion` / `testing`; `route-tiers.ts` lists
  the two routes.
- Client: `components/settings/ProviderAuthSection.tsx` (`AuthRow`,
  `CustomEndpointRow`), `ProviderHealthPill.tsx` (new outcomes), `lib/api/providers-api.ts`
  (new `testProviderCompletion`).
- API: additive only; `POST /api/providers/test` is unchanged. Rollback = remove the
  route and the optional field; no data migration.
- Cost: at most one 16-token, single-attempt completion per affected row per credential
  change, plus manual clicks (10 s cooldown per row and model).
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx
- Docs: screens

## Discipline Skills

- `security-hardening`: credential path through the runtime, untrusted upstream error
  text (scrub + truncate), no browser-chosen egress target.
- `observability-instrumentation`: new endpoint plus outbound model call; log provider,
  model, outcome and latency, never the key or the reply.
