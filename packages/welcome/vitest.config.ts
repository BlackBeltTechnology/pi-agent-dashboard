import path from "node:path";
import { defineConfig } from "vitest/config";
import { PARALLEL_MAX_WORKERS } from "../../vitest.workers";
import { aliases } from "./vite.aliases";

export default defineConfig({
  resolve: { alias: aliases, dedupe: ["react", "react-dom"] },
  define: { __WELCOME_LANG__: JSON.stringify("all") },
  esbuild: { jsx: "automatic" },
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}", "scripts/__tests__/**/*.test.ts"],
    environment: "jsdom",
    pool: "forks",
    maxWorkers: PARALLEL_MAX_WORKERS,
    testTimeout: 30_000,
    setupFiles: [path.resolve(__dirname, "src/__tests__/setup.ts")],
  },
});
