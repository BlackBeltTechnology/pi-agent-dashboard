// `dropRoot` removes the dropped root's rows only: a surviving root's file at the SAME relative path keeps its
// graph rows (nodes/edges are keyed by relative path, not by root) and is re-extracted on the next walk
// (change: context-manager-kernel, review B8; reaches `dropGoneRoots` in packages/context-manager).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const body = (link: string, word: string) => `# Guide\n${word} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("dropRoot: a path shared with a surviving root", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const dirOf = (n: string) => join(tmp, n);
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "kb-drop-shared-"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    for (const [n, link, word] of [["project", "p-note.md", "projectword"], ["global", "g-note.md", "globalword"]] as const) {
      mkdirSync(dirOf(n), { recursive: true });
      writeFileSync(join(dirOf(n), "guide.md"), body(link, word));
    }
  });
  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("keeps the survivor's graph neighbours and searchable rows; the dropped root's rows are gone", async () => {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    await indexSource(store, { root: "global", dir: dirOf("global") });
    expect(store.neighbors("guide.md", 1).map((n) => n.name)).toContain("g-note.md"); // the last writer's links

    store.reconcileChunkMap();
    store.dropRoot("project");

    expect(store.search("projectword", { limit: 5 })).toHaveLength(0);
    expect(store.search("globalword", { limit: 5 }).map((h) => h.root)).toEqual(["global"]);
    expect(store.listPaths("project")).toEqual([]);
    expect(store.neighbors("guide.md", 1).map((n) => n.name)).toContain("g-note.md"); // the graph row of the shared path survived

    // the next walk of the survivor re-extracts its graph from its own content
    await indexSource(store, { root: "global", dir: dirOf("global") });
    expect(store.neighbors("guide.md", 1).map((n) => n.name)).toContain("g-note.md");
    expect(store.search("globalword", { limit: 5 }).map((h) => h.root)).toEqual(["global"]);
  });

  it("when the dropped root wrote the graph last, the survivor's links are rebuilt by its next walk", async () => {
    await indexSource(store, { root: "global", dir: dirOf("global") });
    await indexSource(store, { root: "project", dir: dirOf("project") }); // project's links are the stored ones
    expect(store.neighbors("guide.md", 1).map((n) => n.name)).toContain("p-note.md");

    store.reconcileChunkMap();
    store.dropRoot("project");
    await indexSource(store, { root: "global", dir: dirOf("global") });
    const names = store.neighbors("guide.md", 1).map((n) => n.name);
    expect(names).toContain("g-note.md");
    expect(names).not.toContain("p-note.md");
  });

  it("a path owned by the dropped root alone is still removed with its graph rows", async () => {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    store.reconcileChunkMap();
    store.dropRoot("project");
    expect(store.neighbors("guide.md", 1)).toHaveLength(0);
    expect(store.search("projectword", { limit: 5 })).toHaveLength(0);
  });
});
