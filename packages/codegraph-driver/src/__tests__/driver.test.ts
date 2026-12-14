/** Spawn safety, failure taxonomy, liveness, writer serialization, lock recovery. See change: add-codegraph-code-plane (test-plan E11–E17, P2, X1–X5, X8). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDriver, inspectLock, installViaNpm, MAX_QUERY_LENGTH, parseStatus, WriterQueue } from "../index.js";
import { type FakeConfig, makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";

function setup(config: FakeConfig = {}, driverOpts: Parameters<typeof createDriver>[0] = {}) {
  const root = tmp();
  const log = path.join(root, "log.jsonl");
  const bin = makeFake(path.join(root, "b"), { logFile: log, status: statusJson(), ...config });
  const cwd = tmp("cg-cwd-");
  const driver = createDriver({ ...driverOpts, resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined } });
  const calls = () =>
    (() => {
      try {
        return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { args: string[]; env: Record<string, string>; t: number });
      } catch {
        return [];
      }
    })().filter((c) => c.args[0] !== "version");
  return { root, bin, cwd, driver, calls };
}

describe.skipIf(!posix)("explore argument safety", () => {
  it("E11: a query of --help is passed after `--` as a query, never parsed as a flag", async () => {
    const { driver, cwd, calls } = setup();
    const r = await driver.explore(cwd, "--help");
    expect(r.kind).toBe("ok");
    const args = calls().find((c) => c.args[0] === "explore")?.args ?? [];
    expect(args).toEqual(["explore", "--path", cwd, "--", "--help"]);
  });

  it("shell metacharacters stay one inert argv element", async () => {
    const { driver, cwd, calls } = setup();
    await driver.explore(cwd, "a; rm -rf / $(x) `y` | z");
    expect(calls().find((c) => c.args[0] === "explore")?.args.at(-1)).toBe("a; rm -rf / $(x) `y` | z");
  });

  it("E12: at-limit accepted; over-limit, empty and NUL-bearing rejected before any spawn", async () => {
    const { driver, cwd, calls } = setup();
    expect((await driver.explore(cwd, "x".repeat(MAX_QUERY_LENGTH))).kind).toBe("ok");
    const before = calls().length;
    for (const bad of ["x".repeat(MAX_QUERY_LENGTH + 1), "", "   ", "a\0b"]) {
      const r = await driver.explore(cwd, bad);
      expect(r).toMatchObject({ kind: "error", code: "invalid-query" });
    }
    expect(calls().length).toBe(before);
  });
});

describe.skipIf(!posix)("spawn environment (X8)", () => {
  it("every spawn carries the no-daemon and telemetry-off env", async () => {
    const { driver, cwd, calls } = setup();
    await driver.status(cwd);
    await driver.explore(cwd, "q");
    await driver.sync(cwd);
    const cs = calls();
    expect(cs.length).toBeGreaterThanOrEqual(3);
    for (const c of cs) expect(c.env).toEqual({ NO_DAEMON: "1", TELEMETRY: "0" });
  });
});

describe.skipIf(!posix)("failure taxonomy", () => {
  it("X1: no binary → unavailable with an install hint, never a throw", async () => {
    const driver = createDriver({ resolve: { env: { PATH: "" }, npmPrefix: async () => undefined } });
    const r = await driver.explore(tmp(), "q");
    expect(r).toMatchObject({ kind: "unavailable" });
    expect(r.kind === "unavailable" && r.installHint).toMatch(/npm install -g/);
  });

  it("X3: a binary that ran and failed is `error`, NOT `unavailable`", async () => {
    const { driver, cwd } = setup({ exploreExit: 3 });
    const r = await driver.explore(cwd, "q");
    expect(r).toMatchObject({ kind: "error", code: "exit-nonzero", exitCode: 3 });
  });

  it("X4: a stalled binary degrades to a timeout error", async () => {
    const { driver, cwd } = setup({ exploreSleepMs: 5_000 }, { queryTimeoutMs: 300 });
    // `code: "timeout"` is built only by the driver's own query timer (the fake would otherwise answer `ok`
    // after 5 s), so the outcome tells it from a hang; no wall-clock bound (migrate-budget-assertions).
    const r = await driver.explore(cwd, "q");
    expect(r).toMatchObject({ kind: "error", code: "timeout" });
  });

  it("malformed status output is `error: malformed-output`", async () => {
    const { driver, cwd } = setup({ status: "not json at all" });
    // the fake JSON.stringify's a string → `"not json at all"` which parses but is not a status object
    expect(await driver.status(cwd)).toMatchObject({ kind: "error", code: "malformed-output" });
  });
});

describe("parseStatus", () => {
  it("parses the real CLI shape and derives readiness", () => {
    const s = parseStatus(JSON.stringify(statusJson()));
    expect(s).toMatchObject({ initialized: true, ready: true, fileCount: 3, pendingTotal: 3, languages: ["typescript"] });
  });
  it("rejects non-status JSON and garbage", () => {
    expect(parseStatus("[]")).toBeUndefined();
    expect(parseStatus("nope")).toBeUndefined();
    expect(parseStatus("{}")).toBeUndefined();
  });
});

describe.skipIf(!posix)("init liveness (P2 / task 10.1)", () => {
  it("a slow-but-progressing init is NOT killed", async () => {
    const { driver, cwd } = setup({ status: { initialized: false }, writerSleepMs: 900, progressEveryMs: 100 }, { initIdleMs: 400 });
    expect((await driver.init(cwd)).kind).toBe("ok");
  });
  it("a hung init (no output, no index activity) IS terminated as stalled", async () => {
    const { driver, cwd } = setup({ status: { initialized: false }, writerSleepMs: 10_000 }, { initIdleMs: 300 });
    expect(await driver.init(cwd)).toMatchObject({ kind: "error", code: "stalled" });
  });
  it("init on an interrupted (already initialized, not ready) index rebuilds with `index`, not `init`", async () => {
    const { driver, cwd, calls } = setup({ status: statusJson({ state: "building" }) });
    await driver.init(cwd);
    expect(calls().map((c) => c.args[0])).toEqual(["status", "index"]);
  });
  it("a fresh init is non-interactive (--yes)", async () => {
    const { driver, cwd, calls } = setup({ status: { initialized: false } });
    await driver.init(cwd);
    expect(calls().find((c) => c.args[0] === "init")?.args).toEqual(["init", cwd, "--yes"]);
  });
});

describe.skipIf(!posix)("writer serialization (E13/E14, task 2.10)", () => {
  it("E13: a sync requested while init runs for the same cwd waits — never overlaps", async () => {
    const { driver, cwd, calls } = setup({ status: { initialized: false }, writerSleepMs: 400, progressEveryMs: 100 }, { initIdleMs: 2_000 });
    const init = driver.init(cwd);
    await new Promise((r) => setTimeout(r, 100));
    const sync = driver.sync(cwd);
    expect(driver.writerBusy(cwd)).toBe(true);
    const [a, b] = await Promise.all([init, sync]);
    expect(a.kind).toBe("ok");
    expect(b.kind).toBe("ok");
    const writers = calls().filter((c) => ["init", "sync"].includes(c.args[0]!));
    expect(writers.map((c) => c.args[0])).toEqual(["init", "sync"]);
    expect(writers[1]!.t).toBeGreaterThanOrEqual(writers[0]!.t + 350); // started after init finished
  });

  it("E13: concurrent syncs for one cwd coalesce to one queued run", async () => {
    const { driver, cwd, calls } = setup({ status: { initialized: false }, writerSleepMs: 300 }, {});
    const first = driver.sync(cwd);
    await new Promise((r) => setTimeout(r, 50));
    const rest = [driver.sync(cwd), driver.sync(cwd), driver.sync(cwd)];
    await Promise.all([first, ...rest]);
    expect(calls().filter((c) => c.args[0] === "sync").length).toBe(2); // the running one + ONE coalesced follower
  });

  it("E14: writers for different cwds run concurrently", async () => {
    const { driver, cwd, calls } = setup({ writerSleepMs: 800 });
    const other = tmp("cg-cwd-b-");
    await Promise.all([driver.sync(cwd), driver.sync(other)]);
    const syncs = calls().filter((c) => c.args[0] === "sync");
    expect(syncs.length).toBe(2);
    // Serialized, the second would start >= 800ms after the first; concurrent, both start together.
    expect(Math.abs(syncs[1]!.t - syncs[0]!.t)).toBeLessThan(700);
  });
});

describe("WriterQueue", () => {
  it("drops idle lanes and keeps ordering", async () => {
    const q = new WriterQueue();
    const order: number[] = [];
    const a = q.run("/x", "init", async () => {
      await new Promise((r) => setTimeout(r, 30));
      order.push(1);
    });
    const b = q.run("/x", "index", async () => {
      order.push(2);
    });
    await Promise.all([a, b]);
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual([1, 2]);
    expect(q.busy("/x")).toBe(false);
  });
  it("a failing writer does not poison the lane", async () => {
    const q = new WriterQueue();
    await expect(q.run("/y", "init", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(q.run("/y", "sync", async () => 7)).resolves.toBe(7);
  });
});

describe.skipIf(!posix)("stale writer lock (E15, task 2.11)", () => {
  const lockFile = (cwd: string) => path.join(cwd, ".codegraph", "codegraph.lock");
  const writeLock = (cwd: string, pid: number) => {
    mkdirSync(path.join(cwd, ".codegraph"), { recursive: true });
    writeFileSync(lockFile(cwd), String(pid));
  };

  it("inspectLock: dead pid → stale, live pid → live, absent → none", () => {
    const cwd = tmp();
    expect(inspectLock(cwd)).toEqual({ state: "none" });
    writeLock(cwd, 4242);
    expect(inspectLock(cwd, () => false)).toEqual({ state: "stale", pid: 4242, files: ["codegraph.lock"] });
    expect(inspectLock(cwd, () => true)).toEqual({ state: "live", pid: 4242, holder: "short-lived", file: "codegraph.lock" });
  });

  it("a writer that hits a lock left by a dead pid unlocks and retries once, then succeeds", async () => {
    const { driver, cwd, calls } = setup({ failUntilUnlocked: true });
    writeLock(cwd, 99999999); // surely dead
    writeFileSync(path.join(cwd, ".codegraph", "codegraph.db"), "x"); // an initialized folder: `unlock` is allowed only then
    expect((await driver.sync(cwd)).kind).toBe("ok");
    expect(calls().map((c) => c.args[0])).toEqual(["sync", "unlock", "sync"]);
  });

  it("a lock held by a LIVE process is NOT cleared; the error stays lock-held", async () => {
    const { driver, cwd, calls } = setup({ writerExit: 1, writerStderr: "CodeGraph database is locked by another process (PID 1)." });
    writeLock(cwd, process.pid); // this very process is alive
    const r = await driver.sync(cwd);
    expect(r).toMatchObject({ kind: "error", code: "lock-held" });
    expect(calls().map((c) => c.args[0])).not.toContain("unlock");
  });
});

describe.skipIf(!posix)("installViaNpm failure reasons (X5)", () => {
  const fakeNpm = (dir: string, exit: number, stderr: string) => {
    mkdirSync(dir, { recursive: true });
    const p = path.join(dir, "npm");
    writeFileSync(p, `#!/bin/sh\necho "${stderr}" 1>&2\nexit ${exit}\n`, { mode: 0o755 });
    return p;
  };
  it("EACCES → prefix-not-writable", async () => {
    const npm = fakeNpm(tmp(), 243, "npm ERR! code EACCES permission denied");
    expect(await installViaNpm({ npm: { command: npm, prefixArgs: [] }, packaged: false, npmPrefix: async () => undefined })).toMatchObject({ ok: false, reason: "prefix-not-writable" });
  });
  it("npm absent → npm-absent", async () => {
    expect(await installViaNpm({ npm: { command: "/nonexistent/npm", prefixArgs: [] }, packaged: false })).toMatchObject({ ok: false, reason: "npm-absent" });
  });
  it("npm exits 0 but no binary resolves → binary-not-found-after-install (never a false success)", async () => {
    const npm = fakeNpm(tmp(), 0, "");
    const r = await installViaNpm({ npm: { command: npm, prefixArgs: [] }, packaged: false, prefix: tmp(), env: { PATH: "" }, npmPrefix: async () => undefined });
    expect(r).toMatchObject({ ok: false, reason: "binary-not-found-after-install" });
  });
  it("packaged Electron installs into a user-scoped prefix, never inside the bundle", async () => {
    const logDir = tmp();
    const log = path.join(logDir, "argv.txt");
    const dir = tmp();
    const npm = path.join(dir, "npm");
    writeFileSync(npm, `#!/bin/sh\necho "$@" > ${log}\nexit 0\n`, { mode: 0o755 });
    await installViaNpm({ npm: { command: npm, prefixArgs: [] }, packaged: true, env: { PATH: "" }, npmPrefix: async () => undefined });
    const argv = readFileSync(log, "utf8");
    expect(argv).toMatch(/--prefix .*\.pi\/dashboard\/codegraph/);
    expect(argv).not.toMatch(/resources|\.app\//);
  });
});
