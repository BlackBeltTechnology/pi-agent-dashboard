// The git search provider's worker path (change: context-manager-kernel, tasks 6.6 + 8.0d, test-plan #E43,
// provider level): `gitSearch` passes `retrieve` (worker-only, the call's signal and owner) and
// `probeTimeoutMs: floor(git.searchWaitMs / 4)`; `(git scope unavailable: <reason>)` → `failed`; a throw from
// `GitScope.search` → `failed` with the provider-error line; abort → `cancelled`; nothing throws and the thread
// keeps ticking. `kb_search`'s git branch is unchanged (in-process, no probe cap). Scope-level cases:
// packages/kb/src/__tests__/git-scope-worker.test.ts. Exemplars: git-scope-tool.test.ts, registry-providers.test.ts.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createQueryWorkerHost, type GitScopeDeps, queryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import kbExtension from "../extension.js";
import { CANCELLED_LINE } from "../reindex.js";
import { useRepoFixture } from "./helpers/git-repo.js";

const REGISTRY = Symbol.for("pi-dashboard.context-manager.v1");
type Providers = Record<string, (...args: any[]) => Promise<any>>;
type Tool = { execute: (id: string, p: Record<string, unknown>, s: AbortSignal | undefined, u: undefined, ctx: { cwd: string }) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }> };
const fx = useRepoFixture();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const calls: { msg: Record<string, any>; opts: Record<string, any> }[] = [];
/** The real `git` probe (the stubs below delegate to it). */
const realGit: GitScopeDeps["git"] = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });

/** No forge sync: it runs in the background, so its state would differ between two searches (and it could start a real `gh`). */
const NO_FORGE = { forge: { enabled: false } };
/** Default `git` config: both searches of a comparison wait for commit indexing instead of answering from a partial index. */
const SETTLED_GIT = { ...NO_FORGE, searchWaitMs: 20_000 };

async function setup(gitScope: NonNullable<Parameters<typeof kbExtension>[1]>["gitScope"] = {}, extraConfig: Record<string, unknown> = {}) {
  const dir = fx.repo({ remote: "https://github.com/a/r.git" });
  mkdirSync(join(dir, ".pi", "dashboard", "kb"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", git: SETTLED_GIT, ...extraConfig }));
  fx.commit(dir, "fix alpha parser");
  const sm = {};
  const slot: { providers?: Record<string, Providers> } = {};
  (globalThis as Record<symbol, unknown>)[REGISTRY] = { slots: new WeakMap([[sm, slot]]) };
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, ((e: unknown, c: unknown) => unknown)[]>();
  kbExtension({ registerTool: (t: Tool & { name: string }) => tools.set(t.name, t), on: (ev: string, h: (e: unknown, c: unknown) => unknown) => handlers.set(ev, [...(handlers.get(ev) ?? []), h]) } as never, { gitScope: { log: () => {}, ...gitScope } });
  for (const h of handlers.get("session_start") ?? []) await h({}, { sessionManager: sm, cwd: dir });
  calls.length = 0;
  const real = (realHost = queryWorkerHost());
  setQueryWorkerHost({ ...real, run: (msg, opts) => (calls.push({ msg, opts: opts as Record<string, any> }), real.run(msg, opts)) });
  return { dir, sm, providers: slot.providers?.["kb-extension"] as Providers, tool: tools.get("kb_search")! };
}
// the kb-extension vitest project sets KB_QUERY_WORKER=0 globally; the provider runs worker-only, so turn it on here
let prevWorkerEnv: string | undefined;
let realHost: ReturnType<typeof queryWorkerHost> | undefined;
beforeEach(() => {
  prevWorkerEnv = process.env.KB_QUERY_WORKER;
  process.env.KB_QUERY_WORKER = "1";
});
afterEach(() => {
  realHost?.shutdown();
  realHost = undefined;
  if (prevWorkerEnv === undefined) delete process.env.KB_QUERY_WORKER;
  else process.env.KB_QUERY_WORKER = prevWorkerEnv;
  setQueryWorkerHost(null);
  delete (globalThis as Record<symbol, unknown>)[REGISTRY];
});
const ticker = () => {
  let n = 0;
  const t = setInterval(() => n++, 10);
  return { get ticks() { return n; }, stop: () => clearInterval(t) };
};

describe("git search provider", () => {
  it("runs the query in the worker (worker-only, the session as owner, the call's signal); text and details equal kb_search's; the tool posts nothing", async () => {
    const { dir, sm, providers, tool } = await setup();
    const plain = await tool.execute("id", { query: "alpha parser", scope: "git" }, undefined, undefined, { cwd: dir });
    expect(calls).toHaveLength(0); // kb_search's git branch: in-process
    const ac = new AbortController();
    const r = await providers.gitSearch({ query: "alpha parser" }, { cwd: dir, signal: ac.signal });
    expect(r.outcome).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(calls[0].msg).toMatchObject({ op: "search", query: "alpha parser" });
    expect(calls[0].msg.dbPath).toMatch(/index\.db$/);
    expect(calls[0].opts).toMatchObject({ workerOnly: true, owner: sm, signal: ac.signal });
    expect(r.text).toBe(plain.content[0].text);
    expect(r.details).toEqual(plain.details);
  });

  it("p1: its probes carry floor(git.searchWaitMs / 4) (500 by default, 250 for searchWaitMs 1000); kb_search's carry none", async () => {
    const probes: Array<{ args: string[]; timeoutMs?: number }> = [];
    const { dir, providers, tool } = await setup({ git: (args, cwd, o) => (probes.push({ args, timeoutMs: o?.timeoutMs }), realGit(args, cwd)) }, { git: NO_FORGE });
    await tool.execute("id", { query: "alpha", scope: "git" }, undefined, undefined, { cwd: dir });
    expect(probes.length).toBeGreaterThan(0);
    expect(probes.every((p) => p.timeoutMs === undefined)).toBe(true);
    probes.length = 0;
    await providers.gitSearch({ query: "alpha" }, { cwd: dir });
    expect(probes.length).toBeGreaterThan(0);
    expect(probes.every((p) => p.timeoutMs === 500)).toBe(true);
    writeFileSync(join(dir, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", git: { ...NO_FORGE, searchWaitMs: 1000 } }));
    probes.length = 0;
    await providers.gitSearch({ query: "alpha" }, { cwd: dir });
    expect(probes.every((p) => p.timeoutMs === 250)).toBe(true);
  });

  it("p2: a timed-out probe → failed `(git scope unavailable: git probe timed out)`; nothing throws; the thread keeps ticking", async () => {
    const { dir, providers } = await setup({ git: (args, cwd) => { if (args[0] === "rev-parse") throw Object.assign(new Error("spawnSync git ETIMEDOUT"), { name: "GitExecError", code: "ETIMEDOUT", stderr: "" }); return realGit(args, cwd); } });
    const tick = ticker();
    const r = await providers.gitSearch({ query: "alpha" }, { cwd: dir });
    await sleep(100);
    tick.stop();
    expect(r).toMatchObject({ outcome: "failed", text: "(git scope unavailable: git probe timed out)" });
    expect(tick.ticks).toBeGreaterThanOrEqual(5);
  });

  it("p4: a throw from GitScope.search's prepare (realpathSync on a removed directory) → failed with the provider-error line", async () => {
    const { dir, providers } = await setup({ git: (args, cwd) => (args[0] === "rev-parse" ? "/no/such/dir/.git\n/no/such/dir\n" : realGit(args, cwd)) });
    const tick = ticker();
    const r = await providers.gitSearch({ query: "alpha" }, { cwd: dir });
    await sleep(100);
    tick.stop();
    expect(r.outcome).toBe("failed");
    expect(r.text).toMatch(/^kb: retrieval failed \(git provider error: .*ENOENT/);
    expect(r.details).toMatchObject({ untrusted: true, hits: 0 });
    expect(tick.ticks).toBeGreaterThanOrEqual(5);
  });

  it("an aborted call is `cancelled` with the cancelled line, before any worker request", async () => {
    const { dir, providers } = await setup();
    const r = await providers.gitSearch({ query: "alpha" }, { cwd: dir, signal: AbortSignal.abort() });
    expect(r).toMatchObject({ outcome: "cancelled", text: CANCELLED_LINE });
    expect(calls).toHaveLength(0);
  });

  it("an unavailable worker → failed `kb: retrieval unavailable (query worker disabled)`; kb_search's git scope is unaffected", async () => {
    const { dir, providers, tool } = await setup();
    setQueryWorkerHost(createQueryWorkerHost({ useWorker: false }));
    const r = await providers.gitSearch({ query: "alpha parser" }, { cwd: dir });
    expect(r).toMatchObject({ outcome: "failed", text: "kb: retrieval unavailable (query worker disabled)" });
    const plain = await tool.execute("id", { query: "alpha parser", scope: "git" }, undefined, undefined, { cwd: dir });
    expect(plain.content[0].text).toMatch(/\[git\] commit/);
  });
});
