import { expect, it } from "vitest";
import { matchThemes } from "../index.js";

const KIB = 1024;
/**
 * Fastest of ten samples per text, the texts interleaved: runner noise only ever adds time,
 * and samples taken one text after the other let it hit a single size.
 */
function fastest(texts: string[], run: (text: string) => void): number[] {
  const best = texts.map(() => Infinity);
  for (let sample = 0; sample < 10; sample++) {
    texts.forEach((text, i) => {
      const start = performance.now();
      for (let n = 0; n < 100; n++) run(text);
      best[i] = Math.min(best[i], performance.now() - start);
    });
  }
  return best;
}
const themes = (pattern: string) => [{ theme: "t", pattern }];

it("matches in linear time (P8)", () => {
  for (const pattern of [Array.from({ length: 32 }, (_, i) => `${"a".repeat(1 + (i % 4))}b`).join("|"), "(a+)+$"]) {
    const texts = [8, 16, 32, 64].map((size) => "a".repeat(size * KIB - 1));
    for (const text of texts) expect(matchThemes(text, themes(pattern))).toEqual([]);
    const times = fastest(texts, (text) => matchThemes(text, themes(pattern)));
    for (let i = 1; i < times.length; i++) expect(times[i] / times[i - 1]).toBeLessThanOrEqual(3);
  }
});

it("reads no more than its window (P9)", () => {
  const texts = [64 * KIB, 8 * KIB * KIB].map((size) => "word ".repeat(size / 5));
  const [small, large] = fastest(texts, (text) => matchThemes(text, themes("absent")));
  expect(large).toBeLessThanOrEqual(2 * small);
});
