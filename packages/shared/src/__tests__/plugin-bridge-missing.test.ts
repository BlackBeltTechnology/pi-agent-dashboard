/**
 * Detecting and restoring plugin bridges that are registered with the dashboard
 * but absent from pi's `packages[]`. See change: warn-missing-plugin-bridges.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findMissingPluginBridges, restoreMissingPluginBridges } from "../plugin-bridge-register.js";

let dir: string;
let flows: string;
let roles: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "missing-bridge-"));
  flows = path.join(dir, "flows.ts");
  roles = path.join(dir, "roles.ts");
  for (const f of [flows, roles]) fs.writeFileSync(f, "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const bridges = () => ({ "dashboard-flows": flows, "dashboard-roles": roles });

describe("findMissingPluginBridges", () => {
  it("reports only bridges absent from packages[] (string and object entries count as present)", () => {
    expect(findMissingPluginBridges({ dashboardPluginBridges: bridges(), packages: [{ source: roles }] })).toEqual([
      { pluginId: "flows", path: flows },
    ]);
    expect(findMissingPluginBridges({ dashboardPluginBridges: bridges(), packages: [flows, roles] })).toEqual([]);
  });

  it("ignores a bridge whose file is gone", () => {
    fs.rmSync(flows);
    expect(findMissingPluginBridges({ dashboardPluginBridges: bridges(), packages: [roles] })).toEqual([]);
  });

  it("reports nothing when the packages[] write is switched off", () => {
    vi.stubEnv("PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE", "1");
    expect(findMissingPluginBridges({ dashboardPluginBridges: bridges() })).toEqual([]);
  });

  it.each([null, [], "x", {}, { dashboardPluginBridges: { "dashboard-x": 5 } }])("tolerates %j", (settings) => {
    expect(findMissingPluginBridges(settings)).toEqual([]);
  });
});

describe("restoreMissingPluginBridges", () => {
  it("adds the missing entries with their ownership record and leaves the rest alone", () => {
    const before = { theme: "dark", dashboardPluginBridges: bridges(), packages: ["npm:user", { source: roles, extensions: [] }] };
    const input = structuredClone(before);
    const { settings, restored } = restoreMissingPluginBridges(input);
    expect(restored).toEqual([{ pluginId: "flows", path: flows }]);
    expect(settings).toEqual({
      ...before,
      packages: [...before.packages, flows],
      _dashboardManagedPackages: { [flows]: "dashboard-flows" },
    });
    expect(input).toEqual(before);
  });
});
