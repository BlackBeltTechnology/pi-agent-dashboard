import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportDataset } from "../export.js";
import { asst, result, tmpDir, user, writeSession } from "./helpers.js";

const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet", "kilo", "lima", "mike", "november", "oscar", "papa"];
const turnsFor = (i: number, tool = "bash") => [
  user(`please investigate ${words[i]} subsystem number ${i} and summarise the ${words[(i + 5) % 16]} findings for the ${words[(i + 9) % 16]} review`),
  asst(`checking ${words[i]}`, [{ id: `c${i}`, name: tool, args: { target: words[i] } }]),
  result(`c${i}`, tool, `${words[i]} looks fine in ${words[(i + 3) % 16]}`),
];

const read = (out: string, name: string) =>
  readFileSync(join(out, `${name}.jsonl`), "utf-8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

async function run(extra: Record<string, unknown> = {}) {
  const dir = tmpDir();
  for (let i = 0; i < 16; i++) {
    writeSession(join(dir, "sessions"), `s${i}`, `/proj${i % 4}`, turnsFor(i, i % 2 ? "read" : "bash"), `2026-06-${String(10 + i).padStart(2, "0")}T10:00:00.000Z`, i < 8 ? "m1" : "m2");
  }
  const out = join(dir, "out");
  const res = await exportDataset({ outDir: out, sessionsRoot: join(dir, "sessions"), split: { val: 0.15, test: 0.15 }, ...extra });
  return { out, res };
}

describe("export pipeline", () => {
  it("puts every session in exactly one split and writes stats + golden", async () => {
    const { out, res } = await run({ goldenSize: 3 });
    const seen = new Map<string, string>();
    for (const split of ["train", "val", "test"]) {
      for (const rec of read(out, split)) {
        expect(seen.get(rec.sessionId) ?? split).toBe(split);
        seen.set(rec.sessionId, split);
      }
    }
    expect(res.stats.sessions.test).toBeGreaterThan(0);
    expect(read(out, "golden").length).toBeLessThanOrEqual(3);
    expect(read(out, "golden").length).toBeGreaterThan(0);
    const stats = JSON.parse(readFileSync(join(out, "stats.json"), "utf-8"));
    expect(stats).toMatchObject({ template: "chatml", scanned: { sessions: 16 } });
    expect(stats.examples.train + stats.examples.val + stats.examples.test).toBe(16);
    expect(stats.taskTypes).toEqual({ bash: 8, read: 8 });
    expect(stats.successLabels.clean).toBe(16);
    expect(Object.keys(stats.lengthHistogram)[0]).toBe("<=512");
    expect(stats.dedup.ratio).toBe(0);
  });

  it("is deterministic across runs", async () => {
    const a = await run();
    const b = await run();
    expect(read(a.out, "train")).toEqual(read(b.out, "train"));
    expect(a.res.stats).toEqual(b.res.stats);
  });

  it("honours scope filters (project, model, date range)", async () => {
    expect((await run({ scope: { projects: ["/proj1"] } })).res.stats.scanned.sessions).toBe(4);
    expect((await run({ scope: { models: ["m2"] } })).res.stats.scanned.sessions).toBe(8);
    expect((await run({ scope: { since: "2026-06-20T00:00:00Z" } })).res.stats.scanned.sessions).toBe(6);
  });

  it("applies mixture caps and quality threshold", async () => {
    expect((await run({ mixture: { perTaskType: 3 } })).res.stats.dropped["mixture:task-type"]).toBe(10);
    expect((await run({ mixture: { perTool: 2 } })).res.stats.dropped["mixture:tool"]).toBe(12);
    expect((await run({ minScore: 5 })).res.stats.dropped["episode:low-score"]).toBe(16);
  });

  it("drops examples whose target exceeds the context length instead of truncating", async () => {
    const { res } = await run({ contextTokens: 10 });
    expect(res.stats.dropped["example:target-too-long"]).toBe(16);
    expect(res.stats.examples.train + res.stats.examples.val + res.stats.examples.test).toBe(0);
  });
});
