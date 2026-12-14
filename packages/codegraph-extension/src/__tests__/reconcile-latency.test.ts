/**
 * P1 — explore reconcile while a live lock is held (fake wait clock): the foreground path makes ONE attempt
 * and never waits, so `explore` is served inside the reconcile budget. Real driver over the fake CodeGraph binary.
 * See change: codegraph-project-config-wizard (task 5.9; test-plan P1).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createDriver } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { describe, expect, it } from "vitest";
import { makeFake, statusJson, tmp } from "../../../codegraph-driver/src/__tests__/fake-codegraph.js";
import { createLifecycle } from "../lifecycle.js";

const posix = process.platform !== "win32";

describe.skipIf(!posix)("P1: reconcile never waits on a live lock", () => {
  it("returns within the 3,000 ms budget, issues one sync spawn, sleeps zero times", async () => {
    const root = tmp();
    const log = path.join(root, "log.jsonl");
    const bin = makeFake(path.join(root, "b"), {
      logFile: log,
      status: statusJson(), // pending changes → the explore path reconciles
      writerExit: 1,
      writerStderr: "CodeGraph database is locked by another process (PID 1).",
    });
    const cwd = tmp("cg-cwd-");
    mkdirSync(path.join(cwd, ".codegraph"), { recursive: true });
    writeFileSync(path.join(cwd, ".codegraph", "writer.pid"), `${JSON.stringify({ pid: process.pid, mode: "rebuild", startedAt: 1 })}\n`); // live, short-lived

    const sleeps: number[] = [];
    const wall = 0;
    const clock = { now: () => wall, sleep: async (ms: number) => void sleeps.push(ms) };
    const driver = createDriver({ resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined }, lockWait: { clock } });
    const lc = createLifecycle(driver, { now: () => wall });

    const r = await lc.explore(cwd, "f1");

    expect(r.kind).toBe("result"); // the existing index is served
    expect(r.details.stale).toBe(true);
    // Latency is bounded structurally, not by wall clock (a wall-clock ceiling is a budget assertion, kept out of blocking lanes): no backoff sleep, one spawn.
    expect(sleeps).toEqual([]);
    const verbs = readFileSync(log, "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { args: string[] }).args[0]);
    expect(verbs.filter((v) => v === "sync")).toHaveLength(1);
    expect(verbs).not.toContain("unlock");
  });
});
