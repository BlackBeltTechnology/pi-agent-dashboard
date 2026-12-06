/**
 * GET /api/sessions/:sessionId/entry/:entryId is owner-gated like its sibling
 * `/api/session-change` (change: add-designed-subagent-cards, design D9;
 * spec: custom-entry-rendering "The custom-entry payload route is owner-gated").
 *
 * Covers test-plan E31: a non-owner gets the sibling's 404 `session not found`
 * and no session file is read; the owner gets the payload; an unknown session
 * is 404.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { registerSessionRoutes } from "../routes/session-routes.js";
import * as reader from "../session/session-file-reader.js";

vi.mock("../session/session-file-reader.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../session/session-file-reader.js")>();
  return { ...actual, findSessionCustomEntry: vi.fn(actual.findSessionCustomEntry) };
});

const OWNER_A = { iss: "https://idp.example", sub: "anna" };
const OWNER_B = { iss: "https://idp.example", sub: "bob" };

describe("E31: custom-entry payload route owner gate", () => {
  let fastify: FastifyInstance;
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "custom-entry-owner-"));
    const sessionFile = join(tmpDir, "S.jsonl");
    writeFileSync(
      sessionFile,
      [
        { type: "session", id: "S", cwd: "/tmp" },
        { type: "custom", id: "e1", parentId: null, customType: "subagents:run", data: { result: "secret" } },
      ]
        .map((e) => `${JSON.stringify(e)}\n`)
        .join(""),
    );
    fastify = Fastify();
    // The principal is set by the identity pipeline in production; here a
    // header picks it so each request can act as A, B or nobody.
    fastify.addHook("onRequest", async (request) => {
      const who = request.headers["x-test-principal"];
      if (who === "A") (request as unknown as { principal: unknown }).principal = OWNER_A;
      if (who === "B") (request as unknown as { principal: unknown }).principal = OWNER_B;
    });
    registerSessionRoutes(fastify, {
      sessionManager: {
        listAll: () => [],
        get: (id: string) => (id === "S" ? { id, cwd: "/tmp", sessionFile, principalOwner: OWNER_A } : undefined),
      } as never,
      eventStore: createMemoryEventStore(() => false),
      networkGuard: async () => {},
      isResolverActive: () => true,
    });
    await fastify.ready();
    vi.mocked(reader.findSessionCustomEntry).mockClear();
  });

  afterEach(async () => {
    if (fastify) await fastify.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  const get = (url: string, who?: "A" | "B") =>
    fastify.inject({ method: "GET", url, headers: who ? { "x-test-principal": who } : {} });

  it("refuses a non-owner with 404 `session not found` and reads no file", async () => {
    const res = await get("/api/sessions/S/entry/e1", "B");
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.payload)).toEqual({ success: false, error: "session not found" });
    expect(res.payload).not.toContain("secret");
    expect(reader.findSessionCustomEntry).not.toHaveBeenCalled();
  });

  it("refuses a principal-less request while enforcement is on", async () => {
    const res = await get("/api/sessions/S/entry/e1");
    expect(res.statusCode).toBe(404);
    expect(reader.findSessionCustomEntry).not.toHaveBeenCalled();
  });

  it("serves the owner", async () => {
    const res = await get("/api/sessions/S/entry/e1", "A");
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data.customType).toBe("subagents:run");
    expect(body.data.payload).toEqual({ result: "secret" });
  });

  it("an unknown session is 404", async () => {
    const res = await get("/api/sessions/ghost/entry/e1", "A");
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.payload).error).toBe("session not found");
  });
});
