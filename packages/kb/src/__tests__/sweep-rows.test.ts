// Tests for change: fix-kb-search-lane-composition — paired-fixture reporting
// in the lane-lead sweep (design D6).
// Folded from openspec/changes/fix-kb-search-lane-composition/test-plan.md (E13).
// change add-omni-embedding-retrieval (section 8): E48 (dense variant rows), E50 (unit ablation),
// E56/E57 (adoption rules), E58 (cost metrics), plus evaluateAsync/bootstrap scaffolding.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { measureCost, runUnitAblation, runVariantSweep, type SweepSet } from "../../eval/dense-sweep.js";
import {
  buildPairedRow,
  buildVariantRow,
  PAIRED_SETS,
  pairedBootstrap,
  percentile,
  recommend,
  variantsForSet,
  variantTableRow,
  type Paired,
  type SetInfo,
  type VariantRow,
} from "../../eval/sweep-rows.js";
import { DEFAULTS } from "../config.js";
import { embedUnits } from "../embed.js";
import { evaluate, evaluateAsync, type EvalMetrics, type EvalRun } from "../eval.js";
import type { SqliteFtsStore } from "../sqlite-store.js";
import { SqliteVectorStore } from "../vector-store.js";
import { buildFixtureStore, FakeEmbedder } from "./helpers/omni-fixtures.js";

const metrics = (over: Partial<EvalMetrics> = {}): EvalMetrics => ({
  n: 100,
  "P@1": 0.1,
  "P@5": 0.2,
  "Recall@K": 0.3,
  MRR: 0.15,
  "nDCG@K": 0.2,
  distinctSourcesAtK: 9,
  duplicateSlotShare: 0,
  singleSourcePageRate: 0,
  avgLatencyMs: 1,
  unreachable: 0,
  ...over,
});

describe("E13: a sweep row must report BOTH golden sets", () => {
  it("emits a metric group per fixture, keyed by set name", () => {
    const row = buildPairedRow("laneLeadMargin=0.2", new Map([
      ["source-intent", metrics({ "P@1": 0.19 })],
      ["markdown-intent", metrics({ "P@1": 0.14 })],
    ]));
    expect(row.variant).toBe("laneLeadMargin=0.2");
    for (const set of PAIRED_SETS) {
      expect(row[`${set} P@1`], `missing ${set} metric group`).toBeDefined();
      expect(row[`${set} MRR`]).toBeDefined();
      expect(row[`${set} n`]).toBe(100);
    }
    expect(row["source-intent P@1"]).toBe(0.19);
    expect(row["markdown-intent P@1"]).toBe(0.14);
  });

  it.each(PAIRED_SETS)("throws when the %s fixture is missing — never a silent cell", (missing) => {
    const present = PAIRED_SETS.filter((s) => s !== missing).map((s) => [s, metrics()] as const);
    expect(() => buildPairedRow("laneLeadMargin=0.3", new Map(present))).toThrow(
      new RegExp(`laneLeadMargin=0\\.3.*${missing}`),
    );
  });

  it("throws when a fixture scored zero items — an empty group is not evidence", () => {
    expect(() =>
      buildPairedRow("laneLeadMargin=0.5", new Map([
        ["source-intent", metrics({ n: 0 })],
        ["markdown-intent", metrics()],
      ])),
    ).toThrow(/source-intent/);
  });
});

// ---------------------------------------------------------------------------------------------
// change add-omni-embedding-retrieval, section 8
// ---------------------------------------------------------------------------------------------

describe("pairedBootstrap", () => {
  it("counts wins/losses/ties per item and brackets the mean delta with a deterministic CI", () => {
    const a = [1, 1, 0.5, 0, 0, 1];
    const b = [0, 1, 0.5, 1, 0, 0];
    const r = pairedBootstrap(a, b);
    expect([r.wins, r.losses, r.ties]).toEqual([2, 1, 3]);
    expect(r.delta).toBeCloseTo((1 + 0 + 0 - 1 + 0 + 1) / 6, 10);
    expect(r.lo).toBeLessThanOrEqual(r.delta);
    expect(r.hi).toBeGreaterThanOrEqual(r.delta);
    expect(pairedBootstrap(a, b)).toEqual(r); // seeded: same input, same CI
  });
  it("an all-positive difference has a CI that excludes zero; identical vectors are all ties", () => {
    const up = pairedBootstrap(Array(30).fill(1), Array(30).fill(0));
    expect(up.lo).toBeGreaterThan(0);
    const same = pairedBootstrap([0.2, 0.4], [0.2, 0.4]);
    expect(same).toMatchObject({ delta: 0, lo: 0, hi: 0, wins: 0, losses: 0, ties: 2 });
  });
  it("rejects unaligned vectors instead of silently comparing different items", () => {
    expect(() => pairedBootstrap([1, 2], [1])).toThrow(/aligned|length/);
  });
  it("percentile: nearest-rank on a sorted copy", () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(percentile([], 50)).toBe(0);
  });
});

describe("evaluateAsync shares scoring with evaluate", () => {
  let dir: string;
  let store: SqliteFtsStore;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "kb-eval-async-"));
    store = await buildFixtureStore(dir, 8);
  });
  afterAll(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const golden = [
    { q: "subsystem number 1 marker1", expect: "topic-1.md" },
    { q: "subsystem number 3 marker3", expect: "topic-3.md" },
    { q: "no such words zzqq", expect: "topic-2.md" },
    { q: "marker5", expect: "elsewhere/outside.md" }, // unreachable under the roots below
  ];
  const roots = [{ id: "docs", relPrefix: "docs", dir: join(tmpdir(), "kb-eval-async-nonexistent") }];

  it("same metrics as the sync evaluate for the same search routine (latency aside); evaluate output stays free of per-item data", async () => {
    const sync = evaluate(store, golden, { k: 5, roots, verbose: true });
    const run = await evaluateAsync((q, limit) => store.search(q, { limit }), golden, { k: 5, roots, verbose: true });
    const { items, avgLatencyMs: _a, ...asyncMetrics } = run;
    const { avgLatencyMs: _s, ...syncMetrics } = sync;
    expect(asyncMetrics).toEqual(syncMetrics);
    expect(items).toHaveLength(run.n);
    expect("items" in sync).toBe(false);
    expect(items[2]).toMatchObject({ rank: 0, rr: 0, hit: 0 });
    expect(items[0].rank).toBeGreaterThanOrEqual(1);
  });

  it("media mode: expect is a media path matched by full path or file name, not kb-root reachability", async () => {
    const run = await evaluateAsync(async () => [{ root: "eval-repo", path: "assets/img/diagram.png" }], [{ q: "x", expect: "/abs/elsewhere/diagram.png" }], { k: 5, roots, media: true });
    expect(run.n).toBe(1);
    expect(run.unreachable).toBe(0);
    expect(run["P@1"]).toBe(1);
  });
});

const sets2: SweepSet[] = [
  { name: "markdown-intent", kind: "text", clickMined: true, items: [] },
  { name: "paraphrase-v2", kind: "text", paraphrase: true, items: [] },
];
const itemsFor = (mk: (i: number) => string): SweepSet["items"] => Array.from({ length: 10 }, (_, i) => ({ q: mk(i), expect: `topic-${i}.md` }));

describe("E48 dense/hybrid variants in the fixture harness; E49 unvalidated; E50 unit ablation", () => {
  let dir: string;
  let store: SqliteFtsStore;
  let vec: SqliteVectorStore;
  const emb = new FakeEmbedder("fake-A", 32);
  const small = new FakeEmbedder("fake-small", 16);
  const cfg = { ...DEFAULTS, omni: { ...DEFAULTS.omni, model: "fake-A" } };
  let sets: SweepSet[];
  let sources: Array<{ id: string; dir: string; priority: number }>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "kb-sweep-rows-"));
    store = await buildFixtureStore(dir, 12);
    vec = new SqliteVectorStore(":memory:");
    await embedUnits(store, vec, emb, { unit: "chunk" });
    await embedUnits(store, vec, small, { unit: "chunk" });
    sources = [{ id: "docs", dir: join(dir, "docs"), priority: 0 }];
    sets = [
      { ...sets2[0], items: itemsFor((i) => `subsystem number ${i} marker${i}`) },
      { ...sets2[1], items: itemsFor((i) => `component handles requests marker${i}`) },
    ];
  });
  afterAll(() => {
    vec.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("E48: rows carry P@1/P@5/R@10/MRR/dupShare; every non-baseline row carries ΔMRR, ΔR@10, CI and W/L/T vs bm25", async () => {
    const out = await runVariantSweep({ store, vec, embedder: emb, small, cfg, sources, sets, k: 10 });
    expect(out.notes.join("\n")).not.toMatch(/not validated/);
    expect(out.rows).toHaveLength(2 * 4);
    for (const set of sets) {
      expect(out.rows.filter((r) => r.set === set.name).map((r) => r.variant)).toEqual(["bm25", "dense", "hybrid", "hybrid-small"]);
    }
    for (const row of out.rows) {
      for (const key of ["P@1", "P@5", "R@10", "MRR", "dupShare"] as const) expect(typeof row[key], `${row.variant} ${key}`).toBe("number");
      const flat = variantTableRow(row);
      if (row.variant === "bm25") {
        expect(row.vs).toEqual({});
        expect(flat).not.toHaveProperty("ΔMRR");
        continue;
      }
      const p = row.vs.bm25;
      expect(p, `${row.variant} vs bm25`).toBeDefined();
      for (const d of [p.mrr, p.r10]) {
        expect(typeof d.delta).toBe("number");
        expect(d.lo).toBeLessThanOrEqual(d.hi);
        expect(d.wins + d.losses + d.ties).toBe(row.n);
      }
      expect(flat).toMatchObject({ variant: row.variant });
      for (const key of ["ΔMRR", "ΔR@10", "ΔMRR CI", "ΔR@10 CI", "W/L/T"]) expect(flat[key], `${row.variant} ${key}`).toBeDefined();
    }
    // hybrid is also compared against the small embedder (adoption rule 2)
    expect(out.rows.find((r) => r.variant === "hybrid")!.vs["hybrid-small"]).toBeDefined();
    expect(out.fallbacks).toEqual({});
  });

  it("E49: validated text:false → dense/hybrid rows omitted, bm25 kept, the report says 'not validated'", async () => {
    const bad = new FakeEmbedder("fake-A", 32, { validated: { text: false } });
    const out = await runVariantSweep({ store, vec, embedder: bad, small, cfg, sources, sets, k: 10 });
    expect(out.rows.map((r) => r.variant)).toEqual(["bm25", "bm25"]);
    expect(out.notes.join("\n")).toMatch(/not validated/);
    expect(bad.calls).toHaveLength(0); // an unvalidated recipe is never asked to embed
  });

  it("E50: --units → 4 unit rows per set; `row` hits resolve to their AGENTS file and are scored against it", async () => {
    const withAgents: SweepSet[] = sets.map((s) => ({ ...s, items: [...s.items, { q: "per-file record for topic-3.md documents subsystem 3", expect: "AGENTS.md" }] }));
    const out = await runUnitAblation({ store, vec, embedder: emb, sets: withAgents, k: 10 });
    expect(out.rows).toHaveLength(4 * 2);
    for (const set of withAgents) {
      expect(out.rows.filter((r) => r.set === set.name).map((r) => r.variant)).toEqual(["dense:file", "dense:chunk", "dense:row", "dense:fused"]);
    }
    const row = out.rows.find((r) => r.variant === "dense:row" && r.set === "markdown-intent")!;
    expect(row["R@10"]).toBeGreaterThan(0); // only the AGENTS.md item can hit a row unit
    expect(row["R@10"]).toBeLessThan(1);
  });
});

describe("E56 adoption rule 1 (hybrid)", () => {
  const delta = (d: number, lo: number, hi: number): Paired => ({ delta: d, lo, hi, wins: 0, losses: 0, ties: 0 });
  const NONE = delta(0, -0.02, 0.02);
  const GAIN = delta(0.05, 0.01, 0.09);
  const LOSS = delta(-0.05, -0.09, -0.01);
  const row = (set: string, variant: string, vs: VariantRow["vs"]): VariantRow => ({ set, variant, n: 40, "P@1": 0, "P@5": 0, "R@10": 0, MRR: 0, dupShare: 0, ms: 0, vs });
  const sets: SetInfo[] = [
    { name: "paraphrase-v2", kind: "text", paraphrase: true },
    { name: "markdown-intent", kind: "text", clickMined: true },
    { name: "source-intent", kind: "text", clickMined: true },
  ];
  const mk = (paraphraseSig: boolean, lossSig: boolean, dupRise: boolean): VariantRow[] => [
    row("paraphrase-v2", "hybrid", { bm25: { mrr: paraphraseSig ? GAIN : NONE, r10: NONE, dup: NONE } }),
    row("markdown-intent", "hybrid", { bm25: { mrr: lossSig ? LOSS : NONE, r10: NONE, dup: dupRise ? GAIN : NONE } }),
    row("source-intent", "hybrid", { bm25: { mrr: NONE, r10: NONE, dup: NONE } }),
  ];
  const rule1 = (rows: VariantRow[]) => recommend(rows, sets).find((r) => r.rule === 1)!;

  it.each([
    [true, false, false, true],
    [true, true, false, false],
    [true, false, true, false],
    [true, true, true, false],
    [false, false, false, false],
    [false, true, false, false],
    [false, false, true, false],
    [false, true, true, false],
  ])("paraphrase sig=%s, click-mined loss=%s, dupShare rise=%s → recommended=%s", (para, loss, dup, expected) => {
    const r = rule1(mk(para, loss, dup));
    expect(r.recommended).toBe(expected);
    if (expected) {
      expect(r.statement).toBe("hybrid: recommended");
      return;
    }
    expect(r.statement).toMatch(/^hybrid: not recommended — /);
    if (!para) expect(r.statement).toMatch(/paraphrase-v2 ΔMRR CI/);
    if (loss) expect(r.statement).toMatch(/markdown-intent/);
    if (dup) expect(r.statement).toMatch(/duplicate-slot share.*markdown-intent/);
  });

  it("an R@10 loss alone (paraphrase ΔMRR significant) blocks the recommendation, naming the regressed set", () => {
    const rows = mk(true, false, false);
    rows[2] = row("source-intent", "hybrid", { bm25: { mrr: NONE, r10: LOSS, dup: NONE } });
    const r = rule1(rows);
    expect(r.recommended).toBe(false);
    expect(r.statement).toMatch(/hybrid: not recommended.*source-intent.*R@10/);
  });

  it("a missing paraphrase row is a failing condition, not a silent pass", () => {
    const r = rule1(mk(true, false, false).slice(1));
    expect(r.recommended).toBe(false);
    expect(r.statement).toMatch(/paraphrase-v2.*not scored/);
  });
});

describe("E57 adoption rules 2 and 3", () => {
  const P = (lo: number, hi: number): Paired => ({ delta: (lo + hi) / 2, lo, hi, wins: 0, losses: 0, ties: 0 });
  const row = (set: string, variant: string, vs: VariantRow["vs"]): VariantRow => ({ set, variant, n: 20, "P@1": 0, "P@5": 0, "R@10": 0, MRR: 0, dupShare: 0, ms: 0, vs });
  const cmp = (mrr: Paired) => ({ mrr, r10: P(-0.01, 0.01), dup: P(-0.01, 0.01) });
  const sets: SetInfo[] = [
    { name: "paraphrase-v2", kind: "text", paraphrase: true },
    { name: "markdown-intent", kind: "text", clickMined: true },
    { name: "md-image", kind: "media" },
  ];

  it("rule 2 compares omni to the small embedder on TEXT sets only; a text-only model leaves rule 3 unscored", () => {
    const rows = [
      row("paraphrase-v2", "hybrid", { bm25: cmp(P(0.01, 0.05)), "hybrid-small": cmp(P(0.01, 0.04)) }),
      row("markdown-intent", "hybrid", { bm25: cmp(P(0, 0.02)), "hybrid-small": cmp(P(-0.02, 0.03)) }),
      row("paraphrase-v2", "hybrid-small", { bm25: cmp(P(0, 0.03)) }),
    ];
    const out = recommend(rows, sets);
    const r2 = out.find((r) => r.rule === 2)!;
    expect(r2.sets.sort()).toEqual(["markdown-intent", "paraphrase-v2"]);
    expect(r2.recommended).toBe(false);
    expect(r2.statement).toMatch(/markdown-intent/);
    const r3 = out.find((r) => r.rule === 3)!;
    expect(r3.recommended).toBe(false);
    expect(r3.statement).toMatch(/no media set scored/);
  });

  it("rule 3 needs omni to beat BOTH the BM25 and small-embedder transcript/alt-text baselines with a CI excluding zero on ≥1 media set", () => {
    const base = { "bm25-alt": cmp(P(0.02, 0.2)), "small-alt": cmp(P(0.01, 0.15)) };
    expect(recommend([row("md-image", "omni", base)], sets).find((r) => r.rule === 3)!.recommended).toBe(true);
    const oneShort = { ...base, "small-alt": cmp(P(-0.02, 0.1)) };
    const r = recommend([row("md-image", "omni", oneShort)], sets).find((x) => x.rule === 3)!;
    expect(r.recommended).toBe(false);
    expect(r.statement).toMatch(/small-alt/);
  });

  it("the small text embedder is never scored against raw media: no small variant is planned for a media set, and a stray row is rejected", () => {
    expect(variantsForSet("media").some((v) => /small/.test(v) && !/alt/.test(v))).toBe(false);
    expect(variantsForSet("media")).toEqual(["omni", "bm25-alt", "small-alt"]);
    expect(variantsForSet("text")).toEqual(["bm25", "dense", "hybrid", "hybrid-small"]);
    expect(() => recommend([row("md-image", "hybrid-small", {})], sets)).toThrow(/raw media/);
  });

  it("recommendations never touch defaults (pure function over rows)", () => {
    const before = JSON.stringify(DEFAULTS.omni);
    recommend([], sets);
    expect(JSON.stringify(DEFAULTS.omni)).toBe(before);
  });
});

describe("E58 cost metrics", () => {
  it("a fake-embedder run reports throughput, vector bytes, kNN p50/p95 and hybrid p50/p95, all non-empty", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kb-cost-"));
    const store = await buildFixtureStore(dir, 12);
    const vec = new SqliteVectorStore(":memory:");
    const emb = new FakeEmbedder("fake-A", 32);
    try {
      await embedUnits(store, vec, emb, { unit: "chunk" });
      const cfg = { ...DEFAULTS, omni: { ...DEFAULTS.omni, model: "fake-A" } };
      const c = await measureCost({ store, vec, embedder: emb, cfg, sources: [{ id: "docs", dir: join(dir, "docs"), priority: 0 }], queries: ["tunnel gateway", "websocket bridge", "marker3", "docker harness"] });
      expect(c.throughputPerSec.text).toBeGreaterThan(0);
      expect(c.vecCount).toBeGreaterThan(0);
      expect(c.vecBytes).toBe(c.vecCount * 32 * 4);
      for (const lat of [c.knnMs, c.hybridMs, c.embedQueryMs]) {
        expect(Number.isFinite(lat.p50)).toBe(true);
        expect(lat.p95).toBeGreaterThanOrEqual(lat.p50);
        expect(lat.n).toBeGreaterThan(0);
      }
    } finally {
      vec.close();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("buildVariantRow", () => {
  it("projects an EvalRun into the report row and pairs it against named baselines", async () => {
    const mkRun = (rrs: number[]): EvalRun => ({
      n: rrs.length, "P@1": 0, "P@5": 0, "Recall@K": 0.5, MRR: 0.5, "nDCG@K": 0, distinctSourcesAtK: 0, duplicateSlotShare: 0.1, singleSourcePageRate: 0, avgLatencyMs: 2, unreachable: 0,
      items: rrs.map((rr, i) => ({ q: `q${i}`, expect: "x", rank: rr ? Math.round(1 / rr) : 0, rr, hit: rr ? 1 : 0, dupShare: 0.1 })),
    });
    const row = buildVariantRow("s", "dense", mkRun([1, 1, 0, 1]), { bm25: mkRun([0, 1, 1, 0.5]) });
    expect(row).toMatchObject({ set: "s", variant: "dense", n: 4, "R@10": 0.5, MRR: 0.5, dupShare: 0.1, ms: 2 });
    expect(row.vs.bm25.mrr).toMatchObject({ wins: 2, losses: 1, ties: 1 });
    expect(() => buildVariantRow("s", "dense", mkRun([1]), { bm25: mkRun([1, 1]) })).toThrow(/aligned/);
  });
});
