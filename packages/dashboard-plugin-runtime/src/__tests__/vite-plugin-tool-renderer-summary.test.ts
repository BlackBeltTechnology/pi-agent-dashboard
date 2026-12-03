/**
 * `tool-renderer` claim `summary` / `icon` / `displayCategory` through registry generation:
 * a missing `summary` export fails the plugin naming the field (E20); present fields are emitted.
 * See change: externalize-flows-and-subagents (D3).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearDiscoveryCache } from "../server/loader.js";

let tmpDir: string;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tool-renderer-summary-"));
  clearDiscoveryCache();
  fs.mkdirSync(path.join(tmpDir, "packages", "client", "src", "generated"), { recursive: true });
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  clearDiscoveryCache();
});

function writePlugin(claim: Record<string, unknown>, source: string) {
  const pkgDir = path.join(tmpDir, "packages", "alpha-plugin");
  fs.mkdirSync(path.join(pkgDir, "src", "client"), { recursive: true });
  const m = { id: "alpha", displayName: "A", toolCallCategories: [{ id: "agent", label: "Agent", default: true }], claims: [{ slot: "tool-renderer", toolName: "Agent", component: "Body", ...claim }] };
  fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: "alpha-plugin", "pi-dashboard-plugin": { ...m, client: "./src/client/index.tsx" } }));
  fs.writeFileSync(path.join(pkgDir, "src", "client", "index.tsx"), source);
}

async function generate(): Promise<string> {
  const { viteDashboardPluginsPlugin } = await import("../vite-plugin/index.js");
  await (viteDashboardPluginsPlugin(tmpDir) as { buildStart?: () => void }).buildStart?.();
  const out = path.join(tmpDir, "packages", "client", "src", "generated", "plugin-registry.tsx");
  return fs.existsSync(out) ? fs.readFileSync(out, "utf-8") : "";
}

const SRC = "export function Body() { return null; }\nexport function agentSummary() { return 'x'; }\n";

describe("registry generation — tool-renderer summary", () => {
  it("E20 a summary the entry does not export fails generation naming plugin and summary", async () => {
    writePlugin({ summary: "nonExistent" }, SRC);
    await expect(generate()).rejects.toThrow(/"alpha"[\s\S]*summary "nonExistent"/);
  });

  it("emits summary (as the entry export), icon and displayCategory onto the claim", async () => {
    writePlugin({ summary: "agentSummary", icon: "M0 0h24v24H0z", displayCategory: "agent" }, SRC);
    const content = await generate();
    expect(content).toMatch(/import \{[^}]*\bagentSummary\b[^}]*\}/);
    expect(content).toContain("summary: agentSummary");
    expect(content).toContain('icon: "M0 0h24v24H0z"');
    expect(content).toContain('displayCategory: "agent"');
  });
});
