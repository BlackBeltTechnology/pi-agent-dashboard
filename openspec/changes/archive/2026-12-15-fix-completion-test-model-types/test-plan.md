# Test Plan — fix-completion-test-model-types

Stage: design   Generated: 2026-12-15

No clarifications open: every Triple fills from the spec delta and catalogue facts checked
against the bundled pi `ModelRuntime` (1666 chat / 104 classifier / 75 image; overlap ids
`gpt-6-luna`, `google/gemini-3-pro-image`, `google/gemini-nano-banana-2.1`,
`openrouter/auto*`). L1 fakes the registry and stream fn (completion-test) and the
`RuntimeCatalogue` (internal-registry). No L3: the client is unchanged.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | model selection: proxied decision model skipped | decision-table | L1 | automated | custom `proxy` (discovered) lists `openrouter/typesafe/jev-1.13` then `glm/glm-5.3`, both cost 0; kinds `nonChat ∋ typesafe/jev-1.13, jev-1.13`, `chat ∋ glm-5.3`; no role | `runCompletionTest({source:"custom",id:"proxy"})` | stream fn called once with model `glm/glm-5.3`; never with `openrouter/typesafe/jev-1.13` |
| E2 | model selection: other catalogue provider | EP | L1 | automated | custom `local` lists `oc/jev-1.13-free`, `oc/deepseek-v4-flash-free`; `nonChat ∋ jev-1.13-free`; `deepseek-v4-flash-free` in neither set | `listTestModels("custom","local")` | `models` = `["oc/deepseek-v4-flash-free"]` |
| E3 | model selection: longest suffix, chat wins | BVA (suffix length) | L1 | automated | custom endpoint lists `openrouter/google/gemini-3-pro-image`; `chat ∋ google/gemini-3-pro-image`, `nonChat ∋ google/gemini-3-pro-image, gemini-3-pro-image` | `listTestModels` | model listed |
| E4 | model selection: copies unaffected | decision-table | L1 | automated | custom copy `or2` (`copyOf:"openrouter"`) with chat model `google/gemini-nano-banana-2.1`; `nonChat ∋ gemini-nano-banana-2.1` only | `listTestModels("custom","or2")` | model listed |
| E5 | model selection: built-in rows unaffected | decision-table | L1 | automated | built-in `openrouter` auth row whose registry model id is in `nonChat` only (fake) | `listTestModels("auth","openrouter")` | model listed (filter not applied to built-ins) |
| E6 | model selection: explicit decision model → 400 | decision-table | L1 | automated | `proxy` as E1 | `runCompletionTest({..., model:"openrouter/typesafe/jev-1.13"})` | throws `CompletionTestHttpError` 400; 0 stream calls; cached row result unchanged |
| E7 | answers without a call: decision-only endpoint | decision-table | L1 | automated | custom `judge` lists `typesafe/jev-1.13`, `cloudflare/clef`, both `nonChat` only | test without `model` | `{ok:false,outcome:"not-testable"}`, reason mentions decision and image models; 0 stream calls |
| E8 | answers without a call: named model on decision-only endpoint | decision-table | L1 | automated | `judge` as E7 | test with `model:"typesafe/jev-1.13"` | `not-testable` (not 400); 0 stream calls |
| E9 | answers without a call: image-only endpoint | EP | L1 | automated | custom `painter` lists `flux-3-image`, `gpt-5.4-image-2`, both `nonChat` only | test without `model` | `not-testable`; 0 stream calls |
| E10 | answers without a call: empty before cross-reference keeps not-usable | decision-table | L1 | automated | custom endpoint whose only model is `text-embedding-3-small` (removed by `NON_CHAT_MODEL`) | test | `outcome:"not-usable"` (unchanged) |
| E11 | picker omits proxied decision models | EP | L1 | automated | `proxy` lists `openrouter/typesafe/jev-1.13`, `oc/jev-1.13-free`, `glm/glm-5.3` | `listTestModels("custom","proxy")` | `models` = `["glm/glm-5.3"]`; `auto.model` = `glm/glm-5.3` |
| E12 | catalogue kinds: built-ins only | decision-table | L1 | automated | fake `RuntimeCatalogue`: built-in `openrouter` `getAllModels` → chat `glm-x`, classifier `typesafe/jev-1.13`, image `flux-3-image`, chat+image `google/gemini-3-pro-image`; registered custom `judge` → untyped `typesafe/jev-1.13` | `registry.getCatalogueModelKinds()` | `chat` = {`glm-x`,`google/gemini-3-pro-image`}; `nonChat` ⊇ {`typesafe/jev-1.13`,`flux-3-image`}; `judge`'s untyped entry not in `chat` |
| E13 | catalogue kinds: other types ignored | EP | L1 | automated | built-in model with `type:"speech"` (hypothetical) | `getCatalogueModelKinds()` | id in neither set |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | catalogue kinds: runtime without `getAllModels` | fault-injection (missing capability) | L1 | automated | fake `RuntimeCatalogue` omits `getAllModels` | `getCatalogueModelKinds()`, then E1's test | both sets empty; E1 setup picks by cost/order as today (no throw) |
| X2 | catalogue kinds cache invalidates on refresh | state-transition | L1 | automated | `getAllModels` call counter | call kinds twice → `refresh()` → call again | 1 build before refresh, 2 after |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | model selection on the real `proxy` endpoint | live check | — | manual-only | this machine's `proxy` custom endpoint | Settings → Providers → Test on `proxy` (no model) | `server.log` `[provider-test] source=custom id=proxy` names a model other than `openrouter/typesafe/jev-1.13` / `oc/jev-1.13-free`; row not `failed` |

---

## Coverage summary

- Requirements covered: 2/2 (answers without a call; model selection)
- Scenarios by class: edge 13 · perf 0 · frontend 0 · error 2 · manual 1
- Scenarios by level: L1 15 · L2 0 · L3 0 · manual-only 1
