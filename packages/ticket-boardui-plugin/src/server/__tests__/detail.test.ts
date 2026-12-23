/** Details in their own worker, with the scripted ticket API (test-plan E21, E44, E45, F12, X1, X2, X5, X10). */

import { mkdirSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardResult, fakeApi, type Json, removeTempDirs, ticketFile, ticketFolder } from "../../__tests__/fixtures/tickets.js";
import { MAX_DETAIL_BYTES } from "../detail-runner.js";
import { startWorker, type WorkerLike } from "../worker-host.js";
import { boardServer, closeBoards, sleep, until } from "./harness.js";

const SMALL = { result: { title: "ok" } };

afterEach(async () => {
  vi.useRealTimers();
  await closeBoards();
  removeTempDirs();
});

function scripted(show: Json, more: Json = {}) {
  const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {} } });
  const api = fakeApi({ board: { result: boardResult() }, show, ...more });
  const server = boardServer({ known: [cwd], apiUrl: api.url });
  const ticket = (key: string) => server.get("ticket", { cwd, key });
  const shown = () => api.calls().filter((c) => c.op === "show").map((c) => c.key);
  return { cwd, api, server, ticket, shown };
}
/** Only the timers of the limits; workers and requests need the real event loop. */
const fakeLimits = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

describe("limits", () => {
  it("X1: a stuck call ends after 10 s, alone", async () => {
    const { cwd, server, ticket, shown } = scripted({ "T-1": { block: 60_000 }, "T-2": SMALL });
    await server.get("board", { cwd });
    fakeLimits();
    const stuck = ticket("T-1");
    await until(() => shown().includes("T-1"));
    await vi.advanceTimersByTimeAsync(5_000);
    const next = ticket("T-2");
    await sleep(50);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await stuck).toMatchObject({ status: 200, body: { card: { key: "T-1" }, detailError: "detail_timeout" } });
    expect(await next).toMatchObject({ status: 200, body: { card: { key: "T-2" }, show: { title: "ok" } } });
    expect(server.workers).toEqual({ index: 1, detail: 2 });
    expect((await server.get("board", { cwd })).body.cards).toHaveLength(2);
    expect(server.logs.filter((l) => l.startsWith("detail"))).toEqual([expect.stringMatching(/^detail timeout folder=.* key=T-1 ms=10000/), "detail worker restarted"]);
  });

  it("F12: one runs, sixteen wait, the next is busy", async () => {
    const { cwd, api, server, ticket, shown } = scripted({ "T-1": { untilAbort: true }, "*": SMALL });
    await server.get("board", { cwd });
    const signal = new AbortController();
    const first = server.details.detail(cwd, "T-1", signal.signal);
    await until(() => shown().length === 1);
    fakeLimits();
    const gone = new AbortController();
    const dropped = server.details.detail(cwd, "T-9", gone.signal);
    const late = Array.from({ length: 15 }, () => server.details.detail(cwd, "T-2", new AbortController().signal));
    expect(await ticket("T-2")).toMatchObject({ status: 503, body: { code: "busy" } });
    expect(server.logs.filter((l) => l.startsWith("detail busy"))).toEqual([`detail busy folder=${cwd} key=T-2: the queue is full`]);
    gone.abort();
    expect(await dropped).toEqual({ kind: "cancelled" });
    signal.abort();
    expect(await first).toEqual({ kind: "cancelled" });
    expect(api.calls().map((c) => c.op)).toContain("aborted");
    expect(new Set((await Promise.all(late)).map((o) => o.kind))).toEqual(new Set(["done"]));
    expect(shown()).not.toContain("T-9");
  });

  it("F12: a request that waited 10 s is busy", async () => {
    const { cwd, server, shown } = scripted({ "T-1": { untilAbort: true }, "T-2": SMALL });
    fakeLimits();
    const first = server.details.detail(cwd, "T-1", new AbortController().signal);
    await until(() => shown().length === 1);
    const second = server.details.detail(cwd, "T-1", new AbortController().signal);
    const third = server.details.detail(cwd, "T-2", new AbortController().signal);
    // The first reaches its limit, so the second starts and the third has waited long enough.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await first).toEqual({ kind: "error", error: "detail_timeout" });
    expect(await third).toEqual({ kind: "busy" });
    server.details.close();
    expect(await second).toEqual({ kind: "error", error: "detail_failed" });
  });

  it("a client that goes away cancels its running call", async () => {
    const { cwd, api, server, shown } = scripted({ "T-1": { untilAbort: true } });
    const url = await server.fastify.listen({ port: 0, host: "127.0.0.1" });
    const abort = new AbortController();
    const request = fetch(`${url}/api/plugins/ticket-boardui/ticket?key=T-1&cwd=${encodeURIComponent(cwd)}`, { signal: abort.signal }).catch(() => "gone");
    await until(() => shown().length === 1);
    abort.abort();
    expect(await request).toBe("gone");
    await until(() => api.calls().some((c) => c.op === "aborted"));
  });

  it("X2: a result of exactly the limit passes, one byte more does not", async () => {
    const partial = { show: { description: "short", relations: [], comments: [] }, partial: { comments: { shown: 0, total: 0 }, omitted: ["history"] } };
    const { ticket, api, server } = scripted({ "T-1": { bytes: MAX_DETAIL_BYTES }, "T-2": { bytes: MAX_DETAIL_BYTES + 1 } }, { preview: { "T-2": { result: partial } } });
    const whole = await ticket("T-1");
    expect(whole.body).not.toHaveProperty("detailError");
    expect(whole.size).toBeGreaterThan(MAX_DETAIL_BYTES);
    const cut = await ticket("T-2");
    expect(cut.body).toEqual({ card: expect.objectContaining({ key: "T-2" }), detailError: "detail_too_large", ...partial });
    expect(server.logs.some((l) => /^detail too large .* key=T-2 .* partial=true$/.test(l))).toBe(true);
    api.script({ board: { result: boardResult() }, show: { "T-2": { bytes: MAX_DETAIL_BYTES + 1 } }, preview: { "T-2": { ticketError: { code: "validation-failed" } } } });
    expect((await ticket("T-2")).body).toEqual({ card: expect.objectContaining({ key: "T-2" }), detailError: "detail_too_large" });
  });
});

describe("worker failures", () => {
  it("X10: an ended worker costs one request", async () => {
    const { cwd, server, ticket } = scripted({ "T-1": { exit: true }, "T-2": SMALL });
    const failed = (await ticket("T-1")).body;
    expect(failed).toMatchObject({ card: { key: "T-1" }, detailError: "detail_failed" });
    expect(failed).not.toHaveProperty("detailCode");
    expect((await ticket("T-2")).body.show).toEqual({ title: "ok" });
    expect(server.workers).toEqual({ index: 1, detail: 2 });
    expect((await server.get("board", { cwd })).status).toBe(200);
    expect(server.logs).toContain("detail worker ended: the worker exited with code 3");
  });

  it("X10: a module that cannot load fails calls and never loops", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {} } });
    let starts = 0;
    const startDetail = () => (starts++, startWorker("detail-worker.mjs", "file:///no/such/module.mjs"));
    const server = boardServer({ known: [cwd], startDetail });
    for (const key of ["T-1", "T-2"]) expect((await server.get("ticket", { cwd, key })).body).toMatchObject({ card: { key }, detailError: "detail_failed" });
    expect(starts).toBe(1);
  });

  it("X10: a worker that cannot start fails one request per attempt", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {} } });
    let starts = 0;
    const startDetail = (): WorkerLike => {
      starts++;
      throw new Error("no thread");
    };
    const server = boardServer({ known: [cwd], startDetail });
    for (let i = 1; i <= 2; i++) {
      expect((await server.get("ticket", { cwd, key: "T-1" })).body.detailError).toBe("detail_failed");
      expect(starts).toBe(i);
    }
  });

  it("X5: a crash during the first build is 503, the next request builds again", async () => {
    const { cwd, api, server } = scripted({});
    api.script({ board: { exit: true } });
    expect(await server.get("board", { cwd })).toMatchObject({ status: 503, body: { code: "index_unavailable" } });
    api.script({ board: { result: boardResult() } });
    expect((await server.get("board", { cwd })).body.cards).toHaveLength(2);
  });
});

describe("what the ticket API is asked", () => {
  it("E21: the folder as root, tree mode, no identity", async () => {
    const { cwd, api, server, ticket } = scripted({ "T-1": SMALL });
    await server.get("board", { cwd });
    await ticket("T-1");
    const opened = api.calls().filter((c) => c.op === "openTickets");
    expect(opened).toHaveLength(2);
    for (const call of opened) expect(call).toEqual({ op: "openTickets", options: { root: cwd, mode: "tree" }, more: 0 });
  });

  it("E58: cards come from it even without a folder on disk", async () => {
    const { cwd, api, server } = scripted({});
    api.script({ board: { result: boardResult([{ ...boardResult().tickets[0], key: "T-9" }]) } });
    expect((await server.get("board", { cwd })).body.cards.map((c: Json) => c.key)).toEqual(["T-9"]);
  });
});

describe("a too-large ticket, read by the real ticket API", () => {
  /** The real API with a limit every result exceeds. */
  async function partialOf(cwd: string) {
    const { DetailRunner } = await import("../detail-runner.js");
    const runner = new DetailRunner({ log: { info() {}, warn() {} }, maxBytes: 1 });
    const outcome = (await runner.detail(cwd, "T-1", new AbortController().signal)) as Json;
    runner.close();
    return outcome;
  }
  const comment = (i: number, body: string) => `### 2026-11-02 ${String(10 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")} · Levente Kiss · c-${i + 1}\n\n${body}\n`;
  const line = "a line of thirty-one characters";
  const text = (length: number) => `${`${line}\n`.repeat(Math.ceil(length / 32)).slice(0, length - 1)}\n`;

  it("E44, E45: is cut by the API and passed on", async () => {
    const long = Array.from({ length: 300 }, () => line).join("\n").slice(0, 9_000);
    const whole = Array.from({ length: 200 }, () => line).join("\n").slice(0, 3_999);
    const cwd = ticketFolder({
      tickets: {
        "T-1": {
          description: text(29_117),
          comments: Array.from({ length: 25 }, (_, i) => comment(i, i === 23 ? whole : i === 24 ? long : `n ${i}`)).join("\n"),
          events: [{ op: "create", status: "todo" }, { op: "link", rel: "blocks", key: "T-2" }, { op: "link", rel: "parent", key: "T-3" }],
        },
      },
    });
    const { error, show, partial } = await partialOf(cwd);
    expect(error).toBe("detail_too_large");
    expect(show.description.length).toBeLessThanOrEqual(16_000);
    expect(partial.description).toEqual({ shown: expect.any(Number), total: 29_116 });
    expect(show.relations).toHaveLength(2);
    expect(partial.comments).toEqual({ shown: 20, total: 25 });
    expect(show.comments).toHaveLength(20);
    expect(show.comments[18]).not.toHaveProperty("shortened");
    expect(show.comments[19]).toMatchObject({ shortened: true });
    expect(show.comments[19].body.length).toBeLessThanOrEqual(4_000);
    expect(partial.omitted).toEqual(["history", "changes", "prs", "commits", "attachments"]);
  });

  it("E45: a cut inside a code fence closes it", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": { description: `${text(15_000)}\n\`\`\`\n${text(5_000)}\`\`\`\n` } } });
    expect((await partialOf(cwd)).show.description.endsWith("```")).toBe(true);
  });

  it("no detail at all when its ticket.md cannot be read", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {} } });
    rmSync(ticketFile(cwd, "T-1"));
    mkdirSync(ticketFile(cwd, "T-1"));
    expect(await partialOf(cwd)).not.toHaveProperty("show");
  });
});
