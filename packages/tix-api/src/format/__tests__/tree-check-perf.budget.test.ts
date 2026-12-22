import { expect, it } from "vitest";
import { check, errors, ref, regenerateAll, rules } from "./helpers/fixture.js";
import { changedTickets, syntheticTree } from "./helpers/synthetic.js";

const BUDGET_MS = 60_000;
const timed = <T>(run: () => T): [T, number] => {
  const start = performance.now();
  return [run(), performance.now() - start];
};

it("checks 6,320 tickets within 60 s, with and without a base (P11, P12)", { timeout: 600_000 }, () => {
  const files = syntheticTree();
  const [found, ms] = timed(() => check(files));
  expect(found).toEqual([]);
  expect(ms).toBeLessThanOrEqual(BUDGET_MS);
  const head = regenerateAll(changedTickets(files, 10));
  const base = ref(files);
  const [landed, withBase] = timed(() => check(head, { base }));
  expect(errors(landed)).toEqual([]);
  expect(rules(landed)).toEqual([]);
  expect(withBase).toBeLessThanOrEqual(BUDGET_MS);
  console.info(`tree check: ${Math.round(ms)} ms, with a base: ${Math.round(withBase)} ms`);
});
