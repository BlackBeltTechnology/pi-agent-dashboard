/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — confined browse p95 < 50 ms (spec `server-capability-bounds`). Moved from
 * `browse-confinement-route.test.ts`; the functional confinement cases stay in the blocking file.
 * See change: migrate-budget-assertions.
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerFileRoutes } from "../routes/file-routes.js";

const REMOTE = "192.168.1.5";
let tmp: string;
let home: string;
let pinnedDirs: string[];
let sessionCwds: string[];
let grantDirs: string[];
let app: FastifyInstance;
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

const mk = async (...parts: string[]) => {
  const p = path.join(tmp, ...parts);
  await fsp.mkdir(p, { recursive: true });
  return p;
};

async function boot(confineRemote = true) {
  app = Fastify({ logger: false });
  registerFileRoutes(app, {
    sessionManager: { listAll: () => sessionCwds.map((cwd) => ({ cwd })) } as never,
    preferencesStore: {
      getPinnedDirectories: () => pinnedDirs,
      getWorkspaces: () => [],
    } as never,
    networkGuard: async () => undefined,
    browseRootSources: { worktreeRoots: () => [], projectGrants: () => grantDirs },
    browseConfineRemote: confineRemote,
  });
  await app.ready();
}

beforeEach(async () => {
  tmp = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "browse-confine-")));
  home = await mk("home");
  await mk("home", "Project");
  pinnedDirs = [];
  sessionCwds = [];
  grantDirs = [];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  await boot();
});

afterEach(async () => {
  await app.close();
  process.env.HOME = saved.HOME;
  process.env.USERPROFILE = saved.USERPROFILE;
  vi.restoreAllMocks();
  await fsp.rm(tmp, { recursive: true, force: true });
});

const browse = (p?: string, opts: { remote?: boolean; headers?: Record<string, string> } = {}) =>
  app.inject({
    method: "GET",
    url: p === undefined ? "/api/browse" : `/api/browse?path=${encodeURIComponent(p)}`,
    remoteAddress: opts.remote === false ? "127.0.0.1" : REMOTE,
    headers: opts.headers,
  });

describe("P1 confined browse latency budget", () => {
  // The budget is p95 < 50 ms over 100 sequential calls. A timed test shares the
  // machine with the rest of the parallel suite, so a contended window must not
  // fail it: pass when ANY of three windows meets the budget (a genuinely slow
  // implementation misses all three).
  it("200 roots + 200-entry dir: p95 < 50 ms over 100 sequential calls", async () => {
    const roots: string[] = [];
    for (let i = 0; i < 200; i++) roots.push(await mk("roots", `r${i}`));
    pinnedDirs = roots;
    const big = await mk("home", "big");
    await Promise.all(Array.from({ length: 200 }, (_, i) => fsp.mkdir(path.join(big, `d${i}`))));
    await browse(big); // warm
    const p95s: number[] = [];
    for (let window = 0; window < 3; window++) {
      const times: number[] = [];
      for (let i = 0; i < 100; i++) {
        const t0 = performance.now();
        const res = await browse(big);
        times.push(performance.now() - t0);
        expect(res.statusCode).toBe(200);
      }
      times.sort((a, b) => a - b);
      p95s.push(times[94]);
      if (times[94] < 50) break;
    }
    expect(Math.min(...p95s), `p95 per window (ms): ${p95s.map((n) => n.toFixed(1)).join(", ")}`).toBeLessThan(50);
  });
});
