# Design

## Context

- Built-in, copied and package rows get models from `runtime.getModels()`
  (`packages/server/src/model-proxy/internal-registry.ts:568`, `:697`, `:891`, `:943`). In
  pi-ai that returns chat models only, so these rows never carry a decision or image model.
- Custom endpoints get models from `/v1/models` discovery. The projected model
  (`internal-registry.ts:628-660`) has no `type`; `input` defaults to `["text"]` and `cost`
  to 0.
- `completion-test.ts:473-480` keeps a candidate when `excludedReason` allows it,
  `isTextModel()` holds and, for non-built-in providers, the id misses `NON_CHAT_MODEL`
  (`/embed|rerank|whisper|tts|dall-e|moderation/i`, `:85`). `pickModel()` (`:529`) sorts by
  cost, stable on list order.
- Seen failure: `proxy` lists `openrouter/typesafe/jev-1.13` first at cost 0 → picked →
  upstream 400 (`~/.pi/dashboard/server.log`, `[provider-test] source=custom id=proxy`).
- pi's runtime `getAllModels()` (pi-coding-agent `ModelRuntime`, `model-runtime.d.ts:74`)
  lists every type. With the bundled catalogue: 1666 chat, 104 classifier, 75 image. Ids that are
  both chat and non-chat: `gpt-6-luna`, `google/gemini-3-pro-image`,
  `google/gemini-nano-banana-2.1`, `openrouter/auto`, `openrouter/auto-beta`,
  `openrouter/auto-code`.

## Goals / Non-Goals

**Goals:** the completion test never picks, lists or calls a custom-endpoint model the pi
catalogue knows only as a decision or image model.

**Non-Goals:** changing registry listing (`getAvailable`, `/api/models`, proxy, roles);
built-in rows (already chat-only); testing decision models through `classify()`; recognising
decision models pi's catalogue does not know.

## Decisions

- **Catalogue cross-reference (durable).** Context: custom entries carry no type, and the
  upstream id scheme varies by proxy (`openrouter/typesafe/jev-1.13`, `oc/jev-1.13-free`).
  Choice: `InternalRegistry.getCatalogueModelKinds()` returns two id sets built from
  `runtime.getAllModels(p)` for each **built-in** provider `p` (`getBuiltinIds()`, a
  constructor snapshot taken before blocks and packages, `internal-registry.ts:284`) only:
  `chat` (type absent or `chat`) and `nonChat` (type `classifier` or `image`; any other
  future type is ignored, so the rule stays as the spec states it). Ids compare exactly
  (case-sensitive), as the catalogue and discovery both report them. Custom endpoints, copies and
  package providers are registered into the same runtime with untyped models (pi reads those
  as chat), so reading every provider would turn a custom endpoint's own decision ids into
  chat ids. A custom model's kind comes from its **longest** `/`-suffix that is in either set
  (`a/b/c` → `a/b/c`, `b/c`, `c`); chat wins when that suffix is in both. It is non-chat only
  when that suffix is in `nonChat` alone. So `openrouter/google/gemini-3-pro-image` matches
  `google/gemini-3-pro-image` (chat + image) and stays usable, even though the shorter
  `gemini-3-pro-image` is an image-only `radius` id. Rejected: an id regex (needs updating
  for every new decision model and misses `clef` and `pplx-decider-flash`); mapping the upstream
  400 after the call (the automatic pick still lands on the decision model, and costs a
  request).
- **Cached until the next registry refresh** (cleared where `cachedAllModels` is cleared).
  Built-in catalogue only, so custom projection changes do not affect it.
- **`ServerModelRuntime.getAllModels` is declared optional** (and so in `RuntimeCatalogue`)
  only because the interface is structural and existing test fakes omit it. Every supported
  pi has it (pi changelog: added with `generateImages`; `piCompatibility.minimum` 1.8.0).
  A fake without it gives empty sets, so the filter is a no-op there.
- **Applied in the candidate filter, to discovered custom endpoints only** (`source:
  "custom"` without `copyOf`; copies already carry built-in chat models). It feeds the
  automatic pick, the picker list and explicit-model validation, so a named proxied decision
  model on an endpoint that still has a usable model gets the existing 400 and row health
  stays untouched.
- **Decision-only endpoint → `not-testable`.** Defined as: the candidate list is non-empty
  before the cross-reference and empty after it. Then the answer is `not-testable` with
  the reason "Decision and image models are not tested, and this endpoint has no other chat
  model to test." (no call), named model or not, in the same place the existing empty-candidates
  answer sits (before explicit-model validation). An endpoint already empty before the
  cross-reference keeps `not-usable`.
- **`pi-api-feature-detection` records are left unchanged.** They describe what each pi
  release brought at adoption time. `getAllModels()` is present at the pinned floor, so it is
  used directly with no version branch.

## Seams under test

- `runCompletionTest()` / `listTestModels()` with the existing fake registry harness in
  `__tests__/completion-test.test.ts`, extended with `getCatalogueModelKinds()` returning
  `{ chat, nonChat }` (added to `CompletionRegistry`'s `Pick`, and forwarded by the
  real-registry wrapper in the readiness test): catches pick,
  picker list, explicit 400 and the decision-only answer, with 0 stream calls. Misses whether
  the real registry builds the set correctly.
- `InternalRegistry.getCatalogueModelKinds()` with a fake `RuntimeCatalogue` whose
  `getAllModels` returns mixed types for built-ins plus an untyped registered custom
  provider (existing `__tests__/internal-registry.test.ts` harness): catches built-ins-only
  reading, the chat-overlap rule and the missing-`getAllModels` fallback. Misses pi catalogue
  drift.

## Risks / Trade-offs

- [A custom chat model whose last segment collides with a non-chat-only catalogue id, e.g. a
  local model named `clef`] → excluded from the test only; still usable everywhere else, and
  still testable if the endpoint has another chat model. Accepted.
- [Decision models pi does not list, or ids in another scheme such as Vercel's
  `typesafe-ai/jev-1.13.0` behind a proxy] → still picked; unchanged from today.
- [Building the sets] → cached; one pass over ~1.8k entries per registry refresh.
