/**
 * Route-level behaviour of the async worktree endpoints: responsiveness during a
 * checkout (P1/P2), per-repository serialization (X1–X4, X8, X9) and the socket
 * timeout override (X5–X7).
 *
 * Slow git is `fixtures/slow-git.mjs` injected through the internal
 * `addWorktree(opts, { budgetMs, gitCommand })` seam: the spy forwards it, the
 * route never does.
 *
 * test-plan: P1, P2, X1–X9 (change: make-worktree-add-async).
 */
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as gitOps from "../git-worktree/git-operations.js";
import { repoLockDepth, repoLockKey } from "../git-worktree/repo-lock.js";
import { type GitRoutesDeps, registerGitRoutes } from "../routes/git-routes.js";

const SLOW_GIT = fileURLToPath(new URL("./fixtures/slow-git.mjs", import.meta.url));
const slowGit = [process.execPath, SLOW_GIT] as [string, ...string[]];
const realAdd = gitOps.addWorktree;
const realRemove = gitOps.removeWorktree;

const KNOWN: string[] = [];
const known = <T extends string>(p: T): T => {
  KNOWN.push(p);
  return p;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function git(cmd: string, cwd: string): void {
  execSync(`git ${cmd}`, { cwd, stdio: ["pipe", "pipe", "pipe"] });
}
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

describe("async worktree routes", () => {
  const repos: string[] = [];
  const apps: FastifyInstance[] = [];
  const events: string[] = [];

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

  beforeEach(() => {
    events.length = 0;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.SLOW_MS;
    for (const a of apps.splice(0)) await a.close();
    for (const r of repos.splice(0)) rmSync(r, { recursive: true, force: true });
    KNOWN.length = 0;
  });

  describe("responsiveness (P1, P2)", () => {
    it("P1: POST /api/git/worktree does not block the event loop", async () => {
      const app = await makeApp();
      const r = repo();
      slowCreate(1500);
      const created = createReq(app, r, "p1");
      await sleep(100);
      const t0 = Date.now();
      const pong = await app.inject({ method: "GET", url: "/ping" });
      const ms = Date.now() - t0;
      expect(pong.statusCode).toBe(200);
      expect(events, "ping must resolve before the create").not.toContain("create-done");
      expect(ms).toBeLessThan(200);
      expect((await created).json().success).toBe(true);
    });

    it("P2: POST /api/git/worktree/from-pr does not block the event loop", async () => {
      const app = await makeApp();
      const r = repo();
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
      const created = app.inject({ method: "POST", url: "/api/git/worktree/from-pr", payload: { cwd: r, prNumber: 7 } });
      await sleep(150);
      const t0 = Date.now();
      const pong = await app.inject({ method: "GET", url: "/ping" });
      const ms = Date.now() - t0;
      expect(pong.statusCode).toBe(200);
      expect(events).not.toContain("create-done");
      expect(ms).toBeLessThan(200);
      expect((await created).json().success).toBe(true);
    });
  });

  describe("per-repository serialization", () => {
    it("X1: remove waits for an in-flight create in the same repository", async () => {
      const app = await makeApp();
      const r = repo();
      const other = linked(r, "x1-other");
      slowCreate(800);
      spyRemove();
      const created = createReq(app, r, "x1");
      await sleep(100);
      const removed = app.inject({ method: "POST", url: "/api/git/worktree/remove", payload: { cwd: other } });
      await waitDepth(r, 2);
      expect((await removed).json().success).toBe(true);
      await created;
      expect(events).toEqual(["create-done", "remove-called"]);
    });

    it("X2: orphan-cleanup waits for an in-flight create", async () => {
      const app = await makeApp();
      const r = repo();
      slowCreate(800);
      vi.spyOn(gitOps, "orphanCleanup").mockImplementation(() => {
        events.push("orphan-called");
        return { ok: true } as any;
      });
      const created = createReq(app, r, "x2");
      await sleep(100);
      const cleaned = await app.inject({
        method: "POST",
        url: "/api/git/worktree/orphan-cleanup",
        payload: { cwd: r, path: join(r, ".worktrees", "nothing") },
      });
      expect(cleaned.json().success).toBe(true);
      await created;
      expect(events).toEqual(["create-done", "orphan-called"]);
    });

    it("X3: a different repository is not blocked", async () => {
      const app = await makeApp();
      const a = repo();
      const b = repo();
      const inB = linked(b, "x3-b");
      slowCreate(1500);
      const created = createReq(app, a, "x3");
      await sleep(100);
      const removed = await app.inject({ method: "POST", url: "/api/git/worktree/remove", payload: { cwd: inB } });
      expect(removed.json().success).toBe(true);
      expect(events, "remove in repo B must finish before A's create").not.toContain("create-done");
      await created;
    });

    it("X4: prune, merge and from-pr take the same lock", async () => {
      const app = await makeApp();
      const r = repo();
      const wt = linked(r, "x4-merge");
      slowCreate(800);
      vi.spyOn(gitOps, "pruneWorktrees").mockImplementation(() => {
        events.push("prune-called");
        return { ok: true, data: { pruned: 0 } } as any;
      });
      vi.spyOn(gitOps, "mergeWorktree").mockImplementation(() => {
        events.push("merge-called");
        return { ok: true, data: {} } as any;
      });
      vi.spyOn(gitOps, "addWorktreeFromPr").mockImplementation(async () => {
        events.push("from-pr-called");
        return { ok: true, path: "/x", branch: "pr-1", prNumber: 1 } as any;
      });
      const created = createReq(app, r, "x4");
      await sleep(100);
      const rest = await Promise.all([
        app.inject({ method: "POST", url: "/api/git/worktree/prune", payload: { cwd: r } }),
        app.inject({ method: "POST", url: "/api/git/worktree/merge", payload: { cwd: wt } }),
        app.inject({ method: "POST", url: "/api/git/worktree/from-pr", payload: { cwd: r, prNumber: 1 } }),
      ]);
      await created;
      expect(rest.map((x) => x.json().success)).toEqual([true, true, true]);
      expect(events[0]).toBe("create-done");
      expect(events.slice(1).sort()).toEqual(["from-pr-called", "merge-called", "prune-called"]);
    });

    it("X8: remove-batch admission budget excludes lock waits", async () => {
      const app = await makeApp({ deps: { removeBatchAdmissionBudgetMs: 200 } });
      const r = repo();
      const w1 = linked(r, "x8-a");
      const w2 = linked(r, "x8-b");
      slowCreate(600);
      spyRemove();
      const created = createReq(app, r, "x8");
      await sleep(100);
      const res = await app.inject({
        method: "POST",
        url: "/api/git/worktree/remove-batch",
        payload: { items: [{ cwd: w1 }, { cwd: w2 }] },
      });
      await created;
      const results = res.json().data.results as Array<{ ok: boolean; code: string }>;
      expect(results.map((x) => x.code)).toEqual(["ok", "ok"]);
      expect(events).toEqual(["create-done", "remove-called", "remove-called"]);
    });

    it("X9: concurrent batches over [A,B] and [B,A] hold one lock at a time (no deadlock)", async () => {
      const app = await makeApp();
      const a = repo();
      const b = repo();
      const a1 = linked(a, "x9-a1");
      const a2 = linked(a, "x9-a2");
      const b1 = linked(b, "x9-b1");
      const b2 = linked(b, "x9-b2");
      const t0 = Date.now();
      const [r1, r2] = await Promise.all([
        app.inject({ method: "POST", url: "/api/git/worktree/remove-batch", payload: { items: [{ cwd: a1 }, { cwd: b1 }] } }),
        app.inject({ method: "POST", url: "/api/git/worktree/remove-batch", payload: { items: [{ cwd: b2 }, { cwd: a2 }] } }),
      ]);
      expect(Date.now() - t0).toBeLessThan(5000);
      for (const res of [r1, r2]) {
        expect((res.json().data.results as Array<{ code: string }>).map((x) => x.code)).toEqual(["ok", "ok"]);
      }
    });
  });

  describe("socket timeout override", () => {
    const startPost = (port: number, body: unknown, agent?: http.Agent) => {
      const payload = JSON.stringify(body);
      let req!: http.ClientRequest;
      const done = new Promise<{ status: number; json: any }>((resolve, reject) => {
        req = http.request(
          {
            host: "127.0.0.1",
            port,
            method: "POST",
            path: "/api/git/worktree",
            agent,
            headers: { "content-type": "application/json", "content-length": Buffer.byteLength(payload) },
          },
          (res) => {
            let data = "";
            res.on("data", (c) => {
              data += c;
            });
            res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(data) }));
          },
        );
        req.on("error", reject);
        req.end(payload);
      });
      return { done, req };
    };

    it("X5: a create longer than connectionTimeout keeps its connection", async () => {
      const app = await makeApp({ connectionTimeout: 200 });
      await app.listen({ port: 0, host: "127.0.0.1" });
      const { port } = app.server.address() as { port: number };
      const r = repo();
      slowCreate(700);
      const res = await startPost(port, { cwd: r, base: "main", newBranch: "x5" }).done;
      expect(res.status).toBe(200);
      expect(res.json.success).toBe(true);
    });

    it("X6: the socket timeout is restored after completion and after a client abort", async () => {
      const sockets: import("node:net").Socket[] = [];
      const app = await makeApp({ connectionTimeout: 200, sockets });
      await app.listen({ port: 0, host: "127.0.0.1" });
      const { port } = app.server.address() as { port: number };
      const r = repo();
      slowCreate(600);

      // (a) normal completion over a kept-alive socket
      const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
      const pending = startPost(port, { cwd: r, base: "main", newBranch: "x6a" }, agent);
      await sleep(150);
      expect(sockets.at(-1)?.timeout, "no connection timeout while the create runs").toBe(0);
      expect((await pending.done).json.success).toBe(true);
      for (let i = 0; i < 100 && sockets.at(-1)?.timeout !== 200; i++) await sleep(10);
      expect(sockets.at(-1)?.timeout).toBe(200);
      agent.destroy();

      // (b) the client aborts mid-request: no throw, the next request is served
      const aborted = startPost(port, { cwd: r, base: "main", newBranch: "x6b" });
      aborted.done.catch(() => undefined);
      await sleep(150);
      aborted.req.destroy();
      await sleep(900); // the server finishes (or cleans up) the create on its own
      const pong = await new Promise<number>((resolve, reject) => {
        http.get({ host: "127.0.0.1", port, path: "/ping" }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        }).on("error", reject);
      });
      expect(pong).toBe(200);
    });

    // @structural-pin app.inject cannot observe the raw socket: whether each handler overrides the per-socket timeout is only visible in the route source
    it("X7: every mutating route and /init calls disableSocketTimeoutForRequest", () => {
      const src = readFileSync(fileURLToPath(new URL("../routes/git-routes.ts", import.meta.url)), "utf-8");
      const routes = [
        "/api/git/worktree",
        "/api/git/worktree/from-pr",
        "/api/git/worktree/remove",
        "/api/git/worktree/remove-batch",
        "/api/git/worktree/orphan-cleanup",
        "/api/git/worktree/prune",
        "/api/git/worktree/merge",
        "/api/git/worktree/init",
      ];
      for (const route of routes) {
        const at = src.indexOf(`"${route}",\n`);
        expect(at, `registration of ${route}`).toBeGreaterThan(-1);
        const next = src.indexOf("\n  fastify.", at);
        const handler = src.slice(at, next === -1 ? undefined : next);
        expect(handler, route).toContain("disableSocketTimeoutForRequest(request, reply)");
      }
    });
  });
});
