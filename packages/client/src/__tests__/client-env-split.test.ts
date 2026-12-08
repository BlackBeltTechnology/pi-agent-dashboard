/**
 * The client test suite is split across two vitest projects (test-plan E11, E12, E13, X7):
 * DOM-free tests run under `node` (`vitest.node.config.ts`), everything else under jsdom.
 *
 * - E11: no test file is collected by both projects and none is dropped.
 * - E12: the node project takes its worker target from the shared `vitest.workers` module.
 * - E13: a DOM test (`.tsx`, or one that renders) never lands in the node list.
 * - X7: every file in the node list is statically free of DOM identifiers, so a file that grows
 *   a DOM dependency fails HERE with its name, not as `document is not defined` somewhere else.
 *
 * See change: test-trust-audit (design D5).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NODE_ENV_TESTS } from "../../vitest.node-tests";

const PKG = resolve(import.meta.dirname, "..", "..");
const SRC = join(PKG, "src");

function allClientTests(dir = SRC, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== "node_modules") allClientTests(full, out);
    } else if (/\.test\.tsx?$/.test(name) && full.split("/").includes("__tests__")) out.push(relative(PKG, full));
  }
  return out.sort();
}

/**
 * @structural-pin X7 statically scans the node-list test files for DOM identifiers; the runtime failure ("document is not defined") would surface far from its cause
 */
describe("client env split", () => {
  const all = allClientTests();
  const node = new Set<string>(NODE_ENV_TESTS);
  const jsdomConfig = readFileSync(join(PKG, "vitest.config.ts"), "utf8");
  const nodeConfig = readFileSync(join(PKG, "vitest.node.config.ts"), "utf8");

  it("E11: the node list names only existing test files, once each", () => {
    expect(node.size).toBe(NODE_ENV_TESTS.length);
    for (const file of node) expect(all, `${file} is in the node list but is not a client test`).toContain(file);
  });

  it("E11: the jsdom project excludes exactly the node list, so no file runs in both and none is dropped", () => {
    expect(jsdomConfig).toContain("...NODE_ENV_TESTS");
    expect(nodeConfig).toContain("include: [...NODE_ENV_TESTS]");
    const jsdom = all.filter((f) => !node.has(f));
    expect(jsdom.filter((f) => node.has(f))).toEqual([]);
    expect(jsdom.length + node.size).toBe(all.length);
    expect(node.size).toBeGreaterThan(100);
  });

  it("E12: the node project imports the worker target, no literal", () => {
    expect(nodeConfig).toContain('from "../../vitest.workers"');
    expect(nodeConfig).toMatch(/maxWorkers:\s*PARALLEL_MAX_WORKERS/);
    expect(nodeConfig).not.toMatch(/maxWorkers:\s*["'\d]/);
  });

  it("E13: a DOM test stays in jsdom", () => {
    expect([...node].filter((f) => f.endsWith(".tsx"))).toEqual([]);
    expect(node.has("src/__tests__/client-env-split.test.ts")).toBe(false);
    expect(node.has("src/components/__tests__/ChatView.notify-gate.test.tsx")).toBe(false);
  });

  // L-15 / L-16: budget files (`*.budget.test.*`, nightly lane only) inherit their source file's project.
  // See change: migrate-budget-assertions (D3, D9, tasks 7.2 / 7.5).
  const BUDGET_FILES = [
    "src/components/__tests__/RetrySettingsSection.budget.test.tsx",
    "src/components/settings/search/__tests__/settings-search.budget.test.ts",
    "src/components/tool-renderers/__tests__/LinkifiedText.budget.test.tsx",
    "src/lib/__tests__/chat-virtual-rows.budget.test.ts",
    "src/lib/__tests__/extract-urls.budget.test.ts",
    "src/lib/__tests__/linkify-tool-output.budget.test.ts",
    "src/lib/__tests__/session-status-visuals.budget.test.ts",
    "src/lib/__tests__/sidebar-dnd.budget.test.ts",
    "src/lib/chat/__tests__/history-gap-trigger.budget.test.ts",
    "src/lib/preview/__tests__/mermaid-repair.budget.test.ts",
  ];
  /** The blocking source a budget file was split from; the whole-file MOVE of the linkify perf file has none (it is itself listed). */
  const sourceOf = (budget: string): string | undefined =>
    budget.includes("linkify-tool-output") ? undefined : budget.replace(".budget.test.", ".test.");
  const hasDom = (text: string): boolean =>
    /(?<![\w./-])(?:document|window|localStorage|sessionStorage|navigator|location|history)\s*[.[]|\b(?:HTMLElement|requestAnimationFrame|matchMedia|getComputedStyle|ResizeObserver|IntersectionObserver)\b|\brender\(|@testing-library\/react/.test(
      text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, ""),
    );

  it("L-15: each client budget file sits in exactly one project: node iff its source is in the node list", () => {
    const onDisk = all.filter((f) => f.includes(".budget.test."));
    expect(onDisk).toEqual([...BUDGET_FILES].sort());
    for (const f of BUDGET_FILES) {
      const source = sourceOf(f);
      expect(node.has(f), `${f}: project must match its source`).toBe(source === undefined ? true : node.has(source));
    }
    // the replaced entry names no file absent on disk
    expect(node.has("src/lib/__tests__/linkify-tool-output.perf.test.ts")).toBe(false);
    for (const f of node) expect(existsSync(join(PKG, f)), `${f} is listed but absent`).toBe(true);
  });

  it("L-15: `vitest list` with the lane on collects each budget file in exactly one client config", () => {
    const bin = join(PKG, "..", "..", "node_modules", "vitest", "vitest.mjs");
    const list = (config: string): string[] => {
      const r = spawnSync(process.execPath, [bin, "list", "--filesOnly", "--config", config], {
        cwd: PKG,
        env: { ...process.env, RUN_BUDGET_TESTS: "1" },
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l.includes(".budget.test."));
    };
    const inJsdom = list("vitest.config.ts");
    const inNode = list("vitest.node.config.ts");
    for (const f of BUDGET_FILES) {
      const hits = [inJsdom, inNode].filter((l) => l.some((x) => x.endsWith(f))).length;
      expect(hits, `${f} must be collected by exactly one project`).toBe(1);
      expect(inNode.some((x) => x.endsWith(f)), `${f} project`).toBe(node.has(f));
    }
  }, 120_000);

  it("L-16: the budget copies in the node list use no DOM; the scan flags a node-listed file that does", () => {
    const copies = BUDGET_FILES.filter((f) => node.has(f));
    expect(copies.length).toBe(4);
    expect(copies.filter((f) => hasDom(readFileSync(join(PKG, f), "utf8")))).toEqual([]);
    expect(hasDom('const el = document.createElement("div");')).toBe(true);
    expect(hasDom('import { render } from "@testing-library/react"; render(<X />);')).toBe(true);
    expect(hasDom("const x = 1 + 1;")).toBe(false);
  });

  it("X7: no file in the node list mentions the DOM", () => {
    const DOM =
      /(?<![\w./-])(?:document|window|localStorage|sessionStorage|navigator|location|history)\s*[.[]|\b(?:HTMLElement|requestAnimationFrame|matchMedia|getComputedStyle|ResizeObserver|IntersectionObserver)\b/;
    const offenders = [...node].filter((f) => DOM.test(readFileSync(join(PKG, f), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));
    expect(offenders, `move these back to jsdom (remove from vitest.node-tests.ts):\n${offenders.join("\n")}`).toEqual([]);
  });
});
