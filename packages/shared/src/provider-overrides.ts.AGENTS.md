# provider-overrides.ts — index

Shared contract of provider Advanced settings: `ENV_MASK_MARKER`, `PROVIDER_BLOCK_MAX_BYTES` (262144), `ProviderBlock`/`ProviderModelOverride`/`ProviderModelDefinition`, `ProviderOverrideRead`/`Write`/`WriteOk`/`Refusal` (`{success:false, code, error}`), `ProviderEntryRead` (`copyOf`, `displayName`, masked `block`, `revision`). Routes `GET`/`PUT /api/provider-overrides/:provider`, `GET`/`PATCH /api/providers/:name`. See change: add-provider-advanced-settings.
