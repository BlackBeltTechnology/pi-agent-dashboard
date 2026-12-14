/**
 * Lock inspection over all three CodeGraph locks, the CODEGRAPH_DIR helper and stale-lock recovery.
 * See change: codegraph-project-config-wizard (tasks 5.1, 5.6, 5.8, 5.13, 5.14; test-plan E16, E18, X4, X5).
 */
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { codegraphDir, codegraphDirName, createDriver, DEFAULT_CODEGRAPH_DIR, inspectLock, LOCK_RE } from "../index.js";
import { type FakeConfig, makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";
const DEAD = 99_999_999;

function dirOf(cwd: string, name = ".codegraph"): string {
  const d = path.join(cwd, name);
  mkdirSync(d, { recursive: true });
  return d;
}
const writeJsonLock = (cwd: string, file: "writer.pid" | "rebuild.pid", pid: number, mode: string, dir = ".codegraph") =>
  writeFileSync(path.join(dirOf(cwd, dir), file), `${JSON.stringify({ pid, mode, startedAt: 1, ready: false })}\n`);
const writePlainLock = (cwd: string, pid: number, dir = ".codegraph") => writeFileSync(path.join(dirOf(cwd, dir), "codegraph.lock"), String(pid));

describe("CodeGraph directory name (E16)", () => {
  it.each([
    ["..", DEFAULT_CODEGRAPH_DIR],
    ["/abs", DEFAULT_CODEGRAPH_DIR],
    ["a/b", DEFAULT_CODEGRAPH_DIR],
    ["a\\b", DEFAULT_CODEGRAPH_DIR],
    [".", DEFAULT_CODEGRAPH_DIR],
    ["a..b", DEFAULT_CODEGRAPH_DIR],
    ["", DEFAULT_CODEGRAPH_DIR],
    ["   ", DEFAULT_CODEGRAPH_DIR],
    ["custom", "custom"],
    ["  custom  ", "custom"],
  ])("CODEGRAPH_DIR=%j resolves to %j", (raw, expected) => {
    expect(codegraphDirName({ CODEGRAPH_DIR: raw })).toBe(expected);
  });

  it("is `.codegraph` when unset, and codegraphDir joins it onto the folder", () => {
    expect(codegraphDirName({})).toBe(".codegraph");
    expect(codegraphDir("/w/x", {})).toBe(path.join("/w/x", ".codegraph"));
    expect(codegraphDir("/w/x", { CODEGRAPH_DIR: "custom" })).toBe(path.join("/w/x", "custom"));
  });
});

describe("LOCK_RE covers every CodeGraph lock message", () => {
  it.each([
    "CodeGraph database is locked by another process (PID 1).",
    "CodeGraph writer lock held by PID 42 (rebuild mode). Only one live MCP writer",
    "Could not acquire file lock - another process may be indexing",
    "CodeGraph file lock unavailable; another process is writing",
    "CodeGraph index rebuild is in progress; retry when it finishes.",
    "Another process has the database locked; retry when it is done.",
    "CodeGraph file lock held by another process past the retry budget; ",
    "SQLITE_BUSY: database is locked",
  ])("%s", (msg) => {
    expect(LOCK_RE.test(msg)).toBe(true);
  });
  it("does not match an unrelated failure", () => {
    expect(LOCK_RE.test("ENOENT: no such file")).toBe(false);
  });
});

describe("inspectLock over the three locks (task 5.1)", () => {
  it("none when no lock file exists", () => {
    expect(inspectLock(tmp())).toEqual({ state: "none" });
  });

  it("codegraph.lock (plain pid): live → short-lived, dead → stale", () => {
    const cwd = tmp();
    writePlainLock(cwd, 4242);
    expect(inspectLock(cwd, () => true)).toEqual({ state: "live", pid: 4242, holder: "short-lived", file: "codegraph.lock" });
    expect(inspectLock(cwd, () => false)).toEqual({ state: "stale", pid: 4242, files: ["codegraph.lock"] });
  });

  it("rebuild.pid (JSON) is read with its mode", () => {
    const cwd = tmp();
    writeJsonLock(cwd, "rebuild.pid", 77, "rebuild");
    expect(inspectLock(cwd, () => true)).toEqual({ state: "live", pid: 77, holder: "short-lived", file: "rebuild.pid", mode: "rebuild" });
  });

  it("a rebuild lock live with no codegraph.lock reports that pid", () => {
    const cwd = tmp();
    writeJsonLock(cwd, "rebuild.pid", process.pid, "rebuild");
    expect(inspectLock(cwd)).toMatchObject({ state: "live", pid: process.pid, file: "rebuild.pid" });
  });

  it("a long-lived holder outranks a short-lived one when both are live", () => {
    const cwd = tmp();
    writePlainLock(cwd, 1);
    writeJsonLock(cwd, "writer.pid", 2, "daemon");
    expect(inspectLock(cwd, () => true)).toMatchObject({ state: "live", pid: 2, holder: "long-lived", file: "writer.pid", mode: "daemon" });
  });

  it("all three dead → stale naming every file", () => {
    const cwd = tmp();
    writePlainLock(cwd, DEAD);
    writeJsonLock(cwd, "rebuild.pid", DEAD, "rebuild");
    writeJsonLock(cwd, "writer.pid", DEAD, "rebuild");
    const s = inspectLock(cwd, () => false);
    expect(s).toMatchObject({ state: "stale", pid: DEAD });
    expect(s.state === "stale" && [...s.files].sort()).toEqual(["codegraph.lock", "rebuild.pid", "writer.pid"]);
  });

  it("a live lock wins over a stale sibling", () => {
    const cwd = tmp();
    writePlainLock(cwd, 5);
    writeJsonLock(cwd, "writer.pid", 6, "direct");
    expect(inspectLock(cwd, (p) => p === 6)).toMatchObject({ state: "live", pid: 6, holder: "long-lived" });
  });

  it("an unknown mode is treated as long-lived (never waited on)", () => {
    const cwd = tmp();
    writeJsonLock(cwd, "writer.pid", 9, "mystery");
    expect(inspectLock(cwd, () => true)).toMatchObject({ state: "live", holder: "long-lived", mode: "mystery" });
  });

  it("a valid JSON pid file lacking a `mode` string keeps its pid and classifies as long-lived", () => {
    const cwd = tmp();
    writeFileSync(path.join(dirOf(cwd), "writer.pid"), `${JSON.stringify({ pid: 9, startedAt: 1 })}\n`);
    expect(inspectLock(cwd, (p) => p === 9)).toMatchObject({ state: "live", pid: 9, holder: "long-lived", file: "writer.pid" });
    expect(inspectLock(cwd, () => false)).toMatchObject({ state: "stale", pid: 9 });
  });

  it("an empty/garbled JSON lock inside the grace window is live with no pid; outside it, stale", () => {
    const cwd = tmp();
    writeFileSync(path.join(dirOf(cwd), "writer.pid"), "{not json");
    expect(inspectLock(cwd, () => true)).toMatchObject({ state: "live", pid: undefined, holder: "short-lived", file: "writer.pid" });
    const old = new Date(Date.now() - 60_000);
    utimesSync(path.join(cwd, ".codegraph", "writer.pid"), old, old);
    expect(inspectLock(cwd, () => true)).toMatchObject({ state: "stale", files: ["writer.pid"] });
  });

  it("honours CODEGRAPH_DIR as a single safe segment, else `.codegraph`", () => {
    const cwd = tmp();
    writePlainLock(cwd, 4242, "custom");
    expect(inspectLock(cwd, () => true, { CODEGRAPH_DIR: "custom" })).toMatchObject({ state: "live", pid: 4242 });
    expect(inspectLock(cwd, () => true, {})).toEqual({ state: "none" });
    writePlainLock(cwd, 4243); // `.codegraph`
    expect(inspectLock(cwd, () => true, { CODEGRAPH_DIR: "../evil" })).toMatchObject({ state: "live", pid: 4243 });
  });

  it("never looks above the folder (an ancestor's lock is not this folder's)", () => {
    const parent = tmp();
    writePlainLock(parent, 4242);
    const child = path.join(parent, "child");
    mkdirSync(child);
    expect(inspectLock(child, () => true)).toEqual({ state: "none" });
  });
});

describe("holder kind from writer.pid mode (E18, task 5.8)", () => {
  const modes: Array<[string, "short-lived" | "long-lived"]> = [
    ["rebuild", "short-lived"],
    ["cleanup", "short-lived"],
    ["handover", "short-lived"],
    ["daemon", "long-lived"],
    ["direct", "long-lived"],
    ["fallback", "long-lived"],
  ];
  for (const [mode, holder] of modes) {
    it(`mode ${mode}: live → ${holder}`, () => {
      const cwd = tmp();
      writeJsonLock(cwd, "writer.pid", 31337, mode);
      expect(inspectLock(cwd, () => true)).toEqual({ state: "live", pid: 31337, holder, file: "writer.pid", mode });
    });
    it(`mode ${mode}: dead → stale`, () => {
      const cwd = tmp();
      writeJsonLock(cwd, "writer.pid", 31337, mode);
      expect(inspectLock(cwd, () => false)).toEqual({ state: "stale", pid: 31337, files: ["writer.pid"] });
    });
  }
});

describe.skipIf(!posix)("stale lock recovery in the driver (X4, X5, tasks 5.13, 5.14)", () => {
  function setup(config: FakeConfig = {}) {
    const root = tmp();
    const log = path.join(root, "log.jsonl");
    const bin = makeFake(path.join(root, "b"), { logFile: log, status: statusJson(), failWhileLockFile: true, ...config });
    const cwd = tmp("cg-cwd-");
    const driver = createDriver({ resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined } });
    const verbs = () => {
      try {
        const text = readFileSync(log, "utf8");
        return text.trim().split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { args: string[] }).args[0]).filter((v) => v !== "version");
      } catch {
        return [];
      }
    };
    return { cwd, driver, verbs };
  }

  it("X4: stale rebuild.pid + writer.pid on an UNINITIALIZED folder → driver removes both itself, `codegraph unlock` is not called", async () => {
    const { cwd, driver, verbs } = setup();
    writeJsonLock(cwd, "rebuild.pid", DEAD, "rebuild");
    writeJsonLock(cwd, "writer.pid", DEAD, "rebuild");
    const r = await driver.index(cwd);
    expect(r.kind).toBe("ok");
    expect(existsSync(path.join(cwd, ".codegraph", "rebuild.pid"))).toBe(false);
    expect(existsSync(path.join(cwd, ".codegraph", "writer.pid"))).toBe(false);
    expect(verbs()).not.toContain("unlock");
    expect(verbs()).toEqual(["index", "index"]);
  });

  it("a stale lock on an INITIALIZED folder (own codegraph.db) is cleared by the driver and `unlock` is allowed once", async () => {
    const { cwd, driver, verbs } = setup();
    writePlainLock(cwd, DEAD);
    writeFileSync(path.join(cwd, ".codegraph", "codegraph.db"), "x");
    expect((await driver.sync(cwd)).kind).toBe("ok");
    expect(existsSync(path.join(cwd, ".codegraph", "codegraph.lock"))).toBe(false);
    expect(verbs()).toEqual(["sync", "unlock", "sync"]);
  });

  it("X5: a LIVE lock → no lock file removed, no unlock spawn, error stays lock-held", async () => {
    const { cwd, driver, verbs } = setup();
    writePlainLock(cwd, process.pid);
    writeJsonLock(cwd, "rebuild.pid", process.pid, "rebuild");
    const r = await driver.sync(cwd);
    expect(r).toMatchObject({ kind: "error", code: "lock-held" });
    expect(existsSync(path.join(cwd, ".codegraph", "codegraph.lock"))).toBe(true);
    expect(existsSync(path.join(cwd, ".codegraph", "rebuild.pid"))).toBe(true);
    expect(verbs()).toEqual(["sync"]);
  });

  it("a live lock next to a stale one: nothing is removed", async () => {
    const { cwd, driver } = setup();
    writePlainLock(cwd, DEAD);
    writeJsonLock(cwd, "writer.pid", process.pid, "daemon");
    await driver.sync(cwd);
    expect(existsSync(path.join(cwd, ".codegraph", "codegraph.lock"))).toBe(true);
    expect(existsSync(path.join(cwd, ".codegraph", "writer.pid"))).toBe(true);
  });
});
