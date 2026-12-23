import { describe, expect, expectTypeOf, it } from "vitest";
import { World } from "../../../test-support/world.js";
import { TicketError } from "../errors.js";
import { initTickets, openTickets } from "../index.js";
import { nodeFs } from "../seams.js";
import type * as api from "../types.js";
import type { TicketErrorCode, Tickets } from "../types.js";

const failed = (n: number, missing = false) => Promise.resolve({ code: n, stdout: Buffer.alloc(0), stderr: "", timedOut: false, aborted: false, missing });

describe("typed errors (A9)", () => {
  it("one failing call per code", async () => {
    const world = await World.create({ "T-1": { assignee: "Anna Szabó" }, "T-2": { status: "in-review" }, "T-3": {} });
    const tickets = await world.open();
    const { revision } = await tickets.show("T-3");
    await tickets.move("T-3", "done");
    const cases: Record<Exclude<TicketErrorCode, "exists">, () => Promise<unknown>> = {
      "not-a-ticket-repo": () => openTickets({ root: world.base }),
      usage: () => tickets.edit("T-1", { status: "x" } as object),
      "unknown-key": () => tickets.show("T-99"),
      "unknown-value": () => tickets.move("T-1", "nope"),
      "move-backward": () => tickets.claim("T-2"),
      "create-done": () => tickets.new("Task", "x", { status: "done" }),
      "assigned-to-other": () => tickets.claim("T-1"),
      "no-identity": async () => (await world.open({ identity: undefined })).note("T-1", "x"),
      "lock-busy": async () => {
        world.write("tickets/.lock", "");
        try {
          await (await world.open({ lockTimeoutMs: 0 })).note("T-1", "x");
        } finally {
          nodeFs.unlink(world.path("tickets/.lock"));
        }
      },
      stale: () => tickets.edit("T-3", { rank: 1 }, { expect: revision }),
      conflict: () => tickets.resolve(),
      "validation-failed": () => {
        world.write("tickets/T-9/ticket.md", "x");
        return tickets.validate();
      },
      "external-tool": async () => (await world.open({}, world.seams({ exec: (args) => (args[0] === "ls-files" ? failed(-1, true) : undefined) }))).validate(),
      io: async () => (await world.open({}, world.seams({ fs: { append: () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); } } }))).note("T-1", "x").then(async () => (await world.open({}, world.seams({ fs: { append: () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); } } }))).move("T-2", "done")),
      "not-found": () => tickets.link("T-1", { change: "nope" }),
      cancelled: () => tickets.list({}, { signal: AbortSignal.abort() }),
    };
    for (const [code, run] of Object.entries(cases)) {
      const error = await run().then(() => undefined, (e: unknown) => e);
      expect(error, code).toBeInstanceOf(TicketError);
      const { code: actual, message, details, name } = error as TicketError;
      expect([code, actual, name]).toEqual([code, code, "TicketError"]);
      expect(message).not.toBe("");
      expect(details).toEqual(expect.any(Object));
    }
  });

  it("a policy warning is part of the result", async () => {
    const world = await World.create({ "T-1": { status: "done" } });
    expect((await (await world.open()).move("T-1", "todo")).warnings).toEqual([{ code: "move-backward", key: "T-1", from: "done", to: "todo" }]);
  });
});

describe("the public types", () => {
  it("accept one call of every operation", () => {
    // Checked by the compiler, never run.
    const calls = async (tickets: Tickets, signal: AbortSignal) => {
      const call = { signal };
      expectTypeOf(await tickets.list({ status: "todo", filters: [{ field: "rank", op: "gte", value: 1 }] }, call)).toEqualTypeOf<api.ListResult>();
      expectTypeOf(await tickets.search("x", { limit: 3 }, call)).toEqualTypeOf<api.SearchResult>();
      expectTypeOf(await tickets.show("T-1", call)).toEqualTypeOf<api.ShowResult>();
      expectTypeOf(await tickets.board({ keys: ["T-1"] }, call)).toEqualTypeOf<api.BoardResult>();
      expectTypeOf(await tickets.preview("T-1", call)).toEqualTypeOf<api.PreviewResult>();
      expectTypeOf(await tickets.new("Task", "x", { parent: "T-1", confirmDone: true }, call)).toEqualTypeOf<api.NewResult>();
      expectTypeOf(await tickets.claim("T-1", { force: true }, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.next({ component: "x" }, call)).toEqualTypeOf<api.NextResult>();
      expectTypeOf(await tickets.release("T-1", {}, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.move("T-1", "done", { reason: "x" }, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.link("T-1", { rel: "blocks", key: "T-2" }, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.unlink("T-1", { pr: "x" }, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.note("T-1", "x", { themes: ["x"] }, call)).toEqualTypeOf<api.NoteResult>();
      expectTypeOf(await tickets.attach("T-1", "/x", { type: "a/b" }, call)).toEqualTypeOf<api.AttachResult>();
      expectTypeOf(await tickets.fetch("T-1", "a-AAAAAA", call)).toEqualTypeOf<api.FetchResult>();
      expectTypeOf(await tickets.edit("T-1", { rank: null, set: { team: "x" } }, { expect: "x" }, call)).toEqualTypeOf<api.TicketResult>();
      expectTypeOf(await tickets.validate({ base: "x", fix: true, renameKey: { priority: "x" } }, call)).toEqualTypeOf<api.ValidateResult>();
      expectTypeOf(await tickets.resolve({ reid: [{ key: "T-1", id: "x" }] }, call)).toEqualTypeOf<api.ResolveResult>();
      expectTypeOf(await initTickets({ root: "/x", prefix: "T" }, call)).toEqualTypeOf<api.InitResult>();
      // @ts-expect-error two kinds of target
      await tickets.link("T-1", { pr: "x", rel: "blocks", key: "T-2" });
    };
    expect(calls).toBeTypeOf("function");
  });
});
