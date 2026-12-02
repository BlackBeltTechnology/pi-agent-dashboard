/**
 * Tests for packages/shared/src/platform/process.ts.
 *
 * Every helper accepts injectable `platform`, `exec`, and `kill` parameters,
 * so no `Object.defineProperty(process, "platform", ...)` mutation is needed.
 * See change: consolidate-platform-handlers.
 */
import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import {
  findPortHolders,
  isProcessAlive,
  killPidWithGroup,
  killProcess,
  killProcessGroup,
  parseNetstatListeners,
  processStartedAt,
  processStartedAtAsync,
} from "../platform/process.js";

describe("parseNetstatListeners", () => {
  const selfPid = 99999;

  it("parses a Windows netstat listener", () => {
    const output = [
      "  Proto  Local Address     Foreign Address   State       PID",
      "  TCP    0.0.0.0:8000      0.0.0.0:0         LISTENING   12345",
    ].join("\r\n");
    expect(parseNetstatListeners(output, 8000, selfPid)).toEqual([12345]);
  });

  it("excludes non-LISTENING rows", () => {
    const output = "  TCP    0.0.0.0:8000    0.0.0.0:0    ESTABLISHED    1111";
    expect(parseNetstatListeners(output, 8000, selfPid)).toEqual([]);
  });

  it("excludes current process PID", () => {
    const output = `  TCP    0.0.0.0:8000    0.0.0.0:0    LISTENING    ${selfPid}`;
    expect(parseNetstatListeners(output, 8000, selfPid)).toEqual([]);
  });

  it("only matches the requested port", () => {
    const output = [
      "  TCP    0.0.0.0:8000     0.0.0.0:0    LISTENING    1111",
      "  TCP    0.0.0.0:18000    0.0.0.0:0    LISTENING    2222",
    ].join("\n");
    expect(parseNetstatListeners(output, 8000, selfPid)).toEqual([1111]);
  });

  it("handles IPv6 addresses", () => {
    const output = "  TCP    [::]:8000    [::]:0    LISTENING    7777";
    expect(parseNetstatListeners(output, 8000, selfPid)).toEqual([7777]);
  });
});

describe("findPortHolders", () => {
  it("uses netstat when platform=win32 is injected", () => {
    const exec = vi.fn().mockReturnValue(
      "  TCP    0.0.0.0:8000    0.0.0.0:0    LISTENING    12345\n",
    );
    const result = findPortHolders(8000, { platform: "win32", exec });
    expect(exec).toHaveBeenCalledOnce();
    expect(exec.mock.calls[0][0]).toMatch(/netstat/i);
    expect(result).toEqual([12345]);
  });

  it("uses lsof when platform=linux is injected", () => {
    const exec = vi.fn().mockReturnValue("12345\n67890\n");
    const result = findPortHolders(8000, { platform: "linux", exec });
    expect(exec).toHaveBeenCalledOnce();
    expect(exec.mock.calls[0][0]).toMatch(/lsof.*:8000/);
    expect(result.sort()).toEqual([12345, 67890]);
  });

  it("returns [] on exec failure (best-effort)", () => {
    const exec = vi.fn().mockImplementation(() => {
      throw new Error("boom");
    });
    expect(findPortHolders(8000, { platform: "win32", exec })).toEqual([]);
  });

  // See change: triage-codeql-alert-debt (design D3 #30)
  describe("port range guard", () => {
    it.each([1, 65535])("port %d reaches lsof exactly once", (port) => {
      const exec = vi.fn().mockReturnValue("");
      findPortHolders(port, { platform: "darwin", exec });
      expect(exec).toHaveBeenCalledOnce();
      expect(exec.mock.calls[0][0]).toBe(`lsof -t -i :${port} -sTCP:LISTEN 2>/dev/null`);
    });

    it.each([0, 65536, 1.5, Number.NaN, "80; rm -rf /" as unknown as number])(
      "invalid port %j returns [] without calling exec",
      (port) => {
        const exec = vi.fn().mockReturnValue("12345\n");
        expect(findPortHolders(port, { platform: "darwin", exec })).toEqual([]);
        expect(exec).not.toHaveBeenCalled();
      },
    );
  });
});

describe("isProcessAlive", () => {
  it("returns true when kill(pid, 0) succeeds", () => {
    const kill = vi.fn().mockReturnValue(undefined);
    expect(isProcessAlive(12345, { kill })).toBe(true);
    expect(kill).toHaveBeenCalledWith(12345, 0);
  });

  it("returns false when kill(pid, 0) throws", () => {
    const kill = vi.fn().mockImplementation(() => {
      throw new Error("ESRCH");
    });
    expect(isProcessAlive(12345, { kill })).toBe(false);
  });
});

describe("isProcessAlive epermAlive option (E24)", () => {
  const errno = (code: string) => () => {
    throw Object.assign(new Error(code), { code });
  };

  it("opt-in: ESRCH → false, EPERM → true, success → true", () => {
    expect(isProcessAlive(1, { kill: errno("ESRCH"), epermAlive: true })).toBe(false);
    expect(isProcessAlive(1, { kill: errno("EPERM"), epermAlive: true })).toBe(true);
    expect(isProcessAlive(1, { kill: vi.fn(), epermAlive: true })).toBe(true);
  });

  it("default unchanged: ESRCH → false, EPERM → false, success → true", () => {
    expect(isProcessAlive(1, { kill: errno("ESRCH") })).toBe(false);
    expect(isProcessAlive(1, { kill: errno("EPERM") })).toBe(false);
    expect(isProcessAlive(1, { kill: vi.fn() })).toBe(true);
  });
});

describe("killProcess", () => {
  it("uses taskkill on Windows", async () => {
    const exec = vi.fn().mockReturnValue("");
    const kill = vi.fn().mockReturnValue(undefined); // isProcessAlive → true
    const result = await killProcess(12345, { platform: "win32", exec, kill });
    expect(exec).toHaveBeenCalledWith(
      expect.stringMatching(/taskkill\s+\/F\s+\/T\s+\/PID\s+12345/),
      expect.any(Object),
    );
    expect(result).toEqual({ ok: true, forced: false });
  });

  it("returns { ok: false } when pid already dead", async () => {
    const kill = vi.fn().mockImplementation(() => {
      throw new Error("ESRCH");
    });
    const result = await killProcess(12345, { platform: "linux", kill });
    expect(result).toEqual({ ok: false, forced: false });
  });

  it("sends SIGTERM on Unix and reports clean stop when process dies", async () => {
    let aliveCount = 0;
    const kill = vi.fn().mockImplementation((pid, sig) => {
      // Not a group leader: the -pid probe finds no group (#912).
      if (pid < 0) throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
      // isProcessAlive pre-check (signal 0) must succeed once to enter the branch
      if (sig === 0) {
        aliveCount++;
        if (aliveCount === 1) return; // alive
        throw new Error("ESRCH"); // dead after SIGTERM
      }
      if (sig === "SIGTERM") return;
      throw new Error("unexpected signal");
    });
    const result = await killProcess(12345, { platform: "linux", kill, timeoutMs: 500 });
    expect(kill).toHaveBeenCalledWith(12345, "SIGTERM");
    expect(result).toEqual({ ok: true, forced: false });
  });

  it("forces SIGKILL when process survives SIGTERM", async () => {
    const kill = vi.fn().mockImplementation((pid, sig) => {
      if (pid < 0) throw Object.assign(new Error("ESRCH"), { code: "ESRCH" }); // not a group leader
      if (sig === 0) return; // always alive during polling
      if (sig === "SIGTERM" || sig === "SIGKILL") return;
    });
    const result = await killProcess(12345, { platform: "linux", kill, timeoutMs: 300 });
    expect(kill).toHaveBeenCalledWith(12345, "SIGKILL");
    expect(result).toEqual({ ok: true, forced: true });
  });
});

// \u2500\u2500 #912: killProcess targets the process group on Unix when pid leads one. \u2500\u2500
describe("killProcess \u2014 group-aware on Unix (#912)", () => {
  const esrch = () => Object.assign(new Error("ESRCH"), { code: "ESRCH" });
  /** Fake world: a group led by 4242 that dies on SIGTERM; our own pgid via injected `ps`. */
  function world(ownPgid: string | Error) {
    let groupUp = true;
    const signals: Array<[number, unknown]> = [];
    const kill = vi.fn((pid: number, sig: NodeJS.Signals | number) => {
      if (sig !== 0) signals.push([pid, sig]);
      if (!groupUp) throw esrch();
      if (sig === "SIGTERM" || sig === "SIGKILL") groupUp = false;
    });
    const exec = vi.fn((cmd: string) => {
      if (!/^ps -o pgid= -p \d+$/.test(cmd)) throw new Error(`unexpected exec ${cmd}`);
      if (ownPgid instanceof Error) throw ownPgid;
      return ownPgid;
    });
    return { kill, exec, signals };
  }

  it("pid leads a foreign group \u2192 SIGTERM goes to -pid", async () => {
    const { kill, exec, signals } = world(" 777\n");
    const result = await killProcess(4242, { platform: "linux", kill, exec, timeoutMs: 500 });
    expect(signals).toEqual([[-4242, "SIGTERM"]]);
    expect(result).toEqual({ ok: true, forced: false });
  });

  it("pid leads OUR own group \u2192 single-pid only (never signal our own group)", async () => {
    const { kill, exec, signals } = world("4242\n");
    await killProcess(4242, { platform: "darwin", kill, exec, timeoutMs: 500 });
    expect(signals).toEqual([[4242, "SIGTERM"]]);
  });

  it("own pgid unknown (ps fails) \u2192 single-pid fallback", async () => {
    const { kill, exec, signals } = world(new Error("no ps"));
    await killProcess(4242, { platform: "linux", kill, exec, timeoutMs: 500 });
    expect(signals).toEqual([[4242, "SIGTERM"]]);
  });
});

describe.skipIf(process.platform === "win32")("killProcess \u2014 real detached group (#912)", () => {
  it("kills the leader AND a child that ignores SIGTERM", async () => {
    const { leader, worker } = await spawnGroup(true);
    // Do not assert `forced`: the worker may not have installed its SIGTERM trap yet
    // on a slow runner. A single-pid kill never reaches the worker either way, so the
    // worker being gone is what proves the group kill.
    await killProcess(leader, { timeoutMs: 1000 });
    expect(groupAlive(leader)).toBe(false);
    expect(isProcessAlive(worker)).toBe(false);
  }, 15_000);
});

describe("killPidWithGroup", () => {
  it("signals -pid on Unix (process group)", () => {
    const kill = vi.fn();
    killPidWithGroup(12345, "SIGTERM", { platform: "linux", kill });
    expect(kill).toHaveBeenCalledWith(-12345, "SIGTERM");
  });

  it("signals +pid on Windows (no process groups)", () => {
    const kill = vi.fn();
    killPidWithGroup(12345, "SIGTERM", { platform: "win32", kill });
    expect(kill).toHaveBeenCalledWith(12345, "SIGTERM");
  });

  it("signals -pid on macOS", () => {
    const kill = vi.fn();
    killPidWithGroup(99999, "SIGKILL", { platform: "darwin", kill });
    expect(kill).toHaveBeenCalledWith(-99999, "SIGKILL");
  });
});

// (test-plan #E9) See change: fix-gateway-socket-stale-owner.
describe("processStartedAt", () => {
  const stat = (field22: number) =>
    // comm `(a) b)` holds a space and a paren; fields 3..21 are filler.
    `42 (a) b) S ${Array.from({ length: 18 }, () => "0").join(" ")} ${field22} 0 0`;
  const reader = (files: Record<string, string>) => (p: string) => {
    if (!(p in files)) throw new Error("ENOENT");
    return files[p];
  };

  it("parses /proc field 22 after the last ')' plus btime", () => {
    const readFile = reader({ "/proc/42/stat": stat(12345), "/proc/stat": "cpu 1 2\nbtime 1700000000\n" });
    expect(processStartedAt(42, { platform: "linux", readFile })).toBe(1700000000 * 1000 + 123450);
  });

  it("returns null when /proc is unreadable", () => {
    expect(processStartedAt(42, { platform: "linux", readFile: reader({}) })).toBeNull();
  });

  it("parses `ps -o lstart=` output off Linux", () => {
    const exec = vi.fn((_cmd: string) => "Thu Oct  1 00:49:08 2026\n");
    expect(processStartedAt(42, { platform: "darwin", exec })).toBe(Date.parse("Thu Oct  1 00:49:08 2026"));
    expect(exec.mock.calls[0][0]).toContain("LC_ALL=C");
  });

  it("returns null when ps fails or prints garbage, and on win32", () => {
    expect(processStartedAt(42, { platform: "darwin", exec: () => { throw new Error("x"); } })).toBeNull();
    expect(processStartedAt(42, { platform: "darwin", exec: () => "nope" })).toBeNull();
    expect(processStartedAt(42, { platform: "win32" })).toBeNull();
  });

  it("reports this process within 5s of its start time (performance.timeOrigin)", () => {
    const ms = processStartedAt(process.pid);
    expect(ms).not.toBeNull();
    expect(Math.abs((ms as number) - performance.timeOrigin)).toBeLessThan(5000);
  });
});

// ── killProcessGroup. See change: add-service-registry-core (E55–E57). ──────

/** Is any member of process group `pgid` alive (ESRCH = gone)? */
function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/**
 * Spawn a detached group leader that forks one worker; both trap SIGTERM when
 * `stubborn`. Resolves once the worker pid is printed.
 */
async function spawnGroup(stubborn: boolean): Promise<{ leader: number; worker: number }> {
  const trap = stubborn ? "process.on('SIGTERM',()=>{});" : "";
  const workerSrc = `${trap}setInterval(()=>{},1000);`;
  const leaderSrc =
    `${trap}const {spawn}=require('node:child_process');` +
    `const w=spawn(process.execPath,['-e',${JSON.stringify(workerSrc)}],{stdio:'ignore'});` +
    "setTimeout(()=>process.stdout.write(String(w.pid)+'\\n'),300);setInterval(()=>{},1000);";
  const child = spawn(process.execPath, ["-e", leaderSrc], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  const worker = await new Promise<number>((resolve, reject) => {
    child.stdout?.once("data", (d) => resolve(Number(String(d).trim())));
    child.once("error", reject);
  });
  child.unref();
  return { leader: child.pid as number, worker };
}

describe.skipIf(process.platform === "win32")("killProcessGroup — POSIX (real processes)", () => {
  it("E55: worker ignoring SIGTERM → SIGTERM then SIGKILL to -pid; group fully gone", async () => {
    const { leader, worker } = await spawnGroup(true);
    const signals: Array<[number, unknown]> = [];
    const kill = (pid: number, sig: NodeJS.Signals | number) => {
      if (sig !== 0) signals.push([pid, sig]);
      process.kill(pid, sig);
    };
    const result = await killProcessGroup(leader, { timeoutMs: 2000, kill });
    expect(result).toEqual({ ok: true, forced: true });
    expect(signals).toEqual([[-leader, "SIGTERM"], [-leader, "SIGKILL"]]);
    expect(groupAlive(leader)).toBe(false);
    expect(isProcessAlive(worker)).toBe(false);
  }, 15_000);

  it("E56: group exits on SIGTERM → no SIGKILL", async () => {
    const { leader } = await spawnGroup(false);
    const signals: unknown[] = [];
    const kill = (pid: number, sig: NodeJS.Signals | number) => {
      if (sig !== 0) signals.push(sig);
      process.kill(pid, sig);
    };
    const result = await killProcessGroup(leader, { timeoutMs: 2000, kill });
    expect(result).toEqual({ ok: true, forced: false });
    expect(signals).toEqual(["SIGTERM"]);
    expect(groupAlive(leader)).toBe(false);
  }, 15_000);

  it("already-gone group → { ok:false, forced:false } and no signal", async () => {
    const kill = vi.fn((_pid: number, sig: NodeJS.Signals | number) => {
      if (sig === 0) throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
    });
    expect(await killProcessGroup(999_999, { platform: "linux", kill })).toEqual({ ok: false, forced: false });
    expect(kill.mock.calls.every((c) => c[1] === 0)).toBe(true);
  });
});

describe("killProcessGroup — win32 delegates to killProcess (E57)", () => {
  it("issues exactly taskkill /F /T /PID <pid>", async () => {
    const exec = vi.fn().mockReturnValue("");
    const kill = vi.fn();
    const viaGroup = await killProcessGroup(4242, { platform: "win32", exec, kill });
    const groupCalls = exec.mock.calls.map((c) => c[0]);
    exec.mockClear();
    const viaProcess = await killProcess(4242, { platform: "win32", exec, kill });
    expect(viaGroup).toEqual(viaProcess);
    expect(groupCalls).toEqual(["taskkill /F /T /PID 4242"]);
    expect(exec.mock.calls.map((c) => c[0])).toEqual(groupCalls);
  });
});

// See change: guard-restored-headless-identity (test-plan E45, E46).
describe("processStartedAt — restored-identity probe contract", () => {
  it("E45: darwin runs `LC_ALL=C ps -o lstart= -p <pid>` exactly once per call", () => {
    const exec = vi.fn((_cmd: string) => "Thu Oct  1 00:49:08 2026\n");
    processStartedAt(4242, { platform: "darwin", exec });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][0]).toBe("LC_ALL=C ps -o lstart= -p 4242");
  });

  it("E46: an ambiguous DST hour parses identically on both sides (documents ≤ 1 h skew, fail-closed if later)", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const line = "Sun Nov  1 01:30:00 2026";
      const a = processStartedAt(7, { platform: "darwin", exec: () => line });
      const b = processStartedAt(7, { platform: "darwin", exec: () => line });
      expect(a).not.toBeNull();
      expect(a).toBe(b);
      expect(a).toBe(Date.parse(line));
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
});

// See change: guard-restored-headless-identity (CodeRabbit: a hung `ps` must
// not block the event loop the identity probe's timeout runs on).
describe("processStartedAtAsync", () => {
  type Cb = (err: Error | null, stdout: string) => void;
  it("darwin: runs `ps -o lstart= -p <pid>` via async execFile with LC_ALL=C and a timeout", async () => {
    const calls: Array<{ file: string; args: string[]; opts: { env?: NodeJS.ProcessEnv; timeout?: number } }> = [];
    const execFile = (file: string, args: string[], opts: { env?: NodeJS.ProcessEnv; timeout?: number }, cb: Cb) => {
      calls.push({ file, args, opts });
      setImmediate(() => cb(null, "Thu Oct  1 00:49:08 2026\n"));
    };
    expect(await processStartedAtAsync(4242, { platform: "darwin", execFile })).toBe(Date.parse("Thu Oct  1 00:49:08 2026"));
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe("ps");
    expect(calls[0].args).toEqual(["-o", "lstart=", "-p", "4242"]);
    expect(calls[0].opts.env?.LC_ALL).toBe("C");
    expect(calls[0].opts.timeout).toBeGreaterThan(0);
  });

  it("darwin: a slow ps never blocks the event loop; an error or garbage is null", async () => {
    let fire!: () => void;
    const slow = (_f: string, _a: string[], _o: unknown, cb: Cb) => { fire = () => cb(null, "Thu Oct  1 00:49:08 2026"); };
    let ticked = false;
    const p = processStartedAtAsync(7, { platform: "darwin", execFile: slow });
    await new Promise<void>((r) => setImmediate(() => { ticked = true; r(); }));
    expect(ticked).toBe(true); // the loop kept running while ps was pending
    fire();
    expect(await p).toBe(Date.parse("Thu Oct  1 00:49:08 2026"));
    const failing = (_f: string, _a: string[], _o: unknown, cb: Cb) => cb(new Error("ETIMEDOUT"), "");
    expect(await processStartedAtAsync(7, { platform: "darwin", execFile: failing })).toBeNull();
    const garbage = (_f: string, _a: string[], _o: unknown, cb: Cb) => cb(null, "nope");
    expect(await processStartedAtAsync(7, { platform: "darwin", execFile: garbage })).toBeNull();
  });

  it("linux keeps the /proc read; win32 and invalid pids are null without exec", async () => {
    const execFile = vi.fn();
    const files: Record<string, string> = {
      "/proc/42/stat": "42 (pi) S 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 12345 20",
      "/proc/stat": "cpu 1 2 3\nbtime 1700000000\n",
    };
    expect(await processStartedAtAsync(42, { platform: "linux", readFile: (p) => files[p], execFile })).toBe(1700000000 * 1000 + 123450);
    expect(await processStartedAtAsync(42, { platform: "win32", execFile })).toBeNull();
    expect(await processStartedAtAsync(0, { platform: "darwin", execFile })).toBeNull();
    expect(execFile).not.toHaveBeenCalled();
  });
});
