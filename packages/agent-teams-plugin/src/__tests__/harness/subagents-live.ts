/**
 * ⟦upstream⟧ harness: the REAL `@blackbelt-technology/pi-dashboard-subagents` package (release 0.9.0, a devDependency of this plugin)
 * activated in a REAL pi parent `AgentSession` whose models are pi-ai's scripted faux provider, with a stand-in consumer extension
 * (a second extension of the same runtime, as the lead bridge is) that hears and emits on pi's real event bus. Children are real
 * child sessions of the package (its own resource loader, real agent loop). Headless, no network. Mirrors the package's own
 * end-to-end test (`extensions/__tests__/bus-api-faux.test.ts` upstream) so a consumer-side drift shows up here.
 *
 * Detection is lazy and total: `detectLiveUpstream()` never throws; the caller wraps its suites in `describe.skipIf(!upstream.live)`
 * with the reason in the title (a missing or too old package skips visibly, never silently).
 * Importing pi's SDK is heavy (~1 s warm): only the suites that need a real child use this module.
 * See change: add-agent-teams-in-process (tasks 1.11, 2.6).
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as piAiModule from "@earendil-works/pi-ai";
import * as piCodingModule from "@earendil-works/pi-coding-agent";
import { evaluateCapabilities } from "../../shared/subagents-contract.js";
import { createDoubleBus } from "./subagents-double.js";

type Any = any;

// pi-ai / the SDK re-export with `.ts` extensions (unresolvable under `moduleResolution: bundler`): read the runtime off an `any` view.
export const piAi = piAiModule as unknown as Any;
const sdk = piCodingModule as unknown as Any;

const PACKAGE = "@blackbelt-technology/pi-dashboard-subagents";
/** Where the package keeps its process-wide bus registry (reset between cases, as the package's own tests do). */
const REGISTRY = Symbol.for("pi-dashboard-subagents.bus");

export interface LiveUpstream {
  /** The package's `activate` (its default export) when it is installed and answers the capability handshake. */
  live?: { activate(pi: Any): void; module: Any };
  /** Why the suite is skipped (empty when live). */
  reason: string;
}

export const resetBusRegistry = (): void => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY];
};

/** Import the package and run the capability handshake on a throwaway bus. */
export async function detectLiveUpstream(): Promise<LiveUpstream> {
  let mod: Any;
  try {
    mod = await import(/* @vite-ignore */ PACKAGE);
  } catch {
    return { reason: "the package is not installed (needs @blackbelt-technology/pi-dashboard-subagents >= 0.9.0)" };
  }
  if (typeof mod.default !== "function") return { reason: "the package has no default activate function" };
  try {
    resetBusRegistry();
    const bus = createDoubleBus();
    mod.default({ events: bus, on() {}, registerTool() {}, registerCommand() {}, registerMessageRenderer() {} });
    const q: { out?: unknown } = {};
    bus.emit("subagents:capabilities", q);
    const out = q.out instanceof Promise ? await q.out : q.out;
    if (!evaluateCapabilities(out).available) return { reason: "the installed package does not answer subagents:capabilities with the required API (release < 0.9.0)" };
  } catch (err) {
    return { reason: `the package could not be activated on a fake pi: ${(err as Error).message}` };
  } finally {
    resetBusRegistry();
  }
  return { live: { activate: mod.default as (pi: Any) => void, module: mod }, reason: "" };
}

export interface LiveLeadOptions {
  /** Faux streaming speed (tokens/s); set for a run that must still be streaming when an interrupt arrives. */
  tokensPerSecond?: number;
  /** Written to the package's `config.json` (default `inheritContext:false, maxConcurrent:0, notifyParent:true`). */
  config?: Record<string, unknown>;
  /** Extensions the LEAD discovers (written to `<agentDir>/extensions/<name>.ts`; a child without `noExtensions` discovers them too). */
  discovered?: Record<string, string>;
  /** Project files written into the lead's cwd before the loader runs. */
  projectFiles?: Record<string, string>;
  /** Further inline extension factories of the lead (after the package and the consumer). */
  extensionFactories?: Array<(pi: Any) => void>;
}

export interface Heard {
  channel: string;
  data: any;
}

export interface LiveLead {
  readonly piAi: Any;
  readonly registration: Any;
  readonly session: Any;
  /** The consumer extension's current `pi` (the `events` of the real bus). */
  readonly consumer: { pi: Any };
  readonly cwd: string;
  readonly agentDir: string;
  /** Every `subagents:*` event the consumer heard, in order. */
  readonly heard: Heard[];
  /** Payloads of one channel. */
  of(channel: string): any[];
  /** Resolves on the next `channel` event that matches. */
  next(channel: string, match?: (d: any) => boolean): Promise<any>;
  /** Emit `payload` on the real bus and return it (the reply is `payload.out`). */
  emit<T extends { out?: any }>(channel: string, payload: T): T;
  /** Scripted faux step recording the request context a model call saw (child or lead), then answering `message`. */
  capture(message: unknown | ((context: any) => unknown)): (context: any) => unknown;
  /**
   * One scripted queue for lead AND children (a single faux registration serves both): every model call is routed by whether its
   * transcript carries the `LEAD-TURN` marker (the lead's prompt). The lead consumes `lead` steps in order (then a plain "done"); a child
   * call goes to `child(context)`. Fills 80 steps; pi-ai consumes one per call.
   */
  route(handlers: { lead: Array<unknown | ((context: any) => unknown)>; child: (context: any) => unknown }): void;
  /** Prompt the lead with the routing marker; resolves when its turn (incl. tool calls) ended. */
  promptLead(text?: string): Promise<void>;
  /** `{toolCallId → {text, details, isError}}` of the lead's transcript. */
  leadToolResults(): Record<string, { text: string; details: any; isError: boolean }>;
  /** The contexts recorded by `capture` steps, in order. */
  readonly captured: Array<{ context: any; tools: string[]; toolSchemas: unknown[]; text: string }>;
  dispose(): Promise<void>;
}

const CHANNELS = ["created", "started", "completed", "failed", "idle", "disposed", "mail", "push", "result_read", "steer", "slot", "entry", "delta"];

let counter = 0;

/** One real lead: a pi session running the package and a recording consumer on pi's real bus. */
export async function startLiveLead(upstream: LiveUpstream, opts: LiveLeadOptions = {}): Promise<LiveLead> {
  if (!upstream.live) throw new Error(`live upstream unavailable: ${upstream.reason}`);
  const root = mkdtempSync(path.join(tmpdir(), `agent-teams-live-${++counter}-`));
  const cwd = realpathSync((mkdirSync(path.join(root, "project"), { recursive: true }), path.join(root, "project")));
  const agentDir = path.join(root, "agent");
  mkdirSync(path.join(agentDir, "extensions", "pi-dashboard-subagents"), { recursive: true });
  const configFile = path.join(agentDir, "extensions", "pi-dashboard-subagents", "config.json");
  writeFileSync(configFile, JSON.stringify({ inheritContext: false, maxConcurrent: 0, notifyParent: true, ...(opts.config ?? {}) }));
  for (const [name, source] of Object.entries(opts.discovered ?? {})) writeFileSync(path.join(agentDir, "extensions", `${name}.ts`), source);
  for (const [file, text] of Object.entries(opts.projectFiles ?? {})) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
  }
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;

  // The package caches its settings per process and revalidates by the config file's mtime (its subpaths are not exported):
  // a distinct mtime per lead makes the next read pick up THIS lead's config.
  const stamp = new Date(Date.now() + counter * 2000);
  utimesSync(configFile, stamp, stamp);
  resetBusRegistry();

  const registration = piAi.fauxProvider({
    provider: "agent-teams-live",
    models: [{ id: "live-model", reasoning: false }],
    tokenSize: { min: 2, max: 4 },
    ...(opts.tokensPerSecond ? { tokensPerSecond: opts.tokensPerSecond } : {}),
  });
  const model = registration.getModel();
  const modelRuntime = await sdk.ModelRuntime.create({ authPath: path.join(agentDir, "auth.json"), modelsPath: path.join(agentDir, "models.json") });
  modelRuntime.registerNativeProvider(registration.provider);
  await modelRuntime.setRuntimeApiKey(model.provider, "faux-test-key");

  const heard: Heard[] = [];
  const consumer: { pi: Any } = { pi: undefined };
  const consumerFactory = (pi: Any): void => {
    consumer.pi = pi;
    for (const c of CHANNELS) pi.events.on(`subagents:${c}`, (data: any) => heard.push({ channel: `subagents:${c}`, data }));
  };
  const loader = new sdk.DefaultResourceLoader({
    cwd,
    agentDir,
    extensionFactories: [upstream.live.activate, consumerFactory, ...(opts.extensionFactories ?? [])],
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
  });
  await loader.reload();
  const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, sessionManager: sdk.SessionManager.inMemory(cwd), modelRuntime, model });
  await session.bindExtensions({}); // emits session_start, as print mode does

  const captured: LiveLead["captured"] = [];
  const lead: LiveLead = {
    piAi,
    registration,
    session,
    consumer,
    cwd,
    agentDir,
    heard,
    captured,
    of: (channel) => heard.filter((e) => e.channel === channel).map((e) => e.data),
    next: (channel, match = () => true) =>
      new Promise((resolve) => {
        const off = consumer.pi.events.on(channel, (d: any) => {
          if (!match(d)) return;
          off();
          resolve(d);
        });
      }),
    emit: (channel, payload) => {
      consumer.pi.events.emit(channel, payload);
      return payload;
    },
    route(handlers) {
      const queue = [...handlers.lead];
      const step = (context: any): unknown => {
        if (!JSON.stringify(context.messages ?? context).includes("LEAD-TURN")) return handlers.child(context);
        if (queue.length === 0) return piAi.fauxAssistantMessage(piAi.fauxText("lead done"));
        const next = queue.shift();
        return typeof next === "function" ? (next as (c: unknown) => unknown)(context) : next;
      };
      registration.setResponses(Array.from({ length: 80 }, () => step));
    },
    async promptLead(text = "go") {
      await session.prompt(`LEAD-TURN ${text}`);
    },
    leadToolResults() {
      const out: Record<string, { text: string; details: any; isError: boolean }> = {};
      for (const m of session.messages as Array<Record<string, any>>) {
        if (m.role !== "toolResult") continue;
        const content = Array.isArray(m.content) ? (m.content as Array<{ text?: string }>) : [];
        out[String(m.toolCallId)] = { text: content.map((c) => c.text ?? "").join(""), details: m.details, isError: m.isError === true };
      }
      return out;
    },
    capture: (message) => (context: any) => {
      const messages = context.messages ?? [];
      let schemas: Array<{ name: string; description?: string; parameters?: unknown }> = [];
      try {
        schemas = piAi.getCurrentTools(messages);
      } catch {
        // a context without a tool declaration
      }
      captured.push({ context, tools: schemas.map((t) => t.name), toolSchemas: schemas.map(({ name, description, parameters }) => ({ name, description, parameters })), text: JSON.stringify(context) });
      return typeof message === "function" ? (message as (c: unknown) => unknown)(context) : message;
    },
    async dispose() {
      // stop every child still alive: a running faux stream must not outlive its session (stale-ctx timers)
      for (const agentId of new Set(heard.filter((h) => h.channel === "subagents:created").map((h) => h.data.agentId as string))) {
        try {
          consumer.pi.events.emit("subagents:stop", { agentId });
        } catch {
          // the runtime was already replaced or disposed
        }
      }
      try {
        await session.dispose?.();
      } catch {
        // already disposed
      }
      resetBusRegistry();
      if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
      if (existsSync(root)) rmSync(root, { recursive: true, force: true });
    },
  };
  return lead;
}

/** A valid managed teammate spawn request (the consumer's own shape). */
export function liveSpawn(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    subagent_type: "teammate",
    description: "bob - task",
    prompt: "do it",
    inline: true,
    isolated: true,
    ask: false,
    managed: { owner: "agent-teams", keepAlive: true },
    ...over,
  };
}

/** `subagents:stop` of a child (fire and forget). */
export function liveStop(lead: LiveLead, agentId: string): void {
  lead.emit("subagents:stop", { agentId } as { agentId: string; out?: unknown });
}

/** Emit `subagents:spawn` with a managed-teammate request (`over` replaces fields) and return the synchronous reply. */
export function liveSpawnReply(lead: LiveLead, over: Record<string, unknown> = {}): Record<string, any> | undefined {
  return lead.emit("subagents:spawn", { request: liveSpawn(over) } as { request: unknown; out?: Record<string, any> }).out;
}
