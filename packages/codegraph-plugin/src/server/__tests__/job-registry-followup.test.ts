// @vitest-environment node
/**
 * Follow-up job queue: a config save during an in-flight job queues exactly ONE follow-up `init` (the in-flight
 * job read the old config; coalescing onto it would drop the rebuild).
 * See change: codegraph-project-config-wizard (test-plan #X13, tasks 2.2a, 2.5).
 */
import type { DriverResult } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { describe, expect, it } from "vitest";
import { CodegraphJobRegistry, type JobState } from "../job-registry.js";

const ok = (): DriverResult<void> => ({ kind: "ok", value: undefined });
const fail = (): DriverResult<void> => ({ kind: "error", code: "exit-nonzero", reason: "boom" });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("CodegraphJobRegistry follow-up queue (X13)", () => {
  it("sync in flight, two saves → exactly one follow-up init runs after the sync", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    const sync = reg.start("/a", "sync", () => gate.promise);
    let inits = 0;
    const init = () => {
      inits++;
      return Promise.resolve(ok());
    };

    expect(reg.queueFollowUp("/a", "init", init)).toBe("queued");
    expect(reg.queueFollowUp("/a", "init", init)).toBe("already-queued");
    expect(reg.hasFollowUp("/a")).toBe(true);
    expect(inits).toBe(0); // nothing starts while the sync runs

    gate.resolve(ok());
    await sync.promise;
    await tick();
    expect(inits).toBe(1);
    expect(reg.hasFollowUp("/a")).toBe(false);
    expect(reg.get("/a")).toMatchObject({ kind: "init", status: "done" });
    expect(reg.isRunning("/a")).toBe(false);
  });

  it("the follow-up runs even when the in-flight job failed, and reports its own outcome", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    const first = reg.start("/a", "sync", () => gate.promise);
    const settled: JobState[] = [];
    reg.queueFollowUp("/a", "init", async () => fail(), (s) => settled.push(s));
    gate.resolve(fail());
    await first.promise;
    await tick();
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ kind: "init", status: "error", error: "exit-nonzero" });
  });

  it("the follow-up is running synchronously when the first job settles (no idle gap for a status poll)", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    const second = deferred<DriverResult<void>>();
    const first = reg.start("/a", "sync", () => gate.promise);
    reg.queueFollowUp("/a", "init", () => second.promise);
    gate.resolve(ok());
    await first.promise;
    expect(reg.isRunning("/a")).toBe(true);
    expect(reg.get("/a")?.kind).toBe("init");
    second.resolve(ok());
    await tick();
    expect(reg.isRunning("/a")).toBe(false);
  });

  it("nothing running → not-running (the caller starts the job itself); no follow-up is stored", () => {
    const reg = new CodegraphJobRegistry();
    expect(reg.queueFollowUp("/a", "init", async () => ok())).toBe("not-running");
    expect(reg.hasFollowUp("/a")).toBe(false);
  });

  it("follow-ups are per cwd", async () => {
    const reg = new CodegraphJobRegistry();
    const a = deferred<DriverResult<void>>();
    const b = deferred<DriverResult<void>>();
    const ra = reg.start("/a", "sync", () => a.promise);
    const rb = reg.start("/b", "sync", () => b.promise);
    let ran = "";
    reg.queueFollowUp("/a", "init", async () => {
      ran += "a";
      return ok();
    });
    b.resolve(ok());
    await rb.promise;
    await tick();
    expect(ran).toBe("");
    a.resolve(ok());
    await ra.promise;
    await tick();
    expect(ran).toBe("a");
  });

  it("config-saved flag: set only while a job runs, taken once, cleared when the job settles", async () => {
    const reg = new CodegraphJobRegistry();
    reg.noteConfigSaved("/a"); // nothing running: no flag
    expect(reg.takeConfigSaved("/a")).toBe(false);

    const gate = deferred<DriverResult<void>>();
    const first = reg.start("/a", "sync", () => gate.promise);
    reg.noteConfigSaved("/a");
    reg.noteConfigSaved("/a");
    expect(reg.takeConfigSaved("/a")).toBe(true);
    expect(reg.takeConfigSaved("/a")).toBe(false);

    reg.noteConfigSaved("/a");
    gate.resolve(ok());
    await first.promise;
    expect(reg.takeConfigSaved("/a")).toBe(false);
  });
});

describe("CodegraphJobRegistry cwd key normalisation", () => {
  it("a trailing-slash cwd and the bare cwd address the same job, follow-up and config-saved flag", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    const first = reg.start("/repo", "sync", () => gate.promise);
    expect(reg.isRunning("/repo/")).toBe(true);
    expect(reg.start("/repo/", "init", async () => ok()).coalesced).toBe(true);
    reg.noteConfigSaved("/repo/"); // PUT config?cwd=/repo/
    let inits = 0;
    expect(
      reg.queueFollowUp("/repo/", "init", async () => {
        inits++;
        return ok();
      }),
    ).toBe("queued");
    expect(reg.hasFollowUp("/repo")).toBe(true);
    expect(reg.takeConfigSaved("/repo")).toBe(true); // POST init?cwd=/repo
    reg.noteConfigSaved("/repo/");
    gate.resolve(ok());
    await first.promise;
    await tick();
    expect(inits).toBe(1);
    expect(reg.get("/repo/")).toMatchObject({ kind: "init", status: "done" });
    expect(reg.statusFor("/repo/")).toBe("idle");
    expect(reg.takeConfigSaved("/repo")).toBe(false); // cleared on settle under either spelling
  });
});
