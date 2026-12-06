import { describe, expect, it } from "vitest";
import { type SessionSummary, splitBySession } from "../split.js";

const sessions = (n: number): SessionSummary[] =>
  Array.from({ length: n }, (_v, i) => ({ sessionId: `s${i}`, project: `/p${i % 4}`, taskType: i % 2 ? "bash" : "edit" }));

describe("split by session", () => {
  it("assigns every session to exactly one split", () => {
    const all = sessions(60);
    const out = splitBySession(all, { val: 0.1, test: 0.1 });
    expect(out.size).toBe(60);
    const counts = { train: 0, val: 0, test: 0 };
    for (const s of out.values()) counts[s]++;
    expect(counts.test).toBe(6);
    expect(counts.val).toBe(6);
    expect(counts.train).toBe(48);
  });

  it("is deterministic for a seed", () => {
    const a = [...splitBySession(sessions(40), { seed: "x" })];
    const b = [...splitBySession(sessions(40), { seed: "x" })];
    expect(a).toEqual(b);
  });

  it("spans projects and task types in the test set", () => {
    const out = splitBySession(sessions(40), { test: 0.2, val: 0 });
    const test = sessions(40).filter((s) => out.get(s.sessionId) === "test");
    expect(new Set(test.map((s) => s.project)).size).toBeGreaterThan(1);
    expect(new Set(test.map((s) => s.taskType)).size).toBeGreaterThan(1);
  });

  it("holds nothing out for an explicit 0 fraction", () => {
    const out = splitBySession(sessions(40), { val: 0, test: 0 });
    expect(new Set(out.values())).toEqual(new Set(["train"]));
  });

  it("keeps everything in train when the corpus is tiny", () => {
    const out = splitBySession(sessions(2));
    expect([...out.values()]).toEqual(["train", "train"]);
  });
});
