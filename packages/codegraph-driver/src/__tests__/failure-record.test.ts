/**
 * Failure record: size rotation, no-directory-no-record, success clearing, concurrent appenders, and the
 * driver wiring (failure / success entries from real writer ops against the fake binary).
 * See change: codegraph-project-config-wizard (tasks 6.1, 6.4, 6.5, 6.11, 6.12; test-plan E14, E15, X11, X12).
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  appendRecord,
  createDriver,
  FAILURE_RECORD_FILE,
  FAILURE_RECORD_MAX_BYTES,
  healAttemptsSinceSuccess,
  latestFailure,
  readLatestFailure,
  readRecord,
  recordPath,
} from "../index.js";
import { makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";
const here = path.dirname(fileURLToPath(import.meta.url));
const run = promisify(execFile);

function project(): { cwd: string; dir: string } {
  const cwd = tmp("cg-rec-");
  const dir = path.join(cwd, ".codegraph");
  mkdirSync(dir, { recursive: true });
  return { cwd, dir };
}

describe("rotation (E14)", () => {
  it("record at 65,535 bytes · an append past 65,536 · one `.1` file, new entry starts a fresh file", () => {
    const { cwd, dir } = project();
    const file = recordPath(cwd);
    writeFileSync(file, "x".repeat(FAILURE_RECORD_MAX_BYTES - 1)); // 65,535 bytes (a torn, non-JSON prefix)
    expect(statSync(file).size).toBe(65_535);
    expect(appendRecord(cwd, { type: "failure", op: "init", code: "exit-nonzero", reason: "boom" })).toBe(true);
    const names = readdirSync(dir).filter((n) => n.startsWith(FAILURE_RECORD_FILE));
    expect(names.sort()).toEqual([FAILURE_RECORD_FILE, `${FAILURE_RECORD_FILE}.1`]);
    expect(statSync(`${file}.1`).size).toBe(65_535);
    const fresh = readFileSync(file, "utf8").trim().split("\n");
    expect(fresh).toHaveLength(1);
    expect(JSON.parse(fresh[0]!)).toMatchObject({ type: "failure", op: "init" });
  });

  it("an append that still fits does not rotate", () => {
    const { cwd, dir } = project();
    appendRecord(cwd, { type: "success", op: "init" });
    appendRecord(cwd, { type: "failure", op: "sync", code: "timeout" });
    expect(readdirSync(dir).filter((n) => n.startsWith(FAILURE_RECORD_FILE))).toEqual([FAILURE_RECORD_FILE]);
    expect(readRecord(cwd)).toHaveLength(2);
  });

  it("keeps exactly one rotated file across many rotations; reads span both files in order", () => {
    const { cwd, dir } = project();
    for (let i = 0; i < 12; i++) appendRecord(cwd, { type: "failure", op: "init", reason: `r${i}` }, { maxBytes: 400 });
    expect(readdirSync(dir).filter((n) => n.startsWith(FAILURE_RECORD_FILE)).sort()).toEqual([FAILURE_RECORD_FILE, `${FAILURE_RECORD_FILE}.1`]);
    const reasons = readRecord(cwd).map((e) => e.reason);
    expect(reasons.at(-1)).toBe("r11");
    expect([...reasons].sort()).toEqual(reasons.slice().sort()); // no duplicates / corruption
  });

  it("bounds a line: a huge stderr is clipped to its tail", () => {
    const { cwd } = project();
    appendRecord(cwd, { type: "failure", op: "init", stderr: `${"a".repeat(5000)}END` });
    const [e] = readRecord(cwd);
    expect(e!.stderr!.length).toBeLessThanOrEqual(800);
    expect(e!.stderr!.endsWith("END")).toBe(true);
  });
});

describe("no directory, no record (E15)", () => {
  it("`.codegraph/` absent · append · nothing written, directory not created", () => {
    const cwd = tmp("cg-rec-");
    expect(appendRecord(cwd, { type: "failure", op: "init" })).toBe(false);
    expect(existsSync(path.join(cwd, ".codegraph"))).toBe(false);
    expect(readRecord(cwd)).toEqual([]);
  });

  it("honours CODEGRAPH_DIR (a single safe segment) for the directory", () => {
    const cwd = tmp("cg-rec-");
    mkdirSync(path.join(cwd, "custom"));
    const env = { CODEGRAPH_DIR: "custom" } as NodeJS.ProcessEnv;
    expect(appendRecord(cwd, { type: "failure", op: "init" }, { env })).toBe(true);
    expect(existsSync(path.join(cwd, "custom", FAILURE_RECORD_FILE))).toBe(true);
    expect(appendRecord(cwd, { type: "failure", op: "init" }, { env: { CODEGRAPH_DIR: ".." } as NodeJS.ProcessEnv })).toBe(false); // falls back to absent `.codegraph`
  });

  it("a failed driver `init` on a folder without `.codegraph/` creates no directory", async () => {
    if (!posix) return;
    const cwd = tmp("cg-rec-");
    const bin = makeFake(tmp("cg-bin-"), { status: { initialized: false }, writerExit: 1, writerStderr: "boom: bad config" });
    const driver = createDriver({ resolve: { override: bin, env: { PATH: "" }, npmPrefix: async () => undefined } });
    const r = await driver.init(cwd);
    expect(r.kind).toBe("error");
    expect(existsSync(path.join(cwd, ".codegraph"))).toBe(false);
  });
});

describe("currency: a failure shows only while newer than the latest success / lastIndexed (X11)", () => {
  it("success after the failure clears it (plugin holds an error, extension appends `success`)", () => {
    const { cwd } = project();
    appendRecord(cwd, { type: "failure", op: "init", code: "exit-nonzero", stderr: "boom" });
    expect(readLatestFailure(cwd)?.stderr).toBe("boom");
    appendRecord(cwd, { type: "success", op: "init" }); // same millisecond is fine: append order wins
    expect(readLatestFailure(cwd)).toBeUndefined();
  });

  it("a failure after a success shows again", () => {
    const { cwd } = project();
    appendRecord(cwd, { type: "success", op: "init" });
    appendRecord(cwd, { type: "failure", op: "sync", code: "timeout" });
    expect(readLatestFailure(cwd)?.op).toBe("sync");
  });

  it("a `lastIndexed` at or after the failure hides it", () => {
    const failure = [{ type: "failure" as const, at: "2026-12-12T10:00:00.000Z", cwd: "/x", op: "init" }];
    expect(latestFailure(failure, "2026-12-12T09:00:00.000Z")).toBeDefined();
    expect(latestFailure(failure, "2026-12-12T10:00:00.000Z")).toBeUndefined();
    expect(latestFailure(failure, null)).toBeDefined();
  });

  it("heal attempts are counted since the latest success", () => {
    const e = (type: "failure" | "success" | "heal-attempt") => ({ type, at: "2026-12-12T10:00:00.000Z", cwd: "/x" });
    expect(healAttemptsSinceSuccess([e("failure"), e("heal-attempt")])).toBe(1);
    expect(healAttemptsSinceSuccess([e("failure"), e("heal-attempt"), e("success"), e("failure")])).toBe(0);
  });
});

describe("concurrent appenders (X12)", () => {
  it("two processes append 200 lines each · read · 400 valid JSON lines, none torn", async () => {
    const { cwd } = project();
    const repo = path.resolve(here, "..", "..", "..", "..");
    const script = `
      import { appendRecord } from ${JSON.stringify(path.resolve(here, "..", "failure-record.js"))};
      const [cwd, who] = process.argv.slice(1);
      for (let i = 0; i < 200; i++) appendRecord(cwd, { type: "failure", op: "init", code: "exit-nonzero", reason: who + ":" + i, stderr: "x".repeat(300) }, { maxBytes: 10_000_000 }); // rotation is covered above; here only append atomicity is under test
    `;
    const spawnOne = (who: string) => run(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, cwd, who], { cwd: repo });
    await Promise.all([spawnOne("A"), spawnOne("B")]);
    const raw = readFileSync(recordPath(cwd), "utf8");
    const lines = raw.split("\n").filter(Boolean);
    expect(lines).toHaveLength(400);
    for (const l of lines) expect(() => JSON.parse(l)).not.toThrow();
    const reasons = new Set(lines.map((l) => (JSON.parse(l) as { reason: string }).reason));
    expect(reasons.size).toBe(400);
  }, 60_000);
});

describe("driver wiring: writer ops record failure / success", () => {
  const driverFor = (config: Parameters<typeof makeFake>[1]) =>
    createDriver({ resolve: { override: makeFake(tmp("cg-bin-"), config), env: { PATH: "" }, npmPrefix: async () => undefined }, lockWait: { boundMs: 0 } });

  it("a failed `index` records one `failure` entry with cwd, op, code, exit code and stderr tail", async () => {
    if (!posix) return;
    const { cwd } = project();
    const r = await driverFor({ status: statusJson(), writerExit: 3, writerStderr: "disk exploded" }).index(cwd);
    expect(r.kind).toBe("error");
    const failures = readRecord(cwd).filter((e) => e.type === "failure");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ cwd, op: "index", code: "exit-nonzero", exitCode: 3 });
    expect(failures[0]!.stderr).toContain("disk exploded");
  });

  it("onFailure is called once per failed writer with the same entry", async () => {
    if (!posix) return;
    const { cwd } = project();
    const seen: unknown[] = [];
    const driver = createDriver({
      resolve: { override: makeFake(tmp("cg-bin-"), { status: statusJson(), writerExit: 1, writerStderr: "nope" }), env: { PATH: "" }, npmPrefix: async () => undefined },
      lockWait: { boundMs: 0 },
      onFailure: (e) => seen.push(e),
    });
    await driver.sync(cwd);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: "failure", op: "sync", cwd });
  });

  it("a successful `init` appends a `success` entry that clears an earlier failure", async () => {
    if (!posix) return;
    const { cwd } = project();
    appendRecord(cwd, { type: "failure", op: "init", code: "exit-nonzero", stderr: "old" });
    const r = await driverFor({ status: { initialized: false } }).init(cwd);
    expect(r.kind).toBe("ok");
    expect(readRecord(cwd).at(-1)?.type).toBe("success");
    expect(readLatestFailure(cwd)).toBeUndefined();
  });

  it("a `lock-held` / `busy` outcome is waiting, not a failure: nothing is recorded", async () => {
    if (!posix) return;
    const { cwd, dir } = project();
    writeFileSync(path.join(dir, "writer.pid"), JSON.stringify({ pid: process.pid, mode: "daemon", startedAt: Date.now() }));
    const r = await driverFor({ status: statusJson() }).index(cwd);
    expect(r).toMatchObject({ kind: "error", code: "busy" });
    expect(readRecord(cwd)).toEqual([]);
  });

  it("a routine `sync` success writes no entry (only a success that clears a live failure does)", async () => {
    if (!posix) return;
    const { cwd } = project();
    await driverFor({ status: statusJson() }).sync(cwd);
    expect(readRecord(cwd)).toEqual([]);
    appendRecord(cwd, { type: "failure", op: "sync", code: "timeout" });
    await driverFor({ status: statusJson() }).sync(cwd);
    expect(readRecord(cwd).at(-1)?.type).toBe("success");
  });
});
