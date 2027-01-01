import type { BrowserToServerMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { ChatImage, SessionState } from "../../lib/chat/event-reducer.js";

/**
 * Renders a file mention as a clickable link. Injected on `ToolContext` so
 * `MarkdownContent` (a generic markdown renderer) depends on this contract
 * rather than importing the concrete `tool-renderers/FileLink` component — an
 * upward dependency that closed the cycle `MarkdownContent -> FileLink ->
 * FilePreviewOverlay -> MarkdownContent`.
 *
 * See change: cleanup-import-cycles (D4b).
 */
export type FileLinkRenderer = (props: {
  key?: string;
  path: string;
  line?: number;
  col?: number;
  absolute?: boolean;
  context: ToolContext;
  children: React.ReactNode;
}) => React.ReactNode;

/** Context passed to every tool renderer */
export interface ToolContext {
  cwd?: string;
  /**
   * File-mention link renderer. Optional to keep `ToolContext` non-breaking for
   * external embedders (it is re-exported from `chat-embed`), but linkification
   * is gated on its PRESENCE — a context built without it renders plain text.
   * Attach it via `makeToolContext`; `ChatView` merges a default for embedders.
   * See change: cleanup-import-cycles (D4b).
   */
  fileLink?: FileLinkRenderer;
  /** Current session id — used by renderers that need to build session-scoped URLs (e.g. subagent popout). Optional for backward-compat. */
  sessionId?: string;
  /**
   * The SELECTED session's `pluginState` map — the only per-session field any
   * renderer reads. Deliberately narrowed from `SessionState` (D7): the memo
   * that builds this context depends on the selected session's `pluginState`
   * identity, so any other field would advertise fresh data while silently
   * freezing between `pluginState` changes. Optional because no session may be
   * selected (`App.tsx` passes `undefined`) and embedders build contexts
   * without it. BREAKING for out-of-repo renderers reading the former
   * per-session subagent map (now `session.pluginState`, one slot per plugin id).
   * See change: fix-long-session-ux-degradation (D7); move-subagents-to-plugin (D8).
   */
  session?: { pluginState: SessionState["pluginState"] };
  /**
   * The selected session's canvas ownership scalars (scalars, so the context memo
   * depends on values). Read only by `CanvasToolRenderer` to decide which `canvas`
   * card is active. See change: improve-canvas-html-and-url-ux (D8).
   */
  canvas?: { key: string | null; sourceCallId?: string; chipDeclarationId?: string };
  /**
   * Working directory of the tool call that produced the text being linkified (`toolWorkdir`, design D4 of
   * rich-chat-links), so a relative path printed by e.g. `cd packages/client && rg` resolves against it first.
   * Set by `ToolCallStep`; an untrusted hint the server re-gates. Only transcript links use it.
   */
  toolCwd?: string;
  /**
   * `false` while the text may still change (a running tool call, streaming assistant text); such links are not
   * pre-confirmed until it settles. Absent = settled, so a committed message needs no wiring.
   * See change: rich-chat-links (D2).
   */
  linkSettled?: boolean;
  /** Send a message to the server (e.g. subagent resync request). Optional for backward-compat / tests. See change: fix-subagent-live-detail-reliability. */
  send?: (message: BrowserToServerMessage) => unknown;
}

/** Props every tool renderer receives */
export interface ToolRendererProps {
  toolName: string;
  /** Id of the tool call being rendered (absent for synthetic/embedded rows). */
  toolCallId?: string;
  args?: Record<string, unknown>;
  /** `elided` = result not loadable. See change: fix-lazy-history-backfill-ux (D5). */
  status: "running" | "complete" | "error" | "elided";
  result?: string;
  images?: ChatImage[];
  context: ToolContext;
  /** Structured metadata from tool (e.g. AgentDetails from pi-subagents) */
  toolDetails?: Record<string, unknown>;
}

/** A tool renderer is a React component matching this signature */
export type ToolRenderer = React.ComponentType<ToolRendererProps>;
