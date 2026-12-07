// Root-correct qualified neighbours (change: context-manager-kernel, review r5 B2/B3): the selected root's identity
// holds through the WHOLE traversal (a shared path is expanded from that root's own copy at every hop), an unreadable
// selected copy is an unresolved result rather than another root's graph, and the walk is one BFS that stops when
// the reachable graph is exhausted (a huge depth costs the graph, not the depth).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { indexSource } from "../indexer.js";
import { type NeighborsRead, runQuery } from "../query-worker-entry.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const text = (title: string, link: string) => `# ${title}\n${title} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("shared-path graph reads", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const dirOf = (n: string) => join(tmp, n);
  const put = (root: string, file: string, body: string) => {
    mkdirSync(dirOf(root), { recursive: true });
    writeFileSync(join(dirOf(root), file), body);
  };
  const read = (ref: string, depth: number): NeighborsRead =>
    runQuery(store, { op: "fetch", dbPath: "x", neighbors: { ref, depth, fsSources: ["global", "project"].map((n) => ({ id: `lessons:${n}`, dir: dirOf(n) })), cwd: tmp } } as never) as NeighborsRead;
  const names = (r: NeighborsRead) => (r.nodes as Array<{ name: string }>).map((n) => n.name).sort();
  const setup = async (order: string[]) => {
    tmp = mkdtempSync(join(tmpdir(), "kb-shared-graph-"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    // global: guide.md → global-note.md → guide.md (a cycle) ; entry.md → guide.md ; project: guide.md → project-note.md
    put("global", "guide.md", text("Guide", "global-note.md"));
    put("global", "global-note.md", text("GlobalNote", "guide.md"));
    put("global", "entry.md", text("Entry", "guide.md"));
    put("project", "guide.md", text("Guide", "project-note.md"));
    for (const n of order) await indexSource(store, { root: `lessons:${n}`, dir: dirOf(n) });
  };
  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  describe("B2: the selected root holds through the whole traversal", () => {
    it.each([["global", "project"], ["project", "global"]])("indexed %s then %s: a depth-3 global lookup of the cycle never reaches project-note.md", async (...order) => {
      await setup(order);
      expect(names(read("lessons:global:guide.md", 3))).toEqual(["global-note.md"]);
      expect(names(read("lessons:project:guide.md", 3))).toEqual(["project-note.md"]);
    });

    it("a shared path reached mid-traversal is expanded from the selected root's copy", async () => {
      await setup(["global", "project"]); // project wrote guide.md's stored links last
      const r = read("lessons:global:entry.md", 3);
      expect(names(r)).toEqual(["global-note.md", "guide.md"]);
      expect(names(r)).not.toContain("project-note.md");
    });

    it("a selected root whose source file is unreadable is unresolved, never another root's graph", async () => {
      await setup(["global", "project"]);
      rmSync(join(dirOf("global"), "guide.md")); // still indexed, gone on disk
      const r = read("lessons:global:guide.md", 2);
      expect(r.nodes).toEqual([]);
      expect(r.unresolved?.found).toBe(false);
      expect(r.unresolved?.text).toMatch(/^\(unavailable: lessons:global:guide\.md /);
      expect(r.unresolved?.text).not.toContain("project-note.md");
    });
  });

  describe("B3: one traversal, bounded by the graph", () => {
    it("a huge depth on a small exhausted graph returns the same nodes at once, with a bounded number of graph reads", async () => {
      await setup(["global", "project"]);
      const spy = vi.spyOn(SqliteFtsStore.prototype, "neighbors");
      const t0 = Date.now();
      const r = read("lessons:global:guide.md", 1_000_000);
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(names(r)).toEqual(["global-note.md"]);
      expect(spy.mock.calls.length).toBeLessThan(20);
      expect(names(read("lessons:global:guide.md", 3))).toEqual(names(r));
    });

    it("a huge depth over an UNSHARED cycle is bounded by the graph too", async () => {
      await setup(["global", "project"]);
      put("global", "cyc-a.md", text("CycA", "cyc-b.md"));
      put("global", "cyc-b.md", text("CycB", "cyc-a.md"));
      await indexSource(store, { root: "lessons:global", dir: dirOf("global") });
      const t0 = Date.now();
      const r = read("lessons:global:cyc-a.md", 1_000_000);
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(names(r)).toEqual(["cyc-b.md"]);
    });

    it("a depth-1 read of an unshared path keeps the stored graph's order and content", async () => {
      await setup(["global", "project"]);
      expect(read("lessons:global:global-note.md", 1).nodes).toEqual(store.neighbors("global-note.md", 1));
    });
  });
});
