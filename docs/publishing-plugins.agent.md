# publishing-plugins.md — index

Pull-only condensed map. Source: docs/publishing-plugins.md. See change: decouple-plugins-from-core.

## Publish to npm
- Lockstep versions (`scripts/sync-versions.js`). First publish manual (no Trusted Publisher until package exists). Seed 0.0.1 optional, revert before commit. Add to `publish.yml` `PACKAGES`. Server TS erasable only.

## Public host surface
- Root (`public.ts`) = versioned, import-mapped. `./sdk` = bundled pure helpers (`satisfiesHostApiRange`, not `PLUGIN_HOST_API_VERSION`). `./host` = shell internals, not import-mapped. `./context` deprecated one minor.
- Gates: `scripts/host-api-surface.mjs` (snapshot + bump rule), `npm run check:plugin-boundary`.

## `hostApi`
- `^MAJOR.MINOR[.PATCH]`. One range, both halves, checked at discovery. `workspace`/`bundled` warn; `installed`/`pi-package` refuse. Required for `pi-package` + `clientBundle`.

## Runtime client build
- Manifest `clientBundle` `./dist/client/index.js` (dedicated dir), `clientStyles`, `i18nCatalog`.
- `dashboardClientViteConfig` (`@…/dashboard-plugin-runtime/vite-plugin`). Script `vite build --config vite.dashboard.config.ts --configLoader runner` (runner required: TS sources in `node_modules`).
- Needs Vite 8.4+ (`vite` peer `^8.4.0`). Extra `vite` options use `rolldownOptions` / `oxc`, not `rollupOptions` / `esbuild`.
- CommonJS default import in `"type": "module"` package = whole `module.exports` (Vite 8, Node rule); use named import (`import { Icon }`). Passes type check + Vitest, crashes built client. See change: upgrade-build-toolchain (D11).
- Never set `rolldownOptions.external` for host modules. Preset uses `esmExternalRequirePlugin`; with both set CommonJS `require("react")` stays in bundle and throws in browser.
- Already-built plugin bundles keep working. See change: upgrade-build-toolchain.
- Entry exports claim fns, eager components, optional reducer/finalizers, i18n catalog. Claim `module` = lazy chunk.
- Singleton guard fails build on bundled React / client-utils singletons.
- CSS: utilities-only, no preflight, host vars.
- Operator trust: Trust / Trust this version / Trust server code (local only).
