/**
 * Shared fixture for the 25-worktree admission burst (`admission-burst.test.ts` and its timed copy
 * `admission-burst.budget.test.ts`): a real repo with 25 real worktrees, the legacy-vs-async route
 * server, the burst driver and the p99 helper. Call `useBurstFixture()` once at module level; it registers
 * its own `beforeAll`/`afterAll`. See change: harden-plugin-cwd-admission; migrate-budget-assertions (B-mcpc-01, M-mcpc-01).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { createMcpClientConfigService } from "@blackbelt-technology/pi-dashboard-mcp-core/service.js";
import type { ConfigIO } from "@blackbelt-technology/pi-dashboard-mcp-core/types.js";
import { isAllowedCwd } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { cleanupGitShims } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll } from "vitest";
import { mountMcpClientRoutes } from "../../routes.js";

export const WORKTREES = 25;

export interface BurstFixture {
  main: () => string;
  worktrees: () => string[];
}

function git(cwd: string, args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=T", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
}

/** Registers the repo + 25 worktrees setup/teardown hooks in the calling file. */
export function useBurstFixture(): BurstFixture {
  let root: string;
  let main: string;
  let worktrees: string[];
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "admission-burst-")));
    main = join(root, "repo");
    mkdirSync(main);
    git(main, ["-c", "init.defaultBranch=main", "init"]);
    git(main, ["commit", "--allow-empty", "-m", "init"]);
    worktrees = Array.from({ length: WORKTREES }, (_, i) => {
      const wt = join(root, `wt-${i}`);
      git(main, ["worktree", "add", "-q", "-b", `wt${i}`, wt]);
      return wt;
    });
  });
  afterAll(() => {
    cleanupGitShims();
    rmSync(root, { recursive: true, force: true });
  });
  return { main: () => main, worktrees: () => worktrees };
}

function io(): ConfigIO {
  return { readFile: () => null, writeFileAtomic: () => {} };
}

export async function newServer(kind: "after" | "before", main: string): Promise<{ app: FastifyInstance; base: string }> {
  const app = Fastify();
  app.get("/api/health", async () => ({ ok: true }));
  if (kind === "after") {
    const runtime = createMcpClientConfigService({
      configIO: io(),
      paths: { globalPath: () => "/g/mcp.json", projectPath: (cwd) => `${cwd}/.pi/mcp.json` },
      knownCwds: () => [main],
      isProjectTrusted: () => true,
      scratchCwd: "/tmp/mcp-scratch",
      runner: async () => ({ stdout: "{}", code: 0 }),
    });
    mountMcpClientRoutes(app, { runtime, knownCwds: () => [main], networkGuard: async () => undefined });
  } else {
    // The pre-change shape: the synchronous guard on the request path.
    app.get("/api/mcp-client/effective", async (request, reply) => {
      const cwd = (request.query as { cwd?: string }).cwd;
      if (!isAllowedCwd(cwd, () => [main])) return reply.code(403).send({ error: "not-allowed" });
      return { scope: "project", cwd, servers: [], layers: [] };
    });
  }
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { app, base: `http://127.0.0.1:${port}` };
}

export type BurstResult = { p99Ms: number; healthMs: number[]; statuses: number[] };

/** Fire the 25-worktree burst; report event-loop delay and the `/api/health` latencies seen meanwhile. */
export async function burst(base: string, worktrees: string[]): Promise<BurstResult> {
  const hist = monitorEventLoopDelay({ resolution: 10 });
  hist.enable();
  const statuses: number[] = [];
  const healthMs: number[] = [];
  const requests = worktrees.map((wt) =>
    fetch(`${base}/api/mcp-client/effective?cwd=${encodeURIComponent(wt)}`).then(async (r) => {
      await r.arrayBuffer();
      statuses.push(r.status);
    }),
  );
  const all = Promise.all(requests).then(() => true);
  let done = false;
  void all.then(() => {
    done = true;
  });
  while (!done) {
    const t0 = performance.now();
    await fetch(`${base}/api/health`).then((r) => r.arrayBuffer());
    healthMs.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 50));
  }
  hist.disable();
  return { p99Ms: hist.percentile(99) / 1e6, healthMs, statuses };
}

export const p99 = (xs: number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] ?? 0;
};
