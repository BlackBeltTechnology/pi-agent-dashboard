// @vitest-environment node
/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * The REAL triage worker's timing bounds: /api/health p95 < 250 ms during a 200-row count over a slow git (test-plan #P1)
 * and a never-returning git answered 504 within 10.5 s (test-plan #P2). The blocking `triage-worker.test.ts` keeps the
 * functional outcome (every row counted; 504, worker terminated, no git child left).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupGitShims, makeGitShim, makeSlowGitShim } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createTriageRunner } from "../triage-runner.js";
import { makeStaleRepo } from "./helpers/stale-fixture.js";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";
import { NEVER, spyingFactory } from "./helpers/triage-spy.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  cleanupGitShims();
  try {
    execFileSync("pkill", ["-f", `sleep ${NEVER}`], { stdio: "ignore" });
  } catch {
    // none left
  }
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-triage-budget-")));
  roots.push(d);
  return d;
};

describe("triage worker budget", () => {
  it("P1: 200 stale rows, git sleeping 40 ms per call, /api/health every 20 ms: p95 < 250 ms for the whole count", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 20, rows: 200, commit: false });
    const { factory } = spyingFactory({ shimDir: makeSlowGitShim(40) });
    const runner = createTriageRunner({ workerFactory: factory, deadlineMs: 60_000 });
    const app = Fastify();
    app.get("/api/health", async () => ({ ok: true }));
    const latencies: number[] = [];
    let counting = true;
    const probe = (async () => {
      while (counting) {
        const t = performance.now();
        await app.inject({ method: "GET", url: "/api/health" });
        latencies.push(performance.now() - t);
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    const counts = await runner.run(cwd);
    counting = false;
    await probe;
    await app.close();
    expect(counts.stale).toBe(200);
    const sorted = [...latencies].sort((a, b) => a - b);
    expect(sorted.length).toBeGreaterThan(50);
    expect(sorted[Math.floor(sorted.length * 0.95)]).toBeLessThan(250);
  }, 90_000);

  it("P2: a git that never returns answers 504 within 10.5 s", async () => {
    const { cwd } = makeStaleRepo(tmp(), { agentsFiles: 3, rows: 6, commit: false });
    const { factory } = spyingFactory({ shimDir: makeGitShim(`exec sleep ${NEVER}`) });
    const h = buildStaleApp({ known: [cwd], runner: createTriageRunner({ workerFactory: factory }) });
    apps.push(h);
    const t0 = Date.now();
    const res = await h.getSummary(cwd);
    const took = Date.now() - t0;
    expect(res.statusCode).toBe(504);
    expect(took).toBeLessThan(10_500);
  }, 60_000);
});
