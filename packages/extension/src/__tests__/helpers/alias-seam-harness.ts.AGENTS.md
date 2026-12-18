# alias-seam-harness.ts — index

Real-bus harness for the alias seam tests: `mutableRegistry(models)` (swap `models`/`auth` per case), `activateOnRealBus(registry, beforeCore?)` (pi `createEventBus` + `provider-register` activate + `session_start`), `probeView`, `settle`. Needs the file's `node:os` fixture-home mock. See change: extract-roles-from-core.

P3: `PROVIDER_MODES` (`fallback`, `provider-only`), `setProviderMode(mode)` → `__setAliasProviderOnlyForTests`. See change: extract-roles-from-core.
