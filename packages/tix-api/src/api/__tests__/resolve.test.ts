import { describe, expect, it } from "vitest";
import { at, branches, finish, merge } from "../../../test-support/merge.js";
import { event, fails, type Seed, sha, snapshot, World } from "../../../test-support/world.js";
import type { Json } from "../../format/__tests__/helpers/fixture.js";
import type { ResolveOptions } from "../types.js";

const LEVENTE = "Levente Kiss";
const ANNA = "Anna Szabó";
const lines = (text: string) => text.split("\n").filter(Boolean);
const blob = (world: World, ref: string, path: string) => world.git("show", `${ref}:${path}`);
const eventsAt = (world: World, ref: string, key: string) => lines(blob(world, ref, `tickets/${key}/events.jsonl`));
const append = (world: World, key: string, ...text: string[]) => world.write(`tickets/${key}/events.jsonl`, world.read(`tickets/${key}/events.jsonl`) + text.join(""));
const repair = async (world: World) => void (await (await world.open()).validate({ fixDerived: true }));
const resolve = async (world: World, options?: ResolveOptions) => (await world.open()).resolve(options);
const lastOp = (world: World, key: string, op: string) => world.events(key).findLast((e) => e.op === op);
/** Every event line of the ticket stands on one of the sides, or was added by this run. */
const untouched = (world: World, key: string, added = 0) => {
  const known = new Set([...eventsAt(world, "MERGE_HEAD", key), ...(world.tryGit("cat-file", "-e", `HEAD:tickets/${key}/events.jsonl`).status === 0 ? eventsAt(world, "HEAD", key) : [])]);
  expect(world.lines(key).filter((l) => !known.has(l))).toHaveLength(added);
};
const valid = async (world: World) => expect((await (await world.open()).validate({ base: "origin/develop" })).diagnostics.filter((d) => d.severity === "error")).toEqual([]);

describe("union (E40, E41, E44)", () => {
  it("keeps the default side's lines, appends the branch's, and never touches the index", async () => {
    const world = await World.create({ "T-1": {} });
    await branches(world, {
      develop: async () => {
        const tickets = await at(world, "09:00");
        await tickets.note("T-1", "theirs");
        await tickets.edit("T-1", { rank: 7 });
      },
      feature: async () => {
        const tickets = await at(world, "09:30");
        await tickets.move("T-1", "in-progress");
        await tickets.note("T-1", "ours");
      },
    });
    merge(world);
    // Conflict markers in the working tree are no input.
    expect(world.read("tickets/T-1/comments.md")).toContain("<<<<<<<");
    const staged = world.git("ls-files", "-s");
    const { paths, conflicts, warnings, followUps } = await resolve(world);
    expect({ conflicts, warnings, followUps }).toEqual({ conflicts: [], warnings: [], followUps: [] });
    expect(world.lines("T-1")).toEqual([...eventsAt(world, "MERGE_HEAD", "T-1"), eventsAt(world, "HEAD", "T-1").at(-1)]);
    const shown = await (await world.open()).show("T-1");
    expect(shown).toMatchObject({ status: "in-progress", rank: 7 });
    expect(shown.comments.map((c) => c.body)).toEqual(["theirs", "ours"]);
    expect(shown.warnings).toBeUndefined();
    expect(paths).toEqual(expect.arrayContaining(["tickets/T-1/comments.md", "tickets/T-1/ticket.md"]));
    expect(world.git("ls-files", "-s")).toBe(staged);
    for (const path of Object.keys(snapshot(world.path("tickets/T-1")))) expect(world.read(`tickets/T-1${path}`)).not.toContain("<<<<<<<");
    // A second run finds nothing to do.
    expect((await resolve(world)).paths).toEqual([]);
    await valid(world);
    finish(world);
    await valid(world);
  });

  it("keeps the same move of both sides", async () => {
    const world = await World.create({ "T-1": {} });
    const move = (time: string) => async () => void (await (await at(world, time)).move("T-1", "in-progress"));
    await branches(world, { develop: move("09:00"), feature: move("09:30") });
    merge(world);
    expect((await resolve(world)).conflicts).toEqual([]);
    expect(world.events("T-1").filter((e) => e.op === "move" && e.to === "in-progress")).toHaveLength(2);
    await valid(world);
  });

  it("works at a step of a rebase", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    await branches(world, { develop: async () => void (await (await at(world, "09:00")).note("T-1", "theirs")), feature: async () => void (await (await at(world, "09:10")).move("T-2", "done")) });
    await (await at(world, "09:20")).note("T-1", "ours");
    world.commit("two");
    await (await at(world, "09:30")).move("T-1", "in-review");
    world.commit("three");
    for (let status = world.tryGit("rebase", "-q", "origin/develop").status, step = 0; status !== 0; step++) {
      if (step > 4) throw new Error("the rebase does not end");
      await resolve(world);
      world.git("add", "-A");
      status = world.tryGit("-c", "core.editor=true", "rebase", "--continue").status;
    }
    const shown = await (await world.open()).show("T-1");
    expect(shown.status).toBe("in-review");
    expect(shown.comments.map((c) => c.body)).toEqual(["theirs", "ours"]);
    await valid(world);
  });

  it("re-derives a folder git merged cleanly, and follows MERGE_HEAD when the base ref is older (E41)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    await branches(world, {
      feature: async () => {
        // The derived files are left behind, so git has nothing to conflict on.
        append(world, "T-1", event({ op: "move", from: "todo", to: "in-progress" }));
      },
    });
    world.git("switch", "-q", "develop");
    const { id } = await (await at(world, "09:00")).note("T-2", "later");
    const later = world.commit("C2");
    world.git("switch", "-q", "feature");
    world.git("merge", "-q", "--no-ff", "--no-commit", later);
    const { paths } = await resolve(world);
    expect(paths).toEqual(["tickets/T-1/ticket.md"]);
    expect(world.front("T-1").status).toBe("in-progress");
    expect(world.read("tickets/T-2/comments.md")).toContain(id);
  });

  it("reports damage in a blob, clashes and concurrent assignments (E44)", async () => {
    const damaged = await World.create({ "T-1": {}, "T-2": {} });
    await branches(damaged, { develop: () => damaged.replace("tickets/T-2/ticket.md", "key: T-2", 'key: T-2\ntitle: "x'), feature: async () => void (await (await at(damaged, "09:00")).move("T-1", "done")) });
    merge(damaged);
    const before = damaged.snapshot();
    const error = await fails(resolve(damaged), "validation-failed");
    expect(error.details.diagnostics?.[0].file).toBe("tickets/T-2/ticket.md");
    expect(damaged.snapshot()).toEqual(before);

    const world = await World.create({ "T-1": {}, "T-3": {} });
    const clash = (id: string, to: string) => event({ op: "move", from: "todo", to, id });
    // Two different lines with one id on develop already: its own problem.
    append(world, "T-3", clash("B2C3D4", "in-progress"), clash("B2C3D4", "in-review"));
    await repair(world).catch(() => {});
    world.push("clash on develop");
    await branches(world, {
      develop: async () => {
        await (await at(world, "09:00")).claim("T-1", { force: true });
        world.replace("tickets/T-1/events.jsonl", `"assignee":"${LEVENTE}"`, `"assignee":"${ANNA}"`);
        await repair(world).catch(() => {});
      },
      feature: async () => {
        await (await at(world, "09:30")).claim("T-1");
        await (await at(world, "09:30")).note("T-3", "x");
      },
    });
    merge(world);
    const { warnings, conflicts } = await resolve(world);
    expect(conflicts).toEqual([]);
    const branchAssign = JSON.parse(eventsAt(world, "HEAD", "T-1").find((l) => l.includes('"assign"')) as string);
    expect(warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "assign-concurrent", key: "T-1", eventId: branchAssign.id, assignee: LEVENTE, defaultAssignee: ANNA }),
      expect.objectContaining({ rule: "event-id-collision", key: "T-3", eventId: "B2C3D4" }),
    ]));
  });
});

describe("a ticket one side deleted", () => {
  it.each(["develop", "feature"] as const)("stays deleted when the other side left it alone (%s)", async (side) => {
    const world = await World.create({ "T-1": {}, "T-5": {} });
    const remove = () => void world.git("rm", "-rq", "tickets/T-5");
    const note = async () => void (await (await at(world, "09:00")).note("T-1", "x"));
    await branches(world, side === "develop" ? { develop: remove, feature: note } : { develop: note, feature: remove });
    merge(world);
    const { paths, warnings } = await resolve(world);
    expect([paths, warnings, world.exists("tickets/T-5")]).toEqual([[], [], false]);
  });

  it("is kept, with a warning, when the other side changed it", async () => {
    const world = await World.create({ "T-5": {} });
    await branches(world, { develop: () => void world.git("rm", "-rq", "tickets/T-5"), feature: async () => void (await (await at(world, "09:00")).note("T-5", "ours")) });
    merge(world);
    const { warnings } = await resolve(world);
    expect(warnings).toEqual([expect.objectContaining({ code: "ticket-restored", key: "T-5" })]);
    expect((await (await world.open()).show("T-5")).comments.map((c) => c.body)).toEqual(["ours"]);
  });
});

it.each(["develop", "feature"] as const)("a kept ticket keeps its files when %s deleted it", async (side) => {
  const file = "a-7HM2QX-x.png";
  const row = `| a-7HM2QX | x.png | attachments/${file} | 1 | image/png | ${sha("x")} | ${ANNA} | 2026-12-02T09:00:00Z |\n`;
  const world = await World.create({ "T-5": {} });
  world.write("tickets/T-5/attachments.md", `| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n${row}`);
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${sha("x")}\nsize 1\n`;
  world.write(`tickets/T-5/attachments/${file}`, pointer);
  await repair(world);
  world.push("attachment");
  const remove = () => void world.git("rm", "-rq", "tickets/T-5");
  const note = async () => void (await (await at(world, "09:00")).note("T-5", "x"));
  await branches(world, side === "develop" ? { develop: remove, feature: note } : { develop: note, feature: remove });
  merge(world);
  const { paths } = await resolve(world);
  expect(world.read(`tickets/T-5/attachments/${file}`)).toBe(pointer);
  expect(paths).toContain(`tickets/T-5/attachments/${file}`);
});

describe("static fields (E42)", () => {
  async function conflicting() {
    const world = await World.create({ "T-1": {}, "T-2": {}, "T-3": {} });
    await branches(world, {
      develop: async () => {
        const tickets = await at(world, "09:00");
        await tickets.edit("T-1", { title: "Theirs" });
        await tickets.edit("T-2", { title: "Theirs" });
        await tickets.note("T-3", "theirs");
      },
      feature: async () => {
        const tickets = await at(world, "09:30");
        await tickets.edit("T-1", { title: "Ours" });
        await tickets.edit("T-2", { priority: "High" });
        await tickets.note("T-3", "ours");
      },
    });
    merge(world);
    return world;
  }

  it("a field both sides changed is left to a human, the rest is done", async () => {
    const world = await conflicting();
    const { details } = await fails(resolve(world), "conflict");
    expect(details.cause).toBe("merge");
    expect(details.conflicts).toEqual([expect.objectContaining({ key: "T-1", file: "tickets/T-1/ticket.md", field: "title" })]);
    expect(world.read("tickets/T-1/ticket.md")).toContain("<<<<<<<");
    expect(world.front("T-2")).toMatchObject({ title: "Theirs", priority: "High" });
    expect(details.paths).toEqual(expect.arrayContaining(["tickets/T-2/ticket.md", "tickets/T-3/comments.md"]));
    expect(details.paths).not.toContain("tickets/T-1/ticket.md");
  });

  it("a staged file settles it", async () => {
    const world = await conflicting();
    await fails(resolve(world), "conflict");
    world.write("tickets/T-1/ticket.md", blob(world, "MERGE_HEAD", "tickets/T-1/ticket.md").replaceAll("Theirs", "Agreed").concat("\n"));
    world.git("add", "tickets/T-1/ticket.md");
    await resolve(world);
    expect((await (await world.open()).show("T-1")).title).toBe("Agreed");
    await valid(world);
  });
});

describe("flows (E43)", () => {
  it("other merges are refused, and nothing changes", async () => {
    const make = async () => {
      const world = await World.create({ "T-1": {} });
      await branches(world, { feature: async () => void (await (await at(world, "09:00")).move("T-1", "done")) });
      return world;
    };
    const onDevelop = await make();
    onDevelop.git("switch", "-q", "develop");
    onDevelop.git("merge", "-q", "--no-ff", "--no-commit", "feature");
    const idle = await make();
    const sideways = await make();
    sideways.git("switch", "-qc", "feature-b", "develop");
    await (await at(sideways, "09:10")).note("T-1", "x");
    sideways.commit("b");
    sideways.git("switch", "-q", "develop");
    sideways.write("x", "x");
    sideways.push("ahead");
    sideways.git("switch", "-q", "feature");
    sideways.tryGit("merge", "-q", "--no-ff", "--no-commit", "feature-b");
    for (const world of [onDevelop, idle, sideways]) {
      const [before, status] = [world.snapshot(), world.git("status", "--porcelain")];
      const error = await fails(resolve(world), "conflict");
      expect(error.message).toContain("git merge origin/<default branch>");
      expect(error.details).toMatchObject({ cause: "merge", paths: [], conflicts: [], warnings: [], followUps: [] });
      expect([world.snapshot(), world.git("status", "--porcelain")]).toEqual([before, status]);
    }
  });
});

describe("branch events under the merged rules (E72)", () => {
  const config = (c: Json) => {
    c.workflow.states.splice(3, 0, "on-hold");
    c.workflow.category["on-hold"] = "in-progress";
    c.resolutions.push("Won't do");
  };
  const make = (extra: Record<string, Seed> = {}) => World.create({ "T-1": {}, "T-4": { status: "in-progress" }, "T-6": { status: "in-review" }, ...extra }, { config });
  const renameState = (world: World) => async () => {
    world.editConfig((c) => {
      c.workflow.states = c.workflow.states.map((s: unknown) => (s === "in-review" ? { name: "review", formerly: ["in-review"] } : s));
      c.workflow.category = { ...c.workflow.category, review: "in-progress" };
      delete c.workflow.category["in-review"];
      delete c.workflow.labels["in-review"];
    });
    await (await world.open()).validate({ fix: true });
  };
  const retireState = (world: World) => () => world.editConfig((c) => (c.workflow.states[3] = { name: "on-hold", retired: true }));

  it("(a) a move from a state develop left is a conflict", async () => {
    const world = await make();
    await branches(world, { develop: async () => void (await (await at(world, "09:00")).move("T-1", "not-planned", { reason: "x" })), feature: async () => void (await (await at(world, "09:30")).move("T-1", "in-progress")) });
    merge(world);
    const before = world.snapshot();
    const { details } = await fails(resolve(world), "conflict");
    const { id } = JSON.parse(eventsAt(world, "HEAD", "T-1").at(-1) as string);
    expect(details.conflicts).toEqual([expect.objectContaining({ rule: "move-from-stale", key: "T-1", eventId: id, message: expect.stringContaining("not-planned") })]);
    expect(details.paths).toEqual([]);
    expect(world.snapshot()).toEqual(before);
  });

  it.each(["before", "after"])("(b) a move into a state develop renamed %s it is kept as written", async (order) => {
    const world = await make();
    await branches(world, {
      develop: renameState(world),
      feature: async () => void (await (await at(world, order === "before" ? "09:00" : "09:50")).move("T-1", "in-review")),
    });
    merge(world);
    await resolve(world);
    expect(lastOp(world, "T-1", "move").to).toBe("in-review");
    untouched(world, "T-1");
    expect(world.front("T-1").status).toBe("review");
    finish(world);
    await valid(world);
  });

  it("(f, g) a retired state or resolution becomes a follow-up", async () => {
    const world = await make();
    await branches(world, {
      develop: () => {
        retireState(world)();
        world.editConfig((c) => (c.resolutions = c.resolutions.map((r: unknown) => (r === "Obsolete" ? { name: r, retired: true } : r))));
      },
      feature: async () => {
        const tickets = await at(world, "09:00");
        await tickets.move("T-4", "on-hold");
        await tickets.move("T-6", "not-planned", { resolution: "Obsolete", reason: "x" });
      },
    });
    merge(world);
    const { conflicts, warnings, followUps } = await resolve(world);
    expect(conflicts).toEqual([]);
    const retired = warnings.filter((w) => "rule" in w && w.rule === "name-retired");
    expect(retired.map((w) => [w.key, "eventId" in w])).toEqual([["T-4", false], ["T-6", false]]);
    expect(followUps.map((f) => f.value)).toEqual(["tix move T-4 backlog", expect.stringMatching(/^tix move T-6 not-planned --resolution /)]);
    untouched(world, "T-4");
  });

  it("(e) damage develop has is a warning, the same from the branch a conflict", async () => {
    const link = event({ op: "link", rel: "blocks", key: "T-99" });
    for (const side of ["develop", "feature"] as const) {
      const world = await make();
      const move = async () => void (await (await at(world, "09:30")).move("T-1", "in-progress"));
      const damage = async () => {
        append(world, "T-1", link);
        await repair(world).catch(() => {});
      };
      await branches(world, side === "develop" ? { develop: damage, feature: move } : { feature: damage });
      if (side === "feature") await branches(world, { develop: async () => void (await (await at(world, "09:00")).note("T-1", "x")) });
      merge(world);
      const found = expect.objectContaining({ rule: "relation-target-missing", key: "T-1" });
      if (side === "develop") {
        const { conflicts, warnings } = await resolve(world);
        expect([conflicts, warnings]).toEqual([[], [found]]);
      } else {
        const { details } = await fails(resolve(world), "conflict");
        expect(details.conflicts).toEqual([expect.objectContaining({ rule: "relation-target-missing", eventId: JSON.parse(link).id })]);
      }
    }
  });

  it("(h) a link under a retired relation is one follow-up for the pair", async () => {
    const world = await make();
    await branches(world, {
      develop: () => world.editConfig((c) => (c.relations[0].retired = true)),
      feature: async () => void (await (await at(world, "09:00")).link("T-4", { rel: "is_blocked_by", key: "T-1" })),
    });
    merge(world);
    const { conflicts, warnings, followUps } = await resolve(world);
    expect(conflicts).toEqual([]);
    expect(warnings.map((w) => ["rule" in w && w.rule, w.key, "eventId" in w])).toEqual([["name-retired", "T-1", false], ["name-retired", "T-4", false]]);
    expect(followUps.map((f) => f.value)).toEqual(["tix unlink T-1 --rel blocks T-4"]);
    untouched(world, "T-1");
    untouched(world, "T-4");
  });

  it("(i) a backward move is nobody's concern", async () => {
    const world = await make();
    await branches(world, { develop: async () => void (await (await at(world, "09:00")).note("T-1", "x")), feature: async () => void (await (await at(world, "09:30")).move("T-6", "in-progress")) });
    merge(world);
    expect(await resolve(world)).toMatchObject({ conflicts: [], warnings: [] });
  });

  /** Both sides unlink; the branch links again, and at one instant the two folders fold in opposite orders. */
  async function asymmetric(world: World) {
    const ts = "2026-12-03T09:00:00Z";
    const line = (id: string, op: string, rel: string, key: string) => event({ id, ts, op, rel, key });
    await branches(world, {
      develop: async () => {
        append(world, "T-2", line("AAAAA1", "unlink", "blocks", "T-3"));
        append(world, "T-3", line("ZZZZZ1", "unlink", "is_blocked_by", "T-2"));
        await repair(world);
      },
      feature: async () => {
        append(world, "T-2", line("BBBBB1", "unlink", "blocks", "T-3"), line("CCCCC1", "link", "blocks", "T-3"));
        append(world, "T-3", line("BBBBB2", "unlink", "is_blocked_by", "T-2"), line("CCCCC2", "link", "is_blocked_by", "T-2"));
        await repair(world);
      },
    });
    merge(world);
  }
  const linked = { "T-2": { links: { blocks: ["T-3"] } }, "T-3": { links: { is_blocked_by: ["T-2"] } } };

  it("(d) a relation that ends one-sided is a conflict, until both halves are dropped (E81 f)", async () => {
    const world = await make(linked);
    await asymmetric(world);
    const { details } = await fails(resolve(world), "conflict");
    expect(details.conflicts).toEqual([expect.objectContaining({ rule: "relation-asymmetric", key: "T-2" })]);
    expect(details.conflicts?.[0]).not.toHaveProperty("eventId");
    await fails(resolve(world, { dropEvents: [{ key: "T-3", id: "CCCCC2" }] }), "conflict");
    const both = [{ key: "T-2", id: "CCCCC1" }, { key: "T-3", id: "CCCCC2" }];
    expect((await resolve(world, { dropEvents: both })).dropped).toEqual(both);
    await valid(world);
  });
});

describe("remedies (E81)", () => {
  it("(a, c, d, g, i, j) drops a stale move, and only what the branch alone has", async () => {
    const world = await World.create({ "T-1": {}, "T-9": {} });
    await branches(world, {
      develop: async () => void (await (await at(world, "09:00")).move("T-1", "not-planned", { reason: "x" })),
      feature: async () => {
        const tickets = await at(world, "09:30");
        await tickets.move("T-1", "in-progress");
        await tickets.edit("T-1", { rank: 4 });
        await tickets.new("Task", "New");
      },
    });
    merge(world);
    const own = eventsAt(world, "HEAD", "T-1").map((l) => JSON.parse(l));
    const stale = own.find((e) => e.to === "in-progress").id;
    const theirs = JSON.parse(eventsAt(world, "MERGE_HEAD", "T-1").at(-1) as string).id;
    const before = world.snapshot();
    const refused: [ResolveOptions, string][] = [
      [{ dropEvents: [{ key: "T-1", id: theirs }] }, theirs],
      [{ dropEvents: [{ key: "T-10", id: world.events("T-10")[0].id }] }, world.events("T-10")[0].id],
      [{ dropEvents: [{ key: "T-1", id: own.at(-1).id }] }, own.at(-1).id],
      [{ dropEvents: [{ key: "T-9", id: world.events("T-9")[0].id }] }, "T-9"],
      [{ reid: [{ key: "T-1", id: stale }] }, stale],
    ];
    for (const [options, named] of refused) expect((await fails(resolve(world, options), "usage")).message).toContain(named);
    expect(world.snapshot()).toEqual(before);
    const { dropped, conflicts } = await resolve(world, { dropEvents: [{ key: "T-1", id: stale }] });
    expect([dropped, conflicts]).toEqual([[{ key: "T-1", id: stale }], []]);
    expect(world.lines("T-1")).toEqual([...eventsAt(world, "MERGE_HEAD", "T-1"), eventsAt(world, "HEAD", "T-1").at(-1)]);
    expect((await (await world.open()).show("T-1"))).toMatchObject({ status: "not-planned", rank: 4 });
  });

  it("(b, b2) gives a clashing event, comment or attachment a new id", async () => {
    const world = await World.create({ "T-1": {} });
    const comment = (minute: string, id: string, body: string) => `### 2026-12-03 ${minute} · ${ANNA} · ${id}\n\n${body}\n\n`;
    const HEAD = "| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n";
    const row = (name: string) => `| a-D4E5F6 | ${name} | https://example.com/${name} |  | text/plain |  | ${ANNA} | 2026-12-03T09:00:00Z |\n`;
    await branches(world, {
      develop: async () => {
        append(world, "T-1", event({ op: "assign", assignee: ANNA, id: "A1B2C3" }));
        world.write("tickets/T-1/comments.md", comment("08:00", "n-AAAAAA", "one") + comment("08:20", "n-C3D4E5", "theirs"));
        world.write("tickets/T-1/attachments.md", HEAD + row("theirs.txt"));
        await repair(world);
      },
      feature: async () => {
        append(world, "T-1", event({ op: "move", from: "todo", to: "in-review", id: "A1B2C3" }));
        world.write("tickets/T-1/comments.md", comment("08:10", "n-C3D4E5", "ours"));
        world.write("tickets/T-1/attachments.md", HEAD + row("ours.txt"));
        await repair(world);
      },
    });
    merge(world);
    const { details } = await fails(resolve(world), "conflict");
    expect(details.conflicts?.map((c) => [c.rule, c.key, c.eventId ?? c.id]).toSorted()).toEqual([["event-id-collision", "T-1", "A1B2C3"], ["id-duplicate", "T-1", "a-D4E5F6"], ["id-duplicate", "T-1", "n-C3D4E5"]]);
    const reid = ["A1B2C3", "n-C3D4E5", "a-D4E5F6"].map((id) => ({ key: "T-1", id }));
    const { reIded, conflicts } = await resolve(world, { reid });
    expect(conflicts).toEqual([]);
    expect(reIded.map(({ id }) => id)).toEqual(["A1B2C3", "n-C3D4E5", "a-D4E5F6"]);
    const [eventId, commentId, rowId] = reIded.map((r) => r.newId);
    expect(world.lines("T-1").at(-1)).toBe(eventsAt(world, "HEAD", "T-1").at(-1)?.replace("A1B2C3", eventId));
    const shown = await (await world.open()).show("T-1");
    expect(shown.comments.map((c) => [c.id, c.body, c.created.slice(11, 16)])).toEqual([["n-AAAAAA", "one", "08:00"], [commentId, "ours", "08:10"], ["n-C3D4E5", "theirs", "08:20"]]);
    expect(shown.attachments.map((a) => [a.id, a.file]).toSorted()).toEqual([["a-D4E5F6", "theirs.txt"], [rowId, "ours.txt"]].toSorted());
    await valid(world);
  });
});

describe("config and schema files (E83)", () => {
  const label = (world: World, text: string) => () => world.editConfig((c) => (c.workflow.labels["in-review"] = text));

  it("changed on both sides are settled by hand first, in a merge and in a rebase", async () => {
    for (const flow of ["merge", "rebase"] as const) {
      const world = await World.create({ "T-1": {} });
      await branches(world, { develop: label(world, "Theirs"), feature: async () => {
        label(world, "Ours")();
        await (await at(world, "09:00")).move("T-1", "in-progress");
      } });
      if (flow === "merge") merge(world);
      else world.tryGit("rebase", "-q", "origin/develop");
      const before = world.snapshot();
      const { details, message } = await fails(resolve(world), "conflict");
      expect(message).toContain("tickets/config.yaml");
      expect(details).toMatchObject({ cause: "merge", paths: [], warnings: [], followUps: [], conflicts: [{ key: "tickets/config.yaml" }] });
      expect(world.snapshot()).toEqual(before);
      world.editConfig((c) => (c.workflow.labels["in-review"] = "Agreed"));
      world.git("add", "tickets/config.yaml");
      await resolve(world);
      expect(world.front("T-1").status).toBe("in-progress");
      expect((await (await world.open()).validate()).diagnostics).toEqual([]);
    }
  });

  it("merged cleanly with an error of the branch are a conflict, with one of develop a warning", async () => {
    for (const early of [false, true]) {
      const world = await World.create({ "T-1": {} });
      const wip = () => world.editConfig((c) => (c.workflow.labels.wip = "WIP"));
      if (early) {
        wip();
        world.push("wip on develop");
      }
      await branches(world, {
        develop: () => world.editConfig((c) => c.modules.push("db")),
        feature: early ? () => world.editConfig((c) => c.resolutions.push("Late")) : wip,
      });
      merge(world);
      expect(world.read("tickets/config.yaml")).not.toContain("<<<<<<<");
      const found = expect.objectContaining({ rule: "workflow-label", key: "tickets/config.yaml" });
      if (early) expect(await resolve(world)).toMatchObject({ conflicts: [], warnings: [found] });
      else expect((await fails(resolve(world), "conflict")).details.conflicts).toEqual([found]);
    }
  });
});

describe("renames across the merge (E90, E94)", () => {
  const renameKey = (from: string, to: string) => (s: Json) => {
    s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === from ? [to, { ...(v as object), formerly: [from] }] : [k, v])));
    s.required = s.required.map((k: string) => (k === from ? to : k));
  };
  const fix = async (world: World) => void (await (await world.open()).validate({ fix: true }));

  it("(a) a renamed key takes the branch's value", async () => {
    const world = await World.create();
    world.editSchema("ticket", (s) => (s.properties.sev = { type: "string" }));
    world.seed({ "T-1": { static: { sev: "S3" } } });
    await repair(world);
    world.push("sev");
    await branches(world, {
      develop: async () => {
        world.editSchema("ticket", renameKey("sev", "severity"));
        await fix(world);
      },
      feature: async () => {
        world.schemas = {};
        await (await at(world, "09:00")).edit("T-1", { set: { sev: "S1" } });
      },
    });
    merge(world);
    await resolve(world);
    expect([world.front("T-1").severity, world.front("T-1").sev]).toEqual(["S1", undefined]);
    untouched(world, "T-1");
    await valid(world);
  });

  it("former keys of the comments file are renamed too", async () => {
    const world = await World.create({ "T-1": {} });
    const optional = { type: "string" };
    world.editSchema("comments", (s) => (s.properties.team = optional));
    world.push("team");
    await branches(world, {
      develop: () => world.editSchema("comments", (s) => {
        delete s.properties.team;
        s.properties.group = { ...optional, formerly: ["team"] };
      }),
      feature: async () => {
        world.schemas = {};
        await (await at(world, "09:00")).note("T-1", "x");
      },
    });
    world.write("tickets/T-1/comments.md", world.read("tickets/T-1/comments.md").replace(/^(last: .*)$/m, "$1\nteam: core"));
    world.commit("team");
    merge(world);
    expect((await resolve(world)).conflicts).toEqual([]);
    expect(world.front("T-1", "comments.md").group).toBe("core");
  });

  it("(b, c, d) values of new and changed branch tickets are renamed or handed on", async () => {
    const world = await World.create({ "T-2": {} });
    await branches(world, {
      develop: async () => {
        world.editConfig((c) => {
          c.priorities[0] = { name: "P1", formerly: ["High"] };
          c.types[2] = { name: "Epic", retired: true };
        });
        world.editSchema("ticket", (s) => {
          s.properties.team = { type: "string" };
          s.required.push("team");
        });
        await (await at(world, "09:00")).edit("T-2", { set: { team: "core" } });
      },
      feature: async () => {
        const tickets = await at(world, "09:30");
        await tickets.new("Task", "New", { priority: "High" });
        await tickets.edit("T-2", { type: "Epic" });
      },
    });
    merge(world);
    const { warnings, followUps, conflicts } = await resolve(world);
    expect(conflicts).toEqual([]);
    expect(world.front("T-3").priority).toBe("P1");
    untouched(world, "T-2");
    expect(warnings.map((w) => ["rule" in w && w.rule, w.key])).toEqual([["name-retired", "T-2"], ["schema-missing-key", "T-3"]]);
    expect(followUps.map((f) => f.value)).toEqual([expect.stringMatching(/^tix edit T-2 --type/), expect.stringMatching(/^tix edit T-3 --set team=/)]);
  });

  it("(e, f) two renames of one state, and one schema line changed twice, are conflicts", async () => {
    const world = await World.create({ "T-1": {} });
    // Both drop the old lines and add their own far apart, so that git merges the file.
    const text = world.read("tickets/config.yaml");
    const claim = (name: string, state: string, category: string) => () =>
      world.write(
        "tickets/config.yaml",
        text
          .replace(/^ +(?:- in-review|in-review: .*)\n/gm, "")
          .replace(`    - ${state}\n`, `    - ${state}\n    - name: ${name}\n      formerly:\n        - in-review\n`)
          .replace(category, `${category}\n    ${name}: in-progress`),
      );
    await branches(world, {
      develop: claim("review", "backlog", "    backlog: todo"),
      feature: claim("checking", "duplicate", "    duplicate: done"),
    });
    merge(world);
    expect(world.read("tickets/config.yaml")).not.toContain("<<<<<<<");
    const before = world.snapshot();
    const { details } = await fails(resolve(world), "conflict");
    expect(details.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ rule: "name-former-claimed", key: "tickets/config.yaml" })]));
    expect(world.snapshot()).toEqual(before);

    const schemas = await World.create({ "T-1": {} });
    const title = (value: string) => () => {
      schemas.schemas = {};
      schemas.editSchema("ticket", (s) => (s.title = value));
    };
    await branches(schemas, { develop: title("a"), feature: title("b") });
    merge(schemas);
    const files = schemas.snapshot();
    expect((await fails(resolve(schemas), "conflict")).message).toContain("tickets/.schema/ticket.json");
    expect(schemas.snapshot()).toEqual(files);
  });

  it("a former key beside its current one is removed with a warning (E94)", async () => {
    const world = await World.create();
    world.editSchema("ticket", (s) => (s.properties.fix_versions.formerly = ["releases"]));
    world.seed({ "T-1": { static: { fix_versions: '["1.3"]' } } });
    world.push("formerly");
    await branches(world, {
      develop: async () => void (await (await at(world, "09:00")).note("T-1", "x")),
      feature: () => world.replace("tickets/T-1/ticket.md", 'fix_versions: ["1.3"]', 'fix_versions: ["1.3"]\nreleases: ["1.2"]'),
    });
    merge(world);
    const run = async () => {
      const { warnings, conflicts } = await resolve(world);
      expect(conflicts).toEqual([]);
      expect(warnings).toEqual([expect.objectContaining({ code: "former-key-unset", key: "T-1", field: "releases", value: ["1.2"] })]);
      expect([world.front("T-1").fix_versions, world.front("T-1").releases]).toEqual([["1.3"], undefined]);
      expect(world.events("T-1").at(-1)).toMatchObject({ op: "edit", fields: ["releases"] });
      untouched(world, "T-1", 1);
    };
    await run();
    await run();
    await valid(world);
  });
});
