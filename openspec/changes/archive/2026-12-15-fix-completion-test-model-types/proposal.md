# Proposal: keep decision and image models out of the custom-endpoint completion test

## Why

A custom endpoint that proxies other providers (for example a LiteLLM-style proxy) lists
every upstream model from `/v1/models`, including **decision models** such as
`openrouter/typesafe/jev-1.13` and `oc/jev-1.13-free`. Discovered entries carry no model
type and usually no cost, so the completion test's automatic pick can choose one and send
it a chat request. The upstream answers HTTP 400 ("is a decisions model and cannot be used
with the chat/completions endpoint"), and the row shows a failed test although the
credential works. The server log shows this on the `proxy` endpoint
(`[provider-test] source=custom id=proxy model=openrouter/typesafe/jev-1.13 outcome=failed`).

Built-in and copied rows are not affected: the dashboard's registry lists only pi's chat
models for them, and the new check applies only to discovered custom endpoints.

## What Changes

- On a discovered custom endpoint, a model whose longest catalogue-known id suffix (for
  `a/b/c`: `a/b/c`, `b/c`, `c`) is only a **decision (`classifier`) or image model** in pi's
  built-in catalogue is not a usable model for the completion test. It is never picked
  automatically and is not listed in the picker.
- Naming such a model in a test request is answered like any other unusable model (HTTP
  400, no call, row health unchanged), when the endpoint has another usable model.
- A custom endpoint left with no usable model only because of this check answers
  `not-testable` with a reason, with no model call.
- This change does not test decision models with `classify()` or image models with
  `generateImages()`, and does not change which models the registry, the model proxy or the
  model pickers list.
- Mockup: skipped — server-only change; the picker already renders what the server lists.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `provider-connection-test`: custom-endpoint model selection skips models the pi catalogue
  knows only as decision or image models; a custom endpoint with only such models answers
  `not-testable`.

## Impact

- Server: `packages/server/src/model-proxy/completion-test.ts` (candidate filter, the
  answer for a custom endpoint with only decision or image models);
  `packages/server/src/model-proxy/internal-registry.ts` (read-only `getCatalogueModelKinds()`
  over the built-in catalogue); `packages/server/src/model-proxy/server-model-runtime.ts`
  (`ServerModelRuntime` gains optional `getAllModels`, so `RuntimeCatalogue` can pick it).
  Registry listing (`getAvailable`, `/api/models`, proxy, roles) is unchanged.
- API: no shape change. `GET /api/provider-auth/test-models` for such an endpoint lists
  fewer models.
- Cost: the automatic test no longer spends a request on a model that cannot answer it.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx
  ("Not testable here" list, "Test with another model" paragraph).
- Dev docs: `packages/server/src/model-proxy/AGENTS.md` rows for `completion-test.ts` and
  `internal-registry.ts`; `docs/architecture.md` "Provider completion test" › Model pick.

## Discipline Skills

None apply: no auth or untrusted-input path changes (the credential and egress rules are
unchanged and no new value reaches a request), no new endpoint, no latency budget, and the
change is reversible.
