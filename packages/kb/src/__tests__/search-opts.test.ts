// Tests for the shared search-options helper (search-opts.ts).
// Folded from openspec/changes/fix-kb-eval-measurement-integrity/test-plan.md
// (E1 behavioural parity, E2 decision table, E3 structural key-coverage).
// Exemplar: packages/kb-extension/src/__tests__/kb-search-tool.test.ts.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { evalHybridOpts, runVariantSweep } from "../../eval/dense-sweep.js";
import { loadConfig, type ResolvedConfig } from "../config.js";
import { embedUnits } from "../embed.js";
import { sidecarConfigHash } from "../embedder.js";
import { searchOptsFromConfig } from "../search-opts.js";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import type { SearchOpts } from "../types.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder, startFakeSidecar, writeCorpus } from "./helpers/omni-fixtures.js";

// Passthrough spy on the ONE hybrid routine: test-plan #E37 asserts the CLI and the eval harness both
// call it, with deep-equal options. (Hoisted; every other test in this file never reaches hybrid.)
const hybridSpy = vi.hoisted(() => vi.fn());
vi.mock("../hybrid.js", async (orig) => {
  const real = await orig<typeof import("../hybrid.js")>();
  return { ...real, hybridSearch: (...a: Parameters<typeof real.hybridSearch>) => (hybridSpy(...a), real.hybridSearch(...a)) };
});

let dir: string;
let cfg: ResolvedConfig;
const SOURCES = [{ id: "docs", dir: join(tmpdir(), "search-opts-nonexistent"), priority: 5 }];

beforeAll(() => {
  // Empty temp dir → no project/global config in the test HOME → pure DEFAULTS.
  dir = mkdtempSync(join(tmpdir(), "kb-search-opts-"));
  cfg = loadConfig(dir);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("searchOptsFromConfig (E1 behavioural parity)", () => {
  it("default config + sources: helper + extension overrides deep-equals the object extension.ts passes today, field-by-field", () => {
    const out = searchOptsFromConfig(cfg, {
      sources: SOURCES,
      overrides: { expandGraph: false, rerank: false },
    });
    // The exact inline object `packages/kb-extension/src/extension.ts` kb_search
    // passes today, frozen here so any drift at either site fails this test.
    // limit/docType come from tool params; the full object is assembled here
    // exactly as the extension assembles it ({limit, docType, ...ranking}).
    const out_full: SearchOpts = { limit: 10, docType: undefined, ...out };
    const TODAY: SearchOpts = {
      limit: 10,
      docType: undefined,
      fieldWeights: cfg.ranking.fieldWeights,
      proximityBoost: cfg.ranking.proximityBoost,
      diversity: cfg.ranking.diversity,
      sourceDedup: cfg.ranking.sourceDedup,
      laneQuota: cfg.ranking.laneQuota,
      coverageRerank: cfg.ranking.coverageRerank,
      queryExpansion: cfg.queryExpansion.mode,
      prf: cfg.queryExpansion.prf,
      expandParent: cfg.expand.parent,
      rootPriority: Object.fromEntries(SOURCES.map((s) => [s.id, s.priority])),
    };
    // Field-by-field over all 12 keys + limit/docType.
    for (const k of Object.keys(TODAY) as Array<keyof SearchOpts>) {
      expect(out_full[k], `field ${k}`).toEqual(TODAY[k]);
    }
    // The two CLI-only fields are the extension's behaviour "now written down"
    // (design D2): absent today → falsy; helper pins them explicitly false.
    expect(out.expandGraph).toBe(false);
    expect(out.rerank).toBe(false);
    expect(out.prf).toEqual(cfg.queryExpansion.prf);
  });
});

describe("searchOptsFromConfig (E2 decision table)", () => {
  // One config per flag case: the targeted cfg field sits OPPOSITE the flag's
  // effect, so the override must flip exactly that field and nothing else.
  const flipped = (field: string, value: unknown): ResolvedConfig => {
    const c = structuredClone(cfg) as ResolvedConfig;
    if (field === "ranking.sourceDedup") c.ranking.sourceDedup = value as boolean;
    else if (field === "ranking.laneQuota") c.ranking.laneQuota = value as number;
    else if (field === "ranking.coverageRerank") c.ranking.coverageRerank = value as boolean;
    else if (field === "expand.parent") c.expand.parent = value as boolean;
    else if (field === "expand.graph") c.expand.graph = value as boolean;
    else if (field === "rerank.enabled") c.rerank.enabled = value as boolean;
    else if (field === "queryExpansion.mode") c.queryExpansion.mode = value as "off";
    return c;
  };

  const CASES: Array<{
    flag: string;
    overrides: Record<string, unknown>;
    field: string;
    cfgField: string;
    cfgValue: unknown;
    expected: unknown;
  }> = [
    { flag: "--no-source-dedup", overrides: { sourceDedup: false }, field: "sourceDedup", cfgField: "ranking.sourceDedup", cfgValue: true, expected: false },
    { flag: "--no-lane-quota", overrides: { laneQuota: 0 }, field: "laneQuota", cfgField: "ranking.laneQuota", cfgValue: 0.5, expected: 0 },
    { flag: "--no-coverage-rerank", overrides: { coverageRerank: false }, field: "coverageRerank", cfgField: "ranking.coverageRerank", cfgValue: true, expected: false },
    { flag: "--no-expand-parent", overrides: { expandParent: false }, field: "expandParent", cfgField: "expand.parent", cfgValue: true, expected: false },
    { flag: "--expand-parent", overrides: { expandParent: true }, field: "expandParent", cfgField: "expand.parent", cfgValue: false, expected: true },
    { flag: "--expand-graph", overrides: { expandGraph: true }, field: "expandGraph", cfgField: "expand.graph", cfgValue: false, expected: true },
    { flag: "--rerank", overrides: { rerank: true }, field: "rerank", cfgField: "rerank.enabled", cfgValue: false, expected: true },
    { flag: "--expand-query", overrides: { queryExpansion: "synonym" }, field: "queryExpansion", cfgField: "queryExpansion.mode", cfgValue: "off", expected: "synonym" },
  ];

  for (const c of CASES) {
    it(`${c.flag} flips exactly its field; the other 11 stay at config values`, () => {
      const cfg2 = flipped(c.cfgField, c.cfgValue); // ONE clone, shared by both calls
      const base = searchOptsFromConfig(cfg2, { sources: SOURCES });
      const out = searchOptsFromConfig(cfg2, { sources: SOURCES, overrides: c.overrides });
      const neq = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b); // structural: rootPriority/prf/fieldWeights are fresh objects per call
      const changed = (Object.keys(base) as Array<keyof SearchOpts>).filter((k) => neq(base[k], out[k]));
      expect(changed, "exactly one field changes").toEqual([c.field]);
      expect(out[c.field as keyof SearchOpts]).toBe(c.expected);
    });
  }

  it("eval path (extension overrides) ignores CLI-only flags: expandGraph/rerank forced false even on a config that enables them", () => {
    const c = flipped("expand.graph", true);
    c.rerank.enabled = true;
    const out = searchOptsFromConfig(c, { sources: SOURCES, overrides: { expandGraph: false, rerank: false } });
    expect(out.expandGraph).toBe(false);
    expect(out.rerank).toBe(false);
  });
});

describe("searchOptsFromConfig (E3 structural key-coverage)", () => {
  it("Object.keys(helper(cfg, src)) covers the canonical 13-key ranking list", () => {
    const out = searchOptsFromConfig(cfg, { sources: SOURCES });
    const CANONICAL = [
      "fieldWeights",
      "proximityBoost",
      "diversity",
      "sourceDedup",
      "laneQuota",
      "laneLeadMargin",
      "coverageRerank",
      "queryExpansion",
      "prf",
      "expandParent",
      "expandGraph",
      "rerank",
      "rootPriority",
    ];
    const keys = new Set(Object.keys(out));
    for (const k of CANONICAL) expect(keys.has(k), `missing ranking key: ${k}`).toBe(true);
  });
});

// change add-omni-embedding-retrieval, test-plan #E37 (task 5.8): the eval `hybrid` variant IS `kb search --hybrid`.
describe("eval hybrid variant = CLI hybrid routine (E37)", () => {
  it("a project config with an omni block: both call the same hybridSearch with deep-equal options", async () => {
    const proj = mkdtempSync(join(tmpdir(), "kb-e37-proj-"));
    const home = mkdtempSync(join(tmpdir(), "kb-e37-home-"));
    const stateDir = join(home, "run");
    const savedEnv = { HOME: process.env.HOME, OMNI_EMBED_STATE_DIR: process.env.OMNI_EMBED_STATE_DIR };
    const savedArgv = process.argv;
    const model = "fake-e37";
    const sidecar = await startFakeSidecar({ model, dim: 32 });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      mkdirSync(join(proj, ".pi", "dashboard"), { recursive: true });
      writeCorpus(join(proj, "docs"), 6);
      const dbPath = join(proj, ".pi", "dashboard", "kb", "index.db");
      writeFileSync(
        join(proj, ".pi", "dashboard", "knowledge_base.json"),
        JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", omni: { model, candidateK: 17, queryTimeoutMs: 4321, fusion: { k: 33, denseWeight: 0.6 } } }),
      );
      process.env.HOME = home; // isolate from a real global kb config
      process.env.OMNI_EMBED_STATE_DIR = stateDir;
      sidecar.publish(stateDir, { configHash: sidecarConfigHash(model, []) });
      const cfg = loadConfig(proj);
      expect(cfg.omni).toMatchObject({ candidateK: 17, queryTimeoutMs: 4321, fusion: { k: 33, denseWeight: 0.6 } });

      // index + vector plane (what `kb index` / `kb embed` would have left behind)
      const store = new SqliteFtsStore(dbPath);
      store.init();
      const sources = cfg.resolvedSources;
      for (const src of sources) await indexSource(store, { root: src.id, dir: src.dir }, { indexAgentsFiles: true, includeSourceMarkdown: false });
      const vec = new SqliteVectorStore(`${dbPath}.vec.db`);
      const emb = new FakeEmbedder(model, 32);
      await embedUnits(store, vec, emb, { unit: cfg.omni.unit });

      // (1) the CLI, in-process: `kb search --hybrid`
      process.argv = ["node", "cli.ts", "search", "tunnel gateway", "--hybrid", "--no-reindex", "--cwd", proj];
      await import("../cli.js");
      await vi.waitFor(() => expect(errSpy.mock.calls.some((c) => String(c[0]).startsWith("dense:"))).toBe(true), { timeout: 20_000 });
      expect(hybridSpy).toHaveBeenCalledTimes(1);
      const cliArgs = hybridSpy.mock.calls[0];

      // (2) the harness `hybrid` variant
      hybridSpy.mockClear();
      const out = await runVariantSweep({
        store, vec, embedder: emb, cfg, sources, k: 10,
        sets: [{ name: "markdown-intent", kind: "text", items: [{ q: "tunnel gateway", expect: "topic-0.md" }] }],
      });
      expect(out.rows.map((r) => r.variant)).toEqual(["bm25", "dense", "hybrid"]);
      expect(hybridSpy).toHaveBeenCalledTimes(1);
      const evalArgs = hybridSpy.mock.calls[0];

      // same routine (both reached the one mocked module export), same options
      expect(evalArgs[4]).toEqual(cliArgs[4]);
      expect(evalArgs[4]).toEqual(evalHybridOpts(cfg, sources, 10));
      expect((evalArgs[4] as SearchOpts).omni).toMatchObject({ enabled: true, candidateK: 17, queryTimeoutMs: 4321, fusion: { k: 33, denseWeight: 0.6 } });
      expect(evalArgs[3]).toBe(cliArgs[3]); // same query text
      vec.close();
      store.close();
    } finally {
      process.argv = savedArgv;
      for (const [k, v] of Object.entries(savedEnv)) v === undefined ? delete process.env[k] : (process.env[k] = v);
      errSpy.mockRestore();
      logSpy.mockRestore();
      await sidecar.close();
      rmSync(proj, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  }, 60_000);
});
