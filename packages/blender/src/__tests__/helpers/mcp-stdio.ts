/**
 * In-process MCP stdio harness: runs `runServer` over in-memory streams and speaks line-framed JSON-RPC.
 * Shared by `mcp-server.test.ts` and `sculta-session.test.ts`.
 *
 * See change: add-blender-wasm-mcp (design D9); add-sculta-modelling (task 2.7+).
 */
import * as readline from "node:readline";
import { PassThrough } from "node:stream";
import { runServer, type ServerDeps } from "../../mcp/server.js";
import { resolveLimits } from "../../mcp/workspace.js";
import { makeRoot } from "./fake-host-kit.js";

export type Msg = { jsonrpc?: string; id?: number | null; result?: Record<string, unknown>; error?: { code: number; message: string } };
export interface ToolMsg {
  isError?: boolean;
  content: { type: string; text: string; data?: string; mimeType?: string }[];
}
export interface CallResult {
  isError: boolean;
  data: Record<string, unknown> & { code?: string; message?: string };
  output?: string;
  raw: ToolMsg;
}

export interface Mcp {
  /** Every raw stdout line. */
  lines: string[];
  stderr: string[];
  send(method: string, params?: unknown): { id: number; response: Promise<Msg> };
  notify(method: string, params?: unknown): void;
  raw(line: string): void;
  call(name: string, args?: unknown): Promise<CallResult>;
  /** Fire a tools/call; returns its id and the decoded response. */
  callAsync(name: string, args?: unknown): { id: number; response: Promise<CallResult> };
  end(): Promise<number>;
}

const started: Mcp[] = [];

export function decodeTool(msg: Msg): CallResult {
  const raw = msg.result as unknown as ToolMsg;
  return {
    isError: raw.isError === true,
    data: JSON.parse(raw.content[0].text) as CallResult["data"],
    output: raw.content.length > 1 ? raw.content[raw.content.length - 1].text : undefined,
    raw,
  };
}

export function startMcp(supervisor: ServerDeps["supervisor"], root: string = makeRoot(), limits = resolveLimits({}), extra: Partial<ServerDeps> = {}): Mcp {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const lines: string[] = [];
  const stderr: string[] = [];
  const waiters = new Map<number, (m: Msg) => void>();
  const rl = readline.createInterface({ input: stdout });
  rl.on("line", (line) => {
    lines.push(line);
    try {
      const m = JSON.parse(line) as Msg;
      if (typeof m.id === "number") waiters.get(m.id)?.(m);
    } catch {
      /* asserted by the tests that care */
    }
  });
  const done = runServer({ stdin, stdout, stderr: (t) => stderr.push(t), root, limits, supervisor, version: "9.9.9", ...extra });
  let n = 0;
  const send: Mcp["send"] = (method, params) => {
    const id = ++n;
    const response = new Promise<Msg>((resolve) => waiters.set(id, resolve));
    stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return { id, response };
  };
  const callAsync: Mcp["callAsync"] = (name, args) => {
    const { id, response } = send("tools/call", { name, arguments: args });
    return { id, response: response.then(decodeTool) };
  };
  let ended: Promise<number> | undefined;
  const mcp: Mcp = {
    lines,
    stderr,
    send,
    notify: (method, params) => void stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`),
    raw: (line) => void stdin.write(`${line}\n`),
    call: (name, args) => callAsync(name, args).response,
    callAsync,
    end: () => {
      ended ??= (async () => {
        stdin.end();
        const code = await done;
        rl.close();
        return code;
      })();
      return ended;
    },
  };
  started.push(mcp);
  return mcp;
}

/** End every server started by `startMcp` (afterEach). */
export async function endAllMcp(): Promise<void> {
  for (const m of started.splice(0)) await m.end().catch(() => undefined);
}
