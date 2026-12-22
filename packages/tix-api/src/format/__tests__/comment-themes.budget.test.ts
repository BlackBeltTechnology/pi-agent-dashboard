import { expect, it } from "vitest";
import { matchThemes } from "../index.js";

const KIB = 1024;
/** Median of five runs, each long enough to measure. */
function median(run: () => void): number {
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now();
    for (let i = 0; i < 20; i++) run();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[2];
}
const themes = (pattern: string) => [{ theme: "t", pattern }];

it("matches in linear time (P8)", () => {
  for (const pattern of [Array.from({ length: 32 }, (_, i) => `${"a".repeat(1 + (i % 4))}b`).join("|"), "(a+)+$"]) {
    const times = [8, 16, 32, 64].map((size) => {
      const text = "a".repeat(size * KIB - 1);
      return median(() => expect(matchThemes(text, themes(pattern))).toEqual([]));
    });
    for (let i = 1; i < times.length; i++) expect(times[i] / Math.max(times[i - 1], 0.5)).toBeLessThanOrEqual(3);
  }
});

it("reads no more than its window (P9)", () => {
  const [small, large] = [64 * KIB, 8 * KIB * KIB].map((size) => {
    const text = "word ".repeat(size / 5);
    return median(() => matchThemes(text, themes("absent")));
  });
  expect(large).toBeLessThanOrEqual(2 * Math.max(small, 1));
});
