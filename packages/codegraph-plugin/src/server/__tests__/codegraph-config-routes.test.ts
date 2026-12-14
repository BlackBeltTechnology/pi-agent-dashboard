// @vitest-environment node
/**
 * Project-config routes (GET/PUT config, GET preset, POST scan) over a real Fastify instance + a FAKE driver.
 * See change: codegraph-project-config-wizard (test-plan #X14–X17, tasks 2.1, 2.6–2.9).
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DriverResult } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import type { GitProbeRunner } from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import { hasRouteTier, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { rank } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { mountCodegraphRoutes } from "../codegraph-routes.js";
import { CodegraphJobRegistry } from "../job-registry.js";
import { type FakeDriver, fakeDriver } from "./helpers/fake-driver.js";

const roots: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function folder(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cg-config-routes-")));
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

const q = (path: string, cwd?: string) => (cwd === undefined ? path : `${path}?cwd=${encodeURIComponent(cwd)}`);
const CONFIG = "/api/codegraph/config";
const PRESET = "/api/codegraph/config/preset";
const SCAN = "/api/codegraph/config/scan";
const okVoid = (): DriverResult<void> => ({ kind: "ok", value: undefined });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 10));

const ROUTES = [
  { name: "GET config", method: "GET", path: CONFIG, tier: "observe" },
  { name: "GET preset", method: "GET", path: PRESET, tier: "observe" },
  { name: "POST scan", method: "POST", path: SCAN, tier: "operate" },
  { name: "PUT config", method: "PUT", path: CONFIG, tier: "operate" },
] as const;

function writeLock(dir: string, file: string, body: unknown): void {
  mkdirSync(join(dir, ".codegraph"), { recursive: true });
  writeFileSync(join(dir, ".codegraph", file), typeof body === "string" ? body : JSON.stringify(body));
}

describe("route tiers (X14, X16)", () => {
  it.each(ROUTES)("$name is declared at $tier", ({ method, path, tier }) => {
    expect(hasRouteTier(method, path)).toBe(true);
    expect(routeTier(method, path)).toBe(tier);
  });

  it("an observe-only token is refused on POST scan and PUT config and allowed on both GETs", () => {
    const observe = rank("observe");
    const refused = ROUTES.filter((r) => rank(routeTier(r.method, r.path)) > observe).map((r) => r.name);
    expect(refused).toEqual(["POST scan", "PUT config"]);
  });
});

describe("cwd admission (X15)", () => {
  for (const r of ROUTES) {
    it(`${r.name}: missing cwd → 400, not admitted → 403, undecidable → 503; nothing is written or spawned`, async () => {
      const dir = folder();
      const driver = fakeDriver();
      const refusing = build(driver);
      const init = { method: r.method, payload: r.method === "GET" ? undefined : { exclude: ["a/"] } };
      expect((await refusing.app.inject({ ...init, url: r.path })).statusCode).toBe(400);
      const refused = await refusing.app.inject({ ...init, url: q(r.path, dir) });
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ error: "cwd-not-allowed" });
      const slow = build(driver, [], timeoutRunner);
      const undecided = await slow.app.inject({ ...init, url: q(r.path, dir) });
      expect(undecided.statusCode).toBe(503);
      expect(undecided.headers["retry-after"]).toBe("1");
      expect(() => readFileSync(join(dir, "codegraph.json"))).toThrow();
      expect(driver.init).not.toHaveBeenCalled();
    });
  }
});

describe("GET config", () => {
  it("no file → exists false with empty lists", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "GET", url: q(CONFIG, dir) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ exists: false, exclude: [], include: [], deprioritize: [] });
  });

  it("returns the three lists and none of the other keys", async () => {
    const dir = folder();
    writeFileSync(join(dir, "codegraph.json"), JSON.stringify({ exclude: ["a/"], webRoot: "web", extensions: { ".lua": "lua" } }));
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "GET", url: q(CONFIG, dir) });
    expect(res.json()).toEqual({ exists: true, exclude: ["a/"], include: [], deprioritize: [] });
  });

  it("a symlinked file → 422 symlink; invalid JSON → 422 invalid-json", async () => {
    const dir = folder();
    const target = join(dir, "real.json");
    writeFileSync(target, "{}");
    symlinkSync(target, join(dir, "codegraph.json"));
    const { app } = build(fakeDriver(), [dir]);
    const link = await app.inject({ method: "GET", url: q(CONFIG, dir) });
    expect(link.statusCode).toBe(422);
    expect(link.json()).toMatchObject({ error: "symlink" });

    const dir2 = folder();
    writeFileSync(join(dir2, "codegraph.json"), "{nope");
    const { app: app2 } = build(fakeDriver(), [dir2]);
    const bad = await app2.inject({ method: "GET", url: q(CONFIG, dir2) });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toMatchObject({ error: "invalid-json" });
  });
});

describe("GET config/preset", () => {
  it("resolves the preset from marker files (only folders that exist)", async () => {
    const dir = folder();
    writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\n");
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "GET", url: q(PRESET, dir) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: "monorepo", include: [] });
    expect(res.json().exclude).toBeInstanceOf(Array);
  });

  it("an empty folder gets the empty preset", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    expect((await app.inject({ method: "GET", url: q(PRESET, dir) })).json()).toMatchObject({ id: "empty", exclude: [], include: [], deprioritize: [] });
  });

  it("the preset body PUTs back unchanged (project-init Step 6c) and its `id`/`label` are not written", async () => {
    const dir = folder();
    mkdirSync(join(dir, "playwright-report"));
    writeFileSync(join(dir, "package.json"), "{}");
    const { app } = build(fakeDriver(), [dir]);
    const preset = (await app.inject({ method: "GET", url: q(PRESET, dir) })).json();
    expect(preset.exclude).toContain("playwright-report/");
    const put = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: preset });
    expect(put.statusCode).toBe(200);
    const written = JSON.parse(readFileSync(join(dir, "codegraph.json"), "utf8"));
    expect(written).toEqual({ exclude: preset.exclude, include: preset.include, deprioritize: preset.deprioritize });
  });
});

describe("POST config/scan", () => {
  it("counts files per folder and reflects the patterns; never writes", async () => {
    const dir = folder();
    mkdirSync(join(dir, "src"));
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "src", "a.ts"), "x");
    writeFileSync(join(dir, "src", "b.ts"), "x");
    writeFileSync(join(dir, "docs", "c.md"), "x");
    const { app } = build(fakeDriver(), [dir]);
    const all = await app.inject({ method: "POST", url: q(SCAN, dir), payload: {} });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toMatchObject({ truncated: false, total: 3 });
    expect(all.json().rows).toEqual(expect.arrayContaining([expect.objectContaining({ folder: "src", count: 2 })]));
    const without = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { exclude: ["docs/"] } });
    expect(without.json().total).toBe(2);
    expect(() => readFileSync(join(dir, "codegraph.json"))).toThrow();
  });

  it("a pattern escaping the root → 400 invalid; a non-list field → 400; a non-object body → 400", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    const escape = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { exclude: ["../outside/"] } });
    expect(escape.statusCode).toBe(400);
    expect(escape.json()).toMatchObject({ error: "invalid" });
    const nonList = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { exclude: "a" } });
    expect(nonList.statusCode).toBe(400);
    expect(nonList.json()).toMatchObject({ error: "invalid", issues: [{ field: "exclude" }] });
    const arr = await app.inject({ method: "POST", url: q(SCAN, dir), payload: [] });
    expect(arr.statusCode).toBe(400);
  });
});

describe("POST config/scan pattern bounds (B1)", () => {
  it("an over-cap list or an over-long pattern → 400 invalid naming the field", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    const many = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { exclude: Array.from({ length: 1001 }, (_, i) => `d${i}/`) } });
    expect(many.statusCode).toBe(400);
    expect(many.json()).toMatchObject({ error: "invalid", issues: [{ field: "exclude" }] });
    const long = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { include: ["a".repeat(501)] } });
    expect(long.statusCode).toBe(400);
    expect(long.json()).toMatchObject({ error: "invalid", issues: [{ field: "include" }] });
  });

  it("a pathological glob answers promptly (no backtracking)", async () => {
    const dir = folder();
    writeFileSync(join(dir, `${"a".repeat(40)}c`), "x");
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "POST", url: q(SCAN, dir), payload: { exclude: [`${"*a".repeat(25)}b`] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: 1 });
  }, 5_000); // the per-test timeout is the bound (no wall-clock assertion)
});

describe("PUT config", () => {
  it("creates codegraph.json at the repo root, answers saved/created, and starts NO job", async () => {
    const dir = folder();
    const driver = fakeDriver();
    const { app, registry } = build(driver, [dir]);
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["spike/"] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ saved: true, created: true, rebuildMustWait: false });
    expect(JSON.parse(readFileSync(join(dir, "codegraph.json"), "utf8"))).toEqual({ exclude: ["spike/"] });
    expect(registry.isRunning(dir)).toBe(false);
    expect(registry.get(dir)).toBeUndefined();
    for (const k of ["init", "sync", "index"] as const) expect(driver[k]).not.toHaveBeenCalled();
  });

  it("an existing file without `overwrite` → 409 exists, file unchanged; overwrite:true replaces it and keeps unknown keys", async () => {
    const dir = folder();
    const file = join(dir, "codegraph.json");
    writeFileSync(file, JSON.stringify({ exclude: ["old/"], webRoot: "web" }));
    const { app } = build(fakeDriver(), [dir]);
    const refused = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["new/"] } });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: "exists" });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ exclude: ["old/"], webRoot: "web" });

    const replaced = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["new/"], overwrite: true } });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json()).toMatchObject({ saved: true, created: false });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ exclude: ["new/"], webRoot: "web" });
  });

  it("only a literal `overwrite: true` counts (a truthy string does not)", async () => {
    const dir = folder();
    writeFileSync(join(dir, "codegraph.json"), "{}");
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"], overwrite: "true" } });
    expect(res.statusCode).toBe(409);
  });

  it("invalid lists → 400 naming the field, nothing written; an unknown key is refused by name", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    const empty = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: [""] } });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: "invalid", issues: [{ field: "exclude" }] });
    const unknown = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { webRoot: "x" } });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ error: "invalid", issues: [{ field: "webRoot" }] });
    const notObject = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: [1] });
    expect(notObject.statusCode).toBe(400);
    expect(() => readFileSync(join(dir, "codegraph.json"))).toThrow();
  });

  it("a symlinked codegraph.json → 422 symlink, nothing written through it", async () => {
    const dir = folder();
    const outside = folder();
    const target = join(outside, "victim.json");
    writeFileSync(target, "{}");
    symlinkSync(target, join(dir, "codegraph.json"));
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"], overwrite: true } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: "symlink" });
    expect(readFileSync(target, "utf8")).toBe("{}");
  });

  it("an existing file that is not valid JSON → 422 invalid-json even with overwrite", async () => {
    const dir = folder();
    writeFileSync(join(dir, "codegraph.json"), "{broken");
    const { app } = build(fakeDriver(), [dir]);
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"], overwrite: true } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: "invalid-json" });
  });

  it("X17: a live long-lived owner (writer.pid mode daemon) → config written, no job started, response says the rebuild must wait", async () => {
    const dir = folder();
    writeLock(dir, "writer.pid", { pid: process.pid, mode: "daemon", startedAt: Date.now() });
    const driver = fakeDriver();
    const { app, registry } = build(driver, [dir]);
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["spike/"] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ saved: true, created: true, rebuildMustWait: true, lockHolder: { pid: process.pid, kind: "long-lived" } });
    expect(JSON.parse(readFileSync(join(dir, "codegraph.json"), "utf8"))).toEqual({ exclude: ["spike/"] });
    expect(registry.get(dir)).toBeUndefined();
    for (const k of ["init", "sync", "index"] as const) expect(driver[k]).not.toHaveBeenCalled();
  });

  it("a live SHORT-lived holder (mode rebuild) is waited out by the job, so the rebuild need not wait; a dead daemon pid is stale", async () => {
    const dir = folder();
    writeLock(dir, "writer.pid", { pid: process.pid, mode: "rebuild", startedAt: Date.now() });
    const { app } = build(fakeDriver(), [dir]);
    const short = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"] } });
    expect(short.json()).toEqual({ saved: true, created: true, rebuildMustWait: false });

    const dir2 = folder();
    writeLock(dir2, "writer.pid", { pid: 2 ** 22 + 12345, mode: "daemon", startedAt: 1 });
    const { app: app2 } = build(fakeDriver(), [dir2]);
    const stale = await app2.inject({ method: "PUT", url: q(CONFIG, dir2), payload: { exclude: ["a/"] } });
    expect(stale.json()).toEqual({ saved: true, created: true, rebuildMustWait: false });
  });

  it("a removed folder cannot be written (admission or folder-missing, never a stray file)", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    rmSync(dir, { recursive: true, force: true });
    const res = await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"] } });
    expect([403, 409]).toContain(res.statusCode);
  });
});

describe("save during a running job (X13, route half)", () => {
  it("PUT then POST init while a sync runs → 202 queued; exactly one follow-up init runs after the sync", async () => {
    const dir = folder();
    const gate = deferred<DriverResult<void>>();
    let inits = 0;
    const driver = fakeDriver({
      sync: () => gate.promise,
      init: async () => {
        inits++;
        return okVoid();
      },
    });
    const { app, registry } = build(driver, [dir]);
    expect((await app.inject({ method: "POST", url: q("/api/codegraph/sync", dir) })).statusCode).toBe(202);

    for (let i = 0; i < 2; i++) {
      expect((await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: [`save${i}/`], overwrite: true } })).statusCode).toBe(200);
      const ack = await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
      expect(ack.statusCode).toBe(202);
      expect(ack.json()).toMatchObject({ status: "running", kind: "init", queued: true });
    }
    expect(registry.hasFollowUp(dir)).toBe(true);
    expect(inits).toBe(0); // PUT never started a job; the follow-up waits for the sync

    gate.resolve(okVoid());
    await tick();
    expect(inits).toBe(1);
    expect(driver.sync).toHaveBeenCalledTimes(1);
    expect(registry.isRunning(dir)).toBe(false);
  });

  it("without a save, POST init while a job runs still coalesces (no follow-up)", async () => {
    const dir = folder();
    const gate = deferred<DriverResult<void>>();
    const driver = fakeDriver({ sync: () => gate.promise });
    const { app, registry } = build(driver, [dir]);
    await app.inject({ method: "POST", url: q("/api/codegraph/sync", dir) });
    const ack = await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
    expect(ack.statusCode).toBe(202);
    expect(ack.json()).not.toHaveProperty("queued");
    expect(registry.hasFollowUp(dir)).toBe(false);
    gate.resolve(okVoid());
    await tick();
    expect(driver.init).not.toHaveBeenCalled();
  });

  it("a PUT with no job running leaves no flag: a later POST init starts a normal init job", async () => {
    const dir = folder();
    const driver = fakeDriver();
    const { app } = build(driver, [dir]);
    await app.inject({ method: "PUT", url: q(CONFIG, dir), payload: { exclude: ["a/"] } });
    const ack = await app.inject({ method: "POST", url: q("/api/codegraph/init", dir) });
    expect(ack.statusCode).toBe(202);
    expect(ack.json()).not.toHaveProperty("queued");
    await tick();
    expect(driver.init).toHaveBeenCalledTimes(1);
  });
});

describe("GET status carries hasConfig and the live lock holder", () => {
  it("hasConfig follows codegraph.json; lockHolder appears only for a LIVE holder", async () => {
    const dir = folder();
    const { app } = build(fakeDriver(), [dir]);
    const none = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(none.hasConfig).toBe(false);
    expect(none).not.toHaveProperty("lockHolder");

    writeFileSync(join(dir, "codegraph.json"), "{}");
    writeLock(dir, "writer.pid", { pid: process.pid, mode: "daemon", startedAt: 1 });
    const held = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(held).toMatchObject({ hasConfig: true, lockHolder: { pid: process.pid, kind: "long-lived" } });

    writeLock(dir, "writer.pid", { pid: 2 ** 22 + 12345, mode: "daemon", startedAt: 1 });
    const stale = (await app.inject({ method: "GET", url: q("/api/codegraph/status", dir) })).json();
    expect(stale).not.toHaveProperty("lockHolder");
  });
});
