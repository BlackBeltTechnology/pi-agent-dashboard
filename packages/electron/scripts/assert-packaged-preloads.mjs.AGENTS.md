# scripts/assert-packaged-preloads.mjs — index

CLI + `missingPreloads(buildDir)`/`REQUIRED_PRELOADS`: exits 1 naming every missing `preload.js` / `preload-main.js` under `.vite/build` (default) — exit 2 when the dir is absent. Run after `forge package` on every electron leg of `_electron-build.yml`. Tests: `src/__tests__/assert-packaged-preloads.test.ts`. See change: refresh-electron-bundled-components.
