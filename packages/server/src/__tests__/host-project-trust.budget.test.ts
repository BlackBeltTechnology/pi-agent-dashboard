/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #X2/#P2 — with the trust lock held every server-side decision returns within 250 ms (spec `pi-trust-mirror`).
 * Timed copy of the case in `host-project-trust.test.ts`, which keeps the undecided outcome without the bound.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadHostProjectTrustService } from "../pi/host-project-trust.js";

describe("pi 1.5 order against the real installed pi (#X2 #P2) — latency", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-host-trust15-")));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("#X2/#P2 trust lock held: a no-resources folder is undecided, each decide ≤ 250 ms", async () => {
    const agent = path.join(tmp, "agent");
    const proj = path.join(tmp, "plain");
    fs.mkdirSync(agent);
    fs.mkdirSync(proj);
    fs.writeFileSync(path.join(agent, "trust.json"), "{}");
    // proper-lockfile's lock is a directory at `<trust.json>.lock` (fresh mtime = held).
    fs.mkdirSync(path.join(agent, "trust.json.lock"));
    const svc = await loadHostProjectTrustService(agent);
    let max = 0;
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      let out: unknown = "unset";
      expect(() => {
        out = svc.decide(proj);
      }).not.toThrow();
      max = Math.max(max, performance.now() - t0);
      expect(out).toBeUndefined();
    }
    expect(svc.isProjectTrusted(proj)).toBe(false);
    expect(svc.projectTrustSource(proj)).toBeUndefined();
    expect(max).toBeLessThanOrEqual(250);
  }, 20_000);
});
