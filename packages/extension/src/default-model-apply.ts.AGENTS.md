# default-model-apply.ts — index

`applyDefaultModel(deps)` → pending model string or `null`. Settings `defaultModel` concrete `provider/id` or `@role[:level]` (resolved per call via `resolveDefaultModel`, no cache). Unresolved role → no `setModel`, no pending, log `[default-model] unresolved role @x; using pi default`. Level: non-empty `defaultThinkingLevel` > suffix > role level. See change: default-model-follows-role.

P5: alias default expands by emitting `model:expand-alias` DIRECTLY on `deps.events` (pi bus) per call via `resolveAliasRef` (no cache; was `readRoles` + `resolveDefaultModel`); own `provider/id` parse, `registry.find`, pending retry kept; bare-id literal / no answer / throwing provider → log `[default-model] unresolved role @x; using pi default`, `null`. bridge.ts passes `events: pi.events`. See change: extract-roles-from-core (D4, task 5.1).
