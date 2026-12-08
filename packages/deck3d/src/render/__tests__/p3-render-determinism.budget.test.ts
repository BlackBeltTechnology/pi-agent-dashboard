/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P3 (task 10.50) — three in-process renders of the same `deck.json` are byte-identical and each under 5 s.
 * The blocking `p3-render-determinism.test.ts` keeps the byte-identity assertions without the timing.
 * See change: migrate-budget-assertions (M-deck3d-01).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DeckIR } from "../../ir/types.js";
import { ensureRuntime, renderDeck } from "../index.js";

const IR = JSON.parse(readFileSync(new URL("../../../fixtures/strategy-lab.json", import.meta.url), "utf8")) as DeckIR;

describe("P3 render is deterministic and fast", () => {
  it("three renders are byte-identical and each under 5 s", async () => {
    const runtime = await ensureRuntime();
    const htmls: string[] = [];
    const durations: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      htmls.push(renderDeck(IR, { runtime }));
      durations.push(performance.now() - start);
    }
    expect(htmls[0]).toBe(htmls[1]);
    expect(htmls[1]).toBe(htmls[2]);
    for (const [i, ms] of durations.entries()) expect(ms, `render ${i}`).toBeLessThan(5000);
  }, 60_000);
});
