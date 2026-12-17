/**
 * Shared fixture helpers for the kb-plugin route tests: a temp KB folder, a real git repo + linked worktree,
 * a Fastify app with the KB routes mounted, and a `/api/kb/stats` poller. Used by `kb-routes.test.ts` and
 * `kb-routes.budget.test.ts`. The git `PATH` shim itself is the shared `pi-dashboard-shared/test-support/git-shim.js`.
 * Each consumer drains `cleanup` (temp dirs this module created) from its own `afterEach`.
 * See change: migrate-budget-assertions.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { KbJobRegistry } from "../../job-registry.js";
import { mountKbRoutes } from "../../kb-routes.js";

/** Temp paths created by the helpers below; the consumer removes them in `afterEach`. */
export const cleanup: string[] = [];

export const q = (cwd: string) => encodeURIComponent(cwd);

/** A temp folder with a docs/ tree + a knowledge_base.json pointing at it. */
export function makeFolder(opts: { withConfig?: boolean; extraConfig?: Record<string, unknown> } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "kb-plugin-"));
  cleanup.push(root);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "a.md"), "# Alpha\n\nSome alpha content about widgets.\n");
  writeFileSync(join(root, "docs", "b.md"), "# Beta\n\nSome beta content about gadgets.\n");
  if (opts.withConfig !== false) {
    mkdirSync(join(root, ".pi", "dashboard"), { recursive: true });
    writeFileSync(
      join(root, ".pi", "dashboard", "knowledge_base.json"),
      JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], ...opts.extraConfig }, null, 2),
    );
  }
  return root;
}

export function setSources(cwd: string, sources: Array<Record<string, unknown>>): void {
  mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources }, null, 2));
}

export function git(cwd: string, args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=T", ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** A real git repo (canonicalized main path) plus one linked worktree. */
export function makeRepoWithWorktree(): { main: string; worktree: string } {
  const main = realpathSync(mkdtempSync(join(tmpdir(), "kb-main-")));
  cleanup.push(main);
  git(main, ["-c", "init.defaultBranch=main", "init"]);
  git(main, ["commit", "--allow-empty", "-m", "init"]);
  const worktree = join(realpathSync(tmpdir()), `kb-wt-${process.pid}-${Math.random().toString(36).slice(2)}`);
  cleanup.push(worktree);
  git(main, ["worktree", "add", "-b", "wt", worktree]);
  return { main, worktree };
}

export function buildApp(knownCwds: string[]): { app: FastifyInstance; registry: KbJobRegistry } {
  const app = Fastify();
  const registry = new KbJobRegistry();
  mountKbRoutes(app, { knownCwds: () => knownCwds, registry });
  return { app, registry };
}

/**
 * Poll GET /stats until `pred` holds (reindex is now non-blocking / 202). Liveness ceiling, not a
 * budget: 160 × 25 ms = 4 s, inside the default 5 s test timeout. The old 1.5 s ceiling flaked
 * on loaded CI runners ("stats never settled", develop CI 15 Dec) mid worker-thread reindex.
 */
export async function pollStats(
  app: FastifyInstance,
  cwd: string,
  pred: (b: { indexing: boolean; chunks: number; jobStatus: string; lastError?: string }) => boolean,
  tries = 160,
): Promise<{ indexing: boolean; chunks: number; jobStatus: string; lastError?: string }> {
  for (let i = 0; i < tries; i++) {
    const s = await app.inject({ method: "GET", url: `/api/kb/stats?cwd=${encodeURIComponent(cwd)}` });
    const body = s.json();
    if (pred(body)) return body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("stats never settled");
}
