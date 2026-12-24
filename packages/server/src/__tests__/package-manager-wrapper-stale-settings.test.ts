/**
 * A package operation must write `packages[]` from the CURRENT settings.json,
 * not from a cached snapshot (#1362). Uses pi's REAL package manager and a local
 * package, so no network. HOME is the test runner's temp dir.
 *
 * See change: fix-plugin-bridge-entry-loss.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PackageManagerWrapper } from "../package/package-manager-wrapper.js";

const agentDir = path.join(os.homedir(), ".pi", "agent");
const settingsPath = path.join(agentDir, "settings.json");
const BRIDGE = "/opt/pi-agent-dashboard/packages/flows-plugin/src/bridge/index.ts";

let work: string;
let before: string | null;

const writePackages = (packages: string[]) => writeFileSync(settingsPath, JSON.stringify({ packages }));
const readPackages = (): string[] => JSON.parse(readFileSync(settingsPath, "utf-8")).packages ?? [];
function localPackage(name: string): string {
  const dir = path.join(work, name);
  mkdirSync(dir);
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  return dir;
}

beforeEach(() => {
  work = mkdtempSync(path.join(os.tmpdir(), "pmw-stale-"));
  mkdirSync(agentDir, { recursive: true });
  try { before = readFileSync(settingsPath, "utf-8"); } catch { before = null; }
});
afterEach(() => {
  if (before === null) rmSync(settingsPath, { force: true });
  else writeFileSync(settingsPath, before);
  rmSync(work, { recursive: true, force: true });
});

describe("PackageManagerWrapper with settings.json changed behind its cache", () => {
  it("install keeps an entry added after the package manager was cached", async () => {
    writePackages(["npm:user-pkg"]);
    const wrapper = new PackageManagerWrapper();
    await wrapper.listInstalled("global", work); // caches the snapshot
    writePackages(["npm:user-pkg", BRIDGE]);

    await wrapper.run({ action: "install", source: localPackage("new-pkg"), scope: "global", cwd: work });

    await vi.waitFor(() => expect(readPackages().some((p) => p.includes("new-pkg"))).toBe(true), 20_000);
    expect(readPackages()).toEqual(expect.arrayContaining(["npm:user-pkg", BRIDGE]));
  });

  it("move to global keeps an entry added after the package manager was cached", async () => {
    const dir = localPackage("moved-pkg");
    const project = path.join(work, "project");
    mkdirSync(path.join(project, ".pi"), { recursive: true });
    writeFileSync(path.join(project, ".pi", "settings.json"), JSON.stringify({ packages: [dir] }));
    writePackages(["npm:user-pkg"]);
    const wrapper = new PackageManagerWrapper();
    await wrapper.listInstalled("global", project);
    writePackages(["npm:user-pkg", BRIDGE]);

    await wrapper.move({ entry: dir, fromScope: "local", toScope: "global", fromCwd: project });

    await vi.waitFor(() => expect(readPackages().some((p) => p.includes("moved-pkg"))).toBe(true), 20_000);
    expect(readPackages()).toEqual(expect.arrayContaining(["npm:user-pkg", BRIDGE]));
  });
});
