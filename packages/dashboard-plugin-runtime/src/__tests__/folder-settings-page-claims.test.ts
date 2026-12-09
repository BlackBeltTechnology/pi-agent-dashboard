/**
 * `folder-settings-page` claim pipeline: registry generation (vite plugin) and registry hash.
 * See change: redesign-kb-folder-page-and-stale-resolver (task 2.1).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginManifest } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearDiscoveryCache, deterministicSerializePlugins, pluginRegistryHash } from "../server/loader.js";

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "folder-page-claims-"));
  clearDiscoveryCache();
  fs.mkdirSync(path.join(tmpDir, "packages", "client", "src", "generated"), { recursive: true });
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  clearDiscoveryCache();
});

function writePlugin(name: string, m: Record<string, unknown>, source: string) {
  const pkgDir = path.join(tmpDir, "packages", name);
  fs.mkdirSync(path.join(pkgDir, "src", "client"), { recursive: true });
  fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name, "pi-dashboard-plugin": { ...m, client: "./src/client/index.tsx" } }));
  fs.writeFileSync(path.join(pkgDir, "src", "client", "index.tsx"), source);
}

async function generate(): Promise<string> {
  const { viteDashboardPluginsPlugin } = await import("../vite-plugin/index.js");
  await (viteDashboardPluginsPlugin(tmpDir) as { buildStart?: () => void }).buildStart?.();
  const out = path.join(tmpDir, "packages", "client", "src", "generated", "plugin-registry.tsx");
  return fs.existsSync(out) ? fs.readFileSync(out, "utf-8") : "";
}

const SRC = "export function Page() { return null; }\nexport function Pill() { return null; }\n";
const claim = (over: Record<string, unknown> = {}) => ({ slot: "folder-settings-page", component: "Page", label: "Knowledge base", ...over });

describe("registry generation — folder-settings-page", () => {
  it("emits label, description, icon and the badge component onto the claim entry", async () => {
    writePlugin("kb-plugin", { id: "kb", displayName: "KB", claims: [claim({ description: "Sources", icon: "M0 0h24v24H0z", badgeComponent: "Pill" })] }, SRC);
    const content = await generate();
    expect(content).toMatch(/import \{[^}]*\bPage\b[^}]*\bPill\b[^}]*\}/);
    expect(content).toContain('label: "Knowledge base"');
    expect(content).toContain('description: "Sources"');
    expect(content).toContain('icon: "M0 0h24v24H0z"');
    expect(content).toContain('badgeComponentName: "Pill", BadgeComponent: Pill');
    expect(content).toContain("Component: Page");
  });

  it("a badge component the entry does not export fails generation naming plugin + export", async () => {
    writePlugin("kb-plugin", { id: "kb", displayName: "KB", claims: [claim({ badgeComponent: "Missing" })] }, SRC);
    await expect(generate()).rejects.toThrow(/"kb"[\s\S]*badgeComponent "Missing"/);
  });
});

describe("registry hash — folder-settings-page", () => {
  const plugin = (over: Record<string, unknown>) => [{ manifest: { id: "p", displayName: "p", claims: [claim(over)] } as PluginManifest }];

  it.each([
    ["label", { label: "A" }, { label: "B" }],
    ["description", { description: "A" }, { description: "B" }],
    ["badgeComponent", { badgeComponent: "A" }, { badgeComponent: "B" }],
    ["icon", { icon: "M0" }, { icon: "M1" }],
  ])("a %s-only edit changes the hash", (_n, a, b) => {
    expect(pluginRegistryHash(plugin(a))).not.toBe(pluginRegistryHash(plugin(b)));
  });

  it("other slots do not serialize the new fields (no hash churn)", () => {
    const other = [{ manifest: { id: "p", displayName: "p", claims: [{ slot: "tool-renderer", toolName: "t", component: "X", icon: "M0" }] } as PluginManifest }];
    const ser = deterministicSerializePlugins(other);
    expect(ser).not.toContain("badgeComponent");
    expect(ser).not.toContain('"icon"');
  });
});
