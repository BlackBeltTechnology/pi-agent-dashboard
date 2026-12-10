# DOX — packages/welcome/src

Tutorial shell. Subdirs: `sdk/` (Home SDK), `i18n/` (catalogs), `chapters/` (one lazy module per chapter). One row per file.

| File | Purpose |
|------|---------|
| `App.tsx` | Shell. Applies theme (`useDashboardTheme`), sets `<html lang>`, sticky chapter `<nav>` (hidden chapters filtered by `visibleChapters(status)`), skip link, `<main tabIndex=-1>` focused on chapter change, `Suspense` + lazy chapter. Passes translated `SdkLabels` to `SdkLabelsProvider`. See change: add-welcome-tutorial. Hidden `#/specimens` gallery (lazy) via `useGalleryRoute`. |
| `__tests__/app.test.tsx` | Registry order, `remote` hidden unless `features.remoteAccessSafe===true`, hash routing, nav click/hashchange, hidden-hash fallback, live lang switch, theme vars on `:root`. See change: add-welcome-tutorial. |
| `__tests__/i18n-parity.test.ts` | Key-set parity `en`/`hu`/`zh-CN`, no empty values, same `{placeholders}`, a title key per chapter; `normalizeLang`, `interpolate`, fallback to `en`. See change: add-welcome-tutorial. |
| `__tests__/setup.ts` | Vitest setup: RTL `cleanup` + reset `:root` style/`data-theme` after each test (guards node env). See change: add-welcome-tutorial. |
| `__tests__/tour-anchors.test.ts` | Anchor lint: A–L order + id scheme; every listed id is a `data-tour`/`tourAnchor` in some package `src`; no unlisted `data-tour` in source. See change: add-welcome-tutorial. |
| `build-env.ts` | Ambient `__WELCOME_LANG__: string` (`en|hu|zh-CN` per-language build, `all` in dev/test) + `vite/client` types. Type-only module. See change: add-welcome-tutorial. |
| `main.tsx` | Entry. `installStorageShim` → `loadBuiltCatalogs` → transport (real `createWindowTransport`, or dev-only mock via `?mock=1`) → `createHomeClient`/`setHomeClient` → render → `client.start()` (sends `ready`). See change: add-welcome-tutorial. Imports `specimens.css`; `registerBuiltInSpecimens()` before render. |
| `route.ts` | Hash routing, no History API (opaque-origin srcdoc). `chapterFromHash('#/id')`, `useChapterRoute(ids)` → `[current, go]`; state is source of truth, hash mirrored best-effort, `hashchange` feeds back; unknown/hidden id → first chapter. See change: add-welcome-tutorial. `useGalleryRoute()`: true on `#/specimens` (not a chapter). |
| `specimens.css` | Specimen stylesheet, compiled by Tailwind v4 (`@tailwindcss/vite`): `theme` + `utilities` only (no global Preflight), explicit `@source` dirs, scoped Preflight subset for `.specimen`. Marks `/* @plugin-sources */` (one `@source` per package shipping `src/specimens.tsx`) and `/* @client-slice */` (client `index.css` `@specimen-css` regions) are filled by `scripts/specimen-build.mjs`. See change: add-welcome-tutorial. |
| `styles.css` | Plain CSS on dashboard theme tokens (`var(--bg-primary)`…, names = client `CSS_VAR_KEYS`). `:root` holds dark fallbacks until first `theme` message. Sticky nav (top bar narrow / side rail ≥900px), `.shot`, `.pop-*` styles. See change: add-welcome-tutorial. |
| `tour-anchors.ts` | The ONE `data-tour` anchor list: `ANATOMY_PARTS` (A–L, `<LETTER>-<kebab>`), `SHOT_TARGETS` (kebab), `TOUR_ANCHORS`. Capture manifest + Anatomy chapter reference these ids. See change: add-welcome-tutorial. |
