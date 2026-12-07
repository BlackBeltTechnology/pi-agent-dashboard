// Per-session worker release (change: context-manager-kernel, task 8.0c, test-plan #X8): an in-process
// child's `session_shutdown` calls `release(<its owner>)` and never `shutdown()`, so it cancels none of the
// parent's queued or in-flight queries; the same worker serves them. The real worker with a blocking seam.
// The kernel half: the parent's `context_search {scope:"docs"}` in flight and queued, beside an in-process child
// with the kernel and kb-extension (the real kernel from packages/context-manager, over the fake-pi runner).
// Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts, query-worker-tools.test.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createQueryWorkerHost, type QueryWorkerHost, queryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { kernelExtension } from "../../../context-manager/src/__tests__/helpers/chassis-fixtures.js";
import { createFakePi } from "../../../context-manager/src/__tests__/helpers/fake-pi.js";
import { kbFake } from "../../../context-manager/src/__tests__/helpers/kb-rig.js";
import kbExtension from "../extension.js";
import { CANCELLED_LINE, closeKbForCwd, createReindexState, reindexNow } from "../reindex.js";

const spy = vi.hoisted(() => ({ workers: [] as Array<{ exited: boolean }> }));
vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class Worker extends actual.Worker {
    constructor(...args: ConstructorParameters<typeof actual.Worker>) {
      super(...args);
      const rec = Object.assign(this, { exited: false });
      spy.workers.push(rec as never);
      this.on("exit", () => { rec.exited = true; });
    }
  }
  return { ...actual, Worker };
});

const BLOCKING = new URL("../../../kb/src/__tests__/helpers/blocking-query-worker.mjs", import.meta.url);
const REGISTRY = Symbol.for("pi-dashboard.context-manager.v1");
type Tool = { execute: (id: string, p: Record<string, unknown>, s: AbortSignal | undefined, u: undefined, ctx: { cwd: string; sessionManager?: object }) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }> };
type Handler = (event: unknown, ctx?: unknown) => Promise<unknown>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const body = (s: string) => `${s} — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.`;

function load(registerSlot?: (sm: object, slot: object) => void) {
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, Handler[]>();
  kbExtension({
    registerTool: (t: Tool & { name: string }) => tools.set(t.name, t),
    on: (ev: string, h: Handler) => handlers.set(ev, [...(handlers.get(ev) ?? []), h]),
  } as never);
  return { search: tools.get("kb_search")!, get: tools.get("kb_get")!, handlers, registerSlot };
}

let fixture: string;
let releaseFile: string;
const recorded = { release: [] as object[], shutdown: 0 };
let host: QueryWorkerHost;
beforeAll(async () => {
  fixture = mkdtempSync(join(tmpdir(), "kb-shutdown-release-"));
  mkdirSync(join(fixture, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(fixture, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  mkdirSync(join(fixture, "docs"), { recursive: true });
  for (let i = 0; i < 6; i++) writeFileSync(join(fixture, "docs", `guide-${i}.md`), `# Guide ${i}\n${body(`token rotation guide ${i} explains the refresh flow`)}\n`);
  const state = createReindexState();
  await reindexNow(state, fixture);
  closeKbForCwd(state, fixture);
  releaseFile = join(fixture, "release");
});
afterAll(() => rmSync(fixture, { recursive: true, force: true }));
afterEach(async () => {
  writeFileSync(releaseFile, "");
  host?.shutdown();
  setQueryWorkerHost(null);
  delete (globalThis as Record<symbol, unknown>)[REGISTRY];
  for (let i = 0; i < 100 && spy.workers.some((w) => !w.exited); i++) await sleep(50);
  spy.workers.length = 0;
  rmSync(releaseFile, { force: true });
  recorded.release.length = 0;
  recorded.shutdown = 0;
});

describe("X8: a child's shutdown does not cancel the parent's queries", () => {
  it("the child's session_shutdown releases only its owner; the parent's in-flight and queued kb_search return hits from the same worker", async () => {
    const real = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, workerData: { block: { op: "search", releaseFile, first: 1 } } });
    host = real;
    // a recording wrapper: `release`/`shutdown` are observed, then delegated to the real host
    setQueryWorkerHost({ ...real, release: (o) => (recorded.release.push(o), real.release(o)), shutdown: () => (recorded.shutdown++, real.shutdown()) });

    const parentSm = {};
    const childSm = {};
    const slots = new WeakMap<object, { providers?: Record<string, Record<string, (...a: any[]) => Promise<any>>> }>([[parentSm, {}], [childSm, {}]]);
    (globalThis as Record<symbol, unknown>)[REGISTRY] = { slots };
    const parent = load();
    const child = load();
    for (const h of child.handlers.get("session_start") ?? []) await h({}, { sessionManager: childSm, cwd: fixture });

    const ctx = { cwd: fixture, sessionManager: parentSm };
    const p1 = parent.search.execute("i", { query: "token rotation" }, undefined, undefined, ctx); // in flight, blocked in the worker
    await sleep(300);
    const childCall = slots.get(childSm)!.providers!["kb-extension"].docsSearch({ query: "token rotation" }, { cwd: fixture }); // queued, owner = child
    const p2 = parent.search.execute("i", { query: "token guide" }, undefined, undefined, ctx); // queued
    await sleep(100);
    expect(spy.workers).toHaveLength(1);

    for (const h of child.handlers.get("session_shutdown") ?? []) await h({}, { sessionManager: childSm, cwd: fixture });
    expect(recorded.release).toEqual([childSm]);
    expect(recorded.shutdown).toBe(0);
    expect(await childCall).toMatchObject({ outcome: "cancelled" }); // its own queued request is gone

    writeFileSync(releaseFile, ""); // unblock the worker
    const [r1, r2] = await Promise.all([p1, p2]);
    for (const r of [r1, r2]) {
      expect(r.content[0].text).not.toBe(CANCELLED_LINE);
      expect(r.details.hits).toBeGreaterThan(0);
    }
    expect(spy.workers).toHaveLength(1); // the same worker instance served both
    expect(spy.workers[0].exited).toBe(false);
    expect(queryWorkerHost()).toBeDefined();
  }, 30_000);

  it("the child's own direct kb_search and kb_get (queued, owner = its session) are cancelled by its shutdown; the parent's direct calls keep their worker", async () => {
    const real = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, workerData: { block: { op: "search", releaseFile, first: 1 } } });
    host = real;
    setQueryWorkerHost({ ...real, release: (o) => (recorded.release.push(o), real.release(o)), shutdown: () => (recorded.shutdown++, real.shutdown()) });
    const parentSm = {};
    const childSm = {};
    const parent = load();
    const child = load();
    const pctx = { cwd: fixture, sessionManager: parentSm };
    const cctx = { cwd: fixture, sessionManager: childSm };

    const p1 = parent.search.execute("i", { query: "token rotation" }, undefined, undefined, pctx); // in flight, blocked in the worker
    await sleep(300);
    const cSearch = child.search.execute("i", { query: "token rotation" }, undefined, undefined, cctx); // queued, owner = child session
    const cGet = child.get.execute("i", { path: "guide-0.md" }, undefined, undefined, cctx); // queued, owner = child session
    const p2 = parent.search.execute("i", { query: "token guide" }, undefined, undefined, pctx); // queued
    await sleep(100);

    for (const h of child.handlers.get("session_shutdown") ?? []) await h({}, cctx);
    expect(recorded.release).toEqual([childSm]);
    for (const r of await Promise.all([cSearch, cGet])) expect(r.content[0].text).toBe(CANCELLED_LINE);

    writeFileSync(releaseFile, ""); // unblock the worker
    for (const r of await Promise.all([p1, p2])) {
      expect(r.content[0].text).not.toBe(CANCELLED_LINE);
      expect(r.details.hits).toBeGreaterThan(0);
    }
    expect(spy.workers).toHaveLength(1);
  }, 30_000);

  it("a session_shutdown with no session identity keeps the process-wide shutdown (bare embedders)", async () => {
    const real = createQueryWorkerHost({ useWorker: true });
    host = real;
    setQueryWorkerHost({ ...real, release: (o) => (recorded.release.push(o), real.release(o)), shutdown: () => (recorded.shutdown++, real.shutdown()) });
    const t = load();
    for (const h of t.handlers.get("session_shutdown") ?? []) await h({});
    expect(recorded.release).toHaveLength(0);
    expect(recorded.shutdown).toBe(1);
  });

  // Kernel half of #X8: the parent's `context_search {scope:"docs"}` in flight and queued beside an in-process child.
  it("a parent's context_search {scope:'docs'} in flight and queued survives the child's session_shutdown: the same worker serves both", async () => {
    const saved = process.env.PI_CONTEXT_MANAGER;
    process.env.PI_CONTEXT_MANAGER = "1";
    const loadDir = mkdtempSync(join(tmpdir(), "kb-shutdown-release-load-"));
    try {
      const real = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true, workerData: { block: { op: "search", releaseFile, first: 1 } } });
      host = real;
      setQueryWorkerHost({ ...real, release: (o) => (recorded.release.push(o), real.release(o)), shutdown: () => (recorded.shutdown++, real.shutdown()) });
      const parent = createFakePi({ cwd: fixture, extensions: [kernelExtension(loadDir), kbFake()] });
      const child = createFakePi({ cwd: fixture, extensions: [kernelExtension(loadDir), kbFake()] });
      await parent.start();
      await child.start();
      const childSm = child.ctx.sessionManager;
      expect(childSm).not.toBe(parent.ctx.sessionManager);
      type Result = { content: { text: string }[]; details: { hits: number; outcomes: Record<string, string> } };
      const ask = (fake: typeof parent, query: string) => fake.callTool("context_search", { query, scope: "docs" }) as Promise<Result>;

      const p1 = ask(parent, "token rotation"); // in flight, blocked in the worker
      await sleep(300);
      const childCall = ask(child, "token rotation"); // queued, owner = child
      const p2 = ask(parent, "token guide"); // queued
      await sleep(100);
      expect(spy.workers).toHaveLength(1);

      await child.emit("session_shutdown");
      expect(recorded.release).toEqual([childSm]);
      expect(recorded.shutdown).toBe(0);
      const cancelled = await childCall; // its own queued request is gone
      expect(cancelled.content[0].text).toBe(CANCELLED_LINE);
      expect(cancelled.details.outcomes).toEqual({ docs: "cancelled" });

      writeFileSync(releaseFile, ""); // unblock the worker
      const [r1, r2] = await Promise.all([p1, p2]);
      for (const r of [r1, r2]) {
        expect(r.content[0].text).not.toBe(CANCELLED_LINE);
        expect(r.details.outcomes).toEqual({ docs: "ok" });
        expect(r.details.hits).toBeGreaterThan(0);
      }
      expect(spy.workers).toHaveLength(1); // the same worker instance served both
      expect(spy.workers[0].exited).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.PI_CONTEXT_MANAGER;
      else process.env.PI_CONTEXT_MANAGER = saved;
      rmSync(loadDir, { recursive: true, force: true });
    }
  }, 30_000);
});
