/**
 * Rig for the async worktree route tests: temp git repos, linked worktrees, a Fastify app with
 * `registerGitRoutes`, and the slow-git seam (`fixtures/slow-git.mjs` through
 * `addWorktree(opts, { budgetMs, gitCommand })`). Shared by `git-worktree-add-routes.test.ts` and
 * `git-worktree-add-routes.budget.test.ts`. State (known cwds, repos, apps, event log) lives in the
 * closure of `createWorktreeAddRoutesKit()`; call `kit.reset()` in `beforeEach` and
 * `await kit.cleanup()` in `afterEach`.
 *
 * Spawns `git` via `execSync` only (outside the real-process predicate, design D10).
 * See change: migrate-budget-assertions.
 */
import { execSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { expect, vi } from "vitest";
import * as gitOps from "../../git-worktree/git-operations.js";
import { repoLockDepth, repoLockKey } from "../../git-worktree/repo-lock.js";
import { type GitRoutesDeps, registerGitRoutes } from "../../routes/git-routes.js";

const SLOW_GIT = fileURLToPath(new URL("../fixtures/slow-git.mjs", import.meta.url));
const slowGit = [process.execPath, SLOW_GIT] as [string, ...string[]];
const realAdd = gitOps.addWorktree;
const realRemove = gitOps.removeWorktree;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function git(cmd: string, cwd: string): void {
  execSync(`git ${cmd}`, { cwd, stdio: ["pipe", "pipe", "pipe"] });
}

export function createWorktreeAddRoutesKit() {
  const KNOWN: string[] = [];
  const repos: string[] = [];
  const apps: FastifyInstance[] = [];
  const events: string[] = [];

  const known = <T extends string>(p: T): T => {
    KNOWN.push(p);
    return p;
  };
  function makeRepo(): string {
    const dir = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-add-routes-"))));
    git("-c init.defaultBranch=main init", dir);
    git("config user.email test@test.com", dir);
    git("config user.name Test", dir);
    writeFileSync(join(dir, "README.md"), "init");
    git("add .", dir);
    git("commit -m init", dir);
    return dir;
  }
  /** A removable linked worktree of `repo`, registered as a known folder. */
  function linked(repo: string, name: string): string {
    const p = join(repo, ".worktrees", name);
    git(`worktree add -b ${name} "${p}" main`, repo);
    return known(realpathSync(p));
  }
  async function makeApp(
    opts: { connectionTimeout?: number; deps?: Partial<GitRoutesDeps>; sockets?: import("node:net").Socket[] } = {},
  ): Promise<FastifyInstance> {
    const app = Fastify({ logger: false, connectionTimeout: opts.connectionTimeout });
    app.get("/ping", async () => ({ pong: true }));
    if (opts.sockets) {
      app.addHook("onRequest", async (req) => {
        opts.sockets?.push(req.raw.socket);
      });
    }
    registerGitRoutes(app, { networkGuard: async () => {}, knownCwds: () => KNOWN, ...opts.deps });
    await app.ready();
    apps.push(app);
    return app;
  }
  const repo = (): string => {
    const r = makeRepo();
    repos.push(r);
    return r;
  };
  /** Forward `addWorktree` through the slow-git seam; log completion order. */
  function slowCreate(slowMs: number) {
    process.env.SLOW_MS = String(slowMs);
    return vi.spyOn(gitOps, "addWorktree").mockImplementation(async (o) => {
      const r = await realAdd(o, { budgetMs: 60_000, gitCommand: slowGit });
      events.push("create-done");
      return r;
    });
  }
  /** `r` gets a bare `origin` with `refs/pull/7/head`; `addWorktreeFromPr` is forwarded through the slow-git seam (1500 ms). */
  function slowFromPr(r: string) {
    const remote = known(realpathSync(mkdtempSync(join(tmpdir(), "git-wt-add-origin-"))));
    repos.push(remote);
    git("init --bare", remote);
    git(`remote add origin "${remote}"`, r);
    git("push origin main:refs/pull/7/head", r);
    process.env.SLOW_MS = "1500";
    const realFromPr = gitOps.addWorktreeFromPr;
    vi.spyOn(gitOps, "addWorktreeFromPr").mockImplementation(async (o) => {
      const res = await realFromPr(o, { budgetMs: 60_000, gitCommand: slowGit });
      events.push("create-done");
      return res;
    });
  }
  const createReq = (app: FastifyInstance, cwd: string, branch: string) =>
    app.inject({ method: "POST", url: "/api/git/worktree", payload: { cwd, base: "main", newBranch: branch } });
  const spyRemove = () =>
    vi.spyOn(gitOps, "removeWorktree").mockImplementation((o) => {
      events.push("remove-called");
      return realRemove(o);
    });
  const waitDepth = async (cwd: string, n: number) => {
    const key = repoLockKey(cwd);
    for (let i = 0; i < 200 && repoLockDepth(key) < n; i++) await sleep(10);
    expect(repoLockDepth(key)).toBeGreaterThanOrEqual(n);
  };

  return {
    events,
    known,
    linked,
    makeApp,
    repo,
    slowCreate,
    slowFromPr,
    createReq,
    spyRemove,
    waitDepth,
    reset() {
      events.length = 0;
    },
    async cleanup() {
      vi.restoreAllMocks();
      delete process.env.SLOW_MS;
      for (const a of apps.splice(0)) await a.close();
      for (const r of repos.splice(0)) rmSync(r, { recursive: true, force: true });
      KNOWN.length = 0;
    },
  };
}
