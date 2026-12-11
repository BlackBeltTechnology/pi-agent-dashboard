# DOX — packages/welcome/src/i18n

Catalogs + runtime. Typed keys come from `en.ts`; `hu`/`zh-CN` are `Catalog` (compile-time parity; runtime parity in `src/__tests__/i18n-parity.test.ts`). Add a string: `en.ts` first, then both others. One row per file.

| File | Purpose |
|------|---------|
| `en.ts` | SOURCE catalog (`as const`) → `CatalogKey`, `Catalog`. App/nav, 10 `chapter.<id>.title`, `chapter.loading`, `sdk.*` placeholder labels, then one block per written chapter: `welcome.*` + `anatomy.part.<A–L>.name/desc`/`anatomy.group.*` (3.4), `provider.*` (3.5), `roles.*` (3.6), `init.*` + `init.q.<id>.{title,when,body,writes}` (3.7), `kb.*` (3.8), `gate.*` (3.13), `chat.*` (3.9), `ext.*` (3.9), `daily.*` (3.10), `remote.*` (3.11), `trouble.*` (3.12). Prefix = chapter; inline markup `` `code` `` / `**bold**` only (rendered by `chapters/kit.tsx` `Rich`). Dynamic keys are template literals over literal unions, so a missing key fails `tsc`. See change: add-welcome-tutorial. |
| `hu.ts` | Hungarian `Catalog`. Product terms follow the client `i18n-hu.ts` labels (Mappa hozzáadása, Még nem pi projekt, Szolgáltatók, Új munkamenet, Leállítás). A UI label the client leaves untranslated stays English in quotes (what the user sees). Code tokens, paths, commands stay verbatim. See change: add-welcome-tutorial. |
| `index.ts` | `translate`, `interpolate` (`{name}`), `normalizeLang` (`hu-HU`→`hu`, `zh`→`zh-CN`, else `en`), `registerCatalog`, `loadBuiltCatalogs` (build-time `__WELCOME_LANG__` dead-code-eliminates other languages' dynamic imports; `all` in dev), `useT()` bound to the dashboard lang. See change: add-welcome-tutorial. |
| `zh-CN.ts` | Simplified Chinese `Catalog`. Product terms follow the client `i18n-zh-CN.ts` labels. Code tokens, paths, commands stay verbatim. See change: add-welcome-tutorial. |
