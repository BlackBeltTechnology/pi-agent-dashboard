// The worker's `fetch` op `neighbors` variant with a `ref` resolves the file (and section) exactly as the normal fetch
// does BEFORE reading the graph: qualified refs (`lessons:global:guide.md`), a bare path indexed in several roots →
// kb's candidate list instead of nodes, section-missing, not found. The `{node, depth}` variant is unchanged
// (change: context-manager-kernel, review r3 B6; kb half of context_get {neighbors}).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { headingNodeName, indexSource } from "../indexer.js";
import { type NeighborsRead, runQuery } from "../query-worker-entry.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const guide = (link: string, word: string) => `# Guide\n${word} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n\n## Usage\n${word} usage section — a body long enough to stay its own chunk after the markdown chunker merge pass, with [usage link](${link}).\n`;

describe("worker neighbors variant: ref resolution", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const dirOf = (n: string) => join(tmp, n);
  const fsSources = () => ["global", "project"].map((n) => ({ id: `lessons:${n}`, dir: dirOf(n) }));
  const read = (neighbors: Record<string, unknown>): NeighborsRead => runQuery(store, { op: "fetch", dbPath: "x", neighbors: { depth: 1, ...neighbors } } as never) as NeighborsRead;
  beforeEach(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kb-nbr-ref-"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    for (const [n, link, word] of [["global", "g-note.md", "globalword"], ["project", "p-note.md", "projectword"]] as const) {
      mkdirSync(dirOf(n), { recursive: true });
      writeFileSync(join(dirOf(n), "guide.md"), guide(link, word));
      writeFileSync(join(dirOf(n), `${n}-only.md`), `# Only\n${word} only file, long enough to stay a chunk of its own after the minimum-size merge pass of the markdown chunker.\n`);
      await indexSource(store, { root: `lessons:${n}`, dir: dirOf(n) });
    }
  });
  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("a bare ref indexed under two roots returns kb's candidate list, never a graph read", () => {
    const r = read({ ref: "guide.md", fsSources: fsSources(), cwd: tmp });
    expect(r.nodes).toEqual([]);
    expect(r.unresolved?.text).toBe(["(ambiguous: guide.md is indexed in 2 sources — pass one of:)", "lessons:global:guide.md", "lessons:project:guide.md"].join("\n"));
    expect(r.unresolved?.candidates).toBe(2);
  });

  it("a qualified ref resolves to the file node (and a section to its heading node); the nodes equal the direct graph read", () => {
    const file = read({ ref: "lessons:global:guide.md", fsSources: fsSources(), cwd: tmp });
    expect(file.unresolved).toBeUndefined();
    expect(file.nodes.length).toBeGreaterThan(0);
    // graph rows are keyed by relative path: the stored graph is the LAST writer's (project); the global-qualified read is global's own
    expect(file.nodes).not.toEqual(store.neighbors("guide.md", 1));
    expect(file.nodes).toEqual([{ type: "file", name: "g-note.md", path: null }]);
    const section = read({ ref: "lessons:project:guide.md", section: "Guide > Usage", fsSources: fsSources(), cwd: tmp });
    expect(section.unresolved).toBeUndefined();
    expect(section.nodes).toEqual(store.neighbors(headingNodeName("guide.md", "Guide > Usage"), 1));
    // a unique bare ref and a dir-qualified one resolve as the normal fetch does
    expect(read({ ref: "global-only.md", fsSources: fsSources(), cwd: tmp }).unresolved).toBeUndefined();
    expect(read({ ref: "lessons:global:global-only.md", fsSources: fsSources(), cwd: tmp }).unresolved).toBeUndefined();
  });

  it("a missing file or section gives kb's markers, not an empty graph", () => {
    expect(read({ ref: "nope.md", fsSources: fsSources(), cwd: tmp }).unresolved?.text).toBe("(not found: nope.md)");
    const missing = read({ ref: "lessons:global:guide.md", section: "Zzz", fsSources: fsSources(), cwd: tmp });
    expect(missing.nodes).toEqual([]);
    expect(missing.unresolved?.text).toMatch(/^\(section not found: Zzz in lessons:global:guide\.md — sections:\)/);
  });

  describe("B4 (r4): a path shared by two roots reads the resolved root's own graph, whichever root wrote last", () => {
    const names = (r: NeighborsRead) => (r.nodes as Array<{ name: string }>).map((n) => n.name).sort();
    it.each([["global", "project"], ["project", "global"]])("indexed %s then %s: each qualified ref returns its OWN links", async (first, second) => {
      const t = mkdtempSync(join(tmpdir(), "kb-nbr-order-"));
      const st = new SqliteFtsStore(join(t, "kb.db"));
      st.init();
      try {
        for (const n of [first, second]) {
          const d = join(t, n);
          mkdirSync(d, { recursive: true });
          writeFileSync(join(d, "guide.md"), guide(`${n[0]}-note.md`, `${n}word`));
          await indexSource(st, { root: `lessons:${n}`, dir: d });
        }
        const src = ["global", "project"].map((n) => ({ id: `lessons:${n}`, dir: join(t, n) }));
        const q = (ref: string, section?: string) => runQuery(st, { op: "fetch", dbPath: "x", neighbors: { ref, section, depth: 1, fsSources: src, cwd: t } } as never) as NeighborsRead;
        expect(names(q("lessons:global:guide.md"))).toEqual(["g-note.md"]);
        expect(names(q("lessons:project:guide.md"))).toEqual(["p-note.md"]);
        // a section node: the parent chain of that root's copy
        expect(names(q("lessons:global:guide.md", "Guide > Usage"))).toEqual(["guide.md#Guide"]);
        expect(q("lessons:global:guide.md", "Guide > Usage").nodes).toEqual(q("lessons:project:guide.md", "Guide > Usage").nodes);
      } finally {
        st.close();
        rmSync(t, { recursive: true, force: true });
      }
    });

    it("depth 2 continues from the root's own first hop into the stored graph", async () => {
      writeFileSync(join(dirOf("global"), "g-note.md"), "# GNote\ngnote file with a body long enough to stay its own chunk after the markdown chunker merge pass, see [deep](deep.md).\n");
      await indexSource(store, { root: "lessons:global", dir: dirOf("global") });
      await indexSource(store, { root: "lessons:project", dir: dirOf("project") }); // project writes guide.md's stored links last
      const g = read({ ref: "lessons:global:guide.md", depth: 2, fsSources: fsSources(), cwd: tmp });
      expect(names(g)).toEqual(["deep.md", "g-note.md"]);
      expect(g.nodes).toContainEqual({ type: "file", name: "g-note.md", path: "g-note.md" }); // the stored row, with its path
      expect(names(read({ ref: "lessons:project:guide.md", depth: 2, fsSources: fsSources(), cwd: tmp }))).toEqual(["p-note.md"]);
    });

    it("an unshared path still reads the stored graph (not the file on disk)", () => {
      writeFileSync(join(dirOf("global"), "global-only.md"), "# Only\nnow links to [elsewhere](elsewhere.md) on disk only.\n");
      const r = read({ ref: "lessons:global:global-only.md", fsSources: fsSources(), cwd: tmp });
      expect(r.nodes).toEqual(store.neighbors("global-only.md", 1));
      expect(names(r)).not.toContain("elsewhere.md");
    });
  });

  it("the {node, depth} variant is unchanged: a bare array of the graph nodes of exactly that node", () => {
    expect(runQuery(store, { op: "fetch", dbPath: "x", neighbors: { node: "guide.md", depth: 1 } })).toEqual(store.neighbors("guide.md", 1));
  });
});
