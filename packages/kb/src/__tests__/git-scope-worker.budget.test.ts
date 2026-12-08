/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Git search through the query worker: an abort during the refresh returns within 100 ms; an un-aborted call
 * waits the refresh budget on an async timer (≥ searchWaitMs, < +500 ms) while the session thread keeps
 * ticking (≥ 100 ticks of 10 ms). Re-runs the setup of the blocking twins in `git-scope-worker.test.ts`; the
 * `cancelled` / stale-footer / one-retrieve outcomes stay covered there.
 * See change: context-manager-kernel (test-plan #E43, task 8.0d); migrate-budget-assertions.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process"; // ban:child_process-ok (test: a hung `git log` stand-in)
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GitSearchOptions } from "../git-scope/scope.js";
import type { SearchRequest } from "../query-worker-entry.js";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost } from "../query-worker-host.js";
import type { KbHit } from "../types.js";
import { FakeForge, fakeItem, scopeFor, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();
const REMOTE = "https://github.com/a/r.git";
const hosts: QueryWorkerHost[] = [];
const children: ChildProcessWithoutNullStreams[] = [];
const owner = {};
/** A recording `retrieve` over the real host: the worker-only call the git provider makes. */
function recording() {
  const host = createQueryWorkerHost({ useWorker: true });
  hosts.push(host);
  const calls: Array<{ req: SearchRequest; signal?: AbortSignal }> = [];
  const retrieve: NonNullable<GitSearchOptions["retrieve"]> = (req, signal) => {
    calls.push({ req, signal });
    return host.run<KbHit[]>(req, { workerOnly: true, owner, signal, label: "context_search" }) as Promise<QueryOutcome<KbHit[]>>;
  };
  return { calls, retrieve };
}
afterEach(async () => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
  for (const h of hosts.splice(0)) h.shutdown();
  vi.restoreAllMocks();
  await new Promise((r) => setTimeout(r, 50));
});
/** Counts 10 ms ticks of the session thread. */
const ticker = () => {
  let n = 0;
  const t = setInterval(() => n++, 10);
  return { get ticks() { return n; }, stop: () => clearInterval(t) };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("E43: git search through the worker (budgets)", () => {
  it("a signal aborted during the refresh returns cancelled within 100 ms", async () => {
    const dir = fx.repo({ remote: REMOTE });
    const forge = new FakeForge();
    forge.items = [fakeItem("pr", 5, "cache layer")];
    forge.delayMs = 1500;
    const scope = scopeFor(fx, { adapterFor: () => forge });
    const { retrieve } = recording();
    const ac = new AbortController();
    const p = scope.search({ query: "cache" }, { cwd: dir }, { signal: ac.signal, retrieve });
    await sleep(200);
    const t0 = Date.now();
    ac.abort();
    await p;
    expect(Date.now() - t0).toBeLessThan(100);
    await scope.shutdown();
  });

  it("an un-aborted call answers after ≥ searchWaitMs, < +500 ms, with the session thread ticking", async () => {
    const dir = fx.repo({ remote: REMOTE });
    // the commit walk never ends: the refresh's background work stays open
    const scope = scopeFor(fx, {
      gitConfig: { searchWaitMs: 2000 },
      spawnGit: () => {
        const c = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: ["pipe", "pipe", "pipe"] });
        children.push(c);
        return c;
      },
    });
    const { retrieve } = recording();
    const tick = ticker();
    const t0 = Date.now();
    await scope.search({ query: "initial" }, { cwd: dir }, { retrieve });
    const dt = Date.now() - t0;
    tick.stop();
    expect(dt).toBeGreaterThanOrEqual(1990);
    expect(dt).toBeLessThan(2500);
    expect(tick.ticks).toBeGreaterThanOrEqual(100);
    await scope.shutdown();
  }, 15_000);
});
