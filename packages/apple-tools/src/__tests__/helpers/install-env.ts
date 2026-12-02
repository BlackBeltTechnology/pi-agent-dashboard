/**
 * Shared installer-test fixtures: in-memory config IO, the real MCP config service over it,
 * and an all-injected `InstallerEnv`. Used by `install.test.ts` and `install.budget.test.ts`.
 * See change: migrate-budget-assertions (B-apple-01, B-apple-02).
 */
import {
  type ConfigIO,
  createMcpClientConfigService,
  type McpClientConfigService,
} from "@blackbelt-technology/pi-dashboard-mcp-core";
import type { BrewResult, InstallerEnv } from "../../install.js";

export const DEFAULT_SERVER = "/Applications/iMCP.app/Contents/MacOS/imcp-server";
export const HOME = "/home/tester";
export const GLOBAL = "/cfg/mcp.json";

/** In-memory config IO with write tracking. */
export function memIO(files: Record<string, string> = {}): ConfigIO & {
  writes: string[];
  store: Record<string, string>;
} {
  const store = { ...files };
  const writes: string[] = [];
  return {
    store,
    writes,
    readFile: (p) => (p in store ? store[p] : null),
    writeFileAtomic: (p, c) => {
      store[p] = c;
      writes.push(p);
    },
  };
}


/** Build the real service over the in-memory IO (write-only paths only). */
export function makeService(io: ConfigIO): McpClientConfigService {
  return createMcpClientConfigService({ configIO: io, knownCwds: () => [], paths: { globalPath: () => GLOBAL, projectPath: (cwd) => `${cwd}/.pi/mcp.json` } });
}

export function makeEnv(overrides: Partial<InstallerEnv> = {}): InstallerEnv {
  return {
    platform: "darwin",
    homedir: HOME,
    probeOsVersion: () => "15.3",
    pathExists: () => false,
    brewPath: () => "/opt/homebrew/bin/brew",
    runBrewCask: () => ({ code: 0, stderr: "" }) as BrewResult,
    mcps: makeService(memIO()),
    ...overrides,
  };
}
