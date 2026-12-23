import { describe, expect, it } from "vitest";
import { realClock } from "../../../test-support/fakes.js";
import { fails, World } from "../../../test-support/world.js";
import { TicketError } from "../errors.js";
import { nodeFs } from "../seams.js";

describe("several callers in one process (A3)", () => {
  it("one of two claims wins", async () => {
    const world = await World.create({ "T-1": {} });
    const callers = await Promise.all(["levente", "anna"].map((login) => world.open({ identity: { login } }, world.seams({ clock: realClock() }))));
    const outcomes = await Promise.all(callers.map((t) => t.claim("T-1").then((r) => r.ticket.assignee, (e: TicketError) => e.code)));
    expect(outcomes).toContain("assigned-to-other");
    const [winner] = outcomes.filter((o) => o !== "assigned-to-other");
    expect(world.front("T-1").assignee).toBe(winner);
    expect(world.events("T-1").filter((e) => e.op === "assign")).toHaveLength(1);
  });

  it("two repositories do not wait for each other and keep their callers apart", async () => {
    const [a, b] = [await World.create({ "T-1": {} }), await World.create({ "T-1": {} })];
    // The first repository is locked for good.
    a.write("tickets/.lock", JSON.stringify({ pid: process.pid, host: (await import("node:os")).hostname(), started: "x", token: "x" }));
    const [first, second] = [await a.open({ lockTimeoutMs: 300 }, a.seams({ clock: realClock() })), await b.open({ lockTimeoutMs: 0, identity: { login: "anna" } })];
    const blocked = fails(first.claim("T-1"), "lock-busy");
    expect((await second.claim("T-1")).ticket.assignee).toBe("Anna Szabó");
    await blocked;
    a.git("clean", "-fdxq", "tickets/.lock");
    expect((await (await a.open()).claim("T-1")).ticket.assignee).toBe("Levente Kiss");
  });
});

describe("cancelling (A4)", () => {
  const linked = async (abortWhen: (path: string, how: "read" | "append") => boolean) => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const controller = new AbortController();
    const seams = world.seams({
      fs: {
        read: (path) => {
          if (world.exists("tickets/.lock") && abortWhen(path, "read")) controller.abort();
          return nodeFs.read(path);
        },
        append: (path, data) => {
          nodeFs.append(path, data);
          if (abortWhen(path, "append")) controller.abort();
        },
      },
    });
    const tickets = await world.open({}, seams);
    return { world, before: world.snapshot(), run: () => tickets.link("T-1", { rel: "blocks", key: "T-2" }, { signal: controller.signal }) };
  };

  it("before the first write changes nothing", async () => {
    const { world, before, run } = await linked((path, how) => how === "read" && path.endsWith("T-2/events.jsonl"));
    await fails(run(), "cancelled");
    expect(world.snapshot({ locks: true })).toEqual(before);
  });

  it("after the first folder completes the operation", async () => {
    const { world, run } = await linked((path, how) => how === "append" && path.endsWith("T-1/events.jsonl"));
    await run();
    expect(world.front("T-1", "relations.md").blocks).toEqual(["T-2"]);
    expect(world.front("T-2", "relations.md").is_blocked_by).toEqual(["T-1"]);
  });

  it("while waiting for the lock ends at once", async () => {
    const world = await World.create({ "T-1": {} });
    world.write("tickets/.lock", "");
    const before = world.snapshot();
    const controller = new AbortController();
    const moving = (await world.open({ lockTimeoutMs: 60_000 }, world.seams({ clock: realClock() }))).move("T-1", "done", {}, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    const start = Date.now();
    await fails(moving, "cancelled");
    expect(Date.now() - start).toBeLessThan(5_000);
    expect(world.snapshot()).toEqual(before);
  });

  it("a signal that is aborted already stops every operation", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    const call = { signal: AbortSignal.abort() };
    for (const run of [() => tickets.list({}, call), () => tickets.show("T-1", call), () => tickets.validate({}, call), () => tickets.search("x", {}, call), () => tickets.note("T-1", "x", {}, call)]) await fails(run(), "cancelled");
  });
});
