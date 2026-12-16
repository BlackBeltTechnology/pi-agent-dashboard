import path from "node:path";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    environment: "jsdom",
    // forks (not threads): `os.homedir()` ignores a worker thread's `process.env`,
    // so per-file HOME isolation needs a real process per file.
    pool: "forks",
    exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
    maxWorkers: PARALLEL_MAX_WORKERS,
    // The fs-watcher test waits on a debounced real `fs.watch`; contention headroom,
    // not a hang budget (mirrors packages/extension).
    testTimeout: 30_000,
    globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
    // Per-file HOME isolation: the roles `roles:*` handler tests and the
    // bindings watcher test all read/write the agent's role config under
    // `~/.pi/agent/` and clobber each other across parallel files without it.
    // See change: decouple-roles-plugin-bridge-wiring, parallelize-test-suite.
    setupFiles: [path.resolve(__dirname, "../shared/src/test-support/setup-home-perfile.ts")],
  },
});
