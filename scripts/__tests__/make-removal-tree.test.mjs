/**
 * `scripts/make-removal-tree.mjs` (test-plan X1 support): the pure transforms drop exactly the two externalized
 * plugins, and a real run (copy only: no lockfile refresh, registry or git) yields a tree without either package.
 * See change: externalize-flows-and-subagents (task 5.7).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dropAllowlistRows, dropBundledPlugins, dropClientDeps, dropPublishEntries, REMOVED_NAMES } from "../make-removal-tree.mjs";

const SCRIPT = path.resolve(import.meta.dirname, "..", "make-removal-tree.mjs");
const [FLOWS, SUBAGENTS] = REMOVED_NAMES;
const tmp = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("make-removal-tree transforms", () => {
  it("dropClientDeps removes both plugin dependencies and nothing else", () => {
    const pkg = dropClientDeps({ dependencies: { [FLOWS]: "^1", [SUBAGENTS]: "^1", react: "^19" }, devDependencies: { vitest: "^4" } });
    expect(pkg).toEqual({ dependencies: { react: "^19" }, devDependencies: { vitest: "^4" } });
  });

  it("dropBundledPlugins removes both directory names and keeps the rest in order", () => {
    const pkg = dropBundledPlugins({ piDashboard: { bundledPlugins: ["goal-plugin", "flows-plugin", "subagents-plugin", "roles-plugin"] } });
    expect(pkg.piDashboard.bundledPlugins).toEqual(["goal-plugin", "roles-plugin"]);
    expect(dropBundledPlugins({})).toEqual({});
  });

  it("dropAllowlistRows drops rows whose `from` lives in a removed package only", () => {
    const rows = [
      { from: "packages/flows-plugin/src/__tests__/a.test.ts", to: "automation-plugin" },
      { from: "packages/client/src/__tests__/b.test.ts", to: "goal-plugin" },
    ];
    expect(dropAllowlistRows({ rows, literalRows: [] }).rows.map((r) => r.from)).toEqual(["packages/client/src/__tests__/b.test.ts"]);
  });

  it("dropPublishEntries removes the two quoted names, one per line", () => {
    const text = [`  "${FLOWS}"`, `  "@blackbelt-technology/pi-dashboard-goal-plugin"`, `  "${SUBAGENTS}"`].join("\n");
    expect(dropPublishEntries(text)).toBe(`  "@blackbelt-technology/pi-dashboard-goal-plugin"`);
  });
});

describe("make-removal-tree run", () => {
  it("copies the repo without either package and with their lists edited", { timeout: 180_000 }, () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "removal-tree-test-")), "tree");
    tmp.push(path.dirname(out));
    const r = spawnSync(process.execPath, [SCRIPT, "--out", out, "--skip-lockfile", "--keep-registry", "--skip-git"], { encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const tree = fs.realpathSync(out);
    expect(r.stdout.trim().split("\n").pop()).toBe(tree);
    for (const p of ["flows-plugin", "subagents-plugin"]) expect(fs.existsSync(path.join(tree, "packages", p))).toBe(false);
    expect(fs.existsSync(path.join(tree, "packages", "goal-plugin", "package.json"))).toBe(true);
    const client = JSON.parse(fs.readFileSync(path.join(tree, "packages/client/package.json"), "utf8"));
    expect(Object.keys(client.dependencies)).not.toContain(FLOWS);
    expect(Object.keys(client.dependencies)).not.toContain(SUBAGENTS);
    const server = JSON.parse(fs.readFileSync(path.join(tree, "packages/server/package.json"), "utf8"));
    expect(server.piDashboard.bundledPlugins).not.toContain("flows-plugin");
    expect(server.piDashboard.bundledPlugins).not.toContain("subagents-plugin");
    expect(server.piDashboard.bundledPlugins).toContain("goal-plugin");
    expect(fs.readFileSync(path.join(tree, ".github/workflows/publish.yml"), "utf8")).not.toContain("pi-dashboard-flows-plugin");
  });
});
