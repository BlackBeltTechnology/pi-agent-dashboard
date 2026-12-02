/**
 * Fixtures for the `autoStartServer` suites: `makeDeps` (all-fake `AutoStartDeps` over a per-test lock dir),
 * `cfg`, the CLI paths and the readiness `BUDGET`. `dir` is a live binding reassigned by `setupLockDir()`'s hooks.
 * Shared by `server-auto-start-guarded.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-14).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, vi } from "vitest";
import type { AutoStartDeps } from "../../server-auto-start.js";

export const WORKTREE_CLI = "/repo/.worktrees/os-x/packages/server/src/cli.ts";
export const HOST_CLI = "/opt/pi-dashboard/packages/server/src/cli.ts";
export const BUDGET = 30_000;

export let dir: string;
/** Call once at module level of a test file: a fresh lock dir per test, mDNS off. */
export function setupLockDir(): void {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "autostart-flow-"));
    process.env["PI_DASHBOARD_NO_MDNS"] = "1";
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env["PI_DASHBOARD_NO_MDNS"];
  });
}

export function makeDeps(over: Partial<AutoStartDeps> = {}): AutoStartDeps {
  return {
    discoverDashboard: vi.fn().mockResolvedValue([]),
    isDashboardRunning: vi.fn().mockResolvedValue({ running: false }),
    launchServer: vi.fn().mockResolvedValue({ success: true, message: "ok", childPid: 4242 }),
    notify: vi.fn(),
    resolveCliPath: () => HOST_CLI,
    lockDir: dir,
    log: vi.fn(),
    readinessBudgetMs: BUDGET,
    lossPollIntervalMs: 5,
    resolveServerNode: async () => ({
      resolved: true,
      nodeBinary: "/fake/node26/bin/node",
      version: "v26.0.0",
      step: "path",
      range: ">=26.0.0 <27",
      trail: [],
    }),
    ...over,
  };
}

export const cfg = { piPort: 9999, port: 8000, autoStart: true };
