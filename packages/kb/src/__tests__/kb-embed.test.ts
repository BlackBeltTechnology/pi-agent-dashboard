// `kb embed` (vector-plane build step) L1 tests — change: add-omni-embedding-retrieval.
// test-plan #E26 root keying, #E27 row units, #E28 two models, #E29 incremental,
// #E30 orphans, #E31 new-model seeding, #E32 index stays embedding-free, #E33 plane
// independence, #X8 partial-run resume (+ fused/file unit shapes, text-validation gate).
// Exemplars: kb.test.ts (indexSource fixtures), index-atomicity.test.ts (state transitions).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { embedUnits, EmbedRunError } from "../embed.js";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder, hashVec, writeCorpus } from "./helpers/omni-fixtures.js";

let dir: string;
let store: SqliteFtsStore;
let vec: SqliteVectorStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "kb-embed-"));
  store = new SqliteFtsStore(":memory:");
  store.init();
  vec = new SqliteVectorStore(join(dir, "kb.db.vec.db"));
});
afterEach(() => {
  vec.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const index = (root: string, d: string) => indexSource(store, { root, dir: d }, { indexAgentsFiles: true, includeSourceMarkdown: false });
const chunkCount = () => store.counts().chunks;

describe("keying (E26, E27, E28)", () => {
  it("E26: the same AGENTS.md in two roots yields two vectors, each resolving to its own root", async () => {
    const body = "# Pkg\n\n| File | Purpose |\n|---|---|\n| `a.ts` | the tunnel gateway record that is long enough to survive the chunker merge threshold here |\n";
    for (const r of ["r1", "r2"]) {
      mkdirSync(join(dir, r), { recursive: true });
      writeFileSync(join(dir, r, "AGENTS.md"), body);
      await index(r, join(dir, r));
    }
    const e = new FakeEmbedder("A", 16);
    await embedUnits(store, vec, e, { unit: "chunk" });
    const hits = vec.knn("A", "chunk", hashVec("tunnel gateway record", 16), 10, { docType: "agents" });
    expect(hits.map((h) => h.root).sort()).toEqual(["r1", "r2"]);
    expect(new Set(hits.map((h) => h.chunkId)).size).toBe(1); // identical chunk id in both roots …
    for (const h of hits) expect(store.getChunkById(h.root, h.chunkId!)!.root).toBe(h.root); // … each resolves to its own
  });

  it("E27: an AGENTS.md with 12 DOX rows yields 12 row vectors under its path with unique unit ids", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => `| \`file${i}.ts\` | purpose number ${i} describing what file${i} does in some detail |`).join("\n");
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "AGENTS.md"), `# DOX\n\n| File | Purpose |\n|---|---|\n${rows}\n`);
    await index("t", join(dir, "src"));
    const rep = await embedUnits(store, vec, new FakeEmbedder("A", 16), { unit: "row" });
    const metas = vec.list("A", "row");
    expect(rep.added).toBe(12);
    expect(metas).toHaveLength(12);
    expect(new Set(metas.map((m) => m.unitId)).size).toBe(12);
    expect(metas.every((m) => m.path === "AGENTS.md" && m.unitId.startsWith("row:") && m.docType === "agents")).toBe(true);
    for (const m of metas) expect(store.getChunkById(m.root, m.chunkId!)).not.toBeNull(); // a row resolves to its AGENTS chunk
  });

  it("E28: two models (dim 8 / dim 4) coexist; a search for A ranks only A", async () => {
    writeCorpus(join(dir, "docs"), 4);
    await index("t", join(dir, "docs"));
    await embedUnits(store, vec, new FakeEmbedder("A", 8), { unit: "chunk" });
    await embedUnits(store, vec, new FakeEmbedder("B", 4), { unit: "chunk" });
    expect(vec.list("A").length).toBe(chunkCount());
    expect(vec.list("B").length).toBe(chunkCount());
    const hits = vec.knn("A", "chunk", hashVec("tunnel gateway", 8), 50);
    expect(hits.length).toBe(chunkCount());
    expect(hits.every((h) => h.model === "A" && h.dim === 8)).toBe(true);
  });
});

describe("unit shapes", () => {
  it("file unit: one vector per indexed file, unit id 'file', resolving to the file's first chunk", async () => {
    writeCorpus(join(dir, "docs"), 5);
    await index("t", join(dir, "docs"));
    await embedUnits(store, vec, new FakeEmbedder("A", 16), { unit: "file" });
    const metas = vec.list("A", "file");
    expect(metas).toHaveLength(5);
    expect(metas.every((m) => m.unitId === "file")).toBe(true);
    for (const m of metas) expect(store.getChunkById(m.root, m.chunkId!)!.path).toBe(m.path);
  });

  it("fused unit: chunk text is prefixed by the nearest DOX row naming its file; no row → chunk alone", async () => {
    mkdirSync(join(dir, "docs"), { recursive: true });
    const long = "padding sentence long enough to avoid the tiny chunk merge threshold of the chunker. ".repeat(3);
    writeFileSync(join(dir, "docs", "alpha.md"), `# Alpha\n\nalpha body ${long}\n`);
    writeFileSync(join(dir, "docs", "beta.md"), `# Beta\n\nbeta body ${long}\n`);
    writeFileSync(join(dir, "docs", "AGENTS.md"), `# DOX\n\n| File | Purpose |\n|---|---|\n| \`alpha.md\` | ZXPURPOSEQ describes alpha ${long} |\n`);
    await index("t", join(dir, "docs"));
    const fused = new FakeEmbedder("A", 16);
    await embedUnits(store, vec, fused, { unit: "fused" });
    const alpha = fused.texts.find((t) => t.includes("alpha body"))!;
    const beta = fused.texts.find((t) => t.includes("beta body"))!;
    expect(alpha).toContain("ZXPURPOSEQ");
    expect(beta).not.toContain("ZXPURPOSEQ");
    const plain = new FakeEmbedder("P", 16);
    await embedUnits(store, vec, plain, { unit: "chunk" });
    expect(plain.texts.find((t) => t.includes("beta body"))).toBe(beta); // no-row fused text === chunk text
  });
});

describe("incremental upkeep (E29, E30, E31)", () => {
  const seed = async () => {
    writeCorpus(join(dir, "docs"), 6);
    await index("t", join(dir, "docs"));
    const e = new FakeEmbedder("A", 16);
    const first = await embedUnits(store, vec, e, { unit: "chunk" });
    return { e, first };
  };

  it("E29: editing one file re-embeds only that file's units and reports added/updated/removed/unchanged", async () => {
    const { first } = await seed();
    expect(first).toMatchObject({ added: chunkCount(), updated: 0, removed: 0, unchanged: 0 });
    const before = chunkCount();
    const f = join(dir, "docs", "topic-3.md");
    const filler = " extra words to keep this new section above the chunker minimum size threshold for merging.".repeat(2);
    writeFileSync(f, readFileSync(f, "utf8").replace("variant 3 marker3.", "variant 3 marker3 REVISED.") + `\n## Extra marker3\n\nbrand new marker3 section${filler}\n`);
    await index("t", join(dir, "docs"));
    const e2 = new FakeEmbedder("A", 16);
    const rep = await embedUnits(store, vec, e2, { unit: "chunk" });
    expect(e2.texts.length).toBeGreaterThan(0);
    expect(e2.texts.every((t) => t.includes("marker3"))).toBe(true);
    expect(rep.removed).toBe(0);
    expect(rep.added).toBe(chunkCount() - before);
    expect(rep.updated + rep.added).toBe(e2.texts.length);
    expect(rep.updated).toBeGreaterThanOrEqual(1);
    expect(rep.unchanged).toBe(before - rep.updated);
  });

  it("E30: a deleted-and-reindexed file's vectors are removed; removed = its unit count", async () => {
    await seed();
    const gone = store.getChunks("t", "topic-2.md").length;
    expect(gone).toBeGreaterThan(0);
    unlinkSync(join(dir, "docs", "topic-2.md"));
    await index("t", join(dir, "docs"));
    const e2 = new FakeEmbedder("A", 16);
    const rep = await embedUnits(store, vec, e2, { unit: "chunk" });
    expect(rep.removed).toBe(gone);
    expect(e2.calls).toHaveLength(0); // nothing to embed
    expect(vec.list("A", "chunk").some((m) => m.path === "topic-2.md")).toBe(false);
  });

  it("E31: switching to model B with no content change embeds every unit for B", async () => {
    await seed();
    const b = new FakeEmbedder("B", 16);
    const rep = await embedUnits(store, vec, b, { unit: "chunk" });
    expect(rep).toMatchObject({ added: chunkCount(), updated: 0, unchanged: 0 });
    expect(b.texts).toHaveLength(chunkCount());
    expect(vec.list("A").length).toBe(chunkCount()); // A's vectors are untouched
  });

  it("refuses to embed when the model's text modality is not validated, writing nothing", async () => {
    writeCorpus(join(dir, "docs"), 2);
    await index("t", join(dir, "docs"));
    const e = new FakeEmbedder("A", 16, { validated: { text: false } });
    await expect(embedUnits(store, vec, e, { unit: "chunk" })).rejects.toThrow(/not validated/);
    expect(e.calls).toHaveLength(0);
    expect(vec.list("A")).toHaveLength(0);
  });
});

describe("X8: aborted run resumes", () => {
  it("embedder failing on batch 3 of 5 leaves batches 1–2 committed; a healthy rerun embeds only the rest", async () => {
    writeCorpus(join(dir, "docs"), 12);
    await index("t", join(dir, "docs"));
    const total = chunkCount();
    const batchSize = Math.ceil(total / 5);
    const bad = new FakeEmbedder("A", 16, { failOnCall: 3 });
    const err = await embedUnits(store, vec, bad, { unit: "chunk", batchSize }).catch((e) => e);
    expect(err).toBeInstanceOf(EmbedRunError);
    expect((err as EmbedRunError).report.added).toBe(2 * batchSize);
    expect(vec.list("A")).toHaveLength(2 * batchSize);
    const good = new FakeEmbedder("A", 16);
    const rep = await embedUnits(store, vec, good, { unit: "chunk", batchSize });
    expect(good.texts).toHaveLength(total - 2 * batchSize);
    expect(rep).toMatchObject({ added: total - 2 * batchSize, unchanged: 2 * batchSize });
    expect(vec.list("A")).toHaveLength(total);
  });
});

describe("vector plane independence (E32, E33)", () => {
  it("E33: deleting the vector file leaves lexical search results identical", async () => {
    writeCorpus(join(dir, "docs"), 8);
    await index("t", join(dir, "docs"));
    await embedUnits(store, vec, new FakeEmbedder("A", 16), { unit: "chunk" });
    const queries = ["tunnel gateway", "session persistence", "websocket", "extension reload", "terminal pty", "docker", "oauth login", "flow editor", "kb index", "theme tokens", "zrok", "pool server", "marker3", "guide", "metrics usage", "retries failures", "subsystem", "requests", "variant 5", "component"];
    const run = () => queries.map((q) => JSON.stringify(store.search(q, { limit: 5 })));
    const before = run();
    vec.close();
    for (const f of ["", "-wal", "-shm"]) rmSync(join(dir, `kb.db.vec.db${f}`), { force: true });
    expect(run()).toEqual(before);
    vec = new SqliteVectorStore(join(dir, "kb.db.vec.db")); // so afterEach can close
  });

  it("E32: `kb index` with omni.enabled never spawns the sidecar and never creates the vector file", () => {
    const repo = fileURLToPath(new URL("../../../../", import.meta.url));
    const proj = join(dir, "proj");
    const spy = join(dir, "spawned.log");
    mkdirSync(join(proj, ".pi", "dashboard"), { recursive: true });
    writeCorpus(join(proj, "docs"), 2);
    writeFileSync(join(dir, "spy.mjs"), `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(spy)}, "spawned\\n");`);
    writeFileSync(
      join(proj, ".pi", "dashboard", "knowledge_base.json"),
      JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", omni: { enabled: true, sidecarCommand: `${process.execPath} ${join(dir, "spy.mjs")}` } }),
    );
    const r = spawnSync(process.execPath, [join(repo, "node_modules", "tsx", "dist", "cli.mjs"), "src/cli.ts", "index", "--cwd", proj], {
      cwd: join(repo, "packages", "kb"), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "--experimental-sqlite", HOME: join(dir, "home") },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(spy)).toBe(false);
    expect(existsSync(join(proj, ".pi", "dashboard", "kb", "index.db.vec.db"))).toBe(false);
  }, 60_000);
});
