// A warm pass fences its destructive work INSIDE its write transaction (review round 9, B3, K6.3): an older pass that enumerated
// an EMPTY root (so no per-file heartbeat ever runs) and froze before its write transaction cannot commit deletions of a newer
// pass's rows after its claim was taken over. Two real processes: the older pass (helpers/lessons-frozen-holder.ts, `begin`
// freeze: right before `BEGIN IMMEDIATE`) and this one as the successor.
// See change: context-manager-kernel (review r9 B3).
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, utimesSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPath, searchScope } from "../scopes.js";
import { startHolder } from "./helpers/lessons-holder-rig.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});

const pathsOf = (hits: { path: string }[]): string[] => hits.map((h) => h.path).sort();

describe("B3 (round 9): the deletion sweep of an older warm pass is fenced inside its write transaction", () => {
  it("an older pass that listed an empty root, froze before its write transaction and lost its claim rolls its deletion back", async () => {
    const seed = writeLesson(rig, "seed.md", "fencequark seed lesson");
    installRecordingHost();
    const synced = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, synced))).outcome).toBe("ok"); // warm; this session is synced
    unlinkSync(seed); // the root is now EMPTY: the older pass lists no file, so no per-file heartbeat can ever run

    const older = startHolder(rig, children, "build", "begin"); // its first search is a warm pass
    await older.paused; // it listed the empty root and holds the claim, frozen right before its write transaction
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid).toBe(older.pid);
    const old = new Date(Date.now() - 31_000);
    utimesSync(claimPath(rig.db), old, old); // it missed its heartbeat

    writeLesson(rig, "new.md", "fencequark new lesson written after the older pass enumerated");
    const successor = await searchScope("lessons", { query: "fencequark" }, call(rig, {})); // takes the claim over, indexes new.md, records the generation
    expect(successor.outcome).toBe("ok");
    expect(pathsOf(successor.hits)).toEqual(["new.md"]);

    older.resume(); // its write transaction opens now: the fence inside it finds the claim gone
    const r = await older.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).outcome).toBe("ok"); // its fenced pass rolled back, then (the claim free again) it reindexed the store it no longer owned
    expect(existsSync(claimPath(rig.db))).toBe(false); // the successor released its own; the older pass created none

    const after = await searchScope("lessons", { query: "fencequark" }, call(rig, synced)); // the previously synced session
    expect(after.outcome).toBe("ok");
    expect(pathsOf(after.hits)).toEqual(["new.md"]); // the newer pass's rows survived the older pass's deletion sweep
  });
});
