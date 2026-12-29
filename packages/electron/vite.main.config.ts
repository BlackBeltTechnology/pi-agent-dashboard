import { builtinModules } from "node:module";
import { defineConfig } from "vite";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { mainBundleGuard } from "./scripts/main-bundle-guard.mjs";

// Externalize all Node.js builtins (node:fs, node:path, etc.) and Electron
const nodeExternals = [
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
  "electron",
  // Nothing else: the asar has no `node_modules`, so third-party modules are
  // bundled (`ws`, `electron-updater`). See change: fix-electron-updater-packaging.
];

export default defineConfig({
  // Fails the build on an external module or a leftover `require` in the output.
  // See change: fix-electron-updater-packaging.
  plugins: [mainBundleGuard()],
  // `ws` is bundled (operator browser host shim). Vite stubs its optional peer
  // deps `bufferutil` / `utf-8-validate` as an EMPTY object, which ws would then
  // call (`unmask is not a function`). Statically disable them → pure-JS path.
  // See change: add-operator-browser-relay.
  define: {
    "process.env.WS_NO_BUFFER_UTIL": '"1"',
    "process.env.WS_NO_UTF_8_VALIDATE": '"1"',
  },
  build: {
    outDir: ".vite/build",
    lib: {
      entry: "src/main.ts",
      formats: ["es"],
      fileName: () => "main.js",
    },
    rolldownOptions: {
      // A bundled `require` of a Node module then goes through `createRequire`; otherwise it throws in ES module
      // output (`sax`, via electron-updater, has `try { require("stream") }`). Forge sets a Node target too, but the
      // E2E dev build runs plain `vite build`. See change: upgrade-build-toolchain (D5).
      platform: "node",
      external: nodeExternals,
    },
  },
});
