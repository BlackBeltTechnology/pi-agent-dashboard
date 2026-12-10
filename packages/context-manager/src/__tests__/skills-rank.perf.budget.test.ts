// Ranking latency budget (test-plan #P1): 200 queries against a synthetic 500-skill catalogue,
// snippets pre-cached; p95 <= 25 ms. Runs only with RUN_BUDGET_TESTS=1 (BUDGET_TEST_EXCLUDE).
// See change: add-context-manager-skill-search (task 2.5).
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { rank, type Skill } from "../skills/rank.js";

const WORDS = ["deploy", "release", "review", "browser", "docker", "kubernetes", "invoice", "sheet", "calendar", "mail", "debug", "profile", "refactor", "migrate", "tailwind", "react", "node", "schema", "audit", "backup"];
const word = (i: number): string => WORDS[i % WORDS.length] ?? "x";

const catalogue: Skill[] = Array.from({ length: 500 }, (_, i) => ({
  name: `skill-${i}-${word(i)}`,
  description: `${word(i)} ${word(i + 3)} ${word(i + 7)} helper for ${word(i + 11)} tasks number ${i}`,
  filePath: `/skills/${i}/SKILL.md`,
  body: Array.from({ length: 60 }, (_, j) => word(i + j)).join(" ").slice(0, 700),
}));

describe("rank latency budget (P1)", () => {
  it("p95 ranking time over 200 queries on 500 skills is <= 25 ms", () => {
    const times: number[] = [];
    for (let q = 0; q < 200; q++) {
      const query = `${word(q)} ${word(q + 5)} please handle the ${word(q + 9)} work`;
      const t0 = performance.now();
      rank(query, catalogue, 5);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    expect(p95).toBeLessThanOrEqual(25);
  });
});
