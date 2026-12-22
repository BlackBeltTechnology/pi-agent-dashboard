/**
 * The two transcript lookup routes parse in the session-load worker, one at a
 * time. See change: reduce-server-main-thread-work.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { registerSessionRoutes } from "../routes/session-routes.js";
import { loadAndReplay, type SessionLoadRequest, type SessionLoadResult } from "../session/session-load-worker.js";
import type { SessionLoadWorkerPool } from "../session/session-load-worker-pool.js";

const OWNER = { iss: "https://idp.example", sub: "anna" };
const TOOL_URL = "/api/session-change/S/tc1";
const ENTRY_URL = "/api/sessions/S/entry/c1";

describe("lookup routes use the load worker", () => {
  let fastify: FastifyInstance;
  let tmpDir: string;
  let sessionFile: string;
  let requests: Array<Omit<SessionLoadRequest, "jobId">>;
  let pending: Array<(out?: SessionLoadResult) => void>;
  let manual: boolean;
  let pool: SessionLoadWorkerPool | null;

  beforeEach(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "lookup-worker-"));
    sessionFile = join(tmpDir, "S.jsonl");
    writeFileSync(
      sessionFile,
      [
        { type: "session", id: "S", cwd: "/tmp" },
        { type: "custom", id: "c1", parentId: null, customType: "x", data: { n: 1 } },
        {
          type: "message", id: "m1", parentId: "c1",
          message: { role: "assistant", content: [{ type: "toolCall", id: "tc1", name: "write", arguments: { content: "body" } }] },
        },
      ]
        .map((e) => `${JSON.stringify(e)}\n`)
        .join(""),
    );
    requests = [];
    pending = [];
    manual = false;
    pool = {
      load(req) {
        requests.push(req);
        const jobId = requests.length;
        const real = () => loadAndReplay({ ...req, jobId });
        const result = manual
          ? new Promise<SessionLoadResult>((resolve) => pending.push((out) => resolve(out ?? real())))
          : Promise.resolve(real());
        return { jobId, result };
      },
      cancel: () => {},
      dispose: async () => {},
      inFlight: () => pending.length,
    };
    fastify = Fastify();
    fastify.addHook("onRequest", async (request) => {
      if (request.headers["x-test-principal"] === "anna") {
        (request as unknown as { principal: unknown }).principal = OWNER;
      }
    });
    registerSessionRoutes(fastify, {
      sessionManager: {
        listAll: () => [],
        get: (id: string) => (id === "S" ? { id, cwd: "/tmp", sessionFile, principalOwner: OWNER } : undefined),
      } as never,
      eventStore: createMemoryEventStore(() => false),
      networkGuard: async () => {},
      isResolverActive: () => true,
      loadWorkerPool: () => pool,
    });
    await fastify.ready();
  });

  afterEach(async () => {
    await fastify.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  const get = (url: string, who = "anna") =>
    fastify.inject({ method: "GET", url, headers: { "x-test-principal": who } }).then((r) => r);
  const tick = () => new Promise((r) => setTimeout(r, 20));

  it("dispatches both routes to the pool with unchanged responses", async () => {
    const tool = await get(TOOL_URL);
    expect(tool.statusCode).toBe(200);
    expect(tool.json()).toEqual({ success: true, data: { content: "body" } });
    const entry = await get(ENTRY_URL);
    expect(entry.json()).toEqual({ success: true, data: { customType: "x", payload: { n: 1 } } });
    expect(requests.map((r) => r.lookup)).toEqual([
      { kind: "tool-call", id: "tc1" },
      { kind: "custom-entry", id: "c1" },
    ]);
    expect((await get("/api/session-change/S/nope")).statusCode).toBe(404);
    expect((await get("/api/sessions/S/entry/nope")).statusCode).toBe(404);
  });

  it("gates owner and traversal-shaped ids before dispatch", async () => {
    expect((await get(TOOL_URL, "bob")).statusCode).toBe(404);
    expect((await get(ENTRY_URL, "bob")).statusCode).toBe(404);
    expect((await get("/api/sessions/S/entry/..%2Fetc")).statusCode).toBe(404);
    expect(requests).toEqual([]);
  });

  it("runs in-process with a null pool", async () => {
    pool = null;
    expect((await get(TOOL_URL)).statusCode).toBe(200);
    expect((await get(ENTRY_URL)).statusCode).toBe(200);
  });

  it("answers 500 when the transcript cannot be read", async () => {
    rmSync(sessionFile);
    sessionFile = tmpDir;
    for (const url of [TOOL_URL, ENTRY_URL]) {
      const res = await get(url);
      expect(res.statusCode).toBe(500);
      expect(res.json()).toMatchObject({ code: "EISDIR" });
    }
  });

  it("holds the second lookup until the first settles, and survives a failure", async () => {
    manual = true;
    const first = get(TOOL_URL);
    await tick();
    const second = get(ENTRY_URL);
    await tick();
    expect(requests).toHaveLength(1);
    pending[0]!({ jobId: 1, success: false, events: [], error: "boom" });
    expect((await first).statusCode).toBe(500);
    await tick();
    expect(requests).toHaveLength(2);
    pending[1]!();
    expect((await second).statusCode).toBe(200);
  });
});
