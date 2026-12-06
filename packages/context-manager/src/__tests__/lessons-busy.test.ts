// lessons.db busy: no lock wait on the session thread (test-plan #X6, K6). A second `node:sqlite` connection
// holds `BEGIN IMMEDIATE` on an indexed lessons.db; the kernel's write connection has `busy_timeout` 0, so the
// reindex fails at once with SQLITE_BUSY and retries by timer backoff within the freshness budget, then is
// deferred (one warning). A 10 ms interval probe on the session thread must keep ticking. The search returns the
// existing index as `stale`; after the lock is released the next write is found.
// Exemplar: packages/kb-extension/src/__tests__/index-integrity-reindex.test.ts. See change: context-manager-kernel (task 8.4b).
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { STALE_LINE, searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();

describe("X6: lessons.db busy, no lock wait on the session thread", () => {
  it("defers the reindex (one warning), serves the existing index as stale, never blocks the thread, finds the write after release", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "400";
    writeLesson(rig, "a.md", "busyquark lesson about locks");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const c = call(rig, fake.ctx.sessionManager);
    expect((await searchScope("lessons", { query: "busyquark" }, c)).outcome).toBe("ok"); // indexed

    const lock = new DatabaseSync(rig.db);
    lock.exec("BEGIN IMMEDIATE");
    let last = performance.now();
    let maxGap = 0;
    const probe = setInterval(() => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
    }, 10);
    try {
      const file = writeLesson(rig, "b.md", "busyquark second lesson");
      await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
      const r = await searchScope("lessons", { query: "busyquark" }, c);
      expect(r.outcome).toBe("stale");
      expect(r.status).toBe(STALE_LINE);
      expect(r.hits.map((h) => h.path)).toEqual(["a.md"]); // the existing index
      await sleep(600); // the lock outlives the budget; nothing else fires
      expect(maxGap).toBeLessThan(100);
    } finally {
      clearInterval(probe);
    }
    const deferred = () => rig.warn.mock.calls.filter((w) => String(w[0]).includes("[context-manager] lessons reindex deferred (index busy)"));
    expect(deferred()).toHaveLength(1);

    lock.exec("ROLLBACK");
    lock.close();
    const file = writeLesson(rig, "b.md", "busyquark second lesson, rewritten");
    await fake.toolResult({ toolName: "write", toolCallId: "w2", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
    const after = await searchScope("lessons", { query: "busyquark" }, c);
    expect(after.outcome).toBe("ok");
    expect(after.hits.map((h) => h.path).sort()).toEqual(["a.md", "b.md"]);
    expect(deferred()).toHaveLength(1);
    expect(fake.errors).toEqual([]);
  }, 20_000);
});
