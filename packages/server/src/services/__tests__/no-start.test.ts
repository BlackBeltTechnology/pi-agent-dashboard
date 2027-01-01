/**
 * No-start `ensure`: attach to a running service, never start one
 * (test-plan #E9–#E12). See change: add-app-bar-status-slot (D8).
 */
import fs from "node:fs";
import type { ServiceDefinition } from "@blackbelt-technology/pi-dashboard-shared/services/schema.js";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, FakeClock, FakeDriver, makeManager, ociDef, tmpRoot, writeDefinitions } from "./helpers.js";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

function setup() {
  const r = tmpRoot("svc-ns-");
  roots.push(r);
  writeDefinitions(r, [ociDef()]);
  const clock = new FakeClock();
  const driver = new FakeDriver("oci:docker", clock.sleep);
  return { ...makeManager(r, { drivers: { "oci:docker": driver }, clock }), driver };
}

const running = (driver: FakeDriver) => ({
  kind: "running" as const,
  instance: { driver: driver.name, startedBy: "external" as const, endpoints: { ...driver.endpoints }, pid: 77 },
});

describe("#E9 no-start result when nothing new is started", () => {
  it("never started → stopped, no lease, no reason", async () => {
    const { manager, driver } = setup();
    const p = await manager.ensure("docling", { noStart: true });
    expect(p).toMatchObject({ id: "docling", state: "stopped" });
    expect(p.leaseId).toBeUndefined();
    expect(p.reason).toBeUndefined();
    expect(driver.calls.start).toBe(0);
  });

  it("idle, but the instance is gone → stopped", async () => {
    const { manager, driver, probeOk } = setup();
    const first = await manager.ensure("docling");
    manager.release("docling", first.leaseId as string);
    await manager.tick();
    expect((await manager.status("docling")).state).toBe("idle");
    probeOk.value = false;
    driver.alive = false;
    expect((await manager.ensure("docling", { noStart: true })).state).toBe("stopped");
    expect(driver.calls.start).toBe(1); // the first, default ensure
  });

  it("failed with its retry in the future → failed, reason kept", async () => {
    const { manager, driver } = setup();
    driver.startError = new Error("boom");
    await manager.ensure("docling");
    const p = await manager.ensure("docling", { noStart: true });
    expect(p.state).toBe("failed");
    expect(p.hint).toContain("boom");
    expect(p.retryAt).toBeDefined();
    expect(driver.calls.start).toBe(1);
  });

  it("unavailable → unavailable, reason kept", async () => {
    const { manager, driver } = setup();
    driver.presenceResult = { ok: false, reason: "image-absent", hint: "pull it" };
    await manager.ensure("docling");
    expect(await manager.ensure("docling", { noStart: true })).toMatchObject({ state: "unavailable", reason: "image-absent" });
    expect(driver.calls.start).toBe(0);
  });

  it("a healthy known instance → healthy with a lease; a blocked one → blocked without", async () => {
    const { manager, driver, probeOk } = setup();
    await manager.ensure("docling");
    const ok = await manager.ensure("docling", { noStart: true });
    expect(ok.state).toBe("healthy");
    expect(ok.leaseId).toBeDefined();
    probeOk.value = false;
    const blocked = await manager.ensure("docling", { noStart: true });
    expect(blocked.state).toBe("blocked");
    expect(blocked.leaseId).toBeUndefined();
    expect(driver.calls.start).toBe(1);
  });
});

describe("#E10 no-start adopts a running instance the manager does not know", () => {
  it("stored state stopped → healthy with a lease", async () => {
    const { manager, driver, logs } = setup();
    driver.adoptResult = running(driver);
    const p = await manager.ensure("docling", { noStart: true });
    expect(p.state).toBe("healthy");
    expect(p.leaseId).toBeDefined();
    expect(driver.calls.start).toBe(0);
    expect(logs.some((l) => l.includes("illegal"))).toBe(false);
  });

  it("failed, retry 300 s ahead → healthy, and the backoff is cleared", async () => {
    const { manager, driver, clock, logs } = setup();
    driver.startError = new Error("boom");
    for (let i = 0; i < 7; i++) {
      await manager.ensure("docling");
      clock.advance(300_000);
    }
    const failed = await manager.ensure("docling");
    expect(Date.parse(failed.retryAt as string) - clock.now()).toBe(300_000);
    const starts = driver.calls.start;
    driver.adoptResult = running(driver);
    expect((await manager.ensure("docling", { noStart: true })).state).toBe("healthy");
    expect(driver.calls.start).toBe(starts);
    expect(logs.some((l) => l.includes("illegal"))).toBe(false);
  });
});

describe("#E11 a start in progress is answered at once", () => {
  it("no-start ensure and status say starting before the start is released", async () => {
    const { manager, driver } = setup();
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    const held = new Promise<void>((r) => (release = r));
    const start = driver.start.bind(driver);
    driver.start = async (def, ctx) => {
      entered();
      await held;
      return start(def, ctx);
    };
    const pending = manager.ensure("docling");
    await started;
    // Both settle while the start is still held: the release below is what ends it.
    expect((await manager.ensure("docling", { noStart: true })).state).toBe("starting");
    expect((await manager.status("docling")).state).toBe("starting");
    release();
    expect((await pending).state).toBe("healthy");
  });
});

describe("#E12 the default is unchanged", () => {
  it("ensure without the flag starts a stopped service and never answers stopped", async () => {
    const { manager, driver } = setup();
    expect((await manager.ensure("docling")).state).toBe("healthy");
    expect(driver.calls.start).toBe(1);
  });

  it("the route starts unless `noStart` is exactly true", async () => {
    const { manager, driver } = setup();
    const app = await buildApp(manager);
    const post = (payload: object) => app.inject({ method: "POST", url: "/api/services/docling/ensure", payload });
    expect((await post({ noStart: true })).json().data).toMatchObject({ state: "stopped" });
    expect(driver.calls.start).toBe(0);
    expect((await post({ noStart: "true" })).json().data).toMatchObject({ state: "healthy" });
    expect(driver.calls.start).toBe(1);
    await app.close();
  });

  it("an external service that does not answer: stopped with the flag, runtime-unreachable without", async () => {
    const r = tmpRoot("svc-ns-ext-");
    roots.push(r);
    const def = {
      id: "obs",
      mode: "external",
      endpoints: { ws: "ws://10.0.0.9:4455" },
      health: { kind: "ws-first-message", endpoint: "ws" },
      origin: "user",
    } as unknown as ServiceDefinition;
    writeDefinitions(r, [def]);
    const h = makeManager(r);
    h.probeOk.value = false;
    expect((await h.manager.ensure("obs", { noStart: true })).state).toBe("stopped");
    expect(await h.manager.ensure("obs")).toMatchObject({ state: "unavailable", reason: "runtime-unreachable" });
  });
});
