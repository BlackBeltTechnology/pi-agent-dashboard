/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #P1, #P2 — a ping during a slow worktree create / from-pr answers in < 200 ms (event loop not blocked).
 * Moved from `git-worktree-add-routes.test.ts`; the "ping resolves before the create finishes" outcome stays blocking there.
 * Rig shared via `helpers/git-worktree-add-routes-kit.ts`. Spawns `git` via `execSync` only (outside the
 * real-process predicate, design D10).
 * See change: migrate-budget-assertions.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWorktreeAddRoutesKit, sleep } from "./helpers/git-worktree-add-routes-kit.js";

const kit = createWorktreeAddRoutesKit();
const { events, makeApp, repo, slowCreate, slowFromPr, createReq } = kit;

describe("async worktree routes — responsiveness budget", () => {
  beforeEach(kit.reset);
  afterEach(kit.cleanup);

  it("P1: POST /api/git/worktree does not block the event loop", async () => {
    const app = await makeApp();
    const r = repo();
    slowCreate(1500);
    const created = createReq(app, r, "p1");
    await sleep(100);
    const t0 = Date.now();
    const pong = await app.inject({ method: "GET", url: "/ping" });
    const ms = Date.now() - t0;
    expect(pong.statusCode).toBe(200);
    expect(events, "ping must resolve before the create").not.toContain("create-done");
    expect(ms).toBeLessThan(200);
    expect((await created).json().success).toBe(true);
  });

  it("P2: POST /api/git/worktree/from-pr does not block the event loop", async () => {
    const app = await makeApp();
    const r = repo();
    slowFromPr(r);
    const created = app.inject({ method: "POST", url: "/api/git/worktree/from-pr", payload: { cwd: r, prNumber: 7 } });
    await sleep(150);
    const t0 = Date.now();
    const pong = await app.inject({ method: "GET", url: "/ping" });
    const ms = Date.now() - t0;
    expect(pong.statusCode).toBe(200);
    expect(events).not.toContain("create-done");
    expect(ms).toBeLessThan(200);
    expect((await created).json().success).toBe(true);
  });
});
