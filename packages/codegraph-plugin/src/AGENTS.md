# DOX — packages/codegraph-plugin/src

Files in this directory. One row per file. See change: add-codegraph-code-plane.

| File | Purpose |
|------|---------|
| `i18n.ts` | `catalog` (zh-CN + hu), UNPREFIXED leaf keys, merged under `plugin.codegraph.*`. English lives inline as `t()` fallback. Identical key sets; no dead keys. |
| `__tests__/i18n.test.ts` | zh-CN ⇄ hu key parity. Every `t("key")` used in `client/*` exists in both locales. No dead keys. `{var}` parity. |
| `__tests__/manifest.test.ts` | `validateManifest` on the package block. 4 claims. Dialog + settings claims lazy (`module`). No `tab` on settings claim. Public, driver dep, no kb dep. |
