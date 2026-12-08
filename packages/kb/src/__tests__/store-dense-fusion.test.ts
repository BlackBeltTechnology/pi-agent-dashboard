// `SearchOpts.dense` fusion inside SqliteFtsStore.search — change: add-omni-embedding-retrieval.
// test-plan #E17 (lexical path byte-identical), #E21 dense-only hit, #E22 stale candidate,
// #E23 distinct-source page, #E24 parent context. Exemplars: kb.test.ts, lane-lead.test.ts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULTS } from "../config.js";
import { indexSource } from "../indexer.js";
import { renderHits } from "../render.js";
import { searchOptsFromConfig } from "../search-opts.js";
import type { SqliteFtsStore } from "../sqlite-store.js";
import type { DenseCandidate, KbHit, SearchOpts } from "../types.js";
import { buildFixtureStore, FIXTURE_QUERIES } from "./helpers/omni-fixtures.js";

let dir: string;
let store: SqliteFtsStore;
const keys = (h: object) => Object.keys(h).sort();
const pad = (s: string) => `${s} ${"neutral padding sentence to clear the tiny-chunk merge threshold of the chunker. ".repeat(3)}`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-dense-"));
  store = await buildFixtureStore(dir);
  // a multi-section file whose sections all rank for the same query (E23/E24)
  writeFileSync(
    join(dir, "docs", "spec.md"),
    [`# Spec`, pad("quartz relay overview."), `## Alpha`, pad("quartz relay alpha behaviour."), `### Alpha detail`, pad("quartz relay alpha detail nested."), `## Beta`, pad("quartz relay beta behaviour.")].join("\n\n"),
  );
  await indexSource(store, { root: "docs", dir: join(dir, "docs") }, { indexAgentsFiles: true, includeSourceMarkdown: false });
});
afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Candidate list for the chunks of `path` (document order), ranked from `start`. */
const cands = (path: string, start = 1): DenseCandidate[] => store.getChunks("docs", path).map((c, i) => ({ root: "docs", chunkId: c.chunkId, rank: start + i }));

describe("E17: absent / empty dense leaves the lexical path byte-identical", () => {
  const snap = JSON.parse(readFileSync(join(fileURLToPath(new URL("./fixtures/", import.meta.url)), "omni-lexical-snapshot.json"), "utf8")) as Record<string, { json: string; condensed: string }>;
  const cfg = DEFAULTS; // hermetic: no HOME/project config in the way
  const base = (): SearchOpts => {
    const { omni: _omni, ...so } = searchOptsFromConfig(cfg, { sources: [{ id: "docs", dir: "x", priority: 0 }], overrides: { expandGraph: false, rerank: false } });
    return { limit: 10, ...so };
  };

  it("20 fixture queries replay the pre-change snapshot (--json and condensed), also with dense: [] and with omni opts present", async () => {
    // `spec.md` (added above for the page tests) is not part of the pre-change snapshot corpus,
    // so replay against a pristine fixture store.
    const snapDir = mkdtempSync(join(tmpdir(), "kb-dense-snap-"));
    const fresh = await buildFixtureStore(snapDir);
    for (const q of FIXTURE_QUERIES) {
      for (const variant of [{}, { dense: [] as DenseCandidate[] }, { omni: searchOptsFromConfig(cfg).omni }]) {
        const hits = fresh.search(q, { ...base(), ...variant });
        expect(JSON.stringify(hits, null, 2), q).toBe(snap[q].json);
        expect(renderHits(hits, { leading: "score", parentGlyph: "[parent: ", multiline: false }), q).toBe(snap[q].condensed);
      }
    }
    fresh.close();
    rmSync(snapDir, { recursive: true, force: true });
  });
});

describe("dense fusion", () => {
  it("E21: a dense-rank-1 chunk with zero BM25 match enters the page carrying the same fields as a lexical hit", () => {
    const q = "tunnel gateway";
    const lexical = store.search(q, { limit: 10 });
    expect(lexical.length).toBeGreaterThan(0);
    const target = store.getChunks("docs", "topic-5.md")[0]; // docker-harness topic: no "tunnel"/"gateway" terms
    expect(lexical.some((h) => h.chunkId === target.chunkId)).toBe(false);
    const fused = store.search(q, { limit: 10, dense: [{ root: "docs", chunkId: target.chunkId, rank: 1 }] });
    const hit = fused.find((h) => h.chunkId === target.chunkId);
    expect(hit, "dense-only chunk is on the page").toBeDefined();
    expect(keys(hit!)).toEqual(keys(lexical[0]));
    expect(hit!.path).toBe("topic-5.md");
    expect(typeof hit!.snippet).toBe("string");
    expect(hit!.snippet.length).toBeGreaterThan(0);
  });

  it("a chunk present in BOTH legs outranks a lexical-only chunk (RRF)", () => {
    const q = "subsystem number";
    const lexical = store.search(q, { limit: 10, sourceDedup: true, laneQuota: 0 });
    const last = lexical[lexical.length - 1];
    const fused = store.search(q, { limit: 10, sourceDedup: true, laneQuota: 0, dense: [{ root: lexical[0].root, chunkId: last.chunkId, rank: 1 }] });
    expect(fused[0].chunkId).toBe(last.chunkId);
  });

  it("denseWeight 0 makes the dense leg inert for lexical hits (order of lexical hits unchanged)", () => {
    const q = "subsystem number";
    const opts: SearchOpts = { limit: 10, laneQuota: 0, diversity: { enabled: false, lambda: 0.7 } };
    const lexical = store.search(q, opts).map((h) => h.chunkId);
    const target = store.getChunks("docs", "topic-5.md")[0];
    const fused = store.search(q, { ...opts, dense: [{ root: "docs", chunkId: target.chunkId, rank: 1 }], omni: { enabled: true, model: "m", unit: "chunk", candidateK: 5, queryTimeoutMs: 400, fusion: { k: 60, denseWeight: 0 } } });
    expect(fused.map((h) => h.chunkId).filter((id) => lexical.includes(id))).toEqual(lexical);
  });

  it("E22: a stale candidate (absent from the index) is ignored; the other candidates still fuse", () => {
    const q = "tunnel gateway";
    const target = store.getChunks("docs", "topic-5.md")[0];
    const lexical = store.search(q, { limit: 10 });
    const fused = store.search(q, { limit: 10, dense: [{ root: "docs", chunkId: "deadbeef:0", rank: 1 }, { root: "docs", chunkId: target.chunkId, rank: 2 }] });
    expect(fused.some((h) => h.chunkId === "deadbeef:0")).toBe(false);
    expect(fused.some((h) => h.chunkId === target.chunkId)).toBe(true);
    // a candidate list of ONLY stale ids is the lexical path, byte for byte
    expect(JSON.stringify(store.search(q, { limit: 10, dense: [{ root: "docs", chunkId: "deadbeef:0", rank: 1 }] }))).toBe(JSON.stringify(lexical));
  });

  it("a candidate whose (root, chunkId) does not match the stored root is stale too", () => {
    const target = store.getChunks("docs", "topic-5.md")[0];
    const fused = store.search("tunnel gateway", { limit: 10, dense: [{ root: "other-root", chunkId: target.chunkId, rank: 1 }] });
    expect(fused.some((h) => h.chunkId === target.chunkId)).toBe(false);
  });

  it("E23: three top chunks of one file collapse to one slot; page has ≤ limit distinct paths, suppressedSections counts siblings", () => {
    const q = "quartz relay";
    const spec = store.getChunks("docs", "spec.md");
    expect(spec.length).toBeGreaterThanOrEqual(3);
    const dense = [...cands("spec.md"), ...cands("topic-1.md", 10)];
    const page = store.search(q, { limit: 5, sourceDedup: true, dense });
    const paths = page.map((h) => `${h.root}/${h.path}`);
    expect(page.length).toBeLessThanOrEqual(5);
    expect(new Set(paths).size).toBe(paths.length);
    const specHit = page.find((h) => h.path === "spec.md")!;
    expect(specHit).toBeDefined();
    expect(specHit.suppressedSections).toBeGreaterThanOrEqual(2);
  });

  it("E24: a subsection reachable lexically and densely carries the same parent context as its lexical hit", () => {
    const q = "quartz relay alpha detail nested";
    const lexical = store.search(q, { limit: 5, expandParent: true, sourceDedup: false, laneQuota: 0 });
    const lexHit = lexical.find((h) => h.headingPath.endsWith("Alpha detail"))!;
    expect(lexHit?.parent?.headingPath).toBeTruthy();
    const detail = store.getChunks("docs", "spec.md").find((c) => c.headingPath.endsWith("Alpha detail"))!;
    const fused = store.search(q, { limit: 5, expandParent: true, sourceDedup: false, laneQuota: 0, dense: [{ root: "docs", chunkId: detail.chunkId, rank: 1 }] });
    const fusedHit = fused.find((h) => h.chunkId === detail.chunkId)!;
    expect(fusedHit.parent).toEqual(lexHit.parent);
  });

  it("hydrates under the same root / doc_type filters as the lexical pass", () => {
    const target = store.getChunks("docs", "topic-5.md")[0];
    const dense = [{ root: "docs", chunkId: target.chunkId, rank: 1 }];
    expect(store.search("tunnel gateway", { limit: 10, root: "elsewhere", dense })).toEqual([]);
    const agentsOnly = store.search("tunnel gateway", { limit: 10, docType: "agents", dense });
    expect(agentsOnly.some((h) => h.chunkId === target.chunkId)).toBe(false); // a `doc` chunk cannot enter an agents-only page
  });

  it("dense-only candidates of the agents doc type reach the reserved lane", () => {
    const agents = store.getChunks("docs", "AGENTS.md")[0];
    const fused: KbHit[] = store.search("zzzznomatchterm tunnel", { limit: 10, laneQuota: 0.5, dense: [{ root: "docs", chunkId: agents.chunkId, rank: 1 }] });
    expect(fused.some((h) => h.docType === "agents")).toBe(true);
  });
});
