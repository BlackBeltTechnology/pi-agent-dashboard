// Docs providers are worker-only (change: context-manager-kernel, task 6.6 + 8.0e, K4/K6.2): a disabled or
// unavailable worker gives `failed` with `kb: retrieval unavailable (query worker <reason>)` and never an
// in-process read; the neighbours provider posts the `fetch` op's `neighbors` variant while `kb_neighbors`
// keeps its in-process read; the tools keep their fallback. Exemplars: registry-providers.test.ts,
// query-worker-tools.test.ts.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createQueryWorkerHost, type QueryWorkerHost, queryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import kbExtension from "../extension.js";
import { closeKbForCwd, createReindexState, reindexNow } from "../reindex.js";

const REGISTRY = Symbol.for("pi-dashboard.context-manager.v1");
const FAKE = new URL("../../../kb/src/__tests__/helpers/fake-query-worker.mjs", import.meta.url);
type Providers = Record<string, (...args: any[]) => Promise<any>>;
type Tool = { execute: (id: string, params: Record<string, unknown>, signal: AbortSignal | undefined, onUpdate: undefined, ctx: { cwd: string }) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }> };
const body = (s: string) => `${s} — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.`;

let dir: string;
let providers: Providers;
let tools: Map<string, Tool>;
let host: QueryWorkerHost | undefined;
let prevEnv: string | undefined;
const sm = {};
const calls: { msg: Record<string, any>; opts: Record<string, any> }[] = [];

/** Install `h` as the process host behind a recording wrapper. */
const useHost = (h: QueryWorkerHost) => {
  host = h;
  setQueryWorkerHost({ ...h, run: (msg, opts) => (calls.push({ msg, opts: opts as Record<string, any> }), h.run(msg, opts)) });
};

beforeEach(async () => {
  prevEnv = process.env.KB_QUERY_WORKER;
  dir = mkdtempSync(join(tmpdir(), "kb-docs-provider-"));
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "docs", "auth.md"), `# Auth Guide\n${body("token rotation guide explains the refresh flow")}\nSee [details](details.md) for more.\n`);
  writeFileSync(join(dir, "docs", "details.md"), `# Details\n${body("principal resolution details for the interceptor")}\n`);
  const state = createReindexState();
  await reindexNow(state, dir);
  closeKbForCwd(state, dir);

  const slot: { providers?: Record<string, Providers> } = {};
  (globalThis as Record<symbol, unknown>)[REGISTRY] = { slots: new WeakMap([[sm, slot]]) };
  tools = new Map();
  const handlers = new Map<string, ((e: unknown, c: unknown) => unknown)[]>();
  kbExtension({
    registerTool: (t: Tool & { name: string }) => tools.set(t.name, t),
    on: (ev: string, h: (e: unknown, c: unknown) => unknown) => handlers.set(ev, [...(handlers.get(ev) ?? []), h]),
  } as never);
  for (const h of handlers.get("session_start") ?? []) await h({}, { sessionManager: sm, cwd: dir });
  providers = slot.providers?.["kb-extension"] as Providers;
  calls.length = 0;
});
afterEach(() => {
  host?.shutdown();
  host = undefined;
  setQueryWorkerHost(null);
  if (prevEnv === undefined) delete process.env.KB_QUERY_WORKER;
  else process.env.KB_QUERY_WORKER = prevEnv;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY];
  rmSync(dir, { recursive: true, force: true });
});
const tool = (name: string, params: Record<string, unknown>) => tools.get(name)!.execute("id", params, undefined, undefined, { cwd: dir });

describe("worker disabled (KB_QUERY_WORKER=0)", () => {
  const LINE = "kb: retrieval unavailable (query worker disabled)";
  it("search, get and neighbours providers are `failed` with the unavailable line; nothing is read in-process", async () => {
    process.env.KB_QUERY_WORKER = "0";
    useHost(queryWorkerHost());
    expect(await providers.docsSearch({ query: "token rotation" }, { cwd: dir })).toMatchObject({ outcome: "failed", hits: [], status: LINE });
    expect(await providers.docsGet({ path: "auth.md" }, { cwd: dir })).toMatchObject({ outcome: "failed", status: LINE });
    expect(await providers.docsNeighbors({ node: "auth.md" }, { cwd: dir })).toMatchObject({ outcome: "failed", nodes: [], status: LINE });
  });

  it("the tools keep their in-process fallback with the same host", async () => {
    process.env.KB_QUERY_WORKER = "0";
    useHost(queryWorkerHost());
    expect((await tool("kb_search", { query: "token rotation" })).details.hits).toBeGreaterThan(0);
    expect((await tool("kb_get", { path: "auth.md" })).details.found).toBe(true);
    expect((await tool("kb_neighbors", { node: "auth.md" })).content[0].text).not.toMatch(/^kb:/);
  });
});

describe("worker unavailable (load failure)", () => {
  it("the reason is named in the line", async () => {
    process.env.KB_QUERY_WORKER = "1";
    useHost(createQueryWorkerHost({ workerUrl: FAKE, useWorker: true, workerData: { loadFailed: "boom" } }));
    expect(await providers.docsSearch({ query: "token" }, { cwd: dir })).toMatchObject({ outcome: "failed", status: "kb: retrieval unavailable (query worker load-failed: boom)" });
    expect(await providers.docsNeighbors({ node: "auth.md" }, { cwd: dir })).toMatchObject({ outcome: "failed", status: "kb: retrieval unavailable (query worker load-failed: boom)" });
  });
});

describe("neighbours through the worker", () => {
  it("the provider posts the fetch op's `neighbors` variant on the docs db (worker-only, owner = the session); kb_neighbors posts nothing and returns the same nodes", async () => {
    process.env.KB_QUERY_WORKER = "1";
    useHost(createQueryWorkerHost({ useWorker: true }));
    const r = await providers.docsNeighbors({ node: "auth.md", depth: 1 }, { cwd: dir });
    expect(r.outcome).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(calls[0].msg).toMatchObject({ op: "fetch", neighbors: { node: "auth.md", depth: 1 } });
    expect(calls[0].msg.dbPath).toMatch(/index\.db$/);
    expect(calls[0].opts).toMatchObject({ workerOnly: true, owner: sm });
    const t = await tool("kb_neighbors", { node: "auth.md", depth: 1 });
    expect(calls).toHaveLength(1); // the tool's graph read stays in-process
    expect(JSON.stringify(r.nodes, null, 2)).toBe(t.content[0].text);
    expect(r.nodes.length).toBeGreaterThan(0);
  });
});

describe("no docs database (review finding B7)", () => {
  const LINE = "kb: retrieval unavailable (query worker disabled)";
  /** A cwd whose config names no readable source: no index is ever built, so `getKb` stays undefined. */
  const emptyCwd = () => {
    const d = mkdtempSync(join(tmpdir(), "kb-docs-noindex-"));
    mkdirSync(join(d, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(d, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "missing-docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
    return d;
  };

  it("the worker-only providers give the unavailable verdict instead of reading the empty store on the session thread", async () => {
    process.env.KB_QUERY_WORKER = "0";
    useHost(queryWorkerHost());
    const d = emptyCwd();
    try {
      expect(await providers.docsSearch({ query: "token" }, { cwd: d })).toMatchObject({ outcome: "failed", hits: [], status: LINE });
      expect(await providers.docsGet({ path: "auth.md" }, { cwd: d })).toMatchObject({ outcome: "failed", status: LINE });
      expect(await providers.docsNeighbors({ node: "auth.md" }, { cwd: d })).toMatchObject({ outcome: "failed", nodes: [], status: LINE });
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("with a worker, the providers post their request (worker-only, owner = the session) and the tools keep the in-process empty store", async () => {
    process.env.KB_QUERY_WORKER = "1";
    useHost(createQueryWorkerHost({ useWorker: true }));
    const d = emptyCwd();
    try {
      expect(await providers.docsSearch({ query: "token" }, { cwd: d })).toMatchObject({ outcome: "ok", hits: [] });
      expect(await providers.docsGet({ path: "auth.md" }, { cwd: d })).toMatchObject({ outcome: "ok" });
      expect(await providers.docsNeighbors({ node: "auth.md" }, { cwd: d })).toMatchObject({ outcome: "ok", nodes: [] });
      expect(calls.map((c) => c.msg.op)).toEqual(["search", "fetch", "fetch"]);
      for (const c of calls) expect(c.opts).toMatchObject({ workerOnly: true, owner: sm });
      calls.length = 0;
      await tools.get("kb_search")!.execute("id", { query: "token" }, undefined, undefined, { cwd: d });
      expect(calls).toHaveLength(0); // the standalone tool: in-process, no worker request
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

describe("status counts are read-only (review r5 B1; change: context-manager-kernel)", () => {
  type Snap = { chunksSql: string; files: number; nodes: number; edges: number; chunks: number };
  const snapshot = (db: string): Snap => {
    const d = new DatabaseSync(db);
    try {
      const n = (q: string) => (d.prepare(q).get() as { n: number }).n;
      return {
        chunksSql: (d.prepare("SELECT sql FROM sqlite_master WHERE name = 'chunks'").get() as { sql: string }).sql,
        files: n("SELECT COUNT(*) n FROM files"),
        nodes: n("SELECT COUNT(*) n FROM nodes"),
        edges: n("SELECT COUNT(*) n FROM edges"),
        chunks: n("SELECT COUNT(*) n FROM chunks"),
      };
    } finally {
      d.close();
    }
  };

  it("`docsCounts` as the first operation on a legacy-schema index reports its rows and leaves schema + rows untouched (no init / migrate)", async () => {
    process.env.KB_QUERY_WORKER = "1";
    useHost(createQueryWorkerHost({ useWorker: true }));
    const db = join(dir, ".pi", "dashboard", "kb", "index.db");
    const d = new DatabaseSync(db);
    d.exec("DROP TABLE chunks");
    d.exec("CREATE VIRTUAL TABLE chunks USING fts5(root UNINDEXED, path UNINDEXED, chunk_id UNINDEXED, doc_type UNINDEXED, parent_chunk_id UNINDEXED, level UNINDEXED, body_hash UNINDEXED, heading_path, heading, body, tokenize='porter unicode61')");
    d.exec("INSERT INTO chunks(root, path, chunk_id, doc_type, parent_chunk_id, level, body_hash, heading_path, heading, body) VALUES ('docs','auth.md','a','doc','',1,'h1','Auth','Auth','one'), ('docs','details.md','b','doc','',1,'h2','Details','Details','two')");
    d.close();
    const before = snapshot(db);
    expect(before.chunks).toBe(2);
    expect(before.files).toBeGreaterThan(0);

    const r = await providers.docsCounts({ cwd: dir });

    expect(r).toEqual({ outcome: "ok", chunks: 2 });
    expect(snapshot(db)).toEqual(before); // schema (no `start_line` rebuild) and every row survive
    expect(calls).toHaveLength(1);
    expect(calls[0].msg).toMatchObject({ op: "fetch", counts: true });
    expect(calls[0].opts).toMatchObject({ workerOnly: true, owner: sm });
  });

  it("no docs database → `empty`, nothing posted and no file created", async () => {
    process.env.KB_QUERY_WORKER = "1";
    useHost(createQueryWorkerHost({ useWorker: true }));
    const d = mkdtempSync(join(tmpdir(), "kb-docs-nocounts-"));
    mkdirSync(join(d, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(d, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
    try {
      expect(await providers.docsCounts({ cwd: d })).toEqual({ outcome: "empty", chunks: 0 });
      expect(calls).toHaveLength(0);
      expect(existsSync(join(d, ".pi", "dashboard", "kb"))).toBe(false);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
