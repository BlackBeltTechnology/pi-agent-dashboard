/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Shutdown releases lessons.db within its bounds: (a) the only session with queued requests and a parked
 * reindex — `session_shutdown` (incl. the 300 ms the test holds the statement) resolves < 2000 ms; (b) a wedged
 * statement — the handler resolves < 2500 ms. Each case re-runs the setup of its blocking twin in
 * `lessons-shutdown.test.ts` (shared rig `helpers/lessons-shutdown-rig.ts`); cancelled outcomes, the close ack,
 * the single warning and the second session's results stay covered there.
 * See change: context-manager-kernel (test-plan #X2, task 8.4); migrate-budget-assertions.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { gate, watchPasses } from "./helpers/lessons-pass-hooks.js";
import { sleep, writeLesson } from "./helpers/lessons-rig.js";
import { useShutdownRig } from "./helpers/lessons-shutdown-rig.js";

vi.setConfig({ testTimeout: 20_000 });

const { rig, until, session } = useShutdownRig();

describe("X2: shutdown releases lessons.db, bounded (budgets)", () => {
  it("(a) the only session with a parked reindex: session_shutdown resolves < 2000 ms", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    const release = join(rig.home, "release");
    const { fake, host, c } = await session(release);

    host.blockNext(release);
    const inflight = searchScope("lessons", { query: "shutquark" }, c); // held in the worker
    const queued = searchScope("lessons", { query: "shutquark" }, c); // queued behind it
    await until(() => host.rec.run.length === 3);
    await sleep(300); // the worker is inside the blocked statement

    // a reindex in flight: the pass holds the pass lock, parked at `onLocked`
    const gates = { lockedGate: gate() };
    const events = watchPasses(rig.db, gates);
    const file = writeLesson(rig, "b.md", "shutquark second lesson");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file }, content: [{ type: "text", text: "ok" }], isError: false });
    const waiting = searchScope("lessons", { query: "shutquark" }, c); // awaits the reindex
    await events.until("locked");

    const t0 = Date.now();
    const done = fake.emit("session_shutdown", { reason: "quit" });
    await sleep(300);
    writeFileSync(release, ""); // the held statement ends: the abandoned worker can exit
    await done;
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(2000);
    gates.lockedGate.open();
    await Promise.all([inflight, queued, waiting]);
    await events.jobs[events.jobs.length - 1];
  }, 20_000);

  it("(b) a wedged statement: the handler resolves < 2500 ms", async () => {
    process.env.KB_QUERY_TIMEOUT_MS = "3000";
    const release = join(rig.home, "release");
    const { fake, host, c } = await session(release);

    host.blockNext(release);
    const held = searchScope("lessons", { query: "shutquark" }, c); // holds a statement for ~4 s
    await until(() => host.rec.run.length === 2);
    await sleep(500); // the worker is inside the blocked statement (terminate() cannot interrupt it)

    const t0 = Date.now();
    await fake.emit("session_shutdown", { reason: "quit" });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(2500);
    await held;
    writeFileSync(release, ""); // the statement ends only now
  }, 30_000);
});
