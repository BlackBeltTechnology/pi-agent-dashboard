/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — added latency of an in-root decision stays under 1 ms at p95 (openspec/specs/path-containment-guard/spec.md).
 * The `{ allow: true }` outcome stays covered by the in-root cases of `decide.test.ts`.
 * See change: migrate-budget-assertions (B-pcg-01).
 */
import { afterEach, describe, expect, it } from "vitest";
import { decideGuard } from "../decide.js";
import { cfgOf, type TmpTree, tmpTree } from "./helpers.js";

describe("decideGuard — latency (P1)", () => {
  let t: TmpTree | undefined;
  afterEach(() => t?.cleanup());

  it("P1 in-root decisions: p95 < 1 ms after warm-up", () => {
    t = tmpTree();
    t.dir("repo");
    for (let i = 0; i < 20; i++) t.file(`repo/f${i}.ts`);
    const cfg = cfgOf([t.p("repo")]);
    decideGuard("read", { path: t.p("repo", "f0.ts") }, t.real, cfg);
    const samples: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = performance.now();
      const r = decideGuard("read", { path: t.p("repo", `f${i % 20}.ts`) }, t.real, cfg);
      samples.push(performance.now() - s);
      expect(r).toEqual({ allow: true });
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(1);
  });
});
