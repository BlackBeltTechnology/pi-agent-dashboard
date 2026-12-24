/**
 * Tests for the dual-write (packages[] + dashboardPluginBridges) and
 * reconciliation behaviour added by change `fix-pi-flows-end-to-end`
 * Group 1.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deregisterPluginBridge,
  ensurePackageEntry,
  listManagedPackageOwnership,
  reconcilePluginBridgePackages,
  registerPluginBridge,
  removePackageEntry,
} from "../plugin-bridge-register.js";

let tmpDir: string;
let homedir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-bridge-pkg-test-"));
  homedir = tmpDir;
  delete process.env.PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE;
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE;
});

function settingsPath() {
  return path.join(homedir, ".pi", "agent", "settings.json");
}

function readSettings(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(settingsPath(), "utf-8"));
}

function writeSettings(s: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2) + "\n");
}

// ─────────────────────────────────────────────────────────────────────────
// Pure helpers
// ─────────────────────────────────────────────────────────────────────────

describe("ensurePackageEntry / removePackageEntry (pure)", () => {
  it("adds new entry and records ownership", () => {
    const packages: unknown[] = [];
    const ownership: Record<string, string> = {};
    const added = ensurePackageEntry(packages, ownership, "/a", "dashboard-x");
    expect(added).toBe(true);
    expect(packages).toEqual(["/a"]);
    expect(ownership).toEqual({ "/a": "dashboard-x" });
  });

  it("is idempotent (no-op when present)", () => {
    const packages: unknown[] = ["/a"];
    const ownership: Record<string, string> = { "/a": "dashboard-x" };
    const added = ensurePackageEntry(packages, ownership, "/a", "dashboard-x");
    expect(added).toBe(false);
    expect(packages).toEqual(["/a"]);
  });

  it("records ownership for pre-existing user entry without duplicating", () => {
    const packages: unknown[] = ["/a"]; // user added
    const ownership: Record<string, string> = {};
    const added = ensurePackageEntry(packages, ownership, "/a", "dashboard-x");
    expect(added).toBe(false);
    expect(packages).toEqual(["/a"]);
    expect(ownership).toEqual({ "/a": "dashboard-x" });
  });

  it("removes only owned entries; leaves user entries", () => {
    const packages: unknown[] = ["/user", "/a"];
    const ownership: Record<string, string> = { "/a": "dashboard-x" };
    const removed = removePackageEntry(packages, ownership, "dashboard-x");
    expect(removed).toBe(true);
    expect(packages).toEqual(["/user"]);
    expect(ownership).toEqual({});
  });

  it("multi-owner round trip", () => {
    const packages: unknown[] = [];
    const ownership: Record<string, string> = {};
    ensurePackageEntry(packages, ownership, "/a", "dashboard-x");
    ensurePackageEntry(packages, ownership, "/b", "dashboard-y");
    expect(packages).toEqual(["/a", "/b"]);
    removePackageEntry(packages, ownership, "dashboard-x");
    expect(packages).toEqual(["/b"]);
    expect(ownership).toEqual({ "/b": "dashboard-y" });
  });

  it("handles object-form PackageSource entries", () => {
    const packages: unknown[] = [{ source: "/a" }];
    const ownership: Record<string, string> = {};
    const added = ensurePackageEntry(packages, ownership, "/a", "dashboard-x");
    expect(added).toBe(false);
    expect(packages).toEqual([{ source: "/a" }]);
    expect(ownership).toEqual({ "/a": "dashboard-x" });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Dual-write end-to-end
// ─────────────────────────────────────────────────────────────────────────

describe("registerPluginBridge dual-write", () => {
  it("writes both dashboardPluginBridges AND packages[] entries", () => {
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    const s = readSettings();
    expect((s.dashboardPluginBridges as Record<string, string>)["dashboard-demo"]).toBe(
      "/abs/bridge.js",
    );
    expect(s.packages).toContain("/abs/bridge.js");
    expect(
      (s._dashboardManagedPackages as Record<string, string>)["/abs/bridge.js"],
    ).toBe("dashboard-demo");
  });

  it("env escape hatch skips packages[] write", () => {
    process.env.PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE = "1";
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    const s = readSettings();
    expect((s.dashboardPluginBridges as Record<string, string>)["dashboard-demo"]).toBe(
      "/abs/bridge.js",
    );
    expect(s.packages ?? []).not.toContain("/abs/bridge.js");
  });

  it("idempotent across repeated registration", () => {
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    const s = readSettings();
    const pkgs = s.packages as unknown[];
    expect(pkgs.filter((e) => e === "/abs/bridge.js")).toHaveLength(1);
  });

  it("preserves user-added packages entry on conflict-free re-register", () => {
    writeSettings({ packages: ["/user/pkg"] });
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    const s = readSettings();
    expect(s.packages).toEqual(["/user/pkg", "/abs/bridge.js"]);
  });
});

describe("deregisterPluginBridge dual-remove", () => {
  it("removes both dashboardPluginBridges AND packages[] entries; keeps user entries", () => {
    writeSettings({ packages: ["/user/pkg"] });
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    deregisterPluginBridge("demo", { homedir });
    const s = readSettings();
    expect((s.dashboardPluginBridges as Record<string, string>)["dashboard-demo"]).toBeUndefined();
    expect(s.packages).toEqual(["/user/pkg"]);
    expect((s._dashboardManagedPackages as Record<string, string>)["/abs/bridge.js"]).toBeUndefined();
  });

  it("no-op when plugin never registered", () => {
    writeSettings({ packages: ["/user/pkg"] });
    deregisterPluginBridge("ghost", { homedir });
    const s = readSettings();
    expect(s.packages).toEqual(["/user/pkg"]);
  });
});

describe("reconcilePluginBridgePackages", () => {
  /** Reconcile only adds bridges whose file exists. */
  function bridgeFile(name: string): string {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, "// bridge");
    return p;
  }

  it("adds missing packages[] entry for pre-existing dashboardPluginBridges key", () => {
    const bridge = bridgeFile("bridge.js");
    writeSettings({
      dashboardPluginBridges: { "dashboard-demo": bridge },
      packages: ["/user/pkg"],
    });
    const summary = reconcilePluginBridgePackages({ homedir });
    expect(summary).toEqual([
      { pluginId: "demo", bridgePath: bridge, action: "added" },
    ]);
    const s = readSettings();
    expect(s.packages).toContain(bridge);
    expect(
      (s._dashboardManagedPackages as Record<string, string>)[bridge],
    ).toBe("dashboard-demo");
  });

  it("is idempotent — second run produces no mutation", () => {
    const bridge = bridgeFile("bridge.js");
    writeSettings({
      dashboardPluginBridges: { "dashboard-demo": bridge },
    });
    reconcilePluginBridgePackages({ homedir });
    const summary = reconcilePluginBridgePackages({ homedir });
    expect(summary).toEqual([
      { pluginId: "demo", bridgePath: bridge, action: "already" },
    ]);
  });

  it("env escape hatch produces empty summary and no writes", () => {
    const bridge = bridgeFile("bridge.js");
    process.env.PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE = "1";
    writeSettings({
      dashboardPluginBridges: { "dashboard-demo": bridge },
    });
    const summary = reconcilePluginBridgePackages({ homedir });
    expect(summary).toEqual([]);
    const s = readSettings();
    expect(s.packages ?? []).not.toContain(bridge);
  });

  it("preserves user packages while reconciling multiple managed bridges", () => {
    const x = bridgeFile("x.js");
    const y = bridgeFile("y.js");
    writeSettings({
      dashboardPluginBridges: {
        "dashboard-x": x,
        "dashboard-y": y,
      },
      packages: ["/user/a", { source: "/user/b" }],
    });
    reconcilePluginBridgePackages({ homedir });
    const s = readSettings();
    expect(s.packages).toEqual(["/user/a", { source: "/user/b" }, x, y]);
  });

  it("skips a bridge whose file is missing, warns, and still heals the others", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const live = bridgeFile("live.js");
    const gone = path.join(tmpDir, "gone.js");
    writeSettings({
      dashboardPluginBridges: { "dashboard-gone": gone, "dashboard-live": live },
      packages: ["/user/pkg"],
    });
    const summary = reconcilePluginBridgePackages({ homedir });
    expect(summary).toEqual([
      { pluginId: "gone", bridgePath: gone, action: "missing" },
      { pluginId: "live", bridgePath: live, action: "added" },
    ]);
    const s = readSettings();
    expect(s.packages).toEqual(["/user/pkg", live]);
    expect(s._dashboardManagedPackages).toEqual({ [live]: "dashboard-live" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(gone);
    warn.mockRestore();
  });

  it("does not write settings.json when the only bridge is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeSettings({ dashboardPluginBridges: { "dashboard-gone": path.join(tmpDir, "gone.js") } });
    const before = fs.readFileSync(settingsPath(), "utf-8");
    reconcilePluginBridgePackages({ homedir });
    expect(fs.readFileSync(settingsPath(), "utf-8")).toBe(before);
    warn.mockRestore();
  });
});

describe("listManagedPackageOwnership", () => {
  it("returns empty map when nothing registered", () => {
    expect(listManagedPackageOwnership({ homedir })).toEqual({});
  });

  it("returns ownership map after dual-write registration", () => {
    registerPluginBridge("demo", "/abs/bridge.js", { homedir });
    expect(listManagedPackageOwnership({ homedir })).toEqual({
      "/abs/bridge.js": "dashboard-demo",
    });
  });
});
