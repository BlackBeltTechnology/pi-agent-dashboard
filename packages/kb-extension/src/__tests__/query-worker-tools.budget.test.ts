/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * kb_get through the query worker never blocks the session thread while the worker is busy (event-loop lag
 * < 100 ms). The "(fake fetch)" answer stays covered by the blocking W27 case in `query-worker-tools.test.ts`.
 * See change: bound-kb-proximity-search (test-plan #W27); migrate-budget-assertions (M-kbx-03).
 */
import { rmSync } from "node:fs";
import { createQueryWorkerHost, type QueryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { withEventLoopLag } from "../../../kb/src/__tests__/helpers/event-loop-lag.js";
import { FAKE, load, setupProject } from "./helpers/query-worker-tools-harness.js";

const hosts: QueryWorkerHost[] = [];
let fixture: string;
beforeAll(async () => { fixture = await setupProject(); }, 60_000);
afterAll(() => rmSync(fixture, { recursive: true, force: true }));
afterEach(() => {
  for (const h of hosts.splice(0)) h.shutdown();
  setQueryWorkerHost(null);
});

describe("deadline / abort at the tool surface (budgets)", () => {
  it("W27: kb_get never blocks the session thread while the worker is busy (lag < 100 ms)", async () => {
    const h = createQueryWorkerHost({ useWorker: true, workerUrl: FAKE, workerData: { toolShaped: true, slowMs: 3000 } });
    hosts.push(h);
    setQueryWorkerHost(h);
    const t = load();
    const { maxDelayMs } = await withEventLoopLag(() => t.get.execute("i", { path: "guide-1.md" }, undefined, undefined, { cwd: fixture }));
    expect(maxDelayMs).toBeLessThan(100);
  }, 30_000);
});
