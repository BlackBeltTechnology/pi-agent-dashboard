import path from "node:path";
import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../vitest.workers";
import { forbiddenImports, swapModules } from "./scripts/specimen-build.mjs";
import { aliases } from "./vite.aliases.ts";

export default defineConfig({
  // Same module swaps / forbidden-import stubs as the shipped build, so specimen tests exercise what ships.
  plugins: [forbiddenImports(), swapModules()],
  resolve: { alias: aliases, dedupe: ["react", "react-dom"] },
  define: { __WELCOME_LANG__: JSON.stringify("all") },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}", "scripts/__tests__/**/*.test.ts"],
    environment: "jsdom",
    pool: "threads",
    maxWorkers: PARALLEL_MAX_WORKERS,
    testTimeout: 30_000,
    setupFiles: [path.resolve(import.meta.dirname, "src/__tests__/setup.ts")],
  },
});
