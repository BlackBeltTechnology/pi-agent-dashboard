# ModelProxySection.tsx — index

Settings panel section for model proxy. Exports `ModelProxySection`, `ModelProxyConfig`. Renders master toggle, default-model input, second-port input, API keys table with reveal-once `RevealBanner`, `NewKeyForm`, `KeyRow`. Calls `listApiKeys`/`createApiKey`/`revokeApiKey`/`deleteApiKey`/`refreshRegistry` from `lib/model-proxy-api`. No coexistence advisory: the `upstreamExtensionDetected` prop and its `:9876` Note were removed. See change: remove-pi-model-proxy-upstream-references.

`ModelProxyConfig` gains `preferredModels?: string[]` + `modelAliases?: Record<string,string>`. Props gain `availableModels?: Array<{provider,id}>`. `PreferredModelsEditor`: ordered drag-to-reorder list (native HTML5 DnD, order = priority), per-row availability pill (`available`/`no credential` from availableModels set) + remove; add control reuses `ModelSelector` (placeholder "＋ Add model", no free-text). `ModelAliasesEditor`: key text input + `ModelSelector` value (local AliasEntry[] state; commit drops empty key/value) + remove + Add alias. onChange writes into `config.modelProxy` — rides existing SettingsPanel diff-and-merge PUT. See change: fix-and-prefer-model-proxy-resolution.

Copy via `copyText`, ids via `randomUuid()` (non-secure LAN origin safe). See change: add-lan-knock-pairing.

Model proxy page (10.4): kit `Row` master switch "Share models with other apps" (`proxy-toggle`), two address rows with Copy, Default model row = pill "Follows default model" + "Open in Models" link (`proxy-default-link`); Advanced holds Extra port (`second-port-input`) and "Use a different default" (`default-model-input`); keys renamed "Access keys for apps" / "New app key". See change: redesign-settings-ux-and-onboarding (10.4).

Renders three kit Sections itself (page no longer wraps one): `Sharing` (`model-proxy-card`), `Preferred models` (`preferred-models-section`), `Model aliases` (`model-aliases-section`); editors keep `preferred-models-editor` / `model-aliases-editor`. See change: redesign-settings-ux-and-onboarding.

- Access-keys block carries `data-testid="proxy-keys"` (search jump target). See change: settings-search-coverage.
