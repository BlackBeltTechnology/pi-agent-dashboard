import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerPiSettingsRoutes } from "../pi-settings-routes.js";

const lockfile = createRequire(import.meta.url)("proper-lockfile") as typeof import("proper-lockfile");

/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * /api/pi-settings event loop (P1): a PUT waiting on the settings lock does not block concurrent requests
 * (max latency < 50 ms). The 503 outcome of a held lock is asserted by the blocking `pi-settings-routes.test.ts`.
 * The route harness is copied from that file (describe-scoped state, trimmed to what this case uses).
 *
 * Split from `pi-settings-routes.test.ts`. See change: migrate-budget-assertions (edit-pi-agent-settings).
 */
describe("pi-settings routes", () => {
  let dir: string;
  let file: string;
  let app: FastifyInstance;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pi-routes-"));
    file = join(dir, "settings.json");
    app = Fastify();
    registerPiSettingsRoutes(app, {
      networkGuard: async () => {},
      reloadConnectedSessions: () => 2,
      readDashboardConfig: () => ({}),
      fsDeps: { agentDirEnv: dir },
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const seed = (t: string | object) => writeFileSync(file, typeof t === "string" ? t : JSON.stringify(t, null, 2));
  const get = async () => (await app.inject({ method: "GET", url: "/api/pi-settings" })).json();
  const typed = (patch: unknown, baseEtag: string) =>
    app.inject({ method: "PUT", url: "/api/pi-settings", payload: { patch, baseEtag } });

  describe("event loop (P1)", () => {
    it("a waiting PUT does not block concurrent requests", async () => {
      seed({});
      const t = (await get()).etag;
      const release = await lockfile.lock(file, { realpath: false, stale: 10_000 });
      try {
        const put = typed({ steeringMode: "all" }, t);
        await new Promise((r) => setTimeout(r, 20));
        const latencies: number[] = [];
        for (let i = 0; i < 5; i++) {
          const start = performance.now();
          await app.inject({ method: "GET", url: "/api/pi-settings" });
          latencies.push(performance.now() - start);
          await new Promise((r) => setTimeout(r, 5));
        }
        expect(Math.max(...latencies)).toBeLessThan(50);
        expect((await put).statusCode).toBe(503);
      } finally {
        await release();
      }
    });
  });
});
