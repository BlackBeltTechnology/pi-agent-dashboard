import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportDataset } from "../export.js";
import { residualSecrets, scrubMessages, scrubText, secretScan } from "../scrub.js";
import { asst, result, tmpDir, user, writeSession } from "./helpers.js";

const SECRET = "sk-ABCDEF1234567890abcdef";

const turns = () => [
  user(`deploy with key ${SECRET} please`),
  asst("ok", [{ id: "c1", name: "bash", args: { cmd: `curl -H 'Authorization: Bearer ${SECRET}' https://x` } }]),
  result("c1", "bash", `done token=${SECRET}`),
];

function allOutput(outDir: string): string {
  return ["train", "val", "test", "golden"].map((n) => readFileSync(join(outDir, `${n}.jsonl`), "utf-8")).join("");
}

describe("scrub integration", () => {
  it("redacts a planted secret everywhere before it reaches the dataset", async () => {
    const dir = tmpDir();
    writeSession(join(dir, "sessions"), "s1", "/p", turns());
    const out = join(dir, "out");
    const res = await exportDataset({ outDir: out, sessionsRoot: join(dir, "sessions") });
    expect(res.stats.examples.train).toBeGreaterThan(0);
    expect(allOutput(out)).not.toContain(SECRET);
    expect(allOutput(out)).toContain("[REDACTED:");
  });

  it("drops (and counts) an example when a secret survives scrubbing", async () => {
    const dir = tmpDir();
    writeSession(join(dir, "sessions"), "s1", "/p", turns());
    const out = join(dir, "out");
    const res = await exportDataset({ outDir: out, sessionsRoot: join(dir, "sessions"), scrub: (s) => s });
    expect(res.stats.examples.train + res.stats.examples.val + res.stats.examples.test).toBe(0);
    expect(res.stats.dropped["scrub:residual-secret"]).toBeGreaterThan(0);
    expect(allOutput(out)).not.toContain(SECRET);
  });

  it("scrubs tool-call arguments and scan finds nothing afterwards", () => {
    const msgs = scrubMessages([{ role: "assistant", content: "x", tool_calls: [{ id: "1", name: "bash", arguments: { cmd: `echo ${SECRET}` } }] }], scrubText);
    expect(JSON.stringify(msgs)).not.toContain(SECRET);
    expect(residualSecrets(msgs, secretScan)).toEqual([]);
    expect(secretScan(`key ${SECRET}`)).toContain("sk-key");
  });
});
