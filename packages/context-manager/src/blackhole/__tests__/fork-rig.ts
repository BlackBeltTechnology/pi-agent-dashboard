// Part of the pi-blackhole fork; not upstream code.
/**
 * Rig for the fork's real-`AgentSession` contract tests (B12): the kernel with the fork
 * (`createKernel({ blackhole: true })`) and/or upstream `pi-blackhole@0.6.0` (the devDependency,
 * loaded from its published bundle as a path extension) in one temp agent dir, driven through the
 * kernel harness (`../../__tests__/helpers/agent-session.ts`) with pi-ai's faux provider.
 *
 * One faux script entry serves BOTH the main session and the OM workers: the dispatcher answers an
 * observer request (its system message opens with the observer's role line) with one
 * `record_observations` call over the source ids shown in its prompt, any other request with plain text. Observer/reflector requests
 * and main turns are told apart in `workerRequests` / `mainRequests`.
 * See change: context-manager-blackhole-fork (tasks 5.1–5.8).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import * as piCoding from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxToolCall, type Harness, type HarnessOptions, startHarness } from "../../__tests__/helpers/agent-session.js";
import { unregisterConsumers } from "../../chassis.js";
import { resetExtensionPoints } from "../../extension-points.js";
import { createKernel } from "../../kernel.js";
import { REGISTRY_KEY } from "../../registry.js";
import { resetSubagentDetectorState } from "../core/subagent-detector.js";

/** Path of the published upstream bundle (`pi-blackhole@0.6.0`): a pi extension file. */
export const upstreamExtension = (): string =>
  path.join(path.dirname(createRequire(import.meta.url).resolve("pi-blackhole/package.json")), "dist", "index.js");

/** The OM config both sides read: observer on the faux model, a low threshold, auto compaction off the table. */
export const OM_CONFIG = {
  model: { provider: "faux", id: "faux-1" },
  memory: true,
  compaction: "manual",
  observeAfterTokens: 300,
  observerChunkMaxTokens: 4000,
  agentMaxTurns: 2,
  observeOnShutdown: false,
  showWorkerNotifications: false,
  debugLog: true, // `until()` quotes the tail of debug.ndjson when it times out
} as const;

let currentAgentDir: string | undefined;

export interface Env {
  /** Temp root holding the project (`work`), the agent dir and the sessions. */
  root: string;
  agentDir: string;
  /** Restore the process environment and remove the temp root. */
  cleanup(): void;
}

/** A fresh temp root with `PI_CODING_AGENT_DIR` and the flag env set; `cleanup()` undoes it. */
export function makeEnv(options: { flag: boolean; config?: Record<string, unknown> | null }): Env {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "cm-fork-")));
  const agentDir = path.join(root, "agent");
  mkdirSync(path.join(agentDir, "pi-blackhole"), { recursive: true });
  if (options.config !== null) {
    writeFileSync(path.join(agentDir, "pi-blackhole", "pi-blackhole-config.json"), JSON.stringify(options.config ?? OM_CONFIG));
  }
  resetSubagentDetectorState(); // an earlier session of this process must not make this one look like a child
  const prev = { dir: process.env.PI_CODING_AGENT_DIR, flag: process.env.PI_CONTEXT_MANAGER, home: process.env.HOME };
  currentAgentDir = agentDir;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.HOME = path.join(root, "home");
  if (options.flag) process.env.PI_CONTEXT_MANAGER = "1";
  else delete process.env.PI_CONTEXT_MANAGER;
  return {
    root,
    agentDir,
    cleanup() {
      const restore = (key: string, value: string | undefined): void => {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      };
      restore("PI_CODING_AGENT_DIR", prev.dir);
      restore("PI_CONTEXT_MANAGER", prev.flag);
      restore("HOME", prev.home);
      resetSubagentDetectorState();
      unregisterConsumers("blackhole");
      resetExtensionPoints();
      delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
      rmSync(root, { recursive: true, force: true });
    },
  };
}

type FauxContext = { messages: Record<string, unknown>[] };

const messageText = (m: Record<string, unknown>): string =>
  typeof m.content === "string" ? m.content : Array.isArray(m.content) ? (m.content as { text?: string }[]).map((c) => c.text ?? "").join("") : "";

/** The `[Source entry id: …]` labels shown in a worker prompt. */
export const sourceIds = (ctx: FauxContext): string[] =>
  [...ctx.messages.map(messageText).join("\n").matchAll(/\[Source entry id: ([0-9a-f]{8})\]/g)].map((m) => m[1] as string);

/** pi 1.8 hands the faux provider `{ messages }` only: the observer is the request whose system message opens with its role line. */
const isObserver = (ctx: FauxContext): boolean => {
  const first = ctx.messages[0];
  return first?.role === "system" && messageText(first).startsWith("You are the observation agent");
};

export interface Dispatch {
  /** One script entry; repeat it `count` times in the harness script. */
  script(count?: number): unknown[];
  /** Observer requests, with the source ids their prompt showed. */
  workerRequests: { sources: string[] }[];
  /** Requests of the main session. */
  mainRequests: number;
}

/** The shared faux dispatcher (see the file header). `observation` is the text the observer records. */
export function dispatcher(observation = "The user is exploring blackhole compatibility"): Dispatch {
  const state: Dispatch = {
    workerRequests: [],
    mainRequests: 0,
    script: (count = 80) => Array.from({ length: count }, () => entry),
  };
  const entry = (ctx: FauxContext) => {
    if (isObserver(ctx)) {
      const sources = sourceIds(ctx);
      state.workerRequests.push({ sources });
      return fauxAssistantMessage(
        [fauxToolCall("record_observations", { observations: [{ content: observation, relevance: "high", sourceEntryIds: sources.slice(-1) }], complete: true })],
        { stopReason: "toolUse" },
      );
    }
    state.mainRequests += 1;
    return fauxAssistantMessage("ok");
  };
  return state;
}

/** A long user prompt: well above `OM_CONFIG.observeAfterTokens` on its own. */
export const bigPrompt = (tag: string): string => `${tag} ${"lorem ipsum dolor sit amet ".repeat(120)}`;

/** The last lines of the OM debug sink, quoted in timeout errors. */
function debugTail(lines = 12): string {
  try {
    const rows = readFileSync(path.join(currentAgentDir as string, "pi-blackhole", "debug.ndjson"), "utf8").split("\n").filter(Boolean);
    return rows.slice(-lines).map((l) => l.slice(0, 260)).join("\n");
  } catch {
    return "(no debug.ndjson)";
  }
}

/** Wait until `check()` holds (polling), failing with `what` after `ms`. */
export async function until(check: () => boolean, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}\n${debugTail()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** The session file's JSONL entries. */
export function readEntries(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/** Custom entries of one `customType` in the session file. */
export const customEntries = (file: string, customType: string): Record<string, any>[] =>
  readEntries(file).filter((e) => e.type === "custom" && e.customType === customType);

/** Files directly under `<agentDir>/pi-blackhole`. */
export const stateFiles = (agentDir: string): string[] => {
  const dir = path.join(agentDir, "pi-blackhole");
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

export interface Side {
  /** Extension factories / paths for this side. */
  options: Pick<HarnessOptions, "extensionFactories" | "extensionPaths">;
}

/** The fork: the kernel with the blackhole fork loaded behind it. */
export const forkSide = (): Side => ({ options: { extensionFactories: [createKernel({ blackhole: true })], extensionPaths: [] } });
/** Upstream `pi-blackhole@0.6.0` alone. */
export const upstreamSide = (): Side => ({ options: { extensionFactories: [], extensionPaths: [upstreamExtension()] } });
/** The fork's kernel with upstream installed too (the kernel must refuse). */
export const forkWithUpstreamSide = (): Side => ({ options: { extensionFactories: [createKernel({ blackhole: true })], extensionPaths: [upstreamExtension()] } });

/** Start a harness for `side` (resuming `sessionFile` in the same root when given). */
export async function startSide(
  env: Env,
  side: Side,
  script: unknown[],
  extra: Partial<HarnessOptions> & { notify?: (m: string, t?: string) => void } = {},
): Promise<Harness> {
  return startHarness({ ...side.options, script, persist: true, root: env.root, ...extra });
}

/** The slice of pi's `SessionManager` the fixture builders use. */
export interface FixtureSession {
  appendMessage(message: Record<string, unknown>): string;
  appendCustomMessageEntry(customType: string, content: string, display: boolean): string;
  appendCustomEntry(customType: string, data: unknown): string;
  appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number, details?: unknown): string;
  getSessionFile(): string | undefined;
}

export const userMessage = (text: string): Record<string, unknown> => ({ role: "user", content: text, timestamp: Date.now() });
export const assistantMessage = (text: string): Record<string, unknown> => ({
  role: "assistant",
  content: [{ type: "text", text }],
  api: "faux",
  provider: "faux",
  model: "faux-1",
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: "stop",
  timestamp: Date.now(),
});

/** Build a persisted session under `env`'s sessions dir (the layout `startSide` resumes); returns its file. */
export function createFixtureSession(env: Env, build: (session: FixtureSession) => void): string {
  const { SessionManager } = piCoding as unknown as { SessionManager: { create(cwd: string, dir: string): FixtureSession } };
  const cwd = path.join(env.root, "work");
  const dir = path.join(env.root, "sessions");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(dir, { recursive: true });
  const session = SessionManager.create(cwd, dir);
  build(session);
  const file = session.getSessionFile();
  if (!file || !existsSync(file)) throw new Error("fixture session was not persisted (needs an assistant message)");
  return file;
}
