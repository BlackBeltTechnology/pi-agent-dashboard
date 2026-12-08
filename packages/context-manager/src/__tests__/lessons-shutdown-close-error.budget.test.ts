/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * A failed close (worker handle close throws) still lets the kernel's `session_shutdown` return within the
 * 2,000 ms cap. Re-runs the setup of its blocking twin in `lessons-shutdown-close-error.test.ts`; the
 * once-only warning, no-ack and live-worker outcomes stay covered there.
 * See change: context-manager-kernel (review r1 B3); migrate-budget-assertions.
 */
import { createQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { describe, expect, it, vi } from "vitest";
import { lessonsOnShutdown, searchScope } from "../scopes.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const BLOCKING_WORKER = new URL("../../../kb/src/__tests__/helpers/blocking-query-worker.mjs", import.meta.url);
const rig = useLessonsRig();

describe("B3: a close error never delays shutdown (budgets)", () => {
  it("closeDb rejects while the worker stays live; shutdown returns within 2000 ms", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "a.md", "closequark lesson");
    installRecordingHost(createQueryWorkerHost({ workerUrl: BLOCKING_WORKER, useWorker: true, workerData: { closeError: "close boom" } }));
    const owner = {};
    expect((await searchScope("lessons", { query: "closequark" }, call(rig, owner))).outcome).toBe("ok"); // the worker caches a handle

    const t0 = Date.now();
    await lessonsOnShutdown({ reason: "quit" }, { cwd: rig.root, sessionManager: owner } as never);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
