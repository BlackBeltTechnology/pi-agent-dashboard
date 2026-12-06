// `kb omni-search` ranking + rendering (in-process) — change: add-omni-embedding-retrieval, design D7.
// test-plan #E45 (modality filter, `#t=start-end` printed). The disabled-flag/spawn-spy case (#E46) and the
// real CLI wiring live in media-cli.test.ts (they need a spawned process).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { embedUnits } from "../embed.js";
import { indexSource } from "../indexer.js";
import { embedMedia, type MediaProbe } from "../media.js";
import { omniSearch, renderOmniHits } from "../omni-search.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder, hashVec, writeCorpus } from "./helpers/omni-fixtures.js";

const DIM = 32;
const ALL = { text: true, image: true, audio: true, video: true };
/** Pin what each media file "means" so ranking against a text query is deterministic. */
const MEANING: Record<string, string> = {
  "standup.mp3": "tunnel gateway recording discussion",
  "diagram.png": "tunnel gateway architecture picture",
  "clip.mp4": "tunnel gateway demo video",
};
const embedder = (model = "A") =>
  new FakeEmbedder(model, DIM, {
    validated: ALL,
    vectorFor: (it) => ("path" in it ? hashVec(MEANING[it.path.split("/").pop()!] ?? it.path, DIM) : undefined),
  });
const probe: MediaProbe = { duration: async () => 70, pdfPages: async () => 2 };

let dir: string;
let store: SqliteFtsStore;
let vec: SqliteVectorStore;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "kb-omni-search-"));
  store = new SqliteFtsStore(":memory:");
  store.init();
  writeCorpus(join(dir, "docs"), 6);
  await indexSource(store, { root: "docs", dir: join(dir, "docs") }, { indexAgentsFiles: true, includeSourceMarkdown: false });
  vec = new SqliteVectorStore(join(dir, "kb.db.vec.db"));
  const media = join(dir, "media");
  mkdirSync(media, { recursive: true });
  for (const f of Object.keys(MEANING)) writeFileSync(join(media, f), "x");
  const e = embedder();
  await embedUnits(store, vec, e, { unit: "chunk" });
  await embedMedia(vec, e, { dir: media, set: "calls", mediaRoots: [dir], probe });
});
afterEach(() => {
  vec.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("omniSearch", () => {
  it("ranks markdown chunks and media of the same model together", async () => {
    const hits = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 20 });
    const kinds = new Set(hits.map((h) => h.kind));
    expect(kinds).toEqual(new Set(["chunk", "media"]));
    expect(new Set(hits.filter((h) => h.kind === "media").map((h) => h.modality))).toEqual(new Set(["audio", "image", "video"]));
    expect(hits.map((h) => h.rank)).toEqual(hits.map((_, i) => i + 1));
    for (let i = 1; i < hits.length; i++) expect(hits[i].score).toBeLessThanOrEqual(hits[i - 1].score);
  });

  it("E45: --modality audio → every hit is audio and prints `#t=start-end`", async () => {
    const hits = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 10, modality: "audio" });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.modality === "audio" && h.kind === "media")).toBe(true);
    const out = renderOmniHits(hits);
    for (const line of out.split("\n")) expect(line).toMatch(/standup\.mp3#t=\d+(\.\d+)?-\d+(\.\d+)? :: audio\//);
    expect(out.split("\n")[0]).toMatch(/^1\s+\//); // rank first
    expect(hits[0].startS).toBe(0);
  });

  it("--modality text restricts to markdown chunks; chunk lines show path and heading", async () => {
    const hits = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 5, modality: "text" });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.kind === "chunk" && h.modality === "text")).toBe(true);
    expect(renderOmniHits(hits).split("\n")[0]).toMatch(/^1\s+topic-\d+\.md :: text\/.*(guide|Details)/);
  });

  it("--set filters media to that set and excludes markdown", async () => {
    const other = join(dir, "other");
    mkdirSync(other);
    writeFileSync(join(other, "diagram.png"), "x");
    await embedMedia(vec, embedder(), { dir: other, set: "elsewhere", mediaRoots: [dir], probe });
    const hits = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 20, set: "elsewhere" });
    expect(hits.map((h) => [h.kind, h.modality])).toEqual([["media", "image"]]);
    const mine = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 20, set: "calls" });
    expect(mine.every((h) => h.kind === "media")).toBe(true);
    expect(mine.length).toBeGreaterThan(1);
  });

  it("never mixes models: vectors of another model are invisible", async () => {
    const hits = await omniSearch(store, vec, embedder("B"), "tunnel gateway", { limit: 20 });
    expect(hits).toEqual([]);
  });

  it("drops a chunk vector whose chunk left the lexical index", async () => {
    const all = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 50, modality: "text" });
    const victim = all[0];
    store.deleteByPath(victim.root, victim.path);
    const after = await omniSearch(store, vec, embedder(), "tunnel gateway", { limit: 50, modality: "text" });
    expect(after.some((h) => h.path === victim.path)).toBe(false);
  });

  it("refuses when the model is not validated for text queries", async () => {
    const e = new FakeEmbedder("A", DIM, { validated: { text: false, audio: true } });
    await expect(omniSearch(store, vec, e, "tunnel gateway", { limit: 5 })).rejects.toThrow(/not validated for text/);
    expect(e.calls).toHaveLength(0);
  });

  it("sends the query as kind=query", async () => {
    const e = embedder();
    await omniSearch(store, vec, e, "tunnel gateway", { limit: 3 });
    expect(e.calls).toHaveLength(1);
    expect(e.calls[0].kind).toBe("query");
  });
});

describe("renderOmniHits", () => {
  it("prints nothing for no hits", () => {
    expect(renderOmniHits([])).toBe("");
  });
});
