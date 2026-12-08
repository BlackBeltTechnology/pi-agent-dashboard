/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Acknowledged close with no worker and nothing abandoned resolves at once (< 200 ms). Re-runs the setup of its
 * blocking twin in `query-worker-close.test.ts`; the "never spawned a worker" outcome stays covered there.
 * See change: context-manager-kernel (test-plan #X7, tasks 8.0b/13.7); migrate-budget-assertions.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { indexSource } from "../indexer.js";
import { createQueryWorkerHost, type QueryWorkerHost } from "../query-worker-host.js";
import { SqliteFtsStore } from "../sqlite-store.js";

const BLOCKING = new URL("./helpers/blocking-query-worker.mjs", import.meta.url);

let tmp: string;
let host: QueryWorkerHost;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kb-close-budget-"));
  host = createQueryWorkerHost({ workerUrl: BLOCKING, useWorker: true });
});
afterEach(() => {
  host.shutdown();
  rmSync(tmp, { recursive: true, force: true });
});

async function makeDb(name: string, word: string): Promise<string> {
  const dir = join(tmp, `${name}-src`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "a.md"), `# ${word} guide\n${word} explains the refresh flow — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.\n`);
  const dbPath = join(tmp, name, "index.db");
  mkdirSync(join(tmp, name), { recursive: true });
  const s = new SqliteFtsStore(dbPath);
  s.init();
  await indexSource(s, { root: "r", dir });
  s.close();
  return dbPath;
}

describe("X7: acknowledged close (budgets)", () => {
  it("with no worker and nothing abandoned it resolves at once (< 200 ms)", async () => {
    const A = await makeDb("a", "alpha");
    const t0 = Date.now();
    await host.closeDb(A);
    expect(Date.now() - t0).toBeLessThan(200);
  });
});
