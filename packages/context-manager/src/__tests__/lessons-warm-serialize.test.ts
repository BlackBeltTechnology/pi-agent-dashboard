// Warm reindex passes are serialized across processes under the build claim (review round 8, B3, K6.3): an older pass that
// enumerated before a new lesson existed cannot delete the row a newer pass indexed, because the newer pass cannot run
// while the older one holds the claim. Two real processes: the older pass (helpers/lessons-frozen-holder.ts, `reindex`
// freeze: after its walk listed the lessons, before it reads the first file) and this one as the newer pass.
// See change: context-manager-kernel (task 8.5).
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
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

describe("B3 (round 8): competing warm passes", () => {
  it("a newer pass cannot index while an older pass holds the claim: it reports stale, the older pass deletes nothing, the next search finds the new lesson", async () => {
    writeLesson(rig, "seed.md", "fencequark seed lesson");
    installRecordingHost();
    const owner = {};
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, owner))).outcome).toBe("ok"); // the database exists (warm)

    const older = startHolder(rig, children, "build", "reindex"); // a second process: its first search is a warm pass
    await older.paused; // it enumerated [seed.md] and holds the claim
    expect(JSON.parse(readFileSync(claimPath(rig.db), "utf8")).pid).toBe(older.pid);
    writeLesson(rig, "new.md", "fencequark new lesson written after the older pass enumerated");

    process.env.KB_FRESHNESS_BUDGET_MS = "400";
    const during = await searchScope("lessons", { query: "fencequark" }, call(rig, {})); // a session's first search: the newer pass finds the claim held
    expect(during.outcome).toBe("stale"); // not "ok": it did not index new.md under the older pass
    expect(pathsOf(during.hits)).toEqual(["seed.md"]);

    older.resume();
    const r = await older.result;
    expect(r.code, r.err).toBe(0);
    expect(existsSync(claimPath(rig.db))).toBe(false); // released

    process.env.KB_FRESHNESS_BUDGET_MS = "60000";
    const after = await searchScope("lessons", { query: "fencequark" }, call(rig, owner));
    expect(after.outcome).toBe("ok");
    expect(pathsOf(after.hits)).toEqual(["new.md", "seed.md"]); // the lesson remains and is found
  });
});
