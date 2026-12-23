import { describe, expect, it } from "vitest";
import { fails, World } from "../../../test-support/world.js";

describe("creating a ticket that is done already (E98)", () => {
  it("needs a confirmation, a done state and a known resolution", async () => {
    const world = await World.create({}, { config: (c) => (c.resolutions = ["fixed"]) });
    const tickets = await world.open();
    const before = world.snapshot();
    const refused = await fails(tickets.new("Task", "Old bug", { status: "done", resolution: "fixed" }), "create-done");
    expect(refused.details).toEqual({ status: "done", resolution: "fixed" });
    await fails(tickets.new("Task", "X", { status: "in-progress", confirmDone: true }), "usage");
    await fails(tickets.new("Task", "X", { status: "done", resolution: "nope", confirmDone: true }), "unknown-value");
    expect(world.snapshot()).toEqual(before);

    const { key, ticket } = await tickets.new("Task", "Old bug", { status: "done", resolution: "fixed", confirmDone: true });
    expect(ticket).toMatchObject({ status: "done", resolution: "fixed", resolved: "2026-12-03" });
    const [create, move] = world.events(key);
    expect(create).toMatchObject({ op: "create", status: "backlog" });
    expect(move).toMatchObject({ op: "move", from: "backlog", to: "done", resolution: "fixed", ts: create.ts });
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});
