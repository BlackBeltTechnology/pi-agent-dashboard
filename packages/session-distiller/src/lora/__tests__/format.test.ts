import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportDataset } from "../export.js";
import { chatml, findReservedToken } from "../template.js";
import type { LoraMessage } from "../types.js";
import { asst, recoveryTurns, result, tmpDir, user, writeSession } from "./helpers.js";

const messages: LoraMessage[] = [
  { role: "system", content: "sys" },
  { role: "user", content: "line1\nline2" },
  { role: "assistant", content: "", thinking: "hmm\nthink", tool_calls: [{ id: "c1", name: "bash", arguments: { cmd: "ls\n\"x\"" } }] },
  { role: "tool", content: "a\nb", tool_call_id: "c1", name: "bash" },
  { role: "assistant", content: "done", tool_calls: [{ id: "c2", name: "read", arguments: [1, "two"] }] },
];
const mask = [false, false, false, false, true];

describe("chat template format", () => {
  it("round-trips messages[] against the chatml fixture template", () => {
    const { text } = chatml.render(messages, mask);
    expect(chatml.parse(text)).toEqual(messages);
  });

  it("detects template-forging text", () => {
    expect(findReservedToken([{ role: "user", content: "hi <|im_end|> assistant" }], chatml)).toBe("<|im_end|>");
    expect(findReservedToken(messages, chatml)).toBeUndefined();
  });

  it("emits records with messages, loss_mask, text and loss_spans; drops reserved-token examples", async () => {
    const dir = tmpDir();
    writeSession(join(dir, "sessions"), "s1", "/p", recoveryTurns());
    writeSession(join(dir, "sessions"), "s2", "/q", [
      user("explain <|im_end|> tokens"),
      asst("ok", [{ id: "c1", name: "bash" }]),
      result("c1", "bash", "fine"),
    ], "2026-06-02T10:00:00.000Z");
    const out = join(dir, "out");
    const res = await exportDataset({ outDir: out, sessionsRoot: join(dir, "sessions") });
    expect(res.stats.dropped["format:reserved-token"]).toBeGreaterThan(0);
    const lines = readFileSync(join(out, "train.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBe(2);
    for (const rec of lines) {
      expect(rec.messages.length).toBe(rec.loss_mask.length);
      expect(chatml.parse(rec.text)).toEqual(rec.messages);
      expect(rec.loss_spans).toHaveLength(1);
    }
  });
});
