// Shutdown never treats a failed close as an acknowledged one (review r1 B3, design "Acknowledged close" + "Shutdown order"). The REAL worker
// with a seam whose handle close throws (kb helpers/blocking-query-worker.mjs `workerData.closeError`) stays live: `closeDb` rejects, the
// kernel's `session_shutdown` logs `lessons.db close not acknowledged: <reason>` exactly once, returns within the 2,000 ms cap and does not
// throw; the worker still serves another session afterwards. The expiry path (wedged statement, one warning) is lessons-shutdown.test.ts (b).
// See change: context-manager-kernel.
import { createQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { describe, expect, it, vi } from "vitest";
import { lessonsOnShutdown, searchScope } from "../scopes.js";
import { call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const BLOCKING_WORKER = new URL("../../../kb/src/__tests__/helpers/blocking-query-worker.mjs", import.meta.url);
const rig = useLessonsRig();
const notAcked = () => rig.warn.mock.calls.filter((c) => String(c[0]).includes("lessons.db close not acknowledged"));

describe("B3: a close error is logged, never reported as acknowledged", () => {
  it("closeDb rejects while the worker stays live; shutdown logs once with the reason and returns in time", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "10000";
    writeLesson(rig, "a.md", "closequark lesson");
    const host = installRecordingHost(createQueryWorkerHost({ workerUrl: BLOCKING_WORKER, useWorker: true, workerData: { closeError: "close boom" } }));
    const owner = {};
    expect((await searchScope("lessons", { query: "closequark" }, call(rig, owner))).outcome).toBe("ok"); // the worker caches a handle

    const t0 = Date.now();
    await expect(lessonsOnShutdown({ reason: "quit" }, { cwd: rig.root, sessionManager: owner } as never)).resolves.toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(2000);

    expect(host.rec.closeDb).toEqual([{ db: rig.db }]);
    expect(host.rec.log).not.toContain("acked"); // the wrapper's `closeDb` rejected: no ack
    expect(notAcked()).toHaveLength(1);
    expect(String(notAcked()[0][0])).toContain("close boom");
    expect(host.rec.shutdown).toBe(0);

    const other = await searchScope("lessons", { query: "closequark" }, call(rig, {})); // the same live worker answers
    expect(other.outcome).toBe("ok");
    expect(notAcked()).toHaveLength(1);
  });
});
