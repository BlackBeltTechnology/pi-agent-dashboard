// A session that shuts down stops waiting on a shared lessons build/reindex that other sessions keep alive (review
// round 2, B3, K6.2): its waits carry the session's own cancellation signal (independent of the job's controller), so
// after `release(owner)` + the acknowledged close it never resumes and posts a worker request, while the job runs on
// for the session still interested. See change: context-manager-kernel (task 8.4).
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, installRecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("B3: shutdown of one of two sessions waiting on a shared reindex", () => {
  it("the ended session's wait is cancelled and posts no worker request; the other session still gets results", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "a.md", "sharedquark lesson one");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const host = installRecordingHost();
    const ownerA = fake.ctx.sessionManager;
    const ownerB = {};
    expect((await searchScope("lessons", { query: "sharedquark" }, call(rig, ownerA))).outcome).toBe("ok"); // builds the db

    const lock = new DatabaseSync(rig.db); // write-locked: the reindex retries by timer backoff
    lock.exec("BEGIN IMMEDIATE");
    const file = writeLesson(rig, "b.md", "sharedquark lesson two");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
    const waitingA = searchScope("lessons", { query: "sharedquark" }, call(rig, ownerA)); // starts the shared reindex
    const waitingB = searchScope("lessons", { query: "sharedquark" }, call(rig, ownerB)); // joins it
    await sleep(200);
    const runsOf = (o: object) => host.rec.run.filter((r) => r.opts.owner === o).length;
    const before = { a: runsOf(ownerA), b: runsOf(ownerB) };

    await fake.emit("session_shutdown", { reason: "quit" }); // A leaves; B keeps the job alive
    expect((await waitingA).outcome).toBe("cancelled"); // at once, not when the job ends
    expect(host.rec.release).toEqual([ownerA]);

    lock.exec("ROLLBACK"); // the job proceeds for B
    lock.close();
    const b = await waitingB;
    expect(b.outcome).toBe("ok");
    expect(b.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
    expect(runsOf(ownerA)).toBe(before.a); // the ended session posted nothing
    expect(runsOf(ownerB)).toBe(before.b + 1);
  });
});
