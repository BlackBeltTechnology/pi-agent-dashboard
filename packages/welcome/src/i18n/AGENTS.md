# DOX — packages/welcome/src/i18n

Catalogs + runtime. Typed keys come from `en.ts`; `hu`/`zh-CN` are `Catalog` (compile-time parity; runtime parity in `src/__tests__/i18n-parity.test.ts`). Add a string: `en.ts` first, then both others. One row per file.

| File | Purpose |
|------|---------|
| `en.ts` | SOURCE catalog (`as const`) → `CatalogKey`, `Catalog`. Seed: app/nav, 10 `chapter.<id>.title`, `chapter.loading`, `sdk.*` placeholder labels. See change: add-welcome-tutorial. |
| `hu.ts` | Hungarian `Catalog`. See change: add-welcome-tutorial. |
| `index.ts` | `translate`, `interpolate` (`{name}`), `normalizeLang` (`hu-HU`→`hu`, `zh`→`zh-CN`, else `en`), `registerCatalog`, `loadBuiltCatalogs` (build-time `__WELCOME_LANG__` dead-code-eliminates other languages' dynamic imports; `all` in dev), `useT()` bound to the dashboard lang. See change: add-welcome-tutorial. |
| `zh-CN.ts` | Simplified Chinese `Catalog`. See change: add-welcome-tutorial. |
