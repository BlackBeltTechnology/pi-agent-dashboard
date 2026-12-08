// Forked from pi-blackhole v0.5.20 tests/append-config.test.ts (MIT, © 2026 k0valik).

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const testDir = join(tmpdir(), `pi-blackhole-append-config-${Date.now()}`);
const writeConfig = (data: unknown) => {
  const dir = join(testDir, "pi-blackhole");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "pi-blackhole-config.json"), JSON.stringify(data, null, 2));
};

beforeEach(() => {
  process.env.PI_CODING_AGENT_DIR = testDir;
  mkdirSync(testDir, { recursive: true });
});
afterEach(() => {
  delete process.env.PI_BLACKHOLE_COMPACTION_SUMMARY_MODE;
  delete process.env.PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS;
  delete process.env.PI_CODING_AGENT_DIR;
  rmSync(testDir, { recursive: true, force: true });
});

describe("compactionSummaryMode configuration", () => {
  it("defaults to default", async () => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    expect(loadUnifiedConfig(testDir).compactionSummaryMode).toBe("default");
  });

  it("accepts append from the unified config", async () => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    writeConfig({ compactionSummaryMode: "append" });
    expect(loadUnifiedConfig(testDir).compactionSummaryMode).toBe("append");
  });

  it("ignores an invalid file value and keeps the default", async () => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    writeConfig({ compactionSummaryMode: "unsafe" });
    expect(loadUnifiedConfig(testDir).compactionSummaryMode).toBe("default");
  });

  it("lets the environment override the file", async () => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    writeConfig({ compactionSummaryMode: "default" });
    process.env.PI_BLACKHOLE_COMPACTION_SUMMARY_MODE = "append";
    expect(loadUnifiedConfig(testDir).compactionSummaryMode).toBe("append");
  });

  it("ignores an invalid environment value", async () => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    writeConfig({ compactionSummaryMode: "append" });
    process.env.PI_BLACKHOLE_COMPACTION_SUMMARY_MODE = "unsafe";
    expect(loadUnifiedConfig(testDir).compactionSummaryMode).toBe("append");
  });
});

describe("reflection output configuration", () => {
  it.each([undefined, 12000, 0, -1, 1.5, "8000", null])(
    "runtime resolves file value %s without rewriting cadence",
    async (value) => {
      const { loadUnifiedConfig } = await import("../core/unified-config.js");
      writeConfig({
        reflectionsPoolMaxTokens: value,
        compactAfterTokens: 168000,
        custom: "keep",
      });
      const path = join(testDir, "pi-blackhole", "pi-blackhole-config.json");
      const before = readFileSync(path, "utf8");
      const expected = value === 12000 || value === 0 ? value : 8000;
      expect(loadUnifiedConfig(testDir).reflectionsPoolMaxTokens).toBe(expected);
      expect(loadUnifiedConfig(testDir).compactAfterTokens).toBe(168000);
      expect(readFileSync(path, "utf8")).toBe(before);
    },
  );

  // Ported: upstream also read through the modal loader and covered the scoped
  // save writer; both were dropped (design B2/B8).
  it("project then env win over the global file", async () => {
    const { loadUnifiedConfig, DEFAULTS } = await import("../core/unified-config.js");
    writeConfig({ reflectionsPoolMaxTokens: 9000, compactAfterTokens: 168000 });
    mkdirSync(join(testDir, ".pi"), { recursive: true });
    writeFileSync(
      join(testDir, ".pi/pi-blackhole-config.json"),
      JSON.stringify({ reflectionsPoolMaxTokens: 11000, custom: "keep" }),
    );
    const readBoth = () => [loadUnifiedConfig(testDir)];
    for (const cfg of readBoth()) expect(cfg.reflectionsPoolMaxTokens).toBe(11000);
    process.env.PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS = "13000";
    for (const cfg of readBoth()) expect(cfg.reflectionsPoolMaxTokens).toBe(13000);
    for (const invalid of ["-1", "1.5", "Infinity", "invalid"]) {
      process.env.PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS = invalid;
      for (const cfg of readBoth()) expect(cfg.reflectionsPoolMaxTokens).toBe(11000);
    }
    process.env.PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS = "0";
    for (const cfg of readBoth()) expect(cfg.reflectionsPoolMaxTokens).toBe(0);
    delete process.env.PI_BLACKHOLE_REFLECTIONS_POOL_MAX_TOKENS;
    for (const cfg of readBoth()) expect(cfg.reflectionsPoolMaxTokens).toBe(11000);
    expect(loadUnifiedConfig(testDir).compactAfterTokens).toBe(168000);
    expect(DEFAULTS.compactAfterTokens).toBeUndefined();
    expect(DEFAULTS.compactAfterPreset).toBe("default");
  });
});

describe("tailBehavior opt-in", () => {
  it.each([undefined, "invalid", "unobserved"])(
    "loads %s without changing defaults",
    async (value) => {
      const { loadUnifiedConfig } = await import("../core/unified-config.js");
      writeConfig({ tailBehavior: value });
      const expected = value === "unobserved" ? "unobserved" : "minimal";
      expect(loadUnifiedConfig(testDir).tailBehavior).toBe(expected);
    },
  );
});

describe("contextPressureFallback opt-in", () => {
  it.each([undefined, "invalid", "vcc"])("loads %s without changing defaults", async (value) => {
    const { loadUnifiedConfig } = await import("../core/unified-config.js");
    writeConfig({ contextPressureFallback: value });
    const expected = value === "vcc" ? "vcc" : "off";
    expect(loadUnifiedConfig(testDir).contextPressureFallback).toBe(expected);
  });
});
