/**
 * Failed `.meta.json` writes are retained and retried, never lost or thrown
 * from a timer. See change: harden-log-retention-and-meta-writes (D1).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSessionMeta, type SessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { createMetaPersistence } from "../persistence/meta-persistence.js";

const enospc = () => Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });

describe("meta-persistence — failed writes", () => {
  let tmpDir: string;
  /** Session files whose writes currently fail. */
  let failing: Set<string>;
  let attempts: number[];
  let log: { warn: Mock<Console["warn"]>; info: Mock<Console["info"]> };

  beforeEach(() => {
    vi.useFakeTimers();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "meta-retry-"));
    failing = new Set();
    attempts = [];
    log = { warn: vi.fn(), info: vi.fn() };
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const file = (name: string) => path.join(tmpDir, `${name}.jsonl`);
  const create = () =>
    createMetaPersistence({
      log,
      writeMeta: (sf: string, meta: SessionMeta) => {
        attempts.push(Date.now());
        if (failing.has(sf)) throw enospc();
        writeSessionMeta(sf, meta);
      },
    });
  const gaps = () => attempts.slice(1).map((t, i) => t - attempts[i]);

  it("retains the state after ENOSPC and writes it once space returns", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard", cost: 1 });
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    expect(readSessionMeta(sf)).toBeUndefined();

    failing.delete(sf);
    vi.advanceTimersByTime(1000);
    expect(readSessionMeta(sf)?.cost).toBe(1);
    vi.advanceTimersByTime(300_000);
    expect(attempts).toHaveLength(2); // success ends the retry
    mp.dispose();
  });

  it("doubles the delay and caps it at 60 s", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard" });
    vi.advanceTimersByTime(1000 + 63_000 + 180_000);
    expect(gaps()).toEqual([1000, 2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000, 60_000]);
    mp.dispose();
  });

  it("save() during backoff replaces the snapshot without shortening the delay", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard", cost: 1 });
    vi.advanceTimersByTime(1000 + 1000 + 2000); // three failures, next in 4 s
    failing.delete(sf);
    mp.save(sf, { source: "dashboard", cost: 2 });
    vi.advanceTimersByTime(3999);
    expect(attempts).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(readSessionMeta(sf)?.cost).toBe(2);
    mp.dispose();
  });

  it("a failed liveness write does not throw and survives a later save()", () => {
    const mp = create();
    const sf = file("a");
    writeSessionMeta(sf, { source: "dashboard", live: true, liveEpoch: 1 });
    failing.add(sf);
    expect(() => mp.setLiveness(sf, { live: false, liveEpoch: 7, closedReason: "manual", endedAt: 42 })).not.toThrow();
    mp.save(sf, { source: "dashboard", cost: 3, endedAt: 42 });
    failing.delete(sf);
    vi.advanceTimersByTime(1000);
    expect(readSessionMeta(sf)).toMatchObject({ live: false, liveEpoch: 7, closedReason: "manual", endedAt: 42, cost: 3 });
    mp.dispose();
  });

  it("a retried liveness write clears omitted fields and keeps a sidecar merge made meanwhile", () => {
    const mp = create();
    const sf = file("a");
    writeSessionMeta(sf, { source: "dashboard", live: false, closedReason: "manual" });
    failing.add(sf);
    mp.setLiveness(sf, { live: true, liveEpoch: 9 });
    mp.setProcessDrawerCollapsed(sf, true);
    failing.delete(sf);
    vi.advanceTimersByTime(1000);
    const meta = readSessionMeta(sf);
    expect(meta).toMatchObject({ live: true, liveEpoch: 9, processDrawerCollapsed: true });
    expect(meta?.closedReason).toBeUndefined();
    mp.dispose();
  });

  it("a session resumed while its close was unwritten does not keep the old end time", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.setLiveness(sf, { live: false, liveEpoch: 1, closedReason: "manual", endedAt: 42 });
    mp.save(sf, { source: "dashboard" }); // resumed: the snapshot has no end time
    mp.setLiveness(sf, { live: true, liveEpoch: 2 });
    failing.delete(sf);
    vi.advanceTimersByTime(1000);
    expect(readSessionMeta(sf)).toEqual({ source: "dashboard", live: true, liveEpoch: 2 });
    mp.dispose();
  });

  it("setLiveness during backoff does not shorten the delay", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard" });
    vi.advanceTimersByTime(2000); // two failures, next in 2 s
    mp.setLiveness(sf, { live: false });
    expect(attempts).toHaveLength(2);
    mp.dispose();
  });

  it("flushAll continues past a failure and logs how many are unwritten", () => {
    const mp = create();
    failing.add(file("a"));
    mp.save(file("a"), { source: "dashboard", cost: 1 });
    mp.save(file("b"), { source: "dashboard", cost: 2 });
    expect(() => mp.flushAll()).not.toThrow();
    expect(readSessionMeta(file("b"))?.cost).toBe(2);
    expect(log.warn.mock.calls.map(([m]) => m)).toContainEqual(expect.stringMatching(/1 .*unwritten/));
    mp.dispose();
  });

  it("flush rethrows, keeps the state and retries it", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard", cost: 5 });
    expect(() => mp.flush(sf)).toThrow(/ENOSPC/);
    failing.delete(sf);
    vi.advanceTimersByTime(1000);
    expect(readSessionMeta(sf)?.cost).toBe(5);
    mp.dispose();
  });

  it("logs one failure line and one recovery line per episode", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard" });
    vi.advanceTimersByTime(200_000);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.info).not.toHaveBeenCalled();
    failing.delete(sf);
    vi.advanceTimersByTime(60_000);
    mp.save(sf, { source: "dashboard" });
    vi.advanceTimersByTime(1000);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledTimes(1);
    mp.dispose();
  });

  it("dispose stops retries", () => {
    const mp = create();
    const sf = file("a");
    failing.add(sf);
    mp.save(sf, { source: "dashboard" });
    vi.advanceTimersByTime(1000);
    mp.dispose();
    vi.advanceTimersByTime(300_000);
    expect(attempts).toHaveLength(1);
  });
});
