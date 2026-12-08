/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `kb search --hybrid` X2 timing: a 5 s embed is cut near omni.queryTimeoutMs (spec kb-hybrid-search: lexical
 * latency plus the timeout). Spawns the CLI twice. The fallback outcome (`fallback:timeout`, lexical page)
 * stays blocking in `cli-hybrid.test.ts`. See change: add-omni-embedding-retrieval; migrate-budget-assertions.
 */
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sidecarConfigHash } from "../embedder.js";
import { MODEL, runCli, seedVectorPlane, setupCliProject, writeCfgFile, type CliProject } from "./helpers/cli-hybrid-fixture.js";
import { startFakeSidecar, type FakeSidecar } from "./helpers/omni-fixtures.js";

let p: CliProject;
let sc: FakeSidecar | undefined;

beforeAll(async () => {
  p = await setupCliProject();
}, 60_000);
afterAll(async () => {
  await sc?.close();
  rmSync(p.proj, { recursive: true, force: true });
  rmSync(p.home, { recursive: true, force: true });
});

describe("kb search --hybrid timing", () => {
  it("X2: a 5 s embed is cut at omni.queryTimeoutMs — hybrid returns within lexical + timeout + 500 ms (+ spawn jitter)", async () => {
    writeCfgFile(p.cfgPath, { queryTimeoutMs: 400 });
    await seedVectorPlane(p.dbPath);
    sc = await startFakeSidecar({ model: MODEL, dim: 32, embedDelayMs: 5000 });
    sc.publish(p.stateDir, { configHash: sidecarConfigHash(MODEL, []) });
    const lexical = await runCli(p, ["search", "tunnel gateway", "--no-reindex", "--json"]);
    const r = await runCli(p, ["search", "tunnel gateway", "--hybrid", "--no-reindex", "--json"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("dense: fallback:timeout");
    expect(r.stdout).toBe(lexical.stdout);
    expect(r.ms - lexical.ms).toBeLessThan(400 + 500 + 1500); // + process-start jitter between the two spawns
  }, 60_000);
});
