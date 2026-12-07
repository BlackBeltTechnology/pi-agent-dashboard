/**
 * Pluggable chat template + loss-mask assertion (tasks 6.1-6.3).
 * The base model's special tokens are model-specific, so a template is a
 * plain object; `chatml` is the built-in default.
 */
import type { LoraMessage, LoraToolCall } from "./types.js";

export interface RenderedChat {
  text: string;
  /** Half-open [start, end) character spans of `text` that carry loss. */
  loss_spans: Array<[number, number]>;
}

export interface ChatTemplate {
  name: string;
  /** Substrings message content must not contain (they would forge template structure). */
  reserved: string[];
  render(messages: LoraMessage[], mask: boolean[]): RenderedChat;
  parse(text: string): LoraMessage[];
}

export class LossMaskError extends Error {}

/** Fail loudly unless loss is computed on assistant messages ONLY and on the target. */
export function assertLossMask(messages: LoraMessage[], mask: boolean[]): void {
  if (mask.length !== messages.length) {
    throw new LossMaskError(`loss_mask length ${mask.length} != messages length ${messages.length}`);
  }
  mask.forEach((on, i) => {
    if (on && messages[i].role !== "assistant") {
      throw new LossMaskError(`loss_mask unmasks a ${messages[i].role} message at index ${i}`);
    }
  });
  if (!mask[mask.length - 1] || messages[messages.length - 1]?.role !== "assistant") {
    throw new LossMaskError("the final message must be the unmasked assistant target");
  }
}

const START = "<|im_start|>";
const END = "<|im_end|>";

function assistantBody(m: LoraMessage): string {
  let body = m.thinking ? `<think>\n${m.thinking}\n</think>\n` : "";
  body += m.content;
  for (const tc of m.tool_calls ?? []) {
    body += `\n<tool_call>${JSON.stringify({ id: tc.id, name: tc.name, arguments: tc.arguments })}</tool_call>`;
  }
  return body;
}

function bodyOf(m: LoraMessage): string {
  if (m.role === "assistant") return assistantBody(m);
  if (m.role === "tool") {
    return `<tool_response id=${JSON.stringify(m.tool_call_id ?? "")} name=${JSON.stringify(m.name ?? "")}>\n${m.content}\n</tool_response>`;
  }
  return m.content;
}

function parseAssistant(body: string): LoraMessage {
  const msg: LoraMessage = { role: "assistant", content: "" };
  let rest = body;
  const think = rest.match(/^<think>\n([\s\S]*?)\n<\/think>\n/);
  if (think) {
    msg.thinking = think[1];
    rest = rest.slice(think[0].length);
  }
  const calls: LoraToolCall[] = [];
  rest = rest.replace(/\n<tool_call>(.*?)<\/tool_call>/g, (_all, json: string) => {
    calls.push(JSON.parse(json) as LoraToolCall);
    return "";
  });
  msg.content = rest;
  if (calls.length) msg.tool_calls = calls;
  return msg;
}

export const chatml: ChatTemplate = {
  name: "chatml",
  reserved: [START, END, "<think>", "</think>", "<tool_call>", "</tool_call>", "<tool_response", "</tool_response>"],
  render(messages, mask) {
    let text = "";
    const loss_spans: Array<[number, number]> = [];
    messages.forEach((m, i) => {
      text += `${START}${m.role}\n`;
      const start = text.length;
      text += `${bodyOf(m)}${END}`;
      if (mask[i]) loss_spans.push([start, text.length]);
      text += "\n";
    });
    return { text, loss_spans };
  },
  parse(text) {
    const out: LoraMessage[] = [];
    const re = /<\|im_start\|>(\w+)\n([\s\S]*?)<\|im_end\|>\n/g;
    for (const m of text.matchAll(re)) {
      const role = m[1] as LoraMessage["role"];
      const body = m[2];
      if (role === "assistant") out.push(parseAssistant(body));
      else if (role === "tool") {
        const t = body.match(/^<tool_response id=("[^"]*") name=("[^"]*")>\n([\s\S]*)\n<\/tool_response>$/);
        out.push({
          role,
          content: t?.[3] ?? body,
          tool_call_id: t ? (JSON.parse(t[1]) as string) : undefined,
          name: t ? (JSON.parse(t[2]) as string) : undefined,
        });
      } else out.push({ role, content: body });
    }
    return out;
  },
};

export const TEMPLATES: Record<string, ChatTemplate> = { chatml };

function stringsOf(m: LoraMessage): string[] {
  const out = [m.content, m.thinking ?? "", m.name ?? "", m.tool_call_id ?? ""];
  for (const tc of m.tool_calls ?? []) out.push(tc.name, tc.id, JSON.stringify(tc.arguments) ?? "");
  return out;
}

/** First reserved token found in any string of the messages, or undefined. */
export function findReservedToken(messages: LoraMessage[], template: ChatTemplate): string | undefined {
  for (const s of messages.flatMap(stringsOf)) {
    const hit = template.reserved.find((r) => s.includes(r));
    if (hit) return hit;
  }
  return undefined;
}
