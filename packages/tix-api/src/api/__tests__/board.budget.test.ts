import { spawnSync } from "node:child_process"; // ban:child_process-ok (test: the first read of a fresh process)
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { jngTree, writeTree } from "../../../test-support/generator.js";
import { World } from "../../../test-support/world.js";

it("board reads 6,322 tickets in under 2 s in a fresh process, and one key later in under 100 ms (B16)", { timeout: 300_000 }, async () => {
  const world = await World.createTree();
  writeTree(world.root, jngTree({ tickets: 6_322 }));
  const script = `
    const { openTickets } = await import(${JSON.stringify(fileURLToPath(new URL("../index.ts", import.meta.url)))});
    const start = performance.now();
    const tickets = await openTickets({ root: ${JSON.stringify(world.root)}, mode: "tree" });
    const { tickets: { length } } = await tickets.board();
    const all = performance.now() - start;
    const again = performance.now();
    await tickets.board({ keys: ["JNG-1"] });
    console.log(JSON.stringify({ length, all, one: performance.now() - again }));`;
  const { stdout, stderr } = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { env: { ...world.env(), NODE_OPTIONS: "" }, encoding: "utf8", cwd: import.meta.dirname });
  const { length, all, one } = JSON.parse(stdout || JSON.stringify(stderr));
  console.info(`board ${Math.round(all)} ms, one key ${Math.round(one)} ms`);
  expect(length).toBe(6_322);
  expect(all).toBeLessThanOrEqual(2_000);
  expect(one).toBeLessThanOrEqual(100);
});
