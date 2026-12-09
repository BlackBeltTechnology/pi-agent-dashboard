/**
 * Frame-shortening module: stage order, kept fields, both image shapes,
 * untouched pending placeholders, envelope immutability, no mutation, the
 * withhold verdict and the serialization budget.
 * Covers test-plan rows E15–E25. See change: bound-bridge-event-payloads (D2).
 */
import { imageBlockData } from "@blackbelt-technology/pi-dashboard-shared/image-block.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FRAME_CAP_BYTES, shortenCoreFrame } from "../frame-shortening.js";

const MiB = 1024 * 1024;
const KiB = 1024;
const b64 = (bytes: number) => "A".repeat(bytes);

const frameOf = (eventType: string, data: unknown, extra: Record<string, unknown> = {}) => ({
  type: "event_forward",
  sessionId: "s",
  ...extra,
  event: { eventType, timestamp: 123, data },
});

const run = (frame: Record<string, unknown>) => {
  const bytes = Buffer.byteLength(JSON.stringify(frame), "utf8");
  return shortenCoreFrame(frame, bytes);
};

function shortened(frame: Record<string, unknown>) {
  const r = run(frame);
  if (r.verdict !== "shortened") throw new Error("expected shortened");
  expect(r.bytes).toBeLessThanOrEqual(FRAME_CAP_BYTES);
  expect(Buffer.byteLength(r.data, "utf8")).toBe(r.bytes);
  return r as typeof r & { frame: any };
}

/** E15 fixture: Agent tool result of ≈ 112 MiB (174 image outputs, bytes in content + structuredContent). */
function agentResultFrame() {
  const img = b64(330 * KiB);
  const entries = Array.from({ length: 174 }, (_, i) => ({
    id: `e${i}`,
    output: {
      content: [{ type: "image", data: img, mimeType: "image/png" }],
      structuredContent: { type: "image", data: img, mimeType: "image/png" },
    },
  }));
  return frameOf("tool_execution_end", {
    toolCallId: "c1",
    toolName: "Agent",
    isError: false,
    result: { details: { agentId: "a1", tokensUsage: { input: 1, output: 2, total: 3 }, entries } },
  });
}

afterEach(() => vi.restoreAllMocks());

describe("shortenCoreFrame", () => {
  it("E15: 112 MiB Agent tool result keeps its row identity and usage", () => {
    const frame = agentResultFrame();
    const r = shortened(frame);
    const d = r.frame.event.data;
    expect(d.toolCallId).toBe("c1");
    expect(d.toolName).toBe("Agent");
    expect(d.isError).toBe(false);
    expect(d.result.details.agentId).toBe("a1");
    expect(d.result.details.tokensUsage).toEqual({ input: 1, output: 2, total: 3 });
    expect(d.result.details.entries).toHaveLength(174);
  });

  it("E16: message images are the last bytes emptied", () => {
    const contentImg = b64(10 * MiB);
    const frame = frameOf("message_end", {
      message: {
        role: "toolResult",
        content: [{ type: "image", data: contentImg, mimeType: "image/png" }],
        details: { images: Array.from({ length: 8 }, () => ({ type: "image", data: b64(10 * MiB), mimeType: "image/png" })) },
      },
    });
    const r = shortened(frame);
    expect(r.stage).toBe(1);
    const m = r.frame.event.data.message;
    expect(m.content[0].data).toBe(contentImg);
    for (const img of m.details.images) {
      expect(img.data).toBe("");
      expect(img.imageTruncated).toBe(true);
    }
  });

  it("E16b: stage-2 savings count JSON escaping, so a content image is not emptied needlessly", () => {
    const contentImg = b64(10 * MiB);
    const frame = frameOf("message_end", {
      message: {
        role: "toolResult",
        content: [{ type: "image", data: contentImg, mimeType: "image/png" }],
        details: { log: "\u0000".repeat(12 * MiB) },
      },
    });
    const r = shortened(frame);
    expect(r.stage).toBe(2);
    expect(r.frame.event.data.message.content[0].data).toBe(contentImg);
  });

  it("E17: emptied image blocks follow the server store's truncation contract", () => {
    const frame = frameOf("tool_execution_end", {
      result: { content: [{ type: "text", text: "a" }, { type: "image", data: b64(70 * MiB), mimeType: "image/png" }] },
    });
    const r = shortened(frame);
    expect(r.frame.event.data.result.content[1]).toEqual({
      type: "image",
      data: "",
      mimeType: "image/png",
      imageTruncated: true,
    });
    expect(r.frame.event.data.result.content[0]).toEqual({ type: "text", text: "a" });
  });

  it("E18: nested image shape is emptied inside its source wrapper", () => {
    const frame = frameOf("tool_execution_end", {
      result: { content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(70 * MiB) } }] },
    });
    const block = shortened(frame).frame.event.data.result.content[0];
    expect(block.source).toEqual({ type: "base64", media_type: "image/jpeg", data: "" });
    expect(block.imageTruncated).toBe(true);
    expect(imageBlockData(block)).toBeUndefined();
  });

  it("E19: a pending attachment placeholder is never touched", () => {
    const placeholder = { type: "image", data: "", attachmentId: "f".repeat(64), attachmentState: "pending" };
    const frame = frameOf("message_end", {
      message: { role: "user", content: [placeholder] },
      blob: "x".repeat(70 * MiB),
    });
    const r = shortened(frame);
    expect(r.frame.event.data.message.content[0]).toEqual(placeholder);
  });

  it("E20: long text keeps a prefix", () => {
    const five = "t".repeat(5 * MiB);
    const at = "a".repeat(4_000);
    const over = "b".repeat(4_001);
    const frame = frameOf("tool_execution_end", {
      result: { outputs: Array.from({ length: 13 }, () => five), at, over },
    });
    const r = shortened(frame);
    expect(r.stage).toBe(2);
    const d = r.frame.event.data.result;
    expect(d.outputs[0].startsWith("t".repeat(4_000))).toBe(true);
    expect(d.outputs[0].length).toBeLessThan(4_100);
    expect(d.outputs[0]).toContain("5242880");
    expect(d.at).toBe(at);
    expect(d.over).not.toBe(over);
    expect(d.over.startsWith("b".repeat(4_000))).toBe(true);
  });

  it("E21: turn usage survives shortening", () => {
    const usage = { input: 10, output: 5, cost: { total: 0.01 } };
    const contextUsage = { tokens: 46056, contextWindow: 1000000 };
    const frame = frameOf("turn_end", {
      message: { role: "assistant", usage, content: [] },
      turnIndex: 7,
      contextUsage,
      blob: "x".repeat(80 * MiB),
    });
    const d = shortened(frame).frame.event.data;
    expect(d.message.usage).toEqual(usage);
    expect(d.turnIndex).toBe(7);
    expect(d.contextUsage).toEqual(contextUsage);
  });

  it("E22: frame envelope is never altered", () => {
    const frame = frameOf("message_end", { blob: "x".repeat(80 * MiB) }, { replay: true });
    const f = shortened(frame).frame;
    expect(f.type).toBe("event_forward");
    expect(f.sessionId).toBe("s");
    expect(f.replay).toBe(true);
    expect(f.event.eventType).toBe("message_end");
    expect(f.event.timestamp).toBe(123);
  });

  it("E23: shortening never mutates pi's event", () => {
    const img = b64(40 * MiB);
    const text = "x".repeat(40 * MiB);
    const message = {
      role: "toolResult",
      content: [{ type: "image", data: img, mimeType: "image/png" }],
      details: { log: text, img: { type: "image", data: img, mimeType: "image/png" } },
    };
    const retained = message;
    shortened(frameOf("message_end", { message }));
    expect(retained.content[0].data).toBe(img);
    expect(retained.details.log).toBe(text);
    expect(retained.details.img.data).toBe(img);
    expect("imageTruncated" in retained.details.img).toBe(false);
  });

  it("E24: withhold verdict when stage 5 is insufficient", () => {
    const data: Record<string, string> = {};
    const v = "v".repeat(100);
    for (let i = 0; i < 1_000_000; i++) data[`k${i}`] = v;
    const r = run(frameOf("message_end", data));
    expect(r).toEqual({ verdict: "withhold" });
  });

  it("E24b: a RangeError while confirming stage 4 falls through to stage 5", () => {
    const frame = frameOf("message_end", { note: "n".repeat(10_000), parts: Array.from({ length: 10 }, () => "short") });
    const real = JSON.stringify;
    let calls = 0;
    vi.spyOn(JSON, "stringify").mockImplementation(((v: unknown, ...rest: unknown[]) => {
      calls++;
      if (calls === 1) throw new RangeError("Invalid string length");
      return (real as (...a: unknown[]) => string)(v, ...rest);
    }) as typeof JSON.stringify);
    const r = shortenCoreFrame(frame, undefined);
    expect(r.verdict).toBe("shortened");
    if (r.verdict === "shortened") {
      expect(r.stage).toBe(5);
      expect((r.frame as any).event.data.parts).toEqual([]);
    }
  });

  it("E25: at most two serializations inside the module", () => {
    const frame = agentResultFrame();
    const bytes = Buffer.byteLength(JSON.stringify(frame), "utf8");
    const spy = vi.spyOn(JSON, "stringify");
    const r = shortenCoreFrame(frame, bytes);
    expect(r.verdict).toBe("shortened");
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
