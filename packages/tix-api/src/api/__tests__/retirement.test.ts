import { describe, expect, it } from "vitest";
import { at, branches, finish, merge } from "../../../test-support/merge.js";
import { event, fails, World } from "../../../test-support/world.js";

const last = (world: World, key: string) => world.events(key).at(-1);

describe("cleaning up after a retirement (E77)", () => {
  it("of a state", async () => {
    const world = await World.create({ "T-2": {} }, { config: (c) => {
      c.workflow.states.splice(3, 0, "on-hold");
      c.workflow.category["on-hold"] = "in-progress";
      c.workflow.labels["on-hold"] = "On hold";
    } });
    world.seed({ "T-5": { status: "on-hold", events: [{ op: "move", from: "on-hold", to: "in-progress" }] } });
    world.push("history");
    await branches(world, {
      feature: async () => void (await (await at(world, "09:00")).move("T-2", "on-hold")),
      develop: () => world.editConfig((c) => {
        c.workflow.states[3] = { name: "on-hold", retired: true };
        delete c.workflow.labels["on-hold"];
      }),
    });
    world.git("switch", "-q", "develop");
    expect((await (await world.open()).validate()).diagnostics).toEqual([]);
    expect((await (await world.open()).validate({ base: "develop~1" })).diagnostics).toEqual([]);
    world.git("switch", "-q", "feature");
    merge(world);
    const { followUps, warnings } = await (await world.open()).resolve();
    expect(warnings).toEqual([expect.objectContaining({ rule: "name-retired", key: "T-2" })]);
    expect(followUps.map((f) => f.value)).toEqual(["tix move T-2 backlog"]);
    finish(world);
    const tickets = await world.open();
    const before = world.snapshot();
    await fails(tickets.move("T-2", "on-hold"), "unknown-value");
    expect(world.snapshot()).toEqual(before);
    await tickets.move("T-2", "in-progress");
    expect(last(world, "T-2")).toMatchObject({ op: "move", from: "on-hold", to: "in-progress" });
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("of a relation, whichever side holds it", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {}, "T-3": {}, "T-7": {}, "T-8": {} });
    await branches(world, {
      develop: () => world.editConfig((c) => (c.relations[0].retired = true)),
      feature: async () => {
        const tickets = await at(world, "09:00");
        await tickets.link("T-1", { rel: "blocks", key: "T-2" });
        await tickets.link("T-1", { rel: "blocks", key: "T-999", url: "https://example.com/T-999" });
      },
    });
    merge(world);
    const { followUps, conflicts } = await (await world.open()).resolve();
    expect(conflicts).toEqual([]);
    expect(followUps.map((f) => f.value)).toEqual(["tix unlink T-1 --rel blocks T-2", "tix unlink T-1 --rel blocks T-999"]);
    finish(world);
    world.write("tickets/T-8/events.jsonl", world.read("tickets/T-8/events.jsonl") + event({ op: "link", rel: "is_blocked_by", key: "T-7" }));
    const tickets = await world.open();
    await tickets.validate({ fixDerived: true }).catch(() => {});

    await tickets.unlink("T-1", { rel: "blocks", key: "T-2" });
    expect([last(world, "T-1"), last(world, "T-2")]).toMatchObject([{ op: "unlink", rel: "blocks" }, { op: "unlink", rel: "is_blocked_by" }]);
    await tickets.unlink("T-1", { rel: "blocks", key: "T-999" });
    expect(last(world, "T-1")).toMatchObject({ op: "unlink", key: "T-999" });
    expect(world.exists("tickets/T-999")).toBe(false);
    const own = world.lines("T-7");
    await tickets.unlink("T-7", { rel: "blocks", key: "T-8" });
    expect(world.lines("T-7")).toEqual(own);
    expect(last(world, "T-8")).toMatchObject({ op: "unlink", rel: "is_blocked_by", key: "T-7" });
    expect((await tickets.validate()).diagnostics).toEqual([]);
    await fails(tickets.link("T-1", { rel: "blocks", key: "T-3" }), "unknown-value");
  });
});
