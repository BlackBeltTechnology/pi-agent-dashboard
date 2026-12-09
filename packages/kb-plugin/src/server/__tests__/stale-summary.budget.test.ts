// @vitest-environment node
/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `GET /api/kb/stale-summary` for a folder outside the known set answers 403 within 1 s (test-plan #E3). The blocking
 * `stale-summary.test.ts` keeps the functional outcome (403 body, no worker started).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-stale-sum-budget-")));
  roots.push(d);
  return d;
};

describe("stale-summary budget", () => {
  it("E3: a refused folder answers 403 within 1 s", async () => {
    const known = tmp();
    const other = tmp();
    const h = buildStaleApp({ known: [known] });
    apps.push(h);
    const t0 = Date.now();
    const res = await h.getSummary(other);
    expect(res.statusCode).toBe(403);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
