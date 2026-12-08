// The kb-extension writers and pull tools with the kb semantic-annotation plane on.
// See change: add-kb-semantic-annotation-plane (test-plan E37, E70; design §10 D2, D6).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { indexOptionsFromConfig, loadConfig, runIndexAtomic, SqliteFtsStore, searchOptsFromConfig } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it } from "vitest";
import kbExtension from "../extension.js";
import { closeKb, createReindexState, reindexNow } from "../reindex.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const PAD = "Body text comfortably longer than the hundred character minimum so the chunk stays its own chunk in the index here.";
const KB = ["kb:", "  relations:", "    - predicate: \"kb:dependsOn\"", "      object: \"[[b]]\"", "      status: approved", "      source: llm", "    - predicate: \"schema:isPartOf\"", "      object: \"[[c]]\"", "      status: approved", "      source: llm"];
const file = (n: string, withKb: boolean) => `---\ntitle: ${n}\ntags: [t]\n${withKb ? `${KB.join("\n")}\n` : ""}---\n# ${n} guide\n\n${PAD} alphatoken ${n}\n\n## Deep section\n\n${PAD} deeptoken ${n}\n`;
function project(withKb: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), "kb-ext-plane-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".pi/dashboard/kb"), { recursive: true });
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, ".pi/dashboard/knowledge_base.json"), JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
  for (const n of ["a", "b", "c"]) writeFileSync(join(dir, "docs", `${n}.md`), file(n, withKb && n === "a"));
  return dir;
}
const dbOf = (dir: string) => join(dir, ".pi/dashboard/kb/index.db");
const rows = (p: string, sql: string) => {
  const s = new SqliteFtsStore(p);
  try {
    return s.read((db) => db.prepare(sql).all() as Array<Record<string, unknown>>);
  } finally {
    s.close();
  }
};
const graph = (p: string) => ({
  nodes: rows(p, "SELECT type, name, path FROM nodes ORDER BY type, name"),
  edges: rows(p, "SELECT a.type st, a.name s, b.type dt, b.name d, e.rel FROM edges e JOIN nodes a ON a.id=e.src JOIN nodes b ON b.id=e.dst ORDER BY 1,2,3,4,5"),
});

type Tool = { execute: (id: string, p: Record<string, unknown>, s: undefined, u: undefined, ctx: { cwd: string }) => Promise<{ content: { text: string }[] }> };
function tools(): { search: Tool; get: Tool } {
  const m = new Map<string, Tool>();
  kbExtension({ registerTool: (t: Tool & { name: string }) => m.set(t.name, t), on: () => {} } as unknown as Parameters<typeof kbExtension>[0]);
  return { search: m.get("kb_search")!, get: m.get("kb_get")! };
}
const run = async (t: Tool, cwd: string, p: Record<string, unknown>) => (await t.execute("i", p, undefined, undefined, { cwd })).content[0].text;

describe("writers agree (E37)", () => {
  it("E37 the atomic first index and the background reindex build equal graphs and gate records", async () => {
    const a = project(true);
    const b = project(true);
    const cfgA = loadConfig(a);
    await runIndexAtomic({ dbPath: cfgA.dbAbsPath, sources: cfgA.resolvedSources.map((s) => ({ id: s.id, dir: s.dir })), indexOpts: indexOptionsFromConfig(cfgA), gate: cfgA });
    // the in-place writer: an existing, un-gated db is forced by reindexNow
    const cfgB = loadConfig(b);
    await runIndexAtomic({ dbPath: cfgB.dbAbsPath, sources: cfgB.resolvedSources.map((s) => ({ id: s.id, dir: s.dir })) });
    const st = createReindexState();
    await reindexNow(st, b);
    closeKb(st);
    const g = graph(dbOf(a));
    expect(g.edges.some((e) => e.rel === "kb:dependsOn")).toBe(true);
    expect(graph(dbOf(b))).toEqual(g);
    const gate = "SELECT k, v FROM kb_meta WHERE k LIKE 'gate:%'";
    expect(rows(dbOf(b), gate)).toEqual(rows(dbOf(a), gate));
  });
});

describe("warm writer refresh (R1-B3)", () => {
  it("R1-B3 a warm extension reloads the ontology per pass: an out-of-band edit between two triggers takes effect", async () => {
    const dir = project(true);
    const st = createReindexState();
    try {
      await reindexNow(st, dir); // first index, then a warm handle
      await reindexNow(st, dir);
      const isPartOf = () => graph(dbOf(dir)).edges.filter((e) => e.rel === "schema:isPartOf");
      expect(isPartOf()).toEqual([]); // vocabulary-blocked under the default ontology
      const def = JSON.parse(readFileSync(fileURLToPath(new URL("../../../kb/ontology/ontology.default.json", import.meta.url)), "utf8"));
      def.version = `${def.version}.1`;
      def.predicates["schema:isPartOf"] = { source: "llm", domain: "*", range: "*" };
      mkdirSync(join(dir, ".pi/dashboard/kb-ontology"), { recursive: true });
      writeFileSync(join(dir, ".pi/dashboard/kb-ontology/ontology.json"), JSON.stringify(def));
      await reindexNow(st, dir); // same live state, no restart
      expect(isPartOf()).toHaveLength(1);
    } finally {
      closeKb(st);
    }
  });
});

describe("warm writer, changed db path (R2-B2)", () => {
  it("R2-B2 a dbPath change between triggers evicts the warm handle and indexes into the new db under the new ontology", async () => {
    const dir = project(true);
    const st = createReindexState();
    try {
      await reindexNow(st, dir);
      await reindexNow(st, dir); // warm
      const def = JSON.parse(readFileSync(fileURLToPath(new URL("../../../kb/ontology/ontology.default.json", import.meta.url)), "utf8"));
      def.version = `${def.version}.1`;
      def.predicates["schema:isPartOf"] = { source: "llm", domain: "*", range: "*" };
      mkdirSync(join(dir, ".pi/dashboard/kb-ontology"), { recursive: true });
      writeFileSync(join(dir, ".pi/dashboard/kb-ontology/ontology.json"), JSON.stringify(def));
      writeFileSync(join(dir, ".pi/dashboard/knowledge_base.json"), JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/second.db" }));
      await reindexNow(st, dir);
      const second = join(dir, ".pi/dashboard/kb/second.db");
      expect(graph(second).edges.filter((e) => e.rel === "schema:isPartOf")).toHaveLength(1);
      expect(st.kb.get(dir)?.cfg.dbAbsPath).not.toBe(dbOf(dir)); // the old handle was evicted
    } finally {
      closeKb(st);
    }
  });
});

describe("search and fetch unchanged (E70)", () => {
  it("E70 posted search opts are cloneable with the pre-change key set; hits and fetch markers equal a stripped twin's", async () => {
    const withKb = project(true);
    const twin = project(false);
    const optsA = searchOptsFromConfig(loadConfig(withKb), { overrides: { expandGraph: false, rerank: false } });
    const optsB = searchOptsFromConfig(loadConfig(twin), { overrides: { expandGraph: false, rerank: false } });
    expect(() => structuredClone(optsA)).not.toThrow();
    expect(Object.keys(optsA).sort()).toEqual(Object.keys(optsB).sort());
    expect(Object.keys(optsA).some((k) => /kb|onto|annot/i.test(k))).toBe(false);
    const t = tools();
    for (const q of ["alphatoken a", "deeptoken", "Deep section"]) expect(await run(t.search, withKb, { query: q })).toBe(await run(t.search, twin, { query: q }));
    for (const p of [{ path: "docs/a.md" }, { path: "docs/a.md", section: "a guide > Deep section" }, { path: "docs/a.md", section: "No Such Section" }]) {
      const x = await run(t.get, withKb, p);
      expect(x).toBe(await run(t.get, twin, p));
    }
    expect(await run(t.get, withKb, { path: "docs/a.md", section: "No Such Section" })).toMatch(/section/i);
  });
});
