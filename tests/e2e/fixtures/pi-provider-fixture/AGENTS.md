# DOX — tests/e2e/fixtures/pi-provider-fixture

One row per file. Non-source area. Pi package fixture for `package-providers-install.spec.ts`.

| File | Purpose |
|------|---------|
| `extension.js` | Default-exports factory; `pi.registerProvider("fixture-llm", …)` with 3 models, `apiKey: "$FIXTURE_LLM_KEY"`, dead baseUrl `127.0.0.1:9`. See change: package-registered-provider-loading. |
| `package.json` | `keywords: ["pi-package"]`, `pi.extensions: ["./extension.js"]`. Installed by absolute path (global scope). See change: package-registered-provider-loading. |
