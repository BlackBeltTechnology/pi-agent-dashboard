// @vitest-environment node
/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Wall-clock bounds split from `kb-routes.test.ts` (which keeps the outcome assertions of both cases):
 *   - P1 — a pathological git (probe sleeps past the 200 ms budget) is rejected within 2.5 s.
 *   - P3 — a slow git clone does not stall the host event loop (`took < 200 ms`, `ticks >= 15`).
 * Both spawn a real `git` shim process, so they belong here, not in the blocking lane.
 * See change: harden-plugin-cwd-admission (P1, P3); migrate-budget-assertions (B-kbp-02, B-kbp-04).
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { recordTrust } from "@blackbelt-technology/pi-dashboard-kb";
import { restoreEnv } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-fixtures.js";
import { cleanupGitShims, makeGitShim, useGitPath } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { isAllowedCwd } from "../kb-routes.js";
import { buildApp, cleanup, makeFolder, makeRepoWithWorktree, pollStats, q, setSources } from "./helpers/kb-routes-harness.js";

afterEach(() => {
  for (const r of cleanup.splice(0)) rmSync(r, { recursive: true, force: true });
});

const savedGitEnv = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_SYSTEM };
beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_SYSTEM = "/dev/null";
});
afterAll(() => {
  cleanupGitShims();
  restoreEnv("GIT_CONFIG_GLOBAL", savedGitEnv.global);
  restoreEnv("GIT_CONFIG_SYSTEM", savedGitEnv.system);
});

describe("kb-routes wall-clock budgets", () => {
  // P1 — the guard resolves synchronously on a request path, so a pathological git must not block past the
  // documented 2 s ceiling. The shim sleeps LONGER than the 200 ms per-probe budget and then EXECUTES the real git.
  it.skipIf(process.platform === "win32")("P1: a pathological git is bounded and rejected, never admitted", async () => {
    const { main, worktree } = makeRepoWithWorktree();
    // Control: with a healthy git the worktree is admitted via its main repo.
    expect(isAllowedCwd(worktree, () => [main])).toBe(true);

    // Resolve the REAL git before the shim shadows it on PATH.
    const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const restore = useGitPath(makeGitShim(`sleep 0.3\nexec "${realGit}" "$@"`));
    try {
      const started = Date.now();
      const allowed = isAllowedCwd(worktree, () => [main]);
      const elapsed = Date.now() - started;
      expect(allowed).toBe(false);
      expect(elapsed).toBeLessThan(2_500);
    } finally {
      restore();
    }
  });

  it("P3 a slow git clone does not stall the host event loop", async () => {
    const cwd = makeFolder();
    const G = "https://93.184.216.34/o/r.git"; // public IP literal: passes the SSRF host check offline
    recordTrust({ kind: "git", ref: G });
    setSources(cwd, [{ kind: "git", ref: G }]);
    const shim = makeGitShim('case "$*" in *version*) echo "git version 2.50.1";; *) sleep 3; exit 1;; esac');
    const restore = useGitPath(shim);
    try {
      const { app } = buildApp([cwd]);
      await app.inject({ method: "POST", url: `/api/kb/reindex?cwd=${q(cwd)}` });
      let ticks = 0;
      const timer = setInterval(() => ticks++, 10);
      const t0 = Date.now();
      const s = await app.inject({ method: "GET", url: `/api/kb/stats?cwd=${q(cwd)}` });
      const took = Date.now() - t0;
      await new Promise((r) => setTimeout(r, 400));
      clearInterval(timer);
      expect(s.statusCode).toBe(200);
      expect(took).toBeLessThan(200);
      expect(ticks).toBeGreaterThanOrEqual(15); // a blocked loop would register ~0 ticks
      expect(s.json().indexing).toBe(true);
      await pollStats(app, cwd, (b) => b.indexing === false, 400);
      await app.close();
    } finally {
      restore();
    }
  }, 30_000);
});
