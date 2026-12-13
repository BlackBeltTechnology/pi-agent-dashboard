/**
 * Consolidated config satellite tests (merged from 20 files to eliminate per-file fork startup overhead).
 */
import { DEFAULT_EDITOR_CONFIG, DEFAULT_KEEPER_LOG, DEFAULT_MEMORY_LIMITS, DEFAULT_OPENSPEC_POLL, DEFAULT_QUESTIONS, DEFAULT_SERVER_HEAP, DEFAULT_SESSION_HEAP, effectiveLiveQueryTimeoutMs, ensureConfig, getPluginConfig, getPluginsConfig, type KnownServer, knownServersNeedMigration, loadConfig, parseHostGateMode, parseKnownServers, parseMermaidRepairConfig, parsePiTrustMirror, parsePushConfig, parseQuestionsConfig, parseTlsConfig, rawKnownServersNeedMigration, resolveBridgeEnabled, toStoredKnownServer, toStoredKnownServers, writeConfigFileSecure } from "../config.js";
import { MAX_PREVIEW_BYTES } from "../file-kind.js";
import fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("config-access-grants", () => {
/**
 * `accessGrants.promptEnabled` loader (change: add-access-grant-dialog, task 2.3).
 *
 * Prompting is on by default (change: add-access-provisioning, D16): an absent
 * key parses to enabled, a non-boolean falls back to the default, and an
 * explicit boolean is kept as written (test-plan #E22).
 */

let dir: string;
let origHome: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-access-grants-"));
  origHome = process.env.HOME!;
  process.env.HOME = dir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("accessGrants.promptEnabled loader", () => {
  it.each([
    ["a config without accessGrants", {}, true],
    ["an absent accessGrants group", { port: 8000 }, true],
    ["an empty accessGrants group", { accessGrants: {} }, true],
    ["an explicit false", { accessGrants: { promptEnabled: false } }, false],
    ["an explicit true", { accessGrants: { promptEnabled: true } }, true],
    ["a non-boolean falls back to the default", { accessGrants: { promptEnabled: "yes" } }, true],
    ["a malformed group falls back to the default", { accessGrants: 42 }, true],
  ])("%s -> %s", (_label, config, expected) => {
    write(config);
    expect(loadConfig().accessGrants.promptEnabled).toBe(expected);
  });
});
});

describe("config-acp", () => {
/**
 * ACP config registry + numeric clamps via `loadConfig()`.
 * See change: add-acp-session-driver (test-plan #E17, #E18).
 */

let tmpHome: string;
let realHome: string;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "acp-cfg-"));
  realHome = process.env.HOME ?? "";
  process.env.HOME = tmpHome;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  process.env.HOME = realHome;
  warn.mockRestore();
  rmSync(tmpHome, { recursive: true, force: true });
});

function seed(cfg: Record<string, unknown>): void {
  const file = path.join(tmpHome, ".pi", "dashboard", "config.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(cfg));
}
const acpWarnings = () => warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => /acp/i.test(m));

describe("acpAgents registry", () => {
  it("E17: keeps the first valid agent, drops duplicates and malformed entries with warnings", () => {
    seed({
      acpAgents: [
        { id: "qmt", name: "querymt", command: "qmtcode", args: ["--stdio"] },
        { id: "qmt", name: "dup", command: "other" },
        { id: "nocmd", name: "x" },
        { id: "badargs", name: "y", command: "c", args: "nope" },
      ],
    });
    const cfg = loadConfig();
    expect(cfg.acpAgents).toHaveLength(1);
    expect(cfg.acpAgents[0]).toMatchObject({ id: "qmt", name: "querymt", command: "qmtcode", args: ["--stdio"], durable: false, env: {} });
    expect(acpWarnings()).toHaveLength(3);
  });

  it("defaults: absent → no agents, default settings, no warnings", () => {
    seed({});
    const cfg = loadConfig();
    expect(cfg.acpAgents).toEqual([]);
    expect(cfg.acp).toEqual({ protocolV2: false, spawnTimeoutMs: 30_000, requestTimeoutMs: 30_000, maxLineBytes: 4 * 1024 * 1024, eventLogMaxBytes: 64 * 1024 * 1024 });
    expect(acpWarnings()).toHaveLength(0);
  });

  it("durable and name fallback", () => {
    seed({ acpAgents: [{ id: "a", command: "c", durable: true }] });
    expect(loadConfig().acpAgents[0]).toMatchObject({ id: "a", name: "a", durable: true });
  });

  it("non-array acpAgents is ignored with a warning", () => {
    seed({ acpAgents: "x" });
    expect(loadConfig().acpAgents).toEqual([]);
    expect(acpWarnings()).toHaveLength(1);
  });
});

describe("acp numeric clamps", () => {
  it("E18: spawnTimeoutMs 4999/5000/120000/120001/'x'", () => {
    const cases: Array<[unknown, number, number]> = [
      [4999, 5000, 1],
      [5000, 5000, 0],
      [120000, 120000, 0],
      [120001, 120000, 1],
      ["x", 30000, 1],
    ];
    for (const [input, expected, warnings] of cases) {
      warn.mockClear();
      seed({ acp: { spawnTimeoutMs: input } });
      expect(loadConfig().acp.spawnTimeoutMs, String(input)).toBe(expected);
      expect(acpWarnings(), String(input)).toHaveLength(warnings);
    }
  });

  it("E18: maxLineBytes 65535 → 65536, 67108865 → 67108864; other keys clamp", () => {
    seed({ acp: { maxLineBytes: 65535, requestTimeoutMs: 999_999, eventLogMaxBytes: 10, protocolV2: true } });
    const { acp } = loadConfig();
    expect(acp.maxLineBytes).toBe(65536);
    expect(acp.requestTimeoutMs).toBe(300_000);
    expect(acp.eventLogMaxBytes).toBe(1_048_576);
    expect(acp.protocolV2).toBe(true);
    expect(acpWarnings()).toHaveLength(3);
    seed({ acp: { maxLineBytes: 67108865 } });
    expect(loadConfig().acp.maxLineBytes).toBe(67108864);
  });
});
});

describe("config-auto-seed", () => {
/**
 * `autoSeedProjects` loader: boolean-guarded, default true.
 * See change: auto-seed-project-defaults.
 */

let dir: string;
let origHome: string | undefined;
let origUserProfile: string | undefined;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-auto-seed-"));
  origHome = process.env.HOME;
  origUserProfile = process.env.USERPROFILE;
  // os.homedir() reads USERPROFILE on Windows, HOME elsewhere — isolate both.
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
});

afterEach(() => {
  restoreEnv("HOME", origHome);
  restoreEnv("USERPROFILE", origUserProfile);
  fs.rmSync(dir, { recursive: true, force: true });
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("autoSeedProjects loader", () => {
  it("absent defaults to true", () => {
    write({});
    expect(loadConfig().autoSeedProjects).toBe(true);
  });

  it("explicit booleans are kept", () => {
    write({ autoSeedProjects: false });
    expect(loadConfig().autoSeedProjects).toBe(false);
    write({ autoSeedProjects: true });
    expect(loadConfig().autoSeedProjects).toBe(true);
  });

  it("a non-boolean falls back to the default (a hand-edited \"false\" string is not truthy-enabled by accident)", () => {
    write({ autoSeedProjects: "false" });
    expect(loadConfig().autoSeedProjects).toBe(true);
    write({ autoSeedProjects: 0 });
    expect(loadConfig().autoSeedProjects).toBe(true);
  });
});
});

describe("config-bridge-activation", () => {
/**
 * `bridge.enabled` config field + `PI_DASHBOARD_BRIDGE` env resolution
 * (test-plan #E1–#E7). See change: add-bridge-env-opt-out.
 */

const on = { enabled: true };
const off = { enabled: false };

describe("#E1 falsy env disables regardless of config", () => {
  for (const v of ["off", " OFF ", "0", "false", "No"]) {
    it(`env ${JSON.stringify(v)} → false`, () => {
      expect(resolveBridgeEnabled(on, { PI_DASHBOARD_BRIDGE: v })).toBe(false);
    });
  }
});

describe("#E2 truthy env enables regardless of config", () => {
  for (const v of ["on", "1", "TRUE", " yes "]) {
    it(`env ${JSON.stringify(v)} → true`, () => {
      expect(resolveBridgeEnabled(off, { PI_DASHBOARD_BRIDGE: v })).toBe(true);
    });
  }
});

describe("#E3 unset / empty env defers to config", () => {
  for (const v of [undefined, "", "  "]) {
    for (const cfg of [on, off]) {
      it(`env ${JSON.stringify(v)} × enabled=${cfg.enabled} → ${cfg.enabled}`, () => {
        expect(resolveBridgeEnabled(cfg, { PI_DASHBOARD_BRIDGE: v })).toBe(cfg.enabled);
      });
    }
  }
});

describe("#E4 near-miss tokens are not recognised", () => {
  for (const v of ["offf", "disabled", "n", "2", "o n"]) {
    for (const cfg of [on, off]) {
      it(`env ${JSON.stringify(v)} × enabled=${cfg.enabled} → ${cfg.enabled}`, () => {
        expect(resolveBridgeEnabled(cfg, { PI_DASHBOARD_BRIDGE: v })).toBe(cfg.enabled);
      });
    }
  }
});

describe("bridge.enabled loader", () => {
  let dir: string;
  let origHome: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-bridge-"));
    origHome = process.env.HOME!;
    process.env.HOME = dir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const cfgFile = () => path.join(dir, ".pi", "dashboard", "config.json");
  function writeRaw(raw: string): void {
    fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
    fs.writeFileSync(cfgFile(), raw);
  }

  describe("#E5 field partitions", () => {
    const cases: Array<[string, unknown, boolean]> = [
      ["absent", undefined, true],
      ["{}", {}, true],
      ["{enabled:false}", { enabled: false }, false],
      ['{enabled:"no"}', { enabled: "no" }, true],
      ["{enabled:0}", { enabled: 0 }, true],
      ["null", null, true],
      ["bare false", false, true],
    ];
    for (const [label, bridge, expected] of cases) {
      it(`bridge ${label} → enabled=${expected}`, () => {
        writeRaw(JSON.stringify(bridge === undefined ? {} : { bridge }));
        expect(loadConfig().bridge.enabled).toBe(expected);
      });
    }
  });

  describe("#E6 unreadable file defaults to enabled", () => {
    it("missing file", () => {
      expect(loadConfig().bridge.enabled).toBe(true);
    });
    it("empty file", () => {
      writeRaw("");
      expect(loadConfig().bridge.enabled).toBe(true);
    });
    it("malformed JSON", () => {
      writeRaw("{not json");
      expect(loadConfig().bridge.enabled).toBe(true);
    });
  });

  it("#E7 ensureConfig does not seed bridge", () => {
    ensureConfig();
    const raw = JSON.parse(fs.readFileSync(cfgFile(), "utf-8"));
    expect(raw.bridge).toBeUndefined();
  });
});
});

describe("config-editor", () => {
describe("loadConfig — editor large-file limit block", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string;

  beforeEach(() => {
    testDir = path.join(os.tmpdir(), `test-config-editor-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("default tracks MAX_PREVIEW_BYTES (10 MiB)", () => {
    expect(DEFAULT_EDITOR_CONFIG.largeFileLimitMb * 1024 * 1024).toBe(MAX_PREVIEW_BYTES);
  });

  it("resolves an absent editor block to the default", () => {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
    expect(loadConfig().editor).toEqual({ largeFileLimitMb: 10 });
  });

  // test-plan #E1
  const cases: Array<[unknown, number]> = [
    [0, 1],
    [1, 1],
    [10, 10],
    [256, 256],
    [257, 256],
    [5000, 256],
    [10.4, 10],
    [10.6, 11],
    ["64", 10],
    [null, 10],
    [Number.NaN, 10], // JSON.stringify(NaN) === "null"
  ];
  for (const [input, expected] of cases) {
    it(`largeFileLimitMb ${JSON.stringify(input)} -> ${expected}`, () => {
      fs.writeFileSync(configFile, JSON.stringify({ editor: { largeFileLimitMb: input } }));
      expect(loadConfig().editor.largeFileLimitMb).toBe(expected);
    });
  }

  it("resolves a missing largeFileLimitMb inside an editor block to 10", () => {
    fs.writeFileSync(configFile, JSON.stringify({ editor: {} }));
    expect(loadConfig().editor.largeFileLimitMb).toBe(10);
  });
});
});

describe("config-heap-limits", () => {
/**
 * `sessionHeap` / `serverHeap` config parse boundaries.
 *
 * Pins the load-time fallback convention: an invalid heap value never reaches
 * a spawned process's argv because `loadConfig` already replaced it with the
 * default. Also pins the two similarly-named keys apart — `memoryLimits`
 * bounds the EVENT STORE, `sessionHeap` bounds V8.
 *
 * See change: bound-session-heap-and-gc-telemetry
 * (test-plan #E1–#E7, #E23).
 */

let tmpHome: string;
let realHome: string | undefined;
let realUserProfile: string | undefined;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "heap-cfg-"));
  realHome = process.env.HOME;
  realUserProfile = process.env.USERPROFILE;
  process.env.HOME = tmpHome;
  // `loadConfig` goes through `os.homedir()`, which reads USERPROFILE on
  // Windows — setting HOME alone would leave these tests reading the REAL
  // config there.
  if (process.platform === "win32") process.env.USERPROFILE = tmpHome;
});

afterEach(() => {
  // Restore ABSENCE as absence: writing "" would leave a variable the process
  // never had.
  if (realHome === undefined) delete process.env.HOME;
  else process.env.HOME = realHome;
  if (realUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = realUserProfile;
  rmSync(tmpHome, { recursive: true, force: true });
});

function seed(config: Record<string, unknown>): void {
  const file = path.join(tmpHome, ".pi", "dashboard", "config.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(config));
}

describe("heap defaults (test-plan #E1)", () => {
  it("an empty config yields 512 / 1536 and leaves the optional fields unset", () => {
    seed({});
    const cfg = loadConfig();
    expect(cfg.sessionHeap.maxOldSpaceMb).toBe(512);
    expect(cfg.serverHeap.maxOldSpaceMb).toBe(1536);
    // ABSENT, not `0` — a `0` would be a request V8 rejects.
    expect(cfg.sessionHeap.initialOldSpaceMb).toBeUndefined();
    expect(cfg.sessionHeap.maxSemiSpaceMb).toBeUndefined();
  });

  it("the shipped defaults are the exported constants", () => {
    expect(DEFAULT_SESSION_HEAP.maxOldSpaceMb).toBe(512);
    expect(DEFAULT_SERVER_HEAP.maxOldSpaceMb).toBe(1536);
  });
});

describe("maxOldSpaceMb floor is 64 (test-plan #E2, #E3, #E4)", () => {
  it("63 is below the floor and falls back to the default", () => {
    seed({ sessionHeap: { maxOldSpaceMb: 63 } });
    expect(loadConfig().sessionHeap.maxOldSpaceMb).toBe(512);
  });

  it("64 — the floor itself — is valid", () => {
    seed({ sessionHeap: { maxOldSpaceMb: 64 } });
    expect(loadConfig().sessionHeap.maxOldSpaceMb).toBe(64);
  });

  it("65 is valid", () => {
    seed({ sessionHeap: { maxOldSpaceMb: 65 } });
    expect(loadConfig().sessionHeap.maxOldSpaceMb).toBe(65);
  });

  it("the same floor governs serverHeap", () => {
    seed({ serverHeap: { maxOldSpaceMb: 63 } });
    expect(loadConfig().serverHeap.maxOldSpaceMb).toBe(1536);
    seed({ serverHeap: { maxOldSpaceMb: 64 } });
    expect(loadConfig().serverHeap.maxOldSpaceMb).toBe(64);
  });
});

describe("invalid values fall back rather than throw (test-plan #E5)", () => {
  it.each([0, -1, 1024.5, "lots", null, [], true, Number.NaN, Number.POSITIVE_INFINITY])(
    "%p resolves to the 512 default without throwing",
    (variant) => {
      seed({ sessionHeap: { maxOldSpaceMb: variant } });
      expect(() => loadConfig()).not.toThrow();
      expect(loadConfig().sessionHeap.maxOldSpaceMb).toBe(512);
    },
  );

  it("a non-object sessionHeap block falls back wholesale", () => {
    seed({ sessionHeap: "512" });
    expect(loadConfig().sessionHeap.maxOldSpaceMb).toBe(512);
  });
});

describe("partial blocks keep sibling defaults (test-plan #E6)", () => {
  it("maxSemiSpaceMb alone still yields the default maxOldSpaceMb", () => {
    seed({ sessionHeap: { maxSemiSpaceMb: 8 } });
    const heap = loadConfig().sessionHeap;
    expect(heap.maxSemiSpaceMb).toBe(8);
    expect(heap.maxOldSpaceMb).toBe(512);
  });

  it("initialOldSpaceMb survives when valid and drops when not", () => {
    seed({ sessionHeap: { initialOldSpaceMb: 128 } });
    expect(loadConfig().sessionHeap.initialOldSpaceMb).toBe(128);
    seed({ sessionHeap: { initialOldSpaceMb: "128" } });
    expect(loadConfig().sessionHeap.initialOldSpaceMb).toBeUndefined();
  });
});

describe("memoryLimits independence (test-plan #E7)", () => {
  it("setting sessionHeap leaves the event-store limits untouched", () => {
    seed({ sessionHeap: { maxOldSpaceMb: 256 } });
    expect(loadConfig().memoryLimits).toEqual(DEFAULT_MEMORY_LIMITS);
  });

  it("setting memoryLimits leaves the heap blocks untouched", () => {
    seed({ memoryLimits: { maxTotalEventBytes: 1024 } });
    const cfg = loadConfig();
    expect(cfg.sessionHeap).toEqual(DEFAULT_SESSION_HEAP);
    expect(cfg.serverHeap).toEqual(DEFAULT_SERVER_HEAP);
  });
});
});

describe("config-host-gate", () => {
/**
 * `allowedHosts` / `hostGate` config loader (test-plan #E10, #E11 loader half).
 * See change: add-host-allowlist-admission.
 */

let dir: string;
let origHome: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-host-gate-"));
  origHome = process.env.HOME!;
  process.env.HOME = dir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("#E10 allowedHosts loader", () => {
  it("absent field defaults to []", () => {
    write({});
    expect(loadConfig().allowedHosts).toEqual([]);
  });

  it("drops non-string entries", () => {
    write({ allowedHosts: ["dash.home.arpa", 42, null] });
    expect(loadConfig().allowedHosts).toEqual(["dash.home.arpa"]);
  });

  it("ensureConfig does not seed allowedHosts or hostGate", () => {
    ensureConfig();
    const raw = JSON.parse(
      fs.readFileSync(path.join(dir, ".pi", "dashboard", "config.json"), "utf-8"),
    );
    expect(raw.allowedHosts).toBeUndefined();
    expect(raw.hostGate).toBeUndefined();
  });
});

describe("#E11 hostGate loader", () => {
  // test-plan #E33: absent key loads as enforce (harden-server-request-surfaces)
  it("absent object → enforce", () => {
    write({});
    expect(loadConfig().hostGate.mode).toBe("enforce");
  });

  it("unrecognised mode → report", () => {
    write({ hostGate: { mode: "yes" } });
    expect(loadConfig().hostGate.mode).toBe("report");
  });

  it("enforce is preserved", () => {
    write({ hostGate: { mode: "enforce" } });
    expect(loadConfig().hostGate.mode).toBe("enforce");
  });

  // test-plan #E34
  it("explicit report survives a round-trip", () => {
    write({ hostGate: { mode: "report" } });
    expect(loadConfig().hostGate.mode).toBe("report");
  });

  // test-plan #E33b: the three early returns hand back DEFAULTS wholesale
  it("no config.json → enforce", () => {
    expect(loadConfig().hostGate.mode).toBe("enforce");
  });

  it("empty / whitespace config.json → enforce", () => {
    fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), "  \n ");
    expect(loadConfig().hostGate.mode).toBe("enforce");
  });

  it("malformed-JSON config.json → enforce (fail-closed)", () => {
    fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), "{not json");
    expect(loadConfig().hostGate.mode).toBe("enforce");
  });
});

// test-plan #E32
describe("#E32 parseHostGateMode decision table", () => {
  it.each([
    [undefined, "enforce"],
    ["report", "report"],
    ["enforce", "enforce"],
    ["yes", "report"],
    [123, "report"],
    [null, "report"],
  ] as const)("%s → %s", (raw, expected) => {
    expect(parseHostGateMode(raw)).toBe(expected);
  });

  it("absentDefault override pins the absent arm only", () => {
    expect(parseHostGateMode(undefined, "report")).toBe("report");
    expect(parseHostGateMode("yes", "enforce")).toBe("report");
  });
});

describe("#E2 security.trustedTypes loader", () => {
  it("passes the raw value through, unvalidated", () => {
    write({ security: { trustedTypes: "report" } });
    expect(loadConfig().security?.trustedTypes).toBe("report");
    write({ security: { trustedTypes: 5 } });
    expect(loadConfig().security?.trustedTypes).toBe(5);
  });

  it("absent stays undefined", () => {
    write({});
    expect(loadConfig().security?.trustedTypes).toBeUndefined();
  });
});
});

describe("config-keeper-log", () => {
/**
 * keeperLog config parse boundaries (test-plan #E7).
 *
 * `parseKeeperLogConfig` previously dropped unknown keys, so an operator
 * setting `keeperLog.maxBytes` saw it silently discarded — a silent
 * misconfiguration. These tests pin: valid values pass through; every invalid
 * variant (0, negative, non-numeric, absent) coerces to the default; and the
 * pre-existing `capturePiOutput` field is unaffected.
 * See change: fix-runaway-keeper-log-growth (D7, task 1.2).
 */

let tmpHome: string;
let realHome: string;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "klog-cfg-"));
  realHome = process.env.HOME ?? "";
  process.env.HOME = tmpHome;
});

afterEach(() => {
  process.env.HOME = realHome;
  rmSync(tmpHome, { recursive: true, force: true });
});

function configPath(): string {
  return path.join(tmpHome, ".pi", "dashboard", "config.json");
}

function seedKeeperLog(keeperLog: Record<string, unknown>): void {
  mkdirSync(path.dirname(configPath()), { recursive: true });
  // loadConfig merges over defaults; only keeperLog is seeded per case.
  writeFileSync(configPath(), JSON.stringify({ keeperLog }));
}

describe("parseKeeperLogConfig — maxBytes / checkIntervalMs (test-plan #E7)", () => {
  it("valid maxBytes=1048576 survives the parse", () => {
    seedKeeperLog({ maxBytes: 1048576 });
    expect(loadConfig().keeperLog.maxBytes).toBe(1048576);
  });

  it("valid checkIntervalMs passes through", () => {
    seedKeeperLog({ checkIntervalMs: 250 });
    expect(loadConfig().keeperLog.checkIntervalMs).toBe(250);
  });

  it.each([0, -1, -1048576, "big", "1048576", null, true, 1.5, Number.NaN])(
    "invalid maxBytes %p coerces to the default",
    (variant) => {
      seedKeeperLog({ maxBytes: variant });
      expect(loadConfig().keeperLog.maxBytes).toBe(DEFAULT_KEEPER_LOG.maxBytes);
    },
  );

  it.each([0, -1, "fast", null, Number.NaN])(
    "invalid checkIntervalMs %p coerces to the default",
    (variant) => {
      seedKeeperLog({ checkIntervalMs: variant });
      expect(loadConfig().keeperLog.checkIntervalMs).toBe(DEFAULT_KEEPER_LOG.checkIntervalMs);
    },
  );

  it("absent keeperLog block → all defaults", () => {
    mkdirSync(path.dirname(configPath()), { recursive: true });
    writeFileSync(configPath(), JSON.stringify({}));
    expect(loadConfig().keeperLog).toEqual(DEFAULT_KEEPER_LOG);
  });

  it("both fields set in one block → both parsed", () => {
    seedKeeperLog({ maxBytes: 65536, checkIntervalMs: 250 });
    const parsed = loadConfig().keeperLog;
    expect(parsed.maxBytes).toBe(65536);
    expect(parsed.checkIntervalMs).toBe(250);
  });

  it("capturePiOutput is unaffected by the new fields", () => {
    seedKeeperLog({ capturePiOutput: true, maxBytes: 65536 });
    const parsed = loadConfig().keeperLog;
    expect(parsed.capturePiOutput).toBe(true);
    expect(parsed.maxBytes).toBe(65536);

    seedKeeperLog({ capturePiOutput: false });
    expect(loadConfig().keeperLog.capturePiOutput).toBe(false);
    expect(loadConfig().keeperLog.maxBytes).toBe(DEFAULT_KEEPER_LOG.maxBytes);
  });

  it("DEFAULT_KEEPER_LOG carries the documented defaults (128 MiB / 5 s)", () => {
    expect(DEFAULT_KEEPER_LOG.maxBytes).toBe(134217728);
    expect(DEFAULT_KEEPER_LOG.checkIntervalMs).toBe(5000);
    expect(DEFAULT_KEEPER_LOG.capturePiOutput).toBe(false);
  });

  it("malformed config.json still yields defaults (no throw)", () => {
    mkdirSync(path.dirname(configPath()), { recursive: true });
    writeFileSync(configPath(), "{not json");
    expect(() => readFileSync(configPath(), "utf8")).not.toThrow();
    expect(loadConfig().keeperLog).toEqual(DEFAULT_KEEPER_LOG);
  });
});
});

describe("config-known-servers", () => {
/**
 * `knownServers` persistence: legacy + routes shapes, collapse on load, host/port
 * mirror, malformed routes, rollback to the previous parser, no startup rewrite.
 *
 * See change: group-servers-by-identity (test-plan #E10, #E11; tasks 2.1, 2.2).
 */

const t = "2026-01-01T00:00:00.000Z";
const F = "sha256:F";
const G = "sha256:G";

const route = (host: string, port: number, scheme: "http" | "https" = "http", source = "saved") => ({ host, port, scheme, source });

/** Snapshot of the PREVIOUS build's parser (config.ts before this change) — the rollback fixture. */
function previousParseKnownServers(raw: any): Array<{ host: string; port: number; label?: string; addedAt: string; fingerprint?: string }> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Array<{ host: string; port: number; label?: string; addedAt: string; fingerprint?: string }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || typeof entry.host !== "string" || typeof entry.port !== "number") continue;
    const fingerprint =
      typeof entry.fingerprint === "string" && /^sha256:.+/.test(entry.fingerprint) ? entry.fingerprint : undefined;
    if (fingerprint) {
      const key = `${fingerprint}|${entry.port}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push({
      host: entry.host,
      port: entry.port,
      ...(typeof entry.label === "string" ? { label: entry.label } : {}),
      addedAt: typeof entry.addedAt === "string" ? entry.addedAt : new Date().toISOString(),
      ...(fingerprint ? { fingerprint } : {}),
    });
  }
  return out;
}

describe("parseKnownServers — reading (#E10)", () => {
  it("a legacy entry reads as one http route with source saved", () => {
    const [e] = parseKnownServers([{ host: "h", port: 8000, addedAt: t }]);
    expect(e.routes).toEqual([route("h", 8000, "http")]);
    expect(e).toMatchObject({ host: "h", port: 8000, addedAt: t });
  });

  it("a legacy entry on port 443 reads as https", () => {
    const [e] = parseKnownServers([{ host: "lab.example.org", port: 443, addedAt: t }]);
    expect(e.routes).toEqual([route("lab.example.org", 443, "https")]);
    expect(e).toMatchObject({ host: "lab.example.org", port: 443 });
  });

  it("a routes-shape entry keeps its routes in order; the mirror is the first http route", () => {
    const [e] = parseKnownServers([
      { host: "x", port: 443, addedAt: t, fingerprint: F, routes: [route("X", 443, "https", "pairing"), route("Y", 8000, "http", "mdns")] },
    ]);
    expect(e.routes.map((r) => r.host)).toEqual(["X", "Y"]);
    expect(e.routes.map((r) => r.source)).toEqual(["pairing", "mdns"]);
    expect(e).toMatchObject({ host: "Y", port: 8000 });
  });

  it("an https-only entry mirrors its https host and port", () => {
    const [e] = parseKnownServers([{ host: "stale", port: 1, addedAt: t, routes: [route("lab.example.org", 443, "https")] }]);
    expect(e).toMatchObject({ host: "lab.example.org", port: 443 });
  });

  it("an entry without a fingerprint still loads", () => {
    const [e] = parseKnownServers([{ host: "h", port: 8000, addedAt: t, routes: [route("h", 8000)] }]);
    expect(e.fingerprint).toBeUndefined();
    expect(e.routes).toHaveLength(1);
  });

  it("an unknown or missing source reads as saved; extra route fields are not kept", () => {
    const [e] = parseKnownServers([{ host: "h", port: 8000, addedAt: t, routes: [{ ...route("h", 8000), source: "weird", extra: 1 }] }]);
    expect(e.routes).toEqual([route("h", 8000, "http", "saved")]);
  });

  it("collapse: same fingerprint + same http port → first survives, routes unioned without loss or duplicate, label taken from the later entry when the survivor has none", () => {
    const out = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F, label: "", routes: [route("a", 8000), route("b", 8000)] },
      { host: "b", port: 8000, addedAt: t, fingerprint: F, label: "Lab", routes: [route("b", 8000), route("c", 8000)] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].routes.map((r) => r.host)).toEqual(["a", "b", "c"]);
    expect(out[0].host).toBe("a");
  });

  it("collapse keeps the survivor's own label, and takes the later one only when absent", () => {
    const keep = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F, label: "First" },
      { host: "b", port: 8000, addedAt: t, fingerprint: F, label: "Second" },
    ]);
    expect(keep[0].label).toBe("First");
    const take = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F },
      { host: "b", port: 8000, addedAt: t, fingerprint: F, label: "Lab" },
    ]);
    expect(take[0].label).toBe("Lab");
  });

  it("the legacy collapse still applies: the later duplicate (fingerprint, port) is gone, the entry order is stable", () => {
    const out = parseKnownServers([
      { host: "a", port: 1, addedAt: t, fingerprint: "sha256:x" },
      { host: "d", port: 8000, addedAt: t, fingerprint: "sha256:z" },
      { host: "e", port: 8000, addedAt: t, fingerprint: "sha256:z" },
      { host: "f", port: 9, addedAt: t },
    ]);
    expect(out.map((e) => e.host)).toEqual(["a", "d", "f"]);
    expect(out[1].routes.map((r) => r.host)).toEqual(["d", "e"]);
  });

  it("the same fingerprint on port 9000 stays a second entry", () => {
    const out = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F },
      { host: "a", port: 9000, addedAt: t, fingerprint: F },
    ]);
    expect(out).toHaveLength(2);
  });

  it("two entries with the same fingerprint and only https routes stay two entries (no http port in common)", () => {
    const out = parseKnownServers([
      { host: "a.example", port: 443, addedAt: t, fingerprint: F },
      { host: "b.example", port: 443, addedAt: t, fingerprint: F },
    ]);
    expect(out).toHaveLength(2);
  });

  it("a merge that gives the survivor a port another entry holds collapses that one too", () => {
    const out = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F },
      { host: "b", port: 9000, addedAt: t, fingerprint: F },
      { host: "c", port: 8000, addedAt: t, fingerprint: F, routes: [route("c", 8000), route("c", 9000)] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].routes.map((r) => `${r.host}:${r.port}`)).toEqual(["a:8000", "c:8000", "c:9000", "b:9000"]);
  });

  it("different fingerprints on the same port are different entries", () => {
    expect(
      parseKnownServers([
        { host: "a", port: 8000, addedAt: t, fingerprint: F },
        { host: "b", port: 8000, addedAt: t, fingerprint: G },
      ]),
    ).toHaveLength(2);
  });

  it("two spellings of one host inside one entry are one route", () => {
    const [e] = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, routes: [route("Home-iMac.LOCAL", 8000), route("home-imac.local.", 8000)] },
    ]);
    expect(e.routes).toHaveLength(1);
  });

  describe("malformed routes never lose an entry (D11)", () => {
    const base = { host: "h", port: 8000, addedAt: t };

    it.each([
      ["routes: []", []],
      ['routes: "x"', "x"],
      ["routes: null", null],
      ["scheme ftp", [route("h", 8000, "ftp" as never)]],
      ["port 0", [route("h", 0)]],
      ["port 65536", [route("h", 65536)]],
      ["port a string", [{ host: "h", port: "8000", scheme: "http", source: "saved" }]],
      ["no host", [{ port: 8000, scheme: "http", source: "saved" }]],
      ["a non-object", ["http://h:8000", 7, null]],
    ])("%s → one legacy route from the mirror", (_label, routes) => {
      const [e] = parseKnownServers([{ ...base, routes }]);
      expect(e.routes).toEqual([route("h", 8000, "http")]);
      expect(e).toMatchObject({ host: "h", port: 8000 });
    });

    it("mirror port 443 → the fallback route is https", () => {
      const [e] = parseKnownServers([{ host: "h", port: 443, addedAt: t, routes: [] }]);
      expect(e.routes).toEqual([route("h", 443, "https")]);
    });

    it("invalid routes are dropped, valid ones kept", () => {
      const [e] = parseKnownServers([{ ...base, routes: [route("h", 0), route("ok", 9000), route("x", 1, "ftp" as never)] }]);
      expect(e.routes).toEqual([route("ok", 9000)]);
      expect(e).toMatchObject({ host: "ok", port: 9000 });
    });

    it("valid routes win over a mirror that disagrees", () => {
      const [e] = parseKnownServers([{ ...base, routes: [route("other", 9000)] }]);
      expect(e.routes).toEqual([route("other", 9000)]);
      expect(e).toMatchObject({ host: "other", port: 9000 });
    });

    it("an entry with neither a valid route nor a valid mirror is skipped; the rest load", () => {
      const out = parseKnownServers([
        { addedAt: t, routes: [route("h", 0)] },
        { host: "m", port: 0, addedAt: t, routes: [] },
        { host: "n", port: "x", addedAt: t },
        null,
        "junk",
        base,
      ]);
      expect(out.map((e) => e.host)).toEqual(["h"]);
    });

    it("a non-array knownServers is empty", () => {
      expect(parseKnownServers(undefined)).toEqual([]);
      expect(parseKnownServers({})).toEqual([]);
    });
  });

  it("a fingerprint that is not sha256: is dropped (existing rule) in both shapes", () => {
    const out = parseKnownServers([
      { host: "a", port: 1, addedAt: t, fingerprint: "md5:y" },
      { host: "b", port: 2, addedAt: t, fingerprint: "sha256:", routes: [route("b", 2)] },
    ]);
    expect(out.every((e) => !("fingerprint" in e))).toBe(true);
  });

  it("a missing addedAt is filled, not dropped (existing rule)", () => {
    const [e] = parseKnownServers([{ host: "h", port: 8000 }]);
    expect(typeof e.addedAt).toBe("string");
  });
});

describe("toStoredKnownServer(s) — the write side (#E10, #E11)", () => {
  it("always emits routes and the host/port mirror of the primary route", () => {
    const entry: KnownServer = {
      host: "stale",
      port: 1,
      addedAt: t,
      fingerprint: F,
      routes: [route("X", 443, "https", "pairing") as never, route("Y", 8000) as never],
    };
    expect(toStoredKnownServer(entry)).toEqual({
      host: "Y",
      port: 8000,
      addedAt: t,
      fingerprint: F,
      routes: [route("X", 443, "https", "pairing"), route("Y", 8000)],
    });
  });

  it("an https-only entry mirrors its https host and 443", () => {
    const stored = toStoredKnownServer({ host: "x", port: 1, addedAt: t, routes: [route("lab.example.org", 443, "https") as never] });
    expect(stored).toMatchObject({ host: "lab.example.org", port: 443 });
  });

  it("stored fields are host, port, scheme and source only — no kind, no derived data", () => {
    const stored = toStoredKnownServer({
      host: "h",
      port: 8000,
      addedAt: t,
      routes: [{ ...route("h", 8000), kind: "lan", latencyMs: 4 } as never],
    });
    expect(Object.keys(stored.routes[0]).sort()).toEqual(["host", "port", "scheme", "source"]);
  });

  it("an entry built the old way (no routes) is written in routes shape from host/port", () => {
    expect(toStoredKnownServer({ host: "h", port: 443, addedAt: t } as never).routes).toEqual([route("h", 443, "https")]);
    expect(toStoredKnownServer({ host: "h", port: 8000, addedAt: t } as never).routes).toEqual([route("h", 8000, "http")]);
  });

  it("keeps label and omits an absent fingerprint", () => {
    const stored = toStoredKnownServer({ host: "h", port: 8000, addedAt: t, label: "Lab", routes: [route("h", 8000) as never] });
    expect(stored.label).toBe("Lab");
    expect("fingerprint" in stored).toBe(false);
  });

  it("round-trips through parseKnownServers unchanged", () => {
    const list = parseKnownServers([
      { host: "a", port: 8000, addedAt: t, fingerprint: F, routes: [route("a", 8000), route("x.example", 443, "https", "pairing")] },
      { host: "b", port: 9000, addedAt: t },
    ]);
    expect(parseKnownServers(JSON.parse(JSON.stringify(toStoredKnownServers(list))))).toEqual(list);
  });
});

describe("rollback to the previous build + no startup rewrite (#E11)", () => {
  let dir: string;
  let file: string;
  let origHome: string | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-ks-routes-"));
    fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
    file = path.join(dir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME;
    process.env.HOME = dir;
  });
  afterEach(() => {
    process.env.HOME = origHome;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const routesShape = [
    {
      host: "192.168.16.204",
      port: 8000,
      addedAt: t,
      fingerprint: F,
      label: "Home",
      routes: [route("192.168.16.204", 8000), route("home-imac.local", 8000, "http", "mdns"), route("h0me1mac.share.zrok.io", 443, "https", "pairing")],
    },
    { host: "lab.example.org", port: 443, addedAt: t, fingerprint: G, routes: [route("lab.example.org", 443, "https")] },
    { host: "nas", port: 8000, addedAt: t, routes: [route("nas", 8000)] },
  ];

  it("the previous parser lists every entry under its mirror", () => {
    const old = previousParseKnownServers(JSON.parse(JSON.stringify(routesShape)));
    expect(old.map((e) => `${e.host}:${e.port}`)).toEqual(["192.168.16.204:8000", "lab.example.org:443", "nas:8000"]);
    expect(old[0]).toMatchObject({ label: "Home", fingerprint: F });
    // and the new parser's written form is what it reads, mirror included
    const written = toStoredKnownServers(parseKnownServers(routesShape));
    expect(previousParseKnownServers(written).map((e) => `${e.host}:${e.port}`)).toEqual(["192.168.16.204:8000", "lab.example.org:443", "nas:8000"]);
  });

  it("an https-only entry written by the new build loads under the previous parser (scheme is lost there, entry is not)", () => {
    const written = toStoredKnownServers(parseKnownServers([{ host: "x", port: 1, addedAt: t, routes: [route("lab.example.org", 443, "https")] }]));
    const old = previousParseKnownServers(written);
    expect(old).toHaveLength(1);
    expect(old[0]).toMatchObject({ host: "lab.example.org", port: 443 });
    // re-upgrade: what the old build rewrote (no routes) reads back as https for 443
    expect(parseKnownServers(old)[0].routes).toEqual([route("lab.example.org", 443, "https")]);
  });

  it("an https route on another port comes back as http after an old-build rewrite (documented loss)", () => {
    const written = toStoredKnownServers(parseKnownServers([{ host: "x", port: 1, addedAt: t, routes: [route("lab.example.org", 8443, "https")] }]));
    expect(parseKnownServers(previousParseKnownServers(written))[0].routes).toEqual([route("lab.example.org", 8443, "http")]);
  });

  it("loadConfig at startup leaves the file bytes identical (odd whitespace, previous shape and routes shape)", () => {
    const legacy = `{\n\t"port":8000 ,  "knownServers" : [ {"host":"h","port":8000,"addedAt":"${t}"} ,\n  { "host":"lab.example.org","port":443,"addedAt":"${t}"}]\r\n}`;
    fs.writeFileSync(file, legacy);
    const before = fs.readFileSync(file);
    const cfg = loadConfig();
    expect(cfg.knownServers.map((e) => e.routes.length)).toEqual([1, 1]);
    expect(Buffer.compare(before, fs.readFileSync(file))).toBe(0);

    const shaped = JSON.stringify({ knownServers: routesShape }, null, 7);
    fs.writeFileSync(file, shaped);
    const beforeShaped = fs.readFileSync(file);
    expect(loadConfig().knownServers).toHaveLength(3);
    expect(Buffer.compare(beforeShaped, fs.readFileSync(file))).toBe(0);
  });

  it("loadConfig reads the routes shape through to the entries", () => {
    fs.writeFileSync(file, JSON.stringify({ knownServers: routesShape }));
    const [first, second] = loadConfig().knownServers;
    expect(first.routes.map((r) => r.source)).toEqual(["saved", "mdns", "pairing"]);
    expect(second).toMatchObject({ host: "lab.example.org", port: 443 });
  });

  it("knownServersNeedMigration: true while any entry is in the previous shape, false once every entry carries routes", () => {
    fs.writeFileSync(file, JSON.stringify({ knownServers: [{ host: "h", port: 8000, addedAt: t }] }));
    expect(knownServersNeedMigration()).toBe(true);
    fs.writeFileSync(file, JSON.stringify({ knownServers: toStoredKnownServers(loadConfig().knownServers) }));
    expect(knownServersNeedMigration()).toBe(false);
  });

  it("rawKnownServersNeedMigration: only a non-empty list with an entry lacking routes", () => {
    expect(rawKnownServersNeedMigration(undefined)).toBe(false);
    expect(rawKnownServersNeedMigration([])).toBe(false);
    expect(rawKnownServersNeedMigration("x")).toBe(false);
    expect(rawKnownServersNeedMigration(routesShape)).toBe(false);
    expect(rawKnownServersNeedMigration([...routesShape, { host: "h", port: 1, addedAt: t }])).toBe(true);
    expect(rawKnownServersNeedMigration([{ host: "h", port: 1, addedAt: t, routes: [] }])).toBe(true);
  });

  it("knownServersNeedMigration is false with no config file", () => {
    expect(knownServersNeedMigration()).toBe(false);
  });
});
});

describe("config-mermaid-repair", () => {
/**
 * mermaidRepair config block parse (test-plan #E1–#E5).
 * See change: add-mermaid-ai-repair.
 */

let tmpHome: string;
let realHome: string;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "mrepair-cfg-"));
  realHome = process.env.HOME ?? "";
  process.env.HOME = tmpHome;
});

afterEach(() => {
  process.env.HOME = realHome;
  rmSync(tmpHome, { recursive: true, force: true });
});

function seed(config: Record<string, unknown>): void {
  const p = path.join(tmpHome, ".pi", "dashboard", "config.json");
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(config));
}

describe("parseMermaidRepairConfig", () => {
  it("E1: absent block resolves to disabled defaults without throwing", () => {
    expect(parseMermaidRepairConfig(undefined)).toEqual({ enabled: false, maxChars: 20000, timeoutMs: 30000 });
    seed({});
    expect(loadConfig().mermaidRepair).toEqual({ enabled: false, maxChars: 20000, timeoutMs: 30000 });
  });

  it("E2: maxChars is clamped 1000–50000", () => {
    const got = [999, 1000, 20000, 50000, 50001, 999999].map(
      (maxChars) => parseMermaidRepairConfig({ maxChars }).maxChars,
    );
    expect(got).toEqual([1000, 1000, 20000, 50000, 50000, 50000]);
  });

  it("E3: timeoutMs is clamped 5000–120000", () => {
    const got = [10, 4999, 5000, 120000, 120001].map((timeoutMs) => parseMermaidRepairConfig({ timeoutMs }).timeoutMs);
    expect(got).toEqual([5000, 5000, 5000, 120000, 120000]);
  });

  it("E4: wrong types fall back to defaults and unknown fields are dropped", () => {
    expect(parseMermaidRepairConfig("str")).toEqual({ enabled: false, maxChars: 20000, timeoutMs: 30000 });
    const r = parseMermaidRepairConfig({ enabled: "yes", model: 42, maxChars: "big", foo: 1 });
    expect(r).toEqual({ enabled: false, maxChars: 20000, timeoutMs: 30000 });
    expect("foo" in r).toBe(false);
  });

  it("E5: enable decision table", () => {
    expect(parseMermaidRepairConfig({ enabled: true })).toMatchObject({ enabled: false, disabledReason: "no_model" });
    expect(parseMermaidRepairConfig({ enabled: true, model: "@fast" })).toMatchObject({
      enabled: false,
      disabledReason: "role_refs_unsupported",
    });
    const ok = parseMermaidRepairConfig({ enabled: true, model: "openrouter/x:free" });
    expect(ok.enabled).toBe(true);
    expect(ok.model).toBe("openrouter/x:free");
    expect(ok.disabledReason).toBeUndefined();
    const off = parseMermaidRepairConfig({ enabled: false, model: "a/b" });
    expect(off.enabled).toBe(false);
    expect(off.disabledReason).toBeUndefined();
  });
});
});

describe("config-openspec", () => {
describe("loadConfig — openspec poll block", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string;

  beforeEach(() => {
    testDir = path.join(os.tmpdir(), `test-config-openspec-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("applies all defaults when openspec block is missing", () => {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
    const cfg = loadConfig();
    expect(cfg.openspec).toEqual(DEFAULT_OPENSPEC_POLL);
    expect(cfg.openspec.pollIntervalSeconds).toBe(60);
    expect(cfg.openspec.maxConcurrentSpawns).toBe(3);
    expect(cfg.openspec.changeDetection).toBe("mtime");
    expect(cfg.openspec.jitterSeconds).toBe(5);
  });

  it("accepts valid values", () => {
    fs.writeFileSync(configFile, JSON.stringify({
      openspec: { pollIntervalSeconds: 60, maxConcurrentSpawns: 5, changeDetection: "always", jitterSeconds: 10 },
    }));
    const cfg = loadConfig();
    expect(cfg.openspec.pollIntervalSeconds).toBe(60);
    expect(cfg.openspec.maxConcurrentSpawns).toBe(5);
    expect(cfg.openspec.changeDetection).toBe("always");
    expect(cfg.openspec.jitterSeconds).toBe(10);
  });

  it("clamps pollIntervalSeconds below the minimum (5)", () => {
    fs.writeFileSync(configFile, JSON.stringify({ openspec: { pollIntervalSeconds: 1 } }));
    expect(loadConfig().openspec.pollIntervalSeconds).toBe(5);
  });

  it("clamps pollIntervalSeconds above the maximum (3600)", () => {
    fs.writeFileSync(configFile, JSON.stringify({ openspec: { pollIntervalSeconds: 999_999 } }));
    expect(loadConfig().openspec.pollIntervalSeconds).toBe(3600);
  });

  it("clamps maxConcurrentSpawns to [1, 16]", () => {
    fs.writeFileSync(configFile, JSON.stringify({ openspec: { maxConcurrentSpawns: 0 } }));
    expect(loadConfig().openspec.maxConcurrentSpawns).toBe(1);

    fs.writeFileSync(configFile, JSON.stringify({ openspec: { maxConcurrentSpawns: 100 } }));
    expect(loadConfig().openspec.maxConcurrentSpawns).toBe(16);
  });

  it("clamps jitterSeconds to [0, 60]", () => {
    fs.writeFileSync(configFile, JSON.stringify({ openspec: { jitterSeconds: -5 } }));
    expect(loadConfig().openspec.jitterSeconds).toBe(0);

    fs.writeFileSync(configFile, JSON.stringify({ openspec: { jitterSeconds: 120 } }));
    expect(loadConfig().openspec.jitterSeconds).toBe(60);
  });

  it("falls back to 'mtime' when changeDetection is unknown", () => {
    fs.writeFileSync(configFile, JSON.stringify({ openspec: { changeDetection: "bogus" } }));
    expect(loadConfig().openspec.changeDetection).toBe("mtime");
  });

  it("coerces non-number values to defaults", () => {
    fs.writeFileSync(configFile, JSON.stringify({
      openspec: { pollIntervalSeconds: "thirty", maxConcurrentSpawns: null, jitterSeconds: undefined },
    }));
    const cfg = loadConfig();
    expect(cfg.openspec.pollIntervalSeconds).toBe(60);
    expect(cfg.openspec.maxConcurrentSpawns).toBe(3);
    expect(cfg.openspec.jitterSeconds).toBe(5);
  });

  it("ignores unknown keys in the openspec block", () => {
    fs.writeFileSync(configFile, JSON.stringify({
      openspec: { pollIntervalSeconds: 45, nonsenseField: "ignored", another: 42 },
    }));
    const cfg = loadConfig();
    expect(cfg.openspec.pollIntervalSeconds).toBe(45);
    expect((cfg.openspec as any).nonsenseField).toBeUndefined();
    expect((cfg.openspec as any).another).toBeUndefined();
  });

  it("is stable through round-trip (load → stringify → load)", () => {
    fs.writeFileSync(configFile, JSON.stringify({
      openspec: { pollIntervalSeconds: 90, maxConcurrentSpawns: 4, changeDetection: "always", jitterSeconds: 12 },
    }));
    const first = loadConfig();
    fs.writeFileSync(configFile, JSON.stringify(first));
    const second = loadConfig();
    expect(second.openspec).toEqual(first.openspec);
  });
});

describe("loadConfig — openspec.enabled (auto-hide-empty-session-subcards)", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string;

  beforeEach(() => {
    testDir = path.join(
      os.tmpdir(),
      `test-config-openspec-enabled-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("defaults to true when openspec block is absent", () => {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
    expect(loadConfig().openspec.enabled).toBe(true);
  });

  it("defaults to true when openspec block has other fields but no `enabled`", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { pollIntervalSeconds: 60 } }),
    );
    expect(loadConfig().openspec.enabled).toBe(true);
  });

  it("preserves explicit `false`", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { enabled: false } }),
    );
    const cfg = loadConfig();
    expect(cfg.openspec.enabled).toBe(false);
    // sibling fields keep their defaults
    expect(cfg.openspec.pollIntervalSeconds).toBe(60);
  });

  it("preserves explicit `true`", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { enabled: true } }),
    );
    expect(loadConfig().openspec.enabled).toBe(true);
  });

  it("falls back to default true on non-boolean", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { enabled: "yes" } }),
    );
    expect(loadConfig().openspec.enabled).toBe(true);
  });

  it("round-trips through load → stringify → load", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { enabled: false, pollIntervalSeconds: 90 } }),
    );
    const first = loadConfig();
    fs.writeFileSync(configFile, JSON.stringify(first));
    const second = loadConfig();
    expect(second.openspec.enabled).toBe(false);
    expect(second.openspec.pollIntervalSeconds).toBe(90);
  });
});

describe("loadConfig — openspec optOutDirectories + offerInitialization (add-openspec-init-affordances)", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string;

  beforeEach(() => {
    testDir = path.join(
      os.tmpdir(),
      `test-config-openspec-optout-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("defaults: optOutDirectories [] and offerInitialization true when neither key present (E18)", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { pollIntervalSeconds: 60 } }),
    );
    const cfg = loadConfig();
    expect(cfg.openspec.optOutDirectories).toEqual([]);
    expect(cfg.openspec.offerInitialization).toBe(true);
  });

  it("normalizes `/project/foo/` to the same key as `/project/foo` (E17)", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { optOutDirectories: ["/project/foo/"] } }),
    );
    const cfg = loadConfig();
    expect(cfg.openspec.optOutDirectories).toHaveLength(1);
    // The stored entry must be the pathKey-normalized spelling of `/project/foo`
    // so an evaluation against `/project/foo` (no trailing slash) matches.
    const entry = cfg.openspec.optOutDirectories[0]!;
    expect(entry.toLowerCase()).toBe("/project/foo".toLowerCase());
    expect(entry.endsWith("/")).toBe(false);
  });

  it("dedupes path spellings that normalize to the same key", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { optOutDirectories: ["/project/foo/", "/project/foo"] } }),
    );
    const cfg = loadConfig();
    expect(cfg.openspec.optOutDirectories).toHaveLength(1);
  });

  it("drops non-string entries and keeps offerInitialization default true on non-boolean", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { optOutDirectories: ["/a", 42, null, ""], offerInitialization: "yes" } }),
    );
    const cfg = loadConfig();
    expect(cfg.openspec.optOutDirectories).toEqual(["/a"]);
    expect(cfg.openspec.offerInitialization).toBe(true);
  });

  it("preserves unrelated config keys through parse + round-trip (E23, shared half)", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        port: 8000,
        openspec: { optOutDirectories: ["/only/this"], pollIntervalSeconds: 45 },
      }),
    );
    const first = loadConfig();
    expect(first.port).toBe(8000);
    expect(first.openspec.pollIntervalSeconds).toBe(45);
    fs.writeFileSync(configFile, JSON.stringify(first));
    const second = loadConfig();
    expect(second.openspec.optOutDirectories).toEqual(first.openspec.optOutDirectories);
    expect(second.openspec.offerInitialization).toBe(true);
  });

  it("preserves explicit offerInitialization false", () => {
    fs.writeFileSync(
      configFile,
      JSON.stringify({ openspec: { offerInitialization: false } }),
    );
    expect(loadConfig().openspec.offerInitialization).toBe(false);
  });

  describe("workflowSchema.defaultForNewProjects (add-pi-spec-driven-schema)", () => {
    it("defaults to false when the openspec block is missing", () => {
      fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
      expect(loadConfig().openspec.workflowSchema.defaultForNewProjects).toBe(false);
    });

    it("defaults to false when the workflowSchema block is missing", () => {
      fs.writeFileSync(configFile, JSON.stringify({ openspec: { pollIntervalSeconds: 45 } }));
      expect(loadConfig().openspec.workflowSchema).toEqual({ defaultForNewProjects: false });
    });

    it("preserves explicit true", () => {
      fs.writeFileSync(configFile, JSON.stringify({ openspec: { workflowSchema: { defaultForNewProjects: true } } }));
      expect(loadConfig().openspec.workflowSchema.defaultForNewProjects).toBe(true);
    });

    it("falls back to false on a non-boolean value", () => {
      for (const bad of ["true", 1, null, {}]) {
        fs.writeFileSync(configFile, JSON.stringify({ openspec: { workflowSchema: { defaultForNewProjects: bad } } }));
        expect(loadConfig().openspec.workflowSchema.defaultForNewProjects).toBe(false);
      }
    });

    it("falls back to false when workflowSchema is not an object", () => {
      fs.writeFileSync(configFile, JSON.stringify({ openspec: { workflowSchema: "yes" } }));
      expect(loadConfig().openspec.workflowSchema.defaultForNewProjects).toBe(false);
    });
  });
});
});

describe("config-pairing", () => {
/**
 * `pairing.acceptLanRequests` loader (test-plan #E1).
 * See change: add-lan-knock-pairing.
 */

let dir: string;
let origHome: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-pairing-"));
  origHome = process.env.HOME!;
  process.env.HOME = dir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("#E1 pairing.acceptLanRequests loader", () => {
  it("absent defaults to false", () => {
    write({});
    expect(loadConfig().pairing.acceptLanRequests).toBe(false);
    write({ pairing: { publicBaseUrls: [] } });
    expect(loadConfig().pairing.acceptLanRequests).toBe(false);
  });

  it("true is kept", () => {
    write({ pairing: { acceptLanRequests: true } });
    expect(loadConfig().pairing.acceptLanRequests).toBe(true);
  });

  it("a non-boolean coerces to false", () => {
    write({ pairing: { acceptLanRequests: "yes" } });
    expect(loadConfig().pairing.acceptLanRequests).toBe(false);
    write({ pairing: { acceptLanRequests: 1 } });
    expect(loadConfig().pairing.acceptLanRequests).toBe(false);
  });

  it("ensureConfig seeds the default false", () => {
    ensureConfig();
    expect(loadConfig().pairing.acceptLanRequests).toBe(false);
  });
});
});

describe("config-pi-trust-mirror", () => {
/**
 * `piTrustMirror` loader defaults (test-plan #E21).
 * See change: mirror-dashboard-trust-to-pi, mirror-dashboard-trust-live-remote (#E1).
 */
let dir: string;
let origHome: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-trust-mirror-"));
  origHome = process.env.HOME!;
  process.env.HOME = dir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("piTrustMirror loader (#E21)", () => {
  it("absent group → defaults (enabled, no interactive, accessGrants off, rest on)", () => {
    write({});
    expect(loadConfig().piTrustMirror).toEqual({
      enabled: true,
      coverInteractive: false,
      liveQuery: true,
      sources: { worktreeInit: true, workflow: true, pinned: true, folderWorkspaces: true, accessGrants: false, yolo: true },
    });
  });

  it("partial { enabled:false } merges over defaults", () => {
    write({ piTrustMirror: { enabled: false } });
    const cfg = loadConfig().piTrustMirror;
    expect(cfg.enabled).toBe(false);
    expect(cfg.coverInteractive).toBe(false);
    expect(cfg.sources.pinned).toBe(true);
    expect(cfg.sources.accessGrants).toBe(false);
  });

  it("partial sources merge; non-boolean values fall back to defaults", () => {
    write({ piTrustMirror: { coverInteractive: "yes", sources: { pinned: false, accessGrants: true, workflow: 1 } } });
    const cfg = loadConfig().piTrustMirror;
    expect(cfg.coverInteractive).toBe(false);
    expect(cfg.sources).toMatchObject({ pinned: false, accessGrants: true, workflow: true, worktreeInit: true });
  });
});

describe("live query settings (#E1)", () => {
  const cases: Array<[string, unknown, number, number]> = [
    ["unset", undefined, 300, 1000],
    ["49 clamps up", 49, 50, 50],
    ["50", 50, 50, 50],
    ["1000", 1000, 1000, 1000],
    ["1001 clamps down", 1001, 1000, 1000],
    ["5000 clamps down", 5000, 1000, 1000],
    ["-1 clamps up", -1, 50, 50],
    ["NaN reads as default", Number.NaN, 300, 1000],
    ["Infinity reads as default", Number.POSITIVE_INFINITY, 300, 1000],
    ['"300" (string) reads as default', "300", 300, 1000],
  ];
  it.each(cases)("liveQueryTimeoutMs %s", (_name, raw, local, remote) => {
    const cfg = parsePiTrustMirror(raw === undefined ? {} : { liveQueryTimeoutMs: raw });
    expect(effectiveLiveQueryTimeoutMs(cfg, false)).toBe(local);
    expect(effectiveLiveQueryTimeoutMs(cfg, true)).toBe(remote);
  });

  it("AE121: 49, 50, 1000, 1001, 5000, NaN (local), NaN (remote) resolve to 50, 50, 1000, 1000, 1000, 300, 1000", () => {
    const eff = (v: number, remote: boolean) =>
      effectiveLiveQueryTimeoutMs(parsePiTrustMirror({ liveQueryTimeoutMs: v }), remote);
    expect([49, 50, 1000, 1001, 5000].map((v) => eff(v, false))).toEqual([50, 50, 1000, 1000, 1000]);
    expect(eff(Number.NaN, false)).toBe(300);
    expect(eff(Number.NaN, true)).toBe(1000);
  });

  it("liveQuery and sources.yolo default true; explicit false is honoured; non-boolean falls back", () => {
    expect(parsePiTrustMirror({}).liveQuery).toBe(true);
    expect(parsePiTrustMirror({}).sources.yolo).toBe(true);
    expect(parsePiTrustMirror({ liveQuery: false, sources: { yolo: false } })).toMatchObject({
      liveQuery: false,
      sources: { yolo: false },
    });
    expect(parsePiTrustMirror({ liveQuery: "no", sources: { yolo: 0 } })).toMatchObject({
      liveQuery: true,
      sources: { yolo: true },
    });
  });

  it("loadConfig carries the live fields from disk", () => {
    write({ piTrustMirror: { liveQuery: false, liveQueryTimeoutMs: 700 } });
    const cfg = loadConfig().piTrustMirror;
    expect(cfg.liveQuery).toBe(false);
    expect(effectiveLiveQueryTimeoutMs(cfg, false)).toBe(700);
  });
});
});

describe("config-plugins", () => {
/**
 * Tests for plugins config namespace in DashboardConfig.
 * Verifies round-trip preservation of all keys.
 */

let tmpDir: string;
let origHome: string | undefined;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "config-plugins-test-"));
  origHome = process.env.HOME;
  process.env.HOME = tmpDir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function writeConfig(data: Record<string, unknown>) {
  const dir = path.join(tmpDir, ".pi", "dashboard");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(data));
}

describe("plugins config round-trip", () => {
  it("preserves all top-level keys including plugins namespace", () => {
    writeConfig({
      port: 9000,
      auth: undefined,
      openspec: { pollIntervalSeconds: 30 },
      plugins: { demo: { foo: 1 } },
    });

    const config = loadConfig();
    expect(config.port).toBe(9000);
    // loadConfig normalizes openspec to full object with defaults
    expect(config.openspec.pollIntervalSeconds).toBe(30);
    expect(getPluginConfig(config, "demo")).toEqual({ foo: 1 });
  });

  it("returns empty object for unknown plugin id", () => {
    writeConfig({ plugins: { demo: { foo: 1 } } });
    const config = loadConfig();
    expect(getPluginConfig(config, "nonexistent")).toEqual({});
  });

  it("returns empty plugins config when plugins key is absent", () => {
    writeConfig({ port: 8000 });
    const config = loadConfig();
    expect(getPluginsConfig(config)).toEqual({});
  });

  it("getPluginsConfig returns all plugin namespaces", () => {
    writeConfig({
      plugins: { demo: { foo: 1 }, openspec: { pollIntervalSeconds: 60 } },
    });
    const config = loadConfig();
    const plugins = getPluginsConfig(config);
    expect(plugins.demo).toEqual({ foo: 1 });
    expect(plugins.openspec).toEqual({ pollIntervalSeconds: 60 });
  });
});
});

describe("config-push", () => {
/**
 * `push` config block: opt-in by default, coalescing window clamped.
 * See change: add-server-push-notifications (test-plan #E15, #E16).
 */

describe("parsePushConfig — coalesceWindowMs clamp (test-plan #E15)", () => {
  it.each([
    [4_999, 5_000],
    [5_000, 5_000],
    [30_000, 30_000],
    [300_000, 300_000],
    [300_001, 300_000],
    [undefined, 30_000],
    ["abc", 30_000],
  ])("coalesceWindowMs %s → %s", (raw, expected) => {
    const parsed = parsePushConfig(raw === undefined ? { enabled: true } : { enabled: true, coalesceWindowMs: raw });
    expect(parsed.coalesceWindowMs).toBe(expected);
  });
});

describe("parsePushConfig — enabled only when strictly true (test-plan #E16)", () => {
  it.each([
    [undefined, false],
    [{}, false],
    [{ enabled: "true" }, false],
    [{ enabled: true }, true],
  ])("push block %j → enabled %s", (raw, expected) => {
    expect(parsePushConfig(raw).enabled).toBe(expected);
  });

  it("keeps fcm.serviceAccountPath and webPush.contactEmail when they are strings", () => {
    const parsed = parsePushConfig({
      enabled: true,
      fcm: { serviceAccountPath: "/x/sa.json" },
      webPush: { contactEmail: "me@example.com" },
    });
    expect(parsed.fcm).toEqual({ serviceAccountPath: "/x/sa.json" });
    expect(parsed.webPush).toEqual({ contactEmail: "me@example.com" });
  });

  it("drops malformed fcm/webPush sub-blocks", () => {
    const parsed = parsePushConfig({ enabled: true, fcm: { serviceAccountPath: 3 }, webPush: "x" });
    expect(parsed.fcm).toBeUndefined();
    expect(parsed.webPush).toBeUndefined();
  });
});

describe("loadConfig — push block", () => {
  let testDir: string;
  let origHome: string;

  beforeEach(() => {
    testDir = path.join(os.tmpdir(), `test-config-push-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("a config with no push block parses as disabled", () => {
    fs.writeFileSync(path.join(testDir, ".pi", "dashboard", "config.json"), JSON.stringify({ port: 8000 }));
    const cfg = loadConfig();
    expect(cfg.push?.enabled ?? false).toBe(false);
  });

  it("a config with push.enabled true parses as enabled", () => {
    fs.writeFileSync(
      path.join(testDir, ".pi", "dashboard", "config.json"),
      JSON.stringify({ push: { enabled: true, coalesceWindowMs: 1 } }),
    );
    const cfg = loadConfig();
    expect(cfg.push).toMatchObject({ enabled: true, coalesceWindowMs: 5_000 });
  });
});
});

describe("config-questions", () => {
/**
 * `questions` config block: autoBrief + minBriefChars (test-plan #E3, #E4).
 * See change: add-pending-question-stack (D12).
 */

describe("parseQuestionsConfig — minBriefChars clamp (test-plan #E3)", () => {
  it.each([
    [-1, 0],
    [0, 0],
    [4000, 4000],
    [4001, 4000],
    [100000, 4000],
    ["abc", 240],
    [undefined, 240],
    [NaN, 240],
    [240.9, 240],
  ])("minBriefChars %s → %s", (raw, expected) => {
    const parsed = parseQuestionsConfig(raw === undefined ? {} : { minBriefChars: raw });
    expect(parsed.minBriefChars).toBe(expected);
  });
});

describe("parseQuestionsConfig — autoBrief (test-plan #E4)", () => {
  it.each([
    [false, false],
    [true, true],
    ["yes", true],
    [0, true],
    [undefined, true],
  ])("autoBrief %j → %s", (raw, expected) => {
    const parsed = parseQuestionsConfig(raw === undefined ? {} : { autoBrief: raw });
    expect(parsed.autoBrief).toBe(expected);
  });

  it("non-object block → defaults", () => {
    expect(parseQuestionsConfig(undefined)).toEqual(DEFAULT_QUESTIONS);
    expect(parseQuestionsConfig("x")).toEqual(DEFAULT_QUESTIONS);
    expect(DEFAULT_QUESTIONS).toEqual({ autoBrief: true, minBriefChars: 240 });
  });
});

describe("loadConfig / ensureConfig — questions block", () => {
  let testDir: string;
  let origHome: string;
  const cfgPath = () => path.join(testDir, ".pi", "dashboard", "config.json");

  beforeEach(() => {
    testDir = path.join(os.tmpdir(), `test-config-questions-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    origHome = process.env.HOME!;
    process.env.HOME = testDir;
  });

  afterEach(() => {
    process.env.HOME = origHome;
    if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true });
  });

  it("no `questions` key → autoBrief true, minBriefChars 240", () => {
    fs.writeFileSync(cfgPath(), JSON.stringify({ port: 8000 }));
    expect(loadConfig().questions).toEqual({ autoBrief: true, minBriefChars: 240 });
  });

  it("out-of-range minimum clamps to 4000; invalid autoBrief type → true", () => {
    fs.writeFileSync(cfgPath(), JSON.stringify({ questions: { minBriefChars: 100000, autoBrief: "yes" } }));
    expect(loadConfig().questions).toEqual({ autoBrief: true, minBriefChars: 4000 });
  });

  it("autoBrief false is honored", () => {
    fs.writeFileSync(cfgPath(), JSON.stringify({ questions: { autoBrief: false } }));
    expect(loadConfig().questions.autoBrief).toBe(false);
  });

  it("ensureConfig does not write the questions defaults", () => {
    fs.rmSync(cfgPath(), { force: true });
    ensureConfig();
    const written = JSON.parse(fs.readFileSync(cfgPath(), "utf8"));
    expect(written).not.toHaveProperty("questions");
  });
});
});

describe("config-removed-admission-key", () => {
/**
 * A leftover `maxConcurrentSubagents` key (and the old `subagentSaturation`
 * block) in `config.json` is ignored: it loads without error and is absent from
 * the result. The producer's `maxConcurrent` is the only subagent limit now.
 *
 * Covers test-plan #E18. This file is the ONE allowlisted hit of the removed-key
 * completeness gate (task 5.8 / #E21).
 * See change: subagent-queue-visibility (D6).
 */

let tmpHome: string;
let realHome: string | undefined;
let realUserProfile: string | undefined;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "removed-admission-key-"));
  realHome = process.env.HOME;
  realUserProfile = process.env.USERPROFILE;
  process.env.HOME = tmpHome;
  if (process.platform === "win32") process.env.USERPROFILE = tmpHome;
});

afterEach(() => {
  if (realHome === undefined) delete process.env.HOME;
  else process.env.HOME = realHome;
  if (realUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = realUserProfile;
  rmSync(tmpHome, { recursive: true, force: true });
});

describe("removed admission keys (#E18)", () => {
  it("a leftover maxConcurrentSubagents: 12 loads without error and is not on the result", () => {
    const file = path.join(tmpHome, ".pi", "dashboard", "config.json");
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ port: 8123, maxConcurrentSubagents: 12, subagentSaturation: { loadAvg1m: 4 } }),
    );
    const cfg = loadConfig() as unknown as Record<string, unknown>;
    expect(cfg.port).toBe(8123); // the file WAS read (not the defaults fallback)
    expect("maxConcurrentSubagents" in cfg).toBe(false);
    expect("subagentSaturation" in cfg).toBe(false);
  });
});
});

describe("config-secure-write", () => {
/**
 * config.json is written 0600 (it holds the auth HMAC secret) and tightened at load.
 * See change: harden-trust-and-credential-boundaries (D4; T-E27, E29, X9–X11).
 */

let tmpDir: string;
let origHome: string | undefined;
let origUmask: number;
const posix = process.platform !== "win32";

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "config-secure-"));
  origHome = process.env.HOME;
  process.env.HOME = tmpDir;
  origUmask = process.umask(0o022);
});
afterEach(() => {
  process.umask(origUmask);
  process.env.HOME = origHome;
  vi.restoreAllMocks();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const cfgFile = () => path.join(tmpDir, ".pi", "dashboard", "config.json");
function seed(mode: number, data: object = { port: 9123 }) {
  fs.mkdirSync(path.dirname(cfgFile()), { recursive: true });
  fs.writeFileSync(cfgFile(), JSON.stringify(data));
  fs.chmodSync(cfgFile(), mode);
}

describe("writeConfigFileSecure", () => {
  it.runIf(posix)("writes mode 0600 under a permissive umask and leaves no tmp files (E27)", () => {
    const f = path.join(tmpDir, "config.json");
    writeConfigFileSecure(f, "{}");
    expect(fs.statSync(f).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(tmpDir).filter((n) => n.includes(".tmp."))).toEqual([]);
  });

  it("parallel writes both resolve, final file is valid JSON, no tmp leftovers (X11)", async () => {
    const f = path.join(tmpDir, "config.json");
    await Promise.all([
      Promise.resolve().then(() => writeConfigFileSecure(f, '{"a":1}')),
      Promise.resolve().then(() => writeConfigFileSecure(f, '{"b":2}')),
    ]);
    expect(() => JSON.parse(fs.readFileSync(f, "utf-8"))).not.toThrow();
    expect(fs.readdirSync(tmpDir).filter((n) => n.includes(".tmp."))).toEqual([]);
  });

  it("a chmod failure (win32-like) does not throw and the file is written (X10)", () => {
    const f = path.join(tmpDir, "config.json");
    vi.spyOn(fs, "chmodSync").mockImplementation(() => {
      throw Object.assign(new Error("nope"), { code: "EPERM" });
    });
    expect(() => writeConfigFileSecure(f, '{"x":1}')).not.toThrow();
    expect(fs.readFileSync(f, "utf-8")).toBe('{"x":1}');
  });
});

describe("loadConfig tightening", () => {
  it.runIf(posix)("chmods 0644 and 0640 to 0600 (E29)", () => {
    for (const mode of [0o644, 0o640]) {
      seed(mode);
      loadConfig();
      expect(fs.statSync(cfgFile()).mode & 0o777).toBe(0o600);
    }
  });

  it.runIf(posix)("0600 is left alone, no chmod call (E29)", () => {
    seed(0o600);
    const spy = vi.spyOn(fs, "chmodSync");
    loadConfig();
    expect(spy).not.toHaveBeenCalled();
  });

  it.runIf(posix)("chmod EPERM warns but still returns the parsed config (X9)", () => {
    seed(0o644);
    vi.spyOn(fs, "chmodSync").mockImplementation(() => {
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(loadConfig().port).toBe(9123);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("requireLocalProof config field (E16; close-container-loopback-impersonation E1)", () => {
  it.each([
    [undefined, true],
    [true, true],
    [false, false],
    ["false", true],
    ["yes", true],
    [null, true],
  ])("%j → %j", (raw, want) => {
    seed(0o600, raw === undefined ? {} : { requireLocalProof: raw });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(loadConfig().requireLocalProof).toBe(want);
    // loadConfig runs in every bridge process: it must stay silent about the field.
    expect([...warn.mock.calls, ...err.mock.calls, ...log.mock.calls].flat().join(" ")).not.toMatch(/requireLocalProof/);
  });
});
});

describe("config-tls", () => {
/**
 * `tls` config block loader (task 1.2; test-plan #E1 loader half).
 * See change: add-tailscale-cert-tls.
 */

let dir: string;
let origHome: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-cfg-tls-"));
  origHome = process.env.HOME!;
  process.env.HOME = dir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(value: unknown): void {
  fs.mkdirSync(path.join(dir, ".pi", "dashboard"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "dashboard", "config.json"), JSON.stringify(value));
}

describe("tls config loader", () => {
  it("absent block → disabled, port 8443, loopback host, no sources", () => {
    write({});
    expect(loadConfig().tls).toEqual({ enabled: false, port: 8443, host: "127.0.0.1", sources: [], acceptBridges: false });
  });

  it("no config.json → same defaults", () => {
    expect(loadConfig().tls).toEqual({ enabled: false, port: 8443, host: "127.0.0.1", sources: [], acceptBridges: false });
  });

  it("host is independent of bindHost", () => {
    write({ bindHost: "0.0.0.0", tls: { enabled: true } });
    const cfg = loadConfig();
    expect(cfg.tls.host).toBe("127.0.0.1");
    expect(cfg.tls.enabled).toBe(true);
  });

  it("keeps a valid block verbatim", () => {
    write({ tls: { enabled: true, port: 9443, host: "100.83.0.1", sources: [{ type: "tailscale" }] } });
    expect(loadConfig().tls).toEqual({
      enabled: true,
      port: 9443,
      host: "100.83.0.1",
      sources: [{ type: "tailscale" }],
      acceptBridges: false,
    });
  });

  it("ensureConfig does not seed tls", () => {
    ensureConfig();
    const raw = JSON.parse(fs.readFileSync(path.join(dir, ".pi", "dashboard", "config.json"), "utf-8"));
    expect(raw.tls).toBeUndefined();
  });
});

describe("parseTlsConfig tolerance", () => {
  it("falls back per field on garbage", () => {
    expect(parseTlsConfig({ enabled: "yes", port: 0, host: 5, sources: "x" })).toEqual({
      enabled: false,
      port: 8443,
      host: "127.0.0.1",
      sources: [],
      acceptBridges: false,
    });
  });

  it("acceptBridges is true only for the literal boolean true (a trust switch is never coerced)", () => {
    expect(parseTlsConfig({ acceptBridges: true }).acceptBridges).toBe(true);
    for (const v of ["true", 1, "yes", null, undefined]) expect(parseTlsConfig({ acceptBridges: v }).acceptBridges).toBe(false);
  });

  it("drops non-object source entries but keeps unknown-type objects (validated later)", () => {
    expect(parseTlsConfig({ sources: [null, 3, { type: "foo" }] }).sources).toEqual([{ type: "foo" }]);
  });

  it("port bounds", () => {
    expect(parseTlsConfig({ port: 1 }).port).toBe(1);
    expect(parseTlsConfig({ port: 65535 }).port).toBe(65535);
    expect(parseTlsConfig({ port: 65536 }).port).toBe(8443);
  });
});
});

describe("config-windows-bash-source", () => {
/**
 * `windowsBashSource` config parse boundaries: default `"bundled"`; anything
 * other than "bundled" | "host" falls back to the default at load time.
 *
 * See change: fix-windows-bundled-bash-exe (test-plan #E1, #E2).
 */

let tmpHome: string;
let realHome: string | undefined;
let realUserProfile: string | undefined;

beforeEach(() => {
  tmpHome = mkdtempSync(path.join(os.tmpdir(), "bash-src-cfg-"));
  realHome = process.env.HOME;
  realUserProfile = process.env.USERPROFILE;
  process.env.HOME = tmpHome;
  if (process.platform === "win32") process.env.USERPROFILE = tmpHome;
});

afterEach(() => {
  if (realHome === undefined) delete process.env.HOME;
  else process.env.HOME = realHome;
  if (realUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = realUserProfile;
  rmSync(tmpHome, { recursive: true, force: true });
});

function seed(config: Record<string, unknown>): void {
  const file = path.join(tmpHome, ".pi", "dashboard", "config.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(config));
}

describe("windowsBashSource parse", () => {
  it("E1: absent key → effective 'bundled'", () => {
    seed({});
    expect(loadConfig().windowsBashSource).toBe("bundled");
  });

  it("E2: 'wsl', 42, null → 'bundled'; 'host' → 'host'", () => {
    for (const bad of ["wsl", 42, null]) {
      seed({ windowsBashSource: bad });
      expect(loadConfig().windowsBashSource).toBe("bundled");
    }
    seed({ windowsBashSource: "host" });
    expect(loadConfig().windowsBashSource).toBe("host");
    seed({ windowsBashSource: "bundled" });
    expect(loadConfig().windowsBashSource).toBe("bundled");
  });
});
});
