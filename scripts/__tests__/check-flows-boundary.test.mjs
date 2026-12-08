/**
 * Flows/subagents plugin-identity boundary gate (`scripts/check-flows-boundary.mjs`):
 * planted violations on tmp trees (test-plan #X7) + the real tree.
 * See change: externalize-flows-and-subagents (task 7.12, 7.26).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "check-flows-boundary.mjs");
const ALLOWLIST = "scripts/flows-boundary-allowlist.json";

const tmpDirs = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flows-boundary-"));
  tmpDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return root;
}

const run = (root) => {
  const r = spawnSync(process.execPath, [SCRIPT, "--root", root], { encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

describe("check-flows-boundary — planted violations (#X7)", () => {
  it.each([
    ["packages/shared/src/card-sections.ts", 'export const IDS = ["a", "flows", "b"];\n', "plugin id in a section list"],
    ["packages/server/src/switch.ts", 'switch (id) {\n  case "subagents":\n    break;\n}\n', "plugin id in a switch"],
    ["packages/server/src/cmp.ts", 'if (pluginId === "flows") run();\n', "plugin id in a comparison"],
    ["packages/shared/src/table.ts", 'export const T = { "subagents": 1 };\n', "plugin id as a table key"],
    ["packages/shared/src/route-tiers.ts", 'export const R = [{ path: "/api/plugins/subagents/x", tier: "observe" }];\n', "plugin route path in a core table"],
    ["packages/server/src/p.ts", "const u = `/api/plugins/flows/control`;\n", "flows route path"],
    ["packages/automation-plugin/src/client/Board.tsx", 'if (kind === "flows.run") return 1;\n', "flows.run in automation"],
    ["packages/dashboard-plugin-runtime/src/reg.ts", 'registry.set("architect-prompt", {});\n', "architect-prompt in the runtime"],
    ["packages/shared/src/display-prefs.ts", "const a = prefs.toolCalls.agent;\n", "toolCalls.agent access"],
    ["packages/client/src/x.ts", 'const l = t("settings.toolAgent");\n', "toolAgent label key"],
    ["packages/shared/src/display-prefs.ts", "export const D = {\n  toolCalls: {\n    read: true,\n    agent: true,\n  },\n};\n", "agent key in a toolCalls default"],
    ["packages/mcp-server-plugin/src/server/tools.manifest.ts", '{ name: "flows_control" },\n', "flows_control tool row"],
  ])("fails on %s (%s), naming file:line", (file, src) => {
    const r = run(makeTree({ [file]: src }));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${file}:`);
  });

  it("names the exact line", () => {
    const r = run(makeTree({ "packages/shared/src/a.ts": 'export const a = 1;\nexport const L = ["x", "flows"];\n' }));
    expect(r.out).toContain("packages/shared/src/a.ts:2");
  });

  it("the two plugin packages, tests, generated files and i18n are exempt", () => {
    const root = makeTree({
      "packages/flows-plugin/src/a.ts": 'const x = "flows"; const y = "/api/plugins/flows/control"; const z = "flows.run";\n',
      "packages/subagents-plugin/src/a.ts": 'const x = "subagents";\n',
      "packages/server/src/__tests__/a.test.ts": 'x = "flows";\n',
      "packages/client/src/generated/registry.tsx": 'x = "/api/plugins/flows/file";\n',
      "packages/shared/src/mcp/verb-tiers.generated.ts": '{"name":"flows_control"}\n',
      "packages/client/src/i18n/en.ts": 'x = "flows";\n',
    });
    expect(run(root).code).toBe(0);
  });

  it("a docs registry target owned by `flows-plugin` passes; a bare plugin id still fails (add-public-docs-animated-tutorials #E37)", () => {
    const ok = makeTree({
      "packages/docs-site/src/docs-registry.ts": 'export const T = { name: "flows-board", plugin: "flows-plugin", seed: "plugin:flows" };\n',
    });
    expect(run(ok).code).toBe(0);
    const bad = makeTree({ "packages/docs-site/src/docs-registry.ts": 'export const T = { plugin: "flows" };\n' });
    expect(run(bad).code).toBe(1);
  });

  it("prose and comments that merely say flows pass", () => {
    const root = makeTree({
      "packages/shared/src/a.ts": '// the "flows" plugin\n/** `flows` and "subagents" */\nexport const label = "Show flows";\n',
    });
    expect(run(root).code).toBe(0);
  });

  it("passes a reasoned catalog row; an allowlist row forgives only its own file and pattern", () => {
    const root = makeTree({
      "packages/shared/src/recommended-extensions.ts": '\t\tdashboardPlugin: "subagents",\n',
      "packages/server/src/other.ts": '\t\tdashboardPlugin: "subagents",\n',
      [ALLOWLIST]: {
        entries: [{ file: "packages/shared/src/recommended-extensions.ts", pattern: "dashboardPlugin", reason: "catalog data" }],
      },
    });
    const r = run(root);
    expect(r.code).toBe(1);
    expect(r.out).toContain("packages/server/src/other.ts:1");
    expect(r.out).not.toContain("recommended-extensions.ts:1");
  });

  it("an allowlist row without a reason is a script error", () => {
    const root = makeTree({
      "packages/shared/src/a.ts": "export const a = 1;\n",
      [ALLOWLIST]: { entries: [{ file: "packages/shared/src/a.ts", pattern: "x", reason: "" }] },
    });
    expect(run(root).code).toBe(2);
  });

  it("reports a stale allowlist row without failing", () => {
    const root = makeTree({
      "packages/shared/src/a.ts": "export const a = 1;\n",
      [ALLOWLIST]: { entries: [{ file: "packages/shared/src/a.ts", pattern: "flows", reason: "catalog data" }] },
    });
    const r = run(root);
    expect(r.code).toBe(0);
    expect(r.out).toContain("STALE");
  });
});

describe("check-flows-boundary — real tree", () => {
  it("the change's final tree is clean", () => {
    const r = run(REPO_ROOT);
    expect(r.out).not.toMatch(/violation/);
    expect(r.code).toBe(0);
  });
});
