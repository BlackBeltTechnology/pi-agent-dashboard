/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Root-correct qualified neighbours: a huge depth on an exhausted graph costs the graph, not the depth — the
 * read returns within 2000 ms (shared graph and unshared cycle). Re-runs the setup of its blocking twin in
 * `shared-path-graph.test.ts`; the node sets / bounded read counts stay covered there.
 * See change: context-manager-kernel (review r5 B3); migrate-budget-assertions.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { type NeighborsRead, runQuery } from "../query-worker-entry.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const text = (title: string, link: string) => `# ${title}\n${title} explains the refresh flow — see [the linked note](${link}) for more, with a body long enough to stay its own chunk after the markdown chunker merge pass.\n`;

describe("shared-path graph reads (budgets)", () => {
  let tmp: string;
  let store: SqliteFtsStore;
  const dirOf = (n: string) => join(tmp, n);
  const put = (root: string, file: string, body: string) => {
    mkdirSync(dirOf(root), { recursive: true });
    writeFileSync(join(dirOf(root), file), body);
  };
  const read = (ref: string, depth: number): NeighborsRead =>
    runQuery(store, { op: "fetch", dbPath: "x", neighbors: { ref, depth, fsSources: ["global", "project"].map((n) => ({ id: `lessons:${n}`, dir: dirOf(n) })), cwd: tmp } } as never) as NeighborsRead;
  const setup = async () => {
    tmp = mkdtempSync(join(tmpdir(), "kb-shared-graph-budget-"));
    store = new SqliteFtsStore(join(tmp, "kb.db"));
    store.init();
    put("global", "guide.md", text("Guide", "global-note.md"));
    put("global", "global-note.md", text("GlobalNote", "guide.md"));
    put("global", "entry.md", text("Entry", "guide.md"));
    put("project", "guide.md", text("Guide", "project-note.md"));
    for (const n of ["global", "project"]) await indexSource(store, { root: `lessons:${n}`, dir: dirOf(n) });
  };
  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("B3: a huge depth on a small exhausted graph returns at once (< 2000 ms)", async () => {
    await setup();
    const t0 = Date.now();
    read("lessons:global:guide.md", 1_000_000);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("B3: a huge depth over an UNSHARED cycle returns at once (< 2000 ms)", async () => {
    await setup();
    put("global", "cyc-a.md", text("CycA", "cyc-b.md"));
    put("global", "cyc-b.md", text("CycB", "cyc-a.md"));
    await indexSource(store, { root: "lessons:global", dir: dirOf("global") });
    const t0 = Date.now();
    read("lessons:global:cyc-a.md", 1_000_000);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
