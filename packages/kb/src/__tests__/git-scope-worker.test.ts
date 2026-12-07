// Git search through the query worker (change: context-manager-kernel, task 8.0d,
// test-plan #E43, scope level). `GitScope.search(args, ctx, { signal, retrieve, probeTimeoutMs })`
// keeps the refresh on the calling thread (an awaited timer, abortable), runs the BM25 query
// through `retrieve` (the host, worker-only), and bounds every synchronous `git` probe.
// The provider behind kb-extension (p2/p4 mapping to `failed`) is covered in
// packages/kb-extension/src/__tests__/git-provider-worker.test.ts.
// Exemplars: git-scope-forge.test.ts (fixture + gh stub), query-worker-host.test.ts.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process"; // ban:child_process-ok (test: a hung `git log` stand-in)
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CliResult, defaultDeps, GitExecError } from "../git-scope/deps.js";
import type { GitSearchOptions } from "../git-scope/scope.js";
import type { SearchRequest } from "../query-worker-entry.js";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import type { KbHit } from "../types.js";
import { cliHttp, FakeForge, fakeItem, git, scopeFor, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();
const REMOTE = "https://github.com/a/r.git";
const ghItem = (n: number, title: string, over: Record<string, unknown> = {}) => ({ number: n, title, body: "", state: "open", user: { login: "alice" }, labels: [], created_at: "2026-09-01T00:00:00Z", updated_at: `2026-09-01T00:00:0${n % 10}Z`, ...over });
const ghHeaders = { etag: 'W/"e1"', "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": String(Math.floor(Date.parse("2026-10-01T13:00:00Z") / 1000)) };
/** A `gh` stub serving two PRs and an issue. */
const gh = () => ({
  resolveBin: (name: string) => `/fake/bin/${name}`,
  runCli: async (): Promise<CliResult> => cliHttp(200, ghHeaders, [ghItem(5, "Add cache layer", { pull_request: {} }), ghItem(6, "Cache the lookups", { pull_request: {} }), ghItem(7, "Cache leak", {})]),
});

type Call = { req: SearchRequest; signal?: AbortSignal; opts: Record<string, unknown> };
const hosts: QueryWorkerHost[] = [];
const children: ChildProcessWithoutNullStreams[] = [];
const owner = {};
/** A recording `retrieve` over the real host: the worker-only call the git provider makes. */
function recording() {
  const host = createQueryWorkerHost({ useWorker: true });
  hosts.push(host);
  const calls: Call[] = [];
  const retrieve: NonNullable<GitSearchOptions["retrieve"]> = (req, signal) => {
    const opts = { workerOnly: true, owner, signal, label: "context_search" };
    calls.push({ req, signal, opts });
    return host.run<KbHit[]>(req, opts) as Promise<QueryOutcome<KbHit[]>>;
  };
  return { calls, retrieve };
}
afterEach(async () => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
  for (const h of hosts.splice(0)) h.shutdown();
  vi.restoreAllMocks();
  await new Promise((r) => setTimeout(r, 50));
});
const dbPathOf = () => join(fx.baseDir, readdirSync(fx.baseDir)[0], "index.db");
/** Counts 10 ms ticks of the session thread. */
const ticker = () => {
  let n = 0;
  const t = setInterval(() => n++, 10);
  return { get ticks() { return n; }, stop: () => clearInterval(t) };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("E43: git search through the worker", () => {
  it("posts one worker-only search op on the git db with the kind prefix and the call's signal; text and details equal the in-process search; nothing runs on the session thread", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const scope = scopeFor(fx, gh());
    await scope.search({ query: "cache", kind: "pr" }, { cwd: dir });
    await scope.idle(); // index fresh: the two calls below start no refresh

    const { calls, retrieve } = recording();
    const searchSpy = vi.spyOn(SqliteFtsStore.prototype, "search");
    const ac = new AbortController();
    const kernel = await scope.search({ query: "cache", kind: "pr" }, { cwd: dir }, { signal: ac.signal, retrieve });
    expect(calls).toHaveLength(1);
    expect(calls[0].req).toMatchObject({ op: "search", dbPath: dbPathOf(), query: "cache", opts: { pathPrefix: ["pr/"], root: "git", dedup: false } });
    expect(calls[0].opts).toMatchObject({ workerOnly: true, owner });
    expect(calls[0].signal).toBe(ac.signal);
    expect(searchSpy).not.toHaveBeenCalled(); // no BM25 query on the session thread
    expect(kernel.text).toMatch(/\[git\] pr #5/);

    const plain = await scope.search({ query: "cache", kind: "pr" }, { cwd: dir }); // kb_search's call: no options
    expect(calls).toHaveLength(1); // posted nothing to the host
    expect(searchSpy).toHaveBeenCalledTimes(1); // the unchanged in-process path
    expect(kernel.text).toBe(plain.text);
    expect(kernel.details).toEqual(plain.details);
    expect(kernel.retrieval).toBeUndefined();
    await scope.shutdown();
  });

  it("json format and limit go through the worker request too", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const scope = scopeFor(fx, gh());
    await scope.search({ query: "cache" }, { cwd: dir });
    await scope.idle();
    const { calls, retrieve } = recording();
    const k = await scope.search({ query: "cache", limit: 2, format: "json" }, { cwd: dir }, { retrieve });
    const p = await scope.search({ query: "cache", limit: 2, format: "json" }, { cwd: dir });
    expect(calls[0].req.opts.limit).toBe(2);
    expect(k.text).toBe(p.text);
    expect(JSON.parse(k.text)).toHaveLength(2);
    await scope.shutdown();
  });

  it("a signal aborted during the refresh returns cancelled at once; retrieve is never called; the refresh ends in the background", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const forge = new FakeForge();
    forge.items = [fakeItem("pr", 5, "cache layer")];
    forge.delayMs = 1500;
    const scope = scopeFor(fx, { adapterFor: () => forge });
    const { calls, retrieve } = recording();
    const ac = new AbortController();
    const p = scope.search({ query: "cache" }, { cwd: dir }, { signal: ac.signal, retrieve });
    await sleep(200);
    const t0 = Date.now();
    ac.abort();
    const r = await p;
    expect(Date.now() - t0).toBeLessThan(100);
    expect(r.retrieval).toEqual({ kind: "cancelled" });
    expect(calls).toHaveLength(0);
    await scope.shutdown();
  });

  it("an already aborted signal never prepares, probes or retrieves", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const probes: string[][] = [];
    const scope = scopeFor(fx, { git: (a) => (probes.push(a), "") });
    const { calls, retrieve } = recording();
    const r = await scope.search({ query: "cache" }, { cwd: dir }, { signal: AbortSignal.abort(), retrieve });
    expect(r.retrieval).toEqual({ kind: "cancelled" });
    expect(probes).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it("an un-aborted call waits the refresh budget on an async timer: answers after ≥ searchWaitMs, < +500 ms, stale footer, the session thread keeps ticking", async () => {
    const dir = fx.repo({ remote: REMOTE });
    // the commit walk never ends: the refresh's background work stays open
    const scope = scopeFor(fx, {
      gitConfig: { searchWaitMs: 2000 },
      spawnGit: () => {
        const c = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: ["pipe", "pipe", "pipe"] });
        children.push(c);
        return c;
      },
    });
    const { calls, retrieve } = recording();
    const tick = ticker();
    const t0 = Date.now();
    const r = await scope.search({ query: "initial" }, { cwd: dir }, { retrieve });
    const dt = Date.now() - t0;
    tick.stop();
    expect(dt).toBeGreaterThanOrEqual(1990);
    expect(dt).toBeLessThan(2500);
    expect(r.text).toMatch(/\(git: commits indexing/);
    expect(calls).toHaveLength(1); // the query still ran, in the worker
    expect(tick.ticks).toBeGreaterThanOrEqual(100);
    await scope.shutdown();
  }, 15_000);
});

describe("E43: bounded prepare-phase probes", () => {
  const real = defaultDeps().git;
  const recordingGit = (fail?: (args: string[]) => Error | null) => {
    const probes: Array<{ args: string[]; timeoutMs?: number }> = [];
    return {
      probes,
      git: (args: string[], cwd: string, opts?: { timeoutMs?: number }) => {
        probes.push({ args, timeoutMs: opts?.timeoutMs });
        const err = fail?.(args);
        if (err) throw err;
        return real(args, cwd);
      },
    };
  };

  it("p1: every probe of a call with probeTimeoutMs carries it (500); a call without it carries none", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const rec = recordingGit();
    const scope = scopeFor(fx, { ...gh(), git: rec.git });
    await scope.search({ query: "cache" }, { cwd: dir }); // kb_search's call
    await scope.idle();
    const plainProbes = rec.probes.splice(0);
    expect(plainProbes.map((p) => p.args[0])).toEqual(expect.arrayContaining(["rev-parse", "remote", "for-each-ref", "worktree"]));
    expect(plainProbes.every((p) => p.timeoutMs === undefined)).toBe(true);

    const { retrieve } = recording();
    await scope.search({ query: "cache" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 });
    const names = rec.probes.map((p) => p.args[0]);
    expect(names).toEqual(expect.arrayContaining(["rev-parse", "remote", "for-each-ref", "worktree"]));
    expect(rec.probes.every((p) => p.timeoutMs === 500)).toBe(true);
    await scope.shutdown();
  });

  it("B5: one call makes at most four synchronous probes (a stale index included), each capped; a zero cap makes none and fails, never the 30 s default", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const rec = recordingGit();
    const scope = scopeFor(fx, { ...gh(), git: rec.git });
    const { calls, retrieve } = recording();
    await scope.search({ query: "cache" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 }); // fresh index: commits stale, forge due
    await scope.idle();
    expect(rec.probes.length).toBeLessThanOrEqual(4);
    expect(rec.probes.every((p) => p.timeoutMs === 500)).toBe(true);
    rec.probes.length = 0;
    await scope.search({ query: "cache" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 }); // index fresh
    expect(rec.probes.length).toBeLessThanOrEqual(4);
    rec.probes.length = 0;
    const retrievals = calls.length;
    const zero = await scope.search({ query: "cache" }, { cwd: dir }, { retrieve, probeTimeoutMs: 0 }); // searchWaitMs 1..3 → floor(/4) = 0
    expect(rec.probes).toHaveLength(0); // no positive probe budget: no synchronous probe at all (neither 1 ms nor 30 s)
    expect(zero.text).toMatch(/^\(git scope unavailable: /);
    expect(calls).toHaveLength(retrievals);
    await scope.shutdown();
  });

  it("p2: a timed-out rev-parse is `(git scope unavailable: git probe timed out)`; nothing throws; the thread keeps ticking", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const rec = recordingGit((a) => (a[0] === "rev-parse" ? new GitExecError("spawnSync git ETIMEDOUT", "ETIMEDOUT", "") : null));
    const scope = scopeFor(fx, { git: rec.git });
    const { calls, retrieve } = recording();
    const tick = ticker();
    const r = await scope.search({ query: "cache" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 });
    await sleep(100);
    tick.stop();
    expect(r.text).toBe("(git scope unavailable: git probe timed out)");
    expect(calls).toHaveLength(0);
    expect(tick.ticks).toBeGreaterThanOrEqual(5);
    // kb_search's 30 s probe reports the same reason now (it used to say "not a git repository")
    expect((await scope.search({ query: "cache" }, { cwd: dir })).text).toBe("(git scope unavailable: git probe timed out)");
    // any other failing rev-parse keeps its reason
    const other = scopeFor(fx, { git: recordingGit((a) => (a[0] === "rev-parse" ? new GitExecError("fatal", 128, "") : null)).git });
    expect((await other.search({ query: "cache" }, { cwd: dir })).text).toBe("(git scope unavailable: not a git repository)");
  });

  it("p3: a throwing for-each-ref returns the existing index's hits and starts no refresh", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const warm = scopeFor(fx, gh());
    await warm.search({ query: "cache" }, { cwd: dir });
    await warm.idle();
    await warm.shutdown();

    let walks = 0;
    let forgeCalls = 0;
    const rec = recordingGit((a) => (a[0] === "for-each-ref" ? new GitExecError("spawnSync git ETIMEDOUT", "ETIMEDOUT", "") : null));
    const scope = scopeFor(fx, {
      git: rec.git,
      spawnGit: () => { walks++; throw new Error("no refresh expected"); },
      resolveBin: () => "/fake/bin/gh",
      runCli: async () => { forgeCalls++; return cliHttp(200, ghHeaders, []); },
      gitConfig: { forge: { enabled: false } },
    });
    const { calls, retrieve } = recording();
    const r = await scope.search({ query: "cache", kind: "pr" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 });
    expect(r.text).toMatch(/\[git\] pr #5/); // the existing index answered
    expect(calls).toHaveLength(1);
    expect(walks).toBe(0);
    expect(forgeCalls).toBe(0);
    await scope.shutdown();
  });

  it("B5: a failing for-each-ref starts no forge refresh either, even with forge enabled and a due, populated cache", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const warm = scopeFor(fx, gh());
    await warm.search({ query: "cache" }, { cwd: dir });
    await warm.idle();
    await warm.shutdown();

    let forgeCalls = 0;
    let walks = 0;
    const rec = recordingGit((a) => (a[0] === "for-each-ref" ? new GitExecError("spawnSync git ETIMEDOUT", "ETIMEDOUT", "") : null));
    const scope = scopeFor(fx, {
      git: rec.git,
      now: () => Date.now() + 10 * 3_600_000, // the interval since the last forge sync has long elapsed
      spawnGit: () => { walks++; throw new Error("no refresh expected"); },
      resolveBin: () => "/fake/bin/gh",
      runCli: async () => { forgeCalls++; return cliHttp(200, ghHeaders, []); },
    });
    const { retrieve } = recording();
    const r = await scope.search({ query: "cache", kind: "pr" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 });
    await scope.idle();
    expect(r.text).toMatch(/\[git\] pr #5/); // the unrefreshed index answered
    expect(forgeCalls).toBe(0);
    expect(walks).toBe(0);
    await scope.shutdown();
  });

  it("B5: a failing `worktree list` is no refs-only fingerprint: the commit index is not advanced", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const warm = scopeFor(fx, gh());
    await warm.search({ query: "cache" }, { cwd: dir });
    await warm.idle();
    await warm.shutdown();
    git(dir, "commit", "--allow-empty", "-q", "-m", "wombat after the index was built");

    let walks = 0;
    const rec = recordingGit((a) => (a[0] === "worktree" ? new GitExecError("spawnSync git ETIMEDOUT", "ETIMEDOUT", "") : null));
    const scope = scopeFor(fx, { ...gh(), git: rec.git, spawnGit: (a, c) => (walks++, defaultDeps().spawnGit(a, c)) });
    const { retrieve } = recording();
    const r = await scope.search({ query: "wombat" }, { cwd: dir }, { retrieve, probeTimeoutMs: 500 });
    await scope.idle();
    expect(walks).toBe(0);
    expect(r.text).not.toMatch(/wombat after/);
    await scope.shutdown();
    // the next healthy call still finds the commit: the fingerprint was never recorded
    const healthy = scopeFor(fx, gh());
    expect((await healthy.search({ query: "wombat" }, { cwd: dir })).text).toMatch(/wombat after/);
    await healthy.shutdown();
  });
});
