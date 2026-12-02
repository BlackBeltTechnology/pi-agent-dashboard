/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `/plugin-assets` latency: p95 <= 10 ms over 200 warm requests across 10 plugins x 50 files (test-plan #P4;
 * spec plugin-runtime-client-loading: "`/plugin-assets` p95 SHALL be <= 10 ms"). The route's functional
 * outcomes (#E83, #X8, #X9) stay in the blocking `app-mount.test.ts`.
 * See change: migrate-budget-assertions (B-dpr-01).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearDiscoveryCache } from "../server/loader.js";
import { bootAssets, mkPlugin, type TrustEntry } from "./helpers/plugin-assets-harness.js";

describe("plugin assets route budget (#P4)", () => {
  let repo: string;
  let app: FastifyInstance | undefined;
  const trust: TrustEntry[] = [];

  beforeEach(() => {
    repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "plugin-assets-")));
    trust.length = 0;
    clearDiscoveryCache();
    mkPlugin(repo, "ext");
    mkPlugin(repo, "other", { "client.js": "export default 2;\n" });
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
    clearDiscoveryCache();
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it("P4: p95 ≤ 10 ms over 200 warm requests across 10 plugins × 50 files", async () => {
    for (let i = 0; i < 10; i++) {
      const files: Record<string, string> = {};
      for (let f = 0; f < 50; f++) files[`chunk-${f}.js`] = `export const n = ${f};\n`;
      mkPlugin(repo, `perf${i}`, files);
    }
    const { fastify, reg } = await bootAssets(repo, trust);
    app = fastify;
    const target = reg.currentContentHash("perf3") as string;
    trust.push({ id: "perf3", clientSha256: target });
    const url = `/plugin-assets/perf3/${target}/chunk-7.js`;
    await fastify.inject({ method: "GET", url }); // warm the stat cache
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      const res = await fastify.inject({ method: "GET", url });
      times.push(performance.now() - t0);
      expect(res.statusCode).toBe(200);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThanOrEqual(10);
  });
});
