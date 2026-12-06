import { describe, expect, it } from "vitest";
import { buildExamples } from "../examples.js";
import { assessEpisode } from "../quality.js";
import { assertLossMask, chatml, LossMaskError } from "../template.js";
import type { LoraMessage } from "../types.js";
import { episode, recoveryTurns } from "./helpers.js";

const ctx = { sessionId: "s1", project: "/p", episode: 0, systemPrompt: "sys", contextTokens: 10_000, thinkingCapChars: 100, toolResultCapChars: 100 };

describe("assistant-only loss mask", () => {
  it("unmasks only the assistant target; system/user/tool stay masked", () => {
    const { examples } = buildExamples(assessEpisode(episode(recoveryTurns())), ctx);
    expect(examples).toHaveLength(2);
    for (const ex of examples) {
      expect(() => assertLossMask(ex.messages, ex.loss_mask)).not.toThrow();
      ex.messages.forEach((m, i) => {
        if (ex.loss_mask[i]) expect(m.role).toBe("assistant");
      });
      expect(ex.loss_mask.filter(Boolean)).toHaveLength(1);
    }
    const last = examples[1];
    expect(last.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool", "assistant"]);
  });

  it("fails loudly when a planted user/tool span is unmasked", () => {
    const messages: LoraMessage[] = [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
      { role: "tool", content: "t", tool_call_id: "c", name: "bash" },
      { role: "assistant", content: "a" },
    ];
    expect(() => assertLossMask(messages, [false, true, false, true])).toThrow(LossMaskError);
    expect(() => assertLossMask(messages, [false, false, true, true])).toThrow(/tool/);
    expect(() => assertLossMask(messages, [false, false, false, false])).toThrow(LossMaskError);
    expect(() => assertLossMask(messages, [false, false, false])).toThrow(/length/);
  });

  it("limits loss_spans to the assistant body (header and context excluded)", () => {
    const { examples } = buildExamples(assessEpisode(episode(recoveryTurns())), ctx);
    const ex = examples[1];
    const { text, loss_spans } = chatml.render(ex.messages, ex.loss_mask);
    expect(loss_spans).toHaveLength(1);
    const [s, e] = loss_spans[0];
    expect(text.slice(s, e)).toContain("retrying");
    expect(text.slice(s, e)).not.toContain("fix the build");
    expect(text.slice(s, e).endsWith("<|im_end|>")).toBe(true);
  });
});
