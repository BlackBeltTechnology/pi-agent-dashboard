# DOX — packages/welcome/src/specimens

Tutorial figure registry. `<Specimen of fixture>` ids = `SPECIMENS` keys (client specimens + plugin-contributed). `fallbackToShot` lists figures to render with `<Shot id>` (id, shot, reason). Hidden gallery at `#/specimens` lists every id × fixture. One row per file.

| File | Purpose |
|------|---------|
| `Gallery.tsx` | Hidden `#/specimens` page: every specimen × fixture (exclusive ones behind a fixture `<select>`) + the shot fallbacks. For authors and visual QA; dev-facing English. See change: add-welcome-tutorial. |
| `__tests__/specimens.test.tsx` | Registry id set, project-init fixture coverage, fallback sanity; smoke of EVERY specimen × fixture × `en`/`hu`/`zh-CN` through the real `<Specimen>`: no placeholder, no render failure, real fetch/Storage untouched, no unhandled mock request. See change: add-welcome-tutorial. |
| `index.ts` | `SPECIMENS` (client + plugin), `fallbackToShot`, `registerBuiltInSpecimens()` (called by `main.tsx`). See change: add-welcome-tutorial. |
| `plugin-specimens.ts` | `PLUGIN_SPECIMENS`: `import.meta.glob('../../../*/src/specimens.tsx')` (eager spec modules, lazy components) → `defineSpecimen`; duplicate id across packages throws. Tutorial names no plugin (plugin boundary). See change: add-welcome-tutorial. |
