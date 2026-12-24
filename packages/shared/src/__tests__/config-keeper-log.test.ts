/**
 * Log-retention settings: `keeperLog` limits and `serverLog.maxBytes`.
 * See change: harden-log-retention-and-meta-writes.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEEPER_LOG, DEFAULT_SERVER_LOG, loadConfig } from "../config.js";

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "cfg-klog-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

function load(json: unknown) {
  const dir = path.join(home, ".pi", "dashboard");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(json));
  return loadConfig();
}

const KEYS = ["retentionDays", "maxTotalBytes", "sweepIntervalMinutes"] as const;

describe("keeperLog retention settings", () => {
  it("has the documented defaults", () => {
    expect(load({}).keeperLog).toMatchObject({ retentionDays: 7, maxTotalBytes: 1024 ** 3, sweepIntervalMinutes: 60 });
  });

  it("reads configured values", () => {
    const keeperLog = { retentionDays: 2, maxTotalBytes: 5000, sweepIntervalMinutes: 15 };
    expect(load({ keeperLog }).keeperLog).toMatchObject(keeperLog);
  });

  it.each(KEYS)("preserves an explicit 0 for %s", (key) => {
    expect(load({ keeperLog: { [key]: 0 } }).keeperLog[key]).toBe(0);
  });

  it.each(KEYS)("falls back to the default for an invalid %s", (key) => {
    for (const bad of [-1, 1.5, "7", null, true]) {
      expect(load({ keeperLog: { [key]: bad } }).keeperLog[key]).toBe(DEFAULT_KEEPER_LOG[key]);
    }
  });
});

describe("serverLog.maxBytes", () => {
  it("defaults to 50 MiB, also for invalid values", () => {
    expect(load({}).serverLog.maxBytes).toBe(50 * 1024 * 1024);
    for (const bad of [-1, 1.5, "7", null]) {
      expect(load({ serverLog: { maxBytes: bad } }).serverLog.maxBytes).toBe(DEFAULT_SERVER_LOG.maxBytes);
    }
    expect(load({ serverLog: "x" }).serverLog.maxBytes).toBe(DEFAULT_SERVER_LOG.maxBytes);
  });

  it("reads a configured value and preserves an explicit 0", () => {
    expect(load({ serverLog: { maxBytes: 1234 } }).serverLog.maxBytes).toBe(1234);
    expect(load({ serverLog: { maxBytes: 0 } }).serverLog.maxBytes).toBe(0);
  });
});
