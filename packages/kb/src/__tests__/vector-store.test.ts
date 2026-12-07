// Vector plane tests (change: add-omni-embedding-retrieval; test-plan #E25 filtered
// lookup, #E28 model isolation, #P1 brute-force kNN latency, plus keying/atomicity).
// Exemplar: lane-lead.test.ts (store-level fixtures), retrieval-quality.test.ts (timed).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SqliteVectorStore, VectorPlaneError, type VectorRecord } from "../vector-store.js";
import { hashVec } from "./helpers/omni-fixtures.js";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "kb-vec-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const rec = (over: Partial<VectorRecord> & { vec: Float32Array }): VectorRecord => ({
  model: "m", unit: "chunk", root: "r", path: "a.md", unitId: "u0", contentHash: "h", docType: "doc", ...over,
});

describe("SqliteVectorStore", () => {
  it("E25: a doc_type filter is applied BEFORE ranking — 100 nearer doc vectors cannot starve K=20 agents", () => {
    const vs = new SqliteVectorStore(join(dir, "v.db"));
    const q = hashVec("query tokens here", 16);
    const recs: VectorRecord[] = [];
    for (let i = 0; i < 100; i++) recs.push(rec({ path: `d${i}.md`, unitId: `d${i}`, docType: "doc", vec: hashVec("query tokens here " + i, 16) }));
    for (let i = 0; i < 30; i++) recs.push(rec({ path: `AGENTS${i}.md`, unitId: `a${i}`, docType: "agents", vec: hashVec("unrelated words " + i, 16) }));
    vs.upsert(recs);
    const unfiltered = vs.knn("m", "chunk", q, 20);
    expect(unfiltered.every((h) => h.docType === "doc")).toBe(true); // the premise: docs are nearer
    const hits = vs.knn("m", "chunk", q, 20, { docType: "agents" });
    expect(hits).toHaveLength(20);
    expect(hits.every((h) => h.docType === "agents")).toBe(true);
    vs.close();
  });

  it("E28: models of different dim coexist; kNN only ever ranks the queried model", () => {
    const vs = new SqliteVectorStore(join(dir, "v.db"));
    vs.upsert([
      rec({ model: "A", unitId: "x", vec: hashVec("alpha beta", 8) }),
      rec({ model: "A", unitId: "y", path: "b.md", vec: hashVec("gamma", 8) }),
      rec({ model: "B", unitId: "x", vec: hashVec("alpha beta", 4) }),
    ]);
    expect(vs.modelDim("A")).toBe(8);
    expect(vs.modelDim("B")).toBe(4);
    const hits = vs.knn("A", "chunk", hashVec("alpha beta", 8), 10);
    expect(hits.map((h) => h.model)).toEqual(["A", "A"]);
    expect(hits[0].unitId).toBe("x");
    expect(vs.knn("B", "chunk", hashVec("alpha", 4), 10)).toHaveLength(1);
    expect(vs.knn("C", "chunk", hashVec("alpha", 4), 10)).toEqual([]);
    vs.close();
  });

  it("keys on (model, unit, root, path, unit_id): same path in two roots stays distinct, replace is idempotent", () => {
    const vs = new SqliteVectorStore(join(dir, "v.db"));
    vs.upsert([rec({ root: "r1", path: "AGENTS.md", vec: hashVec("one", 8) }), rec({ root: "r2", path: "AGENTS.md", vec: hashVec("two", 8) })]);
    expect(vs.list("m", "chunk").map((m) => m.root).sort()).toEqual(["r1", "r2"]);
    vs.upsert([rec({ root: "r1", path: "AGENTS.md", contentHash: "h2", vec: hashVec("one!", 8) })]);
    const list = vs.list("m", "chunk");
    expect(list).toHaveLength(2);
    expect(list.find((m) => m.root === "r1")!.contentHash).toBe("h2");
    // vectors of different unit kinds from one model coexist
    vs.upsert([rec({ unit: "row", unitId: "row:1", vec: hashVec("row", 8) })]);
    expect(vs.list("m").length).toBe(3);
    expect(vs.knn("m", ["chunk", "row"], hashVec("row", 8), 5)).toHaveLength(3);
    vs.close();
  });

  it("a dim mismatch for a known model rolls the whole batch back", () => {
    const vs = new SqliteVectorStore(join(dir, "v.db"));
    vs.upsert([rec({ vec: hashVec("a", 8) })]);
    expect(() => vs.upsert([rec({ unitId: "ok", vec: hashVec("b", 8) }), rec({ unitId: "bad", vec: hashVec("c", 4) })])).toThrow(/dim/);
    expect(vs.list("m").map((m) => m.unitId)).toEqual(["u0"]);
    vs.close();
  });

  it("remove deletes exactly the keyed vectors and invalidates the cached slab", () => {
    const vs = new SqliteVectorStore(join(dir, "v.db"));
    vs.upsert([rec({ unitId: "a", vec: hashVec("a", 8) }), rec({ unitId: "b", vec: hashVec("b", 8) })]);
    expect(vs.knn("m", "chunk", hashVec("a", 8), 5)).toHaveLength(2); // loads slab
    vs.remove([{ model: "m", unit: "chunk", root: "r", path: "a.md", unitId: "a" }]);
    expect(vs.knn("m", "chunk", hashVec("a", 8), 5).map((h) => h.unitId)).toEqual(["b"]);
    vs.close();
  });

  it("a write from another connection is visible to a long-lived reader's next kNN", () => {
    const file = join(dir, "v.db");
    const writer = new SqliteVectorStore(file);
    writer.upsert([rec({ unitId: "a", vec: hashVec("a", 8) })]);
    const reader = new SqliteVectorStore(file, { create: false });
    expect(reader.knn("m", "chunk", hashVec("a", 8), 5)).toHaveLength(1);
    writer.upsert([rec({ unitId: "b", vec: hashVec("b", 8) })]);
    expect(reader.knn("m", "chunk", hashVec("a", 8), 5)).toHaveLength(2);
    writer.close();
    reader.close();
  });

  it("X6: a corrupt file throws VectorPlaneError naming it; a missing file with create:false does too", () => {
    const bad = join(dir, "bad.vec.db");
    writeFileSync(bad, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37 + 11) % 256)));
    expect(() => new SqliteVectorStore(bad)).toThrow(VectorPlaneError);
    try { new SqliteVectorStore(bad); } catch (e) { expect((e as VectorPlaneError).message).toContain(bad); }
    expect(() => new SqliteVectorStore(join(dir, "absent.vec.db"), { create: false })).toThrow(VectorPlaneError);
  });
});

describe("P1: brute-force kNN latency", () => {
  it("25,000 × 2048 vectors, 50% doc_type filter: p95 ≤ 50 ms over 200 queries after 20 warm-up", () => {
    const N = 25_000, D = 2048;
    const vs = new SqliteVectorStore(join(dir, "big.db"));
    let seed = 12345;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
    const mkvec = () => { const v = new Float32Array(D); for (let j = 0; j < D; j++) v[j] = rnd(); return v; };
    for (let start = 0; start < N; start += 2500) {
      const batch: VectorRecord[] = [];
      for (let i = start; i < start + 2500; i++) batch.push(rec({ path: `f${i}.md`, unitId: `u${i}`, docType: i % 2 ? "doc" : "agents", vec: mkvec() }));
      vs.upsert(batch);
    }
    const queries = Array.from({ length: 220 }, mkvec);
    vs.knn("m", "chunk", queries[0], 50, { docType: "doc" }); // preload the slab
    for (let i = 0; i < 20; i++) vs.knn("m", "chunk", queries[i], 50, { docType: "doc" });
    // kNN is synchronous and single-threaded, so its CPU time IS its latency on an idle
    // host; CPU time (not wall time) keeps the budget meaningful when the suite shares
    // the machine with other workers.
    const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
    const times: number[] = [];
    for (let i = 20; i < 220; i++) {
      const t = cpuMs();
      const hits = vs.knn("m", "chunk", queries[i], 50, { docType: "doc" });
      times.push(cpuMs() - t);
      expect(hits).toHaveLength(50);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95) - 1];
    expect(p95).toBeLessThanOrEqual(50);
    vs.close();
  }, 120_000);
});
