import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
// Import via a relative workspace path so vite's esbuild config-loader bundles
// the plugin (and its transitive .ts deps) into the temp config bundle. Using
// the package specifier "@blackbelt-technology/dashboard-plugin-runtime"
// instead would externalize the module and hit ERR_MODULE_NOT_FOUND because
// the runtime ships raw .ts (no compiled dist) and Node can't resolve
// `.js`-extensioned internal imports back to `.ts` at runtime.
import { viteDashboardPluginsPlugin } from "../dashboard-plugin-runtime/src/vite-plugin/index.js";
import { pdfjsAssetsPlugin } from "./pdfjs-assets-plugin.js";
import { trustedTypesDevPlugin } from "./trusted-types-dev-plugin.js";

/**
 * Resolve the dashboard HTTP port for Vite proxy targets.
 *
 * Resolution order:
 *   1. PI_DASHBOARD_PORT env var (if set and parseable as 1–65535)
 *   2. /tmp/dash-dev-port marker file (dash-dev.sh writes this)
 *   3. port field from ~/.pi/dashboard/config.json
 *   4. Fallback: 8000
 *
 * Errors (missing config, bad JSON, invalid env) are silently swallowed;
 * the dev server starts with the fallback port.
 */
function resolveDashboardPort(): number {
  // 1. Env var
  const envPort = process.env.PI_DASHBOARD_PORT;
  if (envPort !== undefined) {
    const parsed = parseInt(envPort, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
      return parsed;
    }
  }
  // 2. dash-dev.sh marker file
  try {
    const raw = fs.readFileSync("/tmp/dash-dev-port", "utf-8").trim();
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
      return parsed;
    }
  } catch {
    // File missing or unreadable — fall through
  }
  // 3. Config file
  try {
    const configPath = path.join(os.homedir(), ".pi", "dashboard", "config.json");
    const raw = fs.readFileSync(configPath, "utf-8");
    const cfg = JSON.parse(raw);
    if (typeof cfg.port === "number" && Number.isFinite(cfg.port) && cfg.port >= 1 && cfg.port <= 65535) {
      return cfg.port;
    }
  } catch {
    // Missing file, bad JSON, wrong shape — fall through
  }
  // 4. Fallback
  return 8000;
}

const DASHBOARD_PORT = resolveDashboardPort();

/** Host shim entries (src/host-shims/<name>.ts → dist/host/<name>.js); keep in lock-step with HOST_IMPORT_MAP_IMPORTS. */
const HOST_SHIMS = [
  "react",
  "react-jsx-runtime",
  "react-dom",
  "react-dom-client",
  "runtime",
  "embedded-app",
  "app-kit-react",
  "wouter",
] as const;

/** Matches a module of one of the npm packages, or a path fragment that starts with `/`. Forward slashes on every OS. */
const inPackages = (...names: string[]) => {
  const parts = names.map((name) => (name.startsWith("/") ? name : `/node_modules/${name}/`));
  return (id: string) => {
    const file = id.replaceAll("\\", "/");
    return parts.some((part) => file.includes(part));
  };
};
const isEntrySource = inPackages("/packages/client/src/main.tsx", "/packages/client/src/host-shims/");

/**
 * Chunk rules (change: upgrade-build-toolchain, design D2). A Rolldown group also takes the DEPENDENCIES of its
 * members, so order decides everything: whatever the first page needs is taken by a higher priority before any lazy
 * library can pull it into its own chunk. Otherwise that lazy chunk becomes a static import of the first page
 * (Monaco alone is ~1 MB gzipped). Because no group is left with a dependency in a lower one, chunks never import
 * each other. A new lazy library gets priority 10.
 *
 * Do not set `includeDependenciesRecursively: false`: the page stays blank (wrong execution order).
 */
const CHUNK_GROUPS = [
  // An eager leaf. `vite/preload-helper` is the wrapper of every dynamic `import()`; next to its heaviest importer it
  // would make that chunk eager. See change: fix-monaco-eager-preload.
  { name: "react-vendor", priority: 40, test: inPackages("react", "react-dom", "scheduler", "/preload-helper") },
  // react-syntax-highlighter is in `markdown` because MarkdownContent.tsx statically imports both.
  {
    name: "markdown",
    priority: 30,
    test: inPackages("react-markdown", "remark-gfm", "rehype-raw", "dompurify", "react-syntax-highlighter"),
  },
  // The npm `diff` package is on the hot chat path (`lineDelta.ts`), so it stays out of the lazy `diff` chunk. The
  // name must NOT start with `diff`: the build guard matches /^diff-/. See change: add-lazy-terminal-diff-bootstrap.
  { name: "jsdiff", priority: 30, test: inPackages("diff") },
  { name: "util", priority: 30, test: inPackages("fuse.js", "qrcode", "wouter") },
  // Keeps the entry chunk under its cap (mdi-chunk-size.test.ts).
  { name: "runtime", priority: 25, test: inPackages("/packages/dashboard-plugin-runtime/src/", "/packages/app-kit/src/") },
  // Everything else that loads before the first render. With the entry sources left out, Rolldown folds this group
  // into the entry chunk `index`, the one the entry cap measures.
  { name: "app", priority: 20, tags: ["$initial" as const], test: (id: string) => !isEntrySource(id) },
  // Lazy libraries. No `@mdi/js` rule on purpose: named icons tree-shake into `app`, the full set loads through
  // `@mdi/js/commonjs/mdi.js`. See change: harden-ios-safari-memory-and-ws-diagnostics.
  {
    name: "diff",
    priority: 10,
    test: inPackages("@git-diff-view/core", "@git-diff-view/file", "@git-diff-view/lowlight", "@git-diff-view/react"),
  },
  { name: "xterm", priority: 10, test: inPackages("@xterm/xterm", "@xterm/addon-attach", "@xterm/addon-fit") },
  // Lazy math engine (lib/preview/math-engine.ts). See change: shrink-client-entry-lazy-islands.
  { name: "katex", priority: 10, test: inPackages("katex", "rehype-katex") },
  // Only MonacoBuffer imports it, on the first text file. See change: add-internal-monaco-editor-pane.
  { name: "monaco", priority: 10, test: inPackages("monaco-editor", "@monaco-editor/react") },
];

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    viteDashboardPluginsPlugin(path.resolve(import.meta.dirname, "../..")),
    trustedTypesDevPlugin(path.resolve(import.meta.dirname, "../..")),
    pdfjsAssetsPlugin(),
  ],
  root: "src",
  // publicDir is resolved relative to `root` (= packages/client/src/), so three
  // `../` hops are needed to reach the project-root public/ directory which
  // holds icon-192.png, manifest.json, sw.js, etc.
  publicDir: "../../../public",
  resolve: {
    // plugin-react 5+ no longer does this; two React copies break every hook.
    dedupe: ["react", "react-dom"],
    alias: {
      "@blackbelt-technology/pi-dashboard-shared": path.resolve(import.meta.dirname, "../shared/src"),
      "@blackbelt-technology/pi-dashboard-client-utils": path.resolve(import.meta.dirname, "../client-utils/src"),
      // app-kit ships dist-only exports; `<EmbeddedApp>` (runtime
      // `./embedded-app`) imports its React half, so resolve it to source
      // (no prebuilt dist needed). `/react` MUST precede the bare key (alias
      // matches by prefix). See change: add-plugin-app-host.
      "@blackbelt-technology/pi-dashboard-app-kit/react": path.resolve(import.meta.dirname, "../app-kit/src/react/index.ts"),
      "@blackbelt-technology/pi-dashboard-app-kit": path.resolve(import.meta.dirname, "../app-kit/src/index.ts"),
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // Split the main bundle so no single chunk exceeds ~500 KB. This avoids
    // zrok / free-tunnel aborts on large static assets and improves caching
    // (only changed chunks invalidate).
    rolldownOptions: {
      // Host shims (design D9/D21, task 6.3): one extra entry per import-map specifier, emitted at
      // exactly `host/<name>.js` (no hash — the server's static import map names them). They
      // re-export the app's own react / dashboard-plugin-runtime instances (shared chunks), so a
      // runtime plugin and the shell run ONE React. `exports-only` keeps each shim's export surface.
      input: {
        index: path.resolve(import.meta.dirname, "src/index.html"),
        ...Object.fromEntries(
          HOST_SHIMS.map((name) => [`host/${name}`, path.resolve(import.meta.dirname, `src/host-shims/${name}.ts`)]),
        ),
      },
      preserveEntrySignatures: "exports-only",
      output: {
        entryFileNames: (chunk: { name: string }) =>
          chunk.name.startsWith("host/") ? "[name].js" : "assets/[name]-[hash].js",
        codeSplitting: { groups: CHUNK_GROUPS },
      },
    },
    // Raise the warning limit — mermaid and cytoscape chunks are already
    // code-split by vite's dynamic-import detection and don't need further
    // splitting.
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 3000,
    hmr: {
      // HMR WebSocket must connect directly to Vite's port, not the dashboard's.
      clientPort: 3000,
    },
    proxy: {
      "/api": `http://localhost:${DASHBOARD_PORT}`,
      "/ws": {
        target: `ws://localhost:${DASHBOARD_PORT}`,
        ws: true,
      },
    },
  },
});
