/**
 * Manifest `platforms` loader skip. See change: add-platform-scoped-plugin-requirements (design D3).
 * The fake plugin lists an OS other than the running one, so the suite is host-independent.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDiscoveryCache,
  clearStatusStore,
  discoverPlugins,
  getPluginStatusStore,
  loadServerEntries,
  refreshRequirementProbesFor,
} from "../server/loader.js";
import type { ServerPluginContext } from "../server/server-context.js";

const OSES = ["darwin", "linux", "win32"] as const;
const other = OSES.find((o) => o !== process.platform) ?? "darwin";
const here = OSES.find((o) => o === process.platform) ?? "linux";

describe("loader — manifest platforms", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "uplat-"));
    clearDiscoveryCache();
    clearStatusStore();
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    clearDiscoveryCache();
    clearStatusStore();
    vi.restoreAllMocks();
  });

  function writePlugin(name: string, manifest: Record<string, unknown>) {
    const pkgDir = path.join(tmpDir, "packages", name);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name, "pi-dashboard-plugin": manifest }));
    fs.writeFileSync(path.join(pkgDir, "server.mjs"), "export default async () => {};");
  }
  const fakeCtx = () => new Proxy({} as ServerPluginContext, { get: () => () => undefined });

  async function load(created: string[], isEnabled = () => true) {
    await loadServerEntries({
      createContext: (p) => {
        created.push(p.manifest.id);
        return fakeCtx();
      },
      isEnabled,
      repoRoot: tmpDir,
    });
    return getPluginStatusStore();
  }

  it("an unsupported OS: no server entry, no error, flagged unsupportedPlatform", async () => {
    writePlugin("uns", {
      id: "uns",
      displayName: "Uns",
      claims: [{ slot: "toast", component: "X" }],
      server: "./server.mjs",
      platforms: [other],
    });
    const created: string[] = [];
    const status = (await load(created)).getStatus("uns");
    expect(created).not.toContain("uns");
    expect(status).toMatchObject({ enabled: true, loaded: false, unsupportedPlatform: true, hostPlatform: process.platform });
    expect(status?.error).toBeUndefined();
  });

  it("an unsupported OS is flagged even when the user disabled the plugin", async () => {
    writePlugin("uns", { id: "uns", displayName: "Uns", claims: [], server: "./server.mjs", platforms: [other] });
    const status = (await load([], () => false)).getStatus("uns");
    expect(status).toMatchObject({ enabled: false, loaded: false, unsupportedPlatform: true });
  });

  it("requirements of an unsupported plugin are never probed or reported", async () => {
    writePlugin("uns", {
      id: "uns",
      displayName: "Uns",
      claims: [],
      server: "./server.mjs",
      platforms: [other],
      requires: { binaries: ["definitely-missing-tool"] },
    });
    await load([]);
    const plugins = discoverPlugins(tmpDir);
    const toolRegistry = { resolve: vi.fn(() => ({ ok: false })) };
    await refreshRequirementProbesFor(plugins, { toolRegistry });
    expect(toolRegistry.resolve).not.toHaveBeenCalled();
    const status = getPluginStatusStore().getStatus("uns");
    expect(status?.requirements).toBeUndefined();
    expect(status?.missingRequirements ?? []).toEqual([]);
    expect(status?.unsupportedPlatform).toBe(true);
  });

  it("a listed OS loads normally with no flag", async () => {
    writePlugin("sup", { id: "sup", displayName: "Sup", claims: [], server: "./server.mjs", platforms: [here, other] });
    const created: string[] = [];
    const status = (await load(created)).getStatus("sup");
    expect(created).toContain("sup");
    expect(status?.unsupportedPlatform).toBeUndefined();
  });

  it("a manifest without platforms loads as before", async () => {
    writePlugin("plain", { id: "plain", displayName: "Plain", claims: [], server: "./server.mjs" });
    const created: string[] = [];
    const status = (await load(created)).getStatus("plain");
    expect(created).toContain("plain");
    expect(status?.unsupportedPlatform).toBeUndefined();
    expect(status?.hostPlatform).toBeUndefined();
  });

  it("a dependent of an unsupported plugin reports it as a missing dep", async () => {
    writePlugin("uns", { id: "uns", displayName: "Uns", claims: [], platforms: [other] });
    writePlugin("dep", { id: "dep", displayName: "Dep", claims: [], dependsOn: ["uns"] });
    const status = (await load([])).getStatus("dep");
    expect(status).toMatchObject({ loaded: false, missingDeps: ["uns"] });
  });
});
