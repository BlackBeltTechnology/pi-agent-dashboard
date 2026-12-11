# DOX — tests/e2e/fixtures/pi-provider-kinds

One row per file. Non-source area. Pi package fixture for `package-provider-kinds.spec.ts`.

| File | Purpose |
|------|---------|
| `extension.js` | Default-exports factory; registers one provider per kind of the package-provider-setup test plan (K1, K2, K4–K18; ids `kind-<fixture id>`, K15 as the built-in name `openai`). Dead baseUrl `127.0.0.1:9`; logins never touch the network. Mirrors `packages/server/src/test-support/fake-provider-registrations.ts`. See change: package-provider-setup (D9). |
| `package.json` | `keywords: ["pi-package"]`, `pi.extensions: ["./extension.js"]`. Installed by absolute path (global scope). See change: package-provider-setup. |
