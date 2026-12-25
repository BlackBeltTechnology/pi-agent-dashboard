/**
 * Side-thread (`/btw`) seed serializer and request sizing — pure, no I/O.
 *
 * The seed is a flattened, role-labelled text copy of the model context pi
 * projects for the main agent (`ctx.sessionManager.buildSessionContext()
 * .messages`): compaction summaries and `context_edit` removals are already
 * applied by pi, custom context messages are labelled, tool calls / results are
 * summarized as one-line text so no provider ever sees a historical `tool_use`
 * block. Size is estimated as characters / 4 (pi's own estimate); the oldest
 * seed units are dropped first, every side-thread exchange is kept.
 *
 * See change: add-btw-side-thread (design D1, D4).
 */

/** Answer reserve cap in tokens (the model's `maxTokens` is capped at this). */
export const BTW_ANSWER_RESERVE_CAP = 8192;
/** Fallback when a model reports no context window. */
const DEFAULT_CONTEXT_WINDOW = 128_000;
/** Max chars of a tool result / tool-argument summary line. */
const SUMMARY_LINE_MAX = 200;
/** Separator between seed units (one per projected message). */
export const SEED_UNIT_SEPARATOR = "\n\n";

/** Fixed system prompt of every side-thread turn (no tools, never seen by main). */
export const BTW_SYSTEM_PROMPT =
  "You are a side thread of a coding session. Answer the user's questions from the transcript of the main session that is provided first (a copy taken when this side thread started), and from this side thread's own earlier exchanges. You have no tools: you cannot read files, run commands or browse; say so if a question needs them. The main agent does not see this conversation. Be concise.";

/** System prompt of a hand-off summary completion. */
export const BTW_SUMMARY_SYSTEM_PROMPT =
  "You write a short, self-contained summary of a side conversation so it can be handed to another agent who did not see it. Keep decisions, facts and open questions; drop pleasantries. Output the summary only.";

const SEED_HEADER = "Transcript of the main session (copy taken when this side thread started):\n\n";
const TRUNCATION_NOTE = "[earlier part of the transcript omitted to fit the context window]\n\n";

/** Reserve = the model's max output tokens, capped at 8192 and half the context window. */
export function answerReserveTokens(maxTokens: number | undefined, contextWindow?: number): number {
  const m = typeof maxTokens === "number" && Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : BTW_ANSWER_RESERVE_CAP;
  const w = typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : DEFAULT_CONTEXT_WINDOW;
  return Math.min(m, BTW_ANSWER_RESERVE_CAP, Math.floor(w / 2));
}

/** Token bound a request must fit: context window minus the answer reserve. */
export function requestBoundTokens(contextWindow: number | undefined, maxTokens: number | undefined): number {
  const w = typeof contextWindow === "number" && Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : DEFAULT_CONTEXT_WINDOW;
  return Math.max(0, w - answerReserveTokens(maxTokens, w));
}

function firstLine(s: string, max = SUMMARY_LINE_MAX): string {
  const line = s.split("\n", 1)[0] ?? "";
  return line.length > max ? line.slice(0, max) : line;
}

/** Concatenated text of a message `content` (string or blocks); non-text blocks are dropped. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let out = "";
  for (const part of content) {
    if (part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string") {
      out += (part as { text: string }).text;
    }
  }
  return out;
}

function toolCallsOf(msg: any): Array<{ id?: string; name: string; arguments?: unknown }> {
  if (!Array.isArray(msg?.content)) return [];
  return msg.content.filter((p: any) => p && p.type === "toolCall");
}

/**
 * Index where the unfinished tail starts: the LAST assistant message whose tool
 * calls lack a matching `toolResult` after it, together with everything after
 * it. `items.length` when the tail is complete. `get` maps an item to its
 * message (a branch entry → `entry.message`).
 */
export function unfinishedTailStart<T>(items: readonly T[], get: (item: T) => any = (x) => x): number {
  let lastAssistant = -1;
  for (let i = items.length - 1; i >= 0; i--) {
    if (get(items[i])?.role === "assistant") {
      lastAssistant = i;
      break;
    }
  }
  if (lastAssistant < 0) return items.length;
  const calls = toolCallsOf(get(items[lastAssistant]));
  if (calls.length === 0) return items.length;
  const answered = new Set<string>();
  for (let j = lastAssistant + 1; j < items.length; j++) {
    const m = get(items[j]);
    if (m?.role === "toolResult" && typeof m.toolCallId === "string") answered.add(m.toolCallId);
  }
  const unmatched = calls.some((c) => typeof c.id !== "string" || !answered.has(c.id));
  return unmatched ? lastAssistant : items.length;
}

/** Serialize ONE projected message to a seed unit, or null when it carries nothing. */
export function serializeMessage(msg: any): string | null {
  if (!msg || typeof msg !== "object") return null;
  switch (msg.role) {
    case "user": {
      const t = textOf(msg.content);
      return t ? `User: ${t}` : null;
    }
    case "assistant": {
      const parts: string[] = [];
      const t = textOf(msg.content);
      if (t) parts.push(t);
      for (const call of toolCallsOf(msg)) {
        let args = "";
        try {
          args = firstLine(JSON.stringify(call.arguments ?? {}) ?? "");
        } catch {
          args = "";
        }
        parts.push(`[tool ${call.name}: ${args}]`);
      }
      return parts.length ? `Assistant: ${parts.join("\n")}` : null;
    }
    case "toolResult": {
      const t = textOf(msg.content).slice(0, SUMMARY_LINE_MAX);
      return `[result: ${t}]`;
    }
    case "custom": {
      const t = textOf(msg.content);
      return t ? `Context (${String(msg.customType ?? "custom")}): ${t}` : null;
    }
    case "compactionSummary":
      return typeof msg.summary === "string" && msg.summary ? `Context (compaction summary): ${msg.summary}` : null;
    case "branchSummary":
      return typeof msg.summary === "string" && msg.summary ? `Context (branch summary): ${msg.summary}` : null;
    case "bashExecution": {
      if (msg.excludeFromContext) return null;
      const out = typeof msg.output === "string" ? msg.output.slice(0, SUMMARY_LINE_MAX) : "";
      return `User ran: ${firstLine(String(msg.command ?? ""))}\n[result: ${out}]`;
    }
    default:
      return null;
  }
}

/**
 * Serialize pi's projected context into the seed transcript (units joined by a
 * blank line). A trailing assistant message whose tool calls lack results (and
 * anything after it) is dropped — a provider would reject it as unmatched.
 */
export function serializeSeed(messages: readonly unknown[]): string {
  const end = unfinishedTailStart(messages);
  const units: string[] = [];
  for (let i = 0; i < end; i++) {
    const u = serializeMessage(messages[i]);
    if (u) units.push(u);
  }
  return units.join(SEED_UNIT_SEPARATOR);
}

/** A completed exchange as it is replayed to the model. */
export interface BtwExchange {
  question: string;
  answer: string;
}

export interface BuildRequestInput {
  /** Stored seed transcript (may be empty). */
  transcript: string;
  /** Earlier exchanges, oldest first. */
  thread: readonly BtwExchange[];
  question: string;
  model: { api?: string; provider: string; id: string };
  /** Token bound: context window − answer reserve. */
  boundTokens: number;
  /** The stored seed was already truncated at thread start: keep the note so the seed text is stable. */
  priorTruncated?: boolean;
  now?: number;
}

export type BuiltRequest =
  | {
      ok: true;
      systemPrompt: string;
      messages: unknown[];
      /** Seed transcript actually sent (after dropping the oldest units), without header. */
      seedBody: string;
      /** The seed user message as sent (header + body); empty when no seed is sent. */
      seedText: string;
      /** True when units were dropped to fit. */
      truncated: boolean;
      /** Estimated request tokens (chars / 4, rounded up). */
      estimatedTokens: number;
    }
  | { ok: false; reason: "thread_too_long" };

/** Chars of the seed message for a body of `bodyLen` chars (0 = no seed message). */
function seedMessageChars(bodyLen: number, dropped: boolean): number {
  if (bodyLen <= 0) return 0;
  return SEED_HEADER.length + (dropped ? TRUNCATION_NOTE.length : 0) + bodyLen;
}

function assistantTextMessage(text: string, model: BuildRequestInput["model"], now: number): unknown {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: model.api ?? "",
    provider: model.provider,
    model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: "stop",
    timestamp: now,
  };
}

/**
 * Build the plain-text request: system prompt, seed transcript as the first
 * user message, the thread's exchanges as alternating user / assistant text,
 * then the question. Drops the OLDEST seed units until the estimate fits; when
 * the thread alone (no seed) does not fit → `thread_too_long` (no model call).
 */
export function buildBtwRequest(input: BuildRequestInput): BuiltRequest {
  const limitChars = input.boundTokens * 4;
  const now = input.now ?? Date.now();
  let fixed = BTW_SYSTEM_PROMPT.length + input.question.length;
  for (const ex of input.thread) fixed += ex.question.length + ex.answer.length;
  if (fixed > limitChars) return { ok: false, reason: "thread_too_long" };

  const units = input.transcript ? input.transcript.split(SEED_UNIT_SEPARATOR) : [];
  // Smallest number of dropped (oldest) units whose total fits. Suffix sums keep this linear.
  const suffix: number[] = new Array(units.length + 1).fill(0);
  for (let i = units.length - 1; i >= 0; i--) {
    suffix[i] = suffix[i + 1] + units[i].length + (suffix[i + 1] > 0 ? SEED_UNIT_SEPARATOR.length : 0);
  }
  let drop = 0;
  const noted = (d: number): boolean => d > 0 || input.priorTruncated === true;
  while (drop < units.length && fixed + seedMessageChars(suffix[drop], noted(drop)) > limitChars) drop++;
  const body = units.slice(drop).join(SEED_UNIT_SEPARATOR);
  const truncated = noted(drop);
  const seedText = body ? `${SEED_HEADER}${truncated ? TRUNCATION_NOTE : ""}${body}` : "";

  const messages: unknown[] = [];
  if (seedText) messages.push({ role: "user", content: seedText, timestamp: now });
  for (const ex of input.thread) {
    messages.push({ role: "user", content: ex.question, timestamp: now });
    messages.push(assistantTextMessage(ex.answer, input.model, now));
  }
  messages.push({ role: "user", content: input.question, timestamp: now });
  const chars = fixed + seedText.length;
  return { ok: true, systemPrompt: BTW_SYSTEM_PROMPT, messages, seedBody: body, seedText, truncated, estimatedTokens: Math.ceil(chars / 4) };
}

/** Plain-text size of a built request (system prompt + all message text) — used by tests and logs. */
export function requestChars(systemPrompt: string, messages: readonly unknown[]): number {
  let n = systemPrompt.length;
  for (const m of messages as any[]) n += textOf(m?.content).length;
  return n;
}
