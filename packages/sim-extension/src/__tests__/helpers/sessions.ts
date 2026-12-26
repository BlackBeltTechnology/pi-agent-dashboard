/** Synthetic pi session JSONL fixtures for the observer tests. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

let seq = 0;

export interface FixtureSession {
  cwd: string;
  start: Date;
  end: Date;
  /** Failed tool results: tool + error text (`ENOENT …` → err:<tool>:enoent). */
  errors?: Array<{ tool: string; text: string }>;
  /** `ok: null` writes a result with NO isError key (unknown exit status). */
  bash?: Array<{ command: string; ok: boolean | null; at: Date }>;
  /** Kind of the agent job the session was started for (`sim-job` entry). */
  job?: "check" | "fix";
}

const fileTs = (d: Date) => d.toISOString().replace(/:/g, "-").replace(".", "-");

/** Write one session file under `dir`; returns its path. */
export function writeSession(dir: string, s: FixtureSession): string {
  mkdirSync(dir, { recursive: true });
  const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  const lines: unknown[] = [{ type: "session", id, cwd: s.cwd, timestamp: s.start.toISOString(), version: 3 }];
  if (s.job) lines.push({ type: "custom", id: "job", timestamp: s.start.toISOString(), customType: "sim-job", data: { job: "j-0", kind: s.job } });
  let i = 0;
  const mid = new Date((s.start.getTime() + s.end.getTime()) / 2);
  const call = (name: string, args: unknown, text: string, isError: boolean | null, at: Date) => {
    const cid = `call-${seq}-${i++}`;
    lines.push({ type: "message", id: `m${i}a`, timestamp: at.toISOString(), message: { role: "assistant", content: [{ type: "toolCall", id: cid, name, arguments: args }] } });
    lines.push({ type: "message", id: `m${i}r`, timestamp: at.toISOString(), message: { role: "toolResult", toolCallId: cid, toolName: name, ...(isError !== null && { isError }), content: [{ type: "text", text }] } });
  };
  for (const e of s.errors ?? []) call(e.tool, { command: "x" }, e.text, true, mid);
  for (const b of s.bash ?? []) call("bash", { command: b.command }, b.ok !== false ? "ok" : "Error: exit 1", b.ok === null ? null : !b.ok, b.at);
  lines.push({ type: "message", id: "end", timestamp: s.end.toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }] } });
  const file = path.join(dir, `${fileTs(s.start)}_${id}.jsonl`);
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return file;
}

export const DAY = 24 * 60 * 60 * 1000;
export const HOUR = 60 * 60 * 1000;
