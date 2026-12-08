# scripts/bundle-watch-paths.mjs — index

Prints the bundle freshness watch set, one repo-relative path per line: `packages/<dir>/src` + `package.json` per `BUNDLED_WORKSPACE_PKGS` entry (parsed from `bundle-server.mjs`) and per `piDashboard.bundledPlugins` id, plus `packages/server/package.json`, `packages/dist/index.html`, `bundle-server.mjs`. Test: `packages/shared/src/__tests__/bundle-watch-paths.test.ts`. See change: bundle-plugin-third-party-deps.
