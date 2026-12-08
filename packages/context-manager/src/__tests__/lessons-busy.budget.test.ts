/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * lessons.db busy: while a second connection holds `BEGIN IMMEDIATE`, the deferred reindex never blocks the
 * session thread — a 10 ms interval probe sees a max gap < 100 ms. Re-runs the setup of its blocking twin in
 * `lessons-busy.test.ts`; stale outcome, the one deferral warning and the post-release find stay covered there.
 * See change: context-manager-kernel (test-plan #X6, task 8.4b); migrate-budget-assertions.
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();

describe("X6: lessons.db busy (budgets)", () => {
  it("never blocks the session thread while the reindex is deferred (max tick gap < 100 ms)", async () => {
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
      await searchScope("lessons", { query: "busyquark" }, c);
      await sleep(600); // the lock outlives the budget; nothing else fires
      expect(maxGap).toBeLessThan(100);
    } finally {
      clearInterval(probe);
      lock.exec("ROLLBACK");
      lock.close();
    }
  }, 20_000);
});
