// The ordinary indexer deletion sweep, like `dropRoot`, must not erase graph rows a surviving root's file at the
// SAME relative path still needs (nodes/edges are keyed by relative path, not by root). The survivor is
// re-extracted on its next walk (change: context-manager-kernel, review r3 B4; twin of drop-root-shared-path.test.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const body = (link: string, word: string) => `# Guide\n${word} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("indexer deletion sweep: a path shared with a surviving root", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const dirOf = (n: string) => join(tmp, n);
  const names = () => store.neighbors("guide.md", 1).map((n) => n.name);
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "kb-del-shared-"));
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

  it("deleting the file from the root that wrote the graph last keeps the shared graph; the survivor's next walk rebuilds its own links", async () => {
    await indexSource(store, { root: "global", dir: dirOf("global") });
    await indexSource(store, { root: "project", dir: dirOf("project") }); // project's links are the stored ones
    expect(names()).toContain("p-note.md");

    rmSync(join(dirOf("project"), "guide.md"));
    await indexSource(store, { root: "project", dir: dirOf("project") });
    expect(store.listPaths("project")).toEqual([]);
    expect(store.search("projectword", { limit: 5 })).toHaveLength(0);
    expect(store.search("globalword", { limit: 5 }).map((h) => h.root)).toEqual(["global"]);
    expect(names().length).toBeGreaterThan(0); // the survivor's graph node was not erased

    await indexSource(store, { root: "global", dir: dirOf("global") }); // the unchanged survivor is re-extracted
    expect(names()).toContain("g-note.md");
    expect(names()).not.toContain("p-note.md");
  });

  it("deleting the file from the root that did not write last leaves the survivor's links in place", async () => {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    await indexSource(store, { root: "global", dir: dirOf("global") });
    rmSync(join(dirOf("project"), "guide.md"));
    await indexSource(store, { root: "project", dir: dirOf("project") });
    expect(names()).toContain("g-note.md");
  });

  it("B3 (r4): one pass, roots walked project→global, only global's copy deleted: the survivor's links are correct when the pass completes", async () => {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    await indexSource(store, { root: "global", dir: dirOf("global") }); // global's links are the stored ones
    expect(names()).toContain("g-note.md");

    rmSync(join(dirOf("global"), "guide.md"));
    await indexSource(store, { root: "project", dir: dirOf("project") }); // skips its unchanged copy
    await indexSource(store, { root: "global", dir: dirOf("global") }); // the deletion sweep runs AFTER the survivor was skipped
    expect(store.listPaths("global")).toEqual([]);
    expect(names()).toContain("p-note.md");
    expect(names()).not.toContain("g-note.md");
    expect(store.search("projectword", { limit: 5 }).map((h) => h.root)).toEqual(["project"]);
  });

  it("a path only the walked root owned is still removed with its graph rows", async () => {
    await indexSource(store, { root: "project", dir: dirOf("project") });
    rmSync(join(dirOf("project"), "guide.md"));
    await indexSource(store, { root: "project", dir: dirOf("project") });
    expect(names()).toHaveLength(0);
  });
});
