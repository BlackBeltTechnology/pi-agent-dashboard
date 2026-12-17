// Warm `context_search` latency (test-plan #P3, K7): 100 golden queries over the cached fixture index of this
// repo plus a populated, up-to-date `lessons.db`, `scope:["docs","lessons"]`. Both scopes go through the shared
// query worker (one serial queue), started before the timed window. p95 < 400 ms on the nightly budget runner (150 → 250 ms: the bare engine is at 150 ms on this index, see measurements.md; 250 → 400 ms: the runner measured p95 200–343 ms over 9 nights — change: calibrate-nightly-budgets-to-runner). The worker cold start
// (spawn to ready) and the cold first-search time are measured here and printed as `[perf]` lines for
// `openspec/changes/context-manager-kernel/measurements.md` (the test itself writes nothing outside tmp).
// Exemplar: packages/kb/eval/measure-search-latency.ts. See change: context-manager-kernel (task 9.8).
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { createQueryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { copyFixtureIndex, ensureFixtureIndex } from "./helpers/fixture-index.js";
import { kbFake } from "./helpers/kb-rig.js";
import { useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { detailsOf, search } from "./helpers/tool-rig.js";

// A cold cache means a full repo index (minutes); a warm one is a file copy.
vi.setConfig({ testTimeout: 600_000, hookTimeout: 1_200_000 });

const rig = useLessonsRig();
beforeAll(async () => {
  await ensureFixtureIndex();
});
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const GOLDEN = new URL("../../../kb/eval/", import.meta.url);
const WORKER = new URL("../../../kb/src/query-worker.mjs", import.meta.url);
const queries = (name: string): string[] => {
  const raw = JSON.parse(readFileSync(new URL(name, GOLDEN), "utf8"));
  return ((Array.isArray(raw) ? raw : raw.items) as { q: string }[]).map((i) => i.q);
};
const pct = (sorted: number[], p: number): number => sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))];

/** A `[perf]` line: logged, and appended to `$CM_PERF_LOG` when set (vitest hides the output of a passing test). */
const note = (line: string): void => {
  console.info(line);
  if (process.env.CM_PERF_LOG) appendFileSync(process.env.CM_PERF_LOG, `${line}\n`);
};

/** Worker cold start: `new Worker` to its `ready` message, as the host starts it. */
function workerColdStartMs(): Promise<number> {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const w = new Worker(WORKER, { execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64 } });
    w.on("message", (m: { kind?: string }) => {
      if (m?.kind !== "ready") return;
      const ms = performance.now() - t0;
      void w.terminate().then(() => resolve(ms));
    });
    w.on("error", reject);
  });
}

describe("P3: warm context_search latency, docs + lessons through the shared worker", () => {
  it("100 golden queries: p95 < 400 ms; cold start and cold first search are recorded", async () => {
    const project = mkdtempSync(join(tmpdir(), "cm-perf-"));
    try {
      const db = join(project, "index.db");
      copyFixtureIndex(db);
      mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
      writeFileSync(join(rig.root, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "repo" }], dbPath: db }));
      for (let i = 0; i < 40; i++) writeLesson(rig, `lesson-${i}.md`, `lesson ${i}: keep the retrieval off the session thread and bound every wait by the freshness budget (${i % 7} cases)`);
      const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
      await fake.start();

      // a populated, up-to-date lessons.db (built before the measured host exists)
      const built = await search(fake, { query: "retrieval session thread", scope: "lessons" });
      expect(detailsOf(built).outcomes).toEqual({ lessons: "ok" });
      setQueryWorkerHost(null)?.shutdown();

      const coldStart = await workerColdStartMs();

      // a fresh shared worker: the first search starts it (cold), the rest run on the warm worker
      setQueryWorkerHost(createQueryWorkerHost({ useWorker: true }));
      const all = [...new Set([...queries("golden.markdown-intent.json"), ...queries("golden.source-intent.json")])];
      expect(all.length).toBeGreaterThanOrEqual(101);
      const [first, ...rest] = all.slice(0, 101);
      const c0 = performance.now();
      const firstResult = await search(fake, { query: first, scope: ["docs", "lessons"] });
      const coldFirst = performance.now() - c0;
      expect(Object.values(detailsOf(firstResult).outcomes)).not.toContain("failed");

      const ms: number[] = [];
      let withHits = 0;
      for (const q of rest) {
        const t0 = performance.now();
        const r = await search(fake, { query: q, scope: ["docs", "lessons"] });
        ms.push(performance.now() - t0);
        const outcomes = Object.values(detailsOf(r).outcomes) as string[];
        expect(outcomes.every((o) => ["ok", "stale", "empty"].includes(o)), `${q}: ${JSON.stringify(detailsOf(r).outcomes)}`).toBe(true);
        if (detailsOf(r).hits > 0) withHits++;
      }
      const sorted = [...ms].sort((a, b) => a - b);
      const p50 = pct(sorted, 50);
      const p95 = pct(sorted, 95);
      note(`[perf] queries=${ms.length} withHits=${withHits} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${sorted[sorted.length - 1].toFixed(1)}ms workerColdStart=${coldStart.toFixed(0)}ms coldFirstSearch=${coldFirst.toFixed(0)}ms`);
      expect(ms).toHaveLength(100);
      expect(withHits).toBeGreaterThan(50); // the replay really retrieves
      expect(p95).toBeLessThan(400);
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
