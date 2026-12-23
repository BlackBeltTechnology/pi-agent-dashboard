/** The budgets run in the nightly lane only, over trees that are the same every time (P6). */
import { execFileSync } from "node:child_process"; // ban:child_process-ok (test: lists files with the vitest CLI)
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { jngTree } from "../../../../tix-api/test-support/generator.js";

const ROOT = join(import.meta.dirname, "../../../../..");
const BUDGETS = readdirSync(join(import.meta.dirname, "budget")).filter((name) => name.endsWith(".budget.test.ts")).map((name) => `packages/tix/src/cli/__tests__/budget/${name}`);

/** Test files vitest collects, repo-relative. Nothing of the vitest that runs this test reaches the child. */
function listed(args: readonly string[], lane?: string): string[] {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:VITEST|RUN_BUDGET_TESTS$)/.test(name)));
  const out = execFileSync(process.execPath, [join(ROOT, "node_modules/vitest/vitest.mjs"), "list", "--filesOnly", ...args], {
    cwd: ROOT,
    env: { ...env, NODE_OPTIONS: "", ...(lane ? { RUN_BUDGET_TESTS: lane } : {}) },
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  return out.split("\n").map((line) => line.replace(/^\[[^\]]*\]\s*/, "").trim().replaceAll("\\", "/")).filter((line) => line.endsWith(".ts"));
}
const ofTix = (files: string[]): string[] => files.flatMap((f) => /packages\/tix\/.*$/.exec(f)?.[0] ?? []).sort();

it("keeps the budget files out of `npm test` and in the budget lane", { timeout: 180_000 }, () => {
  expect(BUDGETS).toHaveLength(5);
  const usual = listed([]);
  expect(ofTix(usual)).toContain("packages/tix/src/cli/__tests__/budget-lane.test.ts");
  expect(ofTix(usual).filter((f) => f.includes(".budget.test."))).toEqual([]);
  expect(ofTix(listed(["--config", "packages/server/vitest.real-process.config.ts"]))).toEqual([]);
  expect(ofTix(listed([".budget.test."], "1"))).toEqual([...BUDGETS].sort());
});

it("generates the same tree from the same seed", { timeout: 60_000 }, () => {
  const hash = (): string => {
    const sum = createHash("sha256");
    for (const [path, content] of [...jngTree()].sort(([a], [b]) => (a < b ? -1 : 1))) sum.update(path).update("\0").update(content).update("\0");
    return sum.digest("hex");
  };
  expect(hash()).toBe(hash());
});
