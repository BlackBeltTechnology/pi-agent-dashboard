/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed cases of `role-bindings.test.ts`: P2 — 1000 bindings across 3 projectors converge in < 5 s (the convergence
 * itself stays blocking there); P1 — a tmp+rename write reaches `onChange` well under 5 s (the tmp+rename trigger itself
 * stays covered by the blocking P3/X6 case). See change: migrate-budget-assertions (B-roles-01, B-roles-02).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { startRoleWatcher } from "../role-watcher.js";
import { A, fakeProjector, setup, wsetup } from "./helpers/role-bindings-harness.js";

describe("role bindings (budgets)", () => {
  it("P2 1000 bindings across 3 projectors converge", async () => {
    const s = setup();
    const e = s.make();
    const prs = ["a", "b", "c"].map((o) => fakeProjector(o));
    const proj = prs.map((x, i) => {
      const owner = ["a", "b", "c"][i]!;
      return { ...x, owner };
    });
    for (const x of proj) {
      x.p.acceptsField = () => true;
      e.service.registerProjector(x.p);
    }
    await e.idle();
    let n = 0;
    for (const x of proj) {
      const entries = [];
      for (let i = 0; i < 333 + (x.owner === "a" ? 1 : 0); i++) {
        x.target[`f${i}`] = A;
        entries.push({ field: `f${i}`, ref: "@fast", projected: A });
        n++;
      }
      e.service.replaceBindings(x.owner, entries);
    }
    expect(n).toBe(1000);
    s.roles.fast = "openai/gpt-5-mini";
    const t0 = Date.now();
    await e.runPass("change");
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(proj.every((x) => Object.values(x.target).every((v) => v.id === "gpt-5-mini"))).toBe(true);
  });

  it("P1 latency: tmp+rename write reaches onChange well under 5s", async () => {
    const w = wsetup();
    let t1 = 0;
    const done = new Promise<void>((r) => {
      const watcher = startRoleWatcher({
        dir: w.dir,
        readRoles: w.read,
        onChange: () => {
          t1 = Date.now();
          watcher.close();
          r();
        },
      });
    });
    const t0 = Date.now();
    fs.writeFileSync(`${w.file}.tmp`, JSON.stringify({ roles: { fast: "a/Z" } }));
    fs.renameSync(`${w.file}.tmp`, w.file);
    await done;
    expect(t1 - t0).toBeLessThan(5000);
  });
});
