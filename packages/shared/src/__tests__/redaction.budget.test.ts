/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * ReDoS guard of `redactSecrets`: 1 MB adversarial inputs redact < 200 ms. ReDoS-only cases (no result
 * asserted), moved whole from `redaction.test.ts`.
 *
 * See change: migrate-budget-assertions (B-shared-18, B-shared-19, B-shared-20).
 */
import { describe, expect, it } from "vitest";
import { redactSecrets } from "../redaction.js";

describe("linear time on adversarial input", () => {
  const MB = 1_000_000;
  const timed = (input: string): number => {
    const t0 = performance.now();
    redactSecrets(input);
    return performance.now() - t0;
  };
  it("1 MB of unclosed BEGIN headers redacts < 200 ms", () => {
    const input = "-----BEGIN RSA PRIVATE KEY-----\n".repeat(Math.ceil(MB / 32));
    expect(timed(input)).toBeLessThan(200);
  });
  it("1 MB of BEGIN-without-KEY headers redacts < 200 ms", () => {
    expect(timed("-----BEGIN A B C ".repeat(Math.ceil(MB / 17)))).toBeLessThan(200);
  });
  it.each([
    ["env-style underscore run", "A_".repeat(MB / 2)],
    ["JWT-like run", "eyJ_".repeat(MB / 4)],
    ["URL-scheme run", "a.".repeat(MB / 2)],
    ["scheme with userinfo, no @", "http://u:".repeat(MB / 9)],
    ["key= with no value", "password=".repeat(MB / 9)],
    ["spaces", " ".repeat(MB)],
  ])("%s redacts < 200 ms", (_n, input) => {
    expect(timed(input)).toBeLessThan(200);
  });
});
