# scripts/assert-bundle-layout.mjs — index

Built-bundle layout gate. `checkBundleLayout(serverDir)` → `{ok, errors[]}`: `packages/` == `[dist]`, `node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` exists, `package.json#workspaces` is `[]` (the bundled-root marker `findMonorepoRoot` stops at). CLI default dir `packages/electron/resources/server`. Run in `_electron-build.yml` after `Assert bundled plugins complete`. See change: slim-windows-install-file-count.
