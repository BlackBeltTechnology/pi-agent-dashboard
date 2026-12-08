// The providers kb-extension binds into the kernel's registry slot (K4): docs
// search / get / neighbours share their bodies with `kb_search` / `kb_get` /
// `kb_neighbors`, take `{cwd, signal, owner}`, return the outcome union with the
// tool's status line and never throw; the git search provider maps a prepare
// `unavailable` and a throw to `failed`. Calls run through the host with the
// session as `owner` and `workerOnly`; `excludeDirs` become kb `excludePaths`.
// See change: context-manager-kernel (task 6.6).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { queryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import kbExtension from "../extension.js";
import { closeKbForCwd, createReindexState, reindexNow } from "../reindex.js";

const REGISTRY = Symbol.for("pi-dashboard.context-manager.v1");
type Providers = Record<string, (...args: any[]) => Promise<any>>;
type Tool = { execute: (id: string, params: Record<string, unknown>, signal: AbortSignal | undefined, onUpdate: undefined, ctx: { cwd: string }) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }> };

const body = (s: string) => `${s} — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.`;
let dir: string;
let providers: Providers;
let tools: Map<string, Tool>;
const sm = {};
const calls: { msg: Record<string, any>; opts: Record<string, any> }[] = [];

// The kb-extension vitest project sets KB_QUERY_WORKER=0 globally. The docs providers run worker-only (task 8.0e:
// a disabled worker is `failed`), so these tests turn the worker on for their own host.
let prevWorkerEnv: string | undefined;
let realHost: ReturnType<typeof queryWorkerHost>;
beforeEach(async () => {
  prevWorkerEnv = process.env.KB_QUERY_WORKER;
  process.env.KB_QUERY_WORKER = "1";
  dir = mkdtempSync(join(tmpdir(), "kb-providers-"));
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  mkdirSync(join(dir, "docs", "lessons"), { recursive: true });
  writeFileSync(join(dir, "docs", "auth.md"), `# Auth Guide\n${body("token rotation guide explains the refresh flow")}\n## Details\n${body("principal resolution details for the interceptor")}\n`);
  writeFileSync(join(dir, "docs", "lessons", "l.md"), `# Lesson\n${body("token rotation lesson")}\n`);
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
  // a recording wrapper around the real host
  calls.length = 0;
  const real = (realHost = queryWorkerHost());
  setQueryWorkerHost({ ...real, run: (msg, opts) => (calls.push({ msg, opts: opts as Record<string, any> }), real.run(msg, opts)) });
});
afterEach(() => {
  realHost?.shutdown();
  setQueryWorkerHost(null);
  if (prevWorkerEnv === undefined) delete process.env.KB_QUERY_WORKER;
  else process.env.KB_QUERY_WORKER = prevWorkerEnv;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY];
  rmSync(dir, { recursive: true, force: true });
});

const tool = (name: string, params: Record<string, unknown>, signal?: AbortSignal) => tools.get(name)!.execute("id", params, signal, undefined, { cwd: dir });

describe("docs providers", () => {
  it("docsSearch returns kb_search's hits, runs worker-only for the session, and passes excludePaths", async () => {
    const r = await providers.docsSearch({ query: "token rotation" }, { cwd: dir });
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h: { path: string }) => h.path)).toContain("auth.md");
    expect(calls.at(-1)?.opts).toMatchObject({ workerOnly: true, owner: sm });
    expect(calls.at(-1)?.msg.opts.excludePaths).toBeUndefined(); // absent = unchanged request

    const excluded = await providers.docsSearch({ query: "token rotation", limit: 3 }, { cwd: dir, excludeDirs: [join(dir, "docs", "lessons"), "/elsewhere/lessons"] });
    expect(calls.at(-1)?.msg.opts).toMatchObject({ limit: 3, excludePaths: [{ root: expect.any(String), pathPrefix: "lessons/" }] });
    expect(excluded.outcome).toBe("ok");
  });

  it("docsSearch hits equal the tool's (same body)", async () => {
    const r = await providers.docsSearch({ query: "token rotation" }, { cwd: dir });
    const json = JSON.parse((await tool("kb_search", { query: "token rotation", format: "json" })).content[0].text) as { path: string; headingPath: string }[];
    expect(r.hits.map((h: { path: string; headingPath: string }) => [h.path, h.headingPath])).toEqual(json.map((h) => [h.path, h.headingPath]));
  });

  it("an aborted call returns `cancelled` with the status line; nothing throws", async () => {
    const ac = new AbortController();
    ac.abort();
    expect(await providers.docsSearch({ query: "token" }, { cwd: dir, signal: ac.signal })).toMatchObject({ outcome: "cancelled", hits: [], status: "(cancelled — no results retrieved)" });
    expect(await providers.docsGet({ path: "auth.md" }, { cwd: dir, signal: ac.signal })).toMatchObject({ outcome: "cancelled" });
    expect(await providers.docsNeighbors({ node: "auth.md" }, { cwd: dir, signal: ac.signal })).toMatchObject({ outcome: "cancelled", nodes: [] });
  });

  it("a throw inside a body becomes `failed` with the provider-error line", async () => {
    const r = await providers.docsSearch(null, { cwd: dir });
    expect(r.outcome).toBe("failed");
    expect(r.status).toMatch(/^kb: retrieval failed \(docs provider error: /);
  });

  it("docsGet renders kb_get's text and details", async () => {
    const r = await providers.docsGet({ path: "auth.md" }, { cwd: dir });
    expect(calls.at(-1)?.opts).toMatchObject({ workerOnly: true, owner: sm });
    const t = await tool("kb_get", { path: "auth.md" });
    expect(r.outcome).toBe("ok");
    expect(r.rendered.text).toBe(t.content[0].text);
    expect(r.rendered.found).toBe(t.details.found);
  });

  it("docsNeighbors returns kb_neighbors' nodes", async () => {
    const r = await providers.docsNeighbors({ node: "auth.md", depth: 1 }, { cwd: dir });
    const t = await tool("kb_neighbors", { node: "auth.md", depth: 1 });
    expect(r.outcome).toBe("ok");
    expect(JSON.stringify(r.nodes, null, 2)).toBe(t.content[0].text);
  });

  it("the tools post no `owner`/`workerOnly` (their fallback stays)", async () => {
    await tool("kb_search", { query: "token" });
    await tool("kb_get", { path: "auth.md" });
    for (const c of calls) expect(c.opts).not.toHaveProperty("workerOnly");
    for (const c of calls) expect(c.opts).not.toHaveProperty("owner");
  });
});

describe("git provider", () => {
  it("a prepare `(git scope unavailable: …)` text maps to `failed` with that text; a throw maps to the provider-error line", async () => {
    const unavailable = await providers.gitSearch({ query: "x" }, { cwd: dir }); // dir is not a git repository
    expect(unavailable).toMatchObject({ outcome: "failed", text: "(git scope unavailable: not a git repository)" });
    expect(unavailable.details.untrusted).toBe(true);

    // a real repository passes `prepare`, so a malformed call throws past it
    const git = (...a: string[]) => execFileSync("git", a, { cwd: dir, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", "https://github.com/a/r.git");
    const thrown = await providers.gitSearch(null, { cwd: dir });
    expect(thrown.outcome).toBe("failed");
    expect(thrown.text).toMatch(/^kb: retrieval failed \(git provider error: /);
  });
});
