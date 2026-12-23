import { describe, expect, it } from "vitest";
import { fails, type Seed, World } from "../../../test-support/world.js";
import type { Json } from "../../format/__tests__/helpers/fixture.js";
import type { EditChanges } from "../types.js";

/** Rename a property of `ticket.json` in place. */
const rename = (from: string, to: string, formerly = [from]) => (s: Json) => {
  s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === from ? [to, { ...(v as object), ...(formerly.length ? { formerly } : {}) }] : [k, v])));
  s.required = s.required.map((k: string) => (k === from ? to : k));
};
const lastEdit = (world: World, key: string) => world.events(key).findLast((e) => e.op === "edit")?.fields;

describe("edit (E31)", () => {
  it("sets, repeats and clears the rank within its range", async () => {
    const world = await World.create({ "T-1": { static: { rank: "1000" } } });
    const tickets = await world.open();
    expect((await tickets.edit("T-1", { rank: 1500 })).ticket.rank).toBe(1500);
    expect(world.events("T-1").at(-1)).toMatchObject({ op: "edit", fields: ["rank"] });
    const settled = world.snapshot();
    await tickets.edit("T-1", { rank: 1500 });
    expect(world.snapshot()).toEqual(settled);
    for (const rank of [2 ** 53, -1, 1.5, "7" as unknown as number, Number.NaN]) await fails(tickets.edit("T-1", { rank }), "usage");
    await fails(tickets.edit("T-1", { status: "done" } as EditChanges), "usage");
    await fails(tickets.edit("T-1", {}), "usage");
    expect(world.snapshot()).toEqual(settled);
    for (const rank of [0, Number.MAX_SAFE_INTEGER, null]) expect((await tickets.edit("T-1", { rank })).ticket.rank).toBe(rank);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("changes title, lists and description in one event", async () => {
    const world = await World.create({ "T-1": { static: { components: "[api]", labels: "[a, b]" } } });
    const tickets = await world.open();
    const { ticket, warnings } = await tickets.edit("T-1", { title: 'A "new" title', addComponents: ["ui", "api"], removeLabels: ["a"], modules: ["judo-core", "zzz"], fixVersions: ["2.0"], description: "New text." });
    expect(ticket).toMatchObject({ title: "A 'new' title", components: ["api", "ui"], labels: ["b"], modules: ["judo-core", "zzz"], fixVersions: ["2.0"] });
    expect(warnings).toEqual([expect.objectContaining({ code: "module-unknown", module: "zzz" })]);
    expect(lastEdit(world, "T-1")).toEqual(["components", "description", "fix_versions", "labels", "referenced_modules", "title"]);
    expect((await tickets.show("T-1")).description).toBe("New text.");
    await tickets.edit("T-1", { description: "" });
    expect((await tickets.show("T-1")).description).toBe("");
    await fails(tickets.edit("T-1", { labels: ["x"], addLabels: ["y"] }), "usage");
    await fails(tickets.edit("T-1", { description: ">>>>>>> theirs" }), "usage");
  });
});

describe("fields of the repo (E89, E92)", () => {
  it("are set by their own name and type", async () => {
    const world = await World.create();
    world.editSchema("ticket", (s) => {
      rename("fix_versions", "releases")(s);
      s.properties = Object.fromEntries(Object.entries(s.properties).flatMap(([k, v]) => (k === "rank" ? [["team", { type: "string" }], [k, v]] : [[k, v]])));
      s.required.push("team");
    });
    world.editConfig((c) => {
      c.key_roles = { fix_versions: "releases" };
      c.workflow.states[3] = { name: "review", formerly: ["in-review"] };
      c.workflow.category = { ...c.workflow.category, review: "in-progress" };
      delete c.workflow.category["in-review"];
      delete c.workflow.labels["in-review"];
      c.types.push({ name: "Story", retired: true });
    });
    world.seed({ "T-1": { static: { fix_versions: null, releases: "[]", team: null } } });
    const tickets = await world.open();
    await tickets.edit("T-1", { set: { team: "core" } });
    expect(Object.keys(world.front("T-1")).slice(9, 12)).toEqual(["releases", "team", "rank"]);
    expect([world.front("T-1").team, lastEdit(world, "T-1")]).toEqual(["core", ["team"]]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
    await tickets.edit("T-1", { set: { releases: ["2.0"] } });
    expect(world.read("tickets/T-1/ticket.md")).toContain('releases: ["2.0"]');
    await tickets.edit("T-1", { fixVersions: ["3.0"] });
    await tickets.edit("T-1", { unset: ["releases"] });
    expect(world.front("T-1")).not.toHaveProperty("releases");

    const before = world.snapshot();
    const refused: NonNullable<EditChanges["set"]>[] = [{ status: "done" }, { nope: 1 }, { rank: "abc" }, { key: "T-2" }, { title: "x" }, { team: ["a"] }, { tags: ["a"] }];
    for (const set of refused) await fails(tickets.edit("T-1", { set }), "usage");
    await fails(tickets.edit("T-1", { type: "Story" }), "unknown-value");
    await fails(tickets.edit("T-1", { set: { type: "Story" } }), "unknown-value");
    expect((await fails(tickets.move("T-1", "in-review"), "unknown-value")).message).toContain("review");
    expect(world.snapshot()).toEqual(before);

    world.editConfig((c) => delete c.key_roles);
    expect((await fails(tickets.edit("T-1", { fixVersions: ["2.0"] }), "usage")).message).toContain("--set releases=");
  });

  it("a former key is removed only when it is named", async () => {
    const world = await World.create();
    world.editSchema("ticket", (s) => {
      s.properties.fix_versions.formerly = ["releases"];
      s.properties.team = { type: "string" };
    });
    const both: Seed = { static: { releases: '["1.2"]', fix_versions: '["1.3"]' } };
    world.seed({ "T-1": both, "T-2": { static: { fix_versions: '["1.3"]' } }, "T-3": {}, "T-4": both, "T-5": { static: { releases: '["1.2"]', fix_versions: null } } });
    const tickets = await world.open();
    const before = world.snapshot();
    for (const [key, value] of [["T-1", "1.4"], ["T-5", "1.3"]]) {
      const { message } = await fails(tickets.edit(key, { set: { fix_versions: [value] } }), "usage");
      expect(message).toContain("--set fix_versions=… --unset releases");
    }
    for (const [key, field] of [["T-2", "releases"], ["T-3", "team"]]) {
      expect((await tickets.edit(key, { unset: [field] })).warnings).toEqual([{ code: "field-missing", message: "key doesn't exist", key, field }]);
    }
    expect(world.snapshot()).toEqual(before);

    await tickets.edit("T-1", { unset: ["releases"] });
    expect([world.front("T-1").fix_versions, world.front("T-1").releases, lastEdit(world, "T-1")]).toEqual([["1.3"], undefined, ["releases"]]);
    await tickets.edit("T-4", { set: { fix_versions: ["1.2"] }, unset: ["releases"] });
    expect([world.front("T-4").fix_versions, world.front("T-4").releases, lastEdit(world, "T-4")]).toEqual([["1.2"], undefined, ["fix_versions", "releases"]]);
  });
});
