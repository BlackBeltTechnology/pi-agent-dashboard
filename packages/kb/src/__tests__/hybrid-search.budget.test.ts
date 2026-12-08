/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * hybridSearch timing: X2/X4 timeout-return bounds (spec kb-hybrid-search: "SHALL NOT wait past the timeout")
 * and the P2 p95 latency delta. The functional X2/X4 outcomes (`fallback:timeout`, lexical page) stay blocking in
 * `hybrid-search.test.ts`; P2 asserts only the delta, so it moved whole.
 * See change: add-omni-embedding-retrieval; migrate-budget-assertions.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { embedUnits } from "../embed.js";
import { formatDenseStatus, hybridSearch, resetFallbackCounter } from "../hybrid.js";
import type { SqliteFtsStore } from "../sqlite-store.js";
import { SqliteVectorStore } from "../vector-store.js";
import { lexicalPage, MODEL, opts, startSidecarFixture } from "./helpers/hybrid-search-fixture.js";
import { buildFixtureStore, FakeEmbedder, FIXTURE_QUERIES, type FakeSidecar } from "./helpers/omni-fixtures.js";

let dir: string;
let store: SqliteFtsStore;
let vec: SqliteVectorStore;
let sc: FakeSidecar | undefined;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-hybrid-"));
  store = await buildFixtureStore(dir);
  vec = new SqliteVectorStore(join(dir, "kb.db.vec.db"));
  resetFallbackCounter();
});
afterEach(async () => {
  await sc?.close();
  sc = undefined;
  vec.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("fallbacks (X2, X4) timing", () => {
  it("X2: an embed that takes 5 s is cut at queryTimeoutMs — page returns within the timeout + 500 ms, fallback:timeout", async () => {
    const f = await startSidecarFixture({ store, vec, dir }, { embedDelayMs: 5000 }, 400);
    sc = f.sc;
    const t0 = performance.now();
    const r = await hybridSearch(store, f.http, vec, "tunnel gateway", f.o);
    const took = performance.now() - t0;
    expect(took).toBeLessThan(400 + 500);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:timeout");
    expect(JSON.stringify(r.hits)).toBe(lexicalPage(store, f.o));
  });

  it("X4: model still loading (health loaded:false) and /embed never answers → back within timeout + 100 ms, fallback:timeout", async () => {
    const f = await startSidecarFixture({ store, vec, dir }, { loaded: false, embedDelayMs: Infinity }, 300);
    sc = f.sc;
    const t0 = performance.now();
    const r = await hybridSearch(store, f.http, vec, "tunnel gateway", f.o);
    expect(performance.now() - t0).toBeLessThan(300 + 100);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:timeout");
  });
});

describe("P2: hybrid latency budget", () => {
  it("fake embedder at 5 ms, 100 queries: hybrid p95 − lexical p95 ≤ 60 ms", async () => {
    const e = new FakeEmbedder(MODEL, 32, { delayMs: 5 });
    await embedUnits(store, vec, new FakeEmbedder(MODEL), { unit: "chunk" });
    const o = opts({}, { queryTimeoutMs: 2000 });
    const qs = Array.from({ length: 100 }, (_, i) => FIXTURE_QUERIES[i % FIXTURE_QUERIES.length]);
    const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95) - 1];
    for (const q of qs.slice(0, 10)) { store.search(q, o); await hybridSearch(store, e, vec, q, o); } // warm-up
    const lex: number[] = [];
    const hyb: number[] = [];
    for (const q of qs) {
      let t = performance.now();
      store.search(q, o);
      lex.push(performance.now() - t);
      t = performance.now();
      await hybridSearch(store, e, vec, q, o);
      hyb.push(performance.now() - t);
    }
    expect(p95(hyb) - p95(lex)).toBeLessThanOrEqual(60);
  }, 60_000);
});
