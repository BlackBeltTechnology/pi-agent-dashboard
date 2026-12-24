import { expect, it } from "vitest";
import { start } from "../../../../test-support/bin.js";
import { fullTree, succeeded } from "../../../../test-support/budget.js";

it("validates 6,324 tickets in under 60 s (P4)", { timeout: 300_000 }, async () => {
  const root = fullTree();
  const run = await start(["validate", "--root", root], { cwd: root });
  console.info(`validate: ${Math.round(run.ms)} ms`);
  succeeded(run);
  expect(run.ms).toBeLessThan(60_000);
});
