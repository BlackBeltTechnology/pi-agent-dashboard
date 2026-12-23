import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLines, realClock } from "../../../test-support/fakes.js";
import { runProcess } from "../../../test-support/processes.js";
import { fails, World } from "../../../test-support/world.js";
import { openTicketsWith } from "../open.js";

describe("new (E15)", () => {
  it("creates a ticket below its parent", async () => {
    const world = await World.create({ "T-3": {} });
    const tickets = await world.open();
    const { key, ticket, warnings } = await tickets.new("Task", "Fix login", { parent: "T-3", labels: ["b", "a", "b"], description: "Why.\n" });
    expect({ key, warnings }).toEqual({ key: "T-4", warnings: [] });
    expect(ticket).toMatchObject({ key: "T-4", title: "Fix login", type: "Task", status: "backlog", parent: "T-3", rank: null, reporter: "Levente Kiss", labels: ["a", "b"], created: "2026-12-03" });
    expect(world.front("T-4")).toMatchObject({ parent: "T-3", status: "backlog", rank: null });
    expect(world.events("T-4").map((e) => e.op)).toEqual(["create", "link"]);
    expect(world.front("T-3", "relations.md").children).toEqual(["T-4"]);
    expect((await tickets.show("T-4")).description).toBe("Why.");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("refuses unknown names and parents, and only warns about a module", async () => {
    const world = await World.create({ "T-3": {} });
    const tickets = await world.open();
    const before = world.snapshot();
    await fails(tickets.new("Saga", "X"), "unknown-value");
    await fails(tickets.new("Task", "X", { priority: "Urgent" }), "unknown-value");
    await fails(tickets.new("Task", "X", { parent: "T-999" }), "unknown-key");
    await fails(tickets.new("Task", "  "), "usage");
    await fails(tickets.new("Task", "X", { description: "a\n<<<<<<< HEAD\nb" }), "usage");
    expect(world.snapshot()).toEqual(before);
    const { key, warnings } = await tickets.new("Task", "X", { modules: ["nope"] });
    expect(key).toBe("T-4");
    expect(warnings).toEqual([expect.objectContaining({ code: "module-unknown", module: "nope" })]);
  });

  it("keeps text of a hand-written body that looks like the derived Parent line", async () => {
    const world = await World.create({ "T-1": {} });
    world.write("tickets/T-1/ticket.md", `${world.read("tickets/T-1/ticket.md").split("\n---\n")[0]}\n---\n# A ticket\n\nParent: [Guide](guide.md)\n`);
    const tickets = await world.open();
    await tickets.note("T-1", "x");
    expect((await tickets.show("T-1")).description).toBe("Parent: [Guide](guide.md)");
  });

  it("keeps a description that looks like derived text", async () => {
    const world = await World.create();
    const tickets = await world.open();
    const description = "Created 2026-01-01 · Updated 2026-01-02T03:04:05Z\nParent: [T-9](../T-9/ticket.md)\n\n# Not the title\n\n    code first";
    const { key } = await tickets.new("Task", 'Say "hi" \\ there: #1', { description });
    const shown = await tickets.show(key);
    expect(shown.description).toBe(description);
    expect(shown.title).toBe("Say 'hi' / there: #1");
    await tickets.edit(key, { rank: 5 });
    expect((await tickets.show(key)).description).toBe(description);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});

describe("key allocation (E16)", () => {
  /** The working tree's highest key is T-40; the base holds `base`. */
  async function repo(base: string | undefined): Promise<World> {
    const world = await World.create(base ? { [base]: {} } : {});
    if (base) world.git("rm", "-rq", `tickets/${base}`);
    else {
      world.git("rm", "-rq", "--cached", "tickets");
      world.push("no tickets on the base");
    }
    world.seed({ "T-40": {} });
    world.commit("work");
    return world;
  }

  it.each([
    ["a base that is ahead", "T-42", "T-43"],
    ["a base that is behind", "T-38", "T-41"],
    ["a base without tickets/", undefined, "T-41"],
  ])("%s", async (_name, base, expected) => {
    const world = await repo(base);
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const { key, warnings } = await tickets.new("Task", "X");
    expect({ key, warnings }).toEqual({ key: expected, warnings: [] });
    expect(commandLines(seams).filter((c) => /^(fetch|pull|remote)/.test(c))).toEqual([]);
  });

  it("stops at the largest number a key may have", async () => {
    const world = await repo("T-38");
    world.writeRegistry("keys", [{ key: "T-999999999999998" }]);
    const tickets = await world.open();
    expect((await tickets.new("Task", "X")).key).toBe("T-999999999999999");
    const before = world.snapshot();
    expect((await fails(tickets.new("Task", "X"), "usage")).message).toContain("T-999999999999999");
    expect(world.snapshot()).toEqual(before);
  });

  it("counts reserved numbers of the clone", async () => {
    const world = await repo("T-38");
    world.writeRegistry("keys", [{ key: "T-50" }, { key: "X-90" }]);
    expect((await (await world.open()).new("Task", "X")).key).toBe("T-51");
    expect(world.registry("keys").map((k) => k.key)).toEqual(["T-50", "X-90", "T-51"]);
  });

  it("warns when origin/HEAD is missing", async () => {
    const world = await repo("T-42");
    world.git("remote", "set-head", "origin", "-d");
    const { key, warnings } = await (await world.open()).new("Task", "X");
    expect(key).toBe("T-41");
    expect(warnings).toEqual([{ code: "base-missing", message: "no base ref; allocating from the working tree and reservations only" }]);
  });

  it("prefers the operation's base over the handle's, and refuses one that does not resolve", async () => {
    const world = await repo("T-42");
    world.git("branch", "old", "develop~1");
    world.git("update-ref", "refs/heads/old", world.git("commit-tree", world.git("mktree", "--missing"), "-m", "x"));
    const tickets = await world.open({ baseRef: "old" });
    const before = world.snapshot();
    expect((await fails(tickets.new("Task", "X", { base: "origin/devlop" }), "usage")).message).toContain("origin/devlop");
    expect((await fails((await world.open({ baseRef: "origin/devlop" })).new("Task", "X"), "usage")).message).toContain("origin/devlop");
    expect(world.snapshot()).toEqual(before);
    expect((await tickets.new("Task", "X", { base: "origin/develop" })).key).toBe("T-43");
  });

  it("gives two worktrees of a clone different keys", async () => {
    const world = await repo("T-38");
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    for (let i = 0; i < 20; i++) {
      const handles = await Promise.all([world.root, second].map((root) => openTicketsWith({ root, identity: { login: "levente" } }, {}, world.seams({ clock: realClock() }))));
      const keys = await Promise.all(handles.map(async (tickets) => (await tickets.new("Task", "X")).key));
      expect(new Set(keys).size).toBe(2);
      expect(world.registry("keys").map((k) => k.key)).toEqual(expect.arrayContaining(keys));
    }
  });

  it("and two processes", async () => {
    const world = await repo("T-38");
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    const outcomes = await Promise.all([world.root, second].map((root) => runProcess(world, { root, call: ["new", "Task", "X"] }).outcome));
    const keys = outcomes.map((o) => (o.ok ? o.result.key : o));
    expect([...keys].sort()).toEqual(["T-41", "T-42"]);
  });
});
