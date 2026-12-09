/**
 * Real-`AgentSession` contract harness. Where `fake-pi.ts` composes handlers
 * the way pi's runner does, this drives the REAL pi 1.8 SDK: `createAgentSession`
 * with a `DefaultResourceLoader` loading the given extension factories, a
 * stub model (pi-ai's faux provider, no network) streaming canned turns, and
 * optional resume from a persisted session file. Every request the model
 * receives is recorded (system text, active tools, transcript) so a contract
 * test observes what pi really sent.
 *
 * `reload()` waits for an idle session first: pi >= 1.5.1 refuses
 * `AgentSession.reload()` while a response streams or a compaction runs
 * ("Wait for the current response to finish before reloading.").
 *
 * Built the way `packages/agent-teams-plugin/src/__tests__/harness/faux-child.ts`
 * builds a child session. Importing the SDK is heavy (~1 s warm): only contract
 * suites use this module.
 * See change: context-manager-kernel (task 2.2).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as piAi from "@earendil-works/pi-ai";
import * as piCoding from "@earendil-works/pi-coding-agent";

// pi-ai's published `index.d.ts` re-exports with `.ts` extensions (unresolvable
// under the root tsc): read the runtime helpers off an untyped view.
const { fauxAssistantMessage, fauxProvider, fauxToolCall } = piAi as unknown as {
  fauxAssistantMessage: (content: unknown, options?: unknown) => unknown;
  fauxProvider: (options: Record<string, unknown>) => {
    setResponses(r: unknown[]): void;
    getModel(): unknown;
    provider: { streamSimple?: unknown };
  };
  fauxToolCall: (name: string, args: Record<string, unknown>, options?: { id?: string }) => unknown;
};
const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } = piCoding as unknown as {
  createAgentSession: (options: Record<string, unknown>) => Promise<{ session: AgentSessionView }>;
  DefaultResourceLoader: new (options: Record<string, unknown>) => { reload(): Promise<void> };
  SessionManager: {
    inMemory(cwd: string): unknown;
    create(cwd: string, sessionDir: string): unknown;
    open(file: string, sessionDir: string, cwd: string): unknown;
  };
  SettingsManager: { inMemory(settings?: Record<string, unknown>): unknown };
};

export { fauxAssistantMessage, fauxToolCall };

/** The slice of pi's `AgentSession` this harness and its callers use. */
interface AgentSessionView {
  prompt(text: string): Promise<void>;
  reload(): Promise<void>;
  waitForIdle(): Promise<void>;
  bindExtensions(bindings: Record<string, unknown>): Promise<void>;
  getActiveToolNames(): string[];
  getAllTools(): { name: string; description: string; parameters: unknown; sourceInfo: unknown }[];
  setActiveToolsByName(names: string[]): void;
  dispose?(): void;
  readonly isStreaming: boolean;
  readonly isCompacting: boolean;
  readonly sessionFile: string | undefined;
  readonly messages: Record<string, unknown>[];
}

/** One request the stub model received. */
interface ModelRequest {
  /** System prompt text: `content` and every named section, joined. */
  system: string;
  /** Tools active when the request was made. */
  activeTools: string[];
  /** Tool names the request's system messages declare (`toolsAdded` replayed with `toolsRemoved`, after pi's hidden-declaration projection). */
  declared: string[];
  /** The non-system transcript. */
  messages: Record<string, unknown>[];
}

export interface HarnessOptions {
  /** Extension factories, in load order (e.g. the kernel, then kb-extension). */
  extensionFactories: ((pi: never) => void | Promise<void>)[];
  /** Canned model turns in order: `fauxAssistantMessage(…)` results or `(context) => message` factories. */
  script: unknown[];
  /** Tool allowlist entries passed to `createAgentSession` (e.g. `["+codemode"]`). */
  tools?: string[];
  /** Persist the session to a file under the harness root (needed to resume). Default false (in-memory). */
  persist?: boolean;
  /** Project files written into the working directory before the loader runs (parent directories are created). */
  projectFiles?: Record<string, string>;
  /** Extension files loaded from disk after the factories (pi's `additionalExtensionPaths`): their tools carry a real path `sourceInfo`. */
  extensionPaths?: string[];
  /** Session file to resume from (set by `resume()`); implies the root of the previous harness. */
  sessionFile?: string;
  /** Receives every `ctx.ui.notify` of the session (a command's printed text); with it the session has a (silent) UI. */
  notify?: (message: string, type?: string) => void;
  /** Reuse an existing root dir (set by `resume()`). */
  root?: string;
  /** Receives every extension error pi reports (`bindExtensions({ onError })`): `{ extensionPath, event, error }`. */
  onError?: (error: { extensionPath: string; event: string; error: string }) => void;
  /** `DefaultResourceLoader` `extensionsOverride` (e.g. a producer child's handler-stripping loader). */
  extensionsOverride?: (base: { extensions: { handlers: Map<string, unknown[]> }[] }) => unknown;
  /** Initial pi settings (`SettingsManager.inMemory(settings)`), e.g. `{ compaction: { keepRecentTokens: 1 } }`. */
  settings?: Record<string, unknown>;
}

export interface Harness {
  session: AgentSessionView;
  /** Every request the stub model received, in order. */
  requests: ModelRequest[];
  /** Working directory of the session. */
  cwd: string;
  /** Persisted session file, once pi wrote it (undefined for in-memory sessions). */
  sessionFile: string | undefined;
  /** Prompt the session; resolves when the run settles. */
  run(prompt: string): Promise<void>;
  /** Wait for an idle, non-compacting session, then reload extensions (`session_shutdown` → factories → `session_start`). */
  reload(): Promise<void>;
  activeTools(): string[];
  /** The persisted (transcript) system messages: their `toolsAdded` / `toolsRemoved` are what resume replays. */
  systemMessages(): Record<string, unknown>[];
  /** Tool-result messages of the transcript. */
  toolResults(): { tool: string; text: string; isError: boolean }[];
  /** A new harness resumed from this one's session file (same root and cwd). Dispose this one first. */
  resume(overrides?: Partial<Pick<HarnessOptions, "extensionFactories" | "script" | "tools">>): Promise<Harness>;
  /** Dispose the session only (the root and session file survive for `resume()`). */
  dispose(): void;
  /** Dispose the session and remove the root directory. */
  cleanup(): void;
}

/** The text of a system message (`content` and/or named `sections`). */
function systemText(message: Record<string, unknown> | undefined): string {
  if (!message) return "";
  const parts: string[] = [];
  if (typeof message.content === "string" && message.content !== "") parts.push(message.content);
  const sections = message.sections;
  if (sections && typeof sections === "object") {
    for (const v of Object.values(sections)) if (typeof v === "string") parts.push(v);
  }
  return parts.join("\n\n");
}

/** Names declared by the system messages of a request, replayed in order. */
function declaredTools(messages: Record<string, unknown>[]): string[] {
  const names = new Set<string>();
  for (const m of messages) {
    if (m.role !== "system") continue;
    for (const t of (m.toolsAdded as { name: string }[] | undefined) ?? []) names.add(t.name);
    for (const t of (m.toolsRemoved as { name: string }[] | undefined) ?? []) names.delete(t.name);
  }
  return [...names];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A silent `ExtensionUIContext` that only reports `notify` (the members pi's no-op context has, spread by pi's runner so each must exist). */
function silentUi(notify: (message: string, type?: string) => void): Record<string, unknown> {
  const none = (): void => {};
  const asyncNone = async (): Promise<undefined> => undefined;
  return {
    select: asyncNone, confirm: async () => false, input: asyncNone, notify, onTerminalInput: () => none,
    setStatus: none, setWorkingMessage: none, setWorkingVisible: none, setWorkingIndicator: none, setHiddenThinkingLabel: none,
    setWidget: none, setFooter: none, setHeader: none, setTitle: none, custom: asyncNone, pasteToEditor: none, setEditorText: none,
    getEditorText: () => "", editor: asyncNone, addAutocompleteProvider: none, setEditorComponent: none, getEditorComponent: () => undefined,
    theme: {}, getAllThemes: () => [], getTheme: () => undefined, setTheme: () => ({ success: false, error: "UI not available" }),
    getToolsExpanded: () => false, setToolsExpanded: none,
  };
}

export async function startHarness(opts: HarnessOptions): Promise<Harness> {
  const root = opts.root ?? mkdtempSync(path.join(tmpdir(), "cm-harness-"));
  const cwd = path.join(root, "work");
  const agentDir = path.join(root, "agent");
  const sessionDir = path.join(root, "sessions");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(sessionDir, { recursive: true });
  for (const [file, text] of Object.entries(opts.projectFiles ?? {})) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
  }

  const faux = fauxProvider({ api: "faux" });
  const requests: ModelRequest[] = [];
  let session: AgentSessionView | undefined;
  faux.setResponses(
    opts.script.map((step) => (ctx: { messages: Record<string, unknown>[] }) => {
      const [first, ...rest] = ctx.messages;
      const hasSystem = first?.role === "system";
      requests.push({
        system: systemText(hasSystem ? first : undefined),
        activeTools: session ? [...session.getActiveToolNames()] : [],
        declared: declaredTools(ctx.messages),
        messages: hasSystem ? rest : ctx.messages,
      });
      return typeof step === "function" ? (step as (c: unknown) => unknown)(ctx) : step;
    }),
  );
  // The stub model is provided by an inline extension: pi re-runs it on reload, so the provider survives `resetApiProviders()`.
  const providerExtension = (pi: { registerProvider: (name: string, config: unknown) => void }): void => {
    pi.registerProvider("faux", {
      name: "Faux",
      baseUrl: "http://localhost:0",
      apiKey: "faux-no-key",
      api: "faux",
      streamSimple: faux.provider.streamSimple,
      models: [
        {
          id: "faux-1",
          name: "faux-1",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128000,
          maxTokens: 16384,
        },
      ],
    });
  };

  const settingsManager = SettingsManager.inMemory(opts.settings);
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    extensionFactories: [providerExtension, ...opts.extensionFactories],
    ...(opts.extensionPaths ? { additionalExtensionPaths: opts.extensionPaths } : {}),
    ...(opts.extensionsOverride ? { extensionsOverride: opts.extensionsOverride } : {}),
    noSkills: true,
    noContextFiles: false,
  });
  await resourceLoader.reload();
  const sessionManager = opts.sessionFile
    ? SessionManager.open(opts.sessionFile, sessionDir, cwd)
    : opts.persist
      ? SessionManager.create(cwd, sessionDir)
      : SessionManager.inMemory(cwd);
  const created = await createAgentSession({
    cwd,
    agentDir,
    resourceLoader,
    sessionManager,
    settingsManager,
    model: faux.getModel(),
    ...(opts.tools ? { tools: opts.tools } : {}),
  });
  session = created.session;
  const live = session;
  await live.bindExtensions({ ...(opts.notify ? { uiContext: silentUi(opts.notify) } : {}), ...(opts.onError ? { onError: opts.onError } : {}) }); // fires `session_start`

  const harness: Harness = {
    session: live,
    requests,
    cwd,
    get sessionFile() {
      const f = live.sessionFile;
      return f && existsSync(f) ? f : undefined;
    },
    async run(prompt) {
      await live.prompt(prompt);
    },
    async reload() {
      // pi refuses a reload while a response streams or a compaction runs: wait for idle, re-checking after each wait.
      while (live.isStreaming || live.isCompacting) {
        await live.waitForIdle();
        if (live.isStreaming || live.isCompacting) await sleep(5);
      }
      await live.reload();
    },
    activeTools: () => [...live.getActiveToolNames()],
    systemMessages: () => live.messages.filter((m) => m.role === "system"),
    toolResults() {
      const out: { tool: string; text: string; isError: boolean }[] = [];
      for (const m of live.messages) {
        if (m.role !== "toolResult") continue;
        const content = Array.isArray(m.content) ? (m.content as { text?: string }[]) : [];
        out.push({ tool: String(m.toolName), text: content.map((c) => c.text ?? "").join(""), isError: m.isError === true });
      }
      return out;
    },
    async resume(overrides = {}) {
      const file = harness.sessionFile;
      if (!file) throw new Error("harness.resume(): no persisted session file (start with persist: true and run a prompt)");
      return startHarness({ ...opts, ...overrides, persist: true, sessionFile: file, root });
    },
    dispose: () => live.dispose?.(),
    cleanup() {
      live.dispose?.();
      rmSync(root, { recursive: true, force: true });
    },
  };
  return harness;
}
