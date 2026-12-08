/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #18 — parsing a 15 MB `.eml` stays inside the p95 budget (5 s). Moved from
 * `file-raw-render-endpoints.test.ts`; the `.eml` parse behaviour is covered by the sibling blocking cases.
 * See change: migrate-budget-assertions.
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEmlCache } from "../lib/eml.js";
import { registerFileRoutes } from "../routes/file-routes.js";
import { buildEml } from "./helpers/eml-fixture.js";

function makeApp(cwds: string[]): FastifyInstance {
  const app = Fastify({ logger: false });
  registerFileRoutes(app, {
    sessionManager: { listAll: () => cwds.map((cwd) => ({ cwd })) } as any,
    preferencesStore: { getPinnedDirectories: () => [] } as any,
    networkGuard: async () => undefined,
  });
  return app;
}

describe("GET /api/file/eml — latency", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    clearEmlCache();
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "eml-"));
    app = makeApp([tmp]);
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function writeEml(name: string, raw: string): Promise<void> {
    await fsp.writeFile(path.join(tmp, name), raw);
  }
  const get = (qs: string) => app.inject({ method: "GET", url: `/api/file/eml?${qs}` });
  const cwd = () => encodeURIComponent(tmp);

  it("parses a 15 MB .eml within the p95 budget (test-plan #18)", async () => {
    const big = Buffer.alloc(15 * 1024 * 1024, 0x41);
    await writeEml(
      "large.eml",
      buildEml({ attachments: [{ mime: "application/pdf", filename: "big.pdf", bytes: big }] }),
    );
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      clearEmlCache();
      const t0 = performance.now();
      const res = await get(`cwd=${cwd()}&path=large.eml`);
      times.push(performance.now() - t0);
      expect(res.statusCode).toBe(200);
    }
    const p95 = times.sort((a, b) => a - b)[times.length - 1];
    // Advisory budget with documented fork-contention headroom. Measured ~2.1 s
    // under the saturated full-suite run while parsing the same 15 MB input
    // unchanged; the old 2000 ms ceiling sat on that boundary and flaked. 5000 ms
    // still catches a real regression (an O(n^2) parse or a second full copy of
    // the 15 MB body lands in tens of seconds). See change:
    // contention-harden-real-process-tests.
    expect(p95).toBeLessThan(5000);
  });
});
