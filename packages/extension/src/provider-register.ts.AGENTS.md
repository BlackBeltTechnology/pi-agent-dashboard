# provider-register.ts — index

Register custom LLM providers + auto-discovered models from `~/.pi/agent/providers.json`. Startup registration (`activate`+`awaitStartupProviderModels`) resolves a custom `--model` before pi resolves it. → see `provider-register.ts.AGENTS.md`

## add-provider-advanced-settings

- Entry shape `{ baseUrl, apiKey, api, block?, copyOf?, name? }`. Snapshot `RegisteredSnapshot` = identity fields + `blockHash` + `copyOf` + `baseFp`; `entriesEqual` compares all.
- `baseFp` = hash(resolved base key (shared key only), base models.json block via `parsePiJson`+`readProviderBlocks`, base model ids).
- Custom endpoint: `block.headers/authHeader` → `registerProvider`; `compat`/`modelOverrides` merged per model (`applyBlockToModel`); `block.models[]` add/replace by id (`mergeBlockModels`).
- Copy (`registerCopy`): no discovery. Models = session registry base models, fields whitelisted (no `baseUrl`/`headers`/`provider`), base block then copy block merged. Config = base block `headers/authHeader/baseUrl` overlaid by copy block. Key = own `apiKey` else `ModelRegistry.getApiKeyForProvider(base)` (async; pi resolves stored cred, else models.json `$NAME` from session env or runs `!command`; returns plain key) → `toRegisterApiKey`. `name` = `<base display> · <suffix>`.
- Copy id already a registry provider and not ours → not registered, `CopyRowState.warning = "name_taken"`. No resolvable key → `needs_key`, nothing registered.
- Exports `getCopyRowStates()`, `hasRegisteredCopies()`; `_buildProviderCatalogue(..., copyStates)` sets `copyOf`, `rowWarning`, `modelsSetByExtension` (via `registry.getRegisteredProviderConfig`, bridge's own ids excluded).
- `dispatch.ts` re-runs `reloadProviders` after refresh when copies exist.
- See change: add-provider-advanced-settings

Alias seam (P2): `model:resolve` for an `@` ref probes `model:alias-providers`; a present provider → synchronous `model:expand-alias` `{ref:"@name"}` (canonical `:level` split off, exact case), then the one registry/level/auth pipeline on the literal (ref level beats literal level); provider `error` verbatim; `available` merged keeping existing fields; no answer → `No alias provider answered "<ref>".` + one `console.warn`. No provider present → in-core `lookupRole` fallback (P2-P6, unchanged output). No `await` before expansion. See change: extract-roles-from-core (D1, task 2.2).

P7: in-core `@` fallback + `__setAliasProviderOnlyForTests` deleted; `@` ref → `model:expand-alias` only (no `model:alias-providers` presence check); no answer → `noAliasProviderError`; core reads no `providers.json#roles`. See change: extract-roles-from-core (P7, D1).
