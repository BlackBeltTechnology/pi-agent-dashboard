import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { inlineSingleFile } from "./scripts/inline-single-file.mjs";
import { aliases } from "./vite.aliases";

/**
 * Welcome tutorial app. Dev: `vite` (use `?mock=1` — there is no dashboard parent). Build: one
 * single-file `index.html` per language via `scripts/build-welcome.mjs`, which overrides
 * `__WELCOME_LANG__` per language. `"all"` (dev default) bundles every catalog.
 * See change: add-welcome-tutorial (design D2/D3).
 */
export default defineConfig({
  base: "./",
  plugins: [react({ include: [/\.[tj]sx?$/] }), inlineSingleFile()],
  resolve: { alias: aliases, dedupe: ["react", "react-dom"] },
  define: { __WELCOME_LANG__: JSON.stringify("all") },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: 4000,
    // Single-file output: `import()` stays lazy-evaluated but every chapter lands in the one script.
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
