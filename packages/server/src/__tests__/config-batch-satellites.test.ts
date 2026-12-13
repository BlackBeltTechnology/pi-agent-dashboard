/**
 * Consolidated config tiny satellite tests (merged from 9 files).
 */
import { readConfigRedacted, seedWindowsSourceSettings, writeConfigPartial } from "../config-api.js";
import { liveAcceptLanRequests, liveRequireLocalProof, resetConfigSnapshot } from "../config-snapshot.js";
import { registerSystemRoutes } from "../routes/system-routes.js";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { augmentEnvWithGitSource, getActiveGitSource, invalidateGitSourceCache, setWindowsBashSourceSetting, setWindowsGitSourceSetting } from "@blackbelt-technology/pi-dashboard-shared/platform/git-source.js";
import Fastify from "fastify";
import { type FastifyInstance } from "fastify";
import fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { tmpdir } from "node:os";
import path from "node:path";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("config-api-acp-redact", () => {
/**
 * ACP agent env: redacted on read, preserved on write.
 * See change: add-acp-session-driver (test-plan #E19).
 */

let home: string;
let origHome: string;
let file: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "acp-redact-"));
  fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
  file = path.join(home, ".pi", "dashboard", "config.json");
  origHome = process.env.HOME as string;
  process.env.HOME = home;
  fs.writeFileSync(
    file,
    JSON.stringify({
      acpAgents: [
        { id: "qmt", name: "querymt", command: "qmtcode", env: { OPENAI_API_KEY: "sk-x" } },
        { id: "other", name: "o", command: "o", env: { OPENAI_API_KEY: "sk-other" } },
      ],
    }),
  );
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(home, { recursive: true, force: true });
});

const onDisk = () => JSON.parse(fs.readFileSync(file, "utf-8")).acpAgents as Array<{ id: string; env: Record<string, string> }>;

describe("config-api: acpAgents env", () => {
  it("E19: GET body lacks the secret; saving it back unchanged keeps the stored value", () => {
    const redacted = readConfigRedacted();
    expect(JSON.stringify(redacted)).not.toContain("sk-x");
    expect(JSON.stringify(redacted)).not.toContain("sk-other");
    expect(redacted.acpAgents[0]?.env).toEqual({ OPENAI_API_KEY: "***" });

    const res = writeConfigPartial({ acpAgents: redacted.acpAgents });
    expect(res.success).toBe(true);
    expect(onDisk().find((a) => a.id === "qmt")?.env.OPENAI_API_KEY).toBe("sk-x");
    expect(onDisk().find((a) => a.id === "other")?.env.OPENAI_API_KEY).toBe("sk-other");
  });

  it("E19: a non-*** value is written; preservation matches by agent id + key", () => {
    writeConfigPartial({
      acpAgents: [
        { id: "qmt", name: "querymt", command: "qmtcode", env: { OPENAI_API_KEY: "sk-new", EXTRA: "***" } },
        { id: "other", name: "o", command: "o", env: { OPENAI_API_KEY: "***" } },
      ],
    });
    const qmt = onDisk().find((a) => a.id === "qmt");
    expect(qmt?.env.OPENAI_API_KEY).toBe("sk-new");
    expect(qmt?.env).not.toHaveProperty("EXTRA"); // no stored value to preserve → dropped, never written as "***"
    expect(onDisk().find((a) => a.id === "other")?.env.OPENAI_API_KEY).toBe("sk-other");
  });
});
});

describe("config-api-windows-bash", () => {
/**
 * `windowsBashSource` wiring: PATCH via writeConfigPartial applies to the next
 * augmented spawn env with no restart; the startup seed reads the stored value.
 *
 * See change: fix-windows-bundled-bash-exe (test-plan #F1, #F2).
 */

const win = path.win32.join;
const RES = "C:\\res";
const GIT = win(RES, "git");
const present = new Set(
  [
    win(GIT, "cmd", "git.exe"),
    win(GIT, "cmd"),
    win(GIT, "usr", "bin"),
    win(GIT, "mingw64"),
    win(GIT, "mingw64", "bin"),
  ].map((p) => p.toLowerCase()),
);
const opts = { platform: "win32" as const, resourcesPath: RES, exists: (p: string) => present.has(p.toLowerCase()) };
const SYS = "C:\\Windows\\System32";
const USR = win(GIT, "usr", "bin");
const pathOf = () =>
  augmentEnvWithGitSource({ PATH: SYS }, () => null, opts).PATH!.split(";");

describe("windowsBashSource wiring", () => {
  let testDir: string;
  let configFile: string;
  let origHome: string | undefined;
  let origUserProfile: string | undefined;

  beforeEach(() => {
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), "cfg-api-bash-"));
    fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
    configFile = path.join(testDir, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME;
    origUserProfile = process.env.USERPROFILE;
    process.env.HOME = testDir;
    // os.homedir() reads USERPROFILE on Windows and ignores HOME.
    if (process.platform === "win32") process.env.USERPROFILE = testDir;
    setWindowsGitSourceSetting("bundled");
    setWindowsBashSourceSetting("bundled");
    invalidateGitSourceCache();
  });
  afterEach(() => {
    // Restore absence as absence (assigning undefined would stringify to "undefined").
    if (origHome === undefined) delete process.env.HOME;
    else process.env.HOME = origHome;
    if (origUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = origUserProfile;
    fs.rmSync(testDir, { recursive: true, force: true });
    setWindowsGitSourceSetting("auto");
    setWindowsBashSourceSetting("bundled");
    invalidateGitSourceCache();
  });

  it("F1: PATCH { windowsBashSource: 'host' } succeeds without restart and moves usr\\bin last", () => {
    fs.writeFileSync(configFile, JSON.stringify({ windowsBashSource: "bundled" }));
    expect(pathOf()[1]).toBe(USR); // bundled: usr\bin ahead of System32

    const r = writeConfigPartial({ windowsBashSource: "host" });
    expect(r.success).toBe(true);
    expect(r.restartRequired).toBe(false);

    const parts = pathOf();
    expect(parts.at(-1)).toBe(USR);
    expect(JSON.parse(fs.readFileSync(configFile, "utf-8")).windowsBashSource).toBe("host");
  });

  it("F1: an invalid value is not applied to the live setting", () => {
    writeConfigPartial({ windowsBashSource: "wsl" });
    expect(getActiveGitSource(() => null, opts).bashSetting).toBe("bundled");
  });

  it("F2: startup seed applies the stored value with no config write", () => {
    fs.writeFileSync(configFile, JSON.stringify({ windowsBashSource: "host" }));
    const before = fs.readFileSync(configFile, "utf-8");
    seedWindowsSourceSettings();
    expect(getActiveGitSource(() => null, opts).bashSetting).toBe("host");
    expect(fs.readFileSync(configFile, "utf-8")).toBe(before);
  });
});
});

describe("config-get-mermaid-repair", () => {
/**
 * GET /api/config projects the resolved `mermaidRepair` block (test-plan #E6):
 * served via readConfigRedacted() with no credential-shaped keys.
 * See change: add-mermaid-ai-repair.
 */

let testDir: string;
let origHome: string;

function makeApp(): FastifyInstance {
  const app = Fastify();
  (app as any)._reloadAuth = async () => {};
  registerSystemRoutes(app, {
    sessionManager: {} as never,
    preferencesStore: { flush: () => {} } as never,
    metaPersistence: { flushAll: () => {} } as never,
    config: { port: 8000, piPort: 9999, dev: false } as never,
    networkGuard: (async () => {}) as never,
  } as never);
  return app;
}

function seed(config: Record<string, unknown>): void {
  fs.writeFileSync(path.join(testDir, ".pi", "dashboard", "config.json"), JSON.stringify(config));
}

beforeEach(() => {
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-config-get-mrepair-"));
  fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
  origHome = process.env.HOME!;
  process.env.HOME = testDir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(testDir, { recursive: true, force: true });
});

describe("GET /api/config mermaidRepair", () => {
  it("serves the resolved block with no credential-shaped keys", async () => {
    seed({ port: 8000, mermaidRepair: { enabled: true, model: "anthropic/m" } });
    const app = makeApp();
    const res = await app.inject({ method: "GET", url: "/api/config", remoteAddress: "127.0.0.1" });
    expect(res.statusCode).toBe(200);
    const block = res.json().data.mermaidRepair;
    expect(block).toEqual({ enabled: true, model: "anthropic/m", maxChars: 20000, timeoutMs: 30000 });
    expect(Object.keys(block).some((k) => /key|token|secret/i.test(k))).toBe(false);
    await app.close();
  });

  it("serves disabledReason when enabled without a model", async () => {
    seed({ port: 8000, mermaidRepair: { enabled: true } });
    const app = makeApp();
    const res = await app.inject({ method: "GET", url: "/api/config", remoteAddress: "127.0.0.1" });
    expect(res.json().data.mermaidRepair).toMatchObject({ enabled: false, disabledReason: "no_model" });
    await app.close();
  });
});
});

describe("config-put-editor", () => {
/**
 * PUT /api/config accepts the `editor` section and applies it live
 * (test-plan #E19): stored, read back via GET, no restart, broadcast.
 *
 * See change: gate-changed-on-disk-by-content.
 */

let testDir: string;
let configFile: string;
let origHome: string;
const broadcastToAll = vi.fn();

function makeApp(): FastifyInstance {
  const app = Fastify();
  (app as any)._reloadAuth = async () => {};
  registerSystemRoutes(app, {
    sessionManager: {} as never,
    preferencesStore: { flush: () => {} } as never,
    metaPersistence: { flushAll: () => {} } as never,
    config: { port: 8000, piPort: 9999, dev: false } as never,
    networkGuard: (async () => {}) as never,
    browserGateway: { broadcastToAll },
  } as never);
  return app;
}

beforeEach(() => {
  broadcastToAll.mockClear();
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-config-put-editor-"));
  fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
  configFile = path.join(testDir, ".pi", "dashboard", "config.json");
  fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
  origHome = process.env.HOME!;
  process.env.HOME = testDir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(testDir, { recursive: true, force: true });
});

describe("GET /api/config editor large-file limit backstop", () => {
  // AE21: parser clamps whatever the file holds; JSON.stringify(NaN) writes null.
  const cases: Array<[string, unknown, number]> = [
    ["5000", 5000, 256],
    ["0", 0, 1],
    ["-3", -3, 1],
    ["2.4", 2.4, 2],
    ["2.6", 2.6, 3],
    ['"64"', "64", 10],
    ["null", null, 10],
    ["NaN", Number.NaN, 10],
  ];
  for (const [label, input, expected] of cases) {
    it(`AE21: largeFileLimitMb ${label} -> ${expected}`, async () => {
      fs.writeFileSync(configFile, JSON.stringify({ port: 8000, editor: { largeFileLimitMb: input } }));
      const app = makeApp();
      const get = await app.inject({ method: "GET", url: "/api/config", remoteAddress: "127.0.0.1" });
      expect(get.json().data.editor.largeFileLimitMb).toBe(expected);
      await app.close();
    });
  }

  it("AE21: missing value -> 10", async () => {
    fs.writeFileSync(configFile, JSON.stringify({ port: 8000, editor: {} }));
    const app = makeApp();
    const get = await app.inject({ method: "GET", url: "/api/config", remoteAddress: "127.0.0.1" });
    expect(get.json().data.editor.largeFileLimitMb).toBe(10);
    await app.close();
  });
});

describe("PUT /api/config editor", () => {
  it("stores largeFileLimitMb, serves it on GET, needs no restart, broadcasts config_updated", async () => {
    const app = makeApp();
    const put = await app.inject({
      method: "PUT",
      url: "/api/config",
      payload: { editor: { largeFileLimitMb: 64 } },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().restartRequired).toBeFalsy();
    expect(JSON.parse(fs.readFileSync(configFile, "utf-8")).editor.largeFileLimitMb).toBe(64);

    const get = await app.inject({ method: "GET", url: "/api/config", remoteAddress: "127.0.0.1" });
    expect(get.json().data.editor).toEqual({ largeFileLimitMb: 64 });

    expect(broadcastToAll).toHaveBeenCalledWith({ type: "config_updated", section: "editor" });
    await app.close();
  });

  it("does not broadcast `editor` for an unrelated write", async () => {
    const app = makeApp();
    await app.inject({ method: "PUT", url: "/api/config", payload: { completedFirst: true } });
    expect(broadcastToAll).not.toHaveBeenCalledWith({ type: "config_updated", section: "editor" });
    await app.close();
  });
});
});

describe("config-put-pairing", () => {
/**
 * `PUT /api/config` carries `pairing.acceptLanRequests` (test-plan #E23):
 * a boolean applies live (next knock, no restart) and merges into the existing
 * `pairing` object; a non-boolean is refused with 400 and nothing is persisted.
 *
 * See change: add-lan-knock-pairing (design D14).
 */

let testDir: string;
let configFile: string;
let origHome: string;

function makeApp(): FastifyInstance {
  const app = Fastify();
  (app as any)._reloadAuth = async () => {};
  registerSystemRoutes(app, {
    sessionManager: {} as never,
    preferencesStore: { flush: () => {} } as never,
    metaPersistence: { flushAll: () => {} } as never,
    config: { port: 8000, piPort: 9999, dev: false } as never,
    networkGuard: (async () => {}) as never,
  } as never);
  return app;
}

const raw = () => JSON.parse(fs.readFileSync(configFile, "utf-8"));

beforeEach(() => {
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-config-put-pairing-"));
  fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
  configFile = path.join(testDir, ".pi", "dashboard", "config.json");
  fs.writeFileSync(configFile, JSON.stringify({ port: 8000, pairing: { publicBaseUrls: ["https://pi.example.com"] } }));
  origHome = process.env.HOME!;
  process.env.HOME = testDir;
  resetConfigSnapshot();
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(testDir, { recursive: true, force: true });
  resetConfigSnapshot();
});

describe("#E23 PUT /api/config pairing.acceptLanRequests", () => {
  it("true applies to the next live read without a restart and keeps sibling pairing keys", async () => {
    const app = makeApp();
    expect(liveAcceptLanRequests()).toBe(false);
    const res = await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { acceptLanRequests: true } } });
    expect(res.statusCode).toBe(200);
    expect(res.json().restartRequired).toBeFalsy();
    expect(liveAcceptLanRequests()).toBe(true);
    expect(raw().pairing).toEqual({ publicBaseUrls: ["https://pi.example.com"], acceptLanRequests: true });
    await app.close();
  });

  it("turning it back off is live too", async () => {
    const app = makeApp();
    await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { acceptLanRequests: true } } });
    await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { acceptLanRequests: false } } });
    expect(liveAcceptLanRequests()).toBe(false);
    await app.close();
  });

  it("a non-boolean is 400 and persists nothing", async () => {
    const app = makeApp();
    const before = fs.readFileSync(configFile, "utf-8");
    const res = await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { acceptLanRequests: "yes" } } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain("acceptLanRequests");
    expect(fs.readFileSync(configFile, "utf-8")).toBe(before);
    expect(liveAcceptLanRequests()).toBe(false);
    await app.close();
  });

  it("a pairing patch without acceptLanRequests (public URL edit) keeps the switch", async () => {
    const app = makeApp();
    await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { acceptLanRequests: true } } });
    await app.inject({ method: "PUT", url: "/api/config", payload: { pairing: { publicBaseUrls: ["https://b.example"] } } });
    expect(raw().pairing).toEqual({ publicBaseUrls: ["https://b.example"], acceptLanRequests: true });
    await app.close();
  });
});
});

describe("config-put-session-list", () => {
/**
 * Route-level coverage for the `sessionList` write path of `PUT /api/config`
 * (test-plan #E24, #E25): an invalid `sessionList` patch answers 400 and is
 * never persisted; a valid opt-out lands and reads back live.
 *
 * See change: archive-service-sessions-on-end.
 */

let testDir: string;
let configFile: string;
let origHome: string;

function makeApp(): FastifyInstance {
  const app = Fastify();
  (app as any)._reloadAuth = async () => {};
  registerSystemRoutes(app, {
    sessionManager: {} as never,
    preferencesStore: { flush: () => {} } as never,
    metaPersistence: { flushAll: () => {} } as never,
    config: { port: 8000, piPort: 9999, dev: false } as never,
    networkGuard: (async () => {}) as never,
  } as never);
  return app;
}

beforeEach(() => {
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-config-put-session-list-"));
  fs.mkdirSync(path.join(testDir, ".pi", "dashboard"), { recursive: true });
  configFile = path.join(testDir, ".pi", "dashboard", "config.json");
  fs.writeFileSync(configFile, JSON.stringify({ port: 8000 }));
  origHome = process.env.HOME!;
  process.env.HOME = testDir;
});

afterEach(() => {
  process.env.HOME = origHome;
  fs.rmSync(testDir, { recursive: true, force: true });
});

describe("PUT /api/config sessionList", () => {
  it("rejects a non-boolean archiveServiceSessionsOnEnd with 400 and persists nothing", async () => {
    const app = makeApp();
    const res = await app.inject({
      method: "PUT",
      url: "/api/config",
      payload: { sessionList: { archiveServiceSessionsOnEnd: "yes" } },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain("archiveServiceSessionsOnEnd");
    expect(JSON.parse(fs.readFileSync(configFile, "utf-8")).sessionList).toBeUndefined();
    await app.close();
  });

  it("persists archiveServiceSessionsOnEnd=false and reads it back live (no restart)", async () => {
    const app = makeApp();
    const res = await app.inject({
      method: "PUT",
      url: "/api/config",
      payload: { sessionList: { archiveServiceSessionsOnEnd: false } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().restartRequired).toBeFalsy();
    expect(loadConfig().sessionList.archiveServiceSessionsOnEnd).toBe(false);
    await app.close();
  });
});
});

describe("config-removed-throttle", () => {
/**
 * #E42 (subagent-live-cadence removal): a config file that still carries
 * `subagentTickThrottleMs` loads fine, and the next settings save drops it.
 * See change: move-subagents-to-plugin (10.2).
 */

const realHome = process.env.HOME;
let configFile: string;

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "removed-throttle-"));
  process.env.HOME = home;
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  configFile = join(home, ".pi", "dashboard", "config.json");
});
afterEach(() => {
  process.env.HOME = realHome;
});

describe("removed subagentTickThrottleMs (#E42)", () => {
  it("loads a file carrying the key, then a settings save drops it", () => {
    writeFileSync(
      configFile,
      JSON.stringify({ port: 8123, subagentTickThrottleMs: 500, subagentTickThrottleMigrated: true }),
    );
    expect(loadConfig().port).toBe(8123);

    writeConfigPartial({ autoShutdown: false });

    const saved = JSON.parse(readFileSync(configFile, "utf-8"));
    expect(saved.port).toBe(8123);
    expect(saved.autoShutdown).toBe(false);
    expect(saved).not.toHaveProperty("subagentTickThrottleMs");
    expect(saved).not.toHaveProperty("subagentTickThrottleMigrated");
  });
});
});

describe("config-snapshot-require-local-proof", () => {
/**
 * `liveRequireLocalProof()` is strict by default and reports a present non-boolean value once.
 * See change: close-container-loopback-impersonation (D1; test-plan #E1).
 */

let tmp: string;
let origHome: string | undefined;
const cfg = () => path.join(tmp, ".pi", "dashboard", "config.json");
function seed(data: object) {
  fs.mkdirSync(path.dirname(cfg()), { recursive: true });
  fs.writeFileSync(cfg(), JSON.stringify(data), { mode: 0o600 });
  resetConfigSnapshot();
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cs-rlp-"));
  origHome = process.env.HOME;
  process.env.HOME = tmp;
  resetConfigSnapshot();
});
afterEach(() => {
  process.env.HOME = origHome;
  vi.restoreAllMocks();
  resetConfigSnapshot();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("liveRequireLocalProof (E1)", () => {
  it.each([
    [undefined, true, 0],
    [true, true, 0],
    [false, false, 0],
    ["false", true, 1],
    ["yes", true, 1],
    [null, true, 1],
  ])("%j → %j with %i warning(s) however often it is read", (raw, want, warnings) => {
    seed(raw === undefined ? {} : { requireLocalProof: raw });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(liveRequireLocalProof()).toBe(want);
    expect(liveRequireLocalProof()).toBe(want);
    expect(liveRequireLocalProof()).toBe(want);
    const mine = warn.mock.calls.filter((c) => String(c[0]).includes("requireLocalProof"));
    expect(mine).toHaveLength(warnings);
  });

  it("warns again when the raw value changes to a different invalid value", () => {
    seed({ requireLocalProof: "false" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    liveRequireLocalProof();
    seed({ requireLocalProof: "no" });
    liveRequireLocalProof();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("requireLocalProof"))).toHaveLength(2);
  });
});
});

describe("config-writers-static", () => {
/**
 * Static guard: every config.json writer goes through writeConfigFileSecure (0600).
 * See change: harden-trust-and-credential-boundaries (D4; T-E30).
 */

const PKGS = path.resolve(__dirname, "../../..");
// Reviewed unrelated writers (do not touch config.json).
const ALLOW = new Set([
  "server/src/auth/locked-json-file.ts",
  "server/src/auth/secret-rotation.ts", // raw-writes only local/{token,rotation-epoch,rotation.lock}; config.json goes through writeConfigFileSecure
  "server/src/test-support/trust-mode-home.ts", // test seam: seeds a throwaway $HOME config.json
  "shared/src/doctor-core.ts", // log rotation
  "shared/src/platform/openspec.ts", // ~/.config/openspec/config.json
  "shared/src/tool-registry/overrides.ts", // separate overrides file
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "__tests__" || e.name === "dist") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

describe("config.json writers", () => {
  it("no raw writeFileSync/renameSync in modules that reference the config file", () => {
    const offenders: string[] = [];
    for (const pkg of ["server", "shared", "extension", "electron"]) {
      const root = path.join(PKGS, pkg, "src");
      if (!fs.existsSync(root)) continue;
      for (const f of walk(root)) {
        const rel = path.relative(PKGS, f).split(path.sep).join("/");
        if (ALLOW.has(rel)) continue;
        const src = fs.readFileSync(f, "utf-8");
        if (!/CONFIG_FILE|getConfigFile|["'`]config\.json["'`]/.test(src)) continue;
        if (/\b(writeFileSync|renameSync)\(/.test(src.replace(/function writeConfigFileSecure[\s\S]*?\n}\n/, ""))) {
          offenders.push(rel);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
});
