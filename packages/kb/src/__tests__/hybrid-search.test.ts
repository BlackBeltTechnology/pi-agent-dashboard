// hybridSearch (async dense leg + store fusion + fallbacks) — change: add-omni-embedding-retrieval.
// test-plan #E17 opt-in/no contact, #E20 defaults, #E25-lookup doc_type, #E34 substitution,
// #E37 option passthrough, #X1–#X6 fallbacks (#P2 latency delta + X2/X4 bounds: hybrid-search.budget.test.ts). Exemplars: x5-check-timeout.test.ts
// (fault/timeout style), retrieval-quality.test.ts (timed). Sidecar = in-process fake HTTP server.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULTS } from "../config.js";
import { embedUnits } from "../embed.js";
import { fallbackCounter, formatDenseStatus, hybridSearch, resetFallbackCounter, toDenseCandidates } from "../hybrid.js";
import { searchOptsFromConfig } from "../search-opts.js";
import type { SqliteFtsStore } from "../sqlite-store.js";
import type { KbStore, SearchOpts } from "../types.js";
import { SqliteVectorStore, type VectorHit, type VectorStore } from "../vector-store.js";
import { buildFixtureStore, FakeEmbedder, FIXTURE_QUERIES, hashVec, type FakeSidecar } from "./helpers/omni-fixtures.js";
import { lexicalPage, MODEL, opts, startSidecarFixture } from "./helpers/hybrid-search-fixture.js";

let dir: string;
let store: SqliteFtsStore;
let vec: SqliteVectorStore;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-hybrid-"));
  store = await buildFixtureStore(dir);
  vec = new SqliteVectorStore(join(dir, "kb.db.vec.db"));
  resetFallbackCounter();
});
afterEach(() => {
  vec.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/** An embedder whose QUERY vector is pinned to the text of one chunk, so dense rank 1 is that chunk. */
const pinnedTo = (path: string, dim = 32): { e: FakeEmbedder; chunkId: string } => {
  const c = store.getChunks("docs", path)[0];
  const e = new FakeEmbedder(MODEL, dim, { vectorFor: (it, req) => (req.kind === "query" && "text" in it ? hashVec(`${c.headingPath}\n\n${c.body}`, dim) : undefined) });
  return { e, chunkId: c.chunkId };
};

describe("hybridSearch", () => {
  it("E34: with an in-memory embedder, `kb embed` + hybrid search both succeed and make zero HTTP calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { e, chunkId } = pinnedTo("topic-5.md");
    await embedUnits(store, vec, e, { unit: "chunk" });
    const r = await hybridSearch(store, e, vec, "tunnel gateway", opts());
    expect(r.dense).toMatchObject({ status: "ok" });
    expect(r.hits.some((h) => h.chunkId === chunkId)).toBe(true); // dense-only chunk surfaced
    expect(store.search("tunnel gateway", { limit: 10 }).some((h) => h.chunkId === chunkId)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("E17/E20: omni disabled → the lexical page, embedder and vector plane never touched; --hybrid override runs with DEFAULTS (embedder queried once)", async () => {
    const e = new FakeEmbedder(MODEL);
    const opener = vi.fn(() => vec);
    for (const q of FIXTURE_QUERIES) {
      const r = await hybridSearch(store, e, opener, q, { limit: 10, ...searchOptsFromConfig(DEFAULTS) });
      expect(JSON.stringify(r.hits), q).toBe(JSON.stringify(store.search(q, { limit: 10, ...searchOptsFromConfig(DEFAULTS) })));
      expect(r.dense.status).toBe("off");
    }
    expect(e.calls).toHaveLength(0);
    expect(e.healthCalls).toBe(0);
    expect(opener).not.toHaveBeenCalled();
    await embedUnits(store, vec, e, { unit: "chunk" });
    const before = e.calls.length;
    await hybridSearch(store, e, vec, "tunnel gateway", { limit: 10, ...searchOptsFromConfig(DEFAULTS, { overrides: { hybrid: true } }) });
    expect(e.calls.length - before).toBe(1);
    expect(e.calls.at(-1)!.kind).toBe("query");
  });

  it("the dense lookup itself honours the doc_type filter before fusion", async () => {
    const e = new FakeEmbedder(MODEL);
    await embedUnits(store, vec, e, { unit: "chunk" });
    const spy = vi.spyOn(vec, "knn");
    await hybridSearch(store, e, vec, "tunnel gateway", opts({ docType: "agents" }));
    expect(spy).toHaveBeenCalledWith(MODEL, "chunk", expect.any(Float32Array), DEFAULTS.omni.candidateK, expect.objectContaining({ docType: "agents" }));
    const real = vec.knn(MODEL, "chunk", hashVec("tunnel", 32), 5, { docType: "agents" });
    expect(real.every((h) => h.docType === "agents")).toBe(true);
  });

  it("E37: the page comes from the store's own search, handed the caller's options plus exactly the dense candidates", async () => {
    const e = new FakeEmbedder(MODEL);
    await embedUnits(store, vec, e, { unit: "chunk" });
    let seen: SearchOpts | undefined;
    const spy: KbStore = { search: (q: string, o?: SearchOpts) => { seen = o; return store.search(q, o); } } as unknown as KbStore;
    const o = opts({ expandParent: true });
    await hybridSearch(spy, e, vec, "tunnel gateway", o);
    const { dense, ...rest } = seen!;
    expect(rest).toEqual(o);
    expect(dense!.length).toBeGreaterThan(0);
    expect(dense!.map((d) => d.rank)).toEqual(dense!.map((_, i) => i + 1));
  });

  it("with no vectors for the model the search is lexical, the embedder is not asked, and the status says so", async () => {
    const e = new FakeEmbedder(MODEL);
    const r = await hybridSearch(store, e, vec, "tunnel gateway", opts());
    expect(e.calls).toHaveLength(0);
    expect(r.dense).toMatchObject({ status: "ok", candidates: 0 });
    expect(JSON.stringify(r.hits)).toBe(JSON.stringify(store.search("tunnel gateway", opts())));
  });

  it("toDenseCandidates dedups per (root, chunkId), ranks 1..n, skips media, honours k", () => {
    const m = (root: string, chunkId: string | null): VectorHit => ({ model: "m", unit: "row", root, path: "p", unitId: "u", docType: "doc", modality: "text", mediaSet: null, startS: null, endS: null, label: null, chunkId, contentHash: "h", dim: 2, score: 1 });
    expect(toDenseCandidates([m("a", "x"), m("a", "x"), m("b", "x"), m("a", null), m("a", "y")], 3)).toEqual([
      { root: "a", chunkId: "x", rank: 1 }, { root: "b", chunkId: "x", rank: 2 }, { root: "a", chunkId: "y", rank: 3 },
    ]);
    expect(toDenseCandidates([m("a", "x"), m("a", "y")], 1)).toHaveLength(1);
  });

  it("formats the one-line dense status", () => {
    expect(formatDenseStatus({ status: "off" })).toBe("dense: off");
    expect(formatDenseStatus({ status: "ok", candidates: 7 })).toBe("dense: ok (7 candidates)");
    expect(formatDenseStatus({ status: "fallback", reason: "timeout" })).toBe("dense: fallback:timeout");
  });
});

describe("fallbacks (X1–X6)", () => {
  let sc: FakeSidecar | undefined;
  afterEach(async () => { await sc?.close(); sc = undefined; });

  /** Seed the vector plane with an in-memory embedder, then talk to `sc` over real HTTP. */
  const withSidecar = async (scOpts: Parameters<typeof startSidecarFixture>[1], timeoutMs = 400) => {
    const f = await startSidecarFixture({ store, vec, dir }, scOpts, timeoutMs);
    sc = f.sc;
    return { http: f.http, o: f.o };
  };
  const lexical = (o: SearchOpts) => lexicalPage(store, o);

  it("healthy fake sidecar over HTTP → dense ok (control for the fallbacks below)", async () => {
    const { http, o } = await withSidecar({});
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(r.dense.status).toBe("ok");
    expect(sc!.embedCalls).toBe(1);
    expect(fallbackCounter().total).toBe(0);
  });

  it("X1: sidecar port closed → lexical page, fallback:unreachable, counter +1", async () => {
    const { http, o } = await withSidecar({});
    await sc!.close();
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(JSON.stringify(r.hits)).toBe(lexical(o));
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:unreachable");
    expect(fallbackCounter()).toMatchObject({ total: 1, byReason: { unreachable: 1 } });
  });

  it("X2: an embed that takes 5 s is cut at queryTimeoutMs — lexical page, fallback:timeout", async () => {
    const { http, o } = await withSidecar({ embedDelayMs: 5000 }, 400);
    // The bound (lexical + 500 ms) lives in hybrid-search.budget.test.ts; `fallback:timeout` is built only by the query timer.
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:timeout");
    expect(JSON.stringify(r.hits)).toBe(lexical(o));
  });

  it("X3: embed answers 500 → lexical page, fallback:error", async () => {
    const { http, o } = await withSidecar({ embedStatus: 500 });
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:error");
    expect(JSON.stringify(r.hits)).toBe(lexical(o));
  });

  it("X4: model still loading (health loaded:false) and /embed never answers → fallback:timeout", async () => {
    const { http, o } = await withSidecar({ loaded: false, embedDelayMs: Infinity }, 300);
    // The bound (timeout + 100 ms) lives in hybrid-search.budget.test.ts; /embed never answers, so only the query timer yields `timeout`.
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:timeout");
  });

  it("X5: text not validated → fallback:unvalidated and /embed is never called", async () => {
    const { http, o } = await withSidecar({ validated: { text: false } });
    const r = await hybridSearch(store, http, vec, "tunnel gateway", o);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:unvalidated");
    expect(sc!.embedCalls).toBe(0);
    const fake = new FakeEmbedder(MODEL, 32, { validated: { text: false } });
    const r2 = await hybridSearch(store, fake, vec, "tunnel gateway", o);
    expect(formatDenseStatus(r2.dense)).toBe("dense: fallback:unvalidated");
    expect(fake.calls).toHaveLength(0);
  });

  it("X6: a corrupt vector file → lexical page and fallback:vector-plane; an absent one (never embedded) too; the sidecar is not contacted", async () => {
    const fake = new FakeEmbedder(MODEL);
    const bad = join(dir, "corrupt.vec.db");
    writeFileSync(bad, Buffer.from(Array.from({ length: 8192 }, (_, i) => (i * 131 + 7) % 256)));
    const o = opts();
    const r = await hybridSearch(store, fake, () => new SqliteVectorStore(bad), "tunnel gateway", o);
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:vector-plane");
    expect(JSON.stringify(r.hits)).toBe(lexical(o));
    const r2 = await hybridSearch(store, fake, () => new SqliteVectorStore(join(dir, "absent.vec.db"), { create: false }), "tunnel gateway", o);
    expect(formatDenseStatus(r2.dense)).toBe("dense: fallback:vector-plane");
    expect(fake.calls).toHaveLength(0);
    expect(fake.healthCalls).toBe(0);
    expect(fallbackCounter().byReason["vector-plane"]).toBe(2);
  });

  it("a vector store that throws mid-lookup is also vector-plane", async () => {
    await embedUnits(store, vec, new FakeEmbedder(MODEL), { unit: "chunk" });
    const broken: VectorStore = { ...vec, knn: () => { throw new Error("disk I/O error"); }, modelDim: () => 32 } as unknown as VectorStore;
    const r = await hybridSearch(store, new FakeEmbedder(MODEL), broken, "tunnel gateway", opts());
    expect(formatDenseStatus(r.dense)).toBe("dense: fallback:vector-plane");
  });
});
