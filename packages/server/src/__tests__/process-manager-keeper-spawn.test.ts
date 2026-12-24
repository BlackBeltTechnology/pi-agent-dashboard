/**
 * Tests for `spawnHeadless` going through the RPC keeper sidecar.
 *
 * As of change `enable-rpc-keeper-by-default`, the keeper is the only
 * spawn path for `--mode rpc` sessions; the previous flag-on / flag-off
 * matrix has collapsed to a single branch.
 *
 * Drives `spawnPiSession({strategy: "headless"})` with an injected fake
 * KeeperManager and verifies:
 *   - KeeperManager.spawnKeeperFor is called on every headless spawn
 *   - returned SpawnResult.pid is the keeper PID
 *   - env passed to the keeper includes `PI_DASHBOARD_SPAWN_TOKEN`
 *   - keeper failure surfaces as `PI_CRASHED` or `SPAWN_ERRNO`
 */
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { HEAP_FLAG_MARKER_ENV } from "@blackbelt-technology/pi-dashboard-shared/heap-flags.js";
import type { ToolResolver } from "@blackbelt-technology/pi-dashboard-shared/platform/binary-lookup.js";
import { spawnDetached } from "@blackbelt-technology/pi-dashboard-shared/platform/detached-spawn.js";
import { execFileSync } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  KeeperManager,
  KeeperSpawnResult,
} from "../rpc-keeper/keeper-manager.js";
import {
  resetResolver,
  setKeeperManager,
  setResolver,
  spawnPiSession,
  spawnWslTmux,
} from "../spawn-process/process-manager.js";

// E12 (fix-spawned-session-pwd) needs the tmux / wsl-tmux / wt env sinks
// captured. Partial mocks: only the launching entry points are stubbed, every
// other export (waitForNoCrash, buildSafeArgv, …) stays real.
vi.mock("@blackbelt-technology/pi-dashboard-shared/platform/exec.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, execFileSync: vi.fn(), execSync: vi.fn() };
});
vi.mock("@blackbelt-technology/pi-dashboard-shared/platform/detached-spawn.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, spawnDetached: vi.fn() };
});

// Fake resolver returning a fixed pi argv so spawnHeadlessViaKeeper's
// resolvePiCommand() call succeeds. The PI_NOT_FOUND branch is exercised
// in a dedicated test below via `setResolver` with `resolvePi: () => null`.
function makeFakeResolver(piCmd: string[] | null = ["/usr/bin/pi"]): ToolResolver {
  return {
    resolvePi: () => piCmd,
    resolveNode: () => "/usr/bin/node",
    which: () => null,
    buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
  } as unknown as ToolResolver;
}

class FakeKeeperChild extends EventEmitter {
  pid: number;
  unref = vi.fn();
  kill = vi.fn();
  // Never emits "exit" → waitForNoCrash window completes cleanly.
  constructor(pid: number) { super(); this.pid = pid; }
}

interface FakeKeeperManagerState {
  spawnCalls: Array<{ sessionId: string; cwd: string; env: NodeJS.ProcessEnv; piArgs?: string[]; piCmd?: string[] }>;
  killCalls: string[];
  spawnResult: KeeperSpawnResult;
}

function makeFakeKeeperManager(
  state: Partial<FakeKeeperManagerState> & { spawnResult: KeeperSpawnResult },
): { km: KeeperManager; state: FakeKeeperManagerState } {
  const full: FakeKeeperManagerState = {
    spawnCalls: state.spawnCalls ?? [],
    killCalls: state.killCalls ?? [],
    spawnResult: state.spawnResult,
  };
  const km: KeeperManager = {
    sessionsDir: "/fake/sessions",
    spawnKeeperFor: async (sessionId, cwd, env, piArgs, piCmd) => {
      full.spawnCalls.push({ sessionId, cwd, env, piArgs, piCmd });
      return full.spawnResult;
    },
    killKeeper: (sessionId) => {
      full.killCalls.push(sessionId);
      return true;
    },
    discoverExistingKeepers: async () => [],
    isKeeperAlive: () => false,
    sweepKeeperLogs: () => ({ scanned: 0, reclaimedFiles: 0, reclaimedBytes: 0, skippedLive: 0, prunedLaunchLogs: 0 }),
    sweepKeeperLogsAsync: async () => ({ scanned: 0, reclaimedFiles: 0, reclaimedBytes: 0, skippedLive: 0, prunedLaunchLogs: 0 }),
    startPeriodicSweep: () => () => {},
    getKeeperLogStats: () => ({
      totalBytes: 0,
      fileCount: 0,
      largestBytes: 0,
      reclaimedBytes: 0,
      runawayFiles: 0,
      launchLogFiles: 0,
      launchLogBytes: 0,
    }),
  };
  return { km, state: full };
}

let tmpCwd: string;

beforeEach(() => {
  tmpCwd = mkdtempSync(path.join("/tmp", "km-cwd-"));
  // Default: resolver returns a fixed pi argv so spawnHeadlessViaKeeper's
  // PI resolution succeeds. Individual tests override via setResolver.
  setResolver(makeFakeResolver());
});
afterEach(() => {
  setKeeperManager(null);
  resetResolver();
  rmSync(tmpCwd, { recursive: true, force: true });
});

describe("spawnHeadless (headless via keeper)", () => {
  it("routes through KeeperManager on every headless spawn", async () => {
    const fakeChild = new FakeKeeperChild(11111);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 11111,
        sockPath: "/fake/sessions/sid.rpc.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);

    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });

    expect(result.success).toBe(true);
    expect(result.pid).toBe(11111);
    expect(state.spawnCalls).toHaveLength(1);
    expect(state.spawnCalls[0].cwd).toBe(tmpCwd);

    // spawnToken contract (task 5.3): the env passed to the keeper carries
    // PI_DASHBOARD_SPAWN_TOKEN, which the keeper forwards to pi via
    // process.env inheritance.
    expect(state.spawnCalls[0].env.PI_DASHBOARD_SPAWN_TOKEN).toBeDefined();
    expect(typeof state.spawnCalls[0].env.PI_DASHBOARD_SPAWN_TOKEN).toBe("string");
    expect(state.spawnCalls[0].env.PI_DASHBOARD_SPAWN_TOKEN!.length).toBeGreaterThan(0);

    // The returned spawnToken matches what was injected into env.
    expect(result.spawnToken).toBe(state.spawnCalls[0].env.PI_DASHBOARD_SPAWN_TOKEN);

    // Bare-spawn piArgs are at least `--mode rpc`.
    expect(state.spawnCalls[0].piArgs).toBeDefined();
    expect(state.spawnCalls[0].piArgs).toContain("--mode");
    expect(state.spawnCalls[0].piArgs).toContain("rpc");

    // SpawnResult.keeperSockPath populated so callers can pass it to
    // `headlessPidRegistry.register(..., {keeperPid, keeperSockPath})`
    // (Phase 6 contract). See change: add-rpc-stdin-dispatch-with-keeper-sidecar.
    expect(result.keeperSockPath).toBe("/fake/sessions/sid.rpc.sock");

    // Resolved pi argv is forwarded as the 5th positional to spawnKeeperFor
    // so the keeper can spawn pi via the absolute path. See change:
    // fix-rpc-keeper-pi-resolution.
    expect(state.spawnCalls[0].piCmd).toEqual(["/usr/bin/pi"]);
  });

  it("forwards resume flags (sessionFile / mode) to the keeper as piArgs", async () => {
    const fakeChild = new FakeKeeperChild(33333);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 33333,
        sockPath: "/fake/x.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);

    const sessionFile = "/tmp/sess-resume.jsonl";
    const result = await spawnPiSession(tmpCwd, {
      strategy: "headless",
      sessionFile,
      mode: "continue",
    });

    expect(result.success).toBe(true);
    expect(state.spawnCalls).toHaveLength(1);
    const piArgs = state.spawnCalls[0].piArgs ?? [];
    // piArgs MUST carry the session-file flag so resume actually resumes
    // (regression guard: in the first Phase-5 cut the keeper hardcoded
    // ["--mode","rpc"] and resume created a fresh session instead).
    expect(piArgs).toContain("--mode");
    expect(piArgs).toContain("rpc");
    // sessionFlagsToArgv emits the session-file path; the exact flag name
    // (`--session-file`) is verified in spawn-mechanism unit tests; here
    // we only assert the path token is present so we don't double-bind to
    // upstream argv shape.
    expect(piArgs).toContain(sessionFile);
  });

  it("forwards --name to the keeper as piArgs (B.1.4)", async () => {
    // Integration: a named spawn threads `--name <name>` all the way through
    // spawnPiSession → buildHeadlessArgs → sessionFlagsToArgv → the piArgs
    // handed to spawnKeeperFor. See change: adopt-pi-074-080-features.
    const fakeChild = new FakeKeeperChild(44444);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 44444,
        sockPath: "/fake/named.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);

    const result = await spawnPiSession(tmpCwd, { strategy: "headless", name: "review-worktree" });

    expect(result.success).toBe(true);
    expect(state.spawnCalls).toHaveLength(1);
    const piArgs = state.spawnCalls[0].piArgs ?? [];
    expect(piArgs).toContain("--name");
    expect(piArgs[piArgs.indexOf("--name") + 1]).toBe("review-worktree");
    // Still a headless rpc spawn.
    expect(piArgs).toContain("--mode");
    expect(piArgs).toContain("rpc");
  });

  it("returns SPAWN_ERRNO when KeeperManager.spawnKeeperFor reports !success", async () => {
    const { km } = makeFakeKeeperManager({
      spawnResult: { success: false, error: "EACCES on socket bind" },
    });
    setKeeperManager(km);

    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    expect(result.success).toBe(false);
    expect(result.code).toBe("SPAWN_ERRNO");
    expect(result.message).toMatch(/RPC keeper/);
    expect(result.message).toMatch(/EACCES/);
  });

  it("returns PI_CRASHED when keeper exits within the crash window", async () => {
    // A child that emits "exit" inside 300 ms triggers the waitForNoCrash gate.
    const fakeChild = new FakeKeeperChild(22222);
    setTimeout(() => fakeChild.emit("exit", 1, null), 20);

    const { km } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 22222,
        sockPath: "/fake/sessions/sid.rpc.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);

    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    expect(result.success).toBe(false);
    expect(result.code).toBe("PI_CRASHED");
    expect(result.message).toMatch(/crash window/);
  });

  it("returns PI_NOT_FOUND when resolver fails to resolve pi (keeper NOT spawned)", async () => {
    // See change: fix-rpc-keeper-pi-resolution. Mirrors the non-keeper
    // headless branch behavior: fail fast before any keeper-spawn side-effect.
    setResolver(makeFakeResolver(null));
    const { km, state } = makeFakeKeeperManager({
      spawnResult: { success: true, pid: 1, sockPath: "/fake/x.sock" },
    });
    setKeeperManager(km);

    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    expect(result.success).toBe(false);
    expect(result.code).toBe("PI_NOT_FOUND");
    expect(result.message).toMatch(/pi binary not found/);
    // Keeper subprocess MUST NOT be spawned when pi cannot be resolved.
    expect(state.spawnCalls).toEqual([]);
  });

});

// ── keeperLog config → spawn env (test-plan #E6) ──────────────────────────
// The keeper is CJS-pure and cannot import the shared config, so maxBytes /
// checkIntervalMs ride the spawn env as PI_KEEPER_LOG_* vars, set per spawn
// from `loadConfig().keeperLog` (spawn-time read per D7). Seeded via a real
// config.json under the isolated HOME — the same shape the composition root
// reads in production.
// See change: fix-runaway-keeper-log-growth (task 1.4).
import fs from "node:fs";
import os from "node:os";
// Source-relative (not the package name) so tsc sees the NEW fields — the
// workspace resolution for the package name still points at the last build.
import { DEFAULT_KEEPER_LOG } from "../../../shared/src/config.js";

describe("spawnHeadless — keeperLog env plumbing (E6)", () => {
  const ABSENT = Symbol("absent");
  let configBackup: string | typeof ABSENT | null = null;

  function configPath(): string {
    // HOME is ephemeral (setup-home global setup), so this never touches the
    // real user config.
    return path.join(os.homedir(), ".pi", "dashboard", "config.json");
  }

  function seedKeeperLog(keeperLog: Record<string, unknown>): void {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    const present = fs.existsSync(configPath());
    if (configBackup === null) configBackup = present ? fs.readFileSync(configPath(), "utf-8") : ABSENT;
    const existing = present ? JSON.parse(fs.readFileSync(configPath(), "utf-8")) : {};
    fs.writeFileSync(configPath(), JSON.stringify({ ...existing, keeperLog }));
  }

  afterEach(() => {
    if (configBackup === null) return;
    if (configBackup === ABSENT) fs.rmSync(configPath(), { force: true });
    else fs.writeFileSync(configPath(), configBackup);
    configBackup = null;
  });

  async function spawnHeadlessCapturingEnv(): Promise<NodeJS.ProcessEnv> {
    const fakeChild = new FakeKeeperChild(55555);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 55555,
        sockPath: "/fake/sessions/e6.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);
    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    expect(result.success).toBe(true);
    expect(state.spawnCalls).toHaveLength(1);
    return state.spawnCalls[0].env;
  }

  it("env carries PI_KEEPER_LOG_MAX_BYTES / _CHECK_INTERVAL_MS from config.keeperLog", async () => {
    seedKeeperLog({ maxBytes: 65536, checkIntervalMs: 250 });
    const env = await spawnHeadlessCapturingEnv();
    expect(env.PI_KEEPER_LOG_MAX_BYTES).toBe("65536");
    expect(env.PI_KEEPER_LOG_CHECK_INTERVAL_MS).toBe("250");
  });

  it("env carries the documented defaults when config omits keeperLog", async () => {
    seedKeeperLog({});
    const env = await spawnHeadlessCapturingEnv();
    expect(env.PI_KEEPER_LOG_MAX_BYTES).toBe(String(DEFAULT_KEEPER_LOG.maxBytes));
    expect(env.PI_KEEPER_LOG_CHECK_INTERVAL_MS).toBe(String(DEFAULT_KEEPER_LOG.checkIntervalMs));
  });

  it("values ride ALONGSIDE PI_KEEPER_CAPTURE_PI_OUTPUT (not instead of it)", async () => {
    seedKeeperLog({ capturePiOutput: true, maxBytes: 65536, checkIntervalMs: 250 });
    const env = await spawnHeadlessCapturingEnv();
    expect(env.PI_KEEPER_CAPTURE_PI_OUTPUT).toBe("1");
    expect(env.PI_KEEPER_LOG_MAX_BYTES).toBe("65536");
    expect(env.PI_KEEPER_LOG_CHECK_INTERVAL_MS).toBe("250");
  });

  // ── The toggle is the only switch (keeper-log-toggle-gates-all-output) ──
  it("E8: an inherited env var (any case) cannot enable logging when the toggle is off", async () => {
    seedKeeperLog({ capturePiOutput: false });
    const keys = ["PI_KEEPER_CAPTURE_PI_OUTPUT", "pi_keeper_capture_pi_output"];
    const prior = keys.map((k) => process.env[k]);
    for (const k of keys) process.env[k] = "1";
    try {
      const env = await spawnHeadlessCapturingEnv();
      expect(Object.keys(env).filter((k) => k.toUpperCase() === "PI_KEEPER_CAPTURE_PI_OUTPUT")).toEqual([]);
      // The sanitizing works on a copy — the server's own env is untouched.
      for (const k of keys) expect(process.env[k]).toBe("1");
    } finally {
      keys.forEach((k, i) => {
        if (prior[i] === undefined) delete process.env[k];
        else process.env[k] = prior[i];
      });
    }
  });

  it("E9: config on sets PI_KEEPER_CAPTURE_PI_OUTPUT=1", async () => {
    seedKeeperLog({ capturePiOutput: true });
    const env = await spawnHeadlessCapturingEnv();
    expect(env.PI_KEEPER_CAPTURE_PI_OUTPUT).toBe("1");
  });

  async function spawnHeadlessCrashing() {
    const fakeChild = new FakeKeeperChild(66666);
    setTimeout(() => fakeChild.emit("exit", 1, null), 20);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 66666,
        sockPath: "/fake/sessions/x.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);
    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    return { result, transportId: state.spawnCalls[0].sessionId };
  }

  it("X6: PI_CRASHED with capture off names the toggle, not a log file", async () => {
    seedKeeperLog({ capturePiOutput: false });
    const { result } = await spawnHeadlessCrashing();
    expect(result.code).toBe("PI_CRASHED");
    expect(result.message).toContain("code 1");
    expect(result.message).toContain("Capture pi session output");
    expect(result.message).not.toContain("keeper-");
    expect(result.stderr).toBeUndefined();
  });

  it("X7: PI_CRASHED with capture on names both keeper log files", async () => {
    seedKeeperLog({ capturePiOutput: true });
    const { result, transportId } = await spawnHeadlessCrashing();
    expect(result.code).toBe("PI_CRASHED");
    expect(result.message).toContain("code 1");
    expect(result.message).toContain(`keeper-${transportId}.log`);
    expect(result.message).toContain(`keeper-launch-${transportId}.log`);
  });
});

// ── Heap ceiling rides the pi invocation, never the keeper ────────────────
// The keeper re-passes its own environment to pi, so an env-borne cap would
// bind the supervisor too. Putting the flags in the invocation the keeper
// spawns pi from is what keeps the keeper uncapped (design D3a, D5).
// See change: bound-session-heap-and-gc-telemetry (task 5.1).
describe("headless heap delivery", () => {
  async function spawnHeadlessCapturing(piCmd: string[]) {
    setResolver(makeFakeResolver(piCmd));
    const fakeChild = new FakeKeeperChild(31313);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 31313,
        sockPath: "/fake/sessions/sid.rpc.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    setKeeperManager(km);
    const result = await spawnPiSession(tmpCwd, { strategy: "headless" });
    expect(result.success).toBe(true);
    return state.spawnCalls[0];
  }

  it("puts the ceiling in the invocation the keeper spawns pi from", async () => {
    const call = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
    expect(call.piCmd).toEqual([
      "/usr/bin/node",
      "--max-old-space-size=512",
      "/abs/cli.js",
    ]);
  });

  it("never caps the keeper's own launch with the SESSION ceiling", async () => {
    const call = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
    // The 512 ceiling is in the invocation (above) and must not also be in the
    // environment the keeper itself runs under.
    expect(call.env.NODE_OPTIONS ?? "").not.toContain("--max-old-space-size=512");
  });

  it("strips the dashboard's OWN inherited flag from the keeper env", async () => {
    const ours = "--max-old-space-size=8192";
    const priorOptions = process.env.NODE_OPTIONS;
    const priorMarker = process.env[HEAP_FLAG_MARKER_ENV];
    process.env.NODE_OPTIONS = `--enable-source-maps ${ours}`;
    process.env[HEAP_FLAG_MARKER_ENV] = ours;
    try {
      const call = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
      expect(call.env.NODE_OPTIONS).toBe("--enable-source-maps");
      expect(call.env[HEAP_FLAG_MARKER_ENV]).toBeUndefined();
    } finally {
      if (priorOptions === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = priorOptions;
      if (priorMarker === undefined) delete process.env[HEAP_FLAG_MARKER_ENV];
      else process.env[HEAP_FLAG_MARKER_ENV] = priorMarker;
    }
  });

  it("leaves pi's own args out of the heap rewrite", async () => {
    const call = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
    expect(call.piArgs).toEqual(["--mode", "rpc"]);
  });

  // test-plan #X9 — a reload is a server-side kill plus a FRESH
  // `spawnPiSession`, and the keeper spawns pi exactly once and dies with it.
  // So "the replacement adopts the new ceiling" reduces to "the invocation is
  // rebuilt from CURRENT configuration on every spawn" — a cached read would
  // leave a reloaded session on the old value with nothing to show for it.
  it("rebuilds the invocation from current config on every spawn", async () => {
    const configPath = path.join(os.homedir(), ".pi", "dashboard", "config.json");
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const restore = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf-8") : null;
    try {
      fs.writeFileSync(configPath, JSON.stringify({ sessionHeap: { maxOldSpaceMb: 512 } }));
      const first = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
      expect(first.piCmd).toContain("--max-old-space-size=512");

      fs.writeFileSync(configPath, JSON.stringify({ sessionHeap: { maxOldSpaceMb: 1024 } }));
      const second = await spawnHeadlessCapturing(["/usr/bin/node", "/abs/cli.js"]);
      expect(second.piCmd).toContain("--max-old-space-size=1024");
      expect(second.piCmd).not.toContain("--max-old-space-size=512");
    } finally {
      if (restore === null) fs.rmSync(configPath, { force: true });
      else fs.writeFileSync(configPath, restore);
    }
  });
});

// test-plan #E12 — every mechanism hands its sink an env whose PWD names the
// canonical spawn cwd, even when the server env carries a stale one.
// See change: fix-spawned-session-pwd.
describe("PWD at every spawn sink (E12)", () => {
  const realPlatform = process.platform;
  const setPlatform = (p: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: p });

  beforeEach(() => {
    vi.stubEnv("PWD", "/launch/dir");
    vi.mocked(execFileSync).mockReset();
    vi.mocked(spawnDetached).mockReset();
    vi.mocked(spawnDetached).mockResolvedValue({ ok: true, pid: 4242 } as never);
    setResolver({
      resolvePi: () => ["/usr/bin/node", "/opt/pi/cli.js"],
      resolveNode: () => "/usr/bin/node",
      which: (name: string) => (name === "tmux" ? "/usr/bin/tmux" : name === "wt" ? "C:\\wt.exe" : null),
      buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
    } as unknown as ToolResolver);
    const fakeChild = new FakeKeeperChild(7777);
    const { km, state } = makeFakeKeeperManager({
      spawnResult: {
        success: true,
        pid: 7777,
        sockPath: "/fake/sessions/pwd.sock",
        process: fakeChild as unknown as import("node:child_process").ChildProcess,
      },
    });
    sink = state;
    setKeeperManager(km);
  });
  afterEach(() => {
    setPlatform(realPlatform);
    vi.unstubAllEnvs();
  });

  let sink: FakeKeeperManagerState;

  const envOfExecFile = () => vi.mocked(execFileSync).mock.calls[0]?.[2]?.env as NodeJS.ProcessEnv;

  it.each([
    [
      "tmux",
      async (cwd: string) => {
        setPlatform("linux");
        await spawnPiSession(cwd, { strategy: "tmux" });
        return envOfExecFile();
      },
    ],
    [
      "wsl-tmux",
      async (cwd: string) => {
        spawnWslTmux(cwd, { spawnToken: "t" });
        return envOfExecFile();
      },
    ],
    [
      "wt",
      async (cwd: string) => {
        setPlatform("win32");
        await spawnPiSession(cwd, { strategy: "tmux" });
        return vi.mocked(spawnDetached).mock.calls[0]?.[0]?.env as NodeJS.ProcessEnv;
      },
    ],
    [
      "headless",
      async (cwd: string) => {
        await spawnPiSession(cwd, { strategy: "headless" });
        return sink.spawnCalls[0]?.env;
      },
    ],
    [
      "ACP childCmd",
      async (cwd: string) => {
        await spawnPiSession(cwd, { childCmd: ["/usr/bin/node", "/srv/bin/acp-bridge.mjs", "--agent", "x"] });
        return sink.spawnCalls[0]?.env;
      },
    ],
  ])("%s", async (_label, run) => {
    const env = await run(tmpCwd);
    expect(env).toBeDefined();
    expect(env.PWD).toBe(fs.realpathSync(tmpCwd));
  });
});
