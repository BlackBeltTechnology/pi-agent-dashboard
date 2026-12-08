// The `/context status` lessons count is a session-owned lessons read (review round 3, B7, K6.2/K11): it records the
// database as opened by the session and, on shutdown, is cancelled and its handle closed like any other lessons read —
// even when status was the session's only lessons operation. See change: context-manager-kernel (task 8.4, 11.2).
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { lessonsCount, lessonsOnShutdown, searchScope } from "../scopes.js";
import { call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 20_000 });
const rig = useLessonsRig();
const ctxOf = (owner: object) => ({ sessionManager: owner, cwd: rig.root }) as never;

describe("B7: the status count belongs to its session", () => {
  it("a warm status as the session's only lessons operation: shutdown requests the lessons db close and releases the session", async () => {
    writeLesson(rig, "a.md", "statusquark lesson");
    const host = installRecordingHost();
    expect((await searchScope("lessons", { query: "statusquark" }, call(rig, {}))).outcome).toBe("ok"); // another session built the index
    const owner = {};
    expect(await lessonsCount(call(rig, owner))).toMatchObject({ state: "chunks" });
    host.rec.closeDb.length = 0;
    await lessonsOnShutdown({}, ctxOf(owner));
    expect(host.rec.release).toContain(owner);
    expect(host.rec.closeDb).toEqual([{ db: rig.db, opts: undefined }]);
  });

  it("a count still pending at shutdown is cancelled (no pending request left) and the handle is closed", async () => {
    writeLesson(rig, "a.md", "statusquark lesson");
    const host = installRecordingHost();
    expect((await searchScope("lessons", { query: "statusquark" }, call(rig, {}))).outcome).toBe("ok");
    const release = join(rig.home, "release");
    const owner = {};
    host.blockNext(release); // the worker holds the count until the file exists
    const pending = lessonsCount(call(rig, owner));
    for (let t = 0; !host.rec.run.some((r) => r.msg.counts) && t < 5000; t += 10) await sleep(10);
    expect(host.rec.run.some((r) => r.msg.counts && r.opts.owner === owner)).toBe(true);
    const shut = lessonsOnShutdown({}, ctxOf(owner));
    expect(await pending).toEqual({ state: "unavailable" }); // cancelled by the release, not left waiting
    writeFileSync(release, ""); // let the blocked worker go so it can close the handle
    await shut;
    expect(host.rec.closeDb.some((c) => c.db === rig.db)).toBe(true);
    expect(existsSync(rig.db)).toBe(true); // a close, never a delete
  });
});
