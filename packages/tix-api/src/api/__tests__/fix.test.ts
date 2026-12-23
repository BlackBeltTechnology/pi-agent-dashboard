import { describe, expect, it } from "vitest";
import type { Json } from "../../format/__tests__/helpers/fixture.js";
import { fails, rulesOf, World } from "../../../test-support/world.js";

const rename = (from: string, to: string) => (s: Json) => {
  s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === from ? [to, { ...(v as object), formerly: [from] }] : [k, v])));
  s.required = s.required.map((k: string) => (k === from ? to : k));
};
/** Everything `--fix` must not touch. */
const fixed = (world: World) => Object.fromEntries(Object.entries(world.snapshot()).filter(([p]) => /events\.jsonl|config\.yaml|\.schema\/|\.frontmatter/.test(p)));

describe("--fix (E88, E93)", () => {
  it.each([World.create, World.createTree])("applies former names of keys and values (%#)", async (make) => {
    const world = await make({
      "T-1": { static: { fix_versions: '["1.0"]' } },
      "T-2": { static: { fix_versions: '["1.0"]' } },
      "T-3": { static: { priority: "High" } },
      "T-4": { static: { type: "Epic" } },
    });
    world.editSchema("ticket", rename("fix_versions", "releases"));
    world.editConfig((c) => {
      c.key_roles = { fix_versions: "releases" };
      c.priorities[0] = { name: "P1", formerly: ["High"] };
      c.types[2] = { name: "Epic", retired: true };
      c.workflow.states[1] = { name: "todo", formerly: ["open"] };
      c.workflow.ready = "open";
    });
    // T-4 needs its key renamed too; the retired type stays.
    const tickets = await world.open();
    const untouched = fixed(world);
    const error = await fails(tickets.validate({ fix: true }), "validation-failed");
    expect(rulesOf(error)).toEqual(["name-former config.yaml", "name-retired T-4/ticket.md"]);
    expect(error.details.diagnostics?.find((d) => d.rule === "name-former")?.message).toContain("todo");
    expect(error.details.paths).toEqual(["T-1", "T-2", "T-3", "T-4"].map((k) => `tickets/${k}/ticket.md`));
    for (const key of ["T-1", "T-2"]) {
      expect(world.read(`tickets/${key}/ticket.md`)).toMatch(/tags: \[\]\nreleases: \["1\.0"\]\nrank:/);
      expect(world.read(`tickets/${key}/ticket.md`)).not.toContain("fix_versions");
    }
    expect([world.front("T-3").priority, world.front("T-4").type]).toEqual(["P1", "Epic"]);
    expect(fixed(world)).toEqual(untouched);

    world.editConfig((c) => (c.workflow.ready = "todo"));
    await tickets.edit("T-4", { type: "Task" });
    const before = world.snapshot();
    expect((await tickets.validate({ fix: true })).paths).toEqual([]);
    expect(world.snapshot()).toEqual(before);
  });

  it("leaves a key beside its former name, and a former name of a retired entry", async () => {
    const world = await World.create();
    world.editSchema("ticket", (s) => (s.properties.fix_versions.formerly = ["releases"]));
    world.editConfig((c) => {
      c.priorities[0] = { name: "P1", formerly: ["High"] };
      c.types.push({ name: "Feature", formerly: ["Story"], retired: true });
    });
    world.seed({ "T-1": { static: { releases: '["1.2"]', fix_versions: '["1.3"]', priority: "High" } }, "T-4": { static: { type: "Story" } } });
    const tickets = await world.open();
    const untouched = fixed(world);
    const first = await fails(tickets.validate({ fix: true }), "validation-failed");
    expect(rulesOf(first)).toEqual(["name-former-duplicate T-1/ticket.md", "name-retired T-4/ticket.md"]);
    expect(world.front("T-1")).toMatchObject({ releases: ["1.2"], fix_versions: ["1.3"], priority: "P1" });
    expect(world.front("T-4").type).toBe("Story");
    const before = world.snapshot();
    await fails(tickets.validate({ fix: true }), "validation-failed");
    expect(world.snapshot()).toEqual(before);
    expect(fixed(world)).toEqual(untouched);
  });
});

describe("--rename-key (E96)", () => {
  async function pending(text = (config: string) => config): Promise<World> {
    const world = await World.create({ "T-1": { static: { priority: "High" } } });
    world.editSchema("ticket", rename("priority", "severity"));
    world.write("tickets/config.yaml", text(`${world.read("tickets/config.yaml").replace(/^search_weights:[\s\S]*/m, "")}# weights\nsearch_weights:\n  - when: {priority: High} # urgent\n    factor: 0.9\n`));
    return world;
  }

  it("is refused until the pending rename is named", async () => {
    const world = await pending();
    const tickets = await world.open();
    const before = world.snapshot();
    expect(rulesOf(await fails(tickets.validate({ fix: true }), "validation-failed"))).toContain("key-role-unbound .schema/ticket.json");
    expect(world.snapshot()).toEqual(before);
    const wrong: Record<string, string>[] = [{ priority: "urgency" }, { rank: "rank" }, { nope: "x" }];
    for (const renameKey of wrong) await fails(tickets.validate({ fix: true, renameKey }), "usage");
    await fails(tickets.validate({ renameKey: { priority: "severity" } }), "usage");
    expect(world.snapshot()).toEqual(before);
  });

  it.each<[string, (config: string) => string, (config: string) => string]>([
    ["no key_roles", (c) => c, (c) => `${c}key_roles: {priority: severity}\n`],
    ["an empty key_roles", (c) => `key_roles: {}\n${c}`, (c) => `key_roles: {priority: severity}\n${c}`],
    ["a key_roles without a value", (c) => `key_roles:\n${c}`, (c) => `key_roles: {priority: severity}\n${c}`],
    ["a flow map", (c) => `key_roles: {labels: labels}\n${c}`, (c) => `key_roles: {priority: severity, labels: labels}\n${c}`],
    ["a block map", (c) => `key_roles:\n  labels: labels # l\n${c}`, (c) => `key_roles:\n  priority: severity\n  labels: labels # l\n${c}`],
    ["the old binding", (c) => `key_roles: {priority: priority}\n${c}`, (c) => `key_roles: {priority: severity}\n${c}`],
  ])("with %s keeps every other byte", async (_name, before, after) => {
    const world = await pending();
    const plain = world.read("tickets/config.yaml");
    world.write("tickets/config.yaml", before(plain));
    const tickets = await world.open();
    const { paths } = await tickets.validate({ fix: true, renameKey: { priority: "severity" } });
    expect(world.read("tickets/config.yaml")).toBe(after(plain.replace("when: {priority: High} # urgent", "when: {severity: High} # urgent")));
    expect(paths).toEqual(["tickets/T-1/ticket.md", "tickets/config.yaml"]);
    expect(world.front("T-1").severity).toBe("High");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});
