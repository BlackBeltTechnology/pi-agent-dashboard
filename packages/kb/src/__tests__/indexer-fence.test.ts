// `IndexOptions.fence` runs inside the write transaction right before each commit; a throw rolls the batch back, so a pass
// that lost its ownership of the store commits no deletion (also for an empty walk), and `dropRoot(root, fence)` likewise.
// See change: context-manager-kernel (review r9 B3).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const text = (word: string) => `# Note\n${word} is a lesson with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("indexSource fence + dropRoot fence", () => {
  let tmp: string;
  let dir: string;
  let store: SqliteFtsStore;
  beforeEach(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kb-fence-"));
    dir = join(tmp, "src");
    mkdirSync(dir);
    writeFileSync(join(dir, "a.md"), text("fencequark"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    await indexSource(store, { root: "r", dir });
  });
  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("a throwing fence on an EMPTY walk rolls the deletion sweep back; a passing fence commits it", async () => {
    rmSync(join(dir, "a.md"));
    await expect(
      indexSource(store, { root: "r", dir }, {
        fence: () => {
          throw new Error("lost");
        },
      }),
    ).rejects.toThrow("lost");
    expect(store.listPaths("r")).toEqual(["a.md"]);
    expect(store.search("fencequark", { limit: 5 })).toHaveLength(1);
    let calls = 0;
    await indexSource(store, { root: "r", dir }, { fence: () => void calls++ });
    expect(calls).toBe(1);
    expect(store.listPaths("r")).toEqual([]);
  });

  it("a throwing fence of dropRoot rolls the whole drop back", () => {
    expect(() =>
      store.dropRoot("r", () => {
        throw new Error("lost");
      }),
    ).toThrow("lost");
    expect(store.listPaths("r")).toEqual(["a.md"]);
    store.dropRoot("r", () => {});
    expect(store.listPaths("r")).toEqual([]);
  });
});
