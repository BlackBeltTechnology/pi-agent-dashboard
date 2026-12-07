// A lesson write by one process during ANOTHER process's first build is not lost (review round 6, B3, K6.3): with no
// database and no local job the write hook persists `lessons.writes` in the store directory, and the builder compares it
// with its enumeration time after publication, so the session that built searches a tree that includes the write. Two real
// processes: the builder (helpers/lessons-frozen-holder.ts, frozen at its publish, after it enumerated) and this process
// as the writer. See change: context-manager-kernel (task 8.5).
import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lessonsOnToolResult, searchScope } from "../scopes.js";
import { startHolder } from "./helpers/lessons-holder-rig.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const rig = useLessonsRig();
const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
});
const writeHook = (file: string) => lessonsOnToolResult({ toolName: "write", input: { path: file }, isError: false }, { cwd: rig.root, sessionManager: {} } as never);

describe("a write during another process's first build", () => {
  it("written after the builder enumerated and before it published: the builder's session finds the lesson", async () => {
    writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    const builder = startHolder(rig, children, "build", "publish");
    await builder.paused; // enumerated a.md, finished its temp index, claim held, about to publish
    expect(existsSync(rig.db)).toBe(false);
    const file = writeLesson(rig, "b.md", "fencequark second lesson written during the other process's build");
    await writeHook(file); // no database, no job in this process: the write is recorded for the builder
    expect(readFileSync(join(dirname(rig.db), "lessons.writes"), "utf8")).toMatch(/^\d+ \d+\n$/);

    builder.resume();
    const r = await builder.result;
    expect(r.code, r.err).toBe(0);
    const out = JSON.parse(r.out.trim());
    expect(out.outcome).toBe("ok");
    expect(out.hits.map((h: { path: string }) => h.path).sort()).toEqual(["a.md", "b.md"]); // the follow-up reindex ran before the session was marked synced
  });

  it("written before the builder enumerated: nothing is reindexed on its account (the marker is older than the walk)", async () => {
    const file = writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    await writeHook(file); // recorded, but the build below enumerates after it
    await new Promise((r) => setTimeout(r, 20));
    const builder = startHolder(rig, children, "build", "publish");
    await builder.paused;
    builder.resume();
    const r = await builder.result;
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out.trim()).hits.map((h: { path: string }) => h.path)).toEqual(["a.md"]);
  });

  // Replaces "the write hook with a database present records nothing" (round 7 follow-up): that asserted the earlier design of THIS
  // change (a marker only while no database exists), not upstream behaviour. The write generation needs every write recorded so a
  // writer that exits before its debounce still reaches every other session: the stronger guarantee replaces the old expectation.
  it("the write hook with a database present appends one more record to the marker (the generation grows)", async () => {
    const file = writeLesson(rig, "a.md", "fencequark first lesson");
    installRecordingHost();
    expect((await searchScope("lessons", { query: "fencequark" }, call(rig, {}))).outcome).toBe("ok");
    const marker = join(dirname(rig.db), "lessons.writes");
    expect(existsSync(marker)).toBe(false);
    await writeHook(file);
    expect(readFileSync(marker, "utf8")).toMatch(/^\d+ \d+\n$/);
    await writeHook(file);
    expect(readFileSync(marker, "utf8").split("\n").filter(Boolean)).toHaveLength(2);
  });
});
