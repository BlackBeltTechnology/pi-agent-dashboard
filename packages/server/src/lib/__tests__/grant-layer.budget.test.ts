/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * 9d.1 — 1000 hot-path reads with 50 grants stay under 1000 ms (the timed copy; `grant-layer.test.ts` keeps the
 * zero-realpath count). 9d.2 — 200 cold misses with 50 grants stay under 50 ms each.
 *
 * Split from `grant-layer.test.ts`. See change: migrate-budget-assertions (add-access-grants-and-review).
 */
import * as fs from "node:fs";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __resetAccessGrants, grantedSubjects, recordGrant } from "../../access/access-grants.js";
import { isGrantAdmitted, within } from "../path-containment.js";

let root: string;

function mkdir(...segs: string[]): string {
  const p = path.join(root, ...segs);
  mkdirSync(p, { recursive: true });
  return p;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "grant-layer-"));
  process.env.PI_ACCESS_GRANTS_STORE = path.join(root, "store", "access-grants.json");
  __resetAccessGrants();
});

afterEach(() => {
  delete process.env.PI_ACCESS_GRANTS_STORE;
  __resetAccessGrants();
  rmSync(root, { recursive: true, force: true });
});

describe("9d.1 / 9d.2 cost of the grant check", () => {
  it("9d.1 1000 hot-path reads with 50 grants stay fast", async () => {
    const granted = mkdir("hot");
    for (let i = 0; i < 50; i += 1) recordGrant({ subject: mkdir("grants", `g${i}`), now: i });
    const inside = path.join(granted, "f.txt");
    writeFileSync(inside, "x", "utf8");

    const start = performance.now();
    for (let i = 0; i < 1000; i += 1) {
      // Layer ① admits without any grant consult, exactly as today.
      if (!within(inside, granted)) await isGrantAdmitted(inside, grantedSubjects());
    }
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(1000);
  });

  it("9d.2 200 cold misses with 50 grants stay bounded", async () => {
    for (let i = 0; i < 50; i += 1) recordGrant({ subject: mkdir("grants", `g${i}`), now: i });
    const subjects = grantedSubjects();
    const start = performance.now();
    for (let i = 0; i < 200; i += 1) {
      await isGrantAdmitted(path.join(root, "miss", `m${i}`), subjects);
    }
    const perMiss = (performance.now() - start) / 200;
    expect(perMiss).toBeLessThan(50);
  });
});
