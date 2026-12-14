// @vitest-environment node
/**
 * codegraph REST routes over a real Fastify instance + a FAKE driver (never spawns codegraph).
 * Two scopes: GLOBAL cwd-less binary endpoints and FOLDER-scoped index endpoints (tasks 5.1, 6.5).
 * See change: add-codegraph-code-plane (test-plan #F1–F4 server half).
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DriverResult } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import type { GitProbeRunner } from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { mountCodegraphRoutes } from "../codegraph-routes.js";
import { CodegraphJobRegistry } from "../job-registry.js";
import { BINARY, type FakeDriver, fakeDriver, indexStatus, UNRESOLVED } from "./helpers/fake-driver.js";

const roots: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function folder(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cg-routes-")));
  roots.push(root);
  return root;
}

const timeoutRunner: GitProbeRunner = async () => ({ ok: false, error: { kind: "timeout", timeoutMs: 1000, binary: "git" } });

function build(driver: FakeDriver, known: string[] = [], runner?: GitProbeRunner) {
  const app = Fastify();
  apps.push(app);
  const registry = new CodegraphJobRegistry();
  mountCodegraphRoutes(app, { driver, knownCwds: () => known, registry, admitOptions: runner ? { runner } : undefined });
  return { app, registry };
}

const q = (path: string, cwd?: string) => (cwd === undefined ? path : `${path}${path.includes("?") ? "&" : "?"}cwd=${encodeURIComponent(cwd)}`);
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const okVoid = (): DriverResult<void> => ({ kind: "ok", value: undefined });

describe("GLOBAL scope — GET /api/codegraph/binary (cwd-less)", () => {
  it("reports the resolved binary without exposing spawn internals", async () => {
    const { app } = build(fakeDriver());
    const res = await app.inject({ method: "GET", url: "/api/codegraph/binary" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: true, path: BINARY.path, rung: "path", version: BINARY.version, rejected: [] });
  });

  it("answers unavailable with the install hint and the rejected candidates", async () => {
    const { app } = build(fakeDriver({ resolve: async () => UNRESOLVED }));
    const res = await app.inject({ method: "GET", url: "/api/codegraph/binary" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, reason: UNRESOLVED.reason, installHint: expect.stringContaining("npm install -g"), rejected: UNRESOLVED.rejected });
  });

  it("returns the SAME answer regardless of any cwd (host fact, not a folder fact)", async () => {
    const dir = folder();
    const driver = fakeDriver();
    const { app } = build(driver, []); // the folder is NOT admitted — the route must not care
    const bare = await app.inject({ method: "GET", url: "/api/codegraph/binary" });
    const withCwd = await app.inject({ method: "GET", url: q("/api/codegraph/binary", dir) });
    const other = await app.inject({ method: "GET", url: q("/api/codegraph/binary", "/nowhere/else") });
    expect(withCwd.statusCode).toBe(200);
    expect(withCwd.json()).toEqual(bare.json());
    expect(other.json()).toEqual(bare.json());
    for (const call of driver.resolve.mock.calls) expect(call).toEqual([]); // resolve() takes no cwd
  });

  it("?refresh=1 forgets the cached ladder result before re-probing (Re-probe)", async () => {
    const order: string[] = [];
    const driver = fakeDriver({
      invalidate: () => {
        order.push("invalidate");
      },
      resolve: async () => {
        order.push("resolve");
        return UNRESOLVED;
      },
    });
    const { app } = build(driver);
    await app.inject({ method: "GET", url: "/api/codegraph/binary?refresh=1" });
    expect(order).toEqual(["invalidate", "resolve"]);
    order.length = 0;
    await app.inject({ method: "GET", url: "/api/codegraph/binary" });
    expect(order).toEqual(["resolve"]);
  });
});

describe("GLOBAL scope — POST /api/codegraph/binary/install (6.5)", () => {
  it("installs via the driver, then invalidates and re-probes, returning the new state", async () => {
    const order: string[] = [];
    let resolved = false;
    const driver = fakeDriver({
      install: async () => {
        order.push("install");
        return { ok: true, binary: BINARY };
      },
      invalidate: () => {
        order.push("invalidate");
      },
      resolve: async () => {
        order.push("resolve");
        return resolved ? { kind: "ok", binary: BINARY, rejected: [] } : UNRESOLVED;
      },
    });
    const { app } = build(driver);
    resolved = true;
    const res = await app.inject({ method: "POST", url: "/api/codegraph/binary/install" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ binary: { available: true, path: BINARY.path, rung: "path", version: BINARY.version, rejected: [] } });
    expect(order).toEqual(["install", "invalidate", "resolve"]);
  });

  it.each(["npm-absent", "prefix-not-writable", "binary-not-found-after-install", "install-failed"] as const)(
    "a %s failure is returned as its typed machine code and the state is not claimed installed",
    async (reason) => {
      const driver = fakeDriver({ install: async () => ({ ok: false, reason, detail: "npm said no" }), resolve: async () => UNRESOLVED });
      const { app } = build(driver);
      const res = await app.inject({ method: "POST", url: "/api/codegraph/binary/install" });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: reason, detail: "npm said no" });
      expect(driver.resolve).not.toHaveBeenCalled();
    },
  );

  it("coalesces concurrent install requests onto one npm run", async () => {
    const gate = deferred<{ ok: true; binary: typeof BINARY }>();
    const driver = fakeDriver({ install: () => gate.promise });
    const { app } = build(driver);
    const a = app.inject({ method: "POST", url: "/api/codegraph/binary/install" });
    const b = app.inject({ method: "POST", url: "/api/codegraph/binary/install" });
    await new Promise((r) => setTimeout(r, 20));
    gate.resolve({ ok: true, binary: BINARY });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.statusCode).toBe(200);
    expect(rb.statusCode).toBe(200);
    expect(driver.install).toHaveBeenCalledTimes(1);
  });

  it("ignores any cwd: there is no cwd-scoped install route", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), []);
    const res = await app.inject({ method: "POST", url: q("/api/codegraph/binary/install", dir) });
    expect(res.statusCode).toBe(200);
    const folderInstall = await app.inject({ method: "POST", url: q("/api/codegraph/install", dir) });
    expect(folderInstall.statusCode).toBe(404);
  });
});

const FOLDER_ROUTES: Array<{ name: string; method: "GET" | "POST"; path: string }> = [
  { name: "status", method: "GET", path: "/api/codegraph/status" },
  { name: "init", method: "POST", path: "/api/codegraph/init" },
  { name: "sync", method: "POST", path: "/api/codegraph/sync" },
  { name: "index", method: "POST", path: "/api/codegraph/index" },
];

describe("FOLDER scope — cwd admission (same contract as kb-plugin)", () => {
  for (const r of FOLDER_ROUTES) {
    it(`${r.name}: missing cwd → 400, not admitted → 403, undecidable → 503 + Retry-After`, async () => {
      const dir = folder();
      const driver = fakeDriver();
      const refusing = build(driver); // real git: a plain non-repo folder is a definitive refusal
      const missing = await refusing.app.inject({ method: r.method, url: r.path });
      expect(missing.statusCode).toBe(400);
      expect(missing.json()).toEqual({ error: "missing-cwd" });
      const refused = await refusing.app.inject({ method: r.method, url: q(r.path, dir) });
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ error: "cwd-not-allowed" });

      const slow = build(driver, [], timeoutRunner);
      const undecided = await slow.app.inject({ method: r.method, url: q(r.path, dir) });
      expect(undecided.statusCode).toBe(503);
      expect(undecided.headers["retry-after"]).toBe("1");
      expect(undecided.json()).toMatchObject({ error: "cwd-admission-unavailable", retryAfterMs: 1000 });

      // admission precedes every driver call
      expect(driver.status).not.toHaveBeenCalled();
      expect(driver.init).not.toHaveBeenCalled();
      expect(driver.sync).not.toHaveBeenCalled();
      expect(driver.index).not.toHaveBeenCalled();
    });
  }
});

describe("FOLDER scope — GET /api/codegraph/status", () => {
  it("projects the driver status and carries NO binary facts", async () => {
    const dir = folder();
    const driver = fakeDriver({ status: async () => ({ kind: "ok", value: indexStatus({ pending: { added: 1, modified: 2, removed: 0 }, pendingTotal: 3 }) }) });
    const { app } = build(driver, [dir]);
    const res = await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      folderMissing: false,
      indexing: false,
      jobStatus: "idle",
      index: { initialized: true, ready: true, fileCount: 318, nodeCount: 12482, pendingTotal: 3, pending: { added: 1, modified: 2, removed: 0 }, languages: ["TypeScript"] },
    });
    expect(body).not.toHaveProperty("binary");
    expect(body).not.toHaveProperty("rung");
    expect(body).not.toHaveProperty("path");
    expect(driver.status).toHaveBeenCalledWith(dir);
  });

  it("no binary → index null + indexError unavailable (the UI shows the blocker from the global fact)", async () => {
    const dir = folder();
    const driver = fakeDriver({ status: async () => ({ kind: "unavailable", reason: "no binary", installHint: "hint" }) });
    const { app } = build(driver, [dir]);
    const body = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(body).toMatchObject({ index: null, indexError: "unavailable", jobStatus: "idle" });
  });

  it("a failed status call is a machine code, not a 500", async () => {
    const dir = folder();
    const driver = fakeDriver({ status: async () => ({ kind: "error", code: "malformed-output", reason: "bad json" }) });
    const { app } = build(driver, [dir]);
    const res = await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ index: null, indexError: "malformed-output" });
  });

  it("a removed folder reports folderMissing and never spawns the driver", async () => {
    const dir = folder();
    const driver = fakeDriver();
    const { app } = build(driver, [dir]);
    rmSync(dir, { recursive: true, force: true });
    const res = await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) });
    // A removed folder can no longer be admitted (its realpath is gone) — either a refusal or folderMissing, never a spawn.
    expect([200, 403]).toContain(res.statusCode);
    if (res.statusCode === 200) expect(res.json()).toMatchObject({ folderMissing: true, index: null });
    expect(driver.status).not.toHaveBeenCalled();
  });
});

describe("FOLDER scope — init / sync / index jobs (5.2)", () => {
  for (const [kind, path] of [
    ["init", "/api/codegraph/init"],
    ["sync", "/api/codegraph/sync"],
    ["index", "/api/codegraph/index"],
  ] as const) {
    it(`POST ${path} → 202 running, the driver.${kind} runs for the cwd, and /status reports the job`, async () => {
      const dir = folder();
      const gate = deferred<DriverResult<void>>();
      const driver = fakeDriver({ [kind]: () => gate.promise } as never);
      const { app, registry } = build(driver, [dir]);
      const res = await app.inject({ method: "POST", url: q(path, dir) });
      expect(res.statusCode).toBe(202);
      expect(res.json()).toEqual({ status: "running", jobId: expect.stringMatching(/^codegraph-/), kind });
      expect(driver[kind]).toHaveBeenCalledWith(dir);

      const running = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
      expect(running).toMatchObject({ indexing: true, jobStatus: "running", jobKind: kind });

      gate.resolve(okVoid());
      await registry.get(dir); // settle microtasks
      await new Promise((r) => setTimeout(r, 10));
      const done = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
      expect(done).toMatchObject({ indexing: false, jobStatus: "idle" });
    });
  }

  it("a second init while one runs coalesces: still 202, the driver ran once", async () => {
    const dir = folder();
    const gate = deferred<DriverResult<void>>();
    const driver = fakeDriver({ init: () => gate.promise });
    const { app } = build(driver, [dir]);
    const a = await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
    const b = await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
    expect(a.statusCode).toBe(202);
    expect(b.statusCode).toBe(202);
    expect(b.json().jobId).toBe(a.json().jobId);
    expect(driver.init).toHaveBeenCalledTimes(1);
    gate.resolve(okVoid());
  });

  it("a failed job surfaces as jobStatus error + lastError machine code, never a 500", async () => {
    const dir = folder();
    const driver = fakeDriver({ index: async () => ({ kind: "error", code: "lock-held", reason: "locked by another process" }) });
    const { app } = build(driver, [dir]);
    expect((await app.inject({ method: "POST", url: q("/api/codegraph/index", dir) })).statusCode).toBe(202);
    await new Promise((r) => setTimeout(r, 20));
    const body = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(body).toMatchObject({ jobStatus: "error", lastError: "lock-held", lastErrorDetail: "locked by another process", indexing: false });
  });

  it("a busy job (live writer elsewhere) reports lastError busy and is NOT logged; a driver failure is not re-logged by the route (the driver's onFailure owns it) but a thrown job is", async () => {
    const dir = folder();
    const logged: string[] = [];
    const driver = fakeDriver({ init: async () => ({ kind: "error", code: "busy", reason: "CodeGraph is busy: another writer (pid 9) still holds the index lock.", pid: 9, holder: "short-lived" }), index: async () => ({ kind: "error", code: "exit-nonzero", reason: "boom" }), sync: async () => { throw new Error("kaboom"); } });
    const app = Fastify();
    apps.push(app);
    mountCodegraphRoutes(app, { driver, knownCwds: () => [dir], registry: new CodegraphJobRegistry(), logger: { error: (m) => logged.push(m) } });
    await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
    await new Promise((r) => setTimeout(r, 20));
    const body = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(body).toMatchObject({ jobStatus: "error", lastError: "busy" });
    expect(logged).toEqual([]);
    await app.inject({ method: "POST", url: q("/api/codegraph/index", dir) });
    await new Promise((r) => setTimeout(r, 20));
    expect(logged).toEqual([]); // driver writer failure: logged once by the driver's onFailure, never here
    await app.inject({ method: "POST", url: q("/api/codegraph/sync", dir) });
    await new Promise((r) => setTimeout(r, 20));
    expect(logged).toHaveLength(1);
  });

  it("no binary → 409 binary-unavailable and nothing is spawned (the blocker's server half)", async () => {
    const dir = folder();
    const driver = fakeDriver({ resolve: async () => UNRESOLVED });
    const { app } = build(driver, [dir]);
    for (const p of ["/api/codegraph/init", "/api/codegraph/sync", "/api/codegraph/index"]) {
      const res = await app.inject({ method: "POST", url: q(p, dir) });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "binary-unavailable" });
    }
    expect(driver.init).not.toHaveBeenCalled();
    expect(driver.sync).not.toHaveBeenCalled();
    expect(driver.index).not.toHaveBeenCalled();
  });
});
