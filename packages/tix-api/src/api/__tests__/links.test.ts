import { mkdirSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fails, World } from "../../../test-support/world.js";
import type { LinkTarget } from "../types.js";

const relations = (world: World, key: string) => world.front(key, "relations.md");

describe("link and unlink (E27)", () => {
  it("records pull requests, commits and relations", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const link = (target: LinkTarget) => tickets.link("T-1", target);
    await link({ pr: "https://github.com/o/r/pull/7" });
    await link({ commit: "judo@3f2c1d0", url: "https://github.com/o/judo/commit/3f2c1d0" });
    await link({ rel: "blocks", key: "T-2" });
    expect(relations(world, "T-1")).toMatchObject({ prs: ["https://github.com/o/r/pull/7"], commits: ["judo@3f2c1d0"], blocks: ["T-2"] });
    expect(relations(world, "T-2").is_blocked_by).toEqual(["T-1"]);
    const settled = world.snapshot();
    await link({ pr: "https://github.com/o/r/pull/7" });
    await link({ commit: "judo@3f2c1d0", url: "https://github.com/o/judo/commit/3f2c1d0" });
    await link({ rel: "blocks", key: "T-2" });
    expect(world.snapshot()).toEqual(settled);

    const other = world.lines("T-2").length;
    await link({ rel: "blocks", key: "JNG-5", url: "https://jira.example.com/browse/JNG-5" });
    expect(world.lines("T-2")).toHaveLength(other);
    expect(relations(world, "T-1").blocks).toEqual(["JNG-5", "T-2"]);

    await tickets.unlink("T-1", { rel: "blocks", key: "T-2" });
    await tickets.unlink("T-1", { rel: "blocks", key: "JNG-5" });
    await tickets.unlink("T-1", { pr: "https://github.com/o/r/pull/7" });
    await tickets.unlink("T-1", { commit: "judo@3f2c1d0" });
    expect([world.exists("tickets/T-1/relations.md"), world.exists("tickets/T-2/relations.md")]).toEqual([false, false]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("refuses what is no link, and writes nothing", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const before = world.snapshot();
    const usage: unknown[] = [
      { rel: "blocks", key: "JNG-5" },
      { rel: "parent", key: "T-2" },
      { rel: "child", key: "T-2" },
      { rel: "blocks", key: "T-1" },
      { rel: "blocks", key: "../T-2" },
      { pr: "javascript:alert(1)" },
      { pr: "ftp://h/x" },
      { pr: "file:///etc/passwd" },
      { pr: "http://h/x" },
      { commit: "judo@3f2c1d0" },
      { commit: "judo", url: "https://h/x" },
      { change: "../x" },
      { change: "x", path: "openspec/changes/y" },
      { pr: "https://h/x", rel: "blocks", key: "T-2" },
      {},
    ];
    for (const target of usage) await fails(tickets.link("T-1", target as LinkTarget), "usage");
    await fails(tickets.link("T-1", { rel: "blocks", key: "T-999" }), "unknown-key");
    await fails(tickets.link("T-1", { rel: "likes", key: "T-2" }), "unknown-value");
    await fails(tickets.link("T-1", { change: "no-such" }), "not-found");
    await fails(tickets.unlink("T-1", { rel: "blocks", key: "T-2" }), "not-found");
    await fails(tickets.unlink("T-1", { pr: "https://h/x" }), "not-found");
    expect(world.snapshot()).toEqual(before);
  });

  it("links a local key that has no folder yet from one side, and completes it later", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const url = "https://example.com/T-3";
    const warned = [expect.objectContaining({ code: "relation-target-missing", key: "T-1", target: "T-3" })];
    expect((await tickets.link("T-1", { rel: "blocks", key: "T-3", url })).warnings).toEqual(warned);
    expect((await tickets.validate()).diagnostics).toEqual([expect.objectContaining({ rule: "relation-target-missing", severity: "warning" })]);
    const settled = world.snapshot();
    expect((await tickets.link("T-1", { rel: "blocks", key: "T-3" })).warnings).toEqual(warned);
    expect((await tickets.link("T-1", { rel: "blocks", key: "T-3", url })).warnings).toEqual(warned);
    expect(world.snapshot()).toEqual(settled);
    expect((await tickets.new("Task", "C")).key).toBe("T-3");
    const lines = world.lines("T-1");
    expect((await tickets.link("T-1", { rel: "blocks", key: "T-3" })).warnings).toEqual([]);
    expect(world.lines("T-1")).toEqual(lines);
    expect(relations(world, "T-3").is_blocked_by).toEqual(["T-1"]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});

describe("change links (E28)", () => {
  it("link every directory of that name, or one, and follow it into the archive", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    for (const name of ["sub-a", "sub-b"]) {
      const module = await World.create({}, { origin: false });
      rmSync(module.path("tickets"), { recursive: true });
      module.write("openspec/changes/persisted-query-model/proposal.md", "x");
      module.commit();
      world.git("-c", "protocol.file.allow=always", "submodule", "add", "-q", module.root, name);
    }
    const tickets = await world.open();
    const change = "persisted-query-model";
    await tickets.link("T-1", { change });
    expect(relations(world, "T-1").changes).toEqual([`sub-a/openspec/changes/${change}`, `sub-b/openspec/changes/${change}`]);
    await tickets.link("T-2", { change, path: `sub-a/openspec/changes/${change}` });
    expect(relations(world, "T-2").changes).toEqual([`sub-a/openspec/changes/${change}`]);
    await fails(tickets.link("T-2", { change, path: `openspec/changes/${change}` }), "not-found");
    expect((await tickets.validate()).diagnostics).toEqual([]);

    world.write("openspec/changes/fix-x/proposal.md", "x");
    await tickets.link("T-2", { change: "fix-x" });
    await fails(tickets.link("T-1", { change: "fix-x", archived: true }), "not-found");
    rmSync(world.path("openspec/changes/fix-x"), { recursive: true });
    for (const date of ["2026-11-01", "2026-12-01"]) mkdirSync(world.path(`openspec/changes/archive/${date}-fix-x`), { recursive: true });
    await tickets.link("T-2", { change: "fix-x", archived: true });
    expect(world.events("T-2").slice(-2)).toMatchObject([
      { op: "unlink", path: "openspec/changes/fix-x" },
      { op: "link", path: "openspec/changes/archive/2026-12-01-fix-x" },
    ]);
    expect(relations(world, "T-2").changes).toEqual(["openspec/changes/archive/2026-12-01-fix-x", `sub-a/openspec/changes/${change}`]);
  });
});

describe("parents (E33)", () => {
  const family = () =>
    World.create({
      "T-1": { links: { child: ["T-2"] } },
      "T-2": { links: { parent: ["T-1"], child: ["T-3"] } },
      "T-3": { links: { parent: ["T-2"] } },
      "T-5": {},
      "T-7": { links: { parent: ["T-8"], child: ["T-8"] } },
      "T-8": { links: { parent: ["T-7"], child: ["T-7"] } },
    });

  it("refuses a cycle, itself and the same parent", async () => {
    const world = await family();
    const tickets = await world.open();
    const before = world.snapshot();
    for (const [key, parent] of [["T-1", "T-2"], ["T-1", "T-1"], ["T-1", "T-3"], ["T-2", "T-1"]]) await fails(tickets.edit(key, { parent }), "usage");
    await fails(tickets.edit("T-1", { parent: "T-404" }), "unknown-key");
    expect(world.snapshot()).toEqual(before);
  });

  it("moves a ticket with events on all three, never with an edit", async () => {
    const world = await family();
    const tickets = await world.open();
    const { ticket } = await tickets.edit("T-2", { parent: "T-5" });
    expect(ticket.parent).toBe("T-5");
    expect(world.events("T-2").slice(-2)).toMatchObject([{ op: "unlink", rel: "parent", key: "T-1" }, { op: "link", rel: "parent", key: "T-5" }]);
    expect(relations(world, "T-5").children).toEqual(["T-2"]);
    expect(world.exists("tickets/T-1/relations.md")).toBe(false);
    expect((await tickets.validate()).diagnostics).toEqual([]);
    expect(Object.keys(world.snapshot()).filter((p) => p.includes("journal"))).toEqual([]);
  });

  it("clears it, and stops at a cycle a merge left elsewhere", async () => {
    const world = await family();
    const tickets = await world.open();
    expect((await tickets.edit("T-2", { parent: "" })).ticket.parent).toBe("");
    expect((await tickets.edit("T-5", { parent: "T-7" })).ticket.parent).toBe("T-7");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});
