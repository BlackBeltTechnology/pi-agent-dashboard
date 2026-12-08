// Part of the pi-blackhole fork; not upstream code.
/**
 * B8 / test-plan #E29: the plain config loader keeps upstream 0.5.20's sources,
 * precedence (env > project > global > default) and defaults, and never writes.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __setTestConfigDir, loadUnifiedConfig } from "../core/unified-config.js";

const ENV = "PI_BLACKHOLE_OBSERVE_AFTER_TOKENS";
const ENV_KEYS = [ENV, "PI_BLACKHOLE_SUBAGENT_MEMORY", "PI_BLACKHOLE_SESSION_FALLBACK"];

let root: string;
let globalDir: string;
let cwd: string;

function snapshot(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

const writeGlobal = (data: object): void => {
  mkdirSync(join(globalDir, "pi-blackhole"), { recursive: true });
  writeFileSync(join(globalDir, "pi-blackhole", "pi-blackhole-config.json"), JSON.stringify(data));
};
const writeProject = (data: object): void => {
  mkdirSync(join(cwd, ".pi"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "pi-blackhole-config.json"), JSON.stringify(data));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bh-config-compat-"));
  globalDir = join(root, "agent");
  cwd = join(root, "project");
  mkdirSync(globalDir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  __setTestConfigDir(globalDir);
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(() => {
  __setTestConfigDir(undefined);
  for (const k of ENV_KEYS) delete process.env[k];
  rmSync(root, { recursive: true, force: true });
});

describe("observeAfterTokens precedence (env > project > global > default)", () => {
  it("default when nothing is set", async () => {
    const { DEFAULTS } = await import("../core/unified-config.js");
    expect(loadUnifiedConfig(cwd).observeAfterTokens).toBe(DEFAULTS.observeAfterTokens);
  });

  it("global file", () => {
    writeGlobal({ observeAfterTokens: 11_111 });
    expect(loadUnifiedConfig(cwd).observeAfterTokens).toBe(11_111);
  });

  it("project file", () => {
    writeProject({ observeAfterTokens: 22_222 });
    expect(loadUnifiedConfig(cwd).observeAfterTokens).toBe(22_222);
  });

  it("project over global", () => {
    writeGlobal({ observeAfterTokens: 11_111 });
    writeProject({ observeAfterTokens: 22_222 });
    expect(loadUnifiedConfig(cwd).observeAfterTokens).toBe(22_222);
  });

  it("env over project and global", () => {
    writeGlobal({ observeAfterTokens: 11_111 });
    writeProject({ observeAfterTokens: 22_222 });
    process.env[ENV] = "33333";
    expect(loadUnifiedConfig(cwd).observeAfterTokens).toBe(33_333);
  });
});

describe("0.5.20 defaults without file or env", () => {
  it("subagentMemory is off and sessionFallback is false", () => {
    const cfg = loadUnifiedConfig(cwd);
    expect(cfg.subagentMemory).toBe("off");
    expect(cfg.sessionFallback).toBe(false);
  });

  it("PI_BLACKHOLE_SUBAGENT_MEMORY overrides the default", () => {
    process.env.PI_BLACKHOLE_SUBAGENT_MEMORY = "inherit";
    expect(loadUnifiedConfig(cwd).subagentMemory).toBe("inherit");
  });
});

describe("the loader never writes", () => {
  it("leaves the agent dir and the project dir untouched in every scenario", () => {
    const before = [snapshot(globalDir), snapshot(cwd)];
    loadUnifiedConfig(cwd);
    process.env[ENV] = "44444";
    loadUnifiedConfig(cwd);
    expect([snapshot(globalDir), snapshot(cwd)]).toEqual(before);

    writeGlobal({ observeAfterTokens: 11_111, passive: true });
    writeProject({ observeAfterTokens: 22_222 });
    const withFiles = [snapshot(globalDir), snapshot(cwd)];
    loadUnifiedConfig(cwd);
    expect([snapshot(globalDir), snapshot(cwd)]).toEqual(withFiles);
  });

  it("does not export the upstream writers", async () => {
    const mod = (await import("../core/unified-config.js")) as Record<string, unknown>;
    expect(mod.saveUnifiedConfig).toBeUndefined();
    expect(mod.saveUnifiedConfigScoped).toBeUndefined();
    expect(mod.scaffoldConfig).toBeUndefined();
  });
});
