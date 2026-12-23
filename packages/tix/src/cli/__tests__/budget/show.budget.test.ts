import { expect, it } from "vitest";
import { addTicket, fullTree, LARGE_EPIC, LARGEST, LONG_TEXT, percentile, singleTree, times } from "../../../../test-support/budget.js";

const SHOW = ["show", "T-1", "--json"];

it("shows the largest tickets in under 1 s (P1)", { timeout: 300_000 }, async () => {
  for (const [name, spec] of Object.entries({ LONG_TEXT, LARGE_EPIC })) {
    const p95 = percentile(await times(singleTree(spec), SHOW, 20), 0.95);
    console.info(`show ${name}: p95 ${Math.round(p95)} ms`);
    expect(p95).toBeLessThan(1000);
  }
});

it("costs the same in a tree of one and of 6,324 tickets (P1, P2)", { timeout: 300_000 }, async () => {
  const large = fullTree();
  addTicket(large, LARGEST);
  const [alone, among] = [await times(singleTree(LARGEST), SHOW, 20), await times(large, SHOW, 20)];
  console.info(`show LARGEST: p95 ${Math.round(percentile(alone, 0.95))} ms alone, ${Math.round(percentile(among, 0.95))} ms among 6,324`);
  expect(percentile(alone, 0.95)).toBeLessThan(1000);
  expect(percentile(among, 0.95)).toBeLessThan(1000);
  expect(percentile(among, 0.5) - percentile(alone, 0.5)).toBeLessThanOrEqual(100);
});
