import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLines } from "../../../test-support/fakes.js";
import { fails, World } from "../../../test-support/world.js";
import type { LinkTarget } from "../types.js";

const KEYS = ["../../etc/passwd", "T-1/../T-2", "T-1\0", "", "t-1", "T-01", "T-1\n", "--help", 7, null];
const REFS = ["--upload-pack=x", "-x", "", "a b", "HEAD:tickets", "a..b", "x\0y", "x\n"];
const URLS = ["http://example.com/x", "javascript:alert(1)", "https://", "https://a b", "https://x/)", "https://x/\0", 5];
const NUL = "a\0b";

describe("values of a caller (A6)", () => {
  it("are refused before a process starts or a file outside is touched", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const before = world.snapshot({ locks: true });
    seams.calls.length = 0;
    seams.reads.length = 0;
    const calls: (() => Promise<unknown>)[] = [];
    for (const value of KEYS) {
      const key = value as string;
      calls.push(
        () => tickets.show(key),
        () => tickets.move(key, "done"),
        () => tickets.claim(key),
        () => tickets.release(key),
        () => tickets.note(key, "x"),
        () => tickets.edit(key, { rank: 1 }),
        () => tickets.link(key, { pr: "https://h/x" }),
        () => tickets.unlink(key, { pr: "https://h/x" }),
        () => tickets.attach(key, "https://h/x"),
        () => tickets.fetch(key, "a-7HM2QX"),
        () => tickets.validate({ key }),
        () => tickets.validate({ fixDerived: true, dropTornLine: [key] }),
        () => tickets.resolve({ dropEvents: [{ key, id: "AAAAAA" }] }),
        () => tickets.link("T-1", { rel: "blocks", key }),
        ...(key ? [() => tickets.edit("T-1", { parent: key }), () => tickets.new("Task", "x", { parent: key })] : []),
        () => tickets.move("T-1", "duplicate", { of: key }),
      );
    }
    for (const ref of REFS) calls.push(() => tickets.new("Task", "x", { base: ref }), () => tickets.validate({ base: ref }), () => tickets.resolve({ base: ref }));
    for (const url of URLS as string[]) {
      calls.push(() => tickets.link("T-1", { pr: url }), () => tickets.link("T-1", { commit: "r@1234567", url }), () => tickets.link("T-1", { rel: "blocks", key: "X-1", url }));
      if (typeof url === "string" && url.includes(":")) calls.push(() => tickets.attach("T-1", url));
    }
    calls.push(
      () => tickets.new("Task", NUL),
      () => tickets.new("Task", "a\nb"),
      () => tickets.new("Task", "x", { description: NUL }),
      () => tickets.new(NUL, "x"),
      () => tickets.note("T-1", NUL),
      () => tickets.note("T-1", "x", { themes: [NUL] }),
      () => tickets.edit("T-1", { title: NUL }),
      () => tickets.edit("T-1", { labels: ["a", NUL] }),
      () => tickets.edit("T-1", { labels: "a" as unknown as string[] }),
      () => tickets.edit("T-1", { set: { priority: NUL } }),
      () => tickets.move("T-1", "done", { reason: NUL }),
      () => tickets.search(NUL),
      () => tickets.attach("T-1", `/tmp/${NUL}`),
      () => tickets.fetch("T-1", "../x"),
      () => tickets.fetch("T-1", "a-7HM2QX/.."),
      () => tickets.link("T-1", { change: "../../x" }),
      () => tickets.link("T-1", { change: "x", path: "../openspec/changes/x" }),
      () => tickets.link("T-1", { commit: "--x", url: "https://h/x" }),
      () => tickets.resolve({ reid: [{ key: "T-1", id: "../x" }] }),
      // Wrong types, as they come out of JSON.
      () => tickets.list({ filters: 5 } as never),
      () => tickets.list({ filters: "status" } as never),
      () => tickets.search("x", { filters: null } as never),
      () => tickets.validate({ fix: true, renameKey: null } as never),
      () => tickets.validate({ fix: true, renameKey: { priority: 5 } } as never),
      () => tickets.new("Task", "x", { labels: "a" } as never),
      () => tickets.edit("T-1", { set: null } as never),
      () => tickets.edit("T-1", { unset: "a" } as never),
      () => tickets.link("T-1", null as never),
      () => tickets.resolve({ dropEvents: [null] } as never),
      // A name nobody defined is a mistake, not a hint.
      () => tickets.move("T-1", "done", { reasons: "x" } as object),
      () => tickets.list({ assigned: "x" } as object),
      () => tickets.link("T-1", { pr: "https://h/x", nope: 1 } as unknown as LinkTarget),
    );
    for (const [i, run] of calls.entries()) await fails(run(), "usage").catch((e) => { throw new Error(`call ${i} (${run}): ${e.message}`); });
    // `resolve` and `new` look the base up after their own checks, so only values git may see reach it.
    expect(commandLines(seams)).toEqual([]);
    expect(seams.reads.filter((path) => !path.startsWith(`${world.root.replaceAll("\\", "/")}/tickets/`))).toEqual([]);
    expect(world.snapshot({ locks: true })).toEqual(before);
  });

  it("submodules of the tree cannot multiply the work or lead outside", async () => {
    const world = await World.create({ "T-1": {} });
    const modules = (path: string) => Array.from({ length: 5 }, (_, i) => `[submodule "m${i}"]\n\tpath = ${path}\n`).join("");
    world.write(".gitmodules", `${modules("a")}[submodule "out"]\n\tpath = out/x\n[submodule "up"]\n\tpath = ../x\n[submodule "win"]\n\tpath = "a\\\\b"\n`);
    world.write("a/.gitmodules", modules("b"));
    world.write("a/b/.gitmodules", modules("c"));
    world.write("a/b/c/openspec/changes/foo/proposal.md", "x");
    // On Windows a backslash separates directories, so such a path is taken on no platform.
    mkdirSync(world.path("a\\b/openspec/changes/foo"), { recursive: true });
    mkdirSync(join(world.base, "outside/x/openspec/changes/foo"), { recursive: true });
    symlinkSync(join(world.base, "outside"), world.path("out"));
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    await tickets.link("T-1", { change: "foo" });
    expect(commandLines(seams).filter((c) => c.includes("--get-regexp"))).toHaveLength(3);
    expect((await tickets.show("T-1")).changes.map((c) => c.path)).toEqual(["a/b/c/openspec/changes/foo"]);
    await fails(tickets.link("T-1", { change: "foo", path: "out/x/openspec/changes/foo" }), "not-found");
    await fails(tickets.validate({ fixDerived: true, dropTornLine: "T-1" as unknown as string[] }), "usage");
  });

  it("a hostile title or name stays text in every file", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    const title = '--- # x: [y] {z} & * ! | > %a @b `c` "q" \\';
    const { key } = await tickets.new("Task", title, { labels: ["a, b", "[x]", "#1", "null", "1.0", "true"] });
    await tickets.edit("T-1", { title: "| | `tix` <b>" });
    const shown = await tickets.show(key);
    expect(shown.title).toBe("--- # x: [y] {z} & * ! | > %a @b `c` 'q' /");
    expect(shown.labels).toEqual(["#1", "1.0", "[x]", "a, b", "null", "true"]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});
