import { spawnSync } from "node:child_process"; // ban:child_process-ok (test: which modules a fresh process loads)
import { mkdirSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fails, rulesOf, snapshot, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";

/** Move an entry out of the tree and leave a symlink to it. */
function link(world: World, path: string): string {
  const outside = join(world.base, "outside", path.replaceAll("/", "_"));
  mkdirSync(join(outside, ".."), { recursive: true });
  renameSync(world.path(path), outside);
  symlinkSync(outside, world.path(path));
  return outside;
}

describe("reads (A8)", () => {
  it("change nothing below the root", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const before = snapshot(world.root);
    await tickets.show("T-1");
    await tickets.list();
    await tickets.validate();
    expect(snapshot(world.root)).toEqual(before);
  });

  it.each(["tickets/T-1/events.jsonl", "tickets/T-1", "tickets/config.yaml", "tickets/T-1/ticket.md"])("do not follow a symlink at %s, and neither do writes", async (path) => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const outside = link(world, path);
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const before = [world.snapshot(), snapshot(join(world.base, "outside"))];
    const inTicket = path.includes("T-1");
    for (const run of [() => tickets.show("T-1"), () => tickets.move("T-1", "done"), () => tickets.validate(), () => tickets.note("T-1", "x")]) {
      const error = await fails(run(), "validation-failed");
      expect(rulesOf(error)).toContain(`symlink ${path.replace("tickets/", "")}`);
    }
    if (inTicket) {
      const { tickets: found, warnings } = await tickets.list();
      // The list does not read events.
      const skipped = !path.endsWith("events.jsonl");
      expect(found.map((t) => t.key)).toEqual(skipped ? ["T-2"] : ["T-1", "T-2"]);
      expect(warnings.map((w) => [w.code, w.key])).toEqual(skipped ? [["ticket-unreadable", "T-1"]] : []);
      expect((await tickets.search("ticket")).hits.map((h) => h.key)).toEqual(skipped ? ["T-2"] : ["T-2", "T-1"]);
      await tickets.move("T-2", "done");
    } else await fails(tickets.list(), "validation-failed");
    expect(seams.reads.some((read) => read.startsWith(outside.replaceAll("\\", "/")))).toBe(false);
    if (!inTicket) expect([world.snapshot(), snapshot(join(world.base, "outside"))]).toEqual(before);
    expect(snapshot(join(world.base, "outside"))).toEqual(before[1]);
  });

  // A folder checked before a wait may be another one after it.
  it("list and board do not follow a folder that becomes a symlink between two of its files", async () => {
    for (const method of ["list", "board"] as const) {
      const world = await World.create({ "T-1": { links: { blocks: ["T-2"] } }, "T-2": {} });
      let outside: string | undefined;
      const seams = world.seams({
        fs: {
          readAsync: async (path) => {
            const bytes = await nodeFs.readAsync(path);
            if (path.endsWith("/T-1/ticket.md")) outside ??= link(world, "tickets/T-1");
            return bytes;
          },
        },
      });
      const result = await (await world.open({}, seams))[method]();
      expect(outside).toBeDefined();
      expect(result.tickets.map((t) => t.key)).toEqual(["T-2"]);
      expect(seams.reads.filter((path) => path.endsWith("/T-1/relations.md"))).toEqual([]);
    }
  });

  it("next does not follow tickets/ that becomes a symlink during the last read of the states", async () => {
    const world = await World.create({ "T-1": { links: { blocks: ["T-9"] }, comments: "### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\n\nx\n" } });
    let swapped = false;
    const seams = world.seams({
      fs: {
        readAsync: async (path) => {
          const bytes = await nodeFs.readAsync(path);
          // Its last file.
          if (path.endsWith("/comments.md")) {
            link(world, "tickets");
            swapped = true;
          }
          return bytes;
        },
      },
    });
    const events = world.read("tickets/T-1/events.jsonl");
    const { ticket, warnings } = await (await world.open({}, seams)).next();
    expect([ticket, warnings.map((w) => w.reason)]).toEqual([null, [expect.stringContaining("symlink")]]);
    expect(swapped).toBe(true);
    expect(seams.reads.filter((path) => path.endsWith("events.jsonl"))).toEqual([]);
    expect(world.read("tickets/T-1/events.jsonl")).toBe(events);
  });

  it.each(["show", "preview", "list", "board", "search"] as const)("%s does not follow a folder that becomes a symlink before the second read", async (method) => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    // Fills the index, so that the search itself reads the ticket.
    await tickets.search("ticket");
    let swapped = false;
    const torn = (path: string, bytes: Buffer): Buffer => {
      if (!path.endsWith("/T-1/ticket.md") || swapped) return bytes;
      swapped = true;
      link(world, "tickets/T-1");
      return bytes.subarray(0, 30);
    };
    const seams = world.seams({ fs: { read: (path) => torn(path, nodeFs.read(path)), readAsync: async (path) => torn(path, await nodeFs.readAsync(path)) } });
    const second = await world.open({}, seams);
    if (method === "show" || method === "preview") expect(rulesOf(await fails(second[method]("T-1"), "validation-failed"))).toEqual(["symlink T-1"]);
    else if (method === "search") expect((await second.search("ticket")).hits).toEqual([]);
    else expect((await second[method]()).tickets).toEqual([]);
    expect(swapped).toBe(true);
    expect(seams.reads.filter((path) => path.endsWith("/T-1/ticket.md"))).toHaveLength(1);
  });

  it("validate opens nothing behind a tracked folder that became a symlink", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    link(world, "tickets/T-1");
    const seams = world.seams();
    await fails((await world.open({}, seams)).validate(), "validation-failed");
    expect(seams.reads.filter((path) => path.includes("/T-1/"))).toEqual([]);
  });

  it("nor at tickets/ or the lock", async () => {
    const world = await World.create({ "T-1": {} });
    world.write("tickets/.lock", "theirs");
    const outside = link(world, "tickets/.lock");
    const tickets = await world.open();
    expect((await tickets.show("T-1")).key).toBe("T-1");
    expect(rulesOf(await fails(tickets.move("T-1", "done"), "validation-failed"))).toEqual(["symlink .lock"]);
    expect(snapshot(join(outside, ".."))).toEqual({ "/tickets_.lock": expect.any(String) });

    const whole = await World.create({ "T-1": {} });
    link(whole, "tickets");
    const handle = await whole.open();
    for (const run of [() => handle.show("T-1"), () => handle.list(), () => handle.validate(), () => handle.note("T-1", "x"), () => handle.search("x")]) {
      expect((await fails(run(), "validation-failed")).message).toContain("tickets");
    }
  });

  it("load the database module with the first search only", async () => {
    const world = await World.create({ "T-1": {} });
    const script = `
      const loaded = () => process.moduleLoadList.some((m) => m === "NativeModule sqlite");
      const { openTickets } = await import(${JSON.stringify(fileURLToPath(new URL("../index.ts", import.meta.url)))});
      const tickets = await openTickets({ root: ${JSON.stringify(world.root)}, identity: { login: "levente" } });
      const seen = [loaded()];
      await tickets.move("T-1", "done");
      await tickets.list();
      seen.push(loaded());
      await tickets.search("ticket");
      seen.push(loaded());
      console.log(JSON.stringify(seen));`;
    const { stdout, stderr } = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { env: { ...world.env(), NODE_OPTIONS: "" }, encoding: "utf8", cwd: import.meta.dirname });
    expect(JSON.parse(stdout || JSON.stringify(stderr))).toEqual([false, false, true]);
  });
});
