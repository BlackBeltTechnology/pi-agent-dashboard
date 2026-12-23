import { expect, it } from "vitest";
import { fullTree, times } from "../../../../test-support/budget.js";

it("lists 6,324 tickets in under 3 s (P3)", { timeout: 300_000 }, async () => {
  const slowest = (await times(fullTree(), ["list", "--status", "todo", "--json"], 10)).at(-1) as number;
  console.info(`list: slowest ${Math.round(slowest)} ms`);
  expect(slowest).toBeLessThan(3000);
});
