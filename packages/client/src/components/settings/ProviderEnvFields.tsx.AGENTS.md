# ProviderEnvFields.tsx

Settings pane for api-key credential (Add dialog + row Edit). Exports `ProviderEnvFields`, `EnvDraft{ready,keyMissing,body}`, `ApiKeySaveBody`, `ApiKeySaveFailure`, `EnvRefusal`, `ENV_MASK_MARKER`, `refusalMessage`, `KeyCheckFailedNotice`, `rowEnvWarning`, `rowEnvSummary`. Method dropdown from `providerMethods`; host values via `GET detect` / `GET key-file`; no var names outside Advanced `<details>`; patch = changed names only; uncatalogued keeps key-required message (ready excludes key). Client validates name syntax only; server owns reserved/limits. See change: add-provider-env-config.

`EnvDraft` also carries `method` (chosen method id) and `endpointInvalid`. Optional `endpoint?: EnvEndpointBinding{baseUrl,readOnly?,onChange}` renders `VertexEndpointFields` (Project/Region) on a method whose catalogue fields are `endpoint: true` (Vertex API key); absent in the Add dialog. Catalogue endpoint fields never enter `want`/env. See change: add-provider-advanced-settings.

`packageEnv?: PackageEnvConfig {mode:"key"|"variables", inputs}`: pre-lists referenced header/modelHeader variables as empty `NAME=` lines in the (open) variables area (empty lines skipped, not sent), lists reserved ones in `env-package-reserved` with no input, `env-package-note`/`env-package-hostkey` notes; `key` mode requires the key for Save (`env-key-required` message when variables typed without it); `variables` mode hides the key field. `refusalMessage` knows the three `provider_auth.package_*` codes. See change: package-provider-setup.

Review: `parseAdvanced` records a name before the skipEmpty skip → retained blank `NAME=` of a stored variable is not removed (package mode only). See change: package-provider-setup (review)
