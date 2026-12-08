// kb engine `excludePaths` search option (change: context-manager-kernel, task 8.0a,
// test-plan #E45). Excluded `{ root, pathPrefix }` rows are filtered in the SQL
// WHERE of every BM25 pass, before ranking and before the page is cut, so the page
// fills from the remaining rows. Absent = byte-identical SQL and results.
// Exemplars: git-scope-store.test.ts (the `pathPrefix` filter), retrieval-quality.test.ts.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import type { KbHit, SearchOpts } from "../types.js";

// The golden digest (E45) depends on the order files are indexed: tied BM25 scores keep insertion (rowid) order.
// `readdirSync` order is filesystem-defined (APFS: sorted, ext4: hashed), so the fixture walks in sorted order on
// every OS — the order the digest was pinned with (macOS). The engine itself is unchanged.
vi.mock("node:fs", async (orig) => {
  const m = await orig<typeof import("node:fs")>();
  const name = (e: unknown): string => (typeof e === "string" ? e : String((e as { name: string }).name));
  const readdirSync = ((...a: unknown[]) => {
    const r = (m.readdirSync as (...x: unknown[]) => unknown)(...a);
    return Array.isArray(r) ? [...r].sort((x, y) => (name(x) < name(y) ? -1 : name(x) > name(y) ? 1 : 0)) : r;
  }) as typeof m.readdirSync;
  return { ...m, default: { ...m, readdirSync }, readdirSync };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const pad = (s: string, i: number) => `${s} — filler sentence number ${i} keeps this section above the minimum-size merge pass of the markdown chunker so it stays a chunk of its own.`;

function write(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

describe("E45: excludePaths filters before ranking", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const Q = "token rotation refresh";

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kb-exclude-"));
    const docs = join(tmp, "docs");
    const pi = join(tmp, "pi");
    // 25 lessons outrank everything for the query (term-dense, short headings)
    for (let i = 0; i < 25; i++) write(pi, `lessons/lesson-${i}.md`, `# Lesson ${i}\n${pad("token rotation refresh token rotation refresh token rotation refresh", i)}\n`);
    for (let i = 0; i < 8; i++) write(pi, `other/other-${i}.md`, `# Other ${i}\n${pad("the token rotation refresh flow described once", i)}\n`);
    for (let i = 0; i < 8; i++) write(docs, `guide-${i}.md`, `# Guide ${i}\n${pad("rotation of the refresh token in the guide", i)}\n`);
    // same relative prefix in ANOTHER root, and a sibling directory sharing the textual prefix
    write(docs, "lessons/docs-lesson.md", `# Docs lesson\n${pad("token rotation refresh in a docs-root lessons folder", 99)}\n`);
    write(pi, "lessons-archive/old.md", `# Old\n${pad("token rotation refresh token rotation refresh archived", 98)}\n`);
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    await indexSource(store, { root: "docs", dir: docs });
    await indexSource(store, { root: "pi", dir: pi });
  });
  afterAll(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const exclude: SearchOpts["excludePaths"] = [{ root: "pi", pathPrefix: "lessons/" }];
  const underLessons = (h: KbHit) => h.root === "pi" && h.path.startsWith("lessons/");

  it("without the option lesson hits fill the page; with it 10 hits and none under pi/lessons/", () => {
    const plain = store.search(Q, { limit: 10 });
    expect(plain.filter(underLessons).length).toBeGreaterThan(0);
    const filtered = store.search(Q, { limit: 10, excludePaths: exclude });
    expect(filtered).toHaveLength(10);
    expect(filtered.some(underLessons)).toBe(false);
  });

  it("is applied in SQL before the page is cut: a limit of 10 over 25 outranking lessons still fills", () => {
    // post-filtering a LIMIT-10 page would leave it empty; the lessons are 25 files deep.
    const filtered = store.search(Q, { limit: 10, excludePaths: exclude, sourceDedup: false, laneQuota: 0 });
    expect(filtered.length).toBe(10);
    expect(filtered.some(underLessons)).toBe(false);
  });

  it("is scoped to the root and to the exact directory prefix", () => {
    const filtered = store.search(Q, { limit: 100, excludePaths: exclude });
    expect(filtered.some((h) => h.root === "docs" && h.path.startsWith("lessons/"))).toBe(true); // other root kept
    expect(filtered.some((h) => h.root === "pi" && h.path.startsWith("lessons-archive/"))).toBe(true); // `lessons/` ≠ `lessons-archive/`
  });

  it("several entries combine; LIKE wildcards in a prefix are literal", () => {
    const both = store.search(Q, { limit: 100, excludePaths: [...(exclude ?? []), { root: "pi", pathPrefix: "other/" }] });
    expect(both.some((h) => h.root === "pi" && (h.path.startsWith("lessons/") || h.path.startsWith("other/")))).toBe(false);
    const wildcard = store.search(Q, { limit: 100, excludePaths: [{ root: "pi", pathPrefix: "%" }] });
    expect(wildcard.some(underLessons)).toBe(true);
    expect(wildcard.length).toBe(store.search(Q, { limit: 100 }).length);
  });

  it("applies to the doc-type lane pass as well (explicit docType and the reserved lane)", () => {
    for (const o of [{ docType: "doc" as const }, { laneQuota: 0.5 }, { laneQuota: 0.5, laneLeadMargin: 1 }]) {
      expect(store.search(Q, { limit: 10, excludePaths: exclude, ...o }).some(underLessons)).toBe(false);
    }
  });

  it("an empty list is the same as absent", () => {
    expect(JSON.stringify(store.search(Q, { limit: 10, excludePaths: [] }))).toBe(JSON.stringify(store.search(Q, { limit: 10 })));
  });
});

describe("E45: the exclusion prefix match is exact (case-sensitive)", () => {
  it("excluding `lessons/` keeps a case-distinct `Lessons/` path of the same root", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "kb-exclude-case-"));
    const store = new SqliteFtsStore(join(tmp, "kb.db"));
    try {
      // only `Lessons/` exists on disk (a case-insensitive filesystem cannot hold both spellings)
      write(join(tmp, "pi"), "Lessons/upper.md", `# Upper\n${pad("token rotation refresh in a capitalised directory", 1)}\n`);
      store.init();
      await indexSource(store, { root: "pi", dir: join(tmp, "pi") });
      const hits = store.search("token rotation refresh", { limit: 10, excludePaths: [{ root: "pi", pathPrefix: "lessons/" }] });
      expect(hits.map((h) => h.path)).toEqual(["Lessons/upper.md"]);
      expect(store.search("token rotation refresh", { limit: 10, excludePaths: [{ root: "pi", pathPrefix: "Lessons/" }] })).toHaveLength(0);
    } finally {
      store.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("E45: the golden replay is unchanged when the option is absent", () => {
  const goldenQueries = (file: string): string[] => (JSON.parse(readFileSync(join(HERE, "..", "..", "eval", file), "utf8")) as { items: { q: string }[] }).items.map((i) => i.q);
  const QUERIES = [...goldenQueries("golden.markdown-intent.json"), ...goldenQueries("golden.source-intent.json")];
  let tmp: string;
  let store: SqliteFtsStore;
  const sqls: string[] = [];

  /** Deterministic corpus over the golden queries' vocabulary (mulberry32; no dependence on the repo tree). */
  function corpus(dir: string): void {
    let a = 0x9e3779b9;
    const rnd = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const vocab = [...new Set(QUERIES.flatMap((q) => q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)))].sort();
    const words = (n: number) => Array.from({ length: n }, () => vocab[Math.floor(rnd() * vocab.length)]).join(" ");
    for (let i = 0; i < 160; i++) {
      const sub = ["docs", "packages/a/src", "packages/b", ".pi/skills/x", "src"][i % 5];
      write(dir, `${sub}/f${i}.md`, `# ${words(3)}\n${words(40)}\n## ${words(2)}\n${words(40)}\n`);
    }
    write(dir, "src/AGENTS.md", `# DOX\n| File | Purpose |\n|---|---|\n${Array.from({ length: 12 }, (_, i) => `| \`m${i}.ts\` | ${words(25)} |`).join("\n")}\n`);
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kb-exclude-golden-"));
    corpus(join(tmp, "repo"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    await indexSource(store, { root: "repo", dir: join(tmp, "repo") });
    const db = (store as unknown as { db: { prepare: (s: string) => unknown } }).db;
    const prepare = db.prepare.bind(db);
    db.prepare = (s: string) => (sqls.push(s), prepare(s));
  });
  afterAll(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const replay = (extra: SearchOpts = {}) => QUERIES.map((q) => store.search(q, { limit: 10, ...extra }));

  it("every golden query of both sets is byte-equal to the pre-change result, and the SQL carries no exclusion clause", () => {
    sqls.length = 0;
    const out = replay();
    const bm25 = sqls.filter((s) => s.includes("chunks MATCH ?"));
    expect(bm25.length).toBeGreaterThan(QUERIES.length);
    expect(bm25.some((s) => /NOT \(root/i.test(s))).toBe(false);
    // Pinned from the pre-change engine (the same corpus and queries, before `excludePaths` existed). Scores are hashed
    // at 9 significant digits; hits whose scores agree at that precision are a near-tie whose order follows the last
    // float bits of BM25 (libm differs between Linux CI and macOS: golden query 180 swaps two hits). So each adjacent
    // run of such hits is canonicalised by (path, chunkId) before hashing. The raw macOS output hashes to the pre-change
    // ad6d56ec…; canonicalised it equals the raw Linux CI output (e219b2ee…), which is pinned here.
    const p9 = (n: number) => Number(n.toPrecision(9));
    const tieKey = (h: KbHit) => `${h.path}\u0000${String((h as { chunkId?: unknown }).chunkId)}`;
    const canon = out.map((hits) => {
      const r = [...hits];
      for (let i = 0; i < r.length; ) {
        let j = i + 1;
        while (j < r.length && p9(r[j].score) === p9(r[i].score)) j++;
        if (j - i > 1) r.splice(i, j - i, ...r.slice(i, j).sort((x, y) => (tieKey(x) < tieKey(y) ? -1 : tieKey(x) > tieKey(y) ? 1 : 0)));
        i = j;
      }
      return r;
    });
    const digest = createHash("sha256").update(JSON.stringify(canon, (_k, v) => (typeof v === "number" ? Number(v.toPrecision(9)) : v))).digest("hex");
    expect({ queries: QUERIES.length, digest }).toEqual({ queries: 212, digest: "e219b2ee7fc2306f8236cbdf46e3fef9f74a55f435604a955a6a67e58e5f129c" });
    expect(JSON.stringify(replay({ excludePaths: [] }))).toBe(JSON.stringify(replay()));
  });
});
