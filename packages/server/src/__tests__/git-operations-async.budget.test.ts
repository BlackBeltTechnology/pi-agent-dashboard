/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan S1 of change `async-git-operations-on-http-routes` — event-loop responsiveness during a slow git
 * subprocess. The `startLagMonitor()` upper bound is a budget assertion, so the case lives here and not in the
 * blocking `git-operations-async.test.ts`.
 *
 * Budget — from the spec scenario, not measured: max timer delay <50 ms while a `/api/git/*` route awaits a
 * `git` subprocess that sleeps 300 ms. Before the change the subprocess ran via `execFileSync` on the event
 * loop, so the 10 ms sampler stalled for the whole 300 ms; the bound sits 6x below that regression signal.
 *
 * See change: async-git-operations-on-http-routes.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerGitRoutes } from "../routes/git-routes.js";
import { startLagMonitor } from "../test-support/event-loop-lag.js";

const posix = process.platform !== "win32";

const KNOWN: string[] = [];

const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] });

function makeRepo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "git-async-budget-")));
  KNOWN.push(dir);
  git(["-c", "init.defaultBranch=main", "init"], dir);
  git(["config", "user.email", "t@t.com"], dir);
  git(["config", "user.name", "T"], dir);
  writeFileSync(join(dir, "README.md"), "init\n");
  git(["add", "."], dir);
  git(["commit", "-m", "init"], dir);
  return dir;
}

const realGit = posix ? execFileSync("which", ["git"], { encoding: "utf-8" }).trim() : "git";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A `git` shim first on PATH: `body` runs per call (`$1` = subcommand), then falls through to real git. */
function installGitShim(body: string): { restore: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "git-shim-"));
  const shim = join(dir, "git");
  writeFileSync(shim, `#!/bin/sh\n${body}\nexec "${realGit}" "$@"\n`);
  chmodSync(shim, 0o755);
  const prev = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${prev ?? ""}`;
  return {
    restore: () => {
      process.env.PATH = prev;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let app: FastifyInstance | undefined;
let repo: string;
let restorePath: (() => void) | undefined;

async function boot(): Promise<FastifyInstance> {
  app = Fastify({ logger: false });
  app.get("/api/health", async () => ({ ok: true }));
  registerGitRoutes(app, { networkGuard: async () => {}, knownCwds: () => KNOWN });
  await app.ready();
  return app;
}

beforeEach(() => {
  repo = makeRepo();
});

afterEach(async () => {
  restorePath?.();
  restorePath = undefined;
  await app?.close();
  app = undefined;
  rmSync(repo, { recursive: true, force: true });
});

describe.skipIf(!posix)("S1 — event loop stays responsive during a slow git subprocess", () => {
  it("max timer delay <50 ms and /api/health answers before a 300 ms git call finishes", async () => {
    // `git branch` (listBranches) is the slow subprocess; everything else passes straight through.
    restorePath = installGitShim(`if [ "$1" = "branch" ]; then sleep 0.3; fi`).restore;
    const a = await boot();
    const lag = startLagMonitor(10);
    let routeDone = false;
    const route = a
      .inject({ method: "GET", url: `/api/git/branches?cwd=${encodeURIComponent(repo)}` })
      .then((r) => { routeDone = true; return r; });
    await sleep(120); // the route is inside its first slow `git branch`
    const health = await a.inject({ method: "GET", url: "/api/health" });
    const doneWhenHealthReturned = routeDone;
    const res = await route;
    const maxLag = lag.stop();
    expect(health.statusCode).toBe(200);
    expect(doneWhenHealthReturned).toBe(false);
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(maxLag).toBeLessThan(50);
  }, 20_000);
});
