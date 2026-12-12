/**
 * Route-level behaviour of the async worktree endpoints: responsiveness during a
 * checkout (P1/P2), per-repository serialization (X1–X4, X8, X9) and the socket
 * timeout override (X5–X7).
 *
 * Slow git is `fixtures/slow-git.mjs` injected through the internal
 * `addWorktree(opts, { budgetMs, gitCommand })` seam: the spy forwards it, the
 * route never does.
 *
 * The P1/P2 `< 200 ms` ping-latency bounds live in `git-worktree-add-routes.budget.test.ts`;
 * the cases here assert the discriminating outcome (ping answered before the create finished).
 *
 * test-plan: P1, P2, X1–X9 (change: make-worktree-add-async).
 * See change: migrate-budget-assertions (budget split, X9 bound removed).
 */
import { readFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as gitOps from "../git-worktree/git-operations.js";
import { createWorktreeAddRoutesKit, sleep } from "./helpers/git-worktree-add-routes-kit.js";

const kit = createWorktreeAddRoutesKit();
const { events, linked, makeApp, repo, slowCreate, slowFromPr, createReq, spyRemove, waitDepth } = kit;

describe("async worktree routes", () => {
  beforeEach(kit.reset);
  afterEach(kit.cleanup);

  describe("responsiveness (P1, P2)", () => {
    it("P1: POST /api/git/worktree does not block the event loop", async () => {
      const app = await makeApp();
      const r = repo();
      slowCreate(1500);
      const created = createReq(app, r, "p1");
      await sleep(100);
      const pong = await app.inject({ method: "GET", url: "/ping" });
      expect(pong.statusCode).toBe(200);
      expect(events, "ping must resolve before the create").not.toContain("create-done");
      expect((await created).json().success).toBe(true);
    });

    it("P2: POST /api/git/worktree/from-pr does not block the event loop", async () => {
      const app = await makeApp();
      const r = repo();
      slowFromPr(r);
      const created = app.inject({ method: "POST", url: "/api/git/worktree/from-pr", payload: { cwd: r, prNumber: 7 } });
      await sleep(150);
      const pong = await app.inject({ method: "GET", url: "/ping" });
      expect(pong.statusCode).toBe(200);
      expect(events).not.toContain("create-done");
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
      vi.spyOn(gitOps, "pruneWorktreesAsync").mockImplementation(() => {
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

    it("X10: checkout and stash-pop take the repository lock (cannot interleave with an in-flight create/merge)", async () => {
      const app = await makeApp();
      const r = repo();
      slowCreate(800);
      vi.spyOn(gitOps, "checkoutBranch").mockImplementation(async () => {
        events.push("checkout-called");
        return { success: true } as any;
      });
      vi.spyOn(gitOps, "stashPop").mockImplementation(async () => {
        events.push("stash-pop-called");
        return { conflicts: false } as any;
      });
      const created = createReq(app, r, "x10");
      await sleep(100);
      const rest = await Promise.all([
        app.inject({ method: "POST", url: "/api/git/checkout", payload: { cwd: r, branch: "main" } }),
        app.inject({ method: "POST", url: "/api/git/stash-pop", payload: { cwd: r } }),
      ]);
      await created;
      expect(rest.map((x) => x.json().success)).toEqual([true, true]);
      expect(events[0]).toBe("create-done");
      expect(events.slice(1).sort()).toEqual(["checkout-called", "stash-pop-called"]);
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
      const [r1, r2] = await Promise.all([
        app.inject({ method: "POST", url: "/api/git/worktree/remove-batch", payload: { items: [{ cwd: a1 }, { cwd: b1 }] } }),
        app.inject({ method: "POST", url: "/api/git/worktree/remove-batch", payload: { items: [{ cwd: b2 }, { cwd: a2 }] } }),
      ]);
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
    it("X7: every mutating / networked git route and /init calls disableSocketTimeoutForRequest", () => {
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
        // Convert-to-async routes whose git calls (15 s each) can outlast the 10 s connection timeout.
        "/api/git/checkout",
        "/api/git/stash-pop",
        "/api/git/worktree/push",
        "/api/git/worktree/pr",
        "/api/git/pull-requests",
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
