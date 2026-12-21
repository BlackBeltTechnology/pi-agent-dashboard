# naming-model.ts — index

Auto-naming model selection over the alias seam (D7): `resolveNamingModel(events, overrides)` → `{literal?, slot?, reason?, refs}` (refs = `namingModelRefs` override else `model:alias-defaults` `naming`; first ref that expands via `model:expand-alias`, no registry lookup; reasons `; `-joined). `namingStopText(refs, reason)` (2 refs → `neither the X role nor the Y role is configured (…)`; none → `no naming model is configured`). See change: extract-roles-from-core (P4).
