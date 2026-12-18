/**
 * A35 (task 8.10, seam: plugin bridge packages[] write): with the roles plugin
 * enabled, `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` keeps the roles
 * bridge path OUT of pi's `packages[]` (so a pi session never loads it and
 * session-side `@role` resolution is off) while `dashboardPluginBridges` still
 * records it; unset, the path is written. Clean temp HOME per case.
 * See change: extract-roles-from-core.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { syncPluginBridges } from "../plugin-bridge-register.js";

const ENV = "PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE";
/** The roles plugin's `bridge` entry (a path only — core never imports the plugin). */
const ROLES_BRIDGE = path.resolve(import.meta.dirname, "../../../roles-plugin/src/bridge/index.ts");

let homedir: string;
const saved = process.env[ENV];

beforeEach(() => {
  homedir = fs.mkdtempSync(path.join(os.tmpdir(), "roles-bridge-env-"));
  fs.mkdirSync(path.join(homedir, ".pi", "agent"), { recursive: true });
  fs.writeFileSync(path.join(homedir, ".pi", "agent", "settings.json"), "{}\n");
  delete process.env[ENV];
});

afterEach(() => {
  fs.rmSync(homedir, { recursive: true, force: true });
  if (saved === undefined) delete process.env[ENV];
  else process.env[ENV] = saved;
});

function settings(): { packages?: unknown[]; dashboardPluginBridges?: Record<string, string> } {
  return JSON.parse(fs.readFileSync(path.join(homedir, ".pi", "agent", "settings.json"), "utf8"));
}

const sync = () => syncPluginBridges([{ pluginId: "roles", bridgePath: ROLES_BRIDGE, enabled: true }], { homedir });

describe("A35: roles bridge packages[] write vs the env escape hatch", () => {
  it("env=1: packages[] lacks the roles bridge path; dashboardPluginBridges still names it", () => {
    process.env[ENV] = "1";
    sync();
    const s = settings();
    expect(s.packages ?? []).not.toContain(ROLES_BRIDGE);
    expect(s.dashboardPluginBridges?.["dashboard-roles"]).toBe(ROLES_BRIDGE);
  });

  it("unset: packages[] carries the roles bridge path", () => {
    sync();
    const s = settings();
    expect(s.packages).toContain(ROLES_BRIDGE);
    expect(s.dashboardPluginBridges?.["dashboard-roles"]).toBe(ROLES_BRIDGE);
  });
});
