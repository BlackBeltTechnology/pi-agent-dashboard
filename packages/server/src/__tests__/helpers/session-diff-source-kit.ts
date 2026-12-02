/**
 * Shared fixtures of `session-diff-source.test.ts` and its `session-diff-source.budget.test.ts` sibling:
 * transcript entry builders, a real temp git repo, the `/api/session-diff` Fastify harness and a pool stub that
 * projects for real.
 *
 * See change: migrate-budget-assertions (B-srv-129/130; design D3).
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { vi } from "vitest";
import type { EventStore } from "../../persistence/memory-event-store.js";
import { registerSessionRoutes } from "../../routes/session-routes.js";
import { projectDiffEvents } from "../../session/session-diff-source.js";
import { loadSessionEntries } from "../../session/session-file-reader.js";
import type { SessionLoadWorkerPool } from "../../session/session-load-worker-pool.js";

const PASSTHRU_GUARD = async () => {};

export function iso(ms: number): string { return new Date(ms).toISOString(); }

export function call(id: string, name: string, args: Record<string, unknown>): any {
  return { type: "toolCall", id, name, arguments: args };
}
export function assistant(ms: number, text: string, toolCalls: any[] = [], id?: string, parentId?: string | null): any {
  return {
    type: "message", ...(id ? { id } : {}), ...(parentId !== undefined ? { parentId } : {}),
    timestamp: iso(ms),
    message: { role: "assistant", content: [{ type: "text", text }, ...toolCalls] },
  };
}
export function writeCall(id: string, path: string, content = "x") { return call(id, "Write", { path, content }); }
export function editCall(id: string, path: string, edits: any[] = [{ oldText: "a", newText: "b" }]) { return call(id, "Edit", { path, edits }); }
export function writeTranscript(path: string, entries: any[]): string {
  const header = { type: "session", id: `sess-${path.split("/").pop()}`, cwd: "/tmp" };
  writeFileSync(path, toJsonl([header, ...entries]));
  return path;
}

/** JSONL-encode entries with a trailing newline. */
export function toJsonl(entries: unknown[]): string {
  return `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`;
}

export function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

export function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "sds-repo-"));
  git(dir, "init", "-q");
  git(dir, "config", "user.email", "t@t");
  git(dir, "config", "user.name", "t");
  writeFileSync(join(dir, "README.md"), "init\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "init");
  return dir;
}
export async function buildHarness(opts: {
  session: any;
  store: EventStore;
  pool?: () => SessionLoadWorkerPool | null;
  maxStringSize?: number;
}): Promise<FastifyInstance> {
  const f = Fastify();
  f.get("/api/health", async () => ({ ok: true }));
  registerSessionRoutes(f, {
    sessionManager: {
      listAll: () => [],
      get: (id: string) => (id === opts.session.id ? opts.session : undefined),
    } as any,
    eventStore: opts.store,
    networkGuard: PASSTHRU_GUARD,
    loadWorkerPool: opts.pool ?? (() => null),
    ...(opts.maxStringSize !== undefined ? { maxStringSize: opts.maxStringSize } : {}),
  });
  await f.ready();
  return f;
}

export async function getDiff(f: FastifyInstance, sessionId = "s1") {
  const res = await f.inject({ method: "GET", url: `/api/session-diff?sessionId=${sessionId}` });
  return { status: res.statusCode, body: JSON.parse(res.payload) };
}

/** A pool stub that projects for real, synchronously (records call count). */
export function realishFakePool(delayMs = 0) {
  const load = vi.fn((req: any) => {
    const entries = loadSessionEntries(req.sessionFile);
    const proj = projectDiffEvents(req.sessionId, entries, { maxStringSize: req.maxStringSize });
    const result = delayMs > 0
      ? new Promise((res) => setTimeout(() => res({ jobId: 1, success: true, events: proj.events, entryCount: entries.length, lastEntryTs: proj.lastEntryTs }), delayMs))
      : Promise.resolve({ jobId: 1, success: true, events: proj.events, entryCount: entries.length, lastEntryTs: proj.lastEntryTs });
    return { jobId: 1, result };
  });
  const pool = { load, cancel: vi.fn(), dispose: vi.fn(async () => {}), inFlight: () => 0 } as unknown as SessionLoadWorkerPool;
  return { pool, load };
}
