import { expect, it } from "vitest";
import { jngTree, writeTree } from "../../../test-support/generator.js";
import { World } from "../../../test-support/world.js";

it("list, show and validate stay within the budgets of `ticket-handler-cli` D17 (task 7.1)", { timeout: 600_000 }, async () => {
  const world = await World.createTree();
  writeTree(world.root, jngTree());
  const tickets = await world.open();
  const timed = async (run: () => Promise<unknown>): Promise<number> => {
    const start = performance.now();
    await run();
    return performance.now() - start;
  };
  // JNG-1 has the most children and the longest history.
  const [show, list, validate] = [await timed(() => tickets.show("JNG-1")), await timed(() => tickets.list({ status: "todo" })), await timed(() => tickets.validate())];
  console.info(`show ${Math.round(show)} ms, list ${Math.round(list)} ms, validate ${Math.round(validate)} ms`);
  expect(show).toBeLessThanOrEqual(1_000);
  expect(list).toBeLessThanOrEqual(3_000);
  expect(validate).toBeLessThanOrEqual(60_000);
});
