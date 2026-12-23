import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jngTree, writeTree } from "../../../test-support/generator.js";
import { fails, World } from "../../../test-support/world.js";
import { random } from "../../format/__tests__/helpers/fixture.js";
import { PARALLEL_READS } from "../read.js";
import { nodeFs } from "../seams.js";

/** 60 generated tickets, some of them damaged in every way `list` skips. */
async function damagedTree(): Promise<World> {
  const world = await World.createTree();
  writeTree(world.root, jngTree({ tickets: 60 }));
  const file = (n: number, name = "ticket.md") => `tickets/JNG-${n}/${name}`;
  const moveOut = (path: string): void => {
    const outside = join(world.base, "outside", path.replaceAll("/", "_"));
    mkdirSync(join(outside, ".."), { recursive: true });
    renameSync(world.path(path), outside);
    symlinkSync(outside, world.path(path));
  };
  world.replace(file(3), "title: ", "title: [");
  world.write(file(7), "no frontmatter\n");
  world.write(file(12, "relations.md"), "---\nschema: relations\n");
  world.write(file(17, "comments.md"), "---\nkey: a\nkey: b\n---\n");
  world.replace(file(21), "status: ", "<<<<<<< HEAD\nstatus: x\n=======\nstatus: y\n>>>>>>> z\nstatus: ");
  world.write(file(26), new Uint8Array([0xff, 0xfe, 0x00]));
  rmSync(world.path(file(33)));
  rmSync(world.path(file(38)));
  mkdirSync(world.path(file(38)));
  moveOut(file(44));
  moveOut("tickets/JNG-52");
  return world;
}

describe("the whole-tree reader", () => {
  // The file was written by the reader that read one ticket after another (task 2.1). Never update it from this one.
  it("lists what one-by-one reading lists, whatever read finishes first (B13)", async () => {
    const world = await damagedTree();
    const next = random(7);
    const readAsync = async (path: string): Promise<Buffer> => {
      const bytes = await nodeFs.readAsync(path);
      for (let turns = Math.floor(next() * 5); turns > 0; turns--) await new Promise((resolve) => setImmediate(resolve));
      return bytes;
    };
    const { tickets, warnings } = await (await world.open({}, world.seams({ fs: { readAsync } }))).list();
    expect(warnings).toHaveLength(10);
    const lines = [...tickets, ...warnings].map((entry) => JSON.stringify(entry));
    // No snapshot: `vitest -u` must not rewrite it.
    expect(`${lines.join("\n")}\n`).toBe(readFileSync(new URL("./fixtures/list-one-by-one.jsonl", import.meta.url), "utf8"));
  });

  it("fails with the error of the first ticket in key order, as one-by-one reading does", async () => {
    const world = await World.createTree({ "T-1": {}, "T-2": {}, "T-3": {} });
    const readAsync = async (path: string): Promise<Buffer> => {
      if (path.includes("/T-1/")) return nodeFs.readAsync(path);
      // The later ticket fails first.
      if (path.includes("/T-2/")) await new Promise((resolve) => setTimeout(resolve, 20));
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    };
    const { message } = await fails((await world.open({}, world.seams({ fs: { readAsync } }))).list(), "io");
    expect(message).toContain("T-2");
  });

  it("reads several tickets at once, and never more than the limit (B14)", async () => {
    const world = await World.createTree();
    writeTree(world.root, jngTree({ tickets: 500 }));
    let [open, most] = [0, 0];
    const readAsync = async (path: string): Promise<Buffer> => {
      most = Math.max(most, ++open);
      try {
        return await nodeFs.readAsync(path);
      } finally {
        open--;
      }
    };
    const tickets = await world.open({}, world.seams({ fs: { readAsync } }));
    expect((await tickets.board()).tickets).toHaveLength(500);
    expect([open, most]).toEqual([0, PARALLEL_READS]);
  });

  it("starts no read after it was cancelled (B15)", async () => {
    const world = await World.createTree();
    writeTree(world.root, jngTree({ tickets: 500 }));
    const controller = new AbortController();
    const seen = new Set<string>();
    let afterAbort = 0;
    const readAsync = (path: string): Promise<Buffer> => {
      const [, key] = /tickets\/([^/]+)\//.exec(path) ?? [];
      if (controller.signal.aborted && !seen.has(key)) afterAbort++;
      seen.add(key);
      if (seen.size === 100) controller.abort();
      return nodeFs.readAsync(path);
    };
    const tickets = await world.open({}, world.seams({ fs: { readAsync } }));
    await fails(tickets.board({}, { signal: controller.signal }), "cancelled");
    expect([seen.size, afterAbort]).toEqual([100, 0]);
  });

  it("notices a cancellation during the last read", async () => {
    const world = await World.createTree({ "T-1": {} });
    const controller = new AbortController();
    const readAsync = (path: string): Promise<Buffer> => {
      controller.abort();
      return nodeFs.readAsync(path);
    };
    await fails((await world.open({}, world.seams({ fs: { readAsync } }))).board({}, { signal: controller.signal }), "cancelled");
  });
});
