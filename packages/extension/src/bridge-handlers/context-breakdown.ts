/**
 * Context breakdown observer. Listens to `context_with_system` (control event,
 * never `event_forward`), measures pi's current system message and sends a
 * numbers-only `context_breakdown` frame when the baseline (prompt + tools)
 * changes. Never alters the transcript (returns `undefined`). Takes injected
 * deps — never imports `../bridge.ts`.
 * See change: add-context-breakdown-view (design D1–D7).
 */
import { createHash } from "node:crypto";
import * as piAi from "@earendil-works/pi-ai";
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { applyBounds } from "../context-breakdown/bounds.js";
import { measureSystemMessage, type ToolKind } from "../context-breakdown/measure.js";

/** The pi-ai transcript helpers (the package's `.ts` re-exports do not resolve under this tsconfig). */
interface SystemMessageLike {
  content: string | { type: string; text?: string }[];
  sections?: Record<string, string | null>;
  toolsAdded?: readonly unknown[];
}
const { getCurrentSystemMessage, getSystemMessageText } = piAi as unknown as {
  getCurrentSystemMessage: (messages: readonly unknown[]) => SystemMessageLike | undefined;
  getSystemMessageText: (message: SystemMessageLike) => string;
};

export interface ContextBreakdownHandlerDeps {
  /** `pi.getAllTools()`; called only when a breakdown is emitted. */
  getAllTools: () => readonly { name: string; sourceInfo?: { source?: string } }[];
  send: (msg: ContextBreakdownMessage) => void;
  log: (message: string, err?: unknown) => void;
  homedir: string;
  /** The bridge's current session id (may change without `session_start`). */
  getSessionId: () => string | undefined;
  isActive?: () => boolean;
  now?: () => number;
  platform?: NodeJS.Platform;
}

export interface ContextBreakdownHandler {
  /** Subscribe the observers on `pi`. */
  register(pi: { on: (event: string, handler: (event: any, ctx: any) => unknown) => void }): void;
  onContextWithSystem(event: any, ctx?: any): undefined;
  onBeforeAgentStart(event: any): void;
  onSessionStart(): void;
  onModelSelect(event: any): void;
  /** The connection became the session's registered connection: re-send the cache. */
  onConnectionRegistered(): void;
}

/** Map a pi `sourceInfo.source` to a provenance kind; never leaks local paths, git URLs or versions. */
export function mapToolSource(source: string | undefined): { kind: ToolKind; package?: string } {
  if (source === undefined) return { kind: "unknown" };
  if (source === "builtin") return { kind: "builtin" };
  if (source === "sdk") return { kind: "sdk" };
  if (source.startsWith("npm:")) {
    const spec = source.slice(4);
    const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
    const pkg = at > 0 ? spec.slice(0, at) : spec;
    return pkg ? { kind: "extension", package: pkg } : { kind: "extension" };
  }
  return { kind: "extension" };
}

const modelString = (m: any): string | undefined =>
  m && m.id ? (m.provider ? `${m.provider}/${m.id}` : String(m.id)) : undefined;

export function createContextBreakdownHandler(deps: ContextBreakdownHandlerDeps): ContextBreakdownHandler {
  let lastHash: string | undefined;
  let cached: ContextBreakdownMessage | undefined;
  let promptOptions: any;
  let selectedModel: string | undefined;
  let loggedFor: string | undefined;
  // Tool schemas are re-stringified only when pi hands over a new array.
  let toolsRef: unknown;
  let toolsJson = "";

  const active = () => deps.isActive?.() ?? true;

  function logOnce(sessionId: string | undefined, err: unknown): void {
    if (loggedFor !== undefined && loggedFor === (sessionId ?? "")) return;
    loggedFor = sessionId ?? "";
    try { deps.log("[dashboard] context breakdown measure failed:", err); } catch { /* ignore */ }
  }

  function onContextWithSystem(event: any, ctx?: any): undefined {
    let sessionId: string | undefined;
    try {
      if (!active()) return undefined;
      sessionId = deps.getSessionId();
      if (!sessionId) return undefined;
      const sys = getCurrentSystemMessage(event.messages);
      if (!sys) return undefined;
      const rendered = getSystemMessageText(sys);
      const tools = sys.toolsAdded ?? [];
      if (tools !== toolsRef) {
        toolsRef = tools;
        toolsJson = JSON.stringify(tools);
      }
      // Session id in the hash: a session switch with an unchanged prompt still emits for the new id.
      const hash = createHash("sha1").update(sessionId).update("\0").update(rendered).update("\0").update(toolsJson).digest("hex");
      if (hash === lastHash) return undefined;

      const sources = new Map<string, string | undefined>();
      for (const t of deps.getAllTools()) sources.set(t.name, t.sourceInfo?.source);
      const content = typeof sys.content === "string" ? sys.content : sys.content.map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("\n");
      const body = measureSystemMessage({
        rendered,
        content,
        sections: sys.sections ?? {},
        tools,
        contextFiles: promptOptions?.contextFiles ?? [],
        skills: promptOptions?.skills ?? [],
        homedir: deps.homedir,
        platform: deps.platform,
        toolInfo: (name) => mapToolSource(sources.get(name)),
      });
      const model = selectedModel ?? modelString(ctx?.model);
      const msg = applyBounds({
        type: "context_breakdown",
        sessionId,
        measuredAt: (deps.now ?? Date.now)(),
        ...(model !== undefined ? { model } : {}),
        ...body,
      });
      lastHash = hash;
      cached = msg;
      deps.send(msg);
    } catch (err) {
      logOnce(sessionId, err);
    }
    return undefined;
  }

  function onSessionStart(): void {
    lastHash = undefined;
    cached = undefined;
    promptOptions = undefined;
    selectedModel = undefined;
    loggedFor = undefined;
  }

  return {
    register(pi) {
      pi.on("context_with_system", (event, ctx) => onContextWithSystem(event, ctx));
      pi.on("before_agent_start", (event) => { onBeforeAgentStart(event); return undefined; });
      pi.on("session_start", () => { onSessionStart(); return undefined; });
      pi.on("model_select", (event) => { onModelSelect(event); return undefined; });
    },
    onContextWithSystem,
    onBeforeAgentStart,
    onSessionStart,
    onModelSelect,
    onConnectionRegistered() {
      try {
        if (!active() || !cached) return;
        if (cached.sessionId !== deps.getSessionId()) return;
        deps.send(cached);
      } catch (err) {
        logOnce(cached?.sessionId, err);
      }
    },
  };

  function onBeforeAgentStart(event: any): void {
    if (event?.systemPromptOptions) promptOptions = event.systemPromptOptions;
  }

  function onModelSelect(event: any): void {
    const m = modelString(event?.model ?? event);
    if (m) selectedModel = m;
    lastHash = undefined;
  }
}
