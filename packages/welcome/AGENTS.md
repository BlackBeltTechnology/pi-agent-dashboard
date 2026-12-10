# DOX — packages/welcome

Private, build-only workspace package (NOT a dashboard plugin): React tutorial app + Home SDK. `npm run build:welcome -w @blackbelt-technology/pi-dashboard-server` writes one single-file `index.html` per language (`en`,`hu`,`zh-CN`), `.pi/home.json`, `version.json` into `packages/server/welcome/` (gitignored build output; `shots/` is not owned by the build). Dev: `npx vite` in this dir, open `/?mock=1[&mode=light][&lang=hu][&remote=1][&status=0][&missing=<substr>]` (mock parent, dev server only). Tests: `npx vitest run` here. Root `tsc` covers `src/`; `package.json` has no entry points.

| File | Purpose |
|------|---------|
| `index.html` | Vite entry shell; `<div id=root>` + `src/main.tsx`. See change: add-welcome-tutorial. |
| `package.json` | Private workspace `@blackbelt-technology/pi-dashboard-welcome`. Scripts `dev`, `build` (= `scripts/build-welcome.mjs`). Deps react 19, shared (protocol types). No tailwind. See change: add-welcome-tutorial. |
| `vite.aliases.ts` | Worktree-local alias of `pi-dashboard-shared` → `../shared/src` (hoisted symlink can escape to main checkout). Shared by vite + vitest. See change: add-welcome-tutorial. |
| `vite.config.ts` | `base:./`, react plugin, `inlineSingleFile()`, `define __WELCOME_LANG__="all"` (build script overrides per language), single-file build (`inlineDynamicImports`, no css split, inline assets). See change: add-welcome-tutorial. |
| `vitest.config.ts` | jsdom suite. Include `src/**/__tests__/**` + `scripts/__tests__/**`; setup `src/__tests__/setup.ts`; `define __WELCOME_LANG__="all"`. See change: add-welcome-tutorial. |
