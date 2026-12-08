// `GitScope.counts`: the read-only state of the repository's git index for `/context status` (review round 3, B8,
// K11). disabled = no probe at all; unavailable = not a repository / a probe fault; empty = nothing indexed yet (and
// nothing created); chunks = the stored chunk count. It never starts a refresh, takes a lease or reconciles, and makes
// at most the two capped `resolveRepo` probes. See change: context-manager-kernel (task 11.2).
import { chmodSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultDeps, type GitScopeDeps } from "../git-scope/deps.js";
import { scopeFor, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();

/** Real git, counting every synchronous probe and every history walk. */
function counted(): { deps: Partial<GitScopeDeps>; probes: string[][]; walks: string[][] } {
  const real = defaultDeps();
  const probes: string[][] = [];
  const walks: string[][] = [];
  return {
    probes,
    walks,
    deps: {
      git: (args, cwd, opts) => (probes.push(args), real.git(args, cwd, opts)),
      spawnGit: (args, cwd) => (walks.push(args), real.spawnGit(args, cwd)),
    },
  };
}

describe("GitScope.counts", () => {
  it("git.enabled false → disabled, with no probe and nothing created", async () => {
    const dir = fx.repo();
    const c = counted();
    const r = await scopeFor(fx, { ...c.deps, gitConfig: { enabled: false } }).counts({ cwd: dir });
    expect(r).toEqual({ state: "disabled" });
    expect(c.probes).toEqual([]);
    expect(existsSync(fx.baseDir)).toBe(false);
  });

  it("not a repository → unavailable", async () => {
    const plain = join(fx.tmp, "plain");
    mkdirSync(plain);
    expect(await scopeFor(fx).counts({ cwd: plain })).toEqual({ state: "unavailable" });
  });

  it("a repository nobody searched yet → empty; no index directory, no walk, no refresh", async () => {
    const dir = fx.repo();
    const c = counted();
    const scope = scopeFor(fx, c.deps);
    expect(await scope.counts({ cwd: dir })).toEqual({ state: "empty" });
    await scope.idle();
    expect(existsSync(fx.baseDir) ? readdirSync(fx.baseDir) : []).toEqual([]);
    expect(c.walks).toEqual([]);
    expect(c.probes.length).toBeLessThanOrEqual(2); // resolveRepo only
  });

  it("a populated repository → its chunk count, read without refreshing (a new commit is not walked)", async () => {
    const dir = fx.repo();
    const c = counted();
    const scope = scopeFor(fx, c.deps);
    await scope.search({ query: "initial" }, { cwd: dir });
    await scope.idle();
    const walked = c.walks.length;
    fx.commit(dir, "second commit after the index");
    const before = c.probes.length;
    const r = await scope.counts({ cwd: dir });
    expect(r.state).toBe("chunks");
    expect(r.state === "chunks" && r.chunks).toBeGreaterThanOrEqual(1);
    expect(c.probes.length - before).toBeLessThanOrEqual(2);
    await scope.idle();
    expect(c.walks.length).toBe(walked); // counts started no work
    expect(await scope.counts({ cwd: dir })).toEqual(r); // unchanged by the call itself
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("an index that cannot be accessed (EACCES) → unavailable, not empty (review round 4, B5)", async () => {
    const dir = fx.repo();
    const scope = scopeFor(fx);
    await scope.search({ query: "initial" }, { cwd: dir });
    await scope.idle();
    const [key] = readdirSync(fx.baseDir);
    const repoDir = join(fx.baseDir, key as string);
    chmodSync(repoDir, 0o000);
    try {
      expect(await scope.counts({ cwd: dir })).toEqual({ state: "unavailable" });
    } finally {
      chmodSync(repoDir, 0o700);
    }
    expect((await scope.counts({ cwd: dir })).state).toBe("chunks");
  });

  it("with `retrieve` the count is read through it (the worker), its non-ok outcome is unavailable", async () => {
    const dir = fx.repo();
    const scope = scopeFor(fx);
    await scope.search({ query: "initial" }, { cwd: dir });
    await scope.idle();
    const seen: unknown[] = [];
    const ok = await scope.counts({ cwd: dir }, { retrieve: async (req) => (seen.push(req), { kind: "ok", value: { files: 1, chunks: 7, nodes: 0, edges: 0 } }) });
    expect(ok).toEqual({ state: "chunks", chunks: 7 });
    expect(seen).toEqual([{ op: "fetch", dbPath: expect.stringContaining(fx.baseDir), counts: true }]);
    expect(await scope.counts({ cwd: dir }, { retrieve: async () => ({ kind: "timeout", seconds: 1 }) })).toEqual({ state: "unavailable" });
  });

  it("a probe budget below 1 ms runs no probe → unavailable; an aborted call too", async () => {
    const dir = fx.repo();
    const c = counted();
    const scope = scopeFor(fx, c.deps);
    expect(await scope.counts({ cwd: dir }, { probeTimeoutMs: 0 })).toEqual({ state: "unavailable" });
    expect(await scope.counts({ cwd: dir }, { signal: AbortSignal.abort() })).toEqual({ state: "unavailable" });
    expect(c.probes).toEqual([]);
  });
});
