# vite.preload-main.config.ts — index

Vite config for the main-window preload build. Entry `src/preload-main.ts`, CJS output, same externals as `vite.preload.config.ts`. Pins `rollupOptions.output.entryFileNames: "[name].js"` — `main.ts` `getMainPreloadPath()` loads `preload-main.js`; Forge 8 would emit `.cjs` and the window would silently run with no `window.piDashboard`. See change: refresh-electron-bundled-components.
