// @vitest-environment node
/**
 * CodegraphJobRegistry lifecycle (task 5.2): running → done / error, coalescing per cwd,
 * last-error retention, a throwing job recorded not propagated.
 * See change: add-codegraph-code-plane.
 */
import type { DriverResult } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { describe, expect, it } from "vitest";
import { CodegraphJobRegistry } from "../job-registry.js";

const ok = (): DriverResult<void> => ({ kind: "ok", value: undefined });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("CodegraphJobRegistry", () => {
  it("is running synchronously after start, then done", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    const { coalesced, promise } = reg.start("/a", "init", () => gate.promise);
    expect(coalesced).toBe(false);
    expect(reg.isRunning("/a")).toBe(true);
    expect(reg.statusFor("/a")).toBe("running");
    expect(reg.jobId("/a")).toMatch(/^codegraph-\d+$/);
    gate.resolve(ok());
    const state = await promise;
    expect(state).toMatchObject({ kind: "init", status: "done" });
    expect(reg.isRunning("/a")).toBe(false);
    expect(reg.statusFor("/a")).toBe("idle");
    expect(reg.jobId("/a")).toBeUndefined();
  });

  it("coalesces a second start for the same cwd onto the running job", async () => {
    const reg = new CodegraphJobRegistry();
    const gate = deferred<DriverResult<void>>();
    let runs = 0;
    const first = reg.start("/a", "init", () => {
      runs++;
      return gate.promise;
    });
    const second = reg.start("/a", "sync", () => {
      runs++;
      return gate.promise;
    });
    expect(second.coalesced).toBe(true);
    expect(second.promise).toBe(first.promise);
    gate.resolve(ok());
    await first.promise;
    expect(runs).toBe(1);
  });

  it("different cwds run independently", async () => {
    const reg = new CodegraphJobRegistry();
    const a = deferred<DriverResult<void>>();
    const b = deferred<DriverResult<void>>();
    reg.start("/a", "init", () => a.promise);
    const second = reg.start("/b", "index", () => b.promise);
    expect(second.coalesced).toBe(false);
    expect(reg.isRunning("/a") && reg.isRunning("/b")).toBe(true);
    a.resolve(ok());
    b.resolve(ok());
    await second.promise;
  });

  it("a driver error becomes status error with the machine code + detail; a later success clears it", async () => {
    const reg = new CodegraphJobRegistry();
    const failed = await reg.start("/a", "sync", async () => ({ kind: "error", code: "lock-held", reason: "locked by another process" })).promise;
    expect(failed).toMatchObject({ status: "error", error: "lock-held", detail: "locked by another process" });
    expect(reg.statusFor("/a")).toBe("error");
    expect(reg.get("/a")?.error).toBe("lock-held");
    await reg.start("/a", "sync", async () => ok()).promise;
    expect(reg.statusFor("/a")).toBe("idle");
  });

  it("unavailable maps to binary-unavailable", async () => {
    const reg = new CodegraphJobRegistry();
    const s = await reg.start("/a", "init", async () => ({ kind: "unavailable", reason: "no binary", installHint: "install it" })).promise;
    expect(s).toMatchObject({ status: "error", error: "binary-unavailable" });
  });

  it("a throwing job is recorded as job-failed, never rejects", async () => {
    const reg = new CodegraphJobRegistry();
    const s = await reg.start("/a", "index", async () => {
      throw new Error("boom");
    }).promise;
    expect(s).toMatchObject({ status: "error", error: "job-failed", detail: "boom" });
    expect(reg.isRunning("/a")).toBe(false);
  });

  it("truncates a long driver detail", async () => {
    const reg = new CodegraphJobRegistry();
    const s = await reg.start("/a", "init", async () => ({ kind: "error", code: "exit-nonzero", reason: "x".repeat(2000) })).promise;
    expect(s.detail?.length).toBe(500);
  });
});
