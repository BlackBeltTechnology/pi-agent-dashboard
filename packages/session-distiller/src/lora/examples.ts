/**
 * Per-assistant-turn segmentation (tasks 3.1-3.2).
 * Each assistant turn is one TARGET with its full prior context
 * (system + the episode's preceding turns), fitted to the context length.
 * The target is NEVER truncated: an example whose target does not fit is dropped.
 */
import { createHash } from "node:crypto";
import type { Turn } from "../types.js";
import type { QualityVerdict } from "./quality.js";
import type { ExampleMeta, LoraExample, LoraMessage } from "./types.js";

export interface ExampleContext {
  sessionId: string;
  project: string;
  model?: string;
  episode: number;
  systemPrompt: string;
  contextTokens: number;
  thinkingCapChars: number;
  toolResultCapChars: number;
}

export type ExampleDropReason = "target-too-long" | "empty-target" | "corrected-target";

/** Cheap, model-agnostic token estimate (chars / 4). */
export function estimateTokens(messages: LoraMessage[]): number {
  let chars = 0;
  for (const m of messages) {
    chars += m.content.length + (m.thinking?.length ?? 0);
    for (const tc of m.tool_calls ?? []) chars += tc.name.length + (JSON.stringify(tc.arguments)?.length ?? 0);
  }
  return Math.ceil(chars / 4);
}

function cap(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n…[truncated]`;
}

/** `capThinking`: context turns only. A target keeps its full thinking (a cap marker must never become training text). */
function toMessages(turn: Turn, c: ExampleContext, capThinking: boolean): LoraMessage[] {
  if (turn.role === "user") return [{ role: "user", content: turn.text ?? "" }];
  if (turn.role === "toolResult") {
    return turn.toolResults.map((r) => ({
      role: "tool" as const,
      content: cap(r.text, c.toolResultCapChars),
      tool_call_id: r.toolCallId,
      name: r.toolName,
    }));
  }
  const m: LoraMessage = { role: "assistant", content: turn.text ?? "" };
  if (turn.thinking) m.thinking = capThinking ? cap(turn.thinking, c.thinkingCapChars) : turn.thinking;
  if (turn.toolCalls.length) {
    m.tool_calls = turn.toolCalls.map((tc) => ({ id: tc.id, name: tc.name, arguments: tc.arguments }));
  }
  return [m];
}

/**
 * Fit [system, first user prompt, ...tail] + target into the budget: the system
 * message, the task prompt and the most recent turns are kept, the middle dropped.
 * Returns undefined when even prompt + target do not fit.
 */
function fit(system: LoraMessage, context: LoraMessage[], target: LoraMessage, budget: number): LoraMessage[] | undefined {
  const head = [system, ...context.slice(0, 1)];
  const fixed = estimateTokens([...head, target]);
  if (fixed > budget) return undefined;
  const rest = context.slice(1);
  let used = fixed;
  let from = rest.length;
  while (from > 0) {
    const cost = estimateTokens([rest[from - 1]]);
    if (used + cost > budget) break;
    used += cost;
    from--;
  }
  // a retained tail must not start with an orphaned tool result
  while (from < rest.length && rest[from].role === "tool") from++;
  return [...head, ...rest.slice(from)];
}

function makeExample(verdict: QualityVerdict, c: ExampleContext, turn: number, messages: LoraMessage[]): LoraExample {
  const target = messages[messages.length - 1];
  const meta: ExampleMeta = {
    episode: c.episode,
    turn,
    taskType: verdict.taskType,
    tools: (target.tool_calls ?? []).map((t) => t.name),
    label: verdict.label,
    score: verdict.score,
    tokens: estimateTokens(messages),
    model: c.model,
  };
  return {
    id: createHash("sha256").update(`${c.sessionId}:${c.episode}:${turn}`).digest("hex").slice(0, 16),
    sessionId: c.sessionId,
    project: c.project,
    messages,
    loss_mask: messages.map((_m, k) => k === messages.length - 1),
    meta,
  };
}

export function buildExamples(
  verdict: QualityVerdict,
  c: ExampleContext,
): { examples: LoraExample[]; dropped: Record<ExampleDropReason, number> } {
  const dropped: Record<ExampleDropReason, number> = { "target-too-long": 0, "empty-target": 0, "corrected-target": 0 };
  const examples: LoraExample[] = [];
  const system: LoraMessage = { role: "system", content: c.systemPrompt };
  const history: LoraMessage[] = [];

  verdict.turns.forEach((turn, i) => {
    const msgs = toMessages(turn, c, true);
    const target = turn.role === "assistant" ? toMessages(turn, c, false)[0] : msgs[0];
    if (turn.role !== "assistant") {
      // not a target
    } else if (!target.content && !target.tool_calls) dropped["empty-target"]++;
    else if (verdict.badTargets.has(i)) dropped["corrected-target"]++;
    else {
      const context = fit(system, history, target, c.contextTokens);
      if (context) examples.push(makeExample(verdict, c, i, [...context, target]));
      else dropped["target-too-long"]++;
    }
    history.push(...msgs);
  });
  return { examples, dropped };
}
