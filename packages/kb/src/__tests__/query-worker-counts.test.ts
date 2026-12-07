// The `fetch` op's counts variant: `runQuery` answers `store.counts()` (the kernel's `/context status` chunk
// counts read through the shared worker). See change: context-manager-kernel (task 11.2).
import { describe, expect, it } from "vitest";
import { runQuery } from "../query-worker-entry.js";
import { SqliteFtsStore } from "../sqlite-store.js";

describe("runQuery counts variant", () => {
  it("returns the store's counts, empty store included", () => {
    const store = new SqliteFtsStore(":memory:");
    store.init();
    expect(runQuery(store, { op: "fetch", dbPath: ":memory:", counts: true })).toEqual({ files: 0, chunks: 0, nodes: 0, edges: 0 });
    store.close();
  });
});
