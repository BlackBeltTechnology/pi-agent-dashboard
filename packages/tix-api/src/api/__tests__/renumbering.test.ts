import { describe, expect, it } from "vitest";
import { at, branches, merge } from "../../../test-support/merge.js";
import { event, fails, sha, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";

const show = (world: World, ref: string, path: string) => world.git("show", `${ref}:${path}`);
const lines = (text: string) => text.split("\n").filter(Boolean);
const valid = async (world: World) => expect((await (await world.open()).validate({ base: "origin/develop" })).diagnostics).toEqual([]);

/** The branch and develop each create the ticket after T-42. */
async function collision(extra: { feature?: (w: World) => unknown; develop?: (w: World) => unknown } = {}): Promise<World> {
  const world = await World.create({ "T-2": {}, "T-42": {} });
  await branches(world, {
    develop: async () => {
      await (await at(world, "09:00")).new("Task", "B");
      await extra.develop?.(world);
    },
    feature: async () => {
      // Another clone: it knows nothing of develop's reservation.
      world.writeRegistry("keys", []);
      const tickets = await at(world, "09:30");
      await tickets.new("Task", "A", { base: "HEAD", description: "Ours." });
      await tickets.link("T-2", { rel: "blocks", key: "T-43" });
      await extra.feature?.(world);
      world.writeRegistry("keys", []);
    },
  });
  return world;
}

describe("a key both sides gave away (E45)", () => {
  it("(a) goes to develop's ticket; the branch's gets the next one", async () => {
    const world = await collision();
    merge(world);
    const { renumbered, conflicts, warnings } = await (await world.open()).resolve();
    expect({ renumbered, conflicts, warnings }).toEqual({ renumbered: [{ from: "T-43", to: "T-44" }], conflicts: [], warnings: [] });
    for (const name of ["ticket.md", "events.jsonl"]) expect(world.read(`tickets/T-43/${name}`).trimEnd()).toBe(show(world, "MERGE_HEAD", `tickets/T-43/${name}`));
    const moved = await (await world.open()).show("T-44");
    expect(moved).toMatchObject({ title: "A", description: "Ours.", relations: [{ rel: "is_blocked_by", key: "T-2" }] });
    expect(lines(world.read("tickets/T-44/events.jsonl"))).toEqual(lines(show(world, "HEAD", "tickets/T-43/events.jsonl")));
    const before = lines(show(world, "HEAD", "tickets/T-2/events.jsonl"));
    expect(world.lines("T-2").slice(0, before.length)).toEqual(before);
    expect(world.events("T-2").slice(before.length)).toMatchObject([{ op: "unlink", rel: "blocks", key: "T-43" }, { op: "link", rel: "blocks", key: "T-44" }]);
    expect(world.front("T-2", "relations.md").blocks).toEqual(["T-44"]);
    const create = JSON.parse(lines(show(world, "HEAD", "tickets/T-43/events.jsonl"))[0]);
    expect(world.registry("keys")).toEqual([{ key: "T-44", mergeHead: world.git("rev-parse", "MERGE_HEAD"), createId: create.id }]);
    await valid(world);
  });

  it("(b) two of them, linked to each other, move in key order", async () => {
    const second = async (w: World) => void (await (await at(w, "09:40")).new("Task", "Second", { base: "HEAD", parent: "T-43" }));
    const world = await collision({ feature: second, develop: second });
    merge(world);
    const { renumbered } = await (await world.open()).resolve();
    expect(renumbered).toEqual([{ from: "T-43", to: "T-45" }, { from: "T-44", to: "T-46" }]);
    const tickets = await world.open();
    expect(await tickets.show("T-46")).toMatchObject({ title: "Second", parent: "T-45" });
    expect((await tickets.show("T-45")).relations).toEqual([{ rel: "child", key: "T-46" }, { rel: "is_blocked_by", key: "T-2" }]);
    expect((await tickets.show("T-44")).parent).toBe("T-43");
    await valid(world);
  });

  it("(c) cannot be settled in a rebase", async () => {
    const world = await World.create({ "T-2": {}, "T-42": {} });
    await branches(world, { develop: async () => void (await (await at(world, "09:00")).new("Task", "B")), feature: async () => void (await (await at(world, "09:10")).move("T-2", "done")) });
    world.writeRegistry("keys", []);
    await (await at(world, "09:30")).new("Task", "A", { base: "HEAD" });
    world.commit("two");
    await (await at(world, "09:40")).note("T-2", "x");
    world.commit("three");
    expect(world.tryGit("rebase", "-q", "origin/develop").status).not.toBe(0);
    const before = world.snapshot();
    const error = await fails((await world.open()).resolve(), "conflict");
    expect(error.message).toContain("git rebase --abort");
    expect(error.details).toMatchObject({ cause: "merge", paths: [], warnings: [], followUps: [], conflicts: [{ key: "T-43" }] });
    expect(world.snapshot()).toEqual(before);
  });

  it("(d) gives the same key when an interrupted run is repeated", async () => {
    const [world, reference] = [await collision(), await collision()];
    for (const w of [world, reference]) merge(w);
    let failed = false;
    const seams = world.seams({
      fs: {
        rename: (from, to) => {
          if (from.endsWith("T-44/.ticket.md.tix-tmp")) {
            failed = true;
            throw Object.assign(new Error("EIO"), { code: "EIO" });
          }
          nodeFs.rename(from, to);
        },
      },
    });
    await fails((await world.open({}, seams)).resolve(), "io");
    expect(failed).toBe(true);
    // As a killed run would leave it.
    world.write("tickets/T-44/events.jsonl", "half");
    world.write("tickets/T-44/comments.md", "stray");
    expect((await (await world.open()).resolve()).renumbered).toEqual([{ from: "T-43", to: "T-44" }]);
    await (await reference.open()).resolve();
    expect(world.exists("tickets/T-45")).toBe(false);
    expect(world.registry("keys")).toHaveLength(1);
    const fresh = (w: World) => {
      const own = lines(show(w, "HEAD", "tickets/T-2/events.jsonl")).length;
      expect(w.lines("T-2")).toHaveLength(own + 2);
      return ["T-44/ticket.md", "T-44/relations.md", "T-2/relations.md"].map((p) => w.read(`tickets/${p}`).replace(/\d{2}:\d{2}:\d{2}Z/g, "").replace(/[0-9A-Z]{6}/g, ""));
    };
    expect(fresh(world)).toEqual(fresh(reference));
    expect(world.exists("tickets/T-44/comments.md")).toBe(false);
    await valid(world);
  });

  it("(e) leaves other new tickets of develop alone, and its links to its own ticket", async () => {
    const world = await collision({
      develop: async (w) => {
        const tickets = await at(w, "09:05");
        w.seed({ "T-50": {} });
        await tickets.link("T-2", { rel: "blocks", key: "T-43" });
      },
    });
    merge(world);
    const { paths } = await (await world.open()).resolve();
    expect(paths.filter((p) => p.includes("T-50"))).toEqual([]);
    expect(world.read("tickets/T-50/ticket.md").trimEnd()).toBe(show(world, "MERGE_HEAD", "tickets/T-50/ticket.md"));
    expect(world.front("T-2", "relations.md").blocks).toEqual(["T-43", "T-51"]);
    await valid(world);
  });

  it("(E81 h) an event is dropped under the old and the new key", async () => {
    for (const key of ["T-43", "T-44"]) {
      const world = await collision({ feature: async (w) => void (await (await at(w, "09:40")).move("T-43", "in-progress")) });
      merge(world);
      const id = JSON.parse(lines(show(world, "HEAD", "tickets/T-43/events.jsonl")).at(-1) as string).id;
      const { dropped } = await (await world.open()).resolve({ dropEvents: [{ key, id }] });
      expect(dropped).toEqual([{ key: "T-44", id }]);
      expect(world.front("T-44").status).toBe("backlog");
      // A line the run itself appends has a new id every time, so it cannot be named.
      const own = world.events("T-2").at(-2).id;
      await fails((await world.open()).resolve({ dropEvents: [{ key: "T-2", id: own }] }), "usage");
    }
  });
});

it("a link to the renumbered ticket can be dropped from both sides", async () => {
  const world = await collision();
  merge(world);
  const idOf = (key: string) => JSON.parse(lines(show(world, "HEAD", `tickets/${key}/events.jsonl`)).findLast((l) => l.includes('"link"')) as string).id;
  const dropEvents = [
    { key: "T-2", id: idOf("T-2") },
    { key: "T-43", id: idOf("T-43") },
  ];
  expect((await (await world.open()).resolve({ dropEvents })).conflicts).toEqual([]);
  expect((await (await world.open()).show("T-44")).relations).toEqual([]);
  expect(world.exists("tickets/T-2/relations.md")).toBe(false);
  await valid(world);
});

it("a link that gets a new id still moves to the new key", async () => {
  const world = await collision({
    develop: async (w) => w.write("tickets/T-2/events.jsonl", w.read("tickets/T-2/events.jsonl") + event({ id: "A1B2C3", op: "edit", fields: ["rank"] })),
    feature: async (w) => {
      const own = w.events("T-2").at(-1).id;
      w.replace("tickets/T-2/events.jsonl", own, "A1B2C3");
      await (await w.open()).validate({ fixDerived: true });
    },
  });
  merge(world);
  const { reIded, conflicts } = await (await world.open()).resolve({ reid: [{ key: "T-2", id: "A1B2C3" }] });
  expect([reIded.length, conflicts]).toEqual([1, []]);
  expect(world.front("T-2", "relations.md").blocks).toEqual(["T-44"]);
  await valid(world);
});

describe("what still names the old key (E46)", () => {
  it("files move along, everything outside tickets/ is reported", async () => {
    const file = "a-7HM2QX-shot.png";
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${sha("x")}\nsize 1\n`;
    const world = await collision({
      feature: async (w) => {
        const HEAD = "| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n";
        w.write("tickets/T-43/attachments.md", `${HEAD}| a-7HM2QX | shot.png | attachments/${file} | 1 | image/png | ${sha("x")} | Levente Kiss | 2026-12-03T09:00:00Z |\n`);
        w.write(`tickets/T-43/attachments/${file}`, pointer);
        w.write("openspec/changes/x/proposal.md", "---\nticket: T-43\n---\n# X\n");
        await (await w.open()).validate({ fixDerived: true });
        w.commit("T-43: attach");
      },
    });
    world.git("branch", "-m", "feature/T-43-login");
    merge(world);
    const { paths, followUps } = await (await world.open()).resolve();
    expect(world.read(`tickets/T-44/attachments/${file}`)).toBe(pointer);
    expect(world.exists("tickets/T-43/attachments")).toBe(false);
    expect((await (await world.open()).show("T-44")).attachments[0].location).toBe(`attachments/${file}`);
    expect(paths).toEqual(expect.arrayContaining([`tickets/T-43/attachments/${file}`, `tickets/T-44/attachments/${file}`]));
    expect(followUps.map(({ kind, value }) => [kind, value])).toEqual([
      ["proposal", "openspec/changes/x/proposal.md"],
      ["branch", "feature/T-43-login"],
      ["commit", "T-43: attach"],
      ["pull-request", "T-43"],
    ]);
    expect(world.git("branch", "--show-current")).toBe("feature/T-43-login");
    expect(world.read("openspec/changes/x/proposal.md")).toContain("ticket: T-43");
    await valid(world);

    // A second run leaves a file alone that was downloaded meanwhile.
    world.write(`tickets/T-44/attachments/${file}`, "x");
    expect((await (await world.open()).resolve()).paths.filter((p) => p.includes("attachments/"))).toEqual([]);
    expect(world.read(`tickets/T-44/attachments/${file}`)).toBe("x");
  });
});
