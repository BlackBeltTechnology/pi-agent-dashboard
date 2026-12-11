/**
 * A tiny OpenAI-compatible chat-completions server for the team E2E: records every request
 * (so a spec can assert on the provider-bound system prompt and tool list) and replays a
 * scripted reply — plain text or one tool call. Registered in the instance's
 * `models.json` as provider `fakellm`. See change: add-team-plugin.
 *
 * Also serves the provider completion-test E2E (change add-provider-completion-test): `completions` records EVERY
 * chat-completions request (model, token cap, bearer), `GET /v1/models` lists `models`, `reject` answers a status whose
 * body echoes the bearer key (the scrubbing check), `completionDelayMs` holds non-agent replies, and run as a script
 * (`node fake-llm.ts --port N`) it serves `/_control/state|config` so a spec can start it INSIDE the harness container,
 * where the server's loopback is its own.
 */
import http from "node:http";
import { pathToFileURL } from "node:url";

interface LlmRequest {
  system: string;
  userTexts: string[];
  toolNames: string[];
  toolResults: string[];
  raw: Record<string, unknown>;
}

/** `delayMs` holds the SSE response so the agent turn stays streaming (#F4 revocation window). */
type LlmReply = { text: string; delayMs?: number } | { toolCall: { name: string; args: Record<string, unknown> } };

/** One chat-completions request as the server saw it (agent turns and completion tests alike). */
export interface CompletionRequest {
  model: string;
  /** `max_tokens`, or `max_completion_tokens` for adapters that send that instead. */
  maxTokens: number | undefined;
  /** The `Authorization` header, verbatim. */
  authorization: string;
}

export interface FakeLlm {
  baseUrl: string;
  /** Every chat-completions request, oldest first. */
  completions: CompletionRequest[];
  /** Ids served by `GET /v1/models`. */
  models: string[];
  /** When set, chat completions answer this HTTP status with a body echoing the bearer key. */
  reject: { status: number } | null;
  /** Holds non-agent replies this long (lets a spec observe "Testing…"). */
  completionDelayMs: number;
  /** Agent-turn requests (those carrying a tool list), oldest first. */
  requests: LlmRequest[];
  /** Next replies, consumed in order; default `{ text: "FAKE-REPLY" }`. */
  script: LlmReply[];
  close(): Promise<void>;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (typeof c === "object" && c && "text" in c ? String((c as { text: unknown }).text) : "")).join("");
  return "";
}

export async function startFakeLlm(opts: { port?: number; host?: string } = {}): Promise<FakeLlm> {
  const requests: LlmRequest[] = [];
  const script: LlmReply[] = [];
  const state: Pick<FakeLlm, "completions" | "models" | "reject" | "completionDelayMs"> = {
    completions: [],
    models: ["fake-model"],
    reject: null,
    completionDelayMs: 0,
  };
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url?.endsWith("/models")) {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ object: "list", data: state.models.map((id) => ({ id, object: "model" })) }));
      return;
    }
    let body = "";
    req.on("data", (d) => {
      body += d;
    });
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: many small independent branches (field / state rendering); splitting would scatter one linear flow
    req.on("end", () => {
      if (req.method !== "POST" || !req.url?.includes("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const parsed = JSON.parse(body || "{}") as {
        model?: string;
        max_tokens?: number;
        max_completion_tokens?: number;
        messages?: Array<{ role: string; content?: unknown }>;
        tools?: Array<{ function?: { name?: string } }>;
      };
      const authorization = String(req.headers.authorization ?? "");
      state.completions.push({ model: parsed.model ?? "", maxTokens: parsed.max_tokens ?? parsed.max_completion_tokens, authorization });
      if (state.reject) {
        res.writeHead(state.reject.status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: `Incorrect API key provided: ${authorization.replace(/^Bearer /, "")}` } }));
        return;
      }
      const msgs = parsed.messages ?? [];
      const lr: LlmRequest = {
        system: msgs.filter((m) => m.role === "system" || m.role === "developer").map((m) => textOf(m.content)).join("\n"),
        userTexts: msgs.filter((m) => m.role === "user").map((m) => textOf(m.content)),
        toolNames: (parsed.tools ?? []).map((t) => t.function?.name ?? ""),
        toolResults: msgs.filter((m) => m.role === "tool").map((m) => textOf(m.content)),
        raw: parsed as Record<string, unknown>,
      };
      // Only turns that carry a tool list are agent turns; naming / probe calls neither
      // consume the script nor show up in `requests`.
      const isAgentTurn = lr.toolNames.length > 0;
      if (isAgentTurn) requests.push(lr);
      const reply = (isAgentTurn ? script.shift() : undefined) ?? { text: "FAKE-REPLY" };
      res.on("error", () => {
        /* the client vanished while a delayed reply was held (revocation abort, #F4) */
      });
      const writeReply = () => {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        const chunk = (delta: Record<string, unknown>, finish: string | null) =>
          res.write(`data: ${JSON.stringify({ id: "chatcmpl-fake", object: "chat.completion.chunk", created: 1, model: "fake-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
        if ("text" in reply) {
          chunk({ role: "assistant", content: reply.text }, null);
          chunk({}, "stop");
        } else {
          chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: reply.toolCall.name, arguments: JSON.stringify(reply.toolCall.args) } }] }, null);
          chunk({}, "tool_calls");
        }
        res.write(`data: ${JSON.stringify({ id: "chatcmpl-fake", object: "chat.completion.chunk", created: 1, model: "fake-model", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`);
        res.end("data: [DONE]\n\n");
      };
      const delayMs = "text" in reply && reply.delayMs ? reply.delayMs : isAgentTurn ? 0 : state.completionDelayMs;
      if ("text" in reply && delayMs) {
        const timer = setTimeout(() => {
          if (!res.destroyed) writeReply();
        }, delayMs);
        timer.unref?.();
        res.on("close", () => clearTimeout(timer));
      } else {
        writeReply();
      }
    });
  });
  const host = opts.host ?? "127.0.0.1";
  await new Promise<void>((r) => server.listen(opts.port ?? 0, host, () => r()));
  const port = (server.address() as { port: number }).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    script,
    get completions() {
      return state.completions;
    },
    get models() {
      return state.models;
    },
    set models(ids: string[]) {
      state.models = ids;
    },
    get reject() {
      return state.reject;
    },
    set reject(value: { status: number } | null) {
      state.reject = value;
    },
    get completionDelayMs() {
      return state.completionDelayMs;
    },
    set completionDelayMs(ms: number) {
      state.completionDelayMs = ms;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

/**
 * Script entry: serve the fake plus `/_control/state` (GET: `{ completions }`) and `/_control/config`
 * (POST: `{ models?, reject?, completionDelayMs?, reset? }`) on `--port`. For a fake living inside the container.
 */
async function main(): Promise<void> {
  const at = process.argv.indexOf("--port");
  const port = at >= 0 ? Number(process.argv[at + 1]) : 0;
  const llm = await startFakeLlm({ port });
  const control = http.createServer((req, res) => {
    // Control lives on its own port (LLM port + 1) so the LLM routes stay untouched.
    const send = (body: unknown) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "GET" && req.url === "/_control/state") return send({ completions: llm.completions });
    if (req.method === "POST" && req.url === "/_control/config") {
      let raw = "";
      req.on("data", (d) => {
        raw += d;
      });
      // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: four independent optional config fields; splitting would scatter one linear flow
      req.on("end", () => {
        const cfg = JSON.parse(raw || "{}") as { models?: string[]; reject?: { status: number } | null; completionDelayMs?: number; reset?: boolean };
        if (cfg.models) llm.models = cfg.models;
        if ("reject" in cfg) llm.reject = cfg.reject ?? null;
        if (typeof cfg.completionDelayMs === "number") llm.completionDelayMs = cfg.completionDelayMs;
        if (cfg.reset) llm.completions.length = 0;
        send({ ok: true });
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => control.listen(port + 1, "127.0.0.1", () => r()));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
