import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Episode, Turn } from "../../types.js";

export const user = (text: string): Turn => ({ role: "user", text, toolCalls: [], toolResults: [] });

export const asst = (text: string, calls: Array<{ id: string; name: string; args?: unknown }> = [], thinking?: string): Turn => ({
  role: "assistant",
  text,
  thinking,
  toolCalls: calls.map((c) => ({ id: c.id, name: c.name, arguments: c.args ?? {} })),
  toolResults: [],
});

export const result = (id: string, name: string, text: string, isError = false): Turn => ({
  role: "toolResult",
  toolCalls: [],
  toolResults: [{ toolCallId: id, toolName: name, text, isError }],
});

export const episode = (turns: Turn[], index = 0, sessionId = "s1"): Episode => ({ sessionId, index, turns });

/** error -> same tool -> fix, ends green. */
export const recoveryTurns = (): Turn[] => [
  user("fix the build"),
  asst("running", [{ id: "c1", name: "bash", args: { cmd: "npm run build" } }]),
  result("c1", "bash", "Error: cannot find module", true),
  asst("retrying", [{ id: "c2", name: "bash", args: { cmd: "npm i && npm run build" } }]),
  result("c2", "bash", "build ok"),
];

export function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "lora-test-"));
}

/** Write a pi-shaped session JSONL; `turns` become message events. */
export function writeSession(dir: string, sessionId: string, cwd: string, turns: Turn[], startedAt = "2026-06-01T10:00:00.000Z", model = "m1"): string {
  mkdirSync(dir, { recursive: true });
  const lines: unknown[] = [
    { type: "session", id: sessionId, cwd, timestamp: startedAt, version: 3 },
    { type: "model_change", modelId: model },
  ];
  let t = Date.parse(startedAt);
  for (const turn of turns) {
    t += 1000;
    const timestamp = new Date(t).toISOString();
    if (turn.role === "toolResult") {
      const r = turn.toolResults[0];
      lines.push({ type: "message", timestamp, message: { role: "toolResult", toolCallId: r.toolCallId, toolName: r.toolName, isError: r.isError, content: [{ type: "text", text: r.text }] } });
    } else {
      const content: unknown[] = [];
      if (turn.thinking) content.push({ type: "thinking", text: turn.thinking });
      if (turn.text) content.push({ type: "text", text: turn.text });
      for (const c of turn.toolCalls) content.push({ type: "toolCall", id: c.id, name: c.name, arguments: c.arguments });
      lines.push({ type: "message", timestamp, message: { role: turn.role, content } });
    }
  }
  const file = join(dir, `${startedAt.replace(/[:.]/g, "-")}_${sessionId}.jsonl`);
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return file;
}
