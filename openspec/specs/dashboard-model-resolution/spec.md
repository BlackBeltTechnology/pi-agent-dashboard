# dashboard-model-resolution Specification

## Purpose

Owns the `model:resolve` event handler registered by the pi-agent-dashboard extension. Resolves three input forms — `@role`, `provider/model[:thinking]`, and bare `model-id` — against `pi.modelRegistry` and `~/.pi/agent/providers.json#roles`, filling a cooperative probe object. Includes a deprecated `flow:resolve-model` alias kept for one release.

## Requirements

### Requirement: pi-agent-dashboard SHALL register a `model:resolve` listener

The dashboard extension SHALL register `pi.events.on("model:resolve", async (probe) => { … })` exactly once at activation. The listener SHALL handle three input forms — an alias ref `@<name>[:level]`, `provider/model[:thinking]`, and bare `model-id` — and SHALL fill the probe according to the contract documented in pi-dashboard-subagents' spec `subagent-role-aliasing`.

The listener SHALL resolve an alias ref only through alias expansion (capability `model-ref-aliases`): it SHALL obtain the alias's literal from the alias provider, then resolve that literal through the same registry, thinking-level and auth steps it uses for a literal ref. The listener SHALL NOT read `~/.pi/agent/providers.json` or any role map itself. When a provider answers with an error, the listener SHALL copy that error verbatim to `probe.error` and copy the provider's `available` hint onto `probe.available`. When no provider answers, the listener SHALL set `probe.error` to the generic `No alias provider answered "@<name>".`, which names no plugin.

The listener SHALL follow the cooperative early-return idiom: if `probe.model` is already set when the listener runs, it SHALL return immediately without further work.

#### Scenario: One listener at activation

- **WHEN** the dashboard extension's `activate(pi)` runs
- **THEN** there SHALL be exactly one `pi.events.on("model:resolve", …)` invocation in the extension's bootstrap
- **AND** the listener function SHALL early-return when `probe.model` is truthy

#### Scenario: @role resolution reads providers.json#roles

- **GIVEN** the roles plugin is enabled and `~/.pi/agent/providers.json` contains `roles: { fast: "anthropic/claude-haiku-4-5" }`
- **WHEN** the listener receives `{ ref: "@fast" }`
- **THEN** the listener SHALL obtain the literal `"anthropic/claude-haiku-4-5"` from the alias provider, not by reading the file itself
- **AND** SHALL resolve the literal to a Model via `registry.find("anthropic", "claude-haiku-4-5")`
- **AND** SHALL set `probe.resolved = "anthropic/claude-haiku-4-5"` and `probe.model = <Model>`
- **AND** SHALL also fill `probe.auth = await registry.getApiKeyAndHeaders(model)`

#### Scenario: provider/model resolution via registry.find

- **GIVEN** `pi.modelRegistry.find("anthropic", "claude-opus-4")` returns a Model
- **WHEN** the listener receives `{ ref: "anthropic/claude-opus-4" }`
- **THEN** the listener SHALL split the ref on `/` and call `registry.find("anthropic", "claude-opus-4")`
- **AND** SHALL fill `probe.model`, `probe.resolved`, `probe.auth` as above

#### Scenario: Bare model id resolution via registry.getAll "like" query

- **GIVEN** `pi.modelRegistry.getAll()` returns models including `{ id: "claude-haiku-4-5", provider: "anthropic" }`
- **WHEN** the listener receives `{ ref: "claude-haiku-4-5" }` (no `/`, no `@`)
- **THEN** the listener SHALL call `registry.getAll().find(m => m.id === "claude-haiku-4-5")`
- **AND** SHALL fill `probe.model` with the first match in iteration order
- **AND** SHALL fill `probe.resolved = "anthropic/claude-haiku-4-5"` using the matched model's provider

#### Scenario: Thinking suffix is parsed before registry lookup

- **GIVEN** the listener receives `{ ref: "anthropic/claude-haiku-4-5:high" }`
- **WHEN** the listener parses the ref
- **THEN** `probe.thinkingLevel` SHALL be set to `"high"`
- **AND** the registry lookup SHALL use `"anthropic"`/`"claude-haiku-4-5"` (suffix stripped)
- **AND** `probe.resolved` SHALL be `"anthropic/claude-haiku-4-5"` (no suffix)

#### Scenario: Unknown @role surfaces error with available roles hint

- **GIVEN** the roles plugin is enabled and `providers.json#roles` contains `{ fast: "...", research: "..." }` but NOT `unknownrole`
- **WHEN** the listener receives `{ ref: "@unknownrole" }`
- **THEN** the listener SHALL set `probe.error` to the provider's error, which names the unresolved ref with the same text as before this change
- **AND** SHALL set `probe.available.roles = { fast: "...", research: "..." }`
- **AND** SHALL NOT set `probe.model`

#### Scenario: Alias ref with no provider surfaces the generic error

- **GIVEN** no alias provider is loaded (the roles plugin is disabled)
- **WHEN** the listener receives `{ ref: "@fast" }`
- **THEN** `probe.error` SHALL equal `No alias provider answered "@fast".`
- **AND** `probe.model` SHALL remain unset
- **AND** the listener SHALL NOT read `~/.pi/agent/providers.json`

#### Scenario: Unknown bare id surfaces error with available models hint

- **GIVEN** `pi.modelRegistry.getAll()` returns models with ids `["a", "b", "c"]`
- **WHEN** the listener receives `{ ref: "made-up-model" }`
- **THEN** the listener SHALL set `probe.error` naming the unresolved ref
- **AND** SHALL set `probe.available.models` to a list including those known ids (capped to at most 20)
- **AND** SHALL NOT set `probe.model`

#### Scenario: Cooperative early-return when probe.model already set

- **GIVEN** another handler already filled `probe.model` before this listener runs
- **WHEN** the listener executes
- **THEN** the listener SHALL detect `probe.model` is truthy and return immediately
- **AND** SHALL NOT modify any field on the probe
- **AND** SHALL NOT call `pi.modelRegistry`

### Requirement: The probe shape SHALL be additively extensible

The `model:resolve` probe SHALL accept additional fields without rejection. Handlers SHALL ignore unknown keys on the probe object. Future fields (e.g. `cacheControl`, `timeoutMs`) can be added by emitters without coordinated handler upgrades.

#### Scenario: Unknown probe fields are silently tolerated

- **GIVEN** an emitter sends `{ ref: "@fast", futureField: "ignored" }`
- **WHEN** the listener processes the probe
- **THEN** the listener SHALL behave exactly as if `futureField` were absent
- **AND** the listener SHALL NOT modify `futureField`
- **AND** the listener SHALL fill `probe.model` (or `probe.error`) per the ref

### Requirement: The `model:resolve` handler SHALL be re-entrant and stateless beyond cached file reads

The handler SHALL NOT cache resolution results across calls beyond what `pi.modelRegistry` itself caches. The handler SHALL NOT read `providers.json` for role lookups and SHALL NOT cache alias expansions: every alias ref SHALL be expanded afresh on each call, so a role or preset change made before the call determines its result. Multiple concurrent emits SHALL be safe — each probe is independent.

#### Scenario: Two concurrent emits do not interfere

- **WHEN** the application emits `model:resolve` twice with different refs in rapid succession
- **THEN** each probe SHALL be filled independently
- **AND** neither resolution SHALL affect the other
- **AND** no mutable module state SHALL be visible to or modified by other probes

#### Scenario: A role change is seen by the next resolve

- **GIVEN** the roles plugin is enabled and `@fast` resolved to `anthropic/claude-haiku-4-5`
- **WHEN** `roles.fast` is changed to `openai/gpt-5-mini` and `model:resolve` is emitted again with `{ ref: "@fast" }`
- **THEN** `probe.resolved` SHALL equal `"openai/gpt-5-mini"`

### Requirement: The `model:resolve` handler SHALL succeed at cold-start by falling back to `pi.modelRegistry`

The dashboard's `getModelRegistry()` helper SHALL return the lazily-captured `modelRegistryRef` when it is non-null, and SHALL otherwise fall back to `pi.modelRegistry` (read via the module-level `piRef` set at `activate(pi)` time). This ensures that `model:resolve` probes arriving BEFORE any `session_start` or `model_select` event has populated `modelRegistryRef` still find a registry and complete normally instead of failing with `probe.error = "Model registry unavailable…"`.

The fallback SHALL NOT mutate `modelRegistryRef`. The lazy-capture path via session/model_select event contexts remains the canonical warm-up; the `pi.modelRegistry` fallback is a per-call rescue used only when the canonical capture has not yet occurred.

When BOTH `modelRegistryRef` and `pi.modelRegistry` are null/undefined (degenerate misconfiguration), the existing `probe.error = "Model registry unavailable…"` behaviour SHALL still apply.

#### Scenario: Cold-start probe succeeds via `pi.modelRegistry` fallback

- **GIVEN** the dashboard extension has just activated AND no `session_start` or `model_select` event has fired yet AND `modelRegistryRef` is `null`
- **AND** `pi.modelRegistry` is a valid registry with `find` and `getAll` methods
- **WHEN** an emitter calls `pi.events.emit("model:resolve", { ref: "anthropic/claude-haiku-4-5" })`
- **THEN** the handler SHALL use `pi.modelRegistry.find("anthropic", "claude-haiku-4-5")`
- **AND** SHALL fill `probe.model` with the resolved Model
- **AND** SHALL fill `probe.resolved` and `probe.auth` per the existing contract
- **AND** `probe.error` SHALL remain unset

#### Scenario: Warm `modelRegistryRef` is preferred when present

- **GIVEN** `modelRegistryRef` has been populated by a prior `session_start` event AND `pi.modelRegistry` is also accessible
- **WHEN** a `model:resolve` probe arrives
- **THEN** the handler SHALL use `modelRegistryRef` for the lookup (the warm reference wins)
- **AND** `modelRegistryRef` SHALL NOT be mutated by the resolution

#### Scenario: Both references null still produces the registry-unavailable error

- **GIVEN** `modelRegistryRef` is `null` AND `pi.modelRegistry` is `undefined`/`null` (degenerate misconfiguration)
- **WHEN** a `model:resolve` probe arrives
- **THEN** the handler SHALL set `probe.error = "Model registry unavailable — cannot resolve \"<ref>\"."`
- **AND** SHALL NOT throw
- **AND** SHALL NOT fill `probe.model`

#### Scenario: Cold-start fallback also fixes `@role` resolution

- **GIVEN** `modelRegistryRef` is `null` AND `pi.modelRegistry` is reachable AND an alias provider answers `@fast` with `"opencode-go/deepseek-v4-flash"`
- **WHEN** an emitter calls `pi.events.emit("model:resolve", { ref: "@fast" })`
- **THEN** the handler SHALL obtain the literal through alias expansion
- **AND** SHALL then call `pi.modelRegistry.find("opencode-go", "deepseek-v4-flash")` via the fallback
- **AND** SHALL fill `probe.model` and `probe.resolved` as in the warm path

### Requirement: The `model:resolve` handler SHALL acquire the registry from `ctx.modelRegistry` and resolve in spawned/headless sessions

`getModelRegistry()` SHALL return the lazily-captured `modelRegistryRef` when non-null, where `modelRegistryRef` is populated from `ctx.modelRegistry` captured across the available lifecycle points (e.g. `session_start`, `model_select`, and any earlier context the harness provides for spawned sessions). It SHALL NOT fall back to the non-existent `pi.modelRegistry` property. When no registry handle can be acquired, the handler SHALL set the existing `probe.error = "Model registry unavailable — cannot resolve \"<ref>\"."` and SHALL NOT throw.

The intent is that subagent spawning — which resolves `@role`/literal refs in the PARENT session (the harness's `resolveModelFromRef` emits `model:resolve` on a mid-session tool call, then passes the resolved `Model` into the child) — SHALL reliably fill `probe.model` for both built-in and custom-provider models. The child session never resolves for itself, so no registry handle is required in the child.

#### Scenario: Parent-side resolution fills probe.model for a known model

- **GIVEN** a running parent session whose `ctx.modelRegistry` has been captured into `modelRegistryRef`
- **AND** the registry contains `anthropic/claude-opus-4-8`
- **WHEN** the handler receives `{ ref: "anthropic/claude-opus-4-8" }`
- **THEN** the handler SHALL resolve via `modelRegistryRef.find("anthropic", "claude-opus-4-8")`
- **AND** SHALL fill `probe.model`, `probe.resolved`, and `probe.auth`
- **AND** `probe.error` SHALL remain unset

#### Scenario: Dead `pi.modelRegistry` fallback is gone

- **WHEN** the extension source is inspected
- **THEN** `getModelRegistry()` SHALL NOT reference `pi.modelRegistry` (nor a `(piRef as any).modelRegistry` cast)
- **AND** the only registry source SHALL be the `ctx.modelRegistry`-captured `modelRegistryRef`

#### Scenario: No registry handle yields the unavailable error, not a throw

- **GIVEN** `modelRegistryRef` is `null` and no `ctx.modelRegistry` has been captured
- **WHEN** a `model:resolve` probe arrives
- **THEN** the handler SHALL set `probe.error = "Model registry unavailable — cannot resolve \"<ref>\"."`
- **AND** SHALL NOT throw
- **AND** SHALL NOT fill `probe.model`

### Requirement: `model:resolve` SHALL fill `probe.model` as the primary output for `@role` refs

The primary consumer (the subagents harness) reads `probe.model` (a registry-resolved `Model` object), then `probe.error`; it does NOT read `probe.resolved`. For an alias ref (`@<name>[:level]`, which includes every `@role` ref) the handler SHALL obtain the literal through alias expansion, resolve that literal through the registry, and fill `probe.model` + `probe.resolved` + `probe.auth` on success. On a registry miss the handler SHALL set `probe.error` (naming the ref) and SHALL NOT fill `probe.model`. No early-`probe.resolved` "leniency" behavior is required — a string with no `Model` does not help the primary consumer.

Role-specific error text (an unassigned or unknown role) SHALL come from the alias provider — the roles plugin — and SHALL be identical to the text this handler produced before the change. Core SHALL contribute only the generic no-provider error and its existing registry-miss and registry-unavailable errors.

#### Scenario: @role fills probe.model on success

- **GIVEN** the roles plugin is enabled, `roles.coding` is `"anthropic/claude-x"` and the registry resolves it
- **WHEN** the handler receives `{ ref: "@coding" }`
- **THEN** `probe.model` SHALL be the resolved `Model`
- **AND** `probe.resolved` SHALL equal `"<model.provider>/<model.id>"`
- **AND** `probe.auth` SHALL be filled
- **AND** `probe.error` SHALL be unset

#### Scenario: Registry miss sets probe.error, not probe.model

- **GIVEN** the roles plugin is enabled, `roles.coding` is `"mycustom/foo-v2"` and `registry.find("mycustom","foo-v2")` returns null
- **WHEN** the handler receives `{ ref: "@coding" }`
- **THEN** `probe.error` SHALL be set naming the unresolved ref
- **AND** `probe.model` SHALL remain unset

#### Scenario: Unassigned role keeps today's error text

- **GIVEN** the roles plugin is enabled and role `vision` has no assigned model
- **WHEN** the handler receives `{ ref: "@vision" }`
- **THEN** `probe.error` SHALL equal the string the handler produced for this input before the change
- **AND** `probe.model` SHALL remain unset

#### Scenario: No provider yields the generic error

- **GIVEN** the roles plugin is disabled
- **WHEN** the handler receives `{ ref: "@coding" }`
- **THEN** `probe.error` SHALL equal `No alias provider answered "@coding".`
- **AND** `probe.model` SHALL remain unset
