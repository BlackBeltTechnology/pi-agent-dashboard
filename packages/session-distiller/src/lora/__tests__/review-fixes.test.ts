import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Deduper } from "../dedup.js";
import { buildExamples } from "../examples.js";
import { exportDataset } from "../export.js";
import { assessEpisode, hasRecovery } from "../quality.js";
import { residualSecrets, scrubMessages, scrubText, secretScan } from "../scrub.js";
import { splitBySession } from "../split.js";
import { StatsAccumulator } from "../stats.js";
import type { LoraExample } from "../types.js";
import { asst, episode, result, tmpDir, user, writeSession } from "./helpers.js";

const SECRET = "sk-ABCDEF1234567890abcdef";
const ctx = { sessionId: "s1", project: "/p", episode: 0, systemPrompt: "sys", contextTokens: 10_000, thinkingCapChars: 10, toolResultCapChars: 100 };
const sessionsIn = (dir: string) => join(dir, "sessions");
const trainLines = (out: string) => readFileSync(join(out, "train.jsonl"), "utf-8");

describe("review fixes", () => {
  it("keeps the target's thinking whole (cap applies to context only)", () => {
    const long = "t".repeat(50);
    const turns = [user("go"), asst("a", [{ id: "c1", name: "bash" }], long), result("c1", "bash", "ok"), asst("b", [{ id: "c2", name: "bash" }], long), result("c2", "bash", "ok")];
    const { examples } = buildExamples(assessEpisode(episode(turns)), ctx);
    const last = examples[examples.length - 1];
    expect(last.messages[last.messages.length - 1].thinking).toBe(long);
    expect(last.messages.find((m) => m.role === "assistant" && m !== last.messages[last.messages.length - 1])?.thinking).toContain("[truncated]");
  });

  it("near-dedup does not collapse examples that differ only in a long target suffix", async () => {
    const prefix = "word ".repeat(3000);
    const d = new Deduper();
    await d.accept(`${prefix}\n---\nfirst target about apples and oranges ${"alpha beta gamma ".repeat(200)}`);
    expect(await d.accept(`${prefix}\n---\nsecond target concerning databases and networks ${"delta epsilon zeta ".repeat(200)}`)).toBe("kept");
  });

  it("scrubs secrets in object keys and keeps colliding arguments", () => {
    const msgs = scrubMessages([{ role: "assistant", content: "x", tool_calls: [{ id: "1", name: "t", arguments: { [SECRET]: "a", [`${SECRET}`.replace("ABCDEF", "ABCDEG")]: "b" } }] }], scrubText);
    expect(JSON.stringify(msgs)).not.toContain("sk-ABCDE");
    expect(Object.keys(msgs[0].tool_calls?.[0].arguments as object)).toHaveLength(2);
    expect(residualSecrets([{ role: "assistant", content: "x", tool_calls: [{ id: "1", name: "t", arguments: { [SECRET]: 1 } }] }], secretScan)).toContain("sk-key");
  });

  it("scrubs secrets in project metadata and drops when one survives", async () => {
    const dir = tmpDir();
    writeSession(sessionsIn(dir), "s1", `/work/${SECRET}`, [user("hi"), asst("a", [{ id: "c1", name: "bash" }]), result("c1", "bash", "ok")]);
    const out = join(dir, "out");
    await exportDataset({ outDir: out, sessionsRoot: sessionsIn(dir) });
    expect(trainLines(out)).not.toContain(SECRET);
    const out2 = join(dir, "out2");
    const res = await exportDataset({ outDir: out2, sessionsRoot: sessionsIn(dir), scrub: (s) => s });
    expect(res.stats.dropped["scrub:residual-secret"]).toBeGreaterThan(0);
  });

  it("rechecks the context budget after scrubbing", async () => {
    const dir = tmpDir();
    writeSession(sessionsIn(dir), "s1", "/p", [user("--token x ".repeat(100)), asst("done", [{ id: "c1", name: "bash" }]), result("c1", "bash", "ok")]);
    const res = await exportDataset({ outDir: join(dir, "out"), sessionsRoot: sessionsIn(dir), contextTokens: 300, systemPrompt: "sys", scrub: (s) => s.replace(/--token x/g, "--token x ".repeat(3)), scan: () => [] });
    expect(res.stats.dropped["scrub:over-budget"]).toBe(1);
  });

  it("counts a tool once per admitted example for the per-tool cap", async () => {
    const dir = tmpDir();
    const two = (i: number) => [user(`task ${i} about ${"topic".repeat(i + 1)} something unique number ${i * 977}`), asst("a", [{ id: `a${i}`, name: "read" }, { id: `b${i}`, name: "read" }]), result(`a${i}`, "read", `r${i}`), result(`b${i}`, "read", `s${i}`)];
    writeSession(sessionsIn(dir), "s1", "/p", two(1), "2026-06-01T10:00:00.000Z");
    writeSession(sessionsIn(dir), "s2", "/q", two(2), "2026-06-02T10:00:00.000Z");
    const res = await exportDataset({ outDir: join(dir, "out"), sessionsRoot: sessionsIn(dir), mixture: { perTool: 2 } });
    expect(res.stats.dropped["mixture:tool"]).toBeUndefined();
  });

  it("does not infer recovery from unnamed tool results of different calls", () => {
    const turns = [
      user("go"),
      asst("a", [{ id: "c1", name: "bash" }]),
      { role: "toolResult" as const, toolCalls: [], toolResults: [{ toolCallId: "c1", text: "boom", isError: true }] },
      asst("b", [{ id: "c2", name: "read" }]),
      { role: "toolResult" as const, toolCalls: [], toolResults: [{ toolCallId: "c2", text: "fine", isError: false }] },
    ];
    expect(hasRecovery(turns)).toBe(false);
    const same = [...turns.slice(0, 3), asst("b", [{ id: "c2", name: "bash" }]), turns[4]];
    expect(hasRecovery(same)).toBe(true);
  });

  it("does not infer recovery from a later result that carries no isError flag (absent = unknown)", () => {
    const turns = [
      user("go"),
      asst("a", [{ id: "c1", name: "bash" }]),
      { role: "toolResult" as const, toolCalls: [], toolResults: [{ toolCallId: "c1", toolName: "bash", text: "boom", isError: true }] },
      asst("b", [{ id: "c2", name: "bash" }]),
      { role: "toolResult" as const, toolCalls: [], toolResults: [{ toolCallId: "c2", toolName: "bash", text: "?" }] },
    ];
    expect(hasRecovery(turns)).toBe(false);
  });

  it("rejects out-of-range split fractions instead of hanging", () => {
    const s = Array.from({ length: 16 }, (_v, i) => ({ sessionId: `s${i}`, project: "/p", taskType: "bash" }));
    expect(() => splitBySession(s, { test: 1e20 })).toThrow(RangeError);
    expect(() => splitBySession(s, { val: -0.1 })).toThrow(RangeError);
    expect(() => splitBySession(s, { val: Number.NaN })).toThrow(RangeError);
  });

  it("counts tool names that match Object.prototype members", () => {
    const acc = new StatsAccumulator();
    const mk = (tool: string): LoraExample => ({ id: tool, sessionId: "s", project: "/p", messages: [], loss_mask: [], meta: { episode: 0, turn: 0, taskType: tool, tools: [tool, tool], label: "clean", score: 0, tokens: 1 } });
    acc.add(mk("constructor"), "train");
    acc.add(mk("__proto__"), "train");
    const r = acc.finish({ kept: 0, exact: 0, near: 0, embedding: 0, ratio: 0 });
    expect(Object.getOwnPropertyDescriptor(r.tools, "constructor")?.value).toBe(2);
    expect(Object.getOwnPropertyDescriptor(r.tools, "__proto__")?.value).toBe(2);
    expect(JSON.parse(JSON.stringify(r)).tools.constructor).toBe(2);
  });
});
