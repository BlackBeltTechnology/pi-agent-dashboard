/**
 * Self-heal seam: a real driver over a scriptable fake binary that models the folder's database files.
 * See change: codegraph-project-config-wizard (tasks 6.2, 6.6–6.10; test-plan X6, X7, X8, X9, X10).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appendRecord, createDriver, HEAL_BACKUP_SUFFIX, isCorruptionError, readRecord } from "../index.js";
import { statusJson, tmp } from "./fake-codegraph.js";
import { type HealFakeConfig, makeHealFake, type StatusReply } from "./fake-heal-codegraph.js";

const posix = process.platform !== "win32";
const BAK = HEAL_BACKUP_SUFFIX;

const MALFORMED: StatusReply = { exit: 1, stderr: "Error: database disk image is malformed" };
const TIMEOUT: StatusReply = { sleepMs: 5_000, stdout: JSON.stringify(statusJson()) };
const NOT_INIT: StatusReply = { stdout: JSON.stringify({ initialized: false }) };
const OK: StatusReply = { stdout: JSON.stringify(statusJson()) };

interface Log {
  args: string[];
  ls: string[];
  record: string;
}

function setup(cfg: Partial<HealFakeConfig> & { before: StatusReply }, driverOpts: Parameters<typeof createDriver>[0] = {}) {
  const cwd = tmp("cg-heal-");
  const bin = tmp("cg-bin-");
  const logFile = path.join(bin, "calls.jsonl");
  const fake = makeHealFake(bin, { after: OK, ...cfg, logFile });
  const driver = createDriver({
    queryTimeoutMs: 400,
    lockWait: { boundMs: 0 },
    ...driverOpts,
    resolve: { env: { PATH: "" }, override: fake, npmPrefix: async () => undefined },
  });
  const dir = path.join(cwd, ".codegraph");
  const calls = (): Log[] => (existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Log).filter((c) => c.args[0] !== "version") : []);
  const writeDb = (files: Record<string, string> = { "codegraph.db": "OLD-DB" }) => {
    mkdirSync(dir, { recursive: true });
    for (const [f, body] of Object.entries(files)) writeFileSync(path.join(dir, f), body);
  };
  const lock = (mode: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "writer.pid"), JSON.stringify({ pid: process.pid, mode, startedAt: Date.now() }));
  };
  const read = (f: string) => readFileSync(path.join(dir, f), "utf8");
  const files = () => (existsSync(dir) ? readdirSync(dir).sort() : []);
  const healAttempts = () => readRecord(cwd).filter((e) => e.type === "heal-attempt").length;
  return { cwd, dir, driver, calls, writeDb, lock, read, files, healAttempts };
}

describe.skipIf(!posix)("heal trigger (X6)", () => {
  const statuses: Array<[string, StatusReply, boolean]> = [
    ["malformed", MALFORMED, true],
    ["timeout", TIMEOUT, false],
    ["not-initialized", NOT_INIT, true],
    ["ok", OK, false],
  ];
  const rows: Array<[string, boolean, boolean, StatusReply, boolean]> = [];
  for (const ownDb of [true, false]) for (const live of [false, true]) for (const [name, reply, wantsHeal] of statuses) rows.push([name, ownDb, live, reply, wantsHeal && ownDb && !live]);

  it.each(rows)("status %s · own db %s · live lock %s → heal only when no lock, own db, malformed/not-initialized (expect heal: %s)", async (_n, ownDb, live, reply, expectHeal) => {
    const t = setup({ before: reply });
    if (ownDb) t.writeDb();
    if (live) t.lock("rebuild");
    const r = await t.driver.heal(t.cwd);
    expect(r.kind).toBe("ok");
    expect(t.healAttempts()).toBe(expectHeal ? 1 : 0);
    if (r.kind === "ok") expect(r.value.healed).toBe(expectHeal);
    if (!expectHeal && ownDb) expect(t.read("codegraph.db")).toBe("OLD-DB"); // untouched
  });

  it("a writer (`init`) over a malformed own index heals instead of failing", async () => {
    const t = setup({ before: MALFORMED });
    t.writeDb();
    const r = await t.driver.init(t.cwd);
    expect(r.kind).toBe("ok");
    expect(t.healAttempts()).toBe(1);
    expect(t.read("codegraph.db")).toBe("NEW");
  });

  it("not-initialized with the folder's own non-empty db heals (a plain `init` would fail at the foreign-database check)", async () => {
    const t = setup({ before: NOT_INIT });
    t.writeDb({ "codegraph.db": "this is not sqlite" });
    expect((await t.driver.init(t.cwd)).kind).toBe("ok");
    expect(t.healAttempts()).toBe(1);
  });

  it("an EMPTY own db with not-initialized does not heal (a plain `init` handles it)", async () => {
    const t = setup({ before: NOT_INIT, initCreates: false });
    t.writeDb({ "codegraph.db": "" });
    await t.driver.heal(t.cwd);
    expect(t.healAttempts()).toBe(0);
  });

  it("never heals on timeout, even for an index writer", async () => {
    const t = setup({ before: TIMEOUT, indexExit: 1, indexStderr: "boom" });
    t.writeDb();
    const r = await t.driver.index(t.cwd);
    expect(r.kind).toBe("error");
    expect(t.healAttempts()).toBe(0);
    expect(t.read("codegraph.db")).toBe("OLD-DB");
  });

  it("only an ANCESTOR has a db → no heal for the subfolder (status walks up; a malformed ancestor is not ours)", async () => {
    const t = setup({ before: MALFORMED });
    const sub = path.join(t.cwd, "pkg", "app");
    mkdirSync(sub, { recursive: true });
    t.writeDb(); // the ancestor's index
    const r = await t.driver.heal(sub);
    expect(r).toMatchObject({ kind: "ok", value: { healed: false, skipped: "no-own-db" } });
    expect(t.calls().some((c) => c.args[0] === "init")).toBe(false);
    expect(t.read("codegraph.db")).toBe("OLD-DB");
  });

  it("a failed `index` over a corrupt own index heals", async () => {
    const t = setup({ before: MALFORMED, indexExit: 1, indexStderr: "database disk image is malformed" });
    t.writeDb();
    expect((await t.driver.index(t.cwd)).kind).toBe("ok");
    expect(t.healAttempts()).toBe(1);
  });

  it("a live lock found at heal time skips with `live-lock`", async () => {
    const t = setup({ before: MALFORMED });
    t.writeDb();
    t.lock("daemon");
    expect(await t.driver.heal(t.cwd)).toMatchObject({ kind: "ok", value: { healed: false, skipped: "live-lock" } });
  });
});

describe.skipIf(!posix)("heal steps (X7, X8)", () => {
  it("X8: heal moves the files aside, `init --yes`, verifies with `status`, deletes the backup only AFTER the verify", async () => {
    const t = setup({ before: MALFORMED, initWal: true });
    t.writeDb({ "codegraph.db": "OLD-DB", "codegraph.db-wal": "OLD-WAL", "codegraph.db-shm": "OLD-SHM" });
    const r = await t.driver.init(t.cwd);
    expect(r.kind).toBe("ok");
    const seq = t.calls().map((c) => c.args[0]);
    expect(seq).toEqual(["status", "init", "status"]);
    const [, initCall, verifyCall] = t.calls();
    expect(initCall!.args).toEqual(["init", t.cwd, "--yes"]);
    expect(initCall!.ls).not.toContain("codegraph.db"); // moved aside before the rebuild
    expect(initCall!.ls).toEqual(expect.arrayContaining([`codegraph.db${BAK}`, `codegraph.db-wal${BAK}`, `codegraph.db-shm${BAK}`]));
    expect(verifyCall!.ls).toEqual(expect.arrayContaining([`codegraph.db${BAK}`])); // backup still there while verifying
    expect(t.files().filter((f) => f.endsWith(BAK))).toEqual([]); // deleted after the verify
    expect(t.read("codegraph.db")).toBe("NEW");
    expect(readRecord(t.cwd).at(-1)?.type).toBe("success");
  });

  it("the failure and the heal-attempt are in the record BEFORE the rebuild starts", async () => {
    const t = setup({ before: MALFORMED });
    t.writeDb();
    await t.driver.init(t.cwd);
    const initCall = t.calls().find((c) => c.args[0] === "init")!;
    const types = initCall.record.trim().split("\n").map((l) => (JSON.parse(l) as { type: string }).type);
    expect(types).toEqual(["failure", "heal-attempt"]);
  });

  it("X8b: a rebuild that does not verify restores the backup (status still not initialized)", async () => {
    const t = setup({ before: MALFORMED, after: NOT_INIT });
    t.writeDb({ "codegraph.db": "OLD-DB", "codegraph.db-wal": "OLD-WAL" });
    const r = await t.driver.init(t.cwd);
    expect(r.kind).toBe("error");
    expect(t.read("codegraph.db")).toBe("OLD-DB");
    expect(t.read("codegraph.db-wal")).toBe("OLD-WAL");
    expect(t.files().filter((f) => f.endsWith(BAK))).toEqual([]);
  });

  it("X7: the rebuild fails after creating new -wal/-shm · failed files removed, backup (db, wal, shm) restored, error carries stderr", async () => {
    const t = setup({ before: MALFORMED, initWal: true, initExit: 1, initStderr: "SQLITE_FULL: disk is full" });
    t.writeDb({ "codegraph.db": "OLD-DB", "codegraph.db-wal": "OLD-WAL", "codegraph.db-shm": "OLD-SHM" });
    const r = await t.driver.init(t.cwd);
    expect(r).toMatchObject({ kind: "error", code: "exit-nonzero" });
    if (r.kind === "error") expect(r.stderr).toContain("disk is full");
    expect(t.read("codegraph.db")).toBe("OLD-DB");
    expect(t.read("codegraph.db-wal")).toBe("OLD-WAL");
    expect(t.read("codegraph.db-shm")).toBe("OLD-SHM");
    expect(t.files()).not.toContain(`codegraph.db${BAK}`);
    const failures = readRecord(t.cwd).filter((e) => e.type === "failure");
    expect(failures.at(-1)?.stderr).toContain("disk is full"); // surfaced as the current failure
  });

  it("X7b: new -wal/-shm that the old index did not have are removed on failure", async () => {
    const t = setup({ before: MALFORMED, initWal: true, initExit: 1, initStderr: "boom" });
    t.writeDb({ "codegraph.db": "OLD-DB" });
    await t.driver.init(t.cwd);
    expect(t.files().filter((f) => f.startsWith("codegraph.db"))).toEqual(["codegraph.db"]);
    expect(t.read("codegraph.db")).toBe("OLD-DB");
  });
});

describe.skipIf(!posix)("one heal per failure (X9) and the interrupted-valid path (X10)", () => {
  it("X9: a failure already followed by a `heal-attempt` · next writer · no second heal", async () => {
    const t = setup({ before: MALFORMED });
    t.writeDb();
    appendRecord(t.cwd, { type: "failure", op: "init", code: "exit-nonzero", reason: "malformed" });
    appendRecord(t.cwd, { type: "heal-attempt", op: "heal" });
    await t.driver.init(t.cwd);
    expect(t.healAttempts()).toBe(1); // still only the earlier one
    expect(t.read("codegraph.db")).toBe("OLD-DB"); // never moved aside
    expect(t.files().filter((f) => f.endsWith(BAK))).toEqual([]);
  });

  it("a later success resets the budget: the next corruption heals again", async () => {
    const t = setup({ before: MALFORMED });
    t.writeDb();
    appendRecord(t.cwd, { type: "heal-attempt", op: "heal" });
    appendRecord(t.cwd, { type: "success", op: "init" });
    expect((await t.driver.init(t.cwd)).kind).toBe("ok");
    expect(t.healAttempts()).toBe(2);
  });

  it("X10: a not-ready but VALID index rebuilds with `index`, never heals", async () => {
    const t = setup({ before: { stdout: JSON.stringify(statusJson({ state: "building" })) } });
    t.writeDb();
    expect((await t.driver.init(t.cwd)).kind).toBe("ok");
    expect(t.calls().map((c) => c.args[0])).toEqual(["status", "index"]);
    expect(t.healAttempts()).toBe(0);
    expect(t.read("codegraph.db")).toBe("OLD-DB");
  });
});

describe("isCorruptionError", () => {
  const err = (reason: string, code: "exit-nonzero" | "timeout" = "exit-nonzero") => ({ kind: "error" as const, code, reason });
  it("matches SQLite corruption messages on a non-zero exit only", () => {
    expect(isCorruptionError(err("database disk image is malformed"))).toBe(true);
    expect(isCorruptionError(err("SqliteError: file is not a database"))).toBe(true);
    expect(isCorruptionError(err("codegraph timed out", "timeout"))).toBe(false);
    expect(isCorruptionError(err("database disk image is malformed", "timeout"))).toBe(false);
    expect(isCorruptionError(err("permission denied"))).toBe(false);
  });
});
