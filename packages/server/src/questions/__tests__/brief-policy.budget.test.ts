/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * The prompt builder caps question, options and sub-questions before redacting: the hostile input is
 * processed in < 1 s. The blocking copy in `brief-policy.test.ts` keeps the size cap without the bound.
 *
 * Split from `brief-policy.test.ts`. See change: migrate-budget-assertions (add-pending-question-stack).
 */
import { describe, expect, it } from "vitest";
import { buildBriefPrompt } from "../brief-prompt.js";

describe("buildBriefPrompt — hostile input", () => {
  it("caps question, options and sub-questions before redacting (bounded prompt), < 1000 ms", () => {
    const huge = "-----BEGIN PRIVATE KEY-----".repeat(4_000);
    const t0 = performance.now();
    const { user } = buildBriefPrompt({
      question: huge,
      type: "batch",
      options: Array.from({ length: 500 }, () => huge),
      subQuestions: Array.from({ length: 200 }, () => ({ method: "select", title: huge, message: huge, options: [huge] })) as never,
      message: huge,
      snapshot: { toolCalls: [], redactionVersion: 1, assistantText: "t" },
    });
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(user.length).toBeLessThan(150_000);
  });
});
