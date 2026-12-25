import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ToolResolver } from "@blackbelt-technology/pi-dashboard-shared/platform/binary-lookup.js";
import { execFileSync, execSync } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildHeadlessArgs,
  buildInteractivePiArgs,
  buildSpawnEnv,
  buildTmuxCommand,
  resetResolver,
  type SessionOptions,
  setResolver,
  setSpawnDashboardPiPort,
  spawnPiSession,
  spawnTmux,
  spawnWslTmux,
} from "../spawn-process/process-manager.js";
import {
  _resetSpawnEnvContributorsForTests,
  registerSpawnEnvContributor,
} from "../spawn-process/spawn-env-contributors.js";

// Mock the exec module but keep the REAL buildSafeArgv (its win32/cmd branch
// logic is what the WSL argv-shape assertion depends on) and the real
// spawn/exec wrappers. Only the sync entry points are stubbed so spawnTmux /
// spawnWslTmux never actually launch a process.
vi.mock("@blackbelt-technology/pi-dashboard-shared/platform/exec.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    execSync: vi.fn(),
    spawnSync: vi.fn().mockReturnValue({ status: 1, stdout: "", stderr: "" }),
    execFileSync: vi.fn(),
  };
});

const mockExecFileSync = vi.mocked(execFileSync);
const mockExecSync = vi.mocked(execSync);

// Note: platform-dispatch tests live in packages/shared/src/__tests__/
// spawn-mechanism.test.ts. `detectPlatform` was removed in change:
// consolidate-windows-spawn-and-platform-handlers — its job is now
// owned by platform/spawn-mechanism.ts `selectMechanism`.

// context-mode bridge-internal vars are true-unset in the pane (add-context-mode-settings-plugin D6).
const UNSET_PREFIX =
  "env -u CONTEXT_MODE_BRIDGE_DEPTH -u CONTEXT_MODE_BRIDGE_IDLE_MS " +
  "-u PI_DASHBOARD_ELECTRON_INSTANCE -u PI_DASHBOARD_RUNTIME_ID -u PI_DASHBOARD_RUNTIME_ORIGIN -u PI_DASHBOARD_EXTENSION_DIR ";

describe("Process Manager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("buildTmuxCommand", () => {
    it("should create new session when no pi-dashboard session exists", () => {
      const cmd = buildTmuxCommand("/home/user/project", false);
      expect(cmd).toContain("new-session");
      expect(cmd).toContain("pi-dashboard");
      expect(cmd).not.toContain("new-window");
    });

    it("should create new window when pi-dashboard session exists", () => {
      const cmd = buildTmuxCommand("/home/user/project", true);
      expect(cmd).toContain("new-window");
      expect(cmd).not.toContain("new-session");
    });

    // (test-plan #E12) A pane inherits the tmux SERVER's env, so the endpoint
    // pin must ride per-window `-e` like the spawn token. See change:
    // fix-gateway-socket-stale-owner (D6).
    it.each([true, false])("passes the endpoint pins via -e (session exists: %s)", (exists) => {
      const unix = buildTmuxCommand("/p", exists, { spawnToken: "tok" } as never, ["pi"], "", {
        url: "ws://localhost:9999",
        socket: "/h/gateway-9999.sock",
      });
      expect(unix).toContain("PI_DASHBOARD_URL=ws://localhost:9999");
      expect(unix).toContain("PI_DASHBOARD_SOCKET=/h/gateway-9999.sock");

      const fb = buildTmuxCommand("/p", exists, undefined, ["pi"], "", { url: "ws://127.0.0.1:9999" });
      expect(fb).toContain("PI_DASHBOARD_URL=ws://127.0.0.1:9999");
      // Empty = unset: cancels a stale value inherited from the tmux server.
      expect(fb).toContain("PI_DASHBOARD_SOCKET=");
    });

    it("adds no endpoint pin when none is given", () => {
      expect(buildTmuxCommand("/p", true).join(" ")).not.toMatch(/PI_DASHBOARD_(URL|SOCKET)/);
    });

    // (test-plan #E11) A pane inherits the tmux SERVER's env, so the bridge
    // activation stamp rides per-window `-e` unconditionally. See change:
    // add-bridge-env-opt-out (D5).
    describe.each([true, false])("stamps PI_DASHBOARD_BRIDGE=on (session exists: %s)", (exists) => {
      it.each([
        ["no options", () => buildTmuxCommand("/p", exists)],
        [
          "token + endpoint + heap",
          () =>
            buildTmuxCommand("/p", exists, { spawnToken: "tok" } as never, ["pi"], "--max-old-space-size=4096", {
              url: "ws://localhost:9999",
              socket: "/h/gateway-9999.sock",
            }),
        ],
      ])("%s", (_label, build) => {
        const cmd = build();
        const idxs = cmd.flatMap((a, i) => (a === "PI_DASHBOARD_BRIDGE=on" ? [i] : []));
        expect(idxs).toHaveLength(1);
        expect(cmd[idxs[0] - 1]).toBe("-e");
        expect(idxs[0]).toBeLessThan(cmd.indexOf("-c"));
      });
    });

    it("should not set PI_DASHBOARD_SPAWNED env var", () => {
      const cmd = buildTmuxCommand("/home/user/project", false);
      expect(cmd).not.toContain("PI_DASHBOARD_SPAWNED");
    });

    // ── Heap ceiling per window (change: bound-session-heap-and-gc-telemetry) ─
    // A pane's environment comes from the long-lived tmux SERVER, so the only
    // thing that reaches it is tmux's own per-window `-e` — the same mechanism
    // the spawn token already depends on (design D3). Task 6.1 / manual X13.
    it("delivers the ceiling as a per-window -e NODE_OPTIONS pair", () => {
      const cmd = buildTmuxCommand(
        "/home/user/project",
        false,
        undefined,
        ["pi"],
        "--max-old-space-size=512",
      );
      const i = cmd.indexOf("NODE_OPTIONS=--max-old-space-size=512");
      expect(i).toBeGreaterThan(0);
      expect(cmd[i - 1]).toBe("-e");
    });

    it("keeps the ceiling alongside the existing spawn-token -e pair", () => {
      const cmd = buildTmuxCommand(
        "/home/user/project",
        true,
        { spawnToken: "tok-1" },
        ["pi"],
        "--max-old-space-size=512",
      );
      expect(cmd).toContain("PI_DASHBOARD_SPAWN_TOKEN=tok-1");
      expect(cmd).toContain("NODE_OPTIONS=--max-old-space-size=512");
      // token + heap + the unconditional marker cancel (loopback-credential-proof) + the unconditional bridge stamp (add-bridge-env-opt-out D5).
      expect(cmd.filter((a) => a === "-e")).toHaveLength(5);
    });

    it("emits no -e NODE_OPTIONS pair when no ceiling is configured", () => {
      const cmd = buildTmuxCommand("/home/user/project", false, undefined, ["pi"], "");
      expect(cmd.some((a) => a.startsWith("NODE_OPTIONS="))).toBe(false);
    });

    it("leaves the wsl-tmux invocation literal so `pi` resolves in the guest", () => {
      const cmd = buildTmuxCommand(
        "/home/user/project",
        false,
        undefined,
        ["pi"],
        "--max-old-space-size=512",
      );
      // A host-resolved node path would name a binary that does not exist
      // inside WSL, which is why the ceiling rides `-e` and not argv here.
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi");
    });

    it("carries cwd with spaces as a literal -c element, no quoting", () => {
      const cwd = "/home/user/my project";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd[cmd.indexOf("-c") + 1]).toBe(cwd);
      expect(cmd).not.toContain("cd");
    });

    it("carries cwd with semicolons as a literal element", () => {
      const cwd = "/tmp/test; rm -rf /";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd[cmd.indexOf("-c") + 1]).toBe(cwd);
    });

    it("carries cwd with backticks as a literal element", () => {
      const cwd = "/tmp/`whoami`";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd[cmd.indexOf("-c") + 1]).toBe(cwd);
    });

    it("should shell-escape sessionFile with special characters in the pane command", () => {
      const cmd = buildTmuxCommand("/home/user/project", true, {
        sessionFile: "/path/to/my session; cat /etc/passwd",
        mode: "continue",
      });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --session '/path/to/my session; cat /etc/passwd'");
    });

    it("should not double-quote safe paths (cwd is a raw argv element)", () => {
      const cwd = "/home/user/project";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd.filter(e => e === cwd).length).toBe(1);
      expect(cmd).not.toContain("cd");
      expect(cmd).not.toContain("&&");
    });

    it("should include --session flag for continue mode", () => {
      const cmd = buildTmuxCommand("/home/user/project", true, {
        sessionFile: "/path/to/session.jsonl",
        mode: "continue",
      });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --session /path/to/session.jsonl");
    });

    it("should include --fork flag for fork mode", () => {
      const cmd = buildTmuxCommand("/home/user/project", true, {
        sessionFile: "/path/to/session.jsonl",
        mode: "fork",
      });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --fork /path/to/session.jsonl");
    });

    it("should not include session flags when no options provided", () => {
      const cmd = buildTmuxCommand("/home/user/project", false);
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi");
    });

    it("should create new session for continue mode when no tmux session exists", () => {
      const cmd = buildTmuxCommand("/home/user/project", false, {
        sessionFile: "/path/to/session.jsonl",
        mode: "continue",
      });
      expect(cmd).toContain("new-session");
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --session /path/to/session.jsonl");
    });
  });

  // (test-plan #E9) every strategy funnels through `sessionFlagsToArgv`, so the
  // flag reaches headless, interactive and the tmux pane command.
  // See change: spawn-scope-no-mcp.
  describe("noMcp passthrough (spawn-scope-no-mcp E9)", () => {
    it("headless, interactive and tmux argv all carry --no-mcp", () => {
      expect(buildHeadlessArgs({ noMcp: true })).toEqual(["--mode", "rpc", "--no-mcp"]);
      expect(buildInteractivePiArgs({ noMcp: true })).toEqual(["--no-mcp"]);
      const tmux = buildTmuxCommand("/p", false, { noMcp: true } as never);
      expect(tmux.join(" ")).toContain(`${UNSET_PREFIX}pi --no-mcp`);
    });

    it("absent noMcp leaves every argv unchanged", () => {
      expect(buildHeadlessArgs({})).toEqual(["--mode", "rpc"]);
      expect(buildInteractivePiArgs({})).toEqual([]);
      expect(buildTmuxCommand("/p", false).join(" ")).not.toContain("--no-mcp");
    });
  });

  // (test-plan #E8) a valid model with shell-significant chars stays ONE escaped
  // pane token. See change: redesign-directory-home-split.
  describe("model/thinking passthrough (redesign-directory-home-split E8)", () => {
    it("tmux pane command carries the model as one shellEscaped token", () => {
      const cmd = buildTmuxCommand("/p", false, { model: "a/b@c+d", thinking: "high" } as never);
      const pane = cmd[cmd.length - 1] ?? "";
      expect(pane).toContain(`${UNSET_PREFIX}pi --model 'a/b@c+d' --thinking high`);
      expect(pane).not.toMatch(/--model a\/b@c\+d/);
    });

    it("headless argv carries --model and --thinking", () => {
      expect(buildHeadlessArgs({ model: "a/b", thinking: "low" })).toEqual([
        "--mode",
        "rpc",
        "--model",
        "a/b",
        "--thinking",
        "low",
      ]);
    });
  });

  describe("buildHeadlessArgs", () => {
    it("should return --mode rpc for fresh session", () => {
      const args = buildHeadlessArgs();
      expect(args).toEqual(["--mode", "rpc"]);
    });

    it("should include --session for continue mode", () => {
      const args = buildHeadlessArgs({
        sessionFile: "/path/to/session.jsonl",
        mode: "continue",
      });
      expect(args).toEqual(["--mode", "rpc", "--session", "/path/to/session.jsonl"]);
    });

    it("should include --fork for fork mode", () => {
      const args = buildHeadlessArgs({
        sessionFile: "/path/to/session.jsonl",
        mode: "fork",
      });
      expect(args).toEqual(["--mode", "rpc", "--fork", "/path/to/session.jsonl"]);
    });

    it("should not include session flags when no options", () => {
      const args = buildHeadlessArgs({});
      expect(args).toEqual(["--mode", "rpc"]);
    });
  });

  describe("spawnPiSession", () => {
    it("should return error for non-existent directory", async () => {
      const result = await spawnPiSession("/tmp/definitely-does-not-exist-" + Date.now());
      expect(result.success).toBe(false);
      expect(result.message).toContain("Directory does not exist");
    });
  });

  describe("SessionOptions strategy field", () => {
    it("should accept tmux strategy", () => {
      const opts: SessionOptions = { strategy: "tmux" };
      expect(opts.strategy).toBe("tmux");
    });

    it("should accept headless strategy", () => {
      const opts: SessionOptions = { strategy: "headless" };
      expect(opts.strategy).toBe("headless");
    });

    it("should allow strategy with session file options", () => {
      const opts: SessionOptions = {
        strategy: "headless",
        sessionFile: "/path/to/session.jsonl",
        mode: "continue",
      };
      const args = buildHeadlessArgs(opts);
      expect(args).toEqual(["--mode", "rpc", "--session", "/path/to/session.jsonl"]);
    });
  });

  describe("buildSpawnEnv", () => {
    it("should prepend managed bin to PATH", () => {
      const env = buildSpawnEnv({ PATH: "/usr/bin" });
      expect(env.PATH).toMatch(/\.pi-dashboard.*node_modules.*\.bin/);
      expect(env.PATH).toContain("/usr/bin");
    });

    it("should not duplicate managed bin if already present", () => {
      const managedBin = require("path").join(require("os").homedir(), ".pi-dashboard", "node_modules", ".bin");
      const env = buildSpawnEnv({ PATH: `${managedBin}:/usr/bin` });
      // Managed bin should appear exactly once
      const parts = env.PATH!.split(":");
      const managedCount = parts.filter(p => p === managedBin).length;
      expect(managedCount).toBe(1);
    });
  });

  describe("electronMode", () => {
    it("should force headless spawn when electronMode is true", async () => {
      // electronMode should bypass tmux detection and use headless directly
      // We test by calling with a non-existent dir to get a quick error without spawning
      const result = await spawnPiSession("/nonexistent-path-12345", { electronMode: true });
      expect(result.success).toBe(false);
      expect(result.message).toContain("does not exist");
    });
  });

  // ── Fork/continue option forwarding ──────────────────────────────────────
  // Regression guard for B1/B2: Windows WSL/cmd fallback used to drop
  // sessionFile + mode silently. buildTmuxCommand and buildHeadlessArgs
  // both go through `sessionFlagsToArgv`; make sure neither drops.
  describe("session-flag forwarding", () => {
    it("buildHeadlessArgs includes --fork for fork mode", () => {
      const args = buildHeadlessArgs({ sessionFile: "C:\\x\\session.jsonl", mode: "fork" });
      expect(args).toEqual(["--mode", "rpc", "--fork", "C:\\x\\session.jsonl"]);
    });

    it("buildHeadlessArgs includes --session for continue mode", () => {
      const args = buildHeadlessArgs({ sessionFile: "/s/abc.jsonl", mode: "continue" });
      expect(args).toEqual(["--mode", "rpc", "--session", "/s/abc.jsonl"]);
    });

    it("buildHeadlessArgs omits session flags when absent", () => {
      const args = buildHeadlessArgs({});
      expect(args).toEqual(["--mode", "rpc"]);
    });

    it("buildTmuxCommand includes --fork in the pi command", () => {
      const cmd = buildTmuxCommand("/project", false, { sessionFile: "/s/abc.jsonl", mode: "fork" });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --fork /s/abc.jsonl");
    });

    it("buildTmuxCommand includes --session in the pi command", () => {
      const cmd = buildTmuxCommand("/project", false, { sessionFile: "/s/abc.jsonl", mode: "continue" });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --session /s/abc.jsonl");
    });

    it("buildTmuxCommand with special-character sessionFile still shell-escapes", () => {
      const cmd = buildTmuxCommand("/project", false, {
        sessionFile: "/s/with space.jsonl",
        mode: "fork",
      });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --fork '/s/with space.jsonl'");
    });
  });

  // ── Command-injection regression (change: fix-tmux-cwd-command-injection) ──

  describe("buildTmuxCommand: hostile cwd is a literal argv element", () => {
    it("E1: command-substitution cwd is strictly equal to input, after -c", () => {
      const cwd = "/tmp/$(touch /tmp/PWNED) dir";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd[cmd.indexOf("-c") + 1]).toBe(cwd);
      expect(cmd.filter(e => e.includes("'") && e.includes(cwd)).length).toBe(0);
    });

    it("E2: quote/separator cwd is exactly one verbatim element", () => {
      const cwd = `/tmp/a"b'c;d e&f`;
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd.filter(e => e === cwd).length).toBe(1);
      // No other element may contain the cwd text (it is not interpolated anywhere else).
      expect(cmd.filter(e => e.includes(cwd)).length).toBe(1);
    });

    it("E3: pane command carries no cd, no &&, and no cwd", () => {
      const cwd = "/tmp/$(id) x";
      const cmd = buildTmuxCommand(cwd, false);
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi");
      expect(cmd).not.toContain("cd");
      expect(cmd.filter(e => e.includes("&&")).length).toBe(0);
      expect(cmd.filter(e => e.includes("/tmp/$(id) x") && e !== cwd).length).toBe(0);
    });

    it("E4: flag value stays one escaped token, pane stays ONE element", () => {
      const cmd = buildTmuxCommand("/p", false, {
        sessionFile: "/s/a$(id);x .jsonl",
        mode: "continue",
      });
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "pi --session '/s/a$(id);x .jsonl'");
      // The pane command is a single argv element, not split by the flag's spaces.
      expect(cmd[cmd.length - 1].split(" ").length).toBeGreaterThan(1);
    });

    it("E5: decision table — subcommand/token/flags as discrete elements", () => {
      const rows: Array<[boolean, string | undefined, SessionOptions | undefined]> = [
        [true, undefined, undefined],
        [true, "tok", undefined],
        [true, undefined, { sessionFile: "/s/a.jsonl", mode: "continue" }],
        [true, "tok", { sessionFile: "/s/a.jsonl", mode: "continue" }],
        [false, undefined, undefined],
        [false, "tok", undefined],
        [false, undefined, { sessionFile: "/s/a.jsonl", mode: "continue" }],
        [false, "tok", { sessionFile: "/s/a.jsonl", mode: "continue" }],
      ];
      for (const [sessionExists, spawnToken, flags] of rows) {
        const cmd = buildTmuxCommand("/p", sessionExists, { ...flags, spawnToken });
        if (sessionExists) {
          expect(cmd).toContain("new-window");
          expect(cmd).toContain("-t");
          expect(cmd).not.toContain("new-session");
          expect(cmd).not.toContain("-d");
        } else {
          expect(cmd).toContain("new-session");
          expect(cmd).toContain("-d");
          expect(cmd).toContain("-s");
          expect(cmd).not.toContain("new-window");
        }
        const eIdx = cmd.indexOf("-e");
        if (spawnToken) {
          expect(eIdx).toBeGreaterThanOrEqual(0);
          expect(cmd[eIdx + 1]).toBe(`PI_DASHBOARD_SPAWN_TOKEN=${spawnToken}`);
        } else {
          // Only the unconditional bridge stamp (add-bridge-env-opt-out D5) and the
          // unconditional empty cancels of the server-proof marker (loopback-credential-proof
          // D7) and the CLI tools folder (bundle-agent-cli-tools D6).
          expect(cmd.filter((a) => a === "-e")).toHaveLength(3);
          expect(cmd).toContain("PI_DASHBOARD_TOOLS_DIR=");
          expect(cmd).toContain("PI_DASHBOARD_BRIDGE=on");
          expect(cmd).toContain("PI_DASHBOARD_REQUIRE_SERVER_PROOF=");
          expect(cmd.filter(e => e.startsWith("PI_DASHBOARD_SPAWN_TOKEN=")).length).toBe(0);
        }
      }
    });

    it("E6: piInvocation parameter is escaped into the pane; default is pi", () => {
      const piInvocation = ["/usr/local/bin/node", "/opt/pi/cli.js"];
      const cmd = buildTmuxCommand("/p", false, undefined, piInvocation);
      expect(cmd[cmd.length - 1]).toBe(UNSET_PREFIX + "/usr/local/bin/node /opt/pi/cli.js");
      expect(buildTmuxCommand("/p", false)[buildTmuxCommand("/p", false).length - 1]).toBe(UNSET_PREFIX + "pi");
    });

    it("E7: degenerate paths are each one strictly-equal element, no throw", () => {
      for (const cwd of ["/", "/tmp/trailing\\", "/tmp/  double  space  "]) {
        const cmd = buildTmuxCommand(cwd, false);
        expect(cmd[cmd.indexOf("-c") + 1]).toBe(cwd);
        expect(cmd.filter(e => e === cwd).length).toBe(1);
      }
    });
  });

  describe("spawnTmux: argv execution without a shell", () => {
    // spawnTmux now resolves the pi runtime and carries its argv into the pane
    // (change: select-pi-runtime-install, D9), so a deterministic resolver is
    // needed or the PI_NOT_FOUND guard trips before execFileSync.
    beforeEach(() => {
      setResolver({
        resolvePi: () => ["/usr/bin/node", "/opt/pi/dist/cli.js"],
        resolveNode: () => "/usr/bin/node",
        which: () => null,
        buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
      } as unknown as ToolResolver);
    });
    afterEach(() => resetResolver());

    it("D9: carries the registry-resolved pi argv into the pane, not a bare `pi`", () => {
      const result = spawnTmux("/work", undefined);
      expect(result.success).toBe(true);
      const [, args] = mockExecFileSync.mock.calls[0];
      // The pane command is the LAST argv element; it must reference the
      // resolved cli.js, so tmux honours the SELECTED runtime.
      expect(args![args!.length - 1]).toContain("/opt/pi/dist/cli.js");
    });

    it("D9: returns PI_NOT_FOUND when the runtime cannot be resolved", () => {
      setResolver({
        resolvePi: () => null,
        resolveNode: () => "/usr/bin/node",
        which: () => null,
        buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
      } as unknown as ToolResolver);
      const result = spawnTmux("/work");
      expect(result.success).toBe(false);
      expect(result.code).toBe("PI_NOT_FOUND");
    });

    it("E8: calls execFileSync (not execSync) with the buildSafeArgv argv and shell:false", () => {
      const cwd = "/tmp/$(id)";
      const result = spawnTmux(cwd, undefined);
      expect(result.success).toBe(true);
      expect(mockExecFileSync).toHaveBeenCalledTimes(1);
      const [file, args, opts] = mockExecFileSync.mock.calls[0];
      expect(file).toBe("tmux");
      expect(args![args!.indexOf("-c") + 1]).toBe(cwd);
      expect(opts!).toMatchObject({ shell: false });
      expect(mockExecSync).not.toHaveBeenCalledWith(expect.stringContaining("tmux new-"));
    });

    it("X1: maps execFileSync ENOENT to TMUX_MISSING without throwing", () => {
      mockExecFileSync.mockImplementationOnce(() => {
        const e: Error & { code?: string } = new Error("spawn tmux ENOENT");
        e.code = "ENOENT";
        throw e;
      });
      const result = spawnTmux("/p");
      expect(result.success).toBe(false);
      expect(result.code).toBe("TMUX_MISSING");
      expect(result.message).toContain("spawn tmux ENOENT");
    });
  });

  describe("spawnWslTmux: wsl.exe --exec argv shape", () => {
    it("E9: spawns wsl.exe (not cmd.exe) with --exec then tmux", () => {
      const result = spawnWslTmux("/tmp/$(id)", undefined);
      expect(result.success).toBe(true);
      expect(mockExecFileSync).toHaveBeenCalledTimes(1);
      const [file, args] = mockExecFileSync.mock.calls[0];
      expect(file).toBe("wsl.exe");
      expect(file).not.toBe("cmd.exe");
      expect(args![0]).toBe("--exec");
      expect(args![1]).toBe("tmux");
      expect(args!).toContain("/tmp/$(id)");
    });

    it("X2: maps execFileSync failure to TMUX_MISSING with the WSL message", () => {
      mockExecFileSync.mockImplementationOnce(() => {
        throw new Error("spawn wsl.exe ENOENT");
      });
      const result = spawnWslTmux("/p");
      expect(result.success).toBe(false);
      expect(result.code).toBe("TMUX_MISSING");
      expect(result.message).toContain("via WSL tmux (wsl-tmux mechanism)");
    });
  });

  describe("spawn env/stdio invariants (both sites)", () => {
    // spawnTmux resolves the pi runtime first (D9); give it a deterministic one.
    beforeEach(() => {
      setResolver({
        resolvePi: () => ["/usr/bin/node", "/opt/pi/dist/cli.js"],
        resolveNode: () => "/usr/bin/node",
        which: () => null,
        buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
      } as unknown as ToolResolver);
    });
    afterEach(() => resetResolver());

    it("X3: passes stdio:ignore and a buildSpawnEnv env carrying the token", () => {
      spawnTmux("/p", { spawnToken: "tok-1" });
      spawnWslTmux("/p", { spawnToken: "tok-1" });
      expect(mockExecFileSync).toHaveBeenCalledTimes(2);
      for (const [, , opts] of mockExecFileSync.mock.calls) {
        expect(opts!).toMatchObject({ stdio: "ignore" });
        expect((opts!.env as Record<string, string>).PI_DASHBOARD_SPAWN_TOKEN).toBe("tok-1");
      }
    });

    it("X4: missing-dir guard runs before construction — no exec call at all", async () => {
      const result = await spawnPiSession("/nonexistent-path-12345");
      expect(result.success).toBe(false);
      expect(result.code).toBe("DIR_MISSING");
      expect(mockExecFileSync).not.toHaveBeenCalled();
      expect(mockExecSync).not.toHaveBeenCalled();
    });
  });
});

/**
 * Each tmux window SHALL carry its OWN spawn correlation token.
 *
 * The `-e` flag sets the variable for the window being created. When a
 * `pi-dashboard` tmux SERVER is already running, `new-window` inherits the
 * SERVER's environment — the one captured when the very first window was
 * created — so every later window received the FIRST spawn's token.
 *
 * Measured in the harness: three concurrently spawned panes all reported
 * `PI_DASHBOARD_SPAWN_TOKEN=5fbdbd63-…`. That silently breaks the token as an
 * identity: watchdog `byToken` collapses every spawn onto one entry, and any
 * token-keyed action (correlation OR termination) addresses the wrong process.
 * `-e` sets the variable for that window only.
 *
 * See change: fix-tmux-session-shutdown-leak (design D5).
 */
describe("buildTmuxCommand: per-window spawn token", () => {
  const TOKEN = "fe487887-9973-4805-ab90-17f3d889ef68";

  it("passes the token with -e on a new window", () => {
    const cmd = buildTmuxCommand("/home/user/project", true, { spawnToken: TOKEN });
    const eIdx = cmd.indexOf("-e");
    expect(eIdx).toBeGreaterThanOrEqual(0);
    expect(cmd[eIdx + 1]).toBe(`PI_DASHBOARD_SPAWN_TOKEN=${TOKEN}`);
    // The -e precedes the -c (pane command) — it is a tmux flag, not pane text.
    expect(eIdx).toBeLessThan(cmd.indexOf("-c"));
  });

  it("passes the token with -e on a new session too", () => {
    const cmd = buildTmuxCommand("/home/user/project", false, { spawnToken: TOKEN });
    expect(cmd).toContain("-e");
    expect(cmd).toContain(`PI_DASHBOARD_SPAWN_TOKEN=${TOKEN}`);
  });

  it("emits only the bridge, marker-cancel and tools-cancel -e pairs when there is no token", () => {
    // The bridge activation stamp is unconditional (add-bridge-env-opt-out D5);
    // so is the empty server-proof marker that cancels an inherited one
    // (loopback-credential-proof D7), and the empty CLI tools folder
    // (bundle-agent-cli-tools D6).
    const cmd = buildTmuxCommand("/home/user/project", true);
    expect(cmd.filter((a) => a === "-e")).toHaveLength(3);
    expect(cmd).toContain("PI_DASHBOARD_TOOLS_DIR=");
    expect(cmd).toContain("PI_DASHBOARD_BRIDGE=on");
    expect(cmd).toContain("PI_DASHBOARD_REQUIRE_SERVER_PROOF=");
    expect(cmd.some((a) => a.startsWith("PI_DASHBOARD_SPAWN_TOKEN="))).toBe(false);
  });

  it("keeps a metacharacter token RAW (argv element, not shell-escaped)", () => {
    const cmd = buildTmuxCommand("/p", true, { spawnToken: "a; rm -rf /" });
    // The token is a discrete argv element after -e; tmux parses `name=value`
    // itself (no shell), so the value stays literal — no quoting.
    expect(cmd).toContain("PI_DASHBOARD_SPAWN_TOKEN=a; rm -rf /");
    expect(cmd).not.toContain("PI_DASHBOARD_SPAWN_TOKEN='a; rm -rf /'");
  });
});

// ── E19: the server-proof enforcement marker (change: loopback-credential-proof, D7) ──
describe("spawn env: the server-proof marker (E19)", () => {
  const MARKER = "PI_DASHBOARD_REQUIRE_SERVER_PROOF";
  const PORT = 4321;
  const mechanisms = ["headless", "tmux", "wt", "wsl-tmux"] as const;
  const binds = ["127.0.0.1", "0.0.0.0", "::1", "192.168.1.5"] as const;
  const dial: Record<(typeof binds)[number], string> = {
    "127.0.0.1": "127.0.0.1",
    "0.0.0.0": "127.0.0.1",
    "::1": "[::1]",
    "192.168.1.5": "192.168.1.5",
  };
  const loopback = (b: (typeof binds)[number]) => b !== "192.168.1.5";
  let savedMarker: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    savedMarker = process.env[MARKER];
    setResolver({
      resolvePi: () => ["/usr/bin/node", "/opt/pi/dist/cli.js"],
      resolveNode: () => "/usr/bin/node",
      which: () => null,
      buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
    } as unknown as ToolResolver);
  });
  afterEach(() => {
    setSpawnDashboardPiPort(null);
    resetResolver();
    if (savedMarker === undefined) delete process.env[MARKER];
    else process.env[MARKER] = savedMarker;
  });

  const tmuxMarkerArg = (argv: string[]): string | undefined =>
    argv.find((a) => a.startsWith(`${MARKER}=`));

  for (const mechanism of mechanisms) {
    for (const bind of binds) {
      for (const port of [PORT, null] as const) {
        for (const inherited of [undefined, "ws://127.0.0.1:1"] as const) {
          const name = `${mechanism} bind=${bind} piPort=${port} inherited=${inherited ?? "none"}`;
          it(name, () => {
            setSpawnDashboardPiPort(port, bind);
            if (inherited === undefined) delete process.env[MARKER];
            else process.env[MARKER] = inherited;

            let env: NodeJS.ProcessEnv;
            let argv: string[] = [];
            if (mechanism === "tmux" || mechanism === "wsl-tmux") {
              const call = mechanism === "tmux" ? spawnTmux : spawnWslTmux;
              expect(call("/work", undefined).success).toBe(true);
              const [, args, opts] = mockExecFileSync.mock.calls[0];
              argv = args as string[];
              env = (opts as { env: NodeJS.ProcessEnv }).env;
            } else {
              env = buildSpawnEnv({ PATH: "/usr/bin", ...(inherited ? { [MARKER]: inherited } : {}) }, { mechanism });
            }

            const marked = port != null && mechanism !== "wsl-tmux" && loopback(bind);
            if (marked) {
              const url = `ws://${dial[bind]}:${PORT}`;
              expect(env.PI_DASHBOARD_URL).toBe(url);
              expect(env[MARKER]).toBe(url);
            } else {
              expect(env[MARKER]).toBeUndefined(); // an inherited marker never propagates
              if (port != null) expect(env.PI_DASHBOARD_URL).toBe(`ws://localhost:${PORT}`);
            }
            if (mechanism === "tmux" || mechanism === "wsl-tmux") {
              expect(tmuxMarkerArg(argv)).toBe(`${MARKER}=${marked ? `ws://${dial[bind]}:${PORT}` : ""}`);
              const at = argv.indexOf(tmuxMarkerArg(argv) as string);
              expect(argv[at - 1]).toBe("-e");
            }
          });
        }
      }
    }
  }

  it("null piPort: the inherited marker is removed and an inherited URL is left untouched", () => {
    setSpawnDashboardPiPort(null, "127.0.0.1");
    const env = buildSpawnEnv(
      { PATH: "/usr/bin", [MARKER]: "ws://127.0.0.1:1", PI_DASHBOARD_URL: "ws://inherited:1" },
      { mechanism: "headless" },
    );
    expect(env[MARKER]).toBeUndefined();
    expect(env.PI_DASHBOARD_URL).toBe("ws://inherited:1");
  });

  it("without a bind host the legacy URL is kept and nothing is marked", () => {
    setSpawnDashboardPiPort(PORT);
    const env = buildSpawnEnv({ PATH: "/usr/bin" }, { mechanism: "headless" });
    expect(env.PI_DASHBOARD_URL).toBe(`ws://localhost:${PORT}`);
    expect(env[MARKER]).toBeUndefined();
  });
});

// test-plan #E11 — PWD is host-owned: a contributed PWD never becomes a tmux
// `-e PWD=` entry, while a valid sibling contribution still does.
// See change: fix-spawned-session-pwd.
// See change: bundle-agent-cli-tools (test-plan E19).
describe("tmux argv names the bundled CLI tools folder (E19)", () => {
  const toolsArgs = (cmd: string[]) => cmd.filter((a, i) => cmd[i - 1] === "-e" && a.startsWith("PI_DASHBOARD_TOOLS_DIR="));
  const build = (toolsDir?: string) => buildTmuxCommand("/p", true, {}, ["pi"], "", undefined, {}, toolsDir);

  it("with a folder, and an empty value that cancels a stale one without", () => {
    expect(toolsArgs(build("/app/resources/tools/bin"))).toEqual(["PI_DASHBOARD_TOOLS_DIR=/app/resources/tools/bin"]);
    expect(toolsArgs(build())).toEqual(["PI_DASHBOARD_TOOLS_DIR="]);
    expect(build("/app/tools").at(-1)).toBe(build().at(-1));
  });

  it("a new session forgets the folder, so a pane opened by hand does not inherit it", () => {
    const withTools = buildTmuxCommand("/p", false, {}, ["pi"], "", undefined, {}, "/app/tools");
    const without = buildTmuxCommand("/p", false, {}, ["pi"]);
    expect(withTools.slice(-6)).toEqual([";", "set-environment", "-t", "pi-dashboard", "-u", "PI_DASHBOARD_TOOLS_DIR"]);
    expect(withTools.at(-7)).toBe(without.at(-1));
    expect(without).not.toContain(";");
  });

  it("a WSL pane always gets the empty value", () => {
    const resources = fs.mkdtempSync(path.join(os.tmpdir(), "wsl-tools-"));
    fs.mkdirSync(path.join(resources, "tools", "bin"), { recursive: true });
    vi.stubEnv("PI_DASHBOARD_RESOURCES_PATH", resources);
    mockExecFileSync.mockClear();
    try {
      spawnWslTmux("/p", {});
      expect(toolsArgs(mockExecFileSync.mock.calls.at(-1)?.[1] as string[])).toEqual(["PI_DASHBOARD_TOOLS_DIR="]);
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(resources, { recursive: true, force: true });
    }
  });
});

describe("tmux argv carries no contributed PWD (E11)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetSpawnEnvContributorsForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    setResolver({
      resolvePi: () => ["/usr/bin/node", "/opt/pi/dist/cli.js"],
      resolveNode: () => "/usr/bin/node",
      which: () => null,
      buildSpawnEnv: (env: NodeJS.ProcessEnv) => env,
    } as unknown as ToolResolver);
  });
  afterEach(() => {
    _resetSpawnEnvContributorsForTests();
    resetResolver();
    vi.restoreAllMocks();
  });

  it("emits -e CTX_X=1 and no PWD= argv element", () => {
    registerSpawnEnvContributor("p", () => ({ PWD: "/elsewhere", CTX_X: "1" }));
    const T = fs.mkdtempSync(path.join(os.tmpdir(), "pm-tmux-pwd-"));
    // No inherited PWD: the only way a contribution could otherwise be applied.
    const savedPwd = process.env.PWD;
    delete process.env.PWD;
    try {
      expect(spawnTmux(T).success).toBe(true);
      const [, args] = mockExecFileSync.mock.calls[0];
      const i = args!.indexOf("CTX_X=1");
      expect(i).toBeGreaterThan(0);
      expect(args![i - 1]).toBe("-e");
      expect(args!.some((a) => a.startsWith("PWD="))).toBe(false);
    } finally {
      if (savedPwd !== undefined) process.env.PWD = savedPwd;
      fs.rmSync(T, { recursive: true, force: true });
    }
  });
});
