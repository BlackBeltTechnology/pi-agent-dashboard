/** Synthetic pi session JSONL builders for the step-table tests (add-session-step-table). */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface CallItem {
  name?: string;
  args?: Record<string, unknown>;
  text?: string;
  /** true/false = key present; null = key OMITTED; undefined => false */
  isError?: boolean | null;
  /** emit the call but no result */
  noResult?: boolean;
  id?: string;
  thinking?: string;
  /** emit a second result carrying the same toolCallId */
  duplicateResult?: { text: string; isError?: boolean };
}
export type Item = { user: string } | { call: CallItem } | { model: string } | { gapMs: number };

export const REPO = "/work/pi-agent-dashboard";
export const T0 = "2026-07-01T10:00:00.000Z";

export const bash = (command: string, text = "", isError: boolean | null = false): Item => ({ call: { name: "bash", args: { command }, text, isError } });
export const VITEST_GREEN = " Test Files  1 passed (1)\n      Tests  4 passed (4)\n";
export const VITEST_RED = " Test Files  1 failed (1)\n      Tests  1 failed | 3 passed (4)\n";

let seq = 0;

/** JSONL lines of one session. `headerless` drops the session header (first line is a message). */
export function sessionLines(o: { id?: string; cwd?: string | null; start?: string; model?: string; items: Item[]; headerless?: boolean }): string[] {
  const id = o.id ?? `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  const start = Date.parse(o.start ?? T0);
  let t = start;
  const ts = () => new Date((t += 1000)).toISOString();
  const lines: unknown[] = [];
  if (!o.headerless) {
    const h: Record<string, unknown> = { type: "session", id, timestamp: o.start ?? T0, version: 3 };
    if (o.cwd !== null) h.cwd = o.cwd ?? REPO;
    lines.push(h);
  }
  if (o.model) lines.push({ type: "model_change", id: `mc${seq}`, timestamp: ts(), provider: "anthropic", modelId: o.model });
  let n = 0;
  for (const it of o.items) {
    if ("model" in it) lines.push({ type: "model_change", id: `mc${++n}`, timestamp: ts(), provider: "anthropic", modelId: it.model });
    else if ("gapMs" in it) t += it.gapMs;
    else if ("user" in it) lines.push({ type: "message", id: `u${++n}`, timestamp: ts(), message: { role: "user", content: [{ type: "text", text: it.user }] } });
    else {
      const c = it.call;
      const cid = c.id ?? `call-${seq}-${++n}`;
      const content: unknown[] = [];
      if (c.thinking) content.push({ type: "thinking", text: c.thinking });
      content.push({ type: "toolCall", id: cid, name: c.name ?? "bash", arguments: c.args ?? {} });
      lines.push({ type: "message", id: `a${++n}`, timestamp: ts(), message: { role: "assistant", content } });
      if (!c.noResult) {
        const res: Record<string, unknown> = { role: "toolResult", toolCallId: cid, toolName: c.name ?? "bash", content: [{ type: "text", text: c.text ?? "" }] };
        if (c.isError !== null) res.isError = c.isError ?? false;
        lines.push({ type: "message", id: `r${++n}`, timestamp: ts(), message: res });
        if (c.duplicateResult) {
          lines.push({ type: "message", id: `r${++n}`, timestamp: ts(), message: { role: "toolResult", toolCallId: cid, toolName: c.name ?? "bash", isError: c.duplicateResult.isError ?? false, content: [{ type: "text", text: c.duplicateResult.text }] } });
        }
      }
    }
  }
  return lines.map((l) => JSON.stringify(l));
}

/** Write a session under `<root>/<dir>/` and return its path. */
export function writeSessionJsonl(root: string, dir: string, o: Parameters<typeof sessionLines>[0], rawExtra: string[] = [], fileName?: string): string {
  const d = path.join(root, dir);
  mkdirSync(d, { recursive: true });
  const lines = [...sessionLines(o), ...rawExtra];
  const stamp = (o.start ?? T0).replace(/:/g, "-").replace(".", "-");
  const file = path.join(d, fileName ?? `${stamp}_${++seq}.jsonl`);
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

/** A repo-shaped fixture: `<tmp>/scripts/ab-context/arms*.json` + a sessions root. */
export function makeArms(armsDir: string, manifests: Record<string, unknown>): void {
  mkdirSync(armsDir, { recursive: true });
  for (const [name, doc] of Object.entries(manifests)) writeFileSync(path.join(armsDir, name), typeof doc === "string" ? doc : JSON.stringify(doc));
}

/** N plain filler tool calls (reads) so a session clears the tool-call threshold. */
export const fillers = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ call: { name: "read", args: { path: `${REPO}/f${i}.ts` }, text: "x" } }) as Item);
