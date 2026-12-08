# vite.preload.config.ts — index

Vite config for Electron preload build. Entry `src/preload.ts`, CJS output. Externalizes Node builtins + `node:` prefixes + `electron`. Pins `rollupOptions.output.entryFileNames: "[name].js"` — Forge 8 plugin default is `[name].cjs` but `remote-connect-window.ts` loads `preload.js`. Pin asserted in `forge-config-windows-version.test.ts`; output checked by `scripts/assert-packaged-preloads.mjs`. See change: refresh-electron-bundled-components.
