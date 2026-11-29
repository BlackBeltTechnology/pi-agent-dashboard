// ReDoS guard for the D8 screen (task 9.1 audit): adversarial 10–40 KB inputs
// screen in linear time. Timing → nightly budget lane (RUN_BUDGET_TESTS=1).
// See change: add-self-improvement-memory.
import { describe, expect, it } from "vitest";
import { screenText } from "../core/screen.js";

const ms = (fn: () => unknown): number => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe("screen is linear", () => {
  it("a 10 KB KEYKEY… field and 40 KB of one letter screen in < 200 ms", () => {
    expect(ms(() => screenText("KEY".repeat(3400), {}))).toBeLessThan(200);
    expect(ms(() => screenText("a".repeat(40_000), {}))).toBeLessThan(200);
  });
});
